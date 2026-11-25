import { describe, expect, it } from 'vitest';
import {
  applyProposal,
  checkFreshness,
  fingerprintEvents,
  undoOperation,
  verifyApplied,
  type Proposal,
} from '../src/lib/computer/execution/executor';
import type { SchedulingEvent } from '../src/lib/computer/types';

const event = (overrides: Partial<SchedulingEvent> & { id: string }): SchedulingEvent => ({
  title: overrides.id,
  date: '2026-11-24',
  startMinutes: 600,
  endMinutes: 660,
  ...overrides,
});

const proposal = (overrides: Partial<Proposal> = {}): Proposal => ({
  id: 'proposal-1',
  operation: 'FIND_SUITABLE_TIME',
  createdAt: 1,
  taskId: 'task-1',
  sessions: [{ id: 's1', taskId: 'task-1', date: '2026-11-25', startMinutes: 540, endMinutes: 600 }],
  versions: {},
  explanation: 'Suggested 9:00 AM on 25 November.',
  ...overrides,
});

const makeEventId = (session: { id: string }, index: number) => `${session.id}-event-${index}`;

describe('fingerprinting', () => {
  it('changes when an event moves, is retitled or is removed', () => {
    const before = fingerprintEvents([event({ id: 'e1' })]);
    expect(fingerprintEvents([event({ id: 'e1' })])).toEqual(before);
    expect(fingerprintEvents([event({ id: 'e1', startMinutes: 700 })])).not.toEqual(before);
    expect(fingerprintEvents([event({ id: 'e1', title: 'Moved lecture' })])).not.toEqual(before);
    expect(fingerprintEvents([])).not.toEqual(before);
  });
});

describe('stale proposal protection', () => {
  it('accepts a proposal when nothing has changed', () => {
    const events = [event({ id: 'lecture' })];
    const result = checkFreshness(proposal({ versions: fingerprintEvents(events) }), events);
    expect(result.ok).toBe(true);
  });

  it('rejects a proposal when a relied-upon event was moved', () => {
    const events = [event({ id: 'lecture' })];
    const versions = fingerprintEvents(events);
    const moved = [event({ id: 'lecture', startMinutes: 700, endMinutes: 760 })];
    const result = checkFreshness(proposal({ versions }), moved);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.changedIds).toContain('lecture');
  });

  it('rejects a proposal when a new event now occupies the chosen time', () => {
    const versions = fingerprintEvents([]);
    const next = [event({ id: 'new-appointment', date: '2026-11-25', startMinutes: 545, endMinutes: 595 })];
    const result = checkFreshness(proposal({ versions }), next);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.changedIds).toContain('new-appointment');
  });

  it('explains what to do instead of applying anyway', () => {
    const versions = fingerprintEvents([event({ id: 'lecture' })]);
    const result = checkFreshness(proposal({ versions }), []);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/calendar changed/i);
  });

  it('ignores new events that do not touch the proposed time', () => {
    const versions = fingerprintEvents([]);
    const next = [event({ id: 'elsewhere', date: '2026-11-26', startMinutes: 600, endMinutes: 660 })];
    expect(checkFreshness(proposal({ versions }), next).ok).toBe(true);
  });
});

describe('applying a proposal', () => {
  it('adds the agreed sessions as session events', () => {
    let written: SchedulingEvent[] | null = null;
    const outcome = applyProposal({
      proposal: proposal(),
      events: [],
      writer: next => { written = next; },
      makeEventId,
      taskTitle: 'Biology revision',
    });

    expect(outcome.ok).toBe(true);
    expect(written).not.toBeNull();
    expect(written![0]).toMatchObject({
      title: 'Biology revision',
      date: '2026-11-25',
      startMinutes: 540,
      endMinutes: 600,
      sessionOf: 'task-1',
    });
  });

  it('refuses when the chosen time is no longer free', () => {
    const outcome = applyProposal({
      proposal: proposal(),
      events: [event({ id: 'late-booked', date: '2026-11-25', startMinutes: 550, endMinutes: 590 })],
      writer: () => { throw new Error('writer should not run'); },
      makeEventId,
      taskTitle: 'Biology revision',
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error).toContain('no longer free');
  });

  it('refuses an empty proposal', () => {
    const outcome = applyProposal({
      proposal: proposal({ sessions: [] }),
      events: [],
      writer: () => { throw new Error('writer should not run'); },
      makeEventId,
      taskTitle: 'Biology revision',
    });
    expect(outcome.ok).toBe(false);
  });

  it('refuses to duplicate an existing event id', () => {
    const outcome = applyProposal({
      proposal: proposal(),
      events: [event({ id: 's1-event-0', date: '2026-12-01', startMinutes: 60, endMinutes: 90 })],
      writer: () => { throw new Error('writer should not run'); },
      makeEventId,
      taskTitle: 'Biology revision',
    });
    expect(outcome.ok).toBe(false);
  });
});

describe('verification after writing', () => {
  it('confirms when the stored calendar really contains the new sessions', () => {
    const stored = [event({ id: 's1-event-0' })];
    expect(verifyApplied(['s1-event-0'], stored)).toEqual({ ok: true, missing: [] });
  });

  it('reports the sessions that failed to persist', () => {
    const result = verifyApplied(['s1-event-0', 'missing'], [event({ id: 's1-event-0' })]);
    expect(result.ok).toBe(false);
    expect(result.missing).toEqual(['missing']);
  });
});

describe('undo', () => {
  const created = event({ id: 's1-event-0', title: 'Biology revision', date: '2026-11-25', startMinutes: 540, endMinutes: 600, sessionOf: 'task-1' });

  it('removes what the operation added', () => {
    let written: SchedulingEvent[] | null = null;
    const outcome = undoOperation({
      record: { operationId: 'p1', addedEventIds: ['s1-event-0'] },
      events: [created, event({ id: 'lecture' })],
      expected: [created],
      writer: next => { written = next; },
    });
    expect(outcome.ok).toBe(true);
    expect(written!.map((item: SchedulingEvent) => item.id)).toEqual(['lecture']);
  });

  it('refuses to undo over a later edit and explains why', () => {
    const edited = { ...created, startMinutes: 700, endMinutes: 760 };
    const outcome = undoOperation({
      record: { operationId: 'p1', addedEventIds: ['s1-event-0'] },
      events: [edited],
      expected: [created],
      writer: () => { throw new Error('writer should not run'); },
    });
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error).toMatch(/edited since/i);
  });

  it('treats an already-deleted session as nothing to undo', () => {
    let written: SchedulingEvent[] | null = null;
    const outcome = undoOperation({
      record: { operationId: 'p1', addedEventIds: ['s1-event-0'] },
      events: [event({ id: 'lecture' })],
      expected: [created],
      writer: next => { written = next; },
    });
    expect(outcome.ok).toBe(true);
    expect(written!.map((item: SchedulingEvent) => item.id)).toEqual(['lecture']);
  });
});
