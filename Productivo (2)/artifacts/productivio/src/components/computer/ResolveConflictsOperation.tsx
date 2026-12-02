import { useState } from 'react';
import { Check, ChevronLeft, Info, MoveRight, TriangleAlert, Undo2 } from 'lucide-react';
import { resolveConflicts, type ResolveConflictsResult } from '@/lib/computer/commands/resolve-conflicts';
import type { PlannerSnapshot } from '@/lib/computer/commands/find-time';

/**
 * "Resolve conflicts".
 *
 * Shows every hard conflict with the fix it would get, and every conflict that
 * needs a decision instead of a guess. Fixes are only moves, and the panel says
 * so plainly: nothing is deleted and no fixed commitment is moved.
 */
export function ResolveConflictsOperation({
  snapshot,
  onBack,
  backLabel = 'All operations',
  onApplyMoves,
  onUndo,
}: {
  snapshot: PlannerSnapshot;
  onBack: () => void;
  backLabel?: string;
  onApplyMoves: (
    moves: Array<{ eventId: string; to: { date: string; startMinutes: number; endMinutes: number } }>,
  ) => { ok: true; addedEventIds: string[] } | { ok: false; error: string };
  onUndo?: () => { ok: true } | { ok: false; error: string };
}) {
  const [result, setResult] = useState<ResolveConflictsResult | null>(null);
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState('');
  const [undoError, setUndoError] = useState('');

  const run = () => {
    setResult(resolveConflicts({ operation: 'RESOLVE_CONFLICTS' }, snapshot));
    setApplied(false);
    setError('');
    setUndoError('');
  };

  return (
    <div className="p-3.5" data-testid="resolve-conflicts-operation">
      <button
        type="button"
        onClick={onBack}
        className="mb-3 flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] font-bold text-muted-foreground hover:bg-secondary hover:text-foreground"
        data-testid="button-resolve-back"
      >
        <ChevronLeft size={13} />{backLabel}
      </button>

      <h3 className="font-display text-base font-bold tracking-[-.03em]">Resolve conflicts</h3>
      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
        Looks for sessions that collide with your commitments or over-pack a day, then proposes a move for each.
        Nothing is deleted and fixed events stay where they are.
      </p>

      {!result && (
        <button
          type="button"
          onClick={run}
          className="mt-3 w-full rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground"
          data-testid="button-resolve-run"
        >
          Check my calendar
        </button>
      )}

      {result && (
        <div className="mt-3 space-y-3" data-testid="resolve-result">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-[.1em] ${
              result.status === 'success'
                ? 'bg-tone-success-bg text-tone-success-text'
                : result.status === 'nothing-to-do' || result.status === 'no-options'
                  ? 'bg-tone-warn-bg text-tone-warn-text'
                  : 'bg-tone-coral-bg text-tone-danger-text'
            }`}
            data-testid="resolve-status"
          >
            {result.status === 'success' ? <Check size={10} /> : <TriangleAlert size={10} />}
            {result.status.replace(/-/g, ' ')}
          </span>

          <p className="text-[11px] leading-relaxed" data-testid="resolve-explanation">
            {result.explanation}
          </p>

          {result.fixes.length > 0 && (
            <div className="rounded-lg border border-border" data-testid="resolve-fixes">
              <p className="border-b border-border bg-secondary/40 px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">
                Proposed fixes
              </p>
              {result.fixes.map(fix => (
                <div key={`${fix.code}-${fix.eventId}`} className="border-b border-border/60 px-2.5 py-1.5 last:border-0" data-testid="resolve-fix">
                  <p className="text-[10.5px] font-semibold">{fix.title}</p>
                  {fix.from && fix.to && (
                    <p className="mt-0.5 flex items-center gap-1 font-mono-custom text-[9.5px] text-muted-foreground">
                      {fix.from.date === fix.to.date
                        ? `${clock(fix.from.startMinutes)}–${clock(fix.from.endMinutes)}`
                        : `${shortDate(fix.from.date)} ${clock(fix.from.startMinutes)}`}
                      <MoveRight size={9} />
                      {shortDate(fix.to.date)} {clock(fix.to.startMinutes)}–{clock(fix.to.endMinutes)}
                    </p>
                  )}
                  <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">{fix.reason}</p>
                </div>
              ))}
            </div>
          )}

          {result.manual.length > 0 && (
            <div className="rounded-lg bg-tone-danger-bg px-2.5 py-2" data-testid="resolve-manual">
              <p className="text-[10px] font-bold uppercase tracking-[.08em] text-tone-danger-text-strong">Needs your decision</p>
              <ul className="mt-1 space-y-1.5">
                {result.manual.map((fix, index) => (
                  <li key={`${fix.code}-${index}`} className="text-[10.5px] leading-relaxed text-tone-danger-text-strong">
                    <span className="font-semibold">{fix.title}</span>
                    {fix.action && <span className="block text-[10px] opacity-80">{fix.action}</span>}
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
              data-testid="button-resolve-restart"
            >
              Start over
            </button>
            {result.canApply && !applied && (
              <button
                type="button"
                onClick={() => {
                  const outcome = onApplyMoves(
                    result.fixes
                      .filter(fix => fix.eventId && fix.to)
                      .map(fix => ({ eventId: fix.eventId as string, to: fix.to! })),
                  );
                  if (outcome.ok) setApplied(true);
                  else setError(outcome.error);
                }}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground"
                data-testid="button-resolve-apply"
              >
                <Check size={13} />Apply {result.fixes.length} fix{result.fixes.length === 1 ? '' : 'es'}
              </button>
            )}
          </div>

          {error && (
            <p className="rounded-lg bg-tone-danger-bg px-2.5 py-2 text-[10.5px] text-tone-danger-text-strong" data-testid="resolve-error">
              {error}
            </p>
          )}

          {applied && (
            <div className="space-y-1.5" data-testid="resolve-applied">
              <p className="rounded-lg bg-tone-success-bg px-2.5 py-2 text-[10.5px] font-semibold text-tone-success-text">
                Done. Sessions moved; nothing fixed was touched and nothing was deleted.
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
                  data-testid="button-resolve-undo"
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

const clock = (minutes: number): string => {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(mins).padStart(2, '0')} ${suffix}`;
};

const shortDate = (date: string): string =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
