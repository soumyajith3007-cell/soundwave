const { app, BrowserWindow, ipcMain, shell } = require('electron');
const { spawn } = require('node:child_process');
const { join } = require('node:path');
const { createInterface } = require('node:readline');

app.setName('Soundwave');
app.setAppUserModelId('com.soundwave.mixer');

let engine;
let nextId = 0;
const requests = new Map();

function stopEngine(child, error) {
  if (engine !== child) return;
  engine = undefined;
  for (const request of requests.values()) {
    clearTimeout(request.timeout);
    request.reject(error);
  }
  requests.clear();
}

function getEngine() {
  if (engine) return engine;
  const resources = app.isPackaged ? process.resourcesPath : app.getAppPath();
  const child = spawn(join(resources, 'engine-bin', 'Soundwave.Engine.exe'), [], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  engine = child;
  child.on('error', () => stopEngine(child, new Error(app.isPackaged
    ? 'The bundled audio engine could not start. Try reinstalling Soundwave.'
    : 'The audio engine could not start. Run npm run build first.')));
  child.stdin.on('error', (error) => stopEngine(child, error));
  child.on('exit', () => stopEngine(child, new Error('The audio engine closed unexpectedly.')));
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    let reply;
    try {
      reply = JSON.parse(line);
    } catch {
      return;
    }
    const request = requests.get(reply.id);
    if (!request) return;
    requests.delete(reply.id);
    clearTimeout(request.timeout);
    if (reply.error) request.reject(new Error(reply.error));
    else request.resolve(reply.result);
  });
  return child;
}

function requestAudio(command, outputs) {
  const child = getEngine();
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      stopEngine(child, new Error('The audio engine did not respond. Start again to reconnect.'));
      child.kill();
    }, 7000);
    requests.set(id, { resolve, reject, timeout });
    child.stdin.write(`${JSON.stringify({ id, command, outputs })}\n`);
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(() => {
    const window = new BrowserWindow({
      width: 1120,
      height: 790,
      minWidth: 690,
      minHeight: 560,
      backgroundColor: '#100e16',
      autoHideMenuBar: true,
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#100e16', symbolColor: '#efe8f1', height: 56 },
      webPreferences: { preload: join(__dirname, 'preload.cjs'), sandbox: true },
    });
    app.on('second-instance', () => {
      if (window.isMinimized()) window.restore();
      window.focus();
    });
    ipcMain.handle('audio', (event, command, outputs) => {
      if (event.sender !== window.webContents || !['status', 'start', 'stop', 'configure'].includes(command)) {
        throw new Error('Unsupported audio command.');
      }
      return requestAudio(command, outputs);
    });
    ipcMain.handle('sound-settings', (event) => {
      if (event.sender === window.webContents) return shell.openExternal('ms-settings:sound');
    });
    ipcMain.handle('bluetooth-settings', (event) => {
      if (event.sender === window.webContents) return shell.openExternal('ms-settings:bluetooth');
    });
    ipcMain.handle('virtual-device-setup', (event) => {
      if (event.sender === window.webContents) return shell.openExternal('https://vb-audio.com/Cable/');
    });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.loadFile(join(app.getAppPath(), 'dist', 'index.html'));
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => engine?.stdin.end());
}
