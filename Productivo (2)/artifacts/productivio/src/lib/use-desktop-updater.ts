import { useCallback, useEffect, useState } from 'react';

export type DesktopUpdateStatus = {
  state:
    | 'idle'
    | 'checking'
    | 'current'
    | 'available'
    | 'downloading'
    | 'downloaded'
    | 'error'
    | 'unsupported';
  version?: string;
  percent?: number;
};

type DesktopUpdateCapabilities = {
  supported: boolean;
  platform: string;
};

type DesktopBridge = {
  getVersion: () => Promise<string>;
  getCapabilities: () => Promise<DesktopUpdateCapabilities>;
  getUpdateState: () => Promise<DesktopUpdateStatus>;
  checkForUpdates: () => Promise<void>;
  installUpdate: () => void;
  onUpdateStatus: (callback: (state: DesktopUpdateStatus) => void) => () => void;
};

declare global {
  interface Window {
    productivioDesktop?: DesktopBridge;
  }
}

export type DesktopUpdater = {
  version: string;
  supported: boolean;
  status: DesktopUpdateStatus;
  checkForUpdates: () => Promise<void>;
  installUpdate: () => void;
};

export function useDesktopUpdater(): DesktopUpdater {
  const bridge = typeof window === 'undefined' ? undefined : window.productivioDesktop;
  const [version, setVersion] = useState('');
  const [supported, setSupported] = useState(false);
  const [status, setStatus] = useState<DesktopUpdateStatus>({ state: 'idle' });

  useEffect(() => {
    if (!bridge) return;
    let active = true;
    let receivedEvent = false;
    const unsubscribe = bridge.onUpdateStatus(nextStatus => {
      receivedEvent = true;
      setStatus(nextStatus);
    });

    void Promise.all([
      bridge.getVersion(),
      bridge.getCapabilities(),
      bridge.getUpdateState(),
    ]).then(([appVersion, capabilities, currentStatus]) => {
      if (!active) return;
      setVersion(appVersion);
      setSupported(capabilities.supported);
      if (!receivedEvent) setStatus(currentStatus);
    }).catch(error => {
      console.error('Could not read desktop update status.', error);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [bridge]);

  const checkForUpdates = useCallback(async () => {
    if (bridge && supported) await bridge.checkForUpdates();
  }, [bridge, supported]);

  const installUpdate = useCallback(() => {
    if (bridge && supported && status.state === 'downloaded') {
      bridge.installUpdate();
    }
  }, [bridge, status.state, supported]);

  return { version, supported, status, checkForUpdates, installUpdate };
}
