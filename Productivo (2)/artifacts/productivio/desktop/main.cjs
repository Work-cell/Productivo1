const { app, BrowserWindow, net, protocol, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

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
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
