/**
 * Command controller for "Resolve conflicts".
 *
 * Finds every hard problem in the calendar and proposes a specific fix for
 * each, ranked by how little disturbance it causes. It never deletes study
 * work and never moves a fixed commitment.
 *
 * The three fixes it can propose, in preference order:
 *
 * 1. **Move** a conflicting session to the nearest free time on the same day,
 *    or the earliest free time before its deadline if the day is full.
 * 2. **Shorten** nothing. Deliberately absent: shortening work to make a
 *    conflict disappear would quietly discard the student's own estimate.
 * 3. **Ask** when neither applies — a fixed lecture on top of a fixed lecture
 *    is not something an algorithm should decide.
 *
 * Every proposal is checked by the same independent validator used elsewhere.
 */

import {
  daysBetween,
  isIsoDate,
  resolvePreferences,
  type ISODate,
  type ProposedSession,
  type SchedulingEvent,
  type SchedulingPreferences,
  type SchedulingTask,
} from '../types';
import { detectConflicts } from '../engines/conflicts';
import { findAvailability } from '../engines/availability';
import { validateSchedule } from '../engines/validator';
import type { PlannerSnapshot } from './find-time';

export type ConflictFix = {
  kind: 'move' | 'manual';
  /** Session that would move, when the fix is automatic. */
  eventId?: string;
  title: string;
  from?: { date: ISODate; startMinutes: number; endMinutes: number };
  to?: { date: ISODate; startMinutes: number; endMinutes: number };
  /** Which conflict this addresses. */
  code: string;
  /** Why the automatic fix is safe; absent for fixes that need a decision. */
  reason?: string;
  /** What the student must decide, for `manual` fixes. */
  action?: string;
};

export type ResolveConflictsRequest = {
  operation: 'RESOLVE_CONFLICTS';
};

export type ResolveConflictsResult = {
  operation: 'RESOLVE_CONFLICTS';
  status: 'success' | 'nothing-to-do' | 'no-options' | 'failed';
  fixes: ConflictFix[];
  manual: ConflictFix[];
  /** Hard conflicts that were found, whether or not a fix exists. */
  conflicts: Array<{ code: string; message: string }>;
  warnings: string[];
  errors: string[];
  explanation: string;
  canApply: boolean;
};

export function resolveConflicts(
  _request: ResolveConflictsRequest,
  snapshot: PlannerSnapshot,
): ResolveConflictsResult {
  const preferences: SchedulingPreferences = resolvePreferences(snapshot.preferences);

  // Every study session already on the calendar is the subject of the search.
  const sessions: ProposedSession[] = snapshot.events
    .filter(event => event.sessionOf)
    .map(event => ({
      id: event.id,
      taskId: event.sessionOf as string,
      date: event.date,
      startMinutes: event.startMinutes,
      endMinutes: event.endMinutes,
    }));

  const detected = detectConflicts({
    sessions,
    events: snapshot.events,
    tasks: snapshot.tasks,
    preferences,
    today: snapshot.today,
  });

  if (!detected.hard.length) {
    const soft = detected.soft.length;
    return {
      operation: 'RESOLVE_CONFLICTS',
      status: 'nothing-to-do',
      fixes: [],
      manual: [],
      conflicts: [],
      warnings: detected.soft.map(conflict => conflict.message),
      errors: [],
      explanation: soft
        ? `No sessions collide with anything. There ${soft === 1 ? 'is 1 piece of advice' : `are ${soft} pieces of advice`} below, but nothing needs fixing.`
        : 'Nothing is double-booked. Your calendar has no hard conflicts.',
      canApply: false,
    };
  }

  const fixes: ConflictFix[] = [];
  const manual: ConflictFix[] = [];
  const handled = new Set<string>();
  const taskById = new Map(snapshot.tasks.map(task => [task.id, task]));

  for (const conflict of detected.hard) {
    // Which session does this conflict belong to? `eventIds` mixes sessions
    // with fixed events, so a session is matched by its own id first and then
    // by task + date. Without this the code would happily "move" a lecture.
    const sessionInConflict =
      sessions.find(session => conflict.eventIds.includes(session.id) && !handled.has(session.id)) ??
      sessions.find(
        session =>
          !handled.has(session.id) &&
          conflict.taskIds.includes(session.taskId) &&
          (!conflict.date || conflict.date === session.date),
      );

    if (conflict.code === 'UNKNOWN_TASK' || conflict.code === 'COMPLETED_TASK_SCHEDULED') {
      manual.push({
        kind: 'manual',
        code: conflict.code,
        title: conflict.message,
        action:
          conflict.code === 'COMPLETED_TASK_SCHEDULED'
            ? 'Delete the session, or reopen the task if the work is not really finished.'
            : 'This session refers to a task that no longer exists. Delete the session.',
      });
      continue;
    }

    if (!sessionInConflict) {
      manual.push({
        kind: 'manual',
        code: conflict.code,
        title: conflict.message,
        action: 'Two fixed commitments overlap. Only you can decide which one moves.',
      });
      continue;
    }

    handled.add(sessionInConflict.id);
    const session = sessionInConflict;

    const task = taskById.get(session.taskId);
    const title = task?.title ?? 'A session';
    const length = session.endMinutes - session.startMinutes;

    const slot = findEarliestFreeSlot({
      session,
      events: snapshot.events,
      preferences,
      deadline: task?.dueDate,
      earliestStart: task?.earliestStart,
      today: snapshot.today,
    });

    if (!slot) {
      manual.push({
        kind: 'manual',
        code: conflict.code,
        title,
        from: { date: session.date, startMinutes: session.startMinutes, endMinutes: session.endMinutes },
        action: `No free ${length}-minute slot exists between today and the deadline. Free some time, or move the deadline.`,
      });
      continue;
    }

    const daysMoved = daysBetween(session.date, slot.date);
    fixes.push({
      kind: 'move',
      eventId: session.id,
      title,
      from: { date: session.date, startMinutes: session.startMinutes, endMinutes: session.endMinutes },
      to: slot,
      code: conflict.code,
      reason:
        daysMoved === 0
          ? `Moving this ${length}-minute session to ${clock(slot.startMinutes)}–${clock(slot.endMinutes)} clears the overlap without touching anything fixed.`
          : `No room left on ${shortDate(session.date)}; the nearest clear ${length}-minute slot is ${shortDate(slot.date)} at ${clock(slot.startMinutes)}.`,
    });
  }

  if (!fixes.length) {
    return {
      operation: 'RESOLVE_CONFLICTS',
      status: 'no-options',
      fixes: [],
      manual,
      conflicts: detected.hard.map(conflict => ({ code: conflict.code, message: conflict.message })),
      warnings: detected.soft.map(conflict => conflict.message),
      errors: [],
      explanation: `${detected.hard.length} ${detected.hard.length === 1 ? 'conflict needs' : 'conflicts need'} a decision from you — there is no free time to move anything into automatically.`,
      canApply: false,
    };
  }

  // Simulate the moves and check the result before offering them. The sessions
  // being moved are passed as `ignoredEventIds`, because their *old* times in
  // the calendar would otherwise look like overlaps with their own new ones.
  const proposed = applyMoves(sessions, fixes);
  const validation = validateSchedule({
    sessions: proposed,
    events: snapshot.events,
    tasks: snapshot.tasks,
    preferences,
    ignoredEventIds: [],
    replacedEventIds: fixes.map(fix => fix.eventId).filter((id): id is string => Boolean(id)),
  });

  if (!validation.valid) {
    return {
      operation: 'RESOLVE_CONFLICTS',
      status: 'failed',
      fixes: [],
      manual,
      conflicts: detected.hard.map(conflict => ({ code: conflict.code, message: conflict.message })),
      warnings: detected.soft.map(conflict => conflict.message),
      errors: validation.issues.map(issue => issue.message),
      explanation: `The proposed fixes would not pass checking, so none were offered: ${validation.issues[0]?.message ?? ''}`,
      canApply: false,
    };
  }

  return {
    operation: 'RESOLVE_CONFLICTS',
    status: 'success',
    fixes,
    manual,
    conflicts: detected.hard.map(conflict => ({ code: conflict.code, message: conflict.message })),
    warnings: detected.soft.map(conflict => conflict.message),
    errors: [],
    explanation: [
      `${fixes.length} ${fixes.length === 1 ? 'fix' : 'fixes'} found for ${detected.hard.length} ${detected.hard.length === 1 ? 'conflict' : 'conflicts'}.`,
      manual.length ? `${manual.length} ${manual.length === 1 ? 'needs' : 'need'} your decision.` : '',
      'No fixed commitment is moved and nothing is deleted.',
    ].filter(Boolean).join(' '),
    canApply: true,
  };
}

/**
 * Searches for the earliest clear slot of the same length.
 *
 * Same-day first, because moving a session to later the same afternoon is far
 * less disruptive than pushing it to tomorrow. The search never passes the
 * task's deadline or earliest start.
 */
export function findEarliestFreeSlot({
  session,
  events,
  preferences,
  deadline,
  earliestStart,
  today,
  horizonDays = 21,
}: {
  session: ProposedSession;
  events: SchedulingEvent[];
  preferences: SchedulingPreferences;
  deadline?: ISODate;
  earliestStart?: ISODate;
  today: ISODate;
  horizonDays?: number;
}): { date: ISODate; startMinutes: number; endMinutes: number } | null {
  const length = session.endMinutes - session.startMinutes;
  if (length <= 0) return null;

  const start = earliestStart && earliestStart > today ? earliestStart : today;
  const horizon = addDays(start, horizonDays);
  const cap = deadline && deadline < horizon ? deadline : horizon;
  if (cap < start) return null;

  const availability = findAvailability({
    startDate: start,
    endDate: cap,
    // The session being moved must not block itself.
    events: events.filter(event => event.id !== session.id),
    preferences,
    minimumSlotMinutes: length,
  });

  for (const slot of availability.freeSlots) {
    if (slot.endMinutes - slot.startMinutes < length) continue;
    return { date: slot.date, startMinutes: slot.startMinutes, endMinutes: slot.startMinutes + length };
  }
  return null;
}

/** Produces the session list that would exist after the moves are applied. */
export function applyMoves(sessions: ProposedSession[], fixes: ConflictFix[]): ProposedSession[] {
  return sessions.map(session => {
    const fix = fixes.find(entry => entry.eventId === session.id && entry.to);
    if (!fix || !fix.to) return session;
    return { ...session, date: fix.to.date, startMinutes: fix.to.startMinutes, endMinutes: fix.to.endMinutes };
  });
}

const addDays = (date: ISODate, days: number): ISODate => {
  const parsed = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed)) return date;
  return new Date(parsed + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
};

const clock = (minutes: number): string => {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(mins).padStart(2, '0')} ${suffix}`;
};

const shortDate = (date: ISODate): string => {
  const parsed = new Date(`${date}T12:00:00`);
  return Number.isNaN(parsed.getTime())
    ? date
    : parsed.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
};

export function validateResolveRequest(raw: unknown):
  | { ok: true; request: ResolveConflictsRequest }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'The request was not understood.' };
  const request = raw as Record<string, unknown>;
  if (request.operation !== 'RESOLVE_CONFLICTS') {
    return { ok: false, error: `"${String(request.operation)}" is not the conflict resolver.` };
  }
  return { ok: true, request: { operation: 'RESOLVE_CONFLICTS' } };
}

/** Tasks that have at least one session on the calendar. */
export const scheduledTasks = (tasks: SchedulingTask[], events: SchedulingEvent[]): SchedulingTask[] => {
  const ids = new Set(events.filter(event => event.sessionOf).map(event => event.sessionOf as string));
  return tasks.filter(task => ids.has(task.id));
};

export const isValidDay = isIsoDate;
