import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, GripVertical, Maximize2, Minus, PanelTop, X } from 'lucide-react';
import {
  clampPosition,
  defaultPosition,
  PANEL_MARGIN,
  shouldUseSheetLayout,
  type PanelPoint,
  type PanelSize,
  type Viewport,
} from '@/lib/computer/panel-geometry';
import { COMPUTER_OPERATIONS, type ComputerOperationId } from '@/lib/computer/operations';
import { FindTimeOperation } from '@/components/computer/FindTimeOperation';
import { OptimizeWeekOperation } from '@/components/computer/OptimizeWeekOperation';
import { ReorganizeDayOperation } from '@/components/computer/ReorganizeDayOperation';
import { ResolveConflictsOperation } from '@/components/computer/ResolveConflictsOperation';
import { AddTaskOperation } from '@/components/computer/AddTaskOperation';
import { PreferencesOperation } from '@/components/computer/PreferencesOperation';
import type { PlannerSnapshot } from '@/lib/computer/commands/find-time';
import type { AddTaskInput } from '@/lib/computer/commands/add-task';
import type { ProposedSession, SchedulingPreferences } from '@/lib/computer/types';

/**
 * Interface states from the specification. Phase 1 renders the first three;
 * the rest are declared now so every screen uses the same vocabulary once the
 * engines exist.
 */
export type ComputerUiState =
  | 'closed'
  | 'idle'
  | 'collecting-input'
  | 'processing'
  | 'previewing'
  | 'awaiting-confirmation'
  | 'executing'
  | 'completed'
  | 'warning'
  | 'error';

const PANEL_WIDTH = 460;
const PANEL_HEIGHT = 520;

const readViewport = (): Viewport =>
  typeof window === 'undefined'
    ? { width: 1280, height: 800 }
    : { width: window.innerWidth, height: window.innerHeight };

/** Elements where Alt + A must not steal the keystroke from the user. */
const isTypingTarget = (target: EventTarget | null): boolean => {
  const element = target as HTMLElement | null;
  if (!element) return false;
  const tag = element.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || element.isContentEditable;
};

export type ComputerPanelProps = {
  open: boolean;
  onRequestOpen: () => void;
  onClose: () => void;
  /** Revealed by the workspace so the shortcut can be documented truthfully. */
  shortcutEnabled?: boolean;
  /** The planner as the engines see it. Omitted only in isolated tests. */
  snapshot?: PlannerSnapshot;
  /** Writes an approved proposal through the app's own storage path. */
  onApplySessions?: (
    sessions: ProposedSession[],
    taskTitle: string,
    titles?: Record<string, string>,
  ) => ApplyResult;
  /** Applies a whole week, where every session carries its own task title. */
  onApplyWeek?: (sessions: ProposedSession[], titles: Record<string, string>) => ApplyResult;
  /** Relocates existing movable sessions, for reorganise and conflict fixes. */
  onApplyMoves?: (
    moves: Array<{ eventId: string; to: { date: string; startMinutes: number; endMinutes: number } }>,
  ) => ApplyResult;
  /** Creates a task and, when agreed, its sessions in one write. */
  onCreateTask?: (draft: AddTaskInput, sessions: ProposedSession[]) => CreateTaskResult;
  /** Saves validated scheduling preferences. */
  onSavePreferences?: (changes: Partial<SchedulingPreferences>) => SavePreferencesResult;
  /** Reverses the most recent Computer change, if it is still safe to do so. */
  onUndoLast?: () => UndoResult;
};

export type ApplyResult = { ok: true; addedEventIds: string[] } | { ok: false; error: string };
export type CreateTaskResult = { ok: true; taskId: string } | { ok: false; error: string };
export type SavePreferencesResult =
  | { ok: true; preferences: SchedulingPreferences }
  | { ok: false; error: string };
export type UndoResult = { ok: true } | { ok: false; error: string };

export function ComputerPanel({
  open,
  onRequestOpen,
  onClose,
  snapshot,
  onApplySessions,
  onApplyWeek,
  onApplyMoves,
  onCreateTask,
  onSavePreferences,
  onUndoLast,
}: ComputerPanelProps) {
  const [minimized, setMinimized] = useState(false);
  const [viewport, setViewport] = useState<Viewport>(readViewport);
  const [position, setPosition] = useState<PanelPoint>(() =>
    defaultPosition({ width: PANEL_WIDTH, height: PANEL_HEIGHT }, readViewport()),
  );
  const [activeOperation, setActiveOperation] = useState<ComputerOperationId | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const panelRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null);

  const sheet = shouldUseSheetLayout(viewport);
  const size: PanelSize = useMemo(
    () => ({
      width: Math.min(PANEL_WIDTH, Math.max(280, viewport.width - PANEL_MARGIN * 2)),
      height: Math.min(PANEL_HEIGHT, Math.max(320, viewport.height - PANEL_MARGIN * 2)),
    }),
    [viewport],
  );

  /* ------------------------------ shortcut ------------------------------ */

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key.toLowerCase() !== 'a') return;
      // Never hijack the keystroke while the user is typing.
      if (isTypingTarget(event.target)) return;
      event.preventDefault();
      if (open) onClose();
      else onRequestOpen();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, onRequestOpen, open]);

  // Escape closes the panel, but only while focus is inside it, so the
  // workspace's own modal handling is never taken over.
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const panel = panelRef.current;
      if (!panel || !event.target || !panel.contains(event.target as Node)) return;
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose, open]);

  /* ------------------------------ viewport ------------------------------ */

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => setViewport(readViewport());
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  // Whenever the viewport or the panel size changes, pull the panel back into
  // view instead of leaving it partly off-screen.
  useEffect(() => {
    setPosition(current => clampPosition(current, size, viewport));
  }, [size, viewport]);

  /* ------------------------------- focus -------------------------------- */

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;
    const previous = document.activeElement as HTMLElement | null;
    panel.focus();
    return () => previous?.focus?.();
  }, [open]);

  /* ------------------------------ dragging ------------------------------ */

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (sheet) return;
      // Ignore drags that start on an interactive control in the header.
      const target = event.target as HTMLElement;
      if (target.closest('button, input, select, textarea, a')) return;
      const panel = panelRef.current;
      if (!panel) return;
      const rect = panel.getBoundingClientRect();
      dragRef.current = {
        pointerId: event.pointerId,
        offsetX: event.clientX - rect.left,
        offsetY: event.clientY - rect.top,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
    },
    [sheet],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      setPosition(
        clampPosition(
          { x: event.clientX - drag.offsetX, y: event.clientY - drag.offsetY },
          size,
          viewport,
        ),
      );
    },
    [size, viewport],
  );

  const endDrag = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  /* ---------------------------- positioning ----------------------------- */

  const layerStyle: React.CSSProperties = sheet
    ? {}
    : { left: position.x, top: position.y, width: size.width, height: size.height };

  if (!open) return null;

  const activeEntry = activeOperation
    ? COMPUTER_OPERATIONS.find(operation => operation.id === activeOperation)
    : null;

  const handleOperation = (id: ComputerOperationId) => {
    const operation = COMPUTER_OPERATIONS.find(entry => entry.id === id);
    if (!operation?.available) {
      setAnnouncement(`${operation?.title ?? 'That operation'} is not available yet.`);
      return;
    }
    setActiveOperation(id);
  };

  return (
    <>
      {/* On phones the panel becomes a bottom sheet with a dismiss backdrop. */}
      {sheet && (
        <button
          type="button"
          aria-label="Close the Productivio Computer"
          onClick={onClose}
          className="fixed inset-0 z-[75] bg-overlay-scrim-strong/40"
          data-testid="computer-backdrop"
        />
      )}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal={false}
        aria-labelledby="computer-panel-title"
        tabIndex={-1}
        className={
          sheet
            ? 'fixed inset-x-0 bottom-0 z-[80] flex max-h-[86dvh] flex-col overflow-hidden rounded-t-2xl border border-border bg-card text-card-foreground shadow-2xl outline-none animate-pop'
            : 'fixed z-[80] flex flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl outline-none animate-pop'
        }
        style={layerStyle}
        data-testid="computer-panel"
        data-state={minimized ? 'minimized' : 'open'}
      >
        {/* Header is the drag handle. */}
        <div
          ref={headerRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className={`flex shrink-0 items-center gap-2 border-b border-border bg-secondary/60 px-3 py-2.5 ${sheet ? '' : 'cursor-grab active:cursor-grabbing'}`}
          data-testid="computer-panel-header"
        >
          {!sheet && <GripVertical size={14} className="shrink-0 text-muted-foreground/60" aria-hidden="true" />}
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
            <PanelTop size={14} strokeWidth={2.5} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="computer-panel-title" className="truncate font-display text-sm font-bold tracking-[-.03em]">
              Productivio Computer
            </h2>
            <p className="truncate font-mono-custom text-[9px] uppercase tracking-[.14em] text-muted-foreground">
              {minimized ? 'Minimized — your work is kept' : timeLabel()}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMinimized(value => !value)}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
            aria-label={minimized ? 'Restore the Computer' : 'Minimize the Computer'}
            aria-expanded={!minimized}
            data-testid="button-computer-minimize"
          >
            {minimized ? <Maximize2 size={14} /> : <Minus size={14} />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
            aria-label="Close the Computer"
            data-testid="button-computer-close"
          >
            <X size={14} />
          </button>
        </div>

        {minimized ? (
          // Minimized keeps a live summary rather than destroying the panel.
          <div className="flex items-center justify-between gap-3 px-3 py-2.5" data-testid="computer-minimized-body">
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Panel minimized. Reopen it to carry on — nothing has been discarded.
            </p>
            <button
              type="button"
              onClick={() => setMinimized(false)}
              className="shrink-0 rounded-lg bg-secondary px-2.5 py-1.5 text-[11px] font-bold text-foreground hover:bg-secondary/70"
              data-testid="button-computer-restore"
            >
              Restore
            </button>
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto">
            {activeEntry ? (
              activeEntry.id === 'FIND_SUITABLE_TIME' && snapshot ? (
                <FindTimeOperation
                  snapshot={snapshot}
                  onBack={() => setActiveOperation(null)}
                  onApply={(sessions, taskTitle) => {
                    const result = onApplySessions?.(sessions, taskTitle) ?? {
                      ok: false as const,
                      error: 'Saving is not connected right now, so nothing was added.',
                    };
                    setAnnouncement(
                      result.ok
                        ? `${sessions.length} ${sessions.length === 1 ? 'session' : 'sessions'} added to your calendar.`
                        : result.error,
                    );
                    return result;
                  }}
                  onUndo={onUndoLast}
                />
              ) : activeEntry.id === 'OPTIMIZE_WEEK' && snapshot ? (
                <OptimizeWeekOperation
                  snapshot={snapshot}
                  onBack={() => setActiveOperation(null)}
                  onApply={sessions => {
                    const titles: Record<string, string> = {};
                    for (const session of sessions) titles[session.taskId] = session.title;
                    const result = onApplyWeek?.(sessions, titles) ?? {
                      ok: false as const,
                      error: 'Saving is not connected right now, so nothing was added.',
                    };
                    setAnnouncement(
                      result.ok
                        ? `${sessions.length} ${sessions.length === 1 ? 'session' : 'sessions'} added to your calendar.`
                        : result.error,
                    );
                    return result;
                  }}
                  onUndo={onUndoLast}
                />
              ) : activeEntry.id === 'REORGANIZE_DAY' && snapshot ? (
                <ReorganizeDayOperation
                  snapshot={snapshot}
                  onBack={() => setActiveOperation(null)}
                  onApplyMoves={moves => {
                    const result = onApplyMoves?.(moves) ?? {
                      ok: false as const,
                      error: 'Saving is not connected right now, so nothing was moved.',
                    };
                    setAnnouncement(
                      result.ok ? `Moved ${moves.length} session${moves.length === 1 ? '' : 's'}.` : result.error,
                    );
                    return result;
                  }}
                  onUndo={onUndoLast}
                />
              ) : activeEntry.id === 'RESOLVE_CONFLICTS' && snapshot ? (
                <ResolveConflictsOperation
                  snapshot={snapshot}
                  onBack={() => setActiveOperation(null)}
                  onApplyMoves={moves => {
                    const result = onApplyMoves?.(moves) ?? {
                      ok: false as const,
                      error: 'Saving is not connected right now, so nothing was moved.',
                    };
                    setAnnouncement(
                      result.ok ? `Moved ${moves.length} session${moves.length === 1 ? '' : 's'}.` : result.error,
                    );
                    return result;
                  }}
                  onUndo={onUndoLast}
                />
              ) : activeEntry.id === 'ADD_TASK' && snapshot ? (
                <AddTaskOperation
                  snapshot={snapshot}
                  onBack={() => setActiveOperation(null)}
                  onApply={(draft, sessions) => {
                    const result = onCreateTask?.(draft, sessions) ?? {
                      ok: false as const,
                      error: 'Saving is not connected right now, so nothing was added.',
                    };
                    setAnnouncement(result.ok ? 'Task added.' : result.error);
                    return result;
                  }}
                />
              ) : activeEntry.id === 'PREFERENCES' ? (
                <PreferencesOperation
                  current={snapshot?.preferences}
                  onBack={() => setActiveOperation(null)}
                  onApply={changes => {
                    const result = onSavePreferences?.(changes) ?? {
                      ok: false as const,
                      error: 'Saving is not connected right now, so nothing changed.',
                    };
                    setAnnouncement(result.ok ? 'Preferences saved.' : result.error);
                    return result;
                  }}
                />
              ) : (
                // Every operation is ready, so the only reason to land here is
                // that the planner is not connected yet. Say that plainly rather
                // than showing a page that looks like a half-built feature.
                <div className="p-4" data-testid="computer-operation-unconnected">
                  <button
                    type="button"
                    onClick={() => setActiveOperation(null)}
                    className="mb-3 flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] font-bold text-muted-foreground hover:bg-secondary hover:text-foreground"
                    data-testid="button-computer-back"
                  >
                    <ChevronLeft size={13} />All operations
                  </button>
                  <h3 className="font-display text-lg font-bold tracking-[-.04em]">{activeEntry.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    This operation needs your planner to be open. Open Productivio in a workspace tab and try
                    again — nothing has been changed.
                  </p>
                </div>
              )
            ) : (
              <OperationMenu onSelect={handleOperation} />
            )}
          </div>
        )}

        <p className="border-t border-border px-3 py-2 text-[10px] text-muted-foreground" data-testid="computer-status">
          {announcement || 'Press Alt + A to open or close this panel.'}
        </p>
        <span className="sr-only" role="status" aria-live="polite">{announcement}</span>
      </div>
    </>
  );
}

function OperationMenu({ onSelect }: { onSelect: (id: ComputerOperationId) => void }) {
  return (
    <div className="space-y-1.5 p-2.5">
      {COMPUTER_OPERATIONS.map(operation => {
        const disabled = !operation.available;
        return (
          <button
            key={operation.id}
            type="button"
            onClick={() => onSelect(operation.id)}
            aria-disabled={disabled}
            data-testid={`computer-operation-${operation.id}`}
            className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors ${
              disabled
                ? 'cursor-not-allowed border-dashed border-border bg-secondary/25'
                : 'border-border bg-card hover:bg-secondary/70'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className={`text-xs font-bold ${disabled ? 'text-muted-foreground' : ''}`}>{operation.title}</span>
              <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 font-mono-custom text-[8px] font-bold uppercase tracking-[.1em] text-muted-foreground">
                {disabled ? 'Soon' : 'Ready'}
              </span>
            </div>
            <p className="mt-1 text-[10.5px] leading-relaxed text-muted-foreground">{operation.description}</p>
          </button>
        );
      })}
    </div>
  );
}

function timeLabel() {
  return new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}
