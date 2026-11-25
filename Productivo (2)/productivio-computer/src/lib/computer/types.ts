/**
 * Shared vocabulary for the Productivio Computer engines.
 *
 * Everything here is plain data. Engines receive these structures, return
 * these structures, and never touch React, storage or the DOM — which is what
 * makes them testable on their own and lets the UI stay free of scheduling
 * logic.
 *
 * Time is represented as whole minutes from midnight on a specific
 * `YYYY-MM-DD` date. That matches how the existing planner already stores
 * events (`startMinutes` / `endMinutes`), so no conversion layer is needed.
 */

export type ISODate = string;

/** A span of time on one calendar day. Always half-open: [start, end). */
export type TimeSlot = {
  date: ISODate;
  startMinutes: number;
  endMinutes: number;
};

export type TaskPriority = 'high' | 'medium' | 'low';
export type PreferredTimeOfDay = 'morning' | 'afternoon' | 'evening' | 'any';
export type SchedulingMode = 'balanced' | 'deadline' | 'workload';

/** The subset of a task the engines care about. */
export type SchedulingTask = {
  id: string;
  title: string;
  dueDate: ISODate;
  priority: TaskPriority;
  completed: boolean;
  projectId?: string;
  durationMinutes?: number;
  remainingMinutes?: number;
  earliestStart?: ISODate;
  preferredTimeOfDay?: PreferredTimeOfDay;
  splittable?: boolean;
  minSessionMinutes?: number;
};

/** The subset of an event the engines care about. */
export type SchedulingEvent = {
  id: string;
  title: string;
  date: ISODate;
  startMinutes: number;
  endMinutes: number;
  /** Planner bookkeeping (Mon = 1). Carried through, never used by engines. */
  day?: number;
  /** Calendar colour, carried through unchanged. */
  color?: string;
  /** Set when the event is a scheduled session belonging to a task. */
  sessionOf?: string;
  /** Whether the Computer is allowed to move it. */
  movable?: boolean;
};

export type SchedulingPreferences = {
  availableDays: number[];
  earliestStartMinutes: number;
  latestEndMinutes: number;
  minSessionMinutes: number;
  maxSessionMinutes: number;
  bufferMinutes: number;
  maxDailyMinutes: number;
  allowSplitting: boolean;
  preferredTimeOfDay: PreferredTimeOfDay;
  schedulingMode: SchedulingMode;
};

/**
 * Defaults are deliberately conservative: a working day that matches the
 * calendar's visible hours (09:00–20:00) so anything the Computer proposes is
 * actually drawable, and a short buffer so back-to-back sessions still feel
 * human. No default invents data about a task — only about the student's day.
 */
export const DEFAULT_PREFERENCES: SchedulingPreferences = {
  availableDays: [1, 2, 3, 4, 5, 6, 7],
  earliestStartMinutes: 9 * 60,
  latestEndMinutes: 20 * 60,
  minSessionMinutes: 30,
  maxSessionMinutes: 120,
  bufferMinutes: 10,
  maxDailyMinutes: 300,
  allowSplitting: false,
  preferredTimeOfDay: 'any',
  schedulingMode: 'balanced',
};

/** Fills in gaps without discarding anything the student did store. */
export function resolvePreferences(
  stored: Partial<SchedulingPreferences> | undefined,
): SchedulingPreferences {
  const merged = { ...DEFAULT_PREFERENCES, ...(stored ?? {}) };
  const days = Array.isArray(merged.availableDays) && merged.availableDays.length
    ? Array.from(new Set(merged.availableDays.filter(day => day >= 1 && day <= 7))).sort((a, b) => a - b)
    : DEFAULT_PREFERENCES.availableDays;
  return {
    ...merged,
    availableDays: days.length ? days : DEFAULT_PREFERENCES.availableDays,
    earliestStartMinutes: clampNumber(merged.earliestStartMinutes, 0, 1439, DEFAULT_PREFERENCES.earliestStartMinutes),
    latestEndMinutes: clampNumber(merged.latestEndMinutes, 1, 1440, DEFAULT_PREFERENCES.latestEndMinutes),
    minSessionMinutes: clampNumber(merged.minSessionMinutes, 5, 1440, DEFAULT_PREFERENCES.minSessionMinutes),
    maxSessionMinutes: clampNumber(merged.maxSessionMinutes, 5, 1440, DEFAULT_PREFERENCES.maxSessionMinutes),
    bufferMinutes: clampNumber(merged.bufferMinutes, 0, 240, DEFAULT_PREFERENCES.bufferMinutes),
    maxDailyMinutes: clampNumber(merged.maxDailyMinutes, 0, 1440, DEFAULT_PREFERENCES.maxDailyMinutes),
  };
}

const clampNumber = (value: unknown, min: number, max: number, fallback: number): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.round(value), min), max);
};

/** A single proposed piece of scheduled work. */
export type ProposedSession = {
  /** Stable id so a preview, an execution and an undo all refer to the same thing. */
  id: string;
  taskId: string;
  date: ISODate;
  startMinutes: number;
  endMinutes: number;
};

export type ConflictSeverity = 'hard' | 'soft';

export type Conflict = {
  code: string;
  severity: ConflictSeverity;
  /** Human explanation built from the actual numbers involved. */
  message: string;
  taskIds: string[];
  eventIds: string[];
  date?: ISODate;
  /** Only hard conflicts block a proposal; soft ones are advice. */
  autoResolvable: boolean;
};

/**
 * One result shape for every engine, as the specification requires. `status`
 * is `success` only when the engine ran and produced no errors; a proposal can
 * still succeed while carrying soft warnings or unscheduled work.
 */
export type EngineResult<T> = {
  status: 'success' | 'failed';
  results: T[];
  warnings: string[];
  errors: string[];
  unscheduledItems: UnscheduledItem[];
  proposedChanges: ProposedSession[];
};

export type UnscheduledItem = {
  taskId: string;
  title: string;
  /** Why it could not be placed, in the engine's own words. */
  reason: string;
  /** What the student could change to make room. */
  suggestion?: string;
};

export const emptyResult = <T,>(): EngineResult<T> => ({
  status: 'success',
  results: [],
  warnings: [],
  errors: [],
  unscheduledItems: [],
  proposedChanges: [],
});

/** `YYYY-MM-DD` validity, independent of any timezone assumption. */
export const isIsoDate = (value: unknown): value is ISODate => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Whole days from `from` to `to`. Negative means `to` is in the past. */
export const daysBetween = (from: ISODate, to: ISODate): number => {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  return Math.round((end - start) / MS_PER_DAY);
};

/** Monday = 1 … Sunday = 7, matching the planner's `day` field. */
export const weekdayOf = (date: ISODate): number => {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return weekday === 0 ? 7 : weekday;
};

/** Inclusive list of dates from `start` to `end`, or empty when reversed. */
export const dateRange = (start: ISODate, end: ISODate): ISODate[] => {
  if (!isIsoDate(start) || !isIsoDate(end)) return [];
  const span = daysBetween(start, end);
  if (span < 0) return [];
  const dates: ISODate[] = [];
  const base = Date.parse(`${start}T00:00:00Z`);
  for (let offset = 0; offset <= span; offset += 1) {
    dates.push(new Date(base + offset * MS_PER_DAY).toISOString().slice(0, 10));
  }
  return dates;
};

/** `540` → `9:00 AM`, matching how the calendar labels times. */
export const formatMinutes = (minutes: number): string => {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(mins).padStart(2, '0')} ${suffix}`;
};

/**
 * Whether a wall-clock time really exists on that date.
 *
 * On a spring-forward day the clock jumps from 01:59 to 03:00, so 02:30 never
 * happens. Scheduling a session there would produce a time the browser renders
 * but the user can never sit in, so those minutes are rejected instead.
 * Ambiguous autumn times resolve to the first occurrence, which is harmless
 * because both occurrences are the same wall-clock hour.
 */
export const localTimeExists = (date: ISODate, minutes: number): boolean => {
  if (!isIsoDate(date)) return false;
  const [year, month, day] = date.split('-').map(Number);
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours > 23 || mins > 59 || minutes < 0) return false;
  const probe = new Date(year, month - 1, day, hours, mins, 0, 0);
  return (
    probe.getFullYear() === year &&
    probe.getMonth() === month - 1 &&
    probe.getDate() === day &&
    probe.getHours() === hours &&
    probe.getMinutes() === mins
  );
};
