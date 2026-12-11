export type Priority = 'high' | 'medium' | 'low';
export type WeekStart = 'monday' | 'sunday';
export type ProjectStatus = 'on-track' | 'at-risk' | 'completed';
export type PreferredTimeOfDay = 'morning' | 'afternoon' | 'evening' | 'any';
export type SchedulingMode = 'balanced' | 'deadline' | 'workload';

/**
 * Scheduling fields are optional throughout. A task only carries scheduling
 * information the student actually provided: the Computer asks rather than
 * guessing a duration, so absent means "not known yet", never a default.
 */
export type Task = {
  id: string;
  title: string;
  dueDate: string;
  category: string;
  priority: Priority;
  completed: boolean;
  projectId?: string;
  parentTaskId?: string;
  calendarEventId?: string;
  reminderAt?: string;
  /** Total estimated work, in minutes. */
  durationMinutes?: number;
  /** Work still outstanding, in minutes. */
  remainingMinutes?: number;
  /** Earliest date the Computer may schedule this task. */
  earliestStart?: string;
  preferredTimeOfDay?: PreferredTimeOfDay;
  /** Whether the task may be broken into several sessions. */
  splittable?: boolean;
  /** Smallest acceptable single session, in minutes. */
  minSessionMinutes?: number;
};

export type CalendarEvent = {
  id: string;
  title: string;
  date: string;
  day: number;
  startMinutes: number;
  endMinutes: number;
  color: string;
  taskId?: string;
  /** Set when this event is a scheduled session belonging to a task. */
  sessionOf?: string;
  /** Whether the Computer may move this event without asking. */
  movable?: boolean;
};

export type CalendarEventDraft = Pick<CalendarEvent, 'title' | 'date' | 'startMinutes' | 'endMinutes' | 'color'>;

export type Project = {
  id: string;
  name: string;
  description: string;
  progress: number;
  status: ProjectStatus;
};

export type PlannerPreferences = {
  focusMode: boolean;
  weekStart: WeekStart;
  compactRows: boolean;
  /** Computer scheduling preferences; every field is optional. */
  availableDays?: number[];
  earliestStartMinutes?: number;
  latestEndMinutes?: number;
  minSessionMinutes?: number;
  maxSessionMinutes?: number;
  bufferMinutes?: number;
  maxDailyMinutes?: number;
  allowSplitting?: boolean;
  preferredTimeOfDay?: PreferredTimeOfDay;
  schedulingMode?: SchedulingMode;
};

export type PlannerData = {
  tasks: Task[];
  events: CalendarEvent[];
  projects: Project[];
  preferences: PlannerPreferences;
};
