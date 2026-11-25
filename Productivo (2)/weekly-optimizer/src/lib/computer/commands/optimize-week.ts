/**
 * Command controller for "Optimize my week".
 *
 * Same contract as the other operations: read the planner, run the engines,
 * return a checked proposal, never write. The panel decides when to apply.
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
import {
  checkWeekPlan,
  planWeek,
  STRATEGIES,
  weekRange,
  type PlannedSession,
  type WeekPlan,
  type WeekStart,
} from '../engines/optimizer';
import type { PlannerSnapshot } from './find-time';

export type OptimizeWeekRequest = {
  operation: 'OPTIMIZE_WEEK';
  /** Optional explicit window; defaults to the week containing today. */
  startDate?: ISODate;
  endDate?: ISODate;
  weekStart?: WeekStart;
  /** Strategy id; unknown values fall back to the default rather than failing. */
  strategy?: string;
};

export type OptimizeWeekResult = {
  operation: 'OPTIMIZE_WEEK';
  status: 'success' | 'nothing-to-do' | 'no-options' | 'failed';
  plan: WeekPlan | null;
  /** Sessions that would be created if the student accepts the plan. */
  proposedSessions: PlannedSession[];
  warnings: string[];
  errors: string[];
  /** Soft advice from the conflict detector, shown but never blocking. */
  advice: string[];
  explanation: string;
  canApply: boolean;
};

const defaultIdFactory = (taskId: string, index: number): string =>
  `session-${taskId}-${index}-${Date.now().toString(36)}`;

export function optimizeWeek(
  request: OptimizeWeekRequest,
  snapshot: PlannerSnapshot,
  makeId: (taskId: string, index: number) => string = defaultIdFactory,
): OptimizeWeekResult {
  const preferences: SchedulingPreferences = resolvePreferences(snapshot.preferences);
  const strategy = STRATEGIES[request.strategy ?? ''] ?? STRATEGIES.greedy;

  const range = request.startDate && request.endDate
    ? { startDate: request.startDate, endDate: request.endDate }
    : weekRange(snapshot.today, request.weekStart ?? 'monday');

  if (range.endDate < range.startDate) {
    return {
      operation: 'OPTIMIZE_WEEK',
      status: 'failed',
      plan: null,
      proposedSessions: [],
      warnings: [],
      errors: ['The planning window ends before it starts.'],
      advice: [],
      explanation: 'The planning window ends before it starts, so nothing could be planned.',
      canApply: false,
    };
  }

  const plan = planWeek({
    tasks: snapshot.tasks,
    events: snapshot.events,
    preferences,
    today: snapshot.today,
    startDate: range.startDate,
    endDate: range.endDate,
    strategy,
    makeId,
  });

  const check = checkWeekPlan({
    plan,
    events: snapshot.events,
    tasks: snapshot.tasks,
    preferences,
    today: snapshot.today,
  });

  const failures = check.errors;

  if (!plan.sessions.length) {
    const nothingReady = plan.unscheduled.length === 0 && plan.skipped.length === 0;
    const explanation = nothingReady
      ? 'There is nothing ready to plan this week. Add a task with a time estimate first.'
      : plan.unscheduled.length
        ? `Nothing could be placed this week. ${describeUnscheduled(plan)}`
        : `Every task in this window is already scheduled or complete, so there is nothing to add.`;
    return {
      operation: 'OPTIMIZE_WEEK',
      status: nothingReady ? 'nothing-to-do' : 'no-options',
      plan,
      proposedSessions: [],
      warnings: plan.warnings,
      errors: failures,
      advice: check.advice,
      explanation: failures.length ? `${explanation} The proposal also failed checking: ${failures[0]}` : explanation,
      canApply: false,
    };
  }

  // A plan that fails the independent check is never offered for approval.
  if (failures.length) {
    return {
      operation: 'OPTIMIZE_WEEK',
      status: 'failed',
      plan,
      proposedSessions: [],
      warnings: plan.warnings,
      errors: failures,
      advice: check.advice,
      explanation: `The week could not be checked out safely: ${failures[0]}`,
      canApply: false,
    };
  }

  const dayCount = plan.byDate.length;
  const explanation = [
    `${plan.sessions.length} ${plan.sessions.length === 1 ? 'session' : 'sessions'} across ${dayCount} ${dayCount === 1 ? 'day' : 'days'}`,
    `covering ${formatDuration(plan.minutesPlaced)} of ${formatDuration(plan.minutesRequested)} of ready work.`,
    plan.unscheduled.length
      ? `${plan.unscheduled.length} ${plan.unscheduled.length === 1 ? 'task' : 'tasks'} could not be fully fitted and ${plan.unscheduled.length === 1 ? 'is' : 'are'} listed below.`
      : 'Every ready task fits.',
    `Planned ${shortDate(plan.startDate)} to ${shortDate(plan.endDate)}.`,
  ].join(' ');

  return {
    operation: 'OPTIMIZE_WEEK',
    status: 'success',
    plan,
    proposedSessions: plan.sessions,
    warnings: plan.warnings,
    errors: [],
    advice: check.advice,
    explanation,
    canApply: true,
  };
}

function describeUnscheduled(plan: WeekPlan): string {
  const first = plan.unscheduled[0];
  return first ? `"${first.title}" could not be placed: ${first.reason}` : '';
}

function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} minutes`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!rest) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  return `${hours}h ${rest}m`;
}

const shortDate = (date: ISODate): string => {
  const parsed = new Date(`${date}T12:00:00`);
  return Number.isNaN(parsed.getTime())
    ? date
    : parsed.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
};

/** Shares the request-validation contract with the other operations. */
export function validateWeekRequest(raw: unknown):
  | { ok: true; request: OptimizeWeekRequest }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'The request was not understood.' };
  const request = raw as Record<string, unknown>;
  if (request.operation !== 'OPTIMIZE_WEEK') {
    return { ok: false, error: `"${String(request.operation)}" is not the weekly optimizer.` };
  }
  for (const key of ['startDate', 'endDate'] as const) {
    const value = request[key];
    if (value === undefined) continue;
    // Shape alone is not enough: 2026-13-01 matches the pattern but is not a day.
    if (typeof value !== 'string' || !isIsoDate(value)) {
      return { ok: false, error: 'Choose a real date for the planning window.' };
    }
  }
  if (request.weekStart !== undefined && request.weekStart !== 'monday' && request.weekStart !== 'sunday') {
    return { ok: false, error: 'The week must start on Monday or Sunday.' };
  }
  return {
    ok: true,
    request: {
      operation: 'OPTIMIZE_WEEK',
      startDate: request.startDate as string | undefined,
      endDate: request.endDate as string | undefined,
      weekStart: request.weekStart as WeekStart | undefined,
      strategy: typeof request.strategy === 'string' ? request.strategy : undefined,
    },
  };
}

/** Exposed for the preview header: which week will be planned. */
export const upcomingWeek = (today: ISODate, weekStart: WeekStart = 'monday') => weekRange(today, weekStart);

/** Re-exported so the panel can show a session's origin without importing engines. */
export type { PlannedSession, WeekPlan };

/** Tells the UI whether a task already has sessions this week. */
export const scheduledThisWeek = (
  taskId: string,
  events: SchedulingEvent[],
  startDate: ISODate,
  endDate: ISODate,
): ProposedSession[] =>
  events
    .filter(event => event.sessionOf === taskId && event.date >= startDate && event.date <= endDate)
    .map(event => ({
      id: event.id,
      taskId,
      date: event.date,
      startMinutes: event.startMinutes,
      endMinutes: event.endMinutes,
    }));

/** Kept for symmetry with the other commands; unused tasks are reported, not hidden. */
export const unplannableTasks = (tasks: SchedulingTask[]): SchedulingTask[] =>
  tasks.filter(task => !task.completed && !task.durationMinutes && !task.remainingMinutes);
