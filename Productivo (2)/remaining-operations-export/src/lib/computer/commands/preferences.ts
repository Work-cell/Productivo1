/**
 * Command controller for "Preferences".
 *
 * Preferences decide what every other operation may do, so this is the one
 * place where a bad value must be rejected loudly rather than clamped. The
 * engines clamp defensively, but a student who types 03:00 as the end of their
 * working day should be told, not silently given something else.
 *
 * This controller validates and summarises. Saving is the caller's job.
 */

import {
  DEFAULT_PREFERENCES,
  resolvePreferences,
  type PreferredTimeOfDay,
  type SchedulingMode,
  type SchedulingPreferences,
} from '../types';

export type PreferencesRequest = {
  operation: 'PREFERENCES';
  /** Partial update; absent fields keep their current values. */
  changes: Partial<SchedulingPreferences>;
};

export type PreferencesResult = {
  operation: 'PREFERENCES';
  status: 'success' | 'invalid';
  /** The full, resolved preferences — safe to save when status is success. */
  preferences: SchedulingPreferences;
  /** Human-readable summary of the resulting settings. */
  summary: string[];
  /** Per-field problems, keyed by the field name. */
  fieldErrors: Record<string, string>;
  errors: string[];
  explanation: string;
};

const TIME_LABEL = (minutes: number): string => {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(mins).padStart(2, '0')} ${suffix}`;
};

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function updatePreferences(
  request: PreferencesRequest,
  current: Partial<SchedulingPreferences> | undefined,
): PreferencesResult {
  const base = resolvePreferences(current);
  const merged: SchedulingPreferences = { ...base, ...request.changes };
  const fieldErrors: Record<string, string> = {};

  /* ------------------------------- working hours ------------------------------ */

  if (request.changes.earliestStartMinutes !== undefined) {
    const value = request.changes.earliestStartMinutes;
    if (!Number.isInteger(value) || value < 0 || value > 1439) {
      fieldErrors.earliestStartMinutes = 'Start time must be a time of day.';
    }
  }
  if (request.changes.latestEndMinutes !== undefined) {
    const value = request.changes.latestEndMinutes;
    if (!Number.isInteger(value) || value < 1 || value > 1440) {
      fieldErrors.latestEndMinutes = 'End time must be a time of day.';
    }
  }
  if (
    !fieldErrors.earliestStartMinutes &&
    !fieldErrors.latestEndMinutes &&
    merged.latestEndMinutes <= merged.earliestStartMinutes
  ) {
    fieldErrors.latestEndMinutes = 'The working day must end after it starts.';
  }

  /* ----------------------------- session lengths ----------------------------- */

  for (const key of ['minSessionMinutes', 'maxSessionMinutes'] as const) {
    const value = request.changes[key];
    if (value === undefined) continue;
    if (!Number.isInteger(value) || value < 5 || value > 1440) {
      fieldErrors[key] = 'Session lengths must be between 5 and 1440 minutes.';
    }
  }
  if (!fieldErrors.minSessionMinutes && !fieldErrors.maxSessionMinutes) {
    if (merged.maxSessionMinutes < merged.minSessionMinutes) {
      fieldErrors.maxSessionMinutes = 'The longest session cannot be shorter than the shortest.';
    }
    const window = merged.latestEndMinutes - merged.earliestStartMinutes;
    if (fieldErrors.latestEndMinutes === undefined && merged.minSessionMinutes > window) {
      fieldErrors.minSessionMinutes = 'A session cannot be longer than your whole working day.';
    }
  }

  /* --------------------------------- buffers -------------------------------- */

  if (request.changes.bufferMinutes !== undefined) {
    const value = request.changes.bufferMinutes;
    if (!Number.isInteger(value) || value < 0 || value > 240) {
      fieldErrors.bufferMinutes = 'A buffer must be between 0 and 240 minutes.';
    }
  }

  /* -------------------------------- workload -------------------------------- */

  if (request.changes.maxDailyMinutes !== undefined) {
    const value = request.changes.maxDailyMinutes;
    if (!Number.isInteger(value) || value < 0 || value > 1440) {
      fieldErrors.maxDailyMinutes = 'Daily work must be between 0 and 1440 minutes.';
    }
  }

  /* ----------------------------------- days --------------------------------- */

  if (request.changes.availableDays !== undefined) {
    const days = request.changes.availableDays;
    if (!Array.isArray(days) || days.some(day => !Number.isInteger(day) || day < 1 || day > 7)) {
      fieldErrors.availableDays = 'Available days must be weekday numbers from 1 (Monday) to 7 (Sunday).';
    } else if (!days.length) {
      fieldErrors.availableDays = 'Keep at least one available day, or nothing can be scheduled.';
    }
  }

  /* -------------------------------- enums ---------------------------------- */

  const timeOfDayValues: PreferredTimeOfDay[] = ['morning', 'afternoon', 'evening', 'any'];
  if (request.changes.preferredTimeOfDay !== undefined && !timeOfDayValues.includes(request.changes.preferredTimeOfDay)) {
    fieldErrors.preferredTimeOfDay = 'Choose morning, afternoon, evening or any.';
  }
  const modeValues: SchedulingMode[] = ['balanced', 'deadline', 'workload'];
  if (request.changes.schedulingMode !== undefined && !modeValues.includes(request.changes.schedulingMode)) {
    fieldErrors.schedulingMode = 'Choose balanced, deadline or workload.';
  }

  const errors = Object.values(fieldErrors);

  if (errors.length) {
    return {
      operation: 'PREFERENCES',
      status: 'invalid',
      // Echo the previous settings, not the rejected ones, so the UI can revert.
      preferences: base,
      summary: summarize(base),
      fieldErrors,
      errors,
      explanation: `Nothing was saved. ${errors[0]}`,
    };
  }

  const resolved = resolvePreferences(merged);
  const changed = describeChanges(base, resolved);

  return {
    operation: 'PREFERENCES',
    status: 'success',
    preferences: resolved,
    summary: summarize(resolved),
    fieldErrors: {},
    errors: [],
    explanation: changed.length
      ? `Updated: ${changed.join(', ')}. These apply to every Computer operation.`
      : 'No settings changed.',
  };
}

/** Plain-language list of the settings, used in the panel and in explanations. */
export function summarize(preferences: SchedulingPreferences): string[] {
  const days = [...preferences.availableDays].sort((a, b) => a - b);
  const dayLabel = days.length === 7
    ? 'Every day'
    : days.map(day => DAY_NAMES[day - 1].slice(0, 3)).join(', ');

  return [
    `Works ${TIME_LABEL(preferences.earliestStartMinutes)} – ${TIME_LABEL(preferences.latestEndMinutes)}`,
    `Available ${dayLabel}`,
    `Sessions ${preferences.minSessionMinutes}–${preferences.maxSessionMinutes} minutes`,
    `Buffer ${preferences.bufferMinutes === 0 ? 'none' : `${preferences.bufferMinutes} minutes`}`,
    preferences.maxDailyMinutes === 0
      ? 'No daily work cap'
      : `Up to ${preferences.maxDailyMinutes} minutes of work a day`,
    preferences.allowSplitting ? 'Tasks may be split across sessions' : 'Tasks stay in one session',
    `Preferred time: ${preferences.preferredTimeOfDay}`,
    `Mode: ${preferences.schedulingMode}`,
  ];
}

function describeChanges(before: SchedulingPreferences, after: SchedulingPreferences): string[] {
  const changes: string[] = [];
  if (before.earliestStartMinutes !== after.earliestStartMinutes || before.latestEndMinutes !== after.latestEndMinutes) {
    changes.push(`working hours now ${TIME_LABEL(after.earliestStartMinutes)}–${TIME_LABEL(after.latestEndMinutes)}`);
  }
  if (JSON.stringify(before.availableDays) !== JSON.stringify(after.availableDays)) changes.push('available days');
  if (before.minSessionMinutes !== after.minSessionMinutes || before.maxSessionMinutes !== after.maxSessionMinutes) {
    changes.push('session lengths');
  }
  if (before.bufferMinutes !== after.bufferMinutes) changes.push('buffer');
  if (before.maxDailyMinutes !== after.maxDailyMinutes) changes.push('daily limit');
  if (before.allowSplitting !== after.allowSplitting) changes.push('splitting');
  if (before.preferredTimeOfDay !== after.preferredTimeOfDay) changes.push('preferred time of day');
  if (before.schedulingMode !== after.schedulingMode) changes.push('scheduling mode');
  return changes;
}

export function validatePreferencesRequest(raw: unknown):
  | { ok: true; request: PreferencesRequest }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'The request was not understood.' };
  const request = raw as Record<string, unknown>;
  if (request.operation !== 'PREFERENCES') {
    return { ok: false, error: `"${String(request.operation)}" is not the preferences editor.` };
  }
  if (!request.changes || typeof request.changes !== 'object') {
    return { ok: false, error: 'No settings were changed.' };
  }
  return { ok: true, request: { operation: 'PREFERENCES', changes: request.changes as Partial<SchedulingPreferences> } };
}

/** The defaults, for the panel's "reset" action. */
export { DEFAULT_PREFERENCES };
export { DAY_NAMES };
