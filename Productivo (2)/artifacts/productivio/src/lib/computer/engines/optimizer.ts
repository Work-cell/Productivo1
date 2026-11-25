/**
 * Weekly optimizer.
 *
 * Builds a whole week of study sessions from the tasks that are ready to be
 * planned. It is deliberately built out of the engines that already exist —
 * availability, suggestions, priority, validator — rather than from new
 * scheduling rules, so there is only ever one definition of "a valid slot".
 *
 * The outer loop is a *strategy*: an object that decides which task to place
 * next. Greedy is the only strategy today, and it is the right default: place
 * the most urgent work first, in the best-scoring slot, then re-read the week
 * so the next placement sees the previous one as busy. Adding a different
 * strategy later means passing a different function, not editing this file.
 *
 * Hard constraints are never traded for a better score. Every candidate comes
 * out of `suggestPlacements`, which filters before it scores, and the finished
 * plan is then re-checked by the independent validator.
 */

import {
  dateRange,
  daysBetween,
  type ISODate,
  type ProposedSession,
  type SchedulingEvent,
  type SchedulingPreferences,
  type SchedulingTask,
  type UnscheduledItem,
} from '../types';
import { analyzeTasks, type AnalyzedTask } from './task-analyzer';
import { findAvailability } from './availability';
import { rankByPriority, weightsForMode } from './priority';
import { suggestPlacements, suggestionWeightsForMode } from './suggestions';
import { detectConflicts } from './conflicts';
import { validateSchedule } from './validator';

export type WeekStart = 'monday' | 'sunday';

export type PlannedSession = ProposedSession & {
  /** Why this slot was chosen, in plain language. */
  reason: string;
  title: string;
};

export type WeekPlan = {
  /** Inclusive week bounds actually planned. */
  startDate: ISODate;
  endDate: ISODate;
  sessions: PlannedSession[];
  /** Sessions grouped by date, in chronological order, for the preview. */
  byDate: Array<{ date: ISODate; sessions: PlannedSession[]; minutes: number }>;
  unscheduled: UnscheduledItem[];
  /** Tasks that were skipped and why (completed, already booked, invalid). */
  skipped: Array<{ taskId: string; title: string; reason: string }>;
  warnings: string[];
  minutesPlaced: number;
  minutesRequested: number;
};

export type WeekStrategy = {
  id: string;
  /** Orders the work that is about to be placed. */
  order: (entries: AnalyzedTask[], preferences: SchedulingPreferences, today: ISODate) => AnalyzedTask[];
};

/** Place the most urgent work first, then the next, and so on. */
export const greedyStrategy: WeekStrategy = {
  id: 'greedy',
  order: (entries, preferences, today) => {
    const ranked = rankByPriority(
      entries.map(entry => ({
        task: entry.task,
        today,
        remainingMinutes: entry.remainingMinutes ?? 0,
      })),
      weightsForMode(preferences.schedulingMode),
    );
    const byId = new Map(entries.map(entry => [entry.task.id, entry]));
    return ranked.map(entry => byId.get(entry.task.id)).filter((entry): entry is AnalyzedTask => Boolean(entry));
  },
};

export const STRATEGIES: Record<string, WeekStrategy> = {
  greedy: greedyStrategy,
};

/**
 * The seven dates of the week containing `today`.
 *
 * `today` itself is always included, so a week that has already started still
 * gets the remaining days rather than only next week.
 */
export function weekRange(today: ISODate, weekStart: WeekStart = 'monday'): { startDate: ISODate; endDate: ISODate } {
  const parsed = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(parsed)) return { startDate: today, endDate: today };

  const weekday = new Date(parsed).getUTCDay(); // 0 = Sunday
  const daysSinceStart = weekStart === 'monday' ? (weekday === 0 ? 6 : weekday - 1) : weekday;
  const start = new Date(parsed - daysSinceStart * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const end = new Date(Date.parse(`${start}T00:00:00Z`) + 6 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return { startDate: start, endDate: end };
}

export type PlanWeekInput = {
  tasks: SchedulingTask[];
  events: SchedulingEvent[];
  preferences: SchedulingPreferences;
  today: ISODate;
  /** Optional: only plan this window instead of the natural week. */
  startDate?: ISODate;
  endDate?: ISODate;
  strategy?: WeekStrategy;
  makeId: (taskId: string, index: number) => string;
};

/**
 * Produces a week of sessions, or an honest account of what would not fit.
 *
 * Iteration order inside the placement loop matters: after each new session is
 * appended to the working calendar, availability is recomputed, so no two
 * placements can ever claim the same minutes. That is slower than subtracting
 * intervals by hand but it means there is exactly one implementation of
 * "free time", and it is the one the other operations use.
 */
export function planWeek(input: PlanWeekInput): WeekPlan {
  const { tasks, events, preferences, today, makeId } = input;
  const strategy = input.strategy ?? greedyStrategy;
  const range = input.startDate && input.endDate
    ? { startDate: input.startDate, endDate: input.endDate }
    : weekRange(today);

  const analysis = analyzeTasks({ tasks, events, preferences, today });

  const skipped = analysis.tasks
    .filter(entry =>
      entry.classification === 'completed' ||
      entry.classification === 'invalid' ||
      entry.classification === 'already-scheduled',
    )
    .map(entry => ({ taskId: entry.task.id, title: entry.task.title, reason: entry.reason }));

  const ordered = strategy.order(analysis.eligible, preferences, today);

  // The working calendar starts as the real one and grows as work is placed,
  // so later placements see earlier ones.
  const working: SchedulingEvent[] = [...events];
  const planned: PlannedSession[] = [];
  const unscheduled: UnscheduledItem[] = [];
  const warnings: string[] = [...analysis.warnings];
  let minutesRequested = 0;
  let minutesPlaced = 0;
  let sessionCounter = 0;

  for (const entry of ordered) {
    const task = entry.task;
    let remaining = entry.remainingMinutes ?? 0;
    minutesRequested += remaining;

    if (remaining <= 0) continue;

    // Stop early when the task's own window is entirely behind us.
    if (task.dueDate < range.startDate) {
      unscheduled.push({
        taskId: task.id,
        title: task.title,
        reason: `The deadline (${task.dueDate}) is before this week starts.`,
        suggestion: 'Move the deadline forward, or schedule it with "Find a suitable time" for the current week.',
      });
      continue;
    }

    // Never look past the task's deadline, or past the end of the week.
    const dayLimit = task.dueDate < range.endDate ? task.dueDate : range.endDate;
    let placedForTask = 0;
    let guard = 0;

    while (remaining > 0 && guard < 40) {
      guard += 1;

      const availability = findAvailability({
        startDate: range.startDate,
        endDate: dayLimit,
        events: working,
        preferences,
        minimumSlotMinutes: preferences.minSessionMinutes,
      });

      const candidates = suggestPlacements({
        task,
        remainingMinutes: remaining,
        sessionMinutes: entry.sessionMinutes ?? remaining,
        splittable: entry.splittable,
        freeSlots: availability.freeSlots,
        existingSessions: planned
          .filter(session => session.taskId === task.id)
          .map(({ id, taskId, date, startMinutes, endMinutes }) => ({ id, taskId, date, startMinutes, endMinutes })),
        preferences,
        weights: suggestionWeightsForMode(preferences.schedulingMode),
        limit: 1,
        makeId,
        assignedByDate: workMinutesByDate(working),
      });

      if (!candidates.length) break;

      const choice = candidates[0];
      sessionCounter += 1;
      const session: PlannedSession = {
        id: makeId(task.id, sessionCounter),
        taskId: task.id,
        date: choice.slot.date,
        startMinutes: choice.slot.startMinutes,
        endMinutes: choice.slot.startMinutes + choice.minutes,
        reason: choice.reasons.join(' '),
        title: task.title,
      };

      planned.push(session);
      // Adding it to the working calendar is what prevents a double booking.
      working.push({
        id: session.id,
        title: task.title,
        date: session.date,
        startMinutes: session.startMinutes,
        endMinutes: session.endMinutes,
        sessionOf: task.id,
      });

      const spent = session.endMinutes - session.startMinutes;
      remaining -= spent;
      placedForTask += spent;
    }

    minutesPlaced += placedForTask;

    if (remaining > 0) {
      unscheduled.push({
        taskId: task.id,
        title: task.title,
        reason:
          placedForTask === 0
            ? `No usable gap was free between ${range.startDate} and ${dayLimit} for a ${entry.splittable ? `${preferences.minSessionMinutes}-minute` : `${entry.remainingMinutes}-minute`} session.`
            : `Only ${placedForTask} of ${entry.remainingMinutes} minutes fitted; ${remaining} minutes still need a home.`,
        suggestion:
          placedForTask === 0
            ? 'Widen your working hours for this week, or allow this task to be split into shorter sessions.'
            : 'Add another free day, or allow this task to be split into shorter sessions.',
      });
    }

    if (guard >= 40) {
      warnings.push(`Stopped planning "${task.title}" after 40 sessions, which usually means the settings allow very short ones.`);
    }
  }

  const chrono = [...planned].sort(
    (left, right) =>
      left.date.localeCompare(right.date) ||
      left.startMinutes - right.startMinutes ||
      left.taskId.localeCompare(right.taskId),
  );

  const byDate = groupByDate(chrono);

  if (ordered.length && !planned.length) {
    warnings.push('No task could be placed this week with the current working hours.');
  }

  return {
    startDate: range.startDate,
    endDate: range.endDate,
    sessions: chrono,
    byDate,
    unscheduled,
    skipped,
    warnings: Array.from(new Set(warnings)),
    minutesPlaced,
    minutesRequested,
  };
}

export type WeekCheck = {
  valid: boolean;
  errors: string[];
  advice: string[];
};

/**
 * Re-checks a finished plan from the outside.
 *
 * The optimizer is not trusted to mark its own homework: this runs the same
 * validator and conflict detector the other operations use, against the real
 * calendar rather than the optimizer's working copy.
 */
export function checkWeekPlan({
  plan,
  events,
  tasks,
  preferences,
  today,
}: {
  plan: WeekPlan;
  events: SchedulingEvent[];
  tasks: SchedulingTask[];
  preferences: SchedulingPreferences;
  today: ISODate;
}): WeekCheck {
  const validation = validateSchedule({
    sessions: plan.sessions,
    events,
    tasks,
    preferences,
  });
  const conflicts = detectConflicts({
    sessions: plan.sessions,
    events,
    tasks,
    preferences,
    today,
  });

  const errors = [
    ...validation.issues.map(issue => issue.message),
    ...conflicts.hard.map(conflict => conflict.message),
  ];

  return {
    valid: errors.length === 0,
    errors: Array.from(new Set(errors)),
    advice: Array.from(new Set(conflicts.soft.map(conflict => conflict.message))),
  };
}

/** Minutes of *work* already booked per day. Lectures and errands do not count. */
export function workMinutesByDate(events: SchedulingEvent[]): Record<string, number> {
  const byDate: Record<string, number> = {};
  for (const event of events) {
    if (!event.sessionOf) continue;
    const minutes = Math.max(0, event.endMinutes - event.startMinutes);
    byDate[event.date] = (byDate[event.date] ?? 0) + minutes;
  }
  return byDate;
}

const groupByDate = (sessions: PlannedSession[]): WeekPlan['byDate'] => {
  const map = new Map<ISODate, PlannedSession[]>();
  for (const session of sessions) {
    const list = map.get(session.date) ?? [];
    list.push(session);
    map.set(session.date, list);
  }
  return Array.from(map.entries())
    .sort((left, right) => left[0].localeCompare(right[0]))
    .map(([date, list]) => ({
      date,
      sessions: list,
      minutes: list.reduce((sum, session) => sum + (session.endMinutes - session.startMinutes), 0),
    }));
};

/** Convenience for the preview: how many days of the week actually hold work. */
export const activeDays = (plan: WeekPlan): number => plan.byDate.length;

/** Days left in the planned week, used in the explanation text. */
export const daysRemaining = (plan: WeekPlan, today: ISODate): number =>
  Math.max(0, daysBetween(today, plan.endDate) + 1);

/** The dates the planner actually considered. */
export const plannedDates = (plan: WeekPlan): ISODate[] => dateRange(plan.startDate, plan.endDate);
