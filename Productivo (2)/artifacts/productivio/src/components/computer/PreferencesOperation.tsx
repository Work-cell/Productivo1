import { useState, type ReactNode } from 'react';
import { Check, ChevronLeft, RotateCcw, TriangleAlert } from 'lucide-react';
import {
  DEFAULT_PREFERENCES,
  summarize,
  updatePreferences,
  type PreferencesResult,
} from '@/lib/computer/commands/preferences';
import { resolvePreferences, type SchedulingPreferences } from '@/lib/computer/types';

const DAY_LABELS: Array<{ value: number; short: string }> = [
  { value: 1, short: 'Mon' },
  { value: 2, short: 'Tue' },
  { value: 3, short: 'Wed' },
  { value: 4, short: 'Thu' },
  { value: 5, short: 'Fri' },
  { value: 6, short: 'Sat' },
  { value: 7, short: 'Sun' },
];

/**
 * "Preferences".
 *
 * These settings are what every other operation is allowed to do, so a bad
 * value is rejected and explained instead of being clamped to something else
 * behind the student's back. The panel shows the current, resolved settings and
 * only writes when the change is valid.
 */
export function PreferencesOperation({
  current,
  onBack,
  onApply,
}: {
  current: Partial<SchedulingPreferences> | undefined;
  onBack: () => void;
  onApply: (
    changes: Partial<SchedulingPreferences>,
  ) => { ok: true; preferences: SchedulingPreferences } | { ok: false; error: string };
}) {
  const resolved = resolvePreferences(current);
  const [draft, setDraft] = useState<SchedulingPreferences>(resolved);
  const [result, setResult] = useState<PreferencesResult | null>(null);
  const [error, setError] = useState('');

  const set = <K extends keyof SchedulingPreferences>(key: K, value: SchedulingPreferences[K]) => {
    setDraft(currentDraft => ({ ...currentDraft, [key]: value }));
    setResult(null);
    setError('');
  };

  const errorFor = (key: string): string | undefined => result?.fieldErrors[key];

  const save = () => {
    // Only the fields the student actually touched are sent, so a save cannot
    // overwrite a setting that is stale in this component.
    const changes: Partial<SchedulingPreferences> = {};
    for (const key of Object.keys(draft) as Array<keyof SchedulingPreferences>) {
      if (JSON.stringify(draft[key]) !== JSON.stringify(resolved[key])) {
        (changes as Record<string, unknown>)[key] = draft[key];
      }
    }
    if (!Object.keys(changes).length) {
      setResult(updatePreferences({ operation: 'PREFERENCES', changes: {} }, resolved));
      return;
    }

    const checked = updatePreferences({ operation: 'PREFERENCES', changes }, resolved);
    if (checked.status === 'invalid') {
      setResult(checked);
      return;
    }

    const outcome = onApply(changes);
    if (!outcome.ok) {
      setError(outcome.error);
      return;
    }
    setResult(checked);
    setDraft(outcome.preferences);
  };

  const resetToDefaults = () => {
    setDraft({ ...DEFAULT_PREFERENCES });
    setResult(null);
    setError('');
  };

  return (
    <div className="p-3.5" data-testid="preferences-operation">
      <button
        type="button"
        onClick={onBack}
        className="mb-3 flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] font-bold text-muted-foreground hover:bg-secondary hover:text-foreground"
        data-testid="button-preferences-back"
      >
        <ChevronLeft size={13} />All operations
      </button>

      <h3 className="font-display text-base font-bold tracking-[-.03em]">Preferences</h3>
      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
        These decide what every operation may do. Nothing is saved until it checks out.
      </p>

      <div className="mt-3 space-y-3">
        <div className="flex gap-2">
          <label className="block flex-1">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">
              Day starts
            </span>
            <input
              type="time"
              value={toTimeValue(draft.earliestStartMinutes)}
              onChange={event => set('earliestStartMinutes', fromTimeValue(event.target.value, 9 * 60))}
              className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs"
              data-testid="input-preferences-start"
            />
            {errorFor('earliestStartMinutes') && <Note>{errorFor('earliestStartMinutes')}</Note>}
          </label>
          <label className="block flex-1">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">
              Day ends
            </span>
            <input
              type="time"
              value={toTimeValue(draft.latestEndMinutes)}
              onChange={event => set('latestEndMinutes', fromTimeValue(event.target.value, 20 * 60))}
              className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs"
              data-testid="input-preferences-end"
            />
            {errorFor('latestEndMinutes') && <Note>{errorFor('latestEndMinutes')}</Note>}
          </label>
        </div>

        <div>
          <span className="mb-1 block text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">
            Available days
          </span>
          <div className="flex flex-wrap gap-1" data-testid="preferences-days">
            {DAY_LABELS.map(day => {
              const on = draft.availableDays.includes(day.value);
              return (
                <button
                  key={day.value}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    set(
                      'availableDays',
                      on
                        ? draft.availableDays.filter(value => value !== day.value)
                        : [...draft.availableDays, day.value].sort((a, b) => a - b),
                    )
                  }
                  className={`rounded-lg border px-2 py-1 text-[10.5px] font-bold transition-colors ${
                    on
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-muted-foreground hover:bg-secondary'
                  }`}
                  data-testid={`toggle-preferences-day-${day.value}`}
                >
                  {day.short}
                </button>
              );
            })}
          </div>
          {errorFor('availableDays') && <Note>{errorFor('availableDays')}</Note>}
        </div>

        <div className="flex gap-2">
          <NumberField
            label="Shortest session"
            value={draft.minSessionMinutes}
            onChange={value => set('minSessionMinutes', value)}
            unit="min"
            testId="input-preferences-min"
            error={errorFor('minSessionMinutes')}
          />
          <NumberField
            label="Longest session"
            value={draft.maxSessionMinutes}
            onChange={value => set('maxSessionMinutes', value)}
            unit="min"
            testId="input-preferences-max"
            error={errorFor('maxSessionMinutes')}
          />
        </div>

        <div className="flex gap-2">
          <NumberField
            label="Buffer between"
            value={draft.bufferMinutes}
            onChange={value => set('bufferMinutes', value)}
            unit="min"
            testId="input-preferences-buffer"
            error={errorFor('bufferMinutes')}
          />
          <NumberField
            label="Daily work cap"
            value={draft.maxDailyMinutes}
            onChange={value => set('maxDailyMinutes', value)}
            unit="min"
            testId="input-preferences-daily"
            error={errorFor('maxDailyMinutes')}
          />
        </div>

        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={draft.allowSplitting}
            onChange={event => set('allowSplitting', event.target.checked)}
            className="h-3.5 w-3.5"
            data-testid="checkbox-preferences-splitting"
          />
          <span className="text-[11px] text-muted-foreground">Tasks may be split across sessions</span>
        </label>

        <div className="flex gap-2">
          <label className="block flex-1">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">
              Preferred time
            </span>
            <select
              value={draft.preferredTimeOfDay}
              onChange={event => set('preferredTimeOfDay', event.target.value as SchedulingPreferences['preferredTimeOfDay'])}
              className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs"
              data-testid="select-preferences-timeofday"
            >
              <option value="any">Any time</option>
              <option value="morning">Morning</option>
              <option value="afternoon">Afternoon</option>
              <option value="evening">Evening</option>
            </select>
            {errorFor('preferredTimeOfDay') && <Note>{errorFor('preferredTimeOfDay')}</Note>}
          </label>
          <label className="block flex-1">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">
              Mode
            </span>
            <select
              value={draft.schedulingMode}
              onChange={event => set('schedulingMode', event.target.value as SchedulingPreferences['schedulingMode'])}
              className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs"
              data-testid="select-preferences-mode"
            >
              <option value="balanced">Balanced</option>
              <option value="deadline">Deadline first</option>
              <option value="workload">Even workload</option>
            </select>
            {errorFor('schedulingMode') && <Note>{errorFor('schedulingMode')}</Note>}
          </label>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={resetToDefaults}
            className="flex items-center justify-center gap-1.5 rounded-lg border border-border px-2.5 py-2 text-[11px] font-bold text-muted-foreground hover:bg-secondary"
            data-testid="button-preferences-defaults"
          >
            <RotateCcw size={11} />Defaults
          </button>
          <button
            type="button"
            onClick={save}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground"
            data-testid="button-preferences-save"
          >
            <Check size={13} />Save settings
          </button>
        </div>

        {result && (
          <div
            className={`rounded-lg px-2.5 py-2 text-[10.5px] leading-relaxed ${
              result.status === 'success'
                ? 'bg-tone-success-bg font-semibold text-tone-success-text'
                : 'bg-tone-danger-bg text-tone-danger-text-strong'
            }`}
            data-testid="preferences-result"
          >
            <span className="flex items-start gap-1.5">
              {result.status === 'success' ? (
                <Check size={11} className="mt-0.5 shrink-0" />
              ) : (
                <TriangleAlert size={11} className="mt-0.5 shrink-0" />
              )}
              {result.explanation}
            </span>
          </div>
        )}

        {error && (
          <p className="rounded-lg bg-tone-danger-bg px-2.5 py-2 text-[10.5px] text-tone-danger-text-strong" data-testid="preferences-error">
            {error}
          </p>
        )}

        <div className="rounded-lg border border-border bg-secondary/25 px-2.5 py-2" data-testid="preferences-summary">
          <p className="text-[10px] font-bold uppercase tracking-[.08em] text-muted-foreground">Current settings</p>
          <ul className="mt-1 space-y-0.5">
            {summarize(resolvePreferences(current)).map(line => (
              <li key={line} className="text-[10.5px] leading-relaxed text-muted-foreground">
                {line}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  unit,
  testId,
  error,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  unit: string;
  testId: string;
  error?: string;
}) {
  return (
    <label className="block flex-1">
      <span className="mb-1 block text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">
        {label}
      </span>
      <div className="flex items-center gap-1">
        <input
          inputMode="numeric"
          value={Number.isFinite(value) ? String(value) : ''}
          onChange={event => {
            const raw = event.target.value.replace(/[^0-9]/g, '');
            // An empty box is not zero: keep the previous number until typed.
            if (raw === '') return;
            onChange(Number(raw));
          }}
          className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs"
          data-testid={testId}
        />
        <span className="shrink-0 text-[9.5px] text-muted-foreground">{unit}</span>
      </div>
      {error && <Note>{error}</Note>}
    </label>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <span className="mt-0.5 block text-[10px] leading-snug text-tone-danger-text">{children}</span>;
}

const toTimeValue = (minutes: number): string => {
  const safe = Math.min(1439, Math.max(0, Math.round(minutes)));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
};

const fromTimeValue = (value: string, fallback: number): number => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return fallback;
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  if (hours > 23 || mins > 59) return fallback;
  return hours * 60 + mins;
};
