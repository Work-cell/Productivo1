/**
 * Priority engine.
 *
 * Answers "how soon should this happen, relative to everything else" with a
 * transparent 0–1 score, so any ordering it produces can be explained from the
 * numbers rather than asserted.
 *
 *   score = wU·urgency + wP·assignedPriority + wD·duration + wF·flexibility
 *
 * Two deliberate safeguards:
 *
 * - The score orders work; it never authorises breaking a hard constraint. The
 *   optimizer filters invalid placements first and only scores what survives.
 * - Ageing prevents starvation. A flexible, low-priority task that keeps getting
 *   postponed gains a little weight each day it waits, so it cannot be deferred
 *   forever behind a steady stream of more urgent work.
 */

import { daysBetween, type SchedulingTask } from '../types';

export type PriorityWeights = {
  /** Deadline pressure. */
  urgency: number;
  /** The label the student chose. */
  assigned: number;
  /** Longer work needs starting sooner to finish on time. */
  duration: number;
  /** Tight deadlines leave less room to manoeuvre. */
  flexibility: number;
};

export const DEFAULT_WEIGHTS: PriorityWeights = {
  urgency: 0.4,
  assigned: 0.35,
  duration: 0.15,
  flexibility: 0.1,
};

const PRIORITY_VALUE: Record<SchedulingTask['priority'], number> = {
  high: 1,
  medium: 0.5,
  low: 0.15,
};

/** Days of waiting after which ageing reaches full strength. */
const STARVATION_HORIZON_DAYS = 10;

export type PriorityInput = {
  task: SchedulingTask;
  today: string;
  /** Minutes of work left to place. */
  remainingMinutes: number;
  /** Free minutes between today and the deadline. Undefined when unknown. */
  availableMinutesBeforeDeadline?: number;
  /** Days this task has already been postponed by earlier Computer runs. */
  daysPostponed?: number;
};

export type PriorityBreakdown = {
  score: number;
  urgency: number;
  assigned: number;
  duration: number;
  flexibility: number;
  /** How much ageing contributed, for explaining the decision. */
  ageing: number;
  reason: string;
};

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * Urgency from deadline proximity: 1 today or overdue, tapering to ~0 far out.
 * Overdue work is pinned at the top rather than extrapolated, so an ancient task
 * cannot dominate forever.
 */
export const urgencyOf = (task: SchedulingTask, today: string): number => {
  const days = daysBetween(today, task.dueDate);
  if (days <= 0) return 1;
  if (days === 1) return 0.92;
  if (days === 2) return 0.84;
  if (days === 3) return 0.76;
  if (days <= 7) return 0.76 - (days - 3) * 0.06;
  if (days <= 14) return 0.52 - (days - 7) * 0.045;
  if (days <= 30) return 0.2 - (days - 14) * 0.006;
  return 0.05;
};

/** Longer work scores higher: it needs more runway before the deadline. */
export const durationOf = (remainingMinutes: number): number => {
  if (!Number.isFinite(remainingMinutes) || remainingMinutes <= 0) return 0;
  return clamp01(remainingMinutes / (8 * 60));
};

/**
 * Flexibility: how much slack exists before the deadline.
 * Unknown availability counts as "no information", scoring neutrally rather
 * than optimistically, so a task is never downgraded for missing data.
 */
export const flexibilityOf = (remainingMinutes: number, availableMinutes: number | undefined): number => {
  if (availableMinutes === undefined || !Number.isFinite(availableMinutes)) return 0.5;
  if (availableMinutes <= 0) return 1;
  const ratio = remainingMinutes / availableMinutes;
  return clamp01(ratio);
};

/** Ageing weight, rising linearly to 1 across the starvation horizon. */
export const ageingOf = (daysPostponed: number | undefined): number => {
  if (!daysPostponed || daysPostponed <= 0) return 0;
  return clamp01(daysPostponed / STARVATION_HORIZON_DAYS);
};

export function scorePriority(
  input: PriorityInput,
  weights: PriorityWeights = DEFAULT_WEIGHTS,
): PriorityBreakdown {
  const { task, today, remainingMinutes } = input;
  const urgency = urgencyOf(task, today);
  const assigned = PRIORITY_VALUE[task.priority] ?? 0.5;
  const duration = durationOf(remainingMinutes);
  const flexibility = flexibilityOf(remainingMinutes, input.availableMinutesBeforeDeadline);
  const ageing = ageingOf(input.daysPostponed);

  const weighted =
    weights.urgency * urgency +
    weights.assigned * assigned +
    weights.duration * duration +
    weights.flexibility * flexibility;

  // Ageing can lift a score by at most 15%, which is enough to unstick a
  // neglected task without letting it leapfrog genuinely urgent deadlines.
  const score = clamp01(weighted * (1 + 0.15 * ageing));

  return {
    score,
    urgency,
    assigned,
    duration,
    flexibility,
    ageing,
    reason: explainPriority(task, today, urgency, ageing, remainingMinutes),
  };
}

function explainPriority(
  task: SchedulingTask,
  today: string,
  urgency: number,
  ageing: number,
  remainingMinutes: number,
): string {
  const days = daysBetween(today, task.dueDate);
  const parts: string[] = [];
  if (days < 0) parts.push(`overdue by ${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'}`);
  else if (days === 0) parts.push('due today');
  else if (days === 1) parts.push('due tomorrow');
  else parts.push(`due in ${days} days`);

  if (task.priority === 'high') parts.push('high priority');
  else if (task.priority === 'low') parts.push('low priority');

  if (remainingMinutes > 0) parts.push(`${remainingMinutes} minutes of work left`);
  if (ageing > 0) parts.push('waiting longer than usual');
  if (urgency === 1 && days <= 0) parts.push('needs attention first');

  return parts.join(' · ');
}

export type RankedTask = {
  task: SchedulingTask;
  breakdown: PriorityBreakdown;
};

/**
 * Orders work by priority score.
 *
 * Ties break deterministically — earliest deadline, then longest work, then id —
 * so the same planner always produces the same order and repeated runs never
 * shuffle work for no reason.
 */
export function rankByPriority(
  inputs: PriorityInput[],
  weights: PriorityWeights = DEFAULT_WEIGHTS,
): RankedTask[] {
  return inputs
    .map(input => ({ task: input.task, breakdown: scorePriority(input, weights) }))
    .sort((left, right) => {
      if (right.breakdown.score !== left.breakdown.score) return right.breakdown.score - left.breakdown.score;
      const byDate = left.task.dueDate.localeCompare(right.task.dueDate);
      if (byDate !== 0) return byDate;
      const byDuration = right.breakdown.duration - left.breakdown.duration;
      if (byDuration !== 0) return byDuration;
      return left.task.id.localeCompare(right.task.id);
    });
}

/** Weights for each scheduling mode. Hard constraints are unaffected. */
export function weightsForMode(mode: 'balanced' | 'deadline' | 'workload'): PriorityWeights {
  switch (mode) {
    case 'deadline':
      return { urgency: 0.55, assigned: 0.3, duration: 0.1, flexibility: 0.05 };
    case 'workload':
      return { urgency: 0.3, assigned: 0.25, duration: 0.2, flexibility: 0.25 };
    case 'balanced':
    default:
      return DEFAULT_WEIGHTS;
  }
}
