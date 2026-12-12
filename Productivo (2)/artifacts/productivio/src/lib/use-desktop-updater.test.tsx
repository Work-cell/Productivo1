/** @vitest-environment jsdom */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDesktopUpdater } from './use-desktop-updater';

afterEach(() => {
  cleanup();
  delete window.productivioDesktop;
});

describe('useDesktopUpdater', () => {
  it('exposes downloaded Windows updates and installs only on request', async () => {
    const installUpdate = vi.fn();
    window.productivioDesktop = {
      getVersion: async () => '1.0.5',
      getCapabilities: async () => ({ supported: true, platform: 'win32' }),
      getUpdateState: async () => ({ state: 'downloaded', version: '1.0.6' }),
      checkForUpdates: async () => {},
      installUpdate,
      onUpdateStatus: () => () => {},
    };

    const { result } = renderHook(() => useDesktopUpdater());

    await waitFor(() => expect(result.current.status.state).toBe('downloaded'));
    expect(result.current.version).toBe('1.0.5');
    expect(result.current.supported).toBe(true);

    act(() => result.current.installUpdate());
    expect(installUpdate).toHaveBeenCalledOnce();
  });
});
