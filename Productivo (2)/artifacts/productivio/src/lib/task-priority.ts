/**
 * Work-priority ranking.
 *
 * The dashboard and task list show work "based on importance", which means
 * three things compete: how urgent the deadline is, how important the student
 * marked it, and whether the work is already late. This module turns that into
 * a single deterministic order so the same planner always lists the same way.
 *
 * Rules, highest first:
 * 1. Overdue work outranks everything; the longer it has been late, the higher.
 * 2. Due today outranks anything due later.
 * 3. A high-priority task outranks a low-priority task due at a similar time.
 * 4. Work in an at-risk project gets a nudge, because it is likely to slip.
 * 5. Remaining ties break by due date, then by title, so ordering never
 *    depends on the order items happen to sit in storage.
 */

export type RankableTask = {
  id: string;
  title: string;
  dueDate: string;
  priority: "high" | "medium" | "low";
  completed: boolean;
  projectId?: string;
};

export type RankableProject = {
  id: string;
  status: "on-track" | "at-risk" | "completed";
};

const PRIORITY_WEIGHT: Record<RankableTask["priority"], number> = {
  high: 40,
  medium: 20,
  low: 5,
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Whole days from `from` to `to`; negative means `to` is in the past. */
export const daysBetween = (from: string, to: string): number => {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.round((end - start) / MS_PER_DAY);
};

/** Deadline pressure, independent of how the student labelled the task. */
export const deadlineScore = (task: RankableTask, today: string): number => {
  const days = daysBetween(today, task.dueDate);
  if (days < 0) {
    // Late work sits above everything else, and keeps climbing until two weeks
    // late so one ancient task cannot permanently own the top of the list.
    return 200 + Math.min(-days, 14) * 3;
  }
  if (days === 0) return 120;
  if (days === 1) return 90;
  if (days <= 3) return 80 - days * 4;
  if (days <= 7) return 55 - (days - 4) * 4;
  if (days <= 30) return Math.max(8, 30 - Math.floor((days - 8) / 2));
  return 6;
};

/** A short human explanation, used where the UI shows why a task is first. */
export const rankReason = (task: RankableTask, today: string, project?: RankableProject): string => {
  const days = daysBetween(today, task.dueDate);
  if (days < 0) return days === -1 ? "Overdue by a day" : `Overdue by ${-days} days`;
  if (days === 0) return task.priority === "high" ? "Due today · high priority" : "Due today";
  if (project?.status === "at-risk") return "Project is at risk";
  if (task.priority === "high") return days === 1 ? "High priority · due tomorrow" : "High priority";
  if (days <= 3) return days === 1 ? "Due tomorrow" : `Due in ${days} days`;
  return `Due in ${days} days`;
};

export const importanceScore = (
  task: RankableTask,
  today: string,
  projects: RankableProject[] = [],
): number => {
  const project = task.projectId ? projects.find(entry => entry.id === task.projectId) : undefined;
  const projectBonus = project?.status === "at-risk" ? 12 : 0;
  return deadlineScore(task, today) + PRIORITY_WEIGHT[task.priority] + projectBonus;
};

/**
 * Orders open work by importance. Completed tasks are excluded: this drives the
 * "what should I do next" surfaces, where finished work would be noise.
 */
export function rankTasks<T extends RankableTask>(
  tasks: T[],
  today: string,
  projects: RankableProject[] = [],
): T[] {
  return tasks
    .filter(task => !task.completed)
    .map(task => ({ task, score: importanceScore(task, today, projects) }))
    .sort((left, right) => {
      if (right.score !== left.score) return right.score - left.score;
      const byDate = left.task.dueDate.localeCompare(right.task.dueDate);
      if (byDate !== 0) return byDate;
      const byTitle = left.task.title.localeCompare(right.task.title);
      if (byTitle !== 0) return byTitle;
      // Final tie-break keeps the order stable across renders.
      return left.task.id.localeCompare(right.task.id);
    })
    .map(entry => entry.task);
}

/**
 * Splits ranked work into the two groups the dashboard shows: things already
 * late, and things still ahead. Both keep importance order internally.
 */
export function splitByOverdue<T extends RankableTask>(tasks: T[], today: string) {
  return {
    overdue: tasks.filter(task => task.dueDate < today),
    ahead: tasks.filter(task => task.dueDate >= today),
  };
}
