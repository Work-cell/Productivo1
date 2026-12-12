const { app, BrowserWindow, ipcMain, net, protocol, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
let updateCheckInterval;
let updateState = { state: 'idle' };

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'productivio',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      allowServiceWorkers: true,
      codeCache: true,
    },
  },
]);

const webRoot = path.resolve(__dirname, '..', 'dist', 'public');
const indexFile = path.join(webRoot, 'index.html');

function supportsAutoUpdates() {
  return app.isPackaged && process.platform === 'win32';
}

function publishUpdateState(nextState) {
  updateState = nextState;
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send('productivio:updates:status', updateState);
    }
  }
}

function reportUpdateError(error) {
  console.error('Productivio update check failed:', error);
  publishUpdateState({ state: 'error' });
}

async function checkForUpdates() {
  if (!supportsAutoUpdates()) {
    publishUpdateState({ state: 'unsupported' });
    return;
  }

  publishUpdateState({ state: 'checking' });
  try {
    await autoUpdater.checkForUpdates();
  } catch (error) {
    reportUpdateError(error);
  }
}

ipcMain.handle('productivio:app:get-version', () => app.getVersion());
ipcMain.handle('productivio:updates:get-capabilities', () => ({
  supported: supportsAutoUpdates(),
  platform: process.platform,
}));
ipcMain.handle('productivio:updates:get-state', () => updateState);
ipcMain.handle('productivio:updates:check', checkForUpdates);
ipcMain.on('productivio:updates:install', () => {
  if (supportsAutoUpdates() && updateState.state === 'downloaded') {
    autoUpdater.quitAndInstall();
  }
});

function isAppUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'productivio:' && url.hostname === 'app';
  } catch {
    return false;
  }
}

async function createWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 850,
    minWidth: 375,
    minHeight: 600,
    title: 'Productivio',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  window.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
  });

  await window.loadURL('productivio://app/');
}

app.whenReady().then(async () => {
  protocol.handle('productivio', async request => {
    const url = new URL(request.url);
    if (url.hostname !== 'app') return new Response('Not found', { status: 404 });

    let decodedPath;
    try {
      decodedPath = decodeURIComponent(url.pathname);
    } catch {
      return new Response('Not found', { status: 404 });
    }

    const requestedFile = path.resolve(webRoot, `.${decodedPath}`);
    if (requestedFile !== webRoot && !requestedFile.startsWith(`${webRoot}${path.sep}`)) {
      return new Response('Not found', { status: 404 });
    }

    let fileToServe = requestedFile;
    try {
      const fileInfo = await fs.stat(fileToServe);
      if (!fileInfo.isFile()) fileToServe = indexFile;
    } catch {
      fileToServe = indexFile;
    }

    return net.fetch(pathToFileURL(fileToServe).href);
  });

  await createWindow();
  if (supportsAutoUpdates()) {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowPrerelease = false;
    autoUpdater.on('checking-for-update', () => publishUpdateState({ state: 'checking' }));
    autoUpdater.on('update-available', info => {
      publishUpdateState({ state: 'available', version: info.version });
    });
    autoUpdater.on('update-not-available', info => {
      publishUpdateState({ state: 'current', version: info.version });
    });
    autoUpdater.on('download-progress', progress => {
      publishUpdateState({
        state: 'downloading',
        percent: Math.round(progress.percent),
      });
    });
    autoUpdater.on('update-downloaded', info => {
      publishUpdateState({ state: 'downloaded', version: info.version });
    });
    autoUpdater.on('error', reportUpdateError);

    void checkForUpdates();
    updateCheckInterval = setInterval(() => void checkForUpdates(), UPDATE_CHECK_INTERVAL_MS);
  } else {
    publishUpdateState({ state: 'unsupported' });
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});

app.on('will-quit', () => {
  if (updateCheckInterval) clearInterval(updateCheckInterval);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
