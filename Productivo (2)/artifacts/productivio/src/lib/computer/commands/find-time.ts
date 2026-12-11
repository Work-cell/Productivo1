/**
 * Command controller.
 *
 * The single entry point between the UI and the engines. It validates the
 * request, reads the planner snapshot, runs the relevant engines, and returns a
 * structured result. It never writes to storage — execution is a separate step
 * that only runs after the student approves.
 *
 * Unknown operations are rejected rather than guessed at.
 */

import {
  isIsoDate,
  resolvePreferences,
  type ISODate,
  type SchedulingEvent,
  type SchedulingPreferences,
  type SchedulingTask,
  type ProposedSession,
} from '../types';
import { analyzeTasks } from '../engines/task-analyzer';
import { findAvailability, freeMinutes } from '../engines/availability';
import { detectConflicts } from '../engines/conflicts';
import { validateSchedule } from '../engines/validator';
import {
  sessionsFromChoice,
  suggestPlacements,
  suggestionWeightsForMode,
  type ScoredCandidate,
} from '../engines/suggestions';
import { rankByPriority } from '../engines/priority';

/** The planner snapshot as the Computer sees it. */
export type PlannerSnapshot = {
  tasks: SchedulingTask[];
  events: SchedulingEvent[];
  /** Stored preferences, which may be partial. */
  preferences?: Partial<SchedulingPreferences>;
  today: ISODate;
};

export type FindTimeRequest = {
  operation: 'FIND_SUITABLE_TIME';
  taskId: string;
  /** Optional override, e.g. when the task has no duration yet. */
  durationMinutes?: number;
  /** Optional override of the search window. */
  startDate?: ISODate;
  endDate?: ISODate;
  limit?: number;
  /**
   * Which ranked candidate to build the proposal from. The UI uses this to ask
   * the controller for a different option, so the proposal rules stay in one
   * place instead of being re-implemented by the panel.
   */
  candidateIndex?: number;
};

export type ComputerRequest = FindTimeRequest;

export type FindTimeResult = {
  operation: 'FIND_SUITABLE_TIME';
  status: 'success' | 'needs-input' | 'no-options' | 'failed';
  task?: SchedulingTask;
  remainingMinutes?: number;
  candidates: ScoredCandidate[];
  /** Sessions that would be created if the student accepts the top choice. */
  proposedSessions: ProposedSession[];
  /** Minutes that would still need placing after the proposal. */
  unplacedMinutes: number;
  warnings: string[];
  errors: string[];
  /** Plain-language explanation of what happened, from the real numbers. */
  explanation: string;
  /** True when a proposal exists and could be executed after approval. */
  canApply: boolean;
};

const addDays = (date: ISODate, days: number): ISODate => {
  const parsed = Date.parse(`${date}T00:00:00Z`);
  return new Date(parsed + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
};

/** Deterministic-ish id that stays readable in a preview and an undo record. */
const defaultIdFactory = (prefix: string, index: number): string =>
  `session-${prefix}-${Date.now().toString(36)}-${index}`;

/**
 * Runs "find a suitable time" for one task.
 *
 * The search window defaults to today → the task's deadline, capped at four
 * weeks so a distant deadline does not produce an unbounded scan.
 */
export function findSuitableTime(
  request: FindTimeRequest,
  snapshot: PlannerSnapshot,
  makeId: (taskId: string, index: number) => string = defaultIdFactory,
  now: Date = new Date(),
): FindTimeResult {
  const fail = (message: string): FindTimeResult => ({
    operation: 'FIND_SUITABLE_TIME',
    status: 'failed',
    candidates: [],
    proposedSessions: [],
    unplacedMinutes: 0,
    warnings: [],
    errors: [message],
    explanation: message,
    canApply: false,
  });

  if (!request.taskId) return fail('No task was chosen.');

  const task = snapshot.tasks.find(entry => entry.id === request.taskId);
  if (!task) return fail('That task is not in your planner any more. Refresh and try again.');
  if (task.completed) return fail(`"${task.title}" is already completed, so there is nothing to schedule.`);

  const preferences = resolvePreferences(snapshot.preferences);

  // A duration supplied by the form is treated as the authoritative estimate.
  const effectiveTask: SchedulingTask = request.durationMinutes
    ? {
        ...task,
        durationMinutes: request.durationMinutes,
        remainingMinutes: request.durationMinutes,
      }
    : task;

  const analysis = analyzeTasks({
    tasks: [effectiveTask],
    events: snapshot.events,
    preferences,
    today: snapshot.today,
  });
  const analyzed = analysis.tasks[0];

  if (analyzed.classification === 'needs-duration') {
    return {
      operation: 'FIND_SUITABLE_TIME',
      status: 'needs-input',
      task: effectiveTask,
      candidates: [],
      proposedSessions: [],
      unplacedMinutes: 0,
      warnings: analysis.warnings,
      errors: [],
      explanation: `"${task.title}" needs a time estimate before it can be placed. ${analyzed.reason}`,
      canApply: false,
    };
  }
  if (analyzed.classification === 'invalid') {
    return fail(analyzed.reason);
  }
  if (analyzed.classification === 'already-scheduled') {
    return {
      operation: 'FIND_SUITABLE_TIME',
      status: 'success',
      task: effectiveTask,
      remainingMinutes: 0,
      candidates: [],
      proposedSessions: [],
      unplacedMinutes: 0,
      warnings: [],
      errors: [],
      explanation: analyzed.reason,
      canApply: false,
    };
  }

  const remainingMinutes = analyzed.remainingMinutes ?? 0;
  const sessionMinutes = analyzed.sessionMinutes ?? remainingMinutes;

  // Search window: explicit, otherwise now → deadline (capped at four weeks).
  const startDate = request.startDate && request.startDate > snapshot.today ? request.startDate : snapshot.today;
  const deadlineCap = addDays(startDate, 28);
  const dueCap = effectiveTask.dueDate < deadlineCap ? effectiveTask.dueDate : deadlineCap;
  const endDate = request.endDate ?? (dueCap >= startDate ? dueCap : startDate);

  if (endDate < startDate) {
    return fail('The search window ends before it starts.');
  }

  const availability = findAvailability({
    startDate,
    endDate,
    events: snapshot.events,
    preferences,
    minimumSlotMinutes: preferences.minSessionMinutes,
    notBefore: snapshot.today === localDateKey(now)
      ? {
          date: snapshot.today,
          minutes: now.getHours() * 60 + now.getMinutes() + (now.getSeconds() || now.getMilliseconds() ? 1 : 0),
        }
      : undefined,
  });

  const warnings = [...analysis.warnings, ...availability.warnings];

  const candidates = suggestPlacements({
    task: effectiveTask,
    remainingMinutes,
    sessionMinutes,
    splittable: analyzed.splittable,
    freeSlots: availability.freeSlots,
    existingSessions: snapshot.events
      .filter(event => event.sessionOf === effectiveTask.id)
      .map(event => ({
        id: event.id,
        taskId: effectiveTask.id,
        date: event.date,
        startMinutes: event.startMinutes,
        endMinutes: event.endMinutes,
      })),
    preferences,
    weights: suggestionWeightsForMode(preferences.schedulingMode),
    limit: request.limit ?? 5,
    assignedByDate: assignedMinutesByDate(snapshot.events),
    makeId,
  });

  if (!candidates.length) {
    const totalFree = freeMinutes(availability.freeSlots);
    const needed = analyzed.splittable
      ? Math.max(preferences.minSessionMinutes, sessionMinutes)
      : remainingMinutes;
    const explanation = analyzed.splittable
      ? `No gap of at least ${needed} minutes was free between ${startDate} and ${endDate}. ${totalFree} minutes were free in total, but none in a single usable block.`
      : `"${effectiveTask.title}" needs ${remainingMinutes} unbroken minutes, and no gap that long was free between ${startDate} and ${endDate} (${totalFree} minutes free in total). Try widening the dates, shortening the session, or allowing this task to be split.`;
    return {
      operation: 'FIND_SUITABLE_TIME',
      status: 'no-options',
      task: effectiveTask,
      remainingMinutes,
      candidates: [],
      proposedSessions: [],
      unplacedMinutes: remainingMinutes,
      warnings,
      errors: [],
      explanation,
      canApply: false,
    };
  }

  // Build the sessions implied by the chosen candidate and check them before
  // offering the proposal, so an invalid plan is never presented as ready.
  const candidateIndex = Math.min(
    Math.max(0, request.candidateIndex ?? 0),
    Math.max(0, candidates.length - 1),
  );
  const choice = candidates[candidateIndex];
  const { sessions, unplacedMinutes } = sessionsFromChoice({
    task: effectiveTask,
    choice,
    candidates,
    remainingMinutes,
    splittable: analyzed.splittable,
    preferences,
    makeId,
  });

  const validation = validateSchedule({
    sessions,
    events: snapshot.events,
    tasks: [effectiveTask],
    preferences,
  });
  const conflicts = detectConflicts({
    sessions,
    events: snapshot.events,
    tasks: [effectiveTask],
    preferences,
    today: snapshot.today,
  });

  if (!validation.valid || conflicts.hard.length) {
    const issue = validation.issues[0]?.message ?? conflicts.hard[0]?.message ?? 'The suggestion did not pass checking.';
    return {
      operation: 'FIND_SUITABLE_TIME',
      status: 'failed',
      task: effectiveTask,
      remainingMinutes,
      candidates,
      proposedSessions: [],
      unplacedMinutes: remainingMinutes,
      warnings,
      errors: [issue],
      explanation: `The best slot could not be checked out safely: ${issue}`,
      canApply: false,
    };
  }

  const top = choice;
  const slack = Math.max(0, (top.slot.endMinutes - top.slot.startMinutes) - top.minutes);
  const explanation = [
    candidateIndex === 0
      ? `Best match: ${top.slot.date}, ${clock(top.slot.startMinutes)}–${clock(top.slot.endMinutes)}.`
      : `Chosen option: ${top.slot.date}, ${clock(top.slot.startMinutes)}–${clock(top.slot.endMinutes)}.`,
    analyzed.splittable && sessions.length > 1
      ? `${sessions.length} sessions cover ${remainingMinutes - unplacedMinutes} of ${remainingMinutes} minutes.`
      : `${top.minutes} minutes covers ${analyzed.splittable ? 'part of' : 'all of'} the task.`,
    slack >= preferences.minSessionMinutes ? `There is ${slack} minutes spare in that gap.` : '',
    unplacedMinutes > 0 ? `${unplacedMinutes} minutes still need a home.` : '',
    ...top.reasons.slice(1),
  ].filter(Boolean).join(' ');

  return {
    operation: 'FIND_SUITABLE_TIME',
    status: 'success',
    task: effectiveTask,
    remainingMinutes,
    candidates,
    proposedSessions: sessions,
    unplacedMinutes,
    warnings: [...warnings, ...conflicts.soft.map(conflict => conflict.message)],
    errors: [],
    explanation,
    canApply: sessions.length > 0,
  };
}

/** Minutes already booked per day, so suggestions respect the daily limit. */
export function assignedMinutesByDate(events: SchedulingEvent[]): Record<string, number> {
  const byDate: Record<string, number> = {};
  for (const event of events) {
    if (!event.sessionOf) continue;
    byDate[event.date] = (byDate[event.date] ?? 0) + Math.max(0, event.endMinutes - event.startMinutes);
  }
  return byDate;
}

/**
 * Validates a raw request from the UI. Returns an error string rather than
 * throwing, so the controller can show a plain message.
 */
export function validateRequest(raw: unknown): { ok: true; request: ComputerRequest } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'The request was not understood.' };
  const request = raw as Record<string, unknown>;
  if (request.operation !== 'FIND_SUITABLE_TIME') {
    return { ok: false, error: `"${String(request.operation)}" is not an operation the Computer supports yet.` };
  }
  if (typeof request.taskId !== 'string' || !request.taskId) {
    return { ok: false, error: 'Choose a task first.' };
  }
  if (request.durationMinutes !== undefined) {
    const value = request.durationMinutes;
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 24 * 60) {
      return { ok: false, error: 'The time estimate must be between 1 minute and 24 hours.' };
    }
  }
  for (const key of ['startDate', 'endDate'] as const) {
    const value = request[key];
    if (value === undefined) continue;
    // Pattern matching alone would accept 2026-13-01.
    if (typeof value !== 'string' || !isIsoDate(value)) {
      return { ok: false, error: 'Choose a real date for the search window.' };
    }
  }
  return {
    ok: true,
    request: {
      operation: 'FIND_SUITABLE_TIME',
      taskId: request.taskId,
      durationMinutes: request.durationMinutes as number | undefined,
      startDate: request.startDate as string | undefined,
      endDate: request.endDate as string | undefined,
      limit: typeof request.limit === 'number' ? request.limit : undefined,
    },
  };
}

/** Orders candidate tasks for the picker so urgent work is offered first. */
export function taskPickerOrder(snapshot: PlannerSnapshot) {
  const preferences = resolvePreferences(snapshot.preferences);
  const analysis = analyzeTasks({
    tasks: snapshot.tasks,
    events: snapshot.events,
    preferences,
    today: snapshot.today,
  });
  const rankable = analysis.tasks.filter(entry => entry.classification === 'ready' || entry.classification === 'overdue');
  return rankByPriority(
    rankable.map(entry => ({
      task: entry.task,
      today: snapshot.today,
      remainingMinutes: entry.remainingMinutes ?? 0,
    })),
  );
}

const clock = (minutes: number): string => {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(mins).padStart(2, '0')} ${suffix}`;
};

const localDateKey = (date: Date): ISODate =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
