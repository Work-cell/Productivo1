/**
 * Availability finder.
 *
 * Turns "existing commitments" plus "the hours the student is willing to work"
 * into gaps the Computer can actually use. The one absolute rule: occupied time
 * is never reported as free. Anything ambiguous (an event that ends before it
 * starts, an impossible date) is skipped and reported rather than guessed at.
 *
 * Sessions already on the calendar are treated as occupied just like fixed
 * events, which is what stops two sessions landing in the same slot.
 */

import {
  dateRange,
  localTimeExists,
  weekdayOf,
  type ISODate,
  type SchedulingEvent,
  type SchedulingPreferences,
  type TimeSlot,
} from '../types';

export type OccupiedInterval = {
  date: ISODate;
  startMinutes: number;
  endMinutes: number;
  eventId: string;
};

export type AvailabilityResult = {
  /** Free gaps, per day, already carrying buffers and minimum length. */
  freeSlots: TimeSlot[];
  occupied: OccupiedInterval[];
  /** Events that could not be interpreted and were therefore ignored. */
  skippedEvents: Array<{ eventId: string; reason: string }>;
  warnings: string[];
};

/** Merges overlapping or touching intervals, so gaps are computed against real busy blocks. */
export function mergeIntervals(
  intervals: Array<{ startMinutes: number; endMinutes: number }>,
): Array<{ startMinutes: number; endMinutes: number }> {
  const sorted = [...intervals]
    .filter(interval => interval.endMinutes > interval.startMinutes)
    .sort((left, right) => left.startMinutes - right.startMinutes || left.endMinutes - right.endMinutes);
  const merged: Array<{ startMinutes: number; endMinutes: number }> = [];
  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (last && interval.startMinutes <= last.endMinutes) {
      last.endMinutes = Math.max(last.endMinutes, interval.endMinutes);
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

/** Subtracts busy blocks from a working window. */
export function subtractIntervals(
  window: { startMinutes: number; endMinutes: number },
  busy: Array<{ startMinutes: number; endMinutes: number }>,
): Array<{ startMinutes: number; endMinutes: number }> {
  const gaps: Array<{ startMinutes: number; endMinutes: number }> = [];
  let cursor = window.startMinutes;
  for (const block of mergeIntervals(busy)) {
    if (block.endMinutes <= cursor) continue;
    if (block.startMinutes >= window.endMinutes) break;
    if (block.startMinutes > cursor) {
      gaps.push({ startMinutes: cursor, endMinutes: Math.min(block.startMinutes, window.endMinutes) });
    }
    cursor = Math.max(cursor, block.endMinutes);
    if (cursor >= window.endMinutes) break;
  }
  if (cursor < window.endMinutes) gaps.push({ startMinutes: cursor, endMinutes: window.endMinutes });
  return gaps.filter(gap => gap.endMinutes > gap.startMinutes);
}

/**
 * Applies a buffer around busy time.
 *
 * Buffers only pad existing commitments, never the edges of the working window,
 * because the window is a boundary the student chose rather than a meeting.
 */
const applyBuffer = (
  busy: Array<{ startMinutes: number; endMinutes: number }>,
  bufferMinutes: number,
  window: { startMinutes: number; endMinutes: number },
): Array<{ startMinutes: number; endMinutes: number }> =>
  busy.map(block => ({
    startMinutes: Math.max(window.startMinutes, block.startMinutes - bufferMinutes),
    endMinutes: Math.min(window.endMinutes, block.endMinutes + bufferMinutes),
  }));

/**
 * Computes free time for a date range.
 *
 * `minimumSlotMinutes` drops gaps too short to be useful; pass 1 to keep
 * everything. Events on days the student is unavailable still occupy their own
 * time but produce no slots, because there is no working window to subtract
 * from.
 */
export function findAvailability({
  startDate,
  endDate,
  events,
  preferences,
  minimumSlotMinutes = 1,
  notBefore,
}: {
  startDate: ISODate;
  endDate: ISODate;
  events: SchedulingEvent[];
  preferences: SchedulingPreferences;
  minimumSlotMinutes?: number;
  notBefore?: { date: ISODate; minutes: number };
}): AvailabilityResult {
  const warnings: string[] = [];
  const skippedEvents: AvailabilityResult['skippedEvents'] = [];
  const occupied: OccupiedInterval[] = [];

  const dates = dateRange(startDate, endDate);
  if (!dates.length) {
    return {
      freeSlots: [],
      occupied: [],
      skippedEvents: [],
      warnings: ['The date range is invalid or ends before it starts.'],
    };
  }

  const byDate = new Map<ISODate, Array<{ startMinutes: number; endMinutes: number; eventId: string }>>();
  for (const event of events) {
    if (!dates.includes(event.date)) continue;
    if (!Number.isFinite(event.startMinutes) || !Number.isFinite(event.endMinutes)) {
      skippedEvents.push({ eventId: event.id, reason: 'The event start or end time is not a number.' });
      continue;
    }
    if (event.endMinutes <= event.startMinutes) {
      skippedEvents.push({ eventId: event.id, reason: 'The event ends before it starts.' });
      continue;
    }
    if (event.startMinutes < 0 || event.endMinutes > 1440) {
      skippedEvents.push({ eventId: event.id, reason: 'The event falls outside a single day.' });
      continue;
    }
    const list = byDate.get(event.date) ?? [];
    list.push({ startMinutes: event.startMinutes, endMinutes: event.endMinutes, eventId: event.id });
    byDate.set(event.date, list);
    occupied.push({
      date: event.date,
      startMinutes: event.startMinutes,
      endMinutes: event.endMinutes,
      eventId: event.id,
    });
  }

  if (skippedEvents.length) {
    warnings.push(
      `${skippedEvents.length} calendar ${skippedEvents.length === 1 ? 'entry was' : 'entries were'} ignored because ${skippedEvents.length === 1 ? 'its' : 'their'} times are not usable.`,
    );
  }

  const freeSlots: TimeSlot[] = [];
  const window = {
    startMinutes: preferences.earliestStartMinutes,
    endMinutes: preferences.latestEndMinutes,
  };

  for (const date of dates) {
    if (!preferences.availableDays.includes(weekdayOf(date))) continue;
    const dateWindow = date === notBefore?.date
      ? { ...window, startMinutes: Math.max(window.startMinutes, notBefore.minutes) }
      : window;
    if (dateWindow.startMinutes >= dateWindow.endMinutes) continue;
    const busy = byDate.get(date) ?? [];
    const padded = applyBuffer(busy, preferences.bufferMinutes, dateWindow);
    for (const gap of subtractIntervals(dateWindow, padded)) {
      if (gap.endMinutes - gap.startMinutes < minimumSlotMinutes) continue;
      if (!localTimeExists(date, gap.startMinutes)) continue;
      freeSlots.push({ date, startMinutes: gap.startMinutes, endMinutes: gap.endMinutes });
    }
  }

  if (!freeSlots.length) {
    warnings.push('No free time was found in this range with the current working hours.');
  }

  return { freeSlots, occupied, skippedEvents, warnings };
}

/** Total free minutes across a set of slots. */
export const freeMinutes = (slots: TimeSlot[]): number =>
  slots.reduce((total, slot) => total + (slot.endMinutes - slot.startMinutes), 0);

/** Free minutes on one date, used for workload balancing. */
export const freeMinutesOn = (slots: TimeSlot[], date: ISODate): number =>
  freeMinutes(slots.filter(slot => slot.date === date));
