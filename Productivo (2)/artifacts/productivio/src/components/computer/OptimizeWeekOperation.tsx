import { useMemo, useState } from 'react';
import { CalendarRange, Check, ChevronLeft, Clock3, Info, Layers, TriangleAlert, Undo2 } from 'lucide-react';
import {
  optimizeWeek,
  upcomingWeek,
  type OptimizeWeekResult,
} from '@/lib/computer/commands/optimize-week';
import type { PlannerSnapshot } from '@/lib/computer/commands/find-time';
import type { PlannedSession } from '@/lib/computer/engines/optimizer';
import { resolvePreferences } from '@/lib/computer/types';

/**
 * "Optimize my week".
 *
 * One button produces a full week of sessions. Everything the student sees is
 * derived from the optimizer's own output: the per-day breakdown, the work that
 * would not fit, and any advice the conflict detector raised. Nothing is
 * written until "Add to calendar" is pressed, and a failed write is reported in
 * the panel rather than assumed to have worked.
 */
export function OptimizeWeekOperation({
  snapshot,
  onBack,
  backLabel = 'All operations',
  onApply,
  onUndo,
}: {
  snapshot: PlannerSnapshot;
  onBack: () => void;
  backLabel?: string;
  onApply: (
    sessions: PlannedSession[],
  ) => { ok: true; addedEventIds: string[] } | { ok: false; error: string };
  onUndo?: () => { ok: true } | { ok: false; error: string };
}) {
  const [result, setResult] = useState<OptimizeWeekResult | null>(null);
  const [applied, setApplied] = useState(false);
  const [applyError, setApplyError] = useState('');
  const [undoError, setUndoError] = useState('');

  const preferences = useMemo(() => resolvePreferences(snapshot.preferences), [snapshot.preferences]);
  const week = useMemo(() => upcomingWeek(snapshot.today, 'monday'), [snapshot.today]);

  const run = () => {
    setResult(optimizeWeek({ operation: 'OPTIMIZE_WEEK', weekStart: 'monday' }, snapshot));
    setApplied(false);
    setApplyError('');
    setUndoError('');
  };

  return (
    <div className="p-3.5" data-testid="optimize-week-operation">
      <button
        type="button"
        onClick={onBack}
        className="mb-3 flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] font-bold text-muted-foreground hover:bg-secondary hover:text-foreground"
        data-testid="button-optimize-week-back"
      >
        <ChevronLeft size={13} />{backLabel}
      </button>

      <h3 className="font-display text-base font-bold tracking-[-.03em]">Optimize my week</h3>
      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
        Lays out your ready tasks between {clock(preferences.earliestStartMinutes)} and{' '}
        {clock(preferences.latestEndMinutes)}, working around what is already booked and stopping at each deadline.
      </p>

      <div className="mt-2.5 rounded-lg border border-border bg-secondary/30 px-2.5 py-2 text-[10.5px] leading-relaxed">
        <p className="flex items-center gap-1.5 font-semibold">
          <CalendarRange size={11} />
          {shortDate(week.startDate)} – {shortDate(week.endDate)}
        </p>
        <p className="mt-0.5 text-muted-foreground">
          {snapshot.tasks.filter(task => !task.completed).length} open{' '}
          {snapshot.tasks.filter(task => !task.completed).length === 1 ? 'task' : 'tasks'} · up to{' '}
          {preferences.maxDailyMinutes} minutes of work a day
        </p>
      </div>

      {!result && (
        <button
          type="button"
          onClick={run}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground"
          data-testid="button-optimize-week-run"
        >
          <Layers size={14} />Build this week
        </button>
      )}

      {result && (
        <div className="mt-3 space-y-3" data-testid="optimize-week-result">
          <StatusPill status={result.status} />

          <p className="text-[11px] leading-relaxed" data-testid="optimize-week-explanation">
            {result.explanation}
          </p>

          {result.plan && result.plan.byDate.length > 0 && (
            <div className="space-y-1.5" data-testid="optimize-week-days">
              {result.plan.byDate.map(day => (
                <div key={day.date} className="rounded-lg border border-border">
                  <div className="flex items-center justify-between border-b border-border bg-secondary/40 px-2.5 py-1">
                    <span className="text-[10px] font-bold uppercase tracking-[.08em]">{shortDate(day.date)}</span>
                    <span className="font-mono-custom text-[9px] text-muted-foreground">{day.minutes}m</span>
                  </div>
                  {day.sessions.map(session => (
                    <div
                      key={session.id}
                      className="flex items-center justify-between gap-2 border-b border-border/50 px-2.5 py-1.5 last:border-0 text-[10.5px]"
                      data-testid="optimize-week-session"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Clock3 size={10} className="shrink-0 text-muted-foreground" />
                        <span className="truncate font-semibold">{session.title}</span>
                      </span>
                      <span className="shrink-0 font-mono-custom text-[9px] text-muted-foreground">
                        {clock(session.startMinutes)}–{clock(session.endMinutes)}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}

          {result.plan && result.plan.unscheduled.length > 0 && (
            <div className="rounded-lg bg-tone-danger-bg px-2.5 py-2" data-testid="optimize-week-unscheduled">
              <p className="text-[10px] font-bold uppercase tracking-[.08em] text-tone-danger-text-strong">Would not fit</p>
              <ul className="mt-1 space-y-1.5">
                {result.plan.unscheduled.map(item => (
                  <li key={item.taskId} className="text-[10.5px] leading-relaxed text-tone-danger-text-strong">
                    <span className="font-semibold">{item.title}</span> — {item.reason}
                    {item.suggestion && <span className="block text-[10px] opacity-80">{item.suggestion}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {result.plan && result.plan.skipped.length > 0 && (
            <details className="rounded-lg border border-border px-2.5 py-1.5" data-testid="optimize-week-skipped">
              <summary className="cursor-pointer text-[10.5px] font-semibold text-muted-foreground">
                {result.plan.skipped.length} {result.plan.skipped.length === 1 ? 'task was' : 'tasks were'} left alone
              </summary>
              <ul className="mt-1.5 space-y-1">
                {result.plan.skipped.map(item => (
                  <li key={item.taskId} className="text-[10px] leading-relaxed text-muted-foreground">
                    <span className="font-semibold">{item.title}</span> — {item.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}

          {result.advice.length > 0 && (
            <ul className="space-y-1" data-testid="optimize-week-advice">
              {result.advice.slice(0, 3).map((note, index) => (
                <li key={index} className="flex gap-1.5 text-[10px] leading-relaxed text-muted-foreground">
                  <Info size={10} className="mt-0.5 shrink-0" />
                  {note}
                </li>
              ))}
            </ul>
          )}

          {result.warnings.length > 0 && (
            <ul className="space-y-1" data-testid="optimize-week-warnings">
              {result.warnings.slice(0, 3).map((warning, index) => (
                <li key={index} className="flex gap-1.5 text-[10px] leading-relaxed text-muted-foreground">
                  <Info size={10} className="mt-0.5 shrink-0" />
                  {warning}
                </li>
              ))}
            </ul>
          )}

          {result.errors.map((error, index) => (
            <p
              key={index}
              className="rounded-lg bg-tone-danger-bg px-2.5 py-2 text-[10.5px] text-tone-danger-text-strong"
              data-testid="optimize-week-error"
            >
              {error}
            </p>
          ))}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setResult(null)}
              className="flex-1 rounded-lg border border-border px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-secondary"
              data-testid="button-optimize-week-restart"
            >
              Start over
            </button>
            {result.canApply && !applied && (
              <button
                type="button"
                onClick={() => {
                  const outcome = onApply(result.proposedSessions);
                  if (outcome.ok) {
                    setApplied(true);
                    setApplyError('');
                  } else {
                    setApplyError(outcome.error);
                  }
                }}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground"
                data-testid="button-optimize-week-apply"
              >
                <Check size={13} />Add {result.proposedSessions.length} to calendar
              </button>
            )}
          </div>

          {applyError && (
            <p
              className="rounded-lg bg-tone-danger-bg px-2.5 py-2 text-[10.5px] leading-relaxed text-tone-danger-text-strong"
              data-testid="optimize-week-apply-error"
            >
              {applyError}
            </p>
          )}

          {applied && (
            <div className="space-y-1.5" data-testid="optimize-week-applied">
              <p className="rounded-lg bg-tone-success-bg px-2.5 py-2 text-[10.5px] font-semibold text-tone-success-text">
                Your week is on the calendar. Each session is marked as belonging to its task.
              </p>
              {onUndo && (
                <button
                  type="button"
                  onClick={() => {
                    const outcome = onUndo();
                    if (outcome.ok) {
                      setApplied(false);
                      setResult(null);
                      setUndoError('');
                    } else {
                      setUndoError(outcome.error);
                    }
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-[10.5px] font-bold text-muted-foreground hover:bg-secondary"
                  data-testid="button-optimize-week-undo"
                >
                  <Undo2 size={11} />Undo this change
                </button>
              )}
              {undoError && (
                <p className="text-[10px] leading-relaxed text-tone-danger-text-strong" data-testid="optimize-week-undo-error">
                  {undoError}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StatusPill({ status }: { status: OptimizeWeekResult['status'] }) {
  const tone =
    status === 'success'
      ? 'bg-tone-success-bg text-tone-success-text'
      : status === 'no-options' || status === 'nothing-to-do'
        ? 'bg-tone-warn-bg text-tone-warn-text'
        : 'bg-tone-coral-bg text-tone-danger-text';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-[.1em] ${tone}`}
      data-testid="optimize-week-status"
    >
      {status === 'success' ? <Check size={10} /> : <TriangleAlert size={10} />}
      {status.replace(/-/g, ' ')}
    </span>
  );
}

const clock = (minutes: number): string => {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(mins).padStart(2, '0')} ${suffix}`;
};

const shortDate = (date: string): string => {
  const parsed = new Date(`${date}T12:00:00`);
  return Number.isNaN(parsed.getTime())
    ? date
    : parsed.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
};
