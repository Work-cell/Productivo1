import { useState } from 'react';
import { CalendarRange, ChevronLeft, TriangleAlert } from 'lucide-react';
import { OptimizeWeekOperation } from '@/components/computer/OptimizeWeekOperation';
import { ResolveConflictsOperation } from '@/components/computer/ResolveConflictsOperation';
import type { PlannerSnapshot } from '@/lib/computer/commands/find-time';
import type { ProposedSession } from '@/lib/computer/types';

type ScheduleAction = 'week' | 'conflicts';

export function ImproveScheduleOperation({
  snapshot,
  onBack,
  onApplyWeek,
  onApplyMoves,
  onUndo,
}: {
  snapshot: PlannerSnapshot;
  onBack: () => void;
  onApplyWeek: (sessions: ProposedSession[], titles: Record<string, string>) => {
    ok: true;
    addedEventIds: string[];
  } | {
    ok: false;
    error: string;
  };
  onApplyMoves: (
    moves: Array<{ eventId: string; to: { date: string; startMinutes: number; endMinutes: number } }>,
  ) => { ok: true; addedEventIds: string[] } | { ok: false; error: string };
  onUndo?: () => { ok: true } | { ok: false; error: string };
}) {
  const [action, setAction] = useState<ScheduleAction | null>(null);

  if (action === 'week') {
    return (
      <OptimizeWeekOperation
        snapshot={snapshot}
        onBack={() => setAction(null)}
        backLabel="Schedule tools"
        onApply={sessions => {
          const titles: Record<string, string> = {};
          for (const session of sessions) titles[session.taskId] = session.title;
          return onApplyWeek(sessions, titles);
        }}
        onUndo={onUndo}
      />
    );
  }

  if (action === 'conflicts') {
    return (
      <ResolveConflictsOperation
        snapshot={snapshot}
        onBack={() => setAction(null)}
        backLabel="Schedule tools"
        onApplyMoves={onApplyMoves}
        onUndo={onUndo}
      />
    );
  }

  return (
    <div className="p-3.5" data-testid="improve-schedule-operation">
      <button
        type="button"
        onClick={onBack}
        className="mb-3 flex items-center gap-1 rounded-lg px-1.5 py-1 text-[11px] font-bold text-muted-foreground hover:bg-secondary hover:text-foreground"
        data-testid="button-improve-schedule-back"
      >
        <ChevronLeft size={13} />All operations
      </button>
      <h3 className="font-display text-base font-bold tracking-[-.03em]">Improve my schedule</h3>
      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
        Plan unscheduled tasks for the week or safely move sessions that conflict with your commitments.
      </p>
      <div className="mt-3 space-y-2">
        <button
          type="button"
          onClick={() => setAction('week')}
          className="flex w-full items-start gap-2.5 rounded-xl border border-border bg-card p-3 text-left transition-colors hover:bg-secondary/70"
          data-testid="button-schedule-plan-week"
        >
          <CalendarRange size={16} className="mt-0.5 shrink-0 text-primary" />
          <span>
            <span className="block text-xs font-bold">Plan this week</span>
            <span className="mt-0.5 block text-[10px] leading-relaxed text-muted-foreground">
              Find room for tasks that have a time estimate.
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => setAction('conflicts')}
          className="flex w-full items-start gap-2.5 rounded-xl border border-border bg-card p-3 text-left transition-colors hover:bg-secondary/70"
          data-testid="button-schedule-fix-conflicts"
        >
          <TriangleAlert size={16} className="mt-0.5 shrink-0 text-tone-warn-text" />
          <span>
            <span className="block text-xs font-bold">Fix schedule conflicts</span>
            <span className="mt-0.5 block text-[10px] leading-relaxed text-muted-foreground">
              Find overlaps and preview safe moves before applying them.
            </span>
          </span>
        </button>
      </div>
    </div>
  );
}
