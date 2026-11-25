/**
 * Execution service.
 *
 * The only module that turns an agreed proposal into stored changes. Engines
 * never write; the controller never writes; this does, once, after approval.
 *
 * Responsibilities, in order:
 * 1. Re-read the affected records and confirm nothing changed since the preview
 *    (stale proposals are refused rather than forced through).
 * 2. Build the calendar events for the agreed sessions.
 * 3. Hand them to the caller's writer, which uses the app's existing setters.
 * 4. Verify the result by re-reading it from storage.
 * 5. Keep enough information to undo, and refuse to undo blindly if later edits
 *    would be overwritten.
 */

import type { ProposedSession, SchedulingEvent } from '../types';

export type RecordVersions = Record<string, string>;

export type Proposal = {
  id: string;
  operation: 'FIND_SUITABLE_TIME' | 'OPTIMIZE_WEEK' | 'ADD_TASK' | 'REORGANIZE_DAY' | 'RESOLVE_CONFLICTS';
  createdAt: number;
  taskId?: string;
  /** Session summaries shown in the preview. */
  sessions: ProposedSession[];
  /** Fingerprints of the records the proposal depends on. */
  versions: RecordVersions;
  explanation: string;
};

/** A cheap, stable fingerprint of the things a proposal relies on. */
export const fingerprintEvents = (events: SchedulingEvent[]): RecordVersions => {
  const versions: RecordVersions = {};
  for (const event of events) {
    versions[event.id] = `${event.date}|${event.startMinutes}|${event.endMinutes}|${event.title}`;
  }
  return versions;
};

export type StaleCheck =
  | { ok: true }
  | { ok: false; reason: string; changedIds: string[] };

/**
 * Compares the calendar against the versions captured when the proposal was made.
 *
 * A proposal is stale when a record it relied on was moved, retitled or removed,
 * or when something new now occupies the time it wanted. Either way the student
 * must see the updated situation before anything is written.
 */
export function checkFreshness(proposal: Proposal, currentEvents: SchedulingEvent[]): StaleCheck {
  const current = fingerprintEvents(currentEvents);
  const changedIds: string[] = [];

  for (const [id, version] of Object.entries(proposal.versions)) {
    if (current[id] !== version) changedIds.push(id);
  }

  // A brand-new event that overlaps a proposed session is also a conflict the
  // proposal could not have accounted for.
  const known = new Set(Object.keys(proposal.versions));
  for (const event of currentEvents) {
    if (known.has(event.id)) continue;
    const clash = proposal.sessions.some(
      session =>
        session.date === event.date &&
        session.startMinutes < event.endMinutes &&
        session.endMinutes > event.startMinutes,
    );
    if (clash) changedIds.push(event.id);
  }

  if (!changedIds.length) return { ok: true };

  const unique = Array.from(new Set(changedIds));
  return {
    ok: false,
    reason:
      unique.length === 1
        ? 'Your calendar changed since these times were suggested. Check the updated calendar before adding them.'
        : 'Several calendar entries changed since these times were suggested. Check the updated calendar before adding them.',
    changedIds: unique,
  };
}

export type ApplyOutcome =
  /**
   * `addedEvents` mirrors what was written, so undo can compare against it.
   * `movedFrom` holds the exact previous values of any events that were moved,
   * so undo can put them back; `movedTo` holds what they were written as.
   */
  | {
      ok: true;
      addedEventIds: string[];
      addedEvents: SchedulingEvent[];
      movedFrom: SchedulingEvent[];
      movedTo: SchedulingEvent[];
    }
  | { ok: false; error: string };

/**
 * Applies a proposal through the supplied writer.
 *
 * `writer` is expected to be the app's own persistence path (setEvents →
 * writePlannerTransaction). The result is verified afterwards by the caller
 * re-reading storage, so "saved" means saved rather than "the call returned".
 */
export function applyProposal({
  proposal,
  events,
  writer,
  makeEventId,
  color = 'teal',
  taskTitle,
  titleFor,
  moves = [],
}: {
  proposal: Proposal;
  events: SchedulingEvent[];
  writer: (next: SchedulingEvent[]) => void;
  makeEventId: (session: ProposedSession, index: number) => string;
  color?: string;
  taskTitle: string;
  /** Optional per-session title, used when a batch covers several tasks. */
  titleFor?: (session: ProposedSession) => string;
  /** Existing sessions to relocate, from and to. Only movable sessions may appear. */
  moves?: Array<{ eventId: string; to: { date: string; startMinutes: number; endMinutes: number } }>;
}): ApplyOutcome {
  if (!proposal.sessions.length && !moves.length) {
    return { ok: false, error: 'There is nothing to add.' };
  }

  const existingIds = new Set(events.map(event => event.id));
  const additions: SchedulingEvent[] = [];

  /* -------------------------------- moves -------------------------------- */

  const movedFrom: SchedulingEvent[] = [];
  const movedTo = new Map<string, SchedulingEvent>();

  for (const move of moves) {
    const current = events.find(event => event.id === move.eventId);
    if (!current) {
      return { ok: false, error: 'One of the sessions to move is no longer on your calendar.' };
    }
    if (!current.sessionOf) {
      return { ok: false, error: `"${current.title}" is not a study session, so it will not be moved.` };
    }
    const length = current.endMinutes - current.startMinutes;
    if (move.to.endMinutes - move.to.startMinutes !== length) {
      return { ok: false, error: 'A move would change a session length, which is not allowed.' };
    }
    movedFrom.push({ ...current });
    movedTo.set(move.eventId, {
      ...current,
      date: move.to.date,
      day: weekday(move.to.date),
      startMinutes: move.to.startMinutes,
      endMinutes: move.to.endMinutes,
    });
  }

  /* ------------------------------- additions ------------------------------ */

  for (const [index, session] of proposal.sessions.entries()) {
    const id = makeEventId(session, index);
    if (existingIds.has(id)) {
      return { ok: false, error: 'A calendar entry with that id already exists, so nothing was added.' };
    }
    existingIds.add(id);
    // Occupied time means both the original calendar and wherever moved
    // sessions will now sit.
    const clash = [...events.filter(event => !movedTo.has(event.id)), ...movedTo.values()].some(
      event =>
        event.date === session.date &&
        session.startMinutes < event.endMinutes &&
        session.endMinutes > event.startMinutes,
    );
    if (clash) {
      return {
        ok: false,
        error: 'That time is no longer free, so nothing was added. Find the time again to see what changed.',
      };
    }
    additions.push({
      id,
      title: (titleFor ?? (() => taskTitle))(session),
      date: session.date,
      day: weekday(session.date),
      startMinutes: session.startMinutes,
      endMinutes: session.endMinutes,
      color,
      sessionOf: session.taskId,
    });
  }

  // Moved sessions must not collide with each other, nor with anything fixed.
  const landed = [...movedTo.values()];
  const fixed = events.filter(event => !movedTo.has(event.id));
  for (const session of landed) {
    const clash = fixed.some(
      event =>
        event.date === session.date &&
        session.startMinutes < event.endMinutes &&
        session.endMinutes > event.startMinutes,
    );
    if (clash) {
      return { ok: false, error: `Moving "${session.title}" would overlap another commitment, so nothing was moved.` };
    }
  }
  for (let index = 0; index < landed.length; index += 1) {
    for (let other = index + 1; other < landed.length; other += 1) {
      const a = landed[index];
      const b = landed[other];
      if (a.date !== b.date) continue;
      if (a.startMinutes < b.endMinutes && b.startMinutes < a.endMinutes) {
        return { ok: false, error: 'Two sessions would end up on top of each other, so nothing was moved.' };
      }
    }
  }

  const next = events
    .map(event => movedTo.get(event.id) ?? event)
    .concat(additions);

  writer(next);
  return {
    ok: true,
    addedEventIds: additions.map(event => event.id),
    addedEvents: additions,
    movedFrom,
    movedTo: landed,
  };
}

export type UndoRecord = {
  operationId: string;
  addedEventIds: string[];
  /**
   * Events that were moved or edited, with their exact previous values.
   * Undo restores these only when the record still matches what was written.
   */
  previousEvents?: SchedulingEvent[];
  /** Task fields changed by the operation, if any. */
  taskChanges?: Array<{ taskId: string; previous: Record<string, unknown> }>;
  /** Tasks created by the operation; undo removes them along with its sessions. */
  createdTaskIds?: string[];
};

export type UndoOutcome =
  | { ok: true; removedEventIds: string[]; removedTaskIds: string[] }
  | { ok: false; error: string };

/**
 * Removes what an operation added, but only if it is still exactly as it was.
 *
 * If the student has since retitled or moved one of the created sessions, undo
 * refuses and explains, because silently deleting their later edit would be
 * worse than leaving the entry in place.
 */
export function undoOperation({
  record,
  events,
  expected,
  writer,
}: {
  record: UndoRecord;
  events: SchedulingEvent[];
  /** The sessions as they were created or moved to, for comparison. */
  expected: SchedulingEvent[];
  writer: (next: SchedulingEvent[]) => void;
}): UndoOutcome {
  const byId = new Map(events.map(event => [event.id, event]));
  const changed: string[] = [];

  for (const id of record.addedEventIds) {
    const current = byId.get(id);
    if (!current) continue; // Already gone: nothing to undo for this one.
    const original = expected.find(event => event.id === id);
    if (
      !original ||
      current.date !== original.date ||
      current.startMinutes !== original.startMinutes ||
      current.endMinutes !== original.endMinutes ||
      current.title !== original.title
    ) {
      changed.push(id);
    }
  }

  // Moved events are checked the same way: if the student has since altered
  // them again, restoring the old values would silently undo their edit.
  for (const original of record.previousEvents ?? []) {
    const current = byId.get(original.id);
    const written = expected.find(event => event.id === original.id);
    if (!current || !written) continue;
    if (
      current.date !== written.date ||
      current.startMinutes !== written.startMinutes ||
      current.endMinutes !== written.endMinutes
    ) {
      changed.push(original.id);
    }
  }

  if (changed.length) {
    return {
      ok: false,
      error:
        changed.length === 1
          ? 'One of the sessions has been edited since, so it was left alone. Undo stopped rather than overwrite your change.'
          : 'Some of the sessions have been edited since, so they were left alone. Undo stopped rather than overwrite your changes.',
    };
  }

  const remove = new Set(record.addedEventIds);
  const restore = new Map((record.previousEvents ?? []).map(event => [event.id, event]));
  const next: SchedulingEvent[] = [];
  for (const event of events) {
    if (remove.has(event.id)) continue;
    const original = restore.get(event.id);
    next.push(original ? { ...event, ...original } : event);
  }

  writer(next);
  return {
    ok: true,
    removedEventIds: Array.from(remove),
    // The caller owns the task list; it removes these, having seen the write
    // succeed.
    removedTaskIds: record.createdTaskIds ?? [],
  };
}

/**
 * Verifies that a write actually landed by re-reading the persisted events.
 * The caller supplies the reader (localStorage-backed), so this checks storage
 * rather than React state.
 */
export function verifyApplied(expectedIds: string[], stored: SchedulingEvent[]): { ok: boolean; missing: string[] } {
  const present = new Set(stored.map(event => event.id));
  const missing = expectedIds.filter(id => !present.has(id));
  return { ok: missing.length === 0, missing };
}

export type HistoryEntry = {
  id: string;
  operation: string;
  at: number;
  summary: string;
  addedEventIds: string[];
  undone?: boolean;
};

const weekday = (date: string): number => {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
};
