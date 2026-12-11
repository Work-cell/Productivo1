/**
 * Validation and normalisation for the server-side planner document.
 *
 * The browser planner and the MCP tools share this shape, so any document
 * it is stored or handed back to a student.
 */

export type Priority = "high" | "medium" | "low";
export type WeekStart = "monday" | "sunday";
export type ProjectStatus = "on-track" | "at-risk" | "completed";
export type EventColor = "teal" | "coral" | "gold" | "lilac";

export type PreferredTimeOfDay = "morning" | "afternoon" | "evening" | "any";
export type SchedulingMode = "balanced" | "deadline" | "workload";

/**
 * Scheduling fields are all optional so planners written by older builds stay
 * valid, and so a task only carries what the student actually told us. They are
 * preserved verbatim rather than defaulted, because inventing a duration would
 * make the Computer schedule work it cannot justify.
 */
export type PlannerTask = {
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

export type PlannerEvent = {
  id: string;
  title: string;
  date: string;
  day: number;
  startMinutes: number;
  endMinutes: number;
  color: EventColor;
  taskId?: string;
  /**
   * Marks this event as a scheduled session belonging to a task.
   *
   * Ordinary events (lectures, appointments) leave this unset. Keeping the two
   * distinguishable is what lets the Computer reschedule sessions without
   * touching fixed commitments.
   */
  sessionOf?: string;
  /** Whether the Computer may move this event without asking. */
  movable?: boolean;
};

export type PlannerProject = {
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

export type PlannerDocument = {
  tasks: PlannerTask[];
  events: PlannerEvent[];
  projects: PlannerProject[];
  preferences: PlannerPreferences;
};

export const MAX_ITEMS = 10000;
export const MAX_TITLE = 300;
export const MAX_TEXT = 3000;

export class PlannerValidationError extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const requireString = (value: unknown, label: string, max: number): string => {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new PlannerValidationError(`${label} must be text of 1–${max} characters.`);
  }
  return value;
};

const optionalString = (value: unknown, label: string, max: number): string | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  return requireString(value, label, max);
};

const optionalDateTime = (value: unknown, label: string): string | undefined => {
  const dateTime = optionalString(value, label, 40);
  if (!dateTime) return undefined;
  const parsed = new Date(dateTime);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString() !== dateTime) {
    throw new PlannerValidationError(`${label} must be a valid ISO date and time.`);
  }
  return dateTime;
};

const requireDate = (value: unknown, label: string): string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new PlannerValidationError(`${label} must be a date in YYYY-MM-DD form.`);
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new PlannerValidationError(`${label} must be a real calendar date.`);
  }
  return value;
};

const requireInt = (value: unknown, label: string, min: number, max: number): number => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new PlannerValidationError(`${label} must be a whole number between ${min} and ${max}.`);
  }
  return value;
};

const requireArray = (value: unknown, label: string): unknown[] => {
  if (!Array.isArray(value) || value.length > MAX_ITEMS) {
    throw new PlannerValidationError(`${label} must be a list of ${MAX_ITEMS} items or fewer.`);
  }
  return value;
};

/** An optional whole number inside a range; absent stays absent. */
const optionalInt = (value: unknown, label: string, min: number, max: number): number | undefined => {
  if (value === undefined || value === null) return undefined;
  return requireInt(value, label, min, max);
};

const optionalBoolean = (value: unknown, label: string): boolean | undefined => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") throw new PlannerValidationError(`${label} must be true or false.`);
  return value;
};

const optionalTimeOfDay = (value: unknown): PreferredTimeOfDay | undefined => {
  if (value === undefined || value === null) return undefined;
  if (value !== "morning" && value !== "afternoon" && value !== "evening" && value !== "any") {
    throw new PlannerValidationError("A preferred time of day must be morning, afternoon, evening, or any.");
  }
  return value;
};

const optionalSchedulingMode = (value: unknown): SchedulingMode | undefined => {
  if (value === undefined || value === null) return undefined;
  if (value !== "balanced" && value !== "deadline" && value !== "workload") {
    throw new PlannerValidationError("A scheduling mode must be balanced, deadline, or workload.");
  }
  return value;
};

export const weekdayFromDate = (date: string): number => {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return weekday === 0 ? 7 : weekday;
};

export function validateTask(raw: unknown): PlannerTask {
  if (!isRecord(raw)) throw new PlannerValidationError("A task is not a valid object.");
  if (raw.priority !== "high" && raw.priority !== "medium" && raw.priority !== "low") {
    throw new PlannerValidationError("A task priority must be high, medium, or low.");
  }
  if (typeof raw.completed !== "boolean") {
    throw new PlannerValidationError("A task completion value must be true or false.");
  }
  const dueDate = requireDate(raw.dueDate, "A task due date");
  const durationMinutes = optionalInt(raw.durationMinutes, "A task duration", 1, 24 * 60 * 7);
  const remainingMinutes = optionalInt(raw.remainingMinutes, "A task remaining time", 0, 24 * 60 * 7);
  if (durationMinutes !== undefined && remainingMinutes !== undefined && remainingMinutes > durationMinutes) {
    throw new PlannerValidationError("A task cannot have more remaining work than its total duration.");
  }
  const earliestStart = raw.earliestStart === undefined || raw.earliestStart === null
    ? undefined
    : requireDate(raw.earliestStart, "A task earliest start");
  if (earliestStart && earliestStart > dueDate) {
    throw new PlannerValidationError("A task cannot start after its own due date.");
  }
  return {
    id: requireString(raw.id, "A task id", 200),
    title: requireString(raw.title, "A task title", MAX_TITLE),
    dueDate,
    category: requireString(raw.category, "A task category", 200),
    priority: raw.priority,
    completed: raw.completed,
    projectId: optionalString(raw.projectId, "A task project id", 200),
    parentTaskId: optionalString(raw.parentTaskId, "A parent task id", 200),
    calendarEventId: optionalString(raw.calendarEventId, "A task calendar event id", 200),
    reminderAt: optionalDateTime(raw.reminderAt, "A task reminder"),
    // Scheduling fields are carried through exactly as supplied.
    ...(durationMinutes !== undefined ? { durationMinutes } : {}),
    ...(remainingMinutes !== undefined ? { remainingMinutes } : {}),
    ...(earliestStart ? { earliestStart } : {}),
    preferredTimeOfDay: optionalTimeOfDay(raw.preferredTimeOfDay),
    splittable: optionalBoolean(raw.splittable, "A task splittable flag"),
    minSessionMinutes: optionalInt(raw.minSessionMinutes, "A task minimum session", 1, 24 * 60),
  };
}

export function validateEvent(raw: unknown): PlannerEvent {
  if (!isRecord(raw)) throw new PlannerValidationError("A calendar event is not a valid object.");
  if (raw.color !== "teal" && raw.color !== "coral" && raw.color !== "gold" && raw.color !== "lilac") {
    throw new PlannerValidationError("An event colour must be teal, coral, gold, or lilac.");
  }
  const startMinutes = requireInt(raw.startMinutes, "An event start time", 0, 1439);
  const endMinutes = requireInt(raw.endMinutes, "An event end time", 1, 1440);
  if (endMinutes <= startMinutes) {
    throw new PlannerValidationError("A calendar event must end after it starts.");
  }
  const date = requireDate(raw.date, "An event date");
  return {
    id: requireString(raw.id, "An event id", 200),
    title: requireString(raw.title, "An event title", MAX_TITLE),
    date,
    day: weekdayFromDate(date),
    startMinutes,
    endMinutes,
    color: raw.color,
    taskId: optionalString(raw.taskId, "An event task id", 200),
    sessionOf: optionalString(raw.sessionOf, "An event session task id", 200),
    movable: optionalBoolean(raw.movable, "An event movable flag"),
  };
}

export function validateProject(raw: unknown): PlannerProject {
  if (!isRecord(raw)) throw new PlannerValidationError("A project is not a valid object.");
  if (raw.status !== "on-track" && raw.status !== "at-risk" && raw.status !== "completed") {
    throw new PlannerValidationError("A project status must be on-track, at-risk, or completed.");
  }
  const progress = raw.progress;
  if (typeof progress !== "number" || !Number.isFinite(progress) || progress < 0 || progress > 100) {
    throw new PlannerValidationError("A project progress value must be between 0 and 100.");
  }
  return {
    id: requireString(raw.id, "A project id", 200),
    name: requireString(raw.name, "A project name", 200),
    description: optionalString(raw.description, "A project description", MAX_TEXT) ?? "",
    progress,
    status: raw.status,
  };
}

export function validatePreferences(raw: unknown): PlannerPreferences {
  if (!isRecord(raw)) throw new PlannerValidationError("Planner preferences are missing.");
  if (typeof raw.focusMode !== "boolean" || typeof raw.compactRows !== "boolean") {
    throw new PlannerValidationError("Planner preference toggles must be true or false.");
  }
  if (raw.weekStart !== "monday" && raw.weekStart !== "sunday") {
    throw new PlannerValidationError("The week start must be monday or sunday.");
  }
  let availableDays: number[] | undefined;
  if (raw.availableDays !== undefined && raw.availableDays !== null) {
    if (!Array.isArray(raw.availableDays) || raw.availableDays.length > 7) {
      throw new PlannerValidationError("Available days must be a list of up to seven weekday numbers.");
    }
    availableDays = Array.from(new Set(raw.availableDays.map(day => requireInt(day, "An available day", 1, 7))))
      .sort((left, right) => left - right);
  }
  const earliestStartMinutes = optionalInt(raw.earliestStartMinutes, "An earliest start time", 0, 1439);
  const latestEndMinutes = optionalInt(raw.latestEndMinutes, "A latest end time", 1, 1440);
  if (earliestStartMinutes !== undefined && latestEndMinutes !== undefined && latestEndMinutes <= earliestStartMinutes) {
    throw new PlannerValidationError("The latest end time must be after the earliest start time.");
  }
  return {
    focusMode: raw.focusMode,
    weekStart: raw.weekStart,
    compactRows: raw.compactRows,
    ...(availableDays ? { availableDays } : {}),
    ...(earliestStartMinutes !== undefined ? { earliestStartMinutes } : {}),
    ...(latestEndMinutes !== undefined ? { latestEndMinutes } : {}),
    minSessionMinutes: optionalInt(raw.minSessionMinutes, "A minimum session length", 1, 24 * 60),
    maxSessionMinutes: optionalInt(raw.maxSessionMinutes, "A maximum session length", 1, 24 * 60),
    bufferMinutes: optionalInt(raw.bufferMinutes, "A buffer between events", 0, 24 * 60),
    maxDailyMinutes: optionalInt(raw.maxDailyMinutes, "A maximum daily workload", 0, 24 * 60),
    allowSplitting: optionalBoolean(raw.allowSplitting, "An allow-splitting flag"),
    preferredTimeOfDay: optionalTimeOfDay(raw.preferredTimeOfDay),
    schedulingMode: optionalSchedulingMode(raw.schedulingMode),
  };
}

export function validatePlanner(raw: unknown): PlannerDocument {
  if (!isRecord(raw)) throw new PlannerValidationError("The planner data is not a valid object.");

  const tasks = requireArray(raw.tasks, "Tasks").map(validateTask);
  const events = requireArray(raw.events, "Calendar events").map(validateEvent);
  const projects = requireArray(raw.projects, "Projects").map(validateProject);
  const preferences = validatePreferences(raw.preferences);

  const unique = (items: { id: string }[], label: string) => {
    if (new Set(items.map(item => item.id)).size !== items.length) {
      throw new PlannerValidationError(`${label} contain duplicate ids.`);
    }
  };
  unique(tasks, "Tasks");
  unique(events, "Calendar events");
  unique(projects, "Projects");

  const projectIds = new Set(projects.map(project => project.id));
  const taskIds = new Set(tasks.map(task => task.id));
  const eventIds = new Set(events.map(event => event.id));
  const completedTaskIds = new Set(tasks.filter(task => task.completed).map(task => task.id));
  const sessionOfIds = new Set(events.filter(event => event.sessionOf).map(event => event.sessionOf!));

  if (tasks.some(task => task.projectId && !projectIds.has(task.projectId))) {
    throw new PlannerValidationError("A task refers to a project that does not exist.");
  }
  const taskById = new Map(tasks.map(task => [task.id, task]));
  if (tasks.some(task => task.parentTaskId && (!taskById.has(task.parentTaskId) || task.parentTaskId === task.id))) {
    throw new PlannerValidationError("A subtask must refer to a different task that exists.");
  }
  if (tasks.some(task => task.calendarEventId && !eventIds.has(task.calendarEventId))) {
    throw new PlannerValidationError("A task refers to a calendar event that does not exist.");
  }
  if (events.some(event => event.taskId && !taskIds.has(event.taskId))) {
    throw new PlannerValidationError("A calendar event refers to a task that does not exist.");
  }
  if (events.some(event => event.sessionOf && !taskIds.has(event.sessionOf))) {
    throw new PlannerValidationError("A session refers to a task that does not exist.");
  }
  if (events.some(event => event.sessionOf && completedTaskIds.has(event.sessionOf))) {
    throw new PlannerValidationError("A session cannot be scheduled for a completed task.");
  }
  if (tasks.some(task => task.completed && sessionOfIds.has(task.id))) {
    throw new PlannerValidationError("A completed task cannot still have scheduled sessions.");
  }

  return { tasks, events, projects, preferences };
}

export const emptyPlanner = (): PlannerDocument => ({
  tasks: [],
  events: [],
  projects: [],
  preferences: { focusMode: true, weekStart: "monday", compactRows: false },
});

/** Recomputes project progress from the tasks assigned to each project. */
export function withDerivedProgress(planner: PlannerDocument): PlannerDocument {
  return {
    ...planner,
    projects: planner.projects.map(project => {
      const owned = planner.tasks.filter(task => task.projectId === project.id);
      const progress = owned.length
        ? Math.round((owned.filter(task => task.completed).length / owned.length) * 100)
        : project.progress;
      const status: ProjectStatus = progress >= 100
        ? "completed"
        : project.status === "completed"
          ? "on-track"
          : project.status;
      return { ...project, progress, status };
    }),
  };
}

export const isOverdue = (task: PlannerTask, today: string) =>
  !task.completed && task.dueDate < today;
