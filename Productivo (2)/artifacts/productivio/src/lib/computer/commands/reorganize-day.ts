/**
 * Command controller for "Reorganize my day".
 *
 * Takes one day that has gone wrong — sessions overlapping each other, a task
 * running past midnight, whatever — and finds a tidier arrangement of the
 * *movable* work on that day.
 *
 * Rules that this operation treats as absolute:
 *
 * - Fixed commitments (lectures, appointments) never move. Only events that are
 *   study sessions belonging to a task are candidates.
 * - A session keeps its length. The operation rearranges, it does not shrink
 *   someone's work to make the numbers look better.
 * - Every session stays on the same day, so "reorganize today" cannot quietly
 *   push work into next week.
 * - If a session cannot be placed anywhere, it is reported as unscheduled and
 *   left exactly where it is rather than deleted.
 *
 * The output is a set of moves plus, where a new slot cannot be found for a
 * session that is currently colliding, a set of removals the student sees in
 * the preview. Nothing is written here.
 */

import {
  isIsoDate,
  resolvePreferences,
  weekdayOf,
  type ISODate,
  type ProposedSession,
  type SchedulingEvent,
  type SchedulingPreferences,
  type SchedulingTask,
  type UnscheduledItem,
} from '../types';
import { findAvailability } from '../engines/availability';
import { detectConflicts } from '../engines/conflicts';
import { validateSchedule } from '../engines/validator';
import type { PlannerSnapshot } from './find-time';

export type ReorganizeMove = {
  eventId: string;
  title: string;
  from: { date: ISODate; startMinutes: number; endMinutes: number };
  to: { date: ISODate; startMinutes: number; endMinutes: number };
  reason: string;
};

export type ReorganizeDayRequest = {
  operation: 'REORGANIZE_DAY';
  /** Defaults to today. */
  date?: ISODate;
};

export type ReorganizeDayResult = {
  operation: 'REORGANIZE_DAY';
  status: 'success' | 'nothing-to-do' | 'no-options' | 'failed';
  date: ISODate;
  moves: ReorganizeMove[];
  /** Sessions whose time could not be improved, with the reason. */
  unscheduled: UnscheduledItem[];
  warnings: string[];
  errors: string[];
  explanation: string;
  canApply: boolean;
};

/** Sessions on a date that the Computer is allowed to move. */
export const movableSessions = (events: SchedulingEvent[], date: ISODate): SchedulingEvent[] =>
  events.filter(event => event.date === date && Boolean(event.sessionOf));

export function reorganizeDay(
  request: ReorganizeDayRequest,
  snapshot: PlannerSnapshot,
): ReorganizeDayResult {
  const date = request.date ?? snapshot.today;
  if (!isIsoDate(date)) {
    return {
      operation: 'REORGANIZE_DAY',
      status: 'failed',
      date,
      moves: [],
      unscheduled: [],
      warnings: [],
      errors: ['That is not a real date.'],
      explanation: 'That is not a real date, so nothing was reorganised.',
      canApply: false,
    };
  }

  const preferences: SchedulingPreferences = resolvePreferences(snapshot.preferences);

  if (!preferences.availableDays.includes(weekdayOf(date))) {
    const movable = movableSessions(snapshot.events, date);
    return {
      operation: 'REORGANIZE_DAY',
      status: 'nothing-to-do',
      date,
      moves: [],
      unscheduled: [],
      warnings: [],
      errors: [],
      explanation: movable.length
        ? `${date} is marked as a day off, so nothing here will be reshuffled. Change your available days to plan it.`
        : `${date} is marked as a day off and has no sessions, so there is nothing to reorganise.`,
      canApply: false,
    };
  }

  const taskById = new Map(snapshot.tasks.map(task => [task.id, task]));
  const sessions = movableSessions(snapshot.events, date);
  const fixed = snapshot.events.filter(event => event.date === date && !event.sessionOf);

  if (!sessions.length) {
    return {
      operation: 'REORGANIZE_DAY',
      status: 'nothing-to-do',
      date,
      moves: [],
      unscheduled: [],
      warnings: [],
      errors: [],
      explanation: fixed.length
        ? `${date} has ${fixed.length} fixed ${fixed.length === 1 ? 'commitment' : 'commitments'} but no study sessions to rearrange. Use "Find a suitable time" to add some.`
        : `There are no study sessions on ${date} to rearrange.`,
      canApply: false,
    };
  }

  // Does anything actually need fixing? If the day is already clean, say so
  // instead of shuffling work around for no reason.
  const existing = sessions.map(event => ({
    id: event.id,
    taskId: event.sessionOf as string,
    date: event.date,
    startMinutes: event.startMinutes,
    endMinutes: event.endMinutes,
  }));
  const problems = detectConflicts({
    sessions: existing,
    events: snapshot.events,
    tasks: snapshot.tasks,
    preferences,
    today: snapshot.today,
  });

  if (problems.hard.length === 0) {
    return {
      operation: 'REORGANIZE_DAY',
      status: 'nothing-to-do',
      date,
      moves: [],
      unscheduled: [],
      warnings: problems.soft.map(conflict => conflict.message),
      errors: [],
      explanation: `${date} is already in order. ${sessions.length} ${sessions.length === 1 ? 'session is' : 'sessions are'} clear of your other commitments, so nothing was moved.`,
      canApply: false,
    };
  }

  // Plan the day from scratch: fixed commitments are busy, movable work is not.
  const withoutSessions: SchedulingEvent[] = snapshot.events.filter(
    event => !sessions.some(session => session.id === event.id),
  );

  const availability = findAvailability({
    startDate: date,
    endDate: date,
    events: withoutSessions,
    preferences,
    minimumSlotMinutes: 1,
  });

  const ordered = [...sessions].sort(
    (left, right) => left.startMinutes - right.startMinutes || left.id.localeCompare(right.id),
  );

  const moves: ReorganizeMove[] = [];
  const unscheduled: UnscheduledItem[] = [];
  // Every block already claimed on the day: fixed commitments plus placed work.
  const taken: Array<{ startMinutes: number; endMinutes: number }> = fixed.map(event => ({
    startMinutes: event.startMinutes,
    endMinutes: event.endMinutes,
  }));

  for (const session of ordered) {
    const length = session.endMinutes - session.startMinutes;
    const task = session.sessionOf ? taskById.get(session.sessionOf) : undefined;
    const title = session.title;

    if (!session.sessionOf || !task) {
      unscheduled.push({
        taskId: session.sessionOf ?? '',
        title,
        reason: 'This session is not linked to a task, so it was left where it is.',
      });
      continue;
    }

    // Prefer keeping the session where it is when that still works: moving
    // something that is already fine just because it appears later in a list
    // would be busywork.
    const fitsHere = !taken.some(
      block => session.startMinutes < block.endMinutes && block.startMinutes < session.endMinutes,
    );

    if (fitsHere) {
      taken.push({ startMinutes: session.startMinutes, endMinutes: session.endMinutes });
      continue;
    }

    const slot = earliestSlot(availability.freeSlots, taken, length);
    if (!slot) {
      unscheduled.push({
        taskId: task.id,
        title,
        reason: `A ${length}-minute session has nowhere to go on ${date} once fixed commitments are respected.`,
        suggestion: 'Free up some time on this day, or make the task splittable so it can be broken into shorter sessions.',
      });
      continue;
    }

    taken.push(slot);

    moves.push({
      eventId: session.id,
      title: task.title,
      from: { date: session.date, startMinutes: session.startMinutes, endMinutes: session.endMinutes },
      to: { date, startMinutes: slot.startMinutes, endMinutes: slot.endMinutes },
      reason: `${clock(session.startMinutes)}–${clock(session.endMinutes)} overlapped another commitment; ${clock(slot.startMinutes)}–${clock(slot.endMinutes)} is clear.`,
    });
  }

  if (!moves.length) {
    return {
      operation: 'REORGANIZE_DAY',
      status: 'no-options',
      date,
      moves: [],
      unscheduled,
      warnings: availability.warnings,
      errors: [],
      explanation: `There are conflicts on ${date} but no other arrangement that keeps every session's length within your working hours. Try widening your hours or allowing splitting.`,
      canApply: false,
    };
  }

  // Check the proposed day from the outside before offering it.
  const finalSessions: ProposedSession[] = sessions.map(session => {
    const move = moves.find(entry => entry.eventId === session.id);
    return {
      id: session.id,
      taskId: session.sessionOf as string,
      date,
      startMinutes: move ? move.to.startMinutes : session.startMinutes,
      endMinutes: move ? move.to.endMinutes : session.endMinutes,
    };
  });

  const validation = validateSchedule({
    sessions: finalSessions,
    events: withoutSessions,
    tasks: snapshot.tasks,
    preferences,
    // The moved sessions are already accounted for in `finalSessions`; their
    // old positions must not be treated as obstacles.
    ignoredEventIds: [],
    replacedEventIds: moves.map(move => move.eventId),
  });

  if (!validation.valid) {
    return {
      operation: 'REORGANIZE_DAY',
      status: 'failed',
      date,
      moves: [],
      unscheduled,
      warnings: availability.warnings,
      errors: validation.issues.map(issue => issue.message),
      explanation: `The rearranged day did not pass checking, so it was not offered: ${validation.issues[0]?.message ?? ''}`,
      canApply: false,
    };
  }

  return {
    operation: 'REORGANIZE_DAY',
    status: 'success',
    date,
    moves,
    unscheduled,
    warnings: availability.warnings,
    errors: [],
    explanation: `${moves.length} of ${sessions.length} ${sessions.length === 1 ? 'session' : 'sessions'} moved on ${shortDate(date)} to clear ${problems.hard.length} ${problems.hard.length === 1 ? 'conflict' : 'conflicts'}. Fixed commitments on this day were left untouched.`,
    canApply: true,
  };
}

/**
 * Finds the earliest free start for a session of `length` minutes.
 *
 * Walks each gap at 5-minute steps, skipping any offset that would collide with
 * a block already claimed on the day. Stepping rather than assuming the gap
 * starts free is what lets a later session use the tail of a gap that an
 * earlier session has already taken the head of.
 */
const earliestSlot = (
  slots: Array<{ startMinutes: number; endMinutes: number }>,
  taken: Array<{ startMinutes: number; endMinutes: number }>,
  length: number,
): { startMinutes: number; endMinutes: number } | null => {
  const STEP = 5;
  for (const slot of slots) {
    if (slot.endMinutes - slot.startMinutes < length) continue;
    // Align to the first step boundary at or after the gap start.
    const aligned = Math.ceil(slot.startMinutes / STEP) * STEP;
    for (let start = aligned; start + length <= slot.endMinutes; start += STEP) {
      const end = start + length;
      const collides = taken.some(block => start < block.endMinutes && block.startMinutes < end);
      if (!collides) return { startMinutes: start, endMinutes: end };
    }
  }
  return null;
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
    : parsed.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
};

export function validateReorganizeRequest(raw: unknown):
  | { ok: true; request: ReorganizeDayRequest }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'The request was not understood.' };
  const request = raw as Record<string, unknown>;
  if (request.operation !== 'REORGANIZE_DAY') {
    return { ok: false, error: `"${String(request.operation)}" is not the day reorganiser.` };
  }
  if (request.date !== undefined) {
    if (typeof request.date !== 'string' || !isIsoDate(request.date)) {
      return { ok: false, error: 'Choose a real date to reorganise.' };
    }
  }
  return {
    ok: true,
    request: { operation: 'REORGANIZE_DAY', date: request.date as string | undefined },
  };
}

/** Exposed so the UI can label the day honestly. */
export const dayLabel = (date: ISODate): string => shortDate(date);

/** Tasks on the day being reorganised, for the preview header. */
export const tasksOnDay = (tasks: SchedulingTask[], events: SchedulingEvent[], date: ISODate): SchedulingTask[] => {
  const ids = new Set(events.filter(event => event.date === date && event.sessionOf).map(event => event.sessionOf));
  return tasks.filter(task => ids.has(task.id));
};
