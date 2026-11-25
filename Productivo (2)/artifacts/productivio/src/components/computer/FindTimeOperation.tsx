import { useMemo, useState } from 'react';
import { CalendarClock, Check, ChevronLeft, Clock3, Info, Loader2, TriangleAlert } from 'lucide-react';
import {
  findSuitableTime,
  taskPickerOrder,
  type FindTimeResult,
  type PlannerSnapshot,
} from '@/lib/computer/commands/find-time';
import { resolvePreferences, type ISODate, type ProposedSession } from '@/lib/computer/types';

/**
 * "Find a suitable time".
 *
 * Three stages: choose a task, review suggestions, confirm. Nothing is written
 * until the student presses the confirm button, and the confirm button only
 * appears when the controller produced a validated proposal.
 */
export function FindTimeOperation({
  snapshot,
  onBack,
  onApply,
  onUndo,
}: {
  snapshot: PlannerSnapshot;
  onBack: () => void;
  onApply: (
    sessions: ProposedSession[],
    taskTitle: string,
  ) => { ok: true; addedEventIds: string[] } | { ok: false; error: string };
  onUndo?: () => { ok: true } | { ok: false; error: string };
}) {
  const [taskId, setTaskId] = useState('');
  const [duration, setDuration] = useState('');
  const [result, setResult] = useState<FindTimeResult | null>(null);
  const [chosenIndex, setChosenIndex] = useState(0);
  const [applied, setApplied] = useState(false);
  const [applyError, setApplyError] = useState('');
  const [undoError, setUndoError] = useState('');

  const preferences = useMemo(() => resolvePreferences(snapshot.preferences), [snapshot.preferences]);
  const ordered = useMemo(() => taskPickerOrder(snapshot), [snapshot]);
  const selected = snapshot.tasks.find(task => task.id === taskId);
  const needsDuration = selected && !selected.durationMinutes && !selected.remainingMinutes;

  const run = (candidateIndex = 0) => {
    const parsedDuration = duration ? Number(duration) : undefined;
    const next = findSuitableTime(
      {
        operation: 'FIND_SUITABLE_TIME',
        taskId,
        durationMinutes: Number.isFinite(parsedDuration) ? parsedDuration : undefined,
        candidateIndex,
      },
      snapshot,
    );
    setResult(next);
    setChosenIndex(candidateIndex);
    setApplied(false);
  };

  const choose = (index: number) => {
    // The controller rebuilds the proposal, so the panel never re-derives one.
    run(index);
  };

  const sessions = result?.proposedSessions ?? [];

  return (
    <div className="p-3.5" data-testid="find-time-operation">
      <button
        type="button"
        onClick={onBack}
        className="mb-3 flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] font-bold text-muted-foreground hover:bg-secondary hover:text-foreground"
        data-testid="button-find-time-back"
      >
        <ChevronLeft size={13} />All operations
      </button>

      <h3 className="font-display text-base font-bold tracking-[-.03em]">Find a suitable time</h3>
      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
        The Computer looks for real gaps between {clock(preferences.earliestStartMinutes)} and{' '}
        {clock(preferences.latestEndMinutes)}, respecting your commitments and buffers.
      </p>

      {/* ------------------------------ step 1 ------------------------------ */}
      {!result && (
        <div className="mt-3 space-y-3">
          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">Task</span>
            <select
              value={taskId}
              onChange={event => {
                setTaskId(event.target.value);
                const next = snapshot.tasks.find(task => task.id === event.target.value);
                setDuration(next?.durationMinutes ? String(next.durationMinutes) : '');
              }}
              className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs"
              data-testid="select-find-task"
            >
              <option value="">Choose a task…</option>
              {ordered.map(entry => (
                <option key={entry.task.id} value={entry.task.id}>
                  {entry.task.title} — {entry.task.dueDate}
                </option>
              ))}
            </select>
          </label>

          {ordered.length === 0 && (
            <p className="rounded-lg bg-secondary/50 px-2.5 py-2 text-[10.5px] leading-relaxed text-muted-foreground">
              No task is ready to schedule yet. Add a duration to a task first.
            </p>
          )}

          {selected && (
            <div className="rounded-lg border border-border bg-secondary/30 px-2.5 py-2 text-[10.5px] leading-relaxed">
              <p className="font-semibold">{selected.title}</p>
              <p className="mt-0.5 text-muted-foreground">
                Due {selected.dueDate}
                {selected.remainingMinutes ?? selected.durationMinutes
                  ? ` · ${selected.remainingMinutes ?? selected.durationMinutes} minutes of work`
                  : ' · no estimate yet'}
              </p>
            </div>
          )}

          {needsDuration && (
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">
                How long will it take?
              </span>
              <input
                type="number"
                min={1}
                max={1440}
                value={duration}
                onChange={event => setDuration(event.target.value)}
                placeholder="minutes"
                className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs"
                data-testid="input-find-duration"
              />
              <span className="mt-1 block text-[10px] text-muted-foreground">
                The Computer will not guess this for you.
              </span>
            </label>
          )}

          <button
            type="button"
            onClick={() => run()}
            disabled={!taskId}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground disabled:opacity-40"
            data-testid="button-find-times"
          >
            <CalendarClock size={14} />Find times
          </button>
        </div>
      )}

      {/* ------------------------------ result ------------------------------ */}
      {result && (
        <div className="mt-3 space-y-3" data-testid="find-time-result">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-[.1em] ${
              result.status === 'success'
                ? 'bg-tone-success-bg text-tone-success-text'
                : result.status === 'no-options'
                  ? 'bg-tone-warn-bg text-tone-warn-text'
                  : 'bg-tone-coral-bg text-tone-danger-text'
            }`}
            data-testid="find-time-status"
          >
            {result.status === 'success' ? <Check size={10} /> : <TriangleAlert size={10} />}
            {result.status.replace('-', ' ')}
          </span>

          <p className="text-[11px] leading-relaxed" data-testid="find-time-explanation">
            {result.explanation}
          </p>

          {result.candidates.length > 1 && (
            <div className="space-y-1">
              <p className="text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">
                Other options
              </p>
              {result.candidates.slice(0, 4).map((candidate, index) => (
                <button
                  key={`${candidate.slot.date}-${candidate.slot.startMinutes}-${index}`}
                  type="button"
                  onClick={() => choose(index)}
                  className={`flex w-full items-center justify-between rounded-lg border px-2 py-1.5 text-left text-[10.5px] transition-colors ${
                    index === chosenIndex ? 'border-primary/60 bg-secondary/60' : 'border-border hover:bg-secondary/40'
                  }`}
                  data-testid={`button-find-candidate-${index}`}
                >
                  <span className="font-semibold">
                    {shortDate(candidate.slot.date)} · {clock(candidate.slot.startMinutes)}–{clock(candidate.slot.endMinutes)}
                  </span>
                  <span className="font-mono-custom text-[9px] text-muted-foreground">{Math.round(candidate.score * 100)}%</span>
                </button>
              ))}
            </div>
          )}

          {sessions.length > 0 && (
            <div className="rounded-lg border border-border" data-testid="find-time-proposal">
              <p className="border-b border-border bg-secondary/40 px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">
                Will be added to your calendar
              </p>
              {sessions.map(session => (
                <div key={session.id} className="flex items-center justify-between border-b border-border/60 px-2.5 py-1.5 last:border-0 text-[10.5px]">
                  <span className="flex items-center gap-1.5">
                    <Clock3 size={11} className="text-muted-foreground" />
                    {shortDate(session.date)} · {clock(session.startMinutes)}–{clock(session.endMinutes)}
                  </span>
                  <span className="font-mono-custom text-[9px] text-muted-foreground">
                    {session.endMinutes - session.startMinutes}m
                  </span>
                </div>
              ))}
            </div>
          )}

          {result.unplacedMinutes > 0 && (
            <p className="rounded-lg bg-tone-danger-bg px-2.5 py-2 text-[10.5px] leading-relaxed text-tone-danger-text-strong">
              {result.unplacedMinutes} minutes still need a home. Widen the dates or allow splitting.
            </p>
          )}

          {result.warnings.length > 0 && (
            <ul className="space-y-1" data-testid="find-time-warnings">
              {result.warnings.slice(0, 3).map((warning, index) => (
                <li key={index} className="flex gap-1.5 text-[10px] leading-relaxed text-muted-foreground">
                  <Info size={10} className="mt-0.5 shrink-0" />
                  {warning}
                </li>
              ))}
            </ul>
          )}

          {result.errors.map((error, index) => (
            <p key={index} className="rounded-lg bg-tone-danger-bg px-2.5 py-2 text-[10.5px] text-tone-danger-text-strong" data-testid="find-time-error">
              {error}
            </p>
          ))}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setResult(null)}
              className="flex-1 rounded-lg border border-border px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-secondary"
              data-testid="button-find-time-restart"
            >
              Start over
            </button>
            {result.canApply && !applied && (
              <button
                type="button"
                onClick={() => {
                  const outcome = onApply(sessions, result.task?.title ?? 'Task');
                  if (outcome.ok) {
                    setApplyError('');
                    setApplied(true);
                  } else {
                    setApplyError(outcome.error);
                  }
                }}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground"
                data-testid="button-find-time-apply"
              >
                <Check size={13} />Add to calendar
              </button>
            )}
          </div>

          {applyError && (
            <p className="rounded-lg bg-tone-danger-bg px-2.5 py-2 text-[10.5px] leading-relaxed text-tone-danger-text-strong" data-testid="find-time-apply-error">
              {applyError}
            </p>
          )}

          {applied && (
            <div className="space-y-1.5" data-testid="find-time-applied">
              <p className="rounded-lg bg-tone-success-bg px-2.5 py-2 text-[10.5px] font-semibold text-tone-success-text">
                Added to your calendar. Find the time in the calendar view.
              </p>
              {onUndo && (
                <button
                  type="button"
                  onClick={() => {
                    const outcome = onUndo();
                    if (outcome.ok) {
                      setUndoError('');
                      setApplied(false);
                      setResult(null);
                    } else {
                      setUndoError(outcome.error);
                    }
                  }}
                  className="w-full rounded-lg border border-border px-3 py-1.5 text-[10.5px] font-bold text-muted-foreground hover:bg-secondary"
                  data-testid="button-find-time-undo"
                >
                  Undo this change
                </button>
              )}
              {undoError && (
                <p className="text-[10px] leading-relaxed text-tone-danger-text-strong" data-testid="find-time-undo-error">{undoError}</p>
              )}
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

const shortDate = (date: ISODate): string => {
  const parsed = new Date(`${date}T12:00:00`);
  return parsed.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
};
