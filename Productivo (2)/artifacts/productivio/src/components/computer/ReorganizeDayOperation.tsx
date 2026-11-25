import { useMemo, useState } from 'react';
import { Check, ChevronLeft, Info, MoveRight, TriangleAlert, Undo2 } from 'lucide-react';
import { reorganizeDay, type ReorganizeDayResult } from '@/lib/computer/commands/reorganize-day';
import type { PlannerSnapshot } from '@/lib/computer/commands/find-time';

/**
 * "Reorganize my day".
 *
 * Shows the moves before they happen, naming the old and new time for each so
 * the student can see exactly what shifts. Fixed commitments are never listed
 * because the controller will not move them. Anything that could not be
 * improved is shown with its reason, and the day is left alone for those.
 */
export function ReorganizeDayOperation({
  snapshot,
  onBack,
  onApplyMoves,
  onUndo,
}: {
  snapshot: PlannerSnapshot;
  onBack: () => void;
  onApplyMoves: (
    moves: Array<{ eventId: string; to: { date: string; startMinutes: number; endMinutes: number } }>,
  ) => { ok: true; addedEventIds: string[] } | { ok: false; error: string };
  onUndo?: () => { ok: true } | { ok: false; error: string };
}) {
  const [date, setDate] = useState(snapshot.today);
  const [result, setResult] = useState<ReorganizeDayResult | null>(null);
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState('');
  const [undoError, setUndoError] = useState('');

  const days = useMemo(() => nearbyDays(snapshot.today, 7), [snapshot.today]);

  const run = () => {
    setResult(reorganizeDay({ operation: 'REORGANIZE_DAY', date }, snapshot));
    setApplied(false);
    setError('');
    setUndoError('');
  };

  return (
    <div className="p-3.5" data-testid="reorganize-day-operation">
      <button
        type="button"
        onClick={onBack}
        className="mb-3 flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] font-bold text-muted-foreground hover:bg-secondary hover:text-foreground"
        data-testid="button-reorganize-back"
      >
        <ChevronLeft size={13} />All operations
      </button>

      <h3 className="font-display text-base font-bold tracking-[-.03em]">Reorganize my day</h3>
      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
        Finds sessions that overlap your commitments and moves them to clear time on the same day. Lectures and
        appointments never move.
      </p>

      {!result && (
        <div className="mt-3 space-y-2">
          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">Day</span>
            <select
              value={date}
              onChange={event => setDate(event.target.value)}
              className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs"
              data-testid="select-reorganize-day"
            >
              {days.map(day => (
                <option key={day.date} value={day.date}>
                  {day.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={run}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground"
            data-testid="button-reorganize-run"
          >
            Check this day
          </button>
        </div>
      )}

      {result && (
        <div className="mt-3 space-y-3" data-testid="reorganize-result">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-[.1em] ${
              result.status === 'success'
                ? 'bg-tone-success-bg text-tone-success-text'
                : result.status === 'nothing-to-do' || result.status === 'no-options'
                  ? 'bg-tone-warn-bg text-tone-warn-text'
                  : 'bg-tone-coral-bg text-tone-danger-text'
            }`}
            data-testid="reorganize-status"
          >
            {result.status === 'success' ? <Check size={10} /> : <TriangleAlert size={10} />}
            {result.status.replace(/-/g, ' ')}
          </span>

          <p className="text-[11px] leading-relaxed" data-testid="reorganize-explanation">
            {result.explanation}
          </p>

          {result.moves.length > 0 && (
            <div className="rounded-lg border border-border" data-testid="reorganize-moves">
              <p className="border-b border-border bg-secondary/40 px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">
                Proposed moves
              </p>
              {result.moves.map(move => (
                <div key={move.eventId} className="border-b border-border/60 px-2.5 py-1.5 last:border-0" data-testid="reorganize-move">
                  <p className="text-[10.5px] font-semibold">{move.title}</p>
                  <p className="mt-0.5 flex items-center gap-1 font-mono-custom text-[9.5px] text-muted-foreground">
                    {clock(move.from.startMinutes)}–{clock(move.from.endMinutes)}
                    <MoveRight size={9} />
                    {clock(move.to.startMinutes)}–{clock(move.to.endMinutes)}
                  </p>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">{move.reason}</p>
                </div>
              ))}
            </div>
          )}

          {result.unscheduled.length > 0 && (
            <div className="rounded-lg bg-tone-danger-bg px-2.5 py-2" data-testid="reorganize-unscheduled">
              <p className="text-[10px] font-bold uppercase tracking-[.08em] text-tone-danger-text-strong">Left where it is</p>
              <ul className="mt-1 space-y-1.5">
                {result.unscheduled.map(item => (
                  <li key={item.taskId || item.title} className="text-[10.5px] leading-relaxed text-tone-danger-text-strong">
                    <span className="font-semibold">{item.title}</span> — {item.reason}
                    {item.suggestion && <span className="block text-[10px] opacity-80">{item.suggestion}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {result.warnings.length > 0 && (
            <ul className="space-y-1">
              {result.warnings.slice(0, 2).map((warning, index) => (
                <li key={index} className="flex gap-1.5 text-[10px] leading-relaxed text-muted-foreground">
                  <Info size={10} className="mt-0.5 shrink-0" />
                  {warning}
                </li>
              ))}
            </ul>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setResult(null)}
              className="flex-1 rounded-lg border border-border px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-secondary"
              data-testid="button-reorganize-restart"
            >
              Start over
            </button>
            {result.canApply && !applied && (
              <button
                type="button"
                onClick={() => {
                  const outcome = onApplyMoves(result.moves.map(move => ({ eventId: move.eventId, to: move.to })));
                  if (outcome.ok) setApplied(true);
                  else setError(outcome.error);
                }}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground"
                data-testid="button-reorganize-apply"
              >
                <Check size={13} />Move {result.moves.length} session{result.moves.length === 1 ? '' : 's'}
              </button>
            )}
          </div>

          {error && (
            <p className="rounded-lg bg-tone-danger-bg px-2.5 py-2 text-[10.5px] text-tone-danger-text-strong" data-testid="reorganize-error">
              {error}
            </p>
          )}

          {applied && (
            <div className="space-y-1.5" data-testid="reorganize-applied">
              <p className="rounded-lg bg-tone-success-bg px-2.5 py-2 text-[10.5px] font-semibold text-tone-success-text">
                Done. Nothing fixed was touched.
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
                    } else setUndoError(outcome.error);
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-[10.5px] font-bold text-muted-foreground hover:bg-secondary"
                  data-testid="button-reorganize-undo"
                >
                  <Undo2 size={11} />Undo this change
                </button>
              )}
              {undoError && <p className="text-[10px] text-tone-danger-text-strong">{undoError}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function nearbyDays(today: string, count: number) {
  const base = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: count }, (_, offset) => {
    const date = new Date(base + offset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const label = offset === 0
      ? `Today, ${format(date)}`
      : new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
    return { date, label };
  });
}

const format = (date: string): string =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

const clock = (minutes: number): string => {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(mins).padStart(2, '0')} ${suffix}`;
};
