import { useCallback, useEffect, useRef, useState } from 'react';
import { BASE_URL } from '@/lib/api-base';
import type { PlannerData } from '@/lib/planner-types';

export type PlannerSyncStatus = 'disabled' | 'syncing' | 'synced' | 'error';
export type PlannerSyncResult = {
  status: PlannerSyncStatus;
  retry: () => Promise<void>;
};

type ServerPlannerResponse = {
  exists: boolean;
  revision: number;
  planner: PlannerData;
};

const isEmptyPlanner = (planner: PlannerData) =>
  planner.tasks.length === 0 && planner.events.length === 0 && planner.projects.length === 0;

/**
 * Keeps the browser planner and the server copy in step for signed-in students.
 *
 * Rules, in order:
 * - Nothing happens for guests: guest planners stay entirely in the browser.
 * - If the server has no planner yet, the browser planner is uploaded once.
 * - If this browser has no planner yet (a new device), the server copy is
 *   adopted instead of overwriting it with an empty planner.
 * - Otherwise the browser remains the editing surface and pushes changes up.
 *
 * The browser stays usable when the API is unreachable; sync simply pauses.
 */
export function useServerPlannerSync({
  userId,
  enabled,
  planner,
  replacePlanner,
  getToken,
  onSynced,
}: {
  userId: string;
  enabled: boolean;
  planner: PlannerData;
  replacePlanner: (data: PlannerData) => void;
  getToken: () => Promise<string | null>;
  onSynced?: () => void;
}): PlannerSyncResult {
  const readyRef = useRef(false);
  const skipPushRef = useRef(false);
  const revisionRef = useRef(0);
  const plannerRef = useRef(planner);
  const getTokenRef = useRef(getToken);
  const replacePlannerRef = useRef(replacePlanner);
  const onSyncedRef = useRef(onSynced);
  const [status, setStatus] = useState<PlannerSyncStatus>(enabled ? 'syncing' : 'disabled');
  plannerRef.current = planner;
  getTokenRef.current = getToken;
  replacePlannerRef.current = replacePlanner;
  onSyncedRef.current = onSynced;

  const authHeaders = useCallback(async (json = false) => {
    const token = await getTokenRef.current();
    if (!token) throw new Error('Clerk did not provide an API session token.');
    return {
      Authorization: `Bearer ${token}`,
      ...(json ? { 'Content-Type': 'application/json' } : {}),
    };
  }, []);

  const applyServerCopy = useCallback(
    (next: PlannerData) => {
      skipPushRef.current = true;
      replacePlannerRef.current(next);
      onSyncedRef.current?.();
    },
    [],
  );

  const adoptOrSeed = useCallback(async () => {
    if (!enabled) return;
    readyRef.current = false;
    setStatus('syncing');
    try {
      const response = await fetch(`${BASE_URL}/api/planner`, {
        headers: await authHeaders(),
        credentials: 'omit',
      });
      if (!response.ok) throw new Error(`Planner sync request failed (${response.status}).`);
      const body = await response.json() as ServerPlannerResponse;
      revisionRef.current = body.revision;

      if (body.exists && isEmptyPlanner(plannerRef.current)) {
        applyServerCopy(body.planner);
      } else {
        const saveResponse = await fetch(`${BASE_URL}/api/planner`, {
          method: 'PUT',
          credentials: 'omit',
          headers: await authHeaders(true),
          body: JSON.stringify({ planner: plannerRef.current }),
        });
        if (!saveResponse.ok) {
          throw new Error(`Planner sync save failed (${saveResponse.status}).`);
        }
        const saved = await saveResponse.json() as { revision?: number };
        if (typeof saved.revision === 'number') revisionRef.current = saved.revision;
      }
      readyRef.current = true;
      setStatus('synced');
    } catch (error) {
      console.error('Planner sync failed; changes remain on this device.', error);
      setStatus('error');
    }
  }, [applyServerCopy, authHeaders, enabled]);

  useEffect(() => {
    readyRef.current = false;
    revisionRef.current = 0;
    if (!enabled) {
      setStatus('disabled');
      return;
    }
    void adoptOrSeed();
  }, [enabled, userId, adoptOrSeed]);

  useEffect(() => {
    if (!enabled || !readyRef.current) return;
    if (skipPushRef.current) {
      skipPushRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const response = await fetch(`${BASE_URL}/api/planner`, {
            method: 'PUT',
            credentials: 'omit',
            headers: await authHeaders(true),
            body: JSON.stringify({ planner }),
          });
          if (!response.ok) throw new Error(`Planner sync save failed (${response.status}).`);
          const body = await response.json() as { revision?: number };
          if (typeof body.revision === 'number') revisionRef.current = body.revision;
          setStatus('synced');
        } catch (error) {
          console.error('Planner sync failed; changes remain on this device.', error);
          setStatus('error');
        }
      })();
    }, 800);
    return () => window.clearTimeout(timer);
  }, [authHeaders, enabled, planner]);

  return { status, retry: adoptOrSeed };
}
