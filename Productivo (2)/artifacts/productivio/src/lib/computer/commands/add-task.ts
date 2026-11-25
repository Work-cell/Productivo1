/**
 * Command controller for "Add a new task".
 *
 * Captures work properly — title, deadline, estimate, and the optional
 * scheduling hints — and validates it before anything is created. The point of
 * this operation is that the Computer does not invent a duration: without an
 * estimate it asks, exactly as the other operations do when they meet a task
 * with no duration.
 *
 * This controller only produces a task *draft* plus, when requested, a checked
 * proposal for where it should go. Writing is the caller's job.
 */

import { isIsoDate, type ISODate, type SchedulingTask } from '../types';
import { findSuitableTime, type PlannerSnapshot } from './find-time';
import { validateSchedule } from '../engines/validator';
import { detectConflicts } from '../engines/conflicts';
import { resolvePreferences } from '../types';
import type { ProposedSession } from '../types';

export type AddTaskInput = {
  title: string;
  dueDate: ISODate;
  durationMinutes?: number;
  priority?: SchedulingTask['priority'];
  projectId?: string;
  earliestStart?: ISODate;
  preferredTimeOfDay?: SchedulingTask['preferredTimeOfDay'];
  splittable?: boolean;
};

export type AddTaskRequest = {
  operation: 'ADD_TASK';
  /** The draft as typed by the student. */
  draft: Partial<AddTaskInput>;
  /** Whether to also propose a time. Defaults to true. */
  scheduleIt?: boolean;
};

export type AddTaskResult = {
  operation: 'ADD_TASK';
  status: 'success' | 'needs-input' | 'no-options' | 'failed';
  /** The validated task, only present when status is success. */
  task: SchedulingTask | null;
  /** Suggested placement, when one could be found and checked. */
  proposedSessions: ProposedSession[];
  /** Fields the student still has to fill in, in plain language. */
  missing: string[];
  warnings: string[];
  errors: string[];
  explanation: string;
  canApply: boolean;
};

const MAX_TITLE = 120;

/**
 * Validates a draft into a task.
 *
 * Returns every problem at once rather than the first, so the student is not
 * sent round the loop one error at a time.
 */
export function validateDraft(draft: Partial<AddTaskInput>, today: ISODate): {
  ok: boolean;
  task?: SchedulingTask;
  missing: string[];
  errors: string[];
} {
  const missing: string[] = [];
  const errors: string[] = [];

  const title = typeof draft.title === 'string' ? draft.title.trim() : '';
  if (!title) missing.push('A title');
  else if (title.length > MAX_TITLE) errors.push(`Keep the title under ${MAX_TITLE} characters.`);

  const dueDate = draft.dueDate;
  if (!dueDate) missing.push('A deadline');
  else if (!isIsoDate(dueDate)) errors.push('The deadline must be a real date.');
  else if (dueDate < today) errors.push('The deadline is in the past, so it could never be scheduled.');

  const duration = draft.durationMinutes;
  if (duration === undefined || duration === null) missing.push('How long it will take');
  else if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0) {
    errors.push('The time estimate must be a positive number of minutes.');
  } else if (duration > 24 * 60) {
    errors.push('A single task cannot take more than 24 hours; split it into smaller tasks.');
  }

  if (draft.earliestStart) {
    if (!isIsoDate(draft.earliestStart)) errors.push('The earliest start must be a real date.');
    else if (isIsoDate(dueDate) && draft.earliestStart > dueDate) {
      errors.push('The earliest start is after the deadline, so no valid day exists.');
    }
  }

  if (errors.length || missing.length) {
    return { ok: false, missing, errors };
  }

  return {
    ok: true,
    missing: [],
    errors: [],
    task: {
      id: '',
      title: title.slice(0, MAX_TITLE),
      dueDate: dueDate as ISODate,
      priority: draft.priority ?? 'medium',
      completed: false,
      projectId: draft.projectId,
      durationMinutes: duration as number,
      remainingMinutes: duration as number,
      earliestStart: draft.earliestStart,
      preferredTimeOfDay: draft.preferredTimeOfDay,
      splittable: draft.splittable,
    },
  };
}

export function addTask(request: AddTaskRequest, snapshot: PlannerSnapshot): AddTaskResult {
  const validation = validateDraft(request.draft, snapshot.today);

  if (!validation.ok) {
    return {
      operation: 'ADD_TASK',
      status: validation.missing.length ? 'needs-input' : 'failed',
      task: null,
      proposedSessions: [],
      missing: validation.missing,
      warnings: [],
      errors: validation.errors,
      explanation: validation.missing.length
        ? `Still needed: ${validation.missing.join(', ').toLowerCase()}.`
        : validation.errors[0],
      canApply: false,
    };
  }

  const task = validation.task as SchedulingTask;
  const preferences = resolvePreferences(snapshot.preferences);

  if (request.scheduleIt === false) {
    return {
      operation: 'ADD_TASK',
      status: 'success',
      task,
      proposedSessions: [],
      missing: [],
      warnings: [],
      errors: [],
      explanation: `"${task.title}" is ready to add.`,
      canApply: true,
    };
  }

  // Reuse the find-a-time controller so a new task is placed by exactly the
  // same rules as an existing one.
  const withDraft: PlannerSnapshot = {
    ...snapshot,
    tasks: [...snapshot.tasks, { ...task, id: '__draft__' }],
  };

  const placement = findSuitableTime(
    { operation: 'FIND_SUITABLE_TIME', taskId: '__draft__' },
    withDraft,
  );

  if (placement.status === 'success' && placement.proposedSessions.length) {
    const sessions = placement.proposedSessions.map(session => ({ ...session, taskId: task.id }));
    const finalValidation = validateSchedule({
      sessions,
      events: snapshot.events,
      tasks: [...snapshot.tasks, task],
      preferences,
    });
    const conflicts = detectConflicts({
      sessions,
      events: snapshot.events,
      tasks: [...snapshot.tasks, task],
      preferences,
      today: snapshot.today,
    });

    if (!finalValidation.valid || conflicts.hard.length) {
      return {
        operation: 'ADD_TASK',
        status: 'no-options',
        task,
        proposedSessions: [],
        missing: [],
        warnings: [],
        errors: [],
        explanation: `"${task.title}" can be added, but the suggested time did not pass checking, so no placement was offered.`,
        canApply: true,
      };
    }

    return {
      operation: 'ADD_TASK',
      status: 'success',
      task,
      proposedSessions: sessions,
      missing: [],
      warnings: placement.warnings,
      errors: [],
      explanation: `"${task.title}" is ready: ${task.durationMinutes} minutes, due ${task.dueDate}. ${placement.explanation}`,
      canApply: true,
    };
  }

  // The task is still worth adding even when no slot fits today.
  return {
    operation: 'ADD_TASK',
    status: 'no-options',
    task,
    proposedSessions: [],
    missing: [],
    warnings: placement.warnings,
    errors: [],
    explanation: `"${task.title}" is ready to add, but no suitable time was free before its deadline. You can add it and place it later. ${placement.explanation}`,
    canApply: true,
  };
}

export function validateAddTaskRequest(raw: unknown):
  | { ok: true; request: AddTaskRequest }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'The request was not understood.' };
  const request = raw as Record<string, unknown>;
  if (request.operation !== 'ADD_TASK') {
    return { ok: false, error: `"${String(request.operation)}" is not the task creator.` };
  }
  if (!request.draft || typeof request.draft !== 'object') {
    return { ok: false, error: 'Fill in the task details first.' };
  }
  return {
    ok: true,
    request: {
      operation: 'ADD_TASK',
      draft: request.draft as Partial<AddTaskInput>,
      scheduleIt: request.scheduleIt === undefined ? true : Boolean(request.scheduleIt),
    },
  };
}

/** Sensible starting values for the form; never a made-up requirement. */
export const blankDraft = (today: ISODate): AddTaskInput => ({
  title: '',
  dueDate: addDays(today, 7),
  durationMinutes: undefined,
  priority: 'medium',
  splittable: false,
});

const addDays = (date: ISODate, days: number): ISODate => {
  const parsed = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed)) return date;
  return new Date(parsed + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
};
