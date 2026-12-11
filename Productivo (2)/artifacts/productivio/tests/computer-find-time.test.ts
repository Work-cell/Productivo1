import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PREFERENCES,
  type SchedulingEvent,
  type SchedulingPreferences,
  type SchedulingTask,
} from '../src/lib/computer/types';
import { findAvailability } from '../src/lib/computer/engines/availability';
import {
  sessionsFromChoice,
  suggestPlacements,
  suggestionWeightsForMode,
} from '../src/lib/computer/engines/suggestions';
import { findSuitableTime, validateRequest, type PlannerSnapshot } from '../src/lib/computer/commands/find-time';

const TODAY = '2026-11-23'; // Monday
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
  date: '2026-11-24',
  startMinutes: 600,
  endMinutes: 660,
  ...overrides,
});

let counter = 0;
const makeId = (taskId: string, index: number) => `session-${taskId}-${index}-${counter++}`;

const snapshot = (
  tasks: SchedulingTask[],
  events: SchedulingEvent[] = [],
  preferences: Partial<SchedulingPreferences> = PREF,
): PlannerSnapshot => ({ tasks, events, preferences, today: TODAY });

/** Free slots for a single day, for the suggestion tests. */
const slotsFor = (events: SchedulingEvent[], preferences = PREF, date = '2026-11-23') =>
  findAvailability({ startDate: date, endDate: date, events, preferences }).freeSlots;

/* ------------------------------ suggestions ------------------------------- */

describe('placement suggestions', () => {
  const base = {
    remainingMinutes: 60,
    sessionMinutes: 60,
    splittable: false,
    existingSessions: [],
    preferences: PREF,
    weights: undefined,
    limit: 5,
    makeId,
  };

  it('suggests a slot that fully fits the task', () => {
    const suggestions = suggestPlacements({
      ...base,
      task: task({ id: 'a', dueDate: '2026-11-23' }),
      freeSlots: slotsFor([]),
    });
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].minutes).toBe(60);
    expect(suggestions[0].slot.startMinutes).toBe(9 * 60);
  });

  it('refuses to squeeze a long task into a short gap', () => {
    const preferences = { ...PREF, bufferMinutes: 0 };
    // 09:00–10:00 free, then busy until 20:00.
    const events = [event({ id: 'block', date: '2026-11-23', startMinutes: 600, endMinutes: 1200 })];
    const suggestions = suggestPlacements({
      ...base,
      remainingMinutes: 90,
      sessionMinutes: 90,
      task: task({ id: 'a', dueDate: '2026-11-23', durationMinutes: 90 }),
      freeSlots: slotsFor(events, preferences),
      preferences,
    });
    expect(suggestions).toEqual([]);
  });

  it('allows a shorter session when the task may be split', () => {
    const preferences = { ...PREF, bufferMinutes: 0 };
    const events = [event({ id: 'block', date: '2026-11-23', startMinutes: 600, endMinutes: 1200 })];
    const suggestions = suggestPlacements({
      ...base,
      remainingMinutes: 180,
      sessionMinutes: 30,
      splittable: true,
      task: task({ id: 'a', dueDate: '2026-11-23', durationMinutes: 180, splittable: true }),
      freeSlots: slotsFor(events, preferences),
      preferences,
    });
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions[0].minutes).toBeLessThanOrEqual(60);
  });

  it('never suggests a day outside the task window', () => {
    const suggestions = suggestPlacements({
      ...base,
      task: task({ id: 'a', dueDate: '2026-11-24' }),
      freeSlots: tags(['2026-11-23', '2026-11-24', '2026-11-25']),
    });
    expect(new Set(suggestions.map(item => item.slot.date))).toEqual(new Set(['2026-11-23', '2026-11-24']));
  });

  it('never suggests before the earliest start', () => {
    const suggestions = suggestPlacements({
      ...base,
      task: task({ id: 'a', dueDate: '2026-11-27', earliestStart: '2026-11-26' }),
      freeSlots: tags(['2026-11-23', '2026-11-24', '2026-11-26']),
    });
    expect(suggestions.every(item => item.slot.date >= '2026-11-26')).toBe(true);
  });

  it('never suggests an unavailable weekday', () => {
    const suggestions = suggestPlacements({
      ...base,
      task: task({ id: 'a', dueDate: '2026-11-29' }),
      freeSlots: [{ date: '2026-11-28', startMinutes: 540, endMinutes: 1200 }],
    });
    expect(suggestions).toEqual([]);
  });

  it('prefers a matching time of day', () => {
    const slots = [{ date: '2026-11-23', startMinutes: 540, endMinutes: 1200 }];
    const morning = suggestPlacements({
      ...base,
      task: task({ id: 'a', dueDate: '2026-11-23', preferredTimeOfDay: 'morning' }),
      freeSlots: slots,
    });
    const evening = suggestPlacements({
      ...base,
      task: task({ id: 'a', dueDate: '2026-11-23', preferredTimeOfDay: 'evening' }),
      freeSlots: slots,
    });
    expect(morning[0].breakdown.timeMatch).toBe(1);
    expect(evening[0].breakdown.timeMatch).toBe(0);
    expect(morning[0].score).toBeGreaterThan(evening[0].score);
  });

  it('crowns the daily workload limit and explains why', () => {
    const suggestions = suggestPlacements({
      ...base,
      remainingMinutes: 120,
      sessionMinutes: 120,
      splittable: true,
      task: task({ id: 'a', dueDate: '2026-11-23', durationMinutes: 120, splittable: true }),
      freeSlots: [{ date: '2026-11-23', startMinutes: 540, endMinutes: 1200 }],
      assignedByDate: { '2026-11-23': PREF.maxDailyMinutes - 45 },
    });
    expect(suggestions[0].minutes).toBe(45);
    expect(suggestions[0].reasons.join(' ')).toContain('daily workload');
  });

  it('returns candidates sorted by score with a stable tie-break', () => {
    const request = {
      ...base,
      task: task({ id: 'a', dueDate: '2026-11-27' }),
      freeSlots: tags(['2026-11-24', '2026-11-23', '2026-11-25']),
    };
    const first = suggestPlacements(request);
    const second = suggestPlacements(request);
    // Repeating the same request must produce the same order and scores.
    expect(first.map(item => `${item.slot.date}@${item.score}`)).toEqual(second.map(item => `${item.slot.date}@${item.score}`));
    // And the list really is in descending score order.
    for (let index = 1; index < first.length; index += 1) {
      expect(first[index - 1].score).toBeGreaterThanOrEqual(first[index].score);
    }
  });

  it('honours the result limit', () => {
    const suggestions = suggestPlacements({
      ...base,
      limit: 2,
      task: task({ id: 'a', dueDate: '2026-11-27' }),
      freeSlots: tags(['2026-11-23', '2026-11-24', '2026-11-25']),
    });
    expect(suggestions).toHaveLength(2);
  });

  it('uses different weights per mode without changing validity', () => {
    for (const mode of ['balanced', 'deadline', 'workload'] as const) {
      const weights = suggestionWeightsForMode(mode);
      expect(weights.timeMatch + weights.deadline + weights.balance + weights.continuity).toBeCloseTo(1, 5);
    }
  });
});

describe('sessions from a chosen candidate', () => {
  it('creates one session that covers the whole task when it cannot be split', () => {
    const choice = { slot: { date: '2026-11-23', startMinutes: 540, endMinutes: 660 }, minutes: 120, score: 1, breakdown: { timeMatch: 0.5, deadline: 1, balance: 1, continuity: 0 }, reasons: [] };
    const { sessions, unplacedMinutes } = sessionsFromChoice({
      task: task({ id: 'a', durationMinutes: 120 }),
      choice,
      candidates: [choice],
      remainingMinutes: 120,
      splittable: false,
      preferences: PREF,
      makeId,
    });
    expect(sessions).toHaveLength(1);
    expect(sessions[0].endMinutes - sessions[0].startMinutes).toBe(120);
    expect(unplacedMinutes).toBe(0);
  });

  it('splits across several candidates and reports anything left over', () => {
    const first = { slot: { date: '2026-11-23', startMinutes: 540, endMinutes: 600 }, minutes: 60, score: 1, breakdown: { timeMatch: 0.5, deadline: 1, balance: 1, continuity: 0 }, reasons: [] };
    const second = { slot: { date: '2026-11-24', startMinutes: 540, endMinutes: 600 }, minutes: 60, score: 0.9, breakdown: { timeMatch: 0.5, deadline: 1, balance: 1, continuity: 0 }, reasons: [] };
    const { sessions, unplacedMinutes } = sessionsFromChoice({
      task: task({ id: 'a', durationMinutes: 180, splittable: true }),
      choice: first,
      candidates: [first, second],
      remainingMinutes: 180,
      splittable: true,
      preferences: PREF,
      makeId,
    });
    expect(sessions).toHaveLength(2);
    expect(sessions.reduce((sum, session) => sum + (session.endMinutes - session.startMinutes), 0)).toBe(120);
    expect(unplacedMinutes).toBe(60);
  });

  it('does not create a session shorter than the minimum', () => {
    const tiny = { slot: { date: '2026-11-23', startMinutes: 540, endMinutes: 555 }, minutes: 15, score: 1, breakdown: { timeMatch: 0.5, deadline: 1, balance: 1, continuity: 0 }, reasons: [] };
    const { sessions } = sessionsFromChoice({
      task: task({ id: 'a', durationMinutes: 15, splittable: true }),
      choice: tiny,
      candidates: [tiny],
      remainingMinutes: 15,
      splittable: true,
      preferences: PREF,
      makeId,
    });
    expect(sessions).toEqual([]);
  });
});

/* ------------------------- find-time command ---------------------------- */

describe('find a suitable time', () => {
  it('returns a checked proposal for a simple task', () => {
    const result = findSuitableTime(
      { operation: 'FIND_SUITABLE_TIME', taskId: 'a' },
      snapshot([task({ id: 'a' })]),
      makeId,
    );
    expect(result.status).toBe('success');
    expect(result.canApply).toBe(true);
    expect(result.proposedSessions).toHaveLength(1);
    expect(result.explanation).toMatch(/Best match/);
  });

  it('does not suggest a same-day start before the current local time', () => {
    const result = findSuitableTime(
      { operation: 'FIND_SUITABLE_TIME', taskId: 'a' },
      snapshot([task({ id: 'a', dueDate: TODAY })]),
      makeId,
      new Date(2026, 10, 23, 18, 0, 30),
    );

    expect(result.status).toBe('success');
    expect(result.proposedSessions.length).toBeGreaterThan(0);
    expect(result.proposedSessions.every(session =>
      session.date !== TODAY || session.startMinutes >= 18 * 60 + 1,
    )).toBe(true);
  });

  it('asks for a duration instead of guessing one', () => {
    const result = findSuitableTime(
      { operation: 'FIND_SUITABLE_TIME', taskId: 'a' },
      snapshot([task({ id: 'a', durationMinutes: undefined })]),
      makeId,
    );
    expect(result.status).toBe('needs-input');
    expect(result.canApply).toBe(false);
    expect(result.explanation).toContain('time estimate');
  });

  it('accepts a duration supplied by the form', () => {
    const result = findSuitableTime(
      { operation: 'FIND_SUITABLE_TIME', taskId: 'a', durationMinutes: 45 },
      snapshot([task({ id: 'a', durationMinutes: undefined })]),
      makeId,
    );
    expect(result.status).toBe('success');
    expect(result.proposedSessions[0].endMinutes - result.proposedSessions[0].startMinutes).toBe(45);
  });

  it('reports honestly when no single gap is long enough', () => {
    const preferences = { ...PREF, bufferMinutes: 0 };
    const events = [
      event({ id: 'e1', date: '2026-11-23', startMinutes: 540, endMinutes: 1000 }),
      event({ id: 'e2', date: '2026-11-23', startMinutes: 1000, endMinutes: 1200 }),
    ];
    const result = findSuitableTime(
      { operation: 'FIND_SUITABLE_TIME', taskId: 'a', startDate: '2026-11-23', endDate: '2026-11-23' },
      snapshot([task({ id: 'a', durationMinutes: 90, dueDate: '2026-11-23' })], events, preferences),
      makeId,
    );
    expect(result.status).toBe('no-options');
    expect(result.canApply).toBe(false);
    expect(result.explanation).toContain('90');
  });

  it('explains insufficient capacity across a whole range', () => {
    const result = findSuitableTime(
      { operation: 'FIND_SUITABLE_TIME', taskId: 'a' },
      snapshot([task({ id: 'a', durationMinutes: 600, dueDate: '2026-11-23' })]),
      makeId,
    );
    expect(result.status).toBe('no-options');
    expect(result.explanation).toMatch(/minutes/);
  });

  it('reports a completed task rather than scheduling it', () => {
    const result = findSuitableTime(
      { operation: 'FIND_SUITABLE_TIME', taskId: 'a' },
      snapshot([task({ id: 'a', completed: true })]),
      makeId,
    );
    expect(result.status).toBe('failed');
    expect(result.explanation).toContain('already completed');
  });

  it('reports an unknown task', () => {
    const result = findSuitableTime(
      { operation: 'FIND_SUITABLE_TIME', taskId: 'ghost' },
      snapshot([task({ id: 'a' })]),
      makeId,
    );
    expect(result.status).toBe('failed');
    expect(result.canApply).toBe(false);
  });

  it('reports a task that is already fully scheduled', () => {
    const result = findSuitableTime(
      { operation: 'FIND_SUITABLE_TIME', taskId: 'a' },
      snapshot(
        [task({ id: 'a', durationMinutes: 60 })],
        [event({ id: 's1', sessionOf: 'a', date: '2026-11-24' })],
      ),
      makeId,
    );
    expect(result.status).toBe('success');
    expect(result.canApply).toBe(false);
    expect(result.explanation).toContain('fully scheduled');
  });

  it('produces a proposal that passes the independent validator', () => {
    const result = findSuitableTime(
      { operation: 'FIND_SUITABLE_TIME', taskId: 'a' },
      snapshot([task({ id: 'a', durationMinutes: 180, splittable: true })]),
      makeId,
    );
    expect(result.status).toBe('success');
    expect(result.proposedSessions.length).toBeGreaterThan(0);
    // No hard conflict may accompany a proposal that is offered for approval.
    expect(result.errors).toEqual([]);
  });

  it('keeps the daily workload limit in mind', () => {
    const preferences = { ...PREF, maxDailyMinutes: 60, bufferMinutes: 0 };
    const result = findSuitableTime(
      { operation: 'FIND_SUITABLE_TIME', taskId: 'a' },
      snapshot([task({ id: 'a', durationMinutes: 120, splittable: true })], [], preferences),
      makeId,
    );
    expect(result.status).toBe('success');
    const byDate: Record<string, number> = {};
    for (const session of result.proposedSessions) {
      byDate[session.date] = (byDate[session.date] ?? 0) + (session.endMinutes - session.startMinutes);
    }
    expect(Object.values(byDate).every(minutes => minutes <= 60)).toBe(true);
  });
});

describe('request validation', () => {
  it('rejects an unknown operation by name', () => {
    const result = validateRequest({ operation: 'DELETE_EVERYTHING', taskId: 'a' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('DELETE_EVERYTHING');
  });

  it('rejects a missing task', () => {
    expect(validateRequest({ operation: 'FIND_SUITABLE_TIME' }).ok).toBe(false);
  });

  it('rejects an unrealistic duration', () => {
    expect(validateRequest({ operation: 'FIND_SUITABLE_TIME', taskId: 'a', durationMinutes: 5000 }).ok).toBe(false);
    expect(validateRequest({ operation: 'FIND_SUITABLE_TIME', taskId: 'a', durationMinutes: -10 }).ok).toBe(false);
  });

  it('rejects a malformed date', () => {
    expect(validateRequest({ operation: 'FIND_SUITABLE_TIME', taskId: 'a', startDate: '23/11/2026' }).ok).toBe(false);
  });

  it('accepts a well-formed request', () => {
    const result = validateRequest({ operation: 'FIND_SUITABLE_TIME', taskId: 'a', durationMinutes: 60 });
    expect(result.ok).toBe(true);
  });
});

/** Builds one all-day-ish free slot per date, for filter-focused tests. */
function tags(dates: string[]) {
  return dates.map(date => ({ date, startMinutes: 540, endMinutes: 1200 }));
}
