/**
 * Conflict detector.
 *
 * Reports scheduling problems without changing anything. Hard conflicts mean the
 * schedule is not usable (work is double-booked, a session sits on a lecture, a
 * session is impossible). Soft conflicts mean the schedule works but is
 * unpleasant (no buffer, unsociable hour, a day packed too full).
 *
 * The two are never mixed: a soft violation can be accepted by the student, a
 * hard one cannot be accepted by anyone.
 */

import {
  daysBetween,
  weekdayOf,
  type Conflict,
  type ISODate,
  type ProposedSession,
  type SchedulingEvent,
  type SchedulingPreferences,
  type SchedulingTask,
} from '../types';

const overlapOf = (
  left: { startMinutes: number; endMinutes: number },
  right: { startMinutes: number; endMinutes: number },
): number => Math.max(0, Math.min(left.endMinutes, right.endMinutes) - Math.max(left.startMinutes, right.startMinutes));

export type DetectedConflicts = {
  hard: Conflict[];
  soft: Conflict[];
  all: Conflict[];
};

export function detectConflicts({
  sessions,
  events,
  tasks,
  preferences,
  today,
}: {
  /** Sessions being considered, including ones already on the calendar. */
  sessions: ProposedSession[];
  events: SchedulingEvent[];
  tasks: SchedulingTask[];
  preferences: SchedulingPreferences;
  today: ISODate;
}): DetectedConflicts {
  const conflicts: Conflict[] = [];
  const sessionIds = new Set(sessions.map(session => session.id));
  const taskById = new Map(tasks.map(task => [task.id, task]));

  /* ---------------------------- hard: overlaps ---------------------------- */

  // Session against any calendar event, including sessions already booked.
  for (const session of sessions) {
    for (const event of events) {
      if (sessionIds.has(event.id)) continue;
      if (event.date !== session.date) continue;
      const overlap = overlapOf(session, event);
      if (overlap <= 0) continue;
      conflicts.push({
        code: 'SESSION_OVERLAPS_EVENT',
        severity: 'hard',
        message: `"${taskById.get(session.taskId)?.title ?? 'A task'}" overlaps "${event.title}" by ${overlap} minutes.`,
        taskIds: [session.taskId],
        eventIds: [event.id],
        date: session.date,
        autoResolvable: true,
      });
    }
  }

  // Session against session: two pieces of work cannot share a minute.
  const sortedSessions = [...sessions].sort(
    (left, right) => left.date.localeCompare(right.date) || left.startMinutes - right.startMinutes,
  );
  for (let index = 0; index < sortedSessions.length; index += 1) {
    const current = sortedSessions[index];
    for (let other = index + 1; other < sortedSessions.length; other += 1) {
      const next = sortedSessions[other];
      if (next.date !== current.date) continue;
      const overlap = overlapOf(current, next);
      if (overlap <= 0) continue;
      conflicts.push({
        code: current.taskId === next.taskId ? 'DUPLICATE_SESSIONS' : 'SESSIONS_OVERLAP',
        severity: 'hard',
        message:
          current.taskId === next.taskId
            ? `Two sessions for "${taskById.get(current.taskId)?.title ?? 'a task'}" cover the same ${overlap} minutes.`
            : `Two sessions overlap by ${overlap} minutes on ${current.date}.`,
        taskIds: [current.taskId, next.taskId],
        eventIds: [],
        date: current.date,
        autoResolvable: true,
      });
    }
  }

  // Duplicate ids would make execution ambiguous.
  const seen = new Set<string>();
  for (const session of sessions) {
    if (seen.has(session.id)) {
      conflicts.push({
        code: 'DUPLICATE_SESSION_ID',
        severity: 'hard',
        message: `Two proposed sessions share the id "${session.id}".`,
        taskIds: [session.taskId],
        eventIds: [],
        date: session.date,
        autoResolvable: false,
      });
    }
    seen.add(session.id);
  }

  /* -------------------------- hard: invalid data -------------------------- */

  for (const session of sessions) {
    const length = session.endMinutes - session.startMinutes;
    if (length <= 0) {
      conflicts.push({
        code: 'INVALID_SESSION_LENGTH',
        severity: 'hard',
        message: 'A proposed session has no length.',
        taskIds: [session.taskId],
        eventIds: [],
        date: session.date,
        autoResolvable: false,
      });
    }
    if (session.startMinutes < 0 || session.endMinutes > 1440) {
      conflicts.push({
        code: 'SESSION_OUTSIDE_DAY',
        severity: 'hard',
        message: 'A proposed session starts or ends outside the day.',
        taskIds: [session.taskId],
        eventIds: [],
        date: session.date,
        autoResolvable: false,
      });
    }

    const task = taskById.get(session.taskId);
    if (!task) {
      conflicts.push({
        code: 'UNKNOWN_TASK',
        severity: 'hard',
        message: `A session refers to a task that is not in the planner ("${session.taskId}").`,
        taskIds: [session.taskId],
        eventIds: [],
        date: session.date,
        autoResolvable: false,
      });
      continue;
    }
    if (task.completed) {
      conflicts.push({
        code: 'COMPLETED_TASK_SCHEDULED',
        severity: 'hard',
        message: `"${task.title}" is completed but was still scheduled.`,
        taskIds: [task.id],
        eventIds: [],
        date: session.date,
        autoResolvable: false,
      });
    }
    if (session.date > task.dueDate) {
      conflicts.push({
        code: 'SESSION_AFTER_DEADLINE',
        severity: 'hard',
        message: `"${task.title}" is scheduled on ${session.date}, after its deadline of ${task.dueDate}.`,
        taskIds: [task.id],
        eventIds: [],
        date: session.date,
        autoResolvable: true,
      });
    }
    if (task.earliestStart && session.date < task.earliestStart) {
      conflicts.push({
        code: 'SESSION_BEFORE_EARLIEST_START',
        severity: 'hard',
        message: `"${task.title}" is scheduled before it may start (${task.earliestStart}).`,
        taskIds: [task.id],
        eventIds: [],
        date: session.date,
        autoResolvable: true,
      });
    }
    if (!preferences.availableDays.includes(weekdayOf(session.date))) {
      conflicts.push({
        code: 'SESSION_ON_UNAVAILABLE_DAY',
        severity: 'hard',
        message: `"${task.title}" is scheduled on a day marked unavailable.`,
        taskIds: [task.id],
        eventIds: [],
        date: session.date,
        autoResolvable: true,
      });
    }
  }

  // Total scheduled work must not exceed what remains for the task.
  const minutesByTask = new Map<string, number>();
  for (const session of sessions) {
    minutesByTask.set(session.taskId, (minutesByTask.get(session.taskId) ?? 0) + Math.max(0, session.endMinutes - session.startMinutes));
  }
  for (const [taskId, minutes] of minutesByTask) {
    const task = taskById.get(taskId);
    if (!task) continue;
    const total = typeof task.durationMinutes === 'number' ? task.durationMinutes : task.remainingMinutes;
    const alreadyScheduled = events
      .filter(event => event.sessionOf === taskId && !sessionIds.has(event.id))
      .reduce((sum, event) => sum + Math.max(0, event.endMinutes - event.startMinutes), 0);
    if (typeof total === 'number' && minutes + alreadyScheduled > total) {
      conflicts.push({
        code: 'OVER_ALLOCATED',
        severity: 'hard',
        message: `"${task.title}" would have ${minutes + alreadyScheduled} minutes booked but only ${total} minutes of work.`,
        taskIds: [taskId],
        eventIds: [],
        autoResolvable: true,
      });
    }
  }

  /* --------------------------- soft: preferences --------------------------- */

  for (const session of sessions) {
    const task = taskById.get(session.taskId);
    if (!task) continue;

    if (session.startMinutes < preferences.earliestStartMinutes || session.endMinutes > preferences.latestEndMinutes) {
      conflicts.push({
        code: 'OUTSIDE_WORKING_HOURS',
        severity: 'soft',
        message: `"${task.title}" falls outside the hours you set aside for work.`,
        taskIds: [task.id],
        eventIds: [],
        date: session.date,
        autoResolvable: true,
      });
    }

    if (session.startMinutes < 6 * 60 || session.startMinutes >= 22 * 60) {
      conflicts.push({
        code: 'UNSOCIABLE_HOUR',
        severity: 'soft',
        message: `"${task.title}" is scheduled at an unusual hour.`,
        taskIds: [task.id],
        eventIds: [],
        date: session.date,
        autoResolvable: true,
      });
    }

    const length = session.endMinutes - session.startMinutes;
    if (length < preferences.minSessionMinutes) {
      conflicts.push({
        code: 'SESSION_TOO_SHORT',
        severity: 'soft',
        message: `A ${length}-minute session is shorter than your ${preferences.minSessionMinutes}-minute minimum.`,
        taskIds: [task.id],
        eventIds: [],
        date: session.date,
        autoResolvable: true,
      });
    }
    if (length > preferences.maxSessionMinutes) {
      conflicts.push({
        code: 'SESSION_TOO_LONG',
        severity: 'soft',
        message: `A ${length}-minute session is longer than your ${preferences.maxSessionMinutes}-minute limit.`,
        taskIds: [task.id],
        eventIds: [],
        date: session.date,
        autoResolvable: true,
      });
    }

    // Buffer against neighbouring commitments on the same day.
    if (preferences.bufferMinutes > 0) {
      const neighbours = events.filter(event => event.date === session.date && !sessionIds.has(event.id));
      const tooClose = neighbours.some(other => {
        const gapAfter = session.startMinutes - other.endMinutes;
        const gapBefore = other.startMinutes - session.endMinutes;
        const gap = Math.max(gapAfter, gapBefore);
        return gap >= 0 && gap < preferences.bufferMinutes && overlapOf(session, other) === 0;
      });
      if (tooClose) {
        conflicts.push({
          code: 'BUFFER_VIOLATION',
          severity: 'soft',
          message: `"${task.title}" starts too soon after another commitment.`,
          taskIds: [task.id],
          eventIds: [],
          date: session.date,
          autoResolvable: true,
        });
      }
    }

    const taskPreference = task.preferredTimeOfDay ?? preferences.preferredTimeOfDay;
    if (taskPreference && taskPreference !== 'any') {
      const band = session.startMinutes < 12 * 60 ? 'morning' : session.startMinutes < 17 * 60 ? 'afternoon' : 'evening';
      if (band !== taskPreference) {
        conflicts.push({
          code: 'OUTSIDE_PREFERRED_TIME',
          severity: 'soft',
          message: `"${task.title}" is set for the ${band}, but the preference is ${taskPreference}.`,
          taskIds: [task.id],
          eventIds: [],
          date: session.date,
          autoResolvable: true,
        });
      }
    }
  }

  // Daily workload: how much proposed work lands on a single day.
  const minutesByDate = new Map<ISODate, number>();
  for (const session of sessions) {
    minutesByDate.set(session.date, (minutesByDate.get(session.date) ?? 0) + Math.max(0, session.endMinutes - session.startMinutes));
  }
  for (const [date, minutes] of minutesByDate) {
    if (preferences.maxDailyMinutes > 0 && minutes > preferences.maxDailyMinutes) {
      conflicts.push({
        code: 'DAILY_WORKLOAD_EXCEEDED',
        severity: 'soft',
        message: `${date} would hold ${minutes} minutes of work, over your ${preferences.maxDailyMinutes}-minute limit.`,
        taskIds: [],
        eventIds: [],
        date,
        autoResolvable: true,
      });
    }
  }

  const hard = conflicts.filter(conflict => conflict.severity === 'hard');
  const soft = conflicts.filter(conflict => conflict.severity === 'soft');
  return { hard, soft, all: conflicts };
}

/** True when any deadline is already in the past, for a plain warning. */
export const overdueTaskIds = (tasks: SchedulingTask[], today: ISODate): string[] =>
  tasks.filter(task => !task.completed && daysBetween(task.dueDate, today) > 0).map(task => task.id);
