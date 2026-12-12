/** @vitest-environment jsdom */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useServerPlannerSync } from './use-server-planner-sync';
import type { PlannerData } from './planner-types';

const emptyPlanner: PlannerData = {
  tasks: [],
  events: [],
  projects: [],
  preferences: { focusMode: false, weekStart: 'monday', compactRows: false },
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useServerPlannerSync', () => {
  it('does not upload local data after the initial server read fails', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const replacePlanner = vi.fn();
    const getToken = vi.fn().mockResolvedValue('clerk-session-token');
    const localPlanner = {
      ...emptyPlanner,
      tasks: [{
        id: 'local-task',
        title: 'Keep local task',
        dueDate: '',
        category: '',
        priority: 'medium' as const,
        completed: false,
      }],
    };

    const { result, rerender } = renderHook(
      ({ planner }: { planner: PlannerData }) => useServerPlannerSync({
        userId: 'user-1',
        enabled: true,
        planner,
        replacePlanner,
        getToken,
      }),
      { initialProps: { planner: emptyPlanner } },
    );

    await waitFor(() => expect(result.current.status).toBe('error'));
    rerender({ planner: localPlanner });
    await act(async () => {});

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      headers: { Authorization: 'Bearer clerk-session-token' },
    });
    expect(replacePlanner).not.toHaveBeenCalled();
  });

  it('adopts an existing account planner on an empty device', async () => {
    const accountPlanner = {
      ...emptyPlanner,
      tasks: [{
        id: 'account-task',
        title: 'Existing task',
        dueDate: '',
        category: '',
        priority: 'high' as const,
        completed: false,
      }],
    };
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      exists: true,
      revision: 4,
      planner: accountPlanner,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);

    const replacePlanner = vi.fn();
    const { result } = renderHook(() => useServerPlannerSync({
      userId: 'user-1',
      enabled: true,
      planner: emptyPlanner,
      replacePlanner,
      getToken: async () => 'clerk-session-token',
    }));

    await waitFor(() => expect(result.current.status).toBe('synced'));
    expect(replacePlanner).toHaveBeenCalledWith(accountPlanner);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      headers: { Authorization: 'Bearer clerk-session-token' },
    });
  });

  it('can retry the initial read after a temporary API failure', async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error('API unavailable'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ exists: true, revision: 1, planner: emptyPlanner }),
      });
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() => useServerPlannerSync({
      userId: 'user-1',
      enabled: true,
      planner: emptyPlanner,
      replacePlanner: vi.fn(),
      getToken: async () => 'clerk-session-token',
    }));

    await waitFor(() => expect(result.current.status).toBe('error'));
    await act(async () => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe('synced'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
