/**
 * Schedule validator.
 *
 * This exists so the optimizer cannot certify its own work. It receives a
 * finished proposal and checks it from scratch against the recorded calendar
 * state, with no knowledge of how the proposal was produced or which rules the
 * optimizer believes it followed.
 *
 * Anything ambiguous is treated as a failure rather than a pass: a validator
 * that quietly approves is worse than no validator at all.
 */

import {
  localTimeExists,
  weekdayOf,
  type ISODate,
  type ProposedSession,
  type SchedulingEvent,
  type SchedulingPreferences,
  type SchedulingTask,
} from '../types';

export type ValidationIssue = {
  code: string;
  message: string;
  taskIds: string[];
  sessionIds: string[];
};

export type ValidationResult = {
  valid: boolean;
  issues: ValidationIssue[];
  /** Minutes the proposal would book per task, for the preview. */
  minutesByTask: Record<string, number>;
  minutesByDate: Record<string, number>;
};

export function validateSchedule({
  sessions,
  events,
  tasks,
  preferences,
  ignoredEventIds = [],
  replacedEventIds = [],
}: {
  sessions: ProposedSession[];
  /** Calendar events as they are now. */
  events: SchedulingEvent[];
  tasks: SchedulingTask[];
  preferences: SchedulingPreferences;
  /**
   * Events the operation must leave alone. They are skipped when checking
   * overlaps *and* verified to still exist, so a proposal that quietly deletes
   * a lecture is caught.
   */
  ignoredEventIds?: string[];
  /**
   * Events whose old position is superseded by a session in this proposal.
   * They are skipped when checking overlaps, but — unlike ignored events — are
   * not required to be present, because the caller may already have removed
   * them from the list it passed in.
   */
  replacedEventIds?: string[];
}): ValidationResult {
  const issues: ValidationIssue[] = [];
  const taskById = new Map(tasks.map(task => [task.id, task]));
  const existingIds = new Set(events.map(event => event.id));
  const ignored = new Set(ignoredEventIds);
  const replaced = new Set(replacedEventIds);
  // Identifies sessions in this proposal by what they cover, so an existing
  // event describing the same time is not counted twice.
  const sessionIdsByTask = new Set(
    sessions.map(session => `${session.taskId}:${session.date}:${session.startMinutes}:${session.endMinutes}`),
  );

  const minutesByTask: Record<string, number> = {};
  const minutesByDate: Record<string, number> = {};

  const fail = (code: string, message: string, taskIds: string[] = [], sessionIds: string[] = []) => {
    issues.push({ code, message, taskIds, sessionIds });
  };

  /* ------------------------- structural soundness ------------------------- */

  const seenIds = new Set<string>();
  for (const session of sessions) {
    if (!session.id || typeof session.id !== 'string') {
      fail('MISSING_SESSION_ID', 'A proposed session has no id.');
      continue;
    }
    if (seenIds.has(session.id)) {
      fail('DUPLICATE_SESSION_ID', `Two sessions share the id "${session.id}".`, [session.taskId], [session.id]);
    }
    seenIds.add(session.id);

    if (!taskById.has(session.taskId)) {
      fail('UNKNOWN_TASK', `A session refers to task "${session.taskId}", which is not in the planner.`, [session.taskId], [session.id]);
      continue;
    }

    const length = session.endMinutes - session.startMinutes;
    if (!Number.isFinite(length) || length <= 0) {
      fail('INVALID_SESSION_LENGTH', 'A proposed session has no positive length.', [session.taskId], [session.id]);
      continue;
    }
    if (session.startMinutes < 0 || session.endMinutes > 1440) {
      fail('SESSION_OUTSIDE_DAY', 'A proposed session falls outside the day.', [session.taskId], [session.id]);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(session.date)) {
      fail('INVALID_SESSION_DATE', 'A proposed session has an invalid date.', [session.taskId], [session.id]);
      continue;
    }
    // A wall-clock time that does not exist (spring-forward) cannot be sat in.
    if (!localTimeExists(session.date, session.startMinutes) || !localTimeExists(session.date, session.endMinutes === 1440 ? 1439 : session.endMinutes)) {
      fail('NONEXISTENT_LOCAL_TIME', `A session on ${session.date} falls in a time that does not exist.`, [session.taskId], [session.id]);
    }
  }

  /* --------------------------- task-level rules --------------------------- */

  for (const session of sessions) {
    const task = taskById.get(session.taskId);
    if (!task) continue;

    if (task.completed) {
      fail('COMPLETED_TASK_SCHEDULED', `"${task.title}" is completed and cannot be scheduled again.`, [task.id], [session.id]);
    }
    if (session.date > task.dueDate) {
      fail('SESSION_AFTER_DEADLINE', `"${task.title}" is scheduled after its deadline.`, [task.id], [session.id]);
    }
    if (task.earliestStart && session.date < task.earliestStart) {
      fail('SESSION_BEFORE_EARLIEST_START', `"${task.title}" is scheduled before it may start.`, [task.id], [session.id]);
    }
    if (!preferences.availableDays.includes(weekdayOf(session.date))) {
      fail('UNAVAILABLE_DAY', `"${task.title}" is scheduled on a day that is not available.`, [task.id], [session.id]);
    }
    const length = session.endMinutes - session.startMinutes;
    if (length > 0 && length < preferences.minSessionMinutes) {
      fail(
        'SESSION_BELOW_MINIMUM',
        `A ${length}-minute session for "${task.title}" is below the ${preferences.minSessionMinutes}-minute minimum.`,
        [task.id],
        [session.id],
      );
    }

    minutesByTask[task.id] = (minutesByTask[task.id] ?? 0) + Math.max(0, length);
    minutesByDate[session.date] = (minutesByDate[session.date] ?? 0) + Math.max(0, length);
  }

  /* --------------------------- over-allocation --------------------------- */

  for (const [taskId, minutes] of Object.entries(minutesByTask)) {
    const task = taskById.get(taskId);
    if (!task) continue;
    const total = typeof task.durationMinutes === 'number' ? task.durationMinutes : task.remainingMinutes;
    if (typeof total !== 'number') continue;
    // Sessions in this proposal are counted once, from `minutesByTask`. An
    // event that is simply being relocated must not also be counted at its old
    // position, or a move would look like an over-allocation.
    const alreadyBooked = events
      .filter(event => event.sessionOf === taskId)
      .filter(event => !replaced.has(event.id))
      .filter(event => !sessionIdsByTask.has(`${taskId}:${event.date}:${event.startMinutes}:${event.endMinutes}`))
      .reduce((sum, event) => sum + Math.max(0, event.endMinutes - event.startMinutes), 0);
    if (minutes + alreadyBooked > total) {
      fail(
        'OVER_ALLOCATED',
        `"${task.title}" would have ${minutes + alreadyBooked} minutes booked against ${total} minutes of work.`,
        [taskId],
      );
    }
  }

  /* ----------------------------- overlaps ------------------------------- */

  const byDate = new Map<ISODate, ProposedSession[]>();
  for (const session of sessions) {
    const list = byDate.get(session.date) ?? [];
    list.push(session);
    byDate.set(session.date, list);
  }

  for (const [date, list] of byDate) {
    const sorted = [...list].sort((left, right) => left.startMinutes - right.startMinutes);
    for (let index = 0; index < sorted.length; index += 1) {
      const current = sorted[index];
      for (let other = index + 1; other < sorted.length; other += 1) {
        const next = sorted[other];
        if (next.startMinutes >= current.endMinutes) break;
        fail(
          current.taskId === next.taskId ? 'DUPLICATE_SESSIONS' : 'SESSIONS_OVERLAP',
          current.taskId === next.taskId
            ? `Two sessions for "${taskById.get(current.taskId)?.title ?? 'a task'}" overlap on ${date}.`
            : `Two sessions overlap on ${date}.`,
          [current.taskId, next.taskId],
          [current.id, next.id],
        );
      }
    }
  }

  // Sessions must not land on top of existing calendar commitments.
  for (const session of sessions) {
    for (const event of events) {
      if (ignored.has(event.id) || replaced.has(event.id)) continue;
      if (event.date !== session.date) continue;
      const overlap = Math.min(session.endMinutes, event.endMinutes) - Math.max(session.startMinutes, event.startMinutes);
      if (overlap > 0) {
        fail(
          'SESSION_OVERLAPS_EVENT',
          `A session for "${taskById.get(session.taskId)?.title ?? 'a task'}" overlaps "${event.title}" by ${overlap} minutes.`,
          [session.taskId],
          [session.id],
        );
      }
    }
  }

  /* ------------- fixed events must not be touched by the proposal --------- */

  // The proposal only ever *adds* sessions, so any existing event it names must
  // still be present. Checking this catches a proposal built against a stale
  // calendar and, more importantly, one that would quietly remove a lecture.
  for (const eventId of ignored) {
    if (existingIds.has(eventId)) continue;
    fail('FIXED_EVENT_MODIFIED', `Fixed event "${eventId}" is missing from the calendar.`, [], []);
  }

  return {
    valid: issues.length === 0,
    issues,
    minutesByTask,
    minutesByDate,
  };
}
