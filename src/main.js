const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { CharacterStore } = require('./server/character-store');
const { CodexClient } = require('./server/codex-client');
const { ConversationService } = require('./server/conversation-service');
const { DevelopmentDiagnostics } = require('./server/diagnostics');
const { ChapterRepository } = require('./server/chapter-repository');
const { NarrativeStudio } = require('./server/narrative-studio');

let window;
let store;
let codex;
let conversation;
let studio;
let studioWindow;

function createWindow(development) {
  window = new BrowserWindow({
    width: 1200, height: 820, minWidth: 880, minHeight: 620,
    backgroundColor: '#111111', titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: development ? ['--candy-development'] : [],
    },
  });
  window.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function openStudioWindow() {
  if (studioWindow && !studioWindow.isDestroyed()) { studioWindow.focus(); return; }
  studioWindow = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 700,
    backgroundColor: '#151515', title: 'Atelier narratif — Candy',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, additionalArguments: ['--candy-development', '--candy-studio'] },
  });
  studioWindow.loadFile(path.join(__dirname, 'renderer', 'studio.html'));
  studioWindow.on('closed', () => { studioWindow = null; });
}

function sanitizeProfileInput(profile) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) throw new Error('Profil invalide.');
  const allowed = ['name', 'occupation', 'traits', 'location', 'time', 'outfit', 'mood'];
  if (Object.keys(profile).some((key) => !allowed.includes(key))) throw new Error('Champ de profil non autorisé.');
  return profile;
}

app.whenReady().then(() => {
  const development = !app.isPackaged || process.env.CANDY_DEV_DIAGNOSTICS === '1';
  if (development) process.env.CANDY_DEV_DIAGNOSTICS = '1';
  const dataDir = app.getPath('userData');
  const runtimeDir = path.join(dataDir, 'isolated-runtime');
  fs.mkdirSync(runtimeDir, { recursive: true });
  store = new CharacterStore(path.join(dataDir, 'candy-state.json'));
  codex = new CodexClient({ cwd: runtimeDir });
  const diagnostics = new DevelopmentDiagnostics({ enabled: development });
  const chapterRepository = new ChapterRepository();
  conversation = new ConversationService({ store, gateway: codex, diagnostics, chapterRepository });
  if (development) studio = new NarrativeStudio({ dataDir, chapterRepository, store, codex });

  ipcMain.handle('character:read', () => store.read());
  ipcMain.handle('character:profile:update', (_event, profile) => store.updateProfile(sanitizeProfileInput(profile)));
  ipcMain.handle('chat:status', () => codex.status());
  ipcMain.handle('chat:send', (event, text) => conversation.send(text, (payload) => event.sender.send('chat:event', payload)));
  ipcMain.handle('narrative:read', () => conversation.readNarrative());
  ipcMain.handle('narrative:start', () => conversation.startChapter());
  ipcMain.handle('narrative:restart', () => conversation.restartChapter());
  ipcMain.handle('narrative:choose', (_event, choiceId) => conversation.chooseNarrative(choiceId));
  ipcMain.handle('narrative:act:retry', () => conversation.retryNarrativeAct());
  ipcMain.handle('narrative:continue', () => conversation.continueFreeChat());
  ipcMain.handle('narrative:adult:confirm', () => conversation.confirmAdultAccess());
  ipcMain.handle('narrative:adult:revoke', () => conversation.revokeAdultAccess());
  ipcMain.handle('narrative:quit', () => conversation.quitChapter());
  if (development) {
    ipcMain.handle('development:diagnostics:read', () => diagnostics.read());
    ipcMain.handle('development:studio:open', () => { openStudioWindow(); return true; });
    ipcMain.handle('development:studio:read', (_event, chapterId) => studio.read(chapterId));
    ipcMain.handle('development:studio:save', (_event, chapterId, graph) => studio.save(chapterId, graph));
    ipcMain.handle('development:studio:analyze', (_event, graph) => studio.analyze(graph));
    ipcMain.handle('development:studio:publish', (_event, chapterId, options) => studio.publish(chapterId, options));
    ipcMain.handle('development:studio:assist', (_event, payload) => studio.assist(payload));
  }

  createWindow(development);
  codex.connect().then(() => window?.webContents.send('chat:event', { type: 'status', state: 'connected' }))
    .catch((error) => window?.webContents.send('chat:event', { type: 'status', state: 'error', message: error.message }));
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => codex?.close());
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(!app.isPackaged); });
