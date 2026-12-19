const { app, BrowserWindow, ipcMain, shell } = require('electron');
const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');

let mainWindow = null;
let localServer = null;
let localPort = 47831;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

function getConfigPath() {
  return path.join(app.getPath('userData'), 'dasman-config.json');
}

function readBundledDefaultServerUrl() {
  try {
    const bundledPath = path.join(__dirname, 'server-config.json');
    if (fs.existsSync(bundledPath)) {
      const raw = fs.readFileSync(bundledPath, 'utf8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.serverUrl === 'string' && /^https?:\/\//i.test(parsed.serverUrl.trim())) {
        return parsed.serverUrl.trim().replace(/\/+$/, '');
      }
    }
  } catch {
    // ignore invalid bundled config
  }
  return '';
}

function getServerUrl() {
  if (process.env.DASMAN_SERVER_URL && /^https?:\/\//i.test(process.env.DASMAN_SERVER_URL.trim())) {
    return process.env.DASMAN_SERVER_URL.trim().replace(/\/+$/, '');
  }
  try {
    const cfgPath = getConfigPath();
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (parsed && typeof parsed.serverUrl === 'string' && /^https?:\/\//i.test(parsed.serverUrl.trim())) {
        return parsed.serverUrl.trim().replace(/\/+$/, '');
      }
    }
  } catch {
    // ignore malformed user config
  }
  return readBundledDefaultServerUrl();
}

function saveServerUrl(rawUrl) {
  const cleaned = String(rawUrl || '').trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, error: 'Please enter a valid http:// or https:// server URL.' };
    }
  } catch {
    return { ok: false, error: 'Please enter a valid http:// or https:// server URL.' };
  }
  const cfgPath = getConfigPath();
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify({ serverUrl: cleaned }, null, 2), 'utf8');
  return { ok: true, serverUrl: cleaned };
}

function proxyApiRequest(req, res, remoteBase) {
  let targetUrl;
  try {
    targetUrl = new URL(req.url, remoteBase);
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'INVALID_SERVER_URL', message: 'Invalid DASMAN backend URL.' }));
    return;
  }

  const transport = targetUrl.protocol === 'https:' ? https : http;
  const headers = { ...req.headers, host: targetUrl.host };
  delete headers.origin;
  delete headers.referer;

  const proxyReq = transport.request(
    {
      protocol: targetUrl.protocol,
      hostname: targetUrl.hostname,
      port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
      path: `${targetUrl.pathname}${targetUrl.search}`,
      method: req.method,
      headers,
      timeout: 20000,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res, { end: true });
    }
  );

  proxyReq.on('timeout', () => {
    proxyReq.destroy(new Error('Request timed out'));
  });

  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          error: 'BACKEND_UNREACHABLE',
          message: `Cannot reach DASMAN backend at ${remoteBase} (${err.message}).`,
        })
      );
    }
  });

  req.pipe(proxyReq, { end: true });
}

function startLocalAppServer() {
  const distDir = path.resolve(__dirname, '..', 'dist');

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = String(req.url || '/');

      // Proxy /api/* requests to configured remote DASMAN server to avoid CORS & file:// issues
      if (reqUrl.startsWith('/api/')) {
        const remoteBase = getServerUrl();
        if (!remoteBase) {
          res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(
            JSON.stringify({
              error: 'SERVER_URL_NOT_CONFIGURED',
              message: 'No DASMAN backend server URL is configured for the desktop app.',
            })
          );
          return;
        }
        proxyApiRequest(req, res, remoteBase);
        return;
      }

      // Serve static files from dist/ with path traversal guard
      const urlPath = reqUrl.split('?')[0].split('#')[0];
      let relPath;
      try {
        relPath = decodeURIComponent(urlPath === '/' ? '/index.html' : urlPath);
      } catch {
        res.writeHead(400);
        res.end('Bad Request');
        return;
      }
      if (relPath.startsWith('/')) relPath = relPath.slice(1);
      let filePath = path.resolve(distDir, relPath);

      if (!filePath.startsWith(distDir + path.sep) && filePath !== distDir) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        // SPA fallback
        filePath = path.join(distDir, 'index.html');
      }

      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
      });
      fs.createReadStream(filePath).pipe(res);
    });

    const tryListen = (port) => {
      server.once('error', (err) => {
        if (err && err.code === 'EADDRINUSE' && port !== 0) {
          tryListen(0);
        } else {
          reject(err);
        }
      });
      server.listen(port, '127.0.0.1', () => {
        const addr = server.address();
        localPort = typeof addr === 'object' && addr ? addr.port : port;
        localServer = server;
        resolve(`http://localhost:${localPort}/`);
      });
    };

    tryListen(47831);
  });
}

function isAllowedAuthPopup(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'accounts.google.com' ||
      host === 'apis.google.com' ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.firebaseapp.com') ||
      host.endsWith('.web.app') ||
      host.endsWith('.google.com')
    );
  } catch {
    return false;
  }
}

async function createWindow() {
  const iconPath = path.join(__dirname, 'icon.ico');
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 940,
    minHeight: 620,
    backgroundColor: '#0E0F12',
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    title: 'DASMAN',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Allow Firebase Google OAuth popup windows inside Electron; open other links externally
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedAuthPopup(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          parent: mainWindow,
          modal: false,
          backgroundColor: '#0E0F12',
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
          },
        },
      };
    }
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.DASMAN_DESKTOP_URL;
  if (devUrl && /^https?:\/\//i.test(devUrl)) {
    await mainWindow.loadURL(devUrl);
  } else {
    const localUrl = await startLocalAppServer();
    await mainWindow.loadURL(localUrl);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.on('config:get-server-url-sync', (event) => {
  event.returnValue = getServerUrl();
});

ipcMain.handle('config:set-server-url', (_event, rawUrl) => saveServerUrl(rawUrl));
ipcMain.on('window:minimize', () => mainWindow?.minimize());
ipcMain.on('window:maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('window:close', () => mainWindow?.close());

app.whenReady().then(() => {
  createWindow().catch((err) => {
    console.error('Failed to initialize DASMAN window:', err);
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (localServer) {
    localServer.close();
    localServer = null;
  }
  if (process.platform !== 'darwin') app.quit();
});
