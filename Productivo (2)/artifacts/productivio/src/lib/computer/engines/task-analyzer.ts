/**
 * Task analyser.
 *
 * Decides whether each task is in a fit state to be scheduled, *before* anything
 * tries to place it. The important rule is that it never fills in missing
 * information: a task with no duration is reported as needing it, not assigned
 * an assumed one. That keeps every later suggestion explainable.
 */

import {
  isIsoDate,
  type ISODate,
  type SchedulingEvent,
  type SchedulingPreferences,
  type SchedulingTask,
} from '../types';

export type TaskClassification =
  | 'ready'
  | 'needs-duration'
  | 'needs-deadline'
  | 'completed'
  | 'overdue'
  | 'invalid'
  | 'already-scheduled';

export type AnalyzedTask = {
  task: SchedulingTask;
  classification: TaskClassification;
  /** Work still to place, in minutes. Absent when the task cannot be planned. */
  remainingMinutes?: number;
  /** Minimum acceptable chunk, from the task or the student's preferences. */
  sessionMinutes?: number;
  splittable: boolean;
  /** True when the task's deadline has already passed as of `today`. */
  overdue: boolean;
  /** Minutes already scheduled for this task on the calendar. */
  scheduledMinutes: number;
  /** Plain-language explanation, suitable for showing directly. */
  reason: string;
};

export type TaskAnalysis = {
  tasks: AnalyzedTask[];
  /** Tasks that may be handed to the optimizer. */
  eligible: AnalyzedTask[];
  /** Tasks the student needs to give information about first. */
  needingInformation: AnalyzedTask[];
  warnings: string[];
};

const isValidDuration = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const minutesOf = (event: SchedulingEvent): number => Math.max(0, event.endMinutes - event.startMinutes);

/**
 * Classifies every task and reports what is already scheduled for it.
 *
 * Precedence matters and is intentional: a completed task is never rescheduled
 * even if it is also overdue, and an invalid record is flagged before anything
 * else because its dates cannot be trusted.
 */
export function analyzeTasks({
  tasks,
  events,
  preferences,
  today,
}: {
  tasks: SchedulingTask[];
  events: SchedulingEvent[];
  preferences: SchedulingPreferences;
  today: ISODate;
}): TaskAnalysis {
  const warnings: string[] = [];

  const scheduledByTask = new Map<string, number>();
  for (const event of events) {
    if (!event.sessionOf) continue;
    scheduledByTask.set(event.sessionOf, (scheduledByTask.get(event.sessionOf) ?? 0) + minutesOf(event));
  }

  const analyzed = tasks.map<AnalyzedTask>(task => {
    const scheduledMinutes = scheduledByTask.get(task.id) ?? 0;
    const splittable = task.splittable ?? preferences.allowSplitting;

    const base = {
      task,
      scheduledMinutes,
      splittable,
      overdue: !task.completed && task.dueDate < today,
    };

    if (!isIsoDate(task.dueDate)) {
      return {
        ...base,
        classification: 'invalid',
        reason: 'The due date is not a real date, so this task cannot be scheduled.',
      };
    }
    if (task.earliestStart && !isIsoDate(task.earliestStart)) {
      return {
        ...base,
        classification: 'invalid',
        reason: 'The earliest start date is not a real date, so this task cannot be scheduled.',
      };
    }
    if (task.earliestStart && task.earliestStart > task.dueDate) {
      return {
        ...base,
        classification: 'invalid',
        reason: 'The earliest start date falls after the deadline, so no valid day exists.',
      };
    }
    if (task.completed) {
      return {
        ...base,
        classification: 'completed',
        reason: 'Already completed, so there is nothing left to schedule.',
      };
    }

    const total = isValidDuration(task.durationMinutes) ? task.durationMinutes : undefined;
    let remaining: number | undefined;
    if (total !== undefined) {
      remaining = Math.max(0, Math.min(task.remainingMinutes ?? total, total));
    } else if (isValidDuration(task.remainingMinutes)) {
      // A remaining figure without a total is still usable work.
      remaining = task.remainingMinutes;
    }

    if (remaining === undefined) {
      return {
        ...base,
        classification: 'needs-duration',
        reason: 'No time estimate yet, so the Computer has to ask before placing this.',
      };
    }

    const leftover = remaining - scheduledMinutes;
    if (leftover <= 0) {
      return {
        ...base,
        classification: 'already-scheduled',
        remainingMinutes: 0,
        reason:
          scheduledMinutes > 0
            ? `Already fully scheduled: ${scheduledMinutes} minutes booked.`
            : 'No work remains on this task.',
      };
    }

    // A session shorter than the student's minimum cannot be placed honestly.
    const minimum = Math.max(
      isValidDuration(task.minSessionMinutes) ? task.minSessionMinutes : 0,
      preferences.minSessionMinutes,
    );
    if (minimum > leftover && !splittable) {
      return {
        ...base,
        classification: 'needs-duration',
        remainingMinutes: leftover,
        sessionMinutes: leftover,
        reason: `Only ${leftover} minutes of work remain, which is below the ${minimum}-minute session minimum.`,
      };
    }

    const sessionMinutes = splittable ? minimum : leftover;

    return {
      ...base,
      classification: base.overdue ? 'overdue' : 'ready',
      remainingMinutes: leftover,
      sessionMinutes,
      reason: base.overdue
        ? `Overdue by ${Math.abs(daysPast(task.dueDate, today))} day(s), with ${leftover} minutes of work left.`
        : `${leftover} minutes of work left, due ${task.dueDate}.`,
    };
  });

  if (analyzed.some(entry => entry.splittable)) {
    warnings.push('Some tasks can be split across more than one session.');
  }

  return {
    tasks: analyzed,
    eligible: analyzed.filter(entry =>
      entry.classification === 'ready' || entry.classification === 'overdue',
    ),
    needingInformation: analyzed.filter(entry =>
      entry.classification === 'needs-duration' || entry.classification === 'needs-deadline',
    ),
    warnings,
  };
}

function daysPast(dueDate: ISODate, today: ISODate): number {
  const due = Date.parse(`${dueDate}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(due) || Number.isNaN(now)) return 0;
  return Math.round((now - due) / (24 * 60 * 60 * 1000));
}
