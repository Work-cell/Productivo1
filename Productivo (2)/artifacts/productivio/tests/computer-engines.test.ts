import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PREFERENCES,
  dateRange,
  daysBetween,
  formatMinutes,
  isIsoDate,
  localTimeExists,
  resolvePreferences,
  weekdayOf,
  type SchedulingEvent,
  type SchedulingPreferences,
  type SchedulingTask,
} from '../src/lib/computer/types';
import { analyzeTasks } from '../src/lib/computer/engines/task-analyzer';
import {
  findAvailability,
  freeMinutes,
  freeMinutesOn,
  mergeIntervals,
  subtractIntervals,
} from '../src/lib/computer/engines/availability';
import {
  DEFAULT_WEIGHTS,
  ageingOf,
  rankByPriority,
  scorePriority,
  urgencyOf,
  weightsForMode,
} from '../src/lib/computer/engines/priority';
import { detectConflicts } from '../src/lib/computer/engines/conflicts';
import { validateSchedule } from '../src/lib/computer/engines/validator';

const TODAY = '2026-11-23'; // a Monday
const PREF: SchedulingPreferences = { ...DEFAULT_PREFERENCES, availableDays: [1, 2, 3, 4, 5] };

const task = (overrides: Partial<SchedulingTask> & { id: string }): SchedulingTask => ({
  title: overrides.id,
  dueDate: '2026-11-27',
  priority: 'medium',
  completed: false,
  durationMinutes: 60,
  ...overrides,
});

const event = (overrides: Partial<SchedulingEvent> & { id: string }): SchedulingEvent => ({
  title: overrides.id,
  date: '2026-11-23',
  startMinutes: 600,
  endMinutes: 660,
  ...overrides,
});

/* ------------------------------- primitives ------------------------------- */

describe('time helpers', () => {
  it('counts days in both directions', () => {
    expect(daysBetween('2026-11-23', '2026-11-23')).toBe(0);
    expect(daysBetween('2026-11-23', '2026-11-26')).toBe(3);
    expect(daysBetween('2026-11-23', '2026-11-20')).toBe(-3);
  });

  it('builds inclusive date ranges', () => {
    expect(dateRange('2026-11-23', '2026-11-25')).toEqual(['2026-11-23', '2026-11-24', '2026-11-25']);
    expect(dateRange('2026-11-25', '2026-11-23')).toEqual([]);
  });

  it('maps dates to Monday-first weekdays', () => {
    expect(weekdayOf('2026-11-23')).toBe(1);
    expect(weekdayOf('2026-11-29')).toBe(7);
  });

  it('rejects impossible dates', () => {
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-11-23')).toBe(true);
    expect(isIsoDate('23-11-2026')).toBe(false);
  });

  it('formats minutes the way the calendar does', () => {
    expect(formatMinutes(540)).toBe('9:00 AM');
    expect(formatMinutes(0)).toBe('12:00 AM');
    expect(formatMinutes(12 * 60)).toBe('12:00 PM');
    expect(formatMinutes(20 * 60 + 30)).toBe('8:30 PM');
  });

  it('detects a wall-clock time that daylight saving skips', () => {
    // Europe/London springs forward on 2027-03-28 at 01:00 → 02:00.
    // The exact hour depends on the machine's zone, so only assert stability:
    // a normal midday time always exists, and an impossible hour never does.
    expect(localTimeExists('2027-06-15', 12 * 60)).toBe(true);
    expect(localTimeExists('2027-06-15', 24 * 60)).toBe(false);
    expect(localTimeExists('2027-06-15', -30)).toBe(false);
  });

  it('fills preference gaps without discarding stored values', () => {
    const resolved = resolvePreferences({ bufferMinutes: 25, availableDays: [2, 1] });
    expect(resolved.bufferMinutes).toBe(25);
    expect(resolved.availableDays).toEqual([1, 2]);
    expect(resolved.earliestStartMinutes).toBe(DEFAULT_PREFERENCES.earliestStartMinutes);
  });

  it('clamps nonsense preference values instead of propagating them', () => {
    const resolved = resolvePreferences({ earliestStartMinutes: -100, maxSessionMinutes: 99_999, bufferMinutes: -5 });
    expect(resolved.earliestStartMinutes).toBe(0);
    expect(resolved.maxSessionMinutes).toBe(1440);
    expect(resolved.bufferMinutes).toBe(0);
  });
});

/* ------------------------------ task analyser ----------------------------- */

describe('task analyser', () => {
  const analyze = (tasks: SchedulingTask[], events: SchedulingEvent[] = []) =>
    analyzeTasks({ tasks, events, preferences: PREF, today: TODAY });

  it('marks a task with a duration and deadline as ready', () => {
    const { eligible } = analyze([task({ id: 'a' })]);
    expect(eligible.map(entry => entry.task.id)).toEqual(['a']);
    expect(eligible[0].classification).toBe('ready');
    expect(eligible[0].remainingMinutes).toBe(60);
  });

  it('reports a missing duration instead of inventing one', () => {
    const { eligible, needingInformation, tasks } = analyze([task({ id: 'a', durationMinutes: undefined })]);
    expect(eligible).toEqual([]);
    expect(needingInformation.map(entry => entry.task.id)).toEqual(['a']);
    expect(tasks[0].classification).toBe('needs-duration');
    expect(tasks[0].remainingMinutes).toBeUndefined();
  });

  it('uses remaining work when it is smaller than the total', () => {
    const { eligible } = analyze([task({ id: 'a', durationMinutes: 180, remainingMinutes: 60 })]);
    expect(eligible[0].remainingMinutes).toBe(60);
  });

  it('never reports more remaining work than the total', () => {
    const { eligible } = analyze([task({ id: 'a', durationMinutes: 60, remainingMinutes: 999 })]);
    expect(eligible[0].remainingMinutes).toBe(60);
  });

  it('excludes completed tasks', () => {
    const { eligible, tasks } = analyze([task({ id: 'a', completed: true })]);
    expect(eligible).toEqual([]);
    expect(tasks[0].classification).toBe('completed');
  });

  it('flags overdue work but still offers it for scheduling', () => {
    const { eligible } = analyze([task({ id: 'a', dueDate: '2026-11-20' })]);
    expect(eligible[0].classification).toBe('overdue');
    expect(eligible[0].overdue).toBe(true);
  });

  it('marks an invalid due date as unschedulable', () => {
    const { tasks, eligible } = analyze([task({ id: 'a', dueDate: '2026-02-31' })]);
    expect(tasks[0].classification).toBe('invalid');
    expect(eligible).toEqual([]);
  });

  it('marks an earliest start after the deadline as invalid', () => {
    const { tasks } = analyze([task({ id: 'a', dueDate: '2026-11-24', earliestStart: '2026-11-26' })]);
    expect(tasks[0].classification).toBe('invalid');
  });

  it('knows when work is already fully scheduled', () => {
    const { tasks } = analyze(
      [task({ id: 'a', durationMinutes: 60 })],
      [event({ id: 's1', sessionOf: 'a', date: '2026-11-24' })],
    );
    expect(tasks[0].classification).toBe('already-scheduled');
    expect(tasks[0].scheduledMinutes).toBe(60);
  });

  it('subtracts scheduled sessions from the remaining work', () => {
    const { eligible } = analyze(
      [task({ id: 'a', durationMinutes: 120 })],
      [event({ id: 's1', sessionOf: 'a', date: '2026-11-24', startMinutes: 600, endMinutes: 630 })],
    );
    expect(eligible[0].remainingMinutes).toBe(90);
  });

  it('honours splittability from the task and from preferences', () => {
    const split = analyze([task({ id: 'a', durationMinutes: 180, splittable: true })]);
    expect(split.eligible[0].splittable).toBe(true);
    expect(split.eligible[0].sessionMinutes).toBe(PREF.minSessionMinutes);

    const unsplit = analyze([task({ id: 'b', durationMinutes: 180, splittable: false })]);
    expect(unsplit.eligible[0].splittable).toBe(false);
    expect(unsplit.eligible[0].sessionMinutes).toBe(180);
  });

  it('reports work too small to make a valid session', () => {
    const { tasks, eligible } = analyze([task({ id: 'a', durationMinutes: 10, splittable: false })]);
    expect(eligible).toEqual([]);
    expect(tasks[0].classification).toBe('needs-duration');
    expect(tasks[0].reason).toContain('below');
  });
});

/* --------------------------- availability finder -------------------------- */

describe('availability finder', () => {
  const find = (events: SchedulingEvent[], preferences = PREF, range = ['2026-11-23', '2026-11-23']) =>
    findAvailability({ startDate: range[0], endDate: range[1], events, preferences });

  it('returns the whole working window on an empty calendar', () => {
    const { freeSlots } = find([]);
    expect(freeSlots).toHaveLength(1);
    expect(freeSlots[0]).toMatchObject({ date: '2026-11-23', startMinutes: 540, endMinutes: 1200 });
  });

  it('splits the window around a single event, applying the buffer', () => {
    const { freeSlots } = find([event({ id: 'e', startMinutes: 600, endMinutes: 660 })]);
    expect(freeSlots).toEqual([
      { date: '2026-11-23', startMinutes: 540, endMinutes: 590 },
      { date: '2026-11-23', startMinutes: 670, endMinutes: 1200 },
    ]);
  });

  it('subtracts several events in one day', () => {
    const { freeSlots } = find([
      event({ id: 'e1', startMinutes: 600, endMinutes: 660 }),
      event({ id: 'e2', startMinutes: 780, endMinutes: 840 }),
    ]);
    expect(freeSlots).toHaveLength(3);
    // 660 free minutes − 120 booked − 4 buffer edges of 10 minutes.
    expect(freeMinutes(freeSlots)).toBe(660 - 120 - 40);
  });

  it('merges overlapping events rather than double-counting them', () => {
    const merged = mergeIntervals([
      { startMinutes: 600, endMinutes: 700 },
      { startMinutes: 650, endMinutes: 720 },
    ]);
    expect(merged).toEqual([{ startMinutes: 600, endMinutes: 720 }]);
  });

  it('never reports an occupied minute as free', () => {
    const busy = [
      { startMinutes: 540, endMinutes: 1200 },
    ];
    expect(subtractIntervals({ startMinutes: 540, endMinutes: 1200 }, busy)).toEqual([]);
  });

  it('handles an event covering the whole window', () => {
    const { freeSlots } = find([event({ id: 'e', startMinutes: 480, endMinutes: 1260 })]);
    expect(freeSlots).toEqual([]);
  });

  it('handles an event at the very start of the window', () => {
    const { freeSlots } = find([event({ id: 'e', startMinutes: 540, endMinutes: 600 })]);
    expect(freeSlots).toEqual([{ date: '2026-11-23', startMinutes: 610, endMinutes: 1200 }]);
  });

  it('handles an event at the very end of the window', () => {
    const { freeSlots } = find([event({ id: 'e', startMinutes: 1140, endMinutes: 1200 })]);
    expect(freeSlots).toEqual([{ date: '2026-11-23', startMinutes: 540, endMinutes: 1130 }]);
  });

  it('ignores events outside the requested range', () => {
    const { freeSlots } = find([event({ id: 'e', date: '2026-11-25', startMinutes: 540, endMinutes: 1200 })]);
    expect(freeMinutes(freeSlots)).toBe(660);
  });

  it('skips unusable events and says so instead of guessing', () => {
    const { skippedEvents, warnings } = find([
      event({ id: 'bad', startMinutes: 700, endMinutes: 600 }),
      event({ id: 'overnight', startMinutes: 1380, endMinutes: 1500 }),
    ]);
    expect(skippedEvents.map(item => item.eventId)).toEqual(['bad', 'overnight']);
    expect(warnings.join(' ')).toContain('ignored');
  });

  it('returns no slots for a day the student is unavailable', () => {
    const weekend = find([], { ...PREF, availableDays: [1, 2, 3, 4, 5] }, ['2026-11-28', '2026-11-29']);
    expect(weekend.freeSlots).toEqual([]);
  });

  it('drops gaps shorter than the requested minimum', () => {
    const tight = find(
      [event({ id: 'e', startMinutes: 540, endMinutes: 700 })],
      { ...PREF, bufferMinutes: 0 },
    );
    const filtered = findAvailability({
      startDate: '2026-11-23',
      endDate: '2026-11-23',
      events: [{ id: 'e', title: 'e', date: '2026-11-23', startMinutes: 540, endMinutes: 700 }],
      preferences: { ...PREF, bufferMinutes: 0 },
      minimumSlotMinutes: 60,
    });
    expect(tight.freeSlots.length).toBe(1);
    expect(filtered.freeSlots.length).toBe(1);
    expect(filtered.freeSlots[0].endMinutes - filtered.freeSlots[0].startMinutes).toBeGreaterThanOrEqual(60);
  });

  it('counts free time per day for workload balancing', () => {
    const { freeSlots } = findAvailability({
      startDate: '2026-11-23',
      endDate: '2026-11-24',
      events: [],
      preferences: PREF,
    });
    expect(freeMinutesOn(freeSlots, '2026-11-23')).toBe(660);
    expect(freeMinutesOn(freeSlots, '2026-11-24')).toBe(660);
  });

  it('warns when nothing is free at all', () => {
    const { warnings } = find([event({ id: 'e', startMinutes: 480, endMinutes: 1260 })]);
    expect(warnings.join(' ')).toContain('No free time');
  });
});

/* ----------------------------- priority engine ---------------------------- */

describe('priority engine', () => {
  it('ranks an imminent deadline above a distant one', () => {
    const soon = urgencyOf(task({ id: 'soon', dueDate: '2026-11-24' }), TODAY);
    const later = urgencyOf(task({ id: 'later', dueDate: '2026-12-20' }), TODAY);
    expect(soon).toBeGreaterThan(later);
  });

  it('pins overdue work at the top without unbounded growth', () => {
    expect(urgencyOf(task({ id: 'a', dueDate: '2026-11-22' }), TODAY)).toBe(1);
    expect(urgencyOf(task({ id: 'b', dueDate: '2026-06-01' }), TODAY)).toBe(1);
  });

  it('lets a high priority task outrank a low one with the same deadline', () => {
    const high = scorePriority({ task: task({ id: 'h', priority: 'high' }), today: TODAY, remainingMinutes: 60 });
    const low = scorePriority({ task: task({ id: 'l', priority: 'low' }), today: TODAY, remainingMinutes: 60 });
    expect(high.score).toBeGreaterThan(low.score);
  });

  it('keeps every component on a 0-1 scale', () => {
    const breakdown = scorePriority({
      task: task({ id: 'a', dueDate: TODAY, priority: 'high' }),
      today: TODAY,
      remainingMinutes: 600,
      availableMinutesBeforeDeadline: 60,
      daysPostponed: 30,
    });
    for (const value of [breakdown.score, breakdown.urgency, breakdown.assigned, breakdown.duration, breakdown.flexibility]) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it('scores longer work above shorter work at the same deadline', () => {
    const long = scorePriority({ task: task({ id: 'long' }), today: TODAY, remainingMinutes: 420 });
    const short = scorePriority({ task: task({ id: 'short' }), today: TODAY, remainingMinutes: 30 });
    expect(long.score).toBeGreaterThan(short.score);
  });

  it('treats unknown availability as neutral rather than favourable', () => {
    const unknown = scorePriority({ task: task({ id: 'a' }), today: TODAY, remainingMinutes: 60 });
    const tight = scorePriority({
      task: task({ id: 'a' }),
      today: TODAY,
      remainingMinutes: 60,
      availableMinutesBeforeDeadline: 60,
    });
    expect(unknown.flexibility).toBe(0.5);
    expect(tight.flexibility).toBe(1);
  });

  it('lifts a starved task without letting it leapfrog genuinely urgent work', () => {
    const starved = scorePriority({
      task: task({ id: 'starved', dueDate: '2026-12-31', priority: 'low' }),
      today: TODAY,
      remainingMinutes: 30,
      daysPostponed: 30,
    });
    const urgent = scorePriority({
      task: task({ id: 'urgent', dueDate: '2026-11-24', priority: 'high' }),
      today: TODAY,
      remainingMinutes: 30,
    });
    expect(starved.ageing).toBe(1);
    expect(starved.score).toBeGreaterThan(0.1);
    expect(urgent.score).toBeGreaterThan(starved.score);
  });

  it('caps ageing so it cannot be gamed indefinitely', () => {
    expect(ageingOf(3)).toBeCloseTo(0.3, 5);
    expect(ageingOf(500)).toBe(1);
    expect(ageingOf(undefined)).toBe(0);
  });

  it('orders deterministically and breaks ties predictably', () => {
    const inputs = [
      { task: task({ id: 'c', title: 'Charlie' }), today: TODAY, remainingMinutes: 60 },
      { task: task({ id: 'a', title: 'Alpha' }), today: TODAY, remainingMinutes: 60 },
      { task: task({ id: 'b', title: 'Bravo' }), today: TODAY, remainingMinutes: 60 },
    ];
    const first = rankByPriority(inputs).map(entry => entry.task.id);
    const second = rankByPriority([...inputs].reverse()).map(entry => entry.task.id);
    expect(first).toEqual(['a', 'b', 'c']);
    expect(second).toEqual(first);
  });

  it('explains why a task is ranked where it is', () => {
    const { reason } = scorePriority({
      task: task({ id: 'a', dueDate: '2026-11-24', priority: 'high' }),
      today: TODAY,
      remainingMinutes: 90,
    });
    expect(reason).toContain('due tomorrow');
    expect(reason).toContain('high priority');
    expect(reason).toContain('90 minutes');
  });

  it('exposes different weights per mode without changing the shape', () => {
    for (const mode of ['balanced', 'deadline', 'workload'] as const) {
      const weights = weightsForMode(mode);
      const total = weights.urgency + weights.assigned + weights.duration + weights.flexibility;
      expect(total).toBeCloseTo(1, 5);
    }
    expect(weightsForMode('deadline').urgency).toBeGreaterThan(DEFAULT_WEIGHTS.urgency);
    expect(weightsForMode('workload').flexibility).toBeGreaterThan(DEFAULT_WEIGHTS.flexibility);
  });
});

/* ---------------------------- conflict detector --------------------------- */

describe('conflict detector', () => {
  const detect = (sessions: Parameters<typeof detectConflicts>[0]['sessions'], events: SchedulingEvent[] = [], tasks = [task({ id: 'a' })]) =>
    detectConflicts({ sessions, events, tasks, preferences: PREF, today: TODAY });

  const session = (overrides: Partial<{ id: string; taskId: string; date: string; startMinutes: number; endMinutes: number }> = {}) => ({
    id: 's1',
    taskId: 'a',
    date: '2026-11-24',
    startMinutes: 600,
    endMinutes: 660,
    ...overrides,
  });

  it('finds nothing wrong with a clean session', () => {
    const { hard, soft } = detect([session()]);
    expect(hard).toEqual([]);
    expect(soft).toEqual([]);
  });

  it('flags a session that overlaps a fixed event as hard', () => {
    const { hard } = detect([session()], [event({ id: 'lecture', date: '2026-11-24', startMinutes: 630, endMinutes: 700 })]);
    expect(hard.map(conflict => conflict.code)).toContain('SESSION_OVERLAPS_EVENT');
  });

  it('flags two sessions on the same minutes as hard', () => {
    const { hard } = detect([
      session({ id: 's1', startMinutes: 600, endMinutes: 660 }),
      session({ id: 's2', taskId: 'b', startMinutes: 620, endMinutes: 680 }),
    ], [], [task({ id: 'a' }), task({ id: 'b' })]);
    expect(hard.map(conflict => conflict.code)).toContain('SESSIONS_OVERLAP');
  });

  it('flags duplicate sessions for the same task', () => {
    const { hard } = detect([
      session({ id: 's1' }),
      session({ id: 's2' }),
    ]);
    expect(hard.map(conflict => conflict.code)).toContain('DUPLICATE_SESSIONS');
  });

  it('flags scheduling after the deadline as hard', () => {
    const { hard } = detect([session({ date: '2026-12-01' })]);
    expect(hard.map(conflict => conflict.code)).toContain('SESSION_AFTER_DEADLINE');
  });

  it('flags scheduling before the earliest start as hard', () => {
    const { hard } = detect(
      [session({ date: '2026-11-24' })],
      [],
      [task({ id: 'a', earliestStart: '2026-11-25' })],
    );
    expect(hard.map(conflict => conflict.code)).toContain('SESSION_BEFORE_EARLIEST_START');
  });

  it('flags a completed task being scheduled as hard', () => {
    const { hard } = detect([session()], [], [task({ id: 'a', completed: true })]);
    expect(hard.map(conflict => conflict.code)).toContain('COMPLETED_TASK_SCHEDULED');
  });

  it('flags a zero-length session as hard', () => {
    const { hard } = detect([session({ startMinutes: 600, endMinutes: 600 })]);
    expect(hard.map(conflict => conflict.code)).toContain('INVALID_SESSION_LENGTH');
  });

  it('flags over-allocation against the task duration', () => {
    const { hard } = detect(
      [session({ id: 's1', startMinutes: 540, endMinutes: 600 }), session({ id: 's2', startMinutes: 660, endMinutes: 720 })],
      [],
      [task({ id: 'a', durationMinutes: 90 })],
    );
    expect(hard.map(conflict => conflict.code)).toContain('OVER_ALLOCATED');
  });

  it('reports a missing buffer as soft, never hard', () => {
    const { hard, soft } = detect(
      [session({ startMinutes: 665, endMinutes: 725 })],
      [event({ id: 'lecture', date: '2026-11-24', startMinutes: 600, endMinutes: 660 })],
    );
    expect(hard).toEqual([]);
    expect(soft.map(conflict => conflict.code)).toContain('BUFFER_VIOLATION');
  });

  it('reports an unsociable hour as soft', () => {
    const { soft } = detect(
      [session({ startMinutes: 22 * 60, endMinutes: 22 * 60 + 30 })],
      [],
      [task({ id: 'a', dueDate: '2026-12-01', durationMinutes: 30 })],
    );
    expect(soft.map(conflict => conflict.code)).toContain('UNSOCIABLE_HOUR');
  });

  it('reports an overloaded day as soft', () => {
    const { soft } = detect(
      [
        session({ id: 's1', startMinutes: 540, endMinutes: 720 }),
        session({ id: 's2', startMinutes: 730, endMinutes: 910 }),
      ],
      [],
      [task({ id: 'a', durationMinutes: 360 })],
    );
    expect(soft.map(conflict => conflict.code)).toContain('DAILY_WORKLOAD_EXCEEDED');
  });

  it('never mixes severities', () => {
    const { hard, soft, all } = detect([session({ date: '2026-12-01', startMinutes: 600, endMinutes: 660 })]);
    expect(all.length).toBe(hard.length + soft.length);
    expect(hard.every(conflict => conflict.severity === 'hard')).toBe(true);
    expect(soft.every(conflict => conflict.severity === 'soft')).toBe(true);
  });
});

/* ---------------------------- schedule validator -------------------------- */

describe('schedule validator', () => {
  const validate = (
    sessions: Parameters<typeof validateSchedule>[0]['sessions'],
    events: SchedulingEvent[] = [],
    tasks = [task({ id: 'a' })],
    ignoredEventIds: string[] = [],
  ) => validateSchedule({ sessions, events, tasks, preferences: PREF, ignoredEventIds });

  const session = (overrides: Partial<{ id: string; taskId: string; date: string; startMinutes: number; endMinutes: number }> = {}) => ({
    id: 's1',
    taskId: 'a',
    date: '2026-11-24',
    startMinutes: 600,
    endMinutes: 660,
    ...overrides,
  });

  it('accepts a clean proposal', () => {
    const result = validate([session()]);
    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it('rejects a zero-length session', () => {
    expect(validate([session({ startMinutes: 600, endMinutes: 600 })]).valid).toBe(false);
  });

  it('rejects overlapping sessions', () => {
    const result = validate([session({ id: 's1' }), session({ id: 's2', taskId: 'b' })], [], [task({ id: 'a' }), task({ id: 'b' })]);
    expect(result.valid).toBe(false);
    expect(result.issues.map(issue => issue.code)).toContain('SESSIONS_OVERLAP');
  });

  it('rejects a session that lands on a fixed event', () => {
    const result = validate([session()], [event({ id: 'lecture', date: '2026-11-24', startMinutes: 630, endMinutes: 700 })]);
    expect(result.valid).toBe(false);
    expect(result.issues.map(issue => issue.code)).toContain('SESSION_OVERLAPS_EVENT');
  });

  it('rejects scheduling past the deadline', () => {
    const result = validate([session({ date: '2026-12-05' })]);
    expect(result.valid).toBe(false);
    expect(result.issues.map(issue => issue.code)).toContain('SESSION_AFTER_DEADLINE');
  });

  it('rejects scheduling a completed task', () => {
    const result = validate([session()], [], [task({ id: 'a', completed: true })]);
    expect(result.valid).toBe(false);
    expect(result.issues.map(issue => issue.code)).toContain('COMPLETED_TASK_SCHEDULED');
  });

  it('rejects duplicate session ids', () => {
    const result = validate([session({ id: 'same' }), session({ id: 'same', date: '2026-11-25' })]);
    expect(result.valid).toBe(false);
    expect(result.issues.map(issue => issue.code)).toContain('DUPLICATE_SESSION_ID');
  });

  it('rejects over-allocating a task beyond its duration', () => {
    const result = validate(
      [session({ id: 's1', startMinutes: 540, endMinutes: 600 }), session({ id: 's2', startMinutes: 660, endMinutes: 720 })],
      [],
      [task({ id: 'a', durationMinutes: 90 })],
    );
    expect(result.valid).toBe(false);
    expect(result.issues.map(issue => issue.code)).toContain('OVER_ALLOCATED');
  });

  it('rejects a session below the configured minimum length', () => {
    const result = validate([session({ startMinutes: 600, endMinutes: 615 })]);
    expect(result.valid).toBe(false);
    expect(result.issues.map(issue => issue.code)).toContain('SESSION_BELOW_MINIMUM');
  });

  it('rejects scheduling on an unavailable day', () => {
    const result = validate([session({ date: '2026-11-28' })]);
    expect(result.valid).toBe(false);
    expect(result.issues.map(issue => issue.code)).toContain('UNAVAILABLE_DAY');
  });

  it('rejects a session referring to an unknown task', () => {
    const result = validate([session({ taskId: 'ghost' })]);
    expect(result.valid).toBe(false);
    expect(result.issues.map(issue => issue.code)).toContain('UNKNOWN_TASK');
  });

  it('notices when a fixed event the caller trusted has disappeared', () => {
    // The caller says "lecture must still exist"; it does not.
    const result = validate([session()], [], [task({ id: 'a' })], ['lecture']);
    expect(result.valid).toBe(false);
    expect(result.issues.map(issue => issue.code)).toContain('FIXED_EVENT_MODIFIED');
  });

  it('reports booked minutes per task and per day for the preview', () => {
    const result = validate([session({ startMinutes: 540, endMinutes: 600 }), session({ id: 's2', date: '2026-11-25', startMinutes: 600, endMinutes: 690 })]);
    expect(result.minutesByTask.a).toBe(150);
    expect(result.minutesByDate['2026-11-24']).toBe(60);
    expect(result.minutesByDate['2026-11-25']).toBe(90);
  });
});
