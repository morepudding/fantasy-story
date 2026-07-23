const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CharacterStore } = require('../src/server/character-store');
const { ConversationService } = require('../src/server/conversation-service');
const { ChapterRepository } = require('../src/server/chapter-repository');
const { DevelopmentDiagnostics } = require('../src/server/diagnostics');
const { NarrativeStudio } = require('../src/server/narrative-studio');

const outputDir = path.join(__dirname, '..', 'artifacts', 'qa');
const temporaryData = fs.mkdtempSync(path.join(os.tmpdir(), 'candy-visual-qa-'));
fs.mkdirSync(outputDir, { recursive: true });

app.whenReady().then(async () => {
  const store = new CharacterStore(path.join(temporaryData, 'state.json'));
  const repo = new ChapterRepository();
  const diagnostics = new DevelopmentDiagnostics({ enabled: true });
  const service = new ConversationService({ store, gateway: { status: () => ({ connected: true }) }, diagnostics, chapterRepository: repo });
  service.confirmAdultAccess(); service.startChapter();
  const studio = new NarrativeStudio({ dataDir: temporaryData, chapterRepository: repo, store, codex: {} });
  ipcMain.handle('character:read', () => store.read());
  ipcMain.handle('chat:status', () => ({ connected: true }));
  ipcMain.handle('narrative:read', () => service.readNarrative());
  ipcMain.handle('development:diagnostics:read', () => diagnostics.read());
  ipcMain.handle('development:studio:open', () => true);
  ipcMain.handle('development:studio:read', (_event, chapterId) => studio.read(chapterId));
  ipcMain.handle('development:studio:save', (_event, chapterId, graph) => studio.save(chapterId, graph));
  ipcMain.handle('development:studio:analyze', (_event, graph) => studio.analyze(graph));
  ipcMain.handle('development:studio:publish', (_event, chapterId, options) => studio.publish(chapterId, options));
  ipcMain.handle('development:studio:assist', () => Promise.reject(new Error('Assistant désactivé pendant la capture.')));

  const player = new BrowserWindow({ width: 1200, height: 820, show: false, titleBarStyle: 'hiddenInset', webPreferences: { preload: path.join(__dirname, '..', 'src', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, additionalArguments: ['--candy-development'] } });
  await player.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'index.html'));
  await freezeAnimations(player);
  await delay(900); fs.writeFileSync(path.join(outputDir, 'player-1200x820.png'), (await player.capturePage()).toPNG());
  for (const choice of ['a1-comply', 'a1-show-booking', 'a1-give-control']) service.chooseNarrative(choice);
  await reloadWindow(player); await freezeAnimations(player); await delay(700); fs.writeFileSync(path.join(outputDir, 'player-visual-bookings-1200x820.png'), (await player.capturePage()).toPNG());
  service.restartChapter(); service.chooseNarrative('a1-leave'); service.chooseNarrative('leave-anyway');
  await reloadWindow(player); await freezeAnimations(player); await delay(700); fs.writeFileSync(path.join(outputDir, 'player-visual-storm-failure-1200x820.png'), (await player.capturePage()).toPNG());
  service.restartChapter();
  for (const choice of ['a1-comply','a1-show-booking','a1-give-control','a2-compare','a2-call-owner','a2-share-decision']) service.chooseNarrative(choice);
  await reloadWindow(player); await freezeAnimations(player); await delay(500); fs.writeFileSync(path.join(outputDir, 'player-visual-act-3-1200x820.png'), (await player.capturePage()).toPNG());
  for (const choice of ['a3-take-sofa','a3-mutual-rules']) service.chooseNarrative(choice);
  await reloadWindow(player); await freezeAnimations(player); await delay(500); fs.writeFileSync(path.join(outputDir, 'player-visual-act-4-1200x820.png'), (await player.capturePage()).toPNG());
  for (const choice of ['a4-offer-drink','a4-answer-honestly','a4-listen-silence']) service.chooseNarrative(choice);
  await reloadWindow(player); await freezeAnimations(player); await delay(500); fs.writeFileSync(path.join(outputDir, 'player-visual-act-5-1200x820.png'), (await player.capturePage()).toPNG());
  for (const choice of ['a5-stabilize','a5-safe-return']) service.chooseNarrative(choice);
  await reloadWindow(player); await freezeAnimations(player); await delay(500); fs.writeFileSync(path.join(outputDir, 'player-visual-success-1200x820.png'), (await player.capturePage()).toPNG());
  service.restartChapter(); player.setSize(760, 900);
  await reloadWindow(player); await freezeAnimations(player); await delay(500); fs.writeFileSync(path.join(outputDir, 'player-visual-narrow-760x900.png'), (await player.capturePage()).toPNG());

  const workshop = new BrowserWindow({ width: 1440, height: 900, show: false, webPreferences: { preload: path.join(__dirname, '..', 'src', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, additionalArguments: ['--candy-development', '--candy-studio'] } });
  await workshop.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'studio.html'));
  await delay(1200); fs.writeFileSync(path.join(outputDir, 'studio-1440x900.png'), (await workshop.capturePage()).toPNG());
  await workshop.webContents.executeJavaScript("document.querySelector('[data-view=play]').click();");
  await delay(250); fs.writeFileSync(path.join(outputDir, 'studio-playtest-1440x900.png'), (await workshop.capturePage()).toPNG()); workshop.destroy(); player.destroy();
  console.log(outputDir); app.quit();
}).catch((error) => { console.error(error); app.exit(1); });

function delay(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function reloadWindow(window) { return new Promise((resolve) => { window.webContents.once('did-finish-load', resolve); window.reload(); }); }
async function freezeAnimations(window) {
  await window.webContents.insertCSS('*{animation:none!important;transition:none!important}.message{opacity:1!important;transform:none!important}');
  await window.webContents.executeJavaScript("document.getAnimations().forEach((animation) => { try { animation.finish(); } catch {} }); document.body.offsetHeight;");
}
