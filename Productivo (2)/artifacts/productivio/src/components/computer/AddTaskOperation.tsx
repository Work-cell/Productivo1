import { useState, type ReactNode } from 'react';
import { CalendarPlus, Check, ChevronLeft, Info, TriangleAlert } from 'lucide-react';
import { addTask, blankDraft, type AddTaskInput, type AddTaskResult } from '@/lib/computer/commands/add-task';
import type { PlannerSnapshot } from '@/lib/computer/commands/find-time';
import type { ProposedSession } from '@/lib/computer/types';

type Draft = {
  title: string;
  dueDate: string;
  durationMinutes: string;
  priority: AddTaskInput['priority'];
  earliestStart: string;
  splittable: boolean;
};

/**
 * "Add a new task".
 *
 * Every field is the student's own answer. The duration box starts empty
 * because the Computer will not guess how long someone's work takes; leaving it
 * empty is reported as a missing answer, not filled in with a default.
 *
 * Checking the draft runs the same controllers the other operations use, so the
 * placement offered here follows exactly the same rules as "Find a suitable
 * time".
 */
export function AddTaskOperation({
  snapshot,
  onBack,
  onApply,
}: {
  snapshot: PlannerSnapshot;
  onBack: () => void;
  /** Creates the task and any agreed sessions in one write. */
  onApply: (
    draft: AddTaskInput,
    sessions: ProposedSession[],
  ) => { ok: true; taskId: string } | { ok: false; error: string };
}) {
  const initial = blankDraft(snapshot.today);
  const [draft, setDraft] = useState<Draft>({
    title: initial.title,
    dueDate: initial.dueDate,
    durationMinutes: '',
    priority: initial.priority ?? 'medium',
    earliestStart: '',
    splittable: false,
  });
  const [result, setResult] = useState<AddTaskResult | null>(null);
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState('');

  const toInput = (): Partial<AddTaskInput> => ({
    title: draft.title,
    dueDate: draft.dueDate,
    // An empty box means "not answered yet", never zero.
    durationMinutes: draft.durationMinutes.trim() === '' ? undefined : Number(draft.durationMinutes),
    priority: draft.priority,
    earliestStart: draft.earliestStart || undefined,
    splittable: draft.splittable,
  });

  const check = () => {
    setResult(addTask({ operation: 'ADD_TASK', draft: toInput() }, snapshot));
    setApplied(false);
    setError('');
  };

  const fieldError = (name: string): string | undefined => {
    if (!result) return undefined;
    if (name === 'durationMinutes' && result.missing.some(item => item.includes('How long'))) {
      return 'How long will this take?';
    }
    if (name === 'title' && result.missing.some(item => item === 'A title')) return 'Give the task a title.';
    if (name === 'dueDate' && result.missing.some(item => item === 'A deadline')) return 'Pick a deadline.';
    return result.errors.find(message => message.toLowerCase().includes(name.toLowerCase()));
  };

  const reset = () => {
    const blank = blankDraft(snapshot.today);
    setDraft({
      title: blank.title,
      dueDate: blank.dueDate,
      durationMinutes: '',
      priority: blank.priority ?? 'medium',
      earliestStart: '',
      splittable: false,
    });
    setResult(null);
    setApplied(false);
    setError('');
  };

  return (
    <div className="p-3.5" data-testid="add-task-operation">
      <button
        type="button"
        onClick={onBack}
        className="mb-3 flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] font-bold text-muted-foreground hover:bg-secondary hover:text-foreground"
        data-testid="button-add-task-back"
      >
        <ChevronLeft size={13} />All operations
      </button>

      <h3 className="font-display text-base font-bold tracking-[-.03em]">Add a new task</h3>
      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
        Captures the task with the time it really needs, then offers a slot that fits your other commitments.
      </p>

      {!applied && (
        <div className="mt-3 space-y-2.5" data-testid="add-task-form">          <label className="block">
            <span className="mb-1 block text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">
              Title
            </span>
            <input
              value={draft.title}
              onChange={event => setDraft(current => ({ ...current, title: event.target.value }))}
              placeholder="e.g. Biology lab report"
              className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs"
              data-testid="input-add-task-title"
            />
            {fieldError('title') && <FieldNote>{fieldError('title')}</FieldNote>}
          </label>

          <div className="flex gap-2">
            <label className="block flex-1">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">
                Deadline
              </span>
              <input
                type="date"
                value={draft.dueDate}
                onChange={event => setDraft(current => ({ ...current, dueDate: event.target.value }))}
                className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs"
                data-testid="input-add-task-due"
              />
              {fieldError('dueDate') && <FieldNote>{fieldError('dueDate')}</FieldNote>}
            </label>

            <label className="block w-[92px]">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">
                Minutes
              </span>
              <input
                inputMode="numeric"
                value={draft.durationMinutes}
                onChange={event =>
                  setDraft(current => ({ ...current, durationMinutes: event.target.value.replace(/[^0-9]/g, '') }))
                }
                placeholder="—"
                className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs"
                data-testid="input-add-task-duration"
              />
              {fieldError('durationMinutes') && <FieldNote>{fieldError('durationMinutes')}</FieldNote>}
            </label>
          </div>

          <div className="flex gap-2">
            <label className="block flex-1">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">
                Priority
              </span>
              <select
                value={draft.priority ?? 'medium'}
                onChange={event =>
                  setDraft(current => ({ ...current, priority: event.target.value as Draft['priority'] }))
                }
                className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs"
                data-testid="select-add-task-priority"
              >
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </label>

            <label className="block flex-1">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">
                Earliest start (optional)
              </span>
              <input
                type="date"
                value={draft.earliestStart}
                onChange={event => setDraft(current => ({ ...current, earliestStart: event.target.value }))}
                className="h-9 w-full rounded-lg border border-border bg-card px-2 text-xs"
                data-testid="input-add-task-earliest"
              />
            </label>
          </div>

          <label className="flex items-center gap-2 pt-0.5">
            <input
              type="checkbox"
              checked={draft.splittable}
              onChange={event => setDraft(current => ({ ...current, splittable: event.target.checked }))}
              className="h-3.5 w-3.5"
              data-testid="checkbox-add-task-splittable"
            />
            <span className="text-[11px] text-muted-foreground">This can be split across sessions</span>
          </label>

          <button
            type="button"
            onClick={check}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground"
            data-testid="button-add-task-check"
          >
            <CalendarPlus size={13} />Check and find a time
          </button>
        </div>
      )}

      {result && (
        <div className="mt-3 space-y-3" data-testid="add-task-result">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-[.1em] ${
              result.status === 'success'
                ? 'bg-tone-success-bg text-tone-success-text'
                : result.status === 'needs-input' || result.status === 'no-options'
                  ? 'bg-tone-warn-bg text-tone-warn-text'
                  : 'bg-tone-coral-bg text-tone-danger-text'
            }`}
            data-testid="add-task-status"
          >
            {result.status === 'success' ? <Check size={10} /> : <TriangleAlert size={10} />}
            {result.status.replace(/-/g, ' ')}
          </span>

          <p className="text-[11px] leading-relaxed" data-testid="add-task-explanation">
            {result.explanation}
          </p>

          {result.missing.length > 0 && (
            <ul className="space-y-1" data-testid="add-task-missing">
              {result.missing.map(item => (
                <li key={item} className="flex gap-1.5 text-[10.5px] leading-relaxed text-tone-warn-text">
                  <TriangleAlert size={10} className="mt-0.5 shrink-0" />
                  {item}
                </li>
              ))}
            </ul>
          )}

          {result.task && result.proposedSessions.length > 0 && (
            <div className="rounded-lg border border-border" data-testid="add-task-placement">
              <p className="border-b border-border bg-secondary/40 px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-[.1em] text-muted-foreground">
                Where it would go
              </p>
              {result.proposedSessions.map(session => (
                <div key={`${session.date}-${session.startMinutes}`} className="border-b border-border/60 px-2.5 py-1.5 last:border-0">
                  <p className="font-mono-custom text-[10px]">
                    {shortDate(session.date)} · {clock(session.startMinutes)}–{clock(session.endMinutes)}
                  </p>
                </div>
              ))}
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
              onClick={() => {
                // "Edit details" must go back to the filled-in form, not wipe
                // it. Only a successful add, or an explicit "Start over",
                // clears the fields.
                if (result.canApply) {
                  reset();
                } else {
                  setResult(null);
                  setError('');
                }
              }}
              className="flex-1 rounded-lg border border-border px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-secondary"
              data-testid="button-add-task-reset"
            >
              {result.canApply ? 'Start over' : 'Edit details'}
            </button>
            {result.canApply && (
              <button
                type="button"
                onClick={() => {
                  // Guarded so a second click cannot add the task twice.
                  if (applied) return;
                  const outcome = onApply(result.task as AddTaskInput, result.proposedSessions);
                  if (outcome.ok) setApplied(true);
                  else setError(outcome.error);
                }}
                disabled={applied}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-primary-foreground disabled:opacity-60"
                data-testid="button-add-task-apply"
              >
                <Check size={13} />
                {result.proposedSessions.length ? 'Add with time' : 'Add task'}
              </button>
            )}
          </div>

          {error && (
            <p className="rounded-lg bg-tone-danger-bg px-2.5 py-2 text-[10.5px] text-tone-danger-text-strong" data-testid="add-task-error">
              {error}
            </p>
          )}

          {applied && (
            <p
              className="rounded-lg bg-tone-success-bg px-2.5 py-2 text-[10.5px] font-semibold text-tone-success-text"
              role="status"
              data-testid="add-task-applied"
            >
              Added
              {result.proposedSessions.length
                ? ` with ${result.proposedSessions.length} ${result.proposedSessions.length === 1 ? 'session' : 'sessions'}.`
                : ' to your task list.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function FieldNote({ children }: { children: ReactNode }) {
  return <span className="mt-0.5 block text-[10px] leading-snug text-tone-danger-text">{children}</span>;
}

const clock = (minutes: number): string => {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(mins).padStart(2, '0')} ${suffix}`;
};

const shortDate = (date: string): string =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
