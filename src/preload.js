const { contextBridge, ipcRenderer } = require('electron');

const development = process.argv.includes('--candy-development');
const api = Object.freeze({
  readCharacter: () => ipcRenderer.invoke('character:read'),
  updateCharacterProfile: (profile) => ipcRenderer.invoke('character:profile:update', profile),
  status: () => ipcRenderer.invoke('chat:status'),
  send: (text) => ipcRenderer.invoke('chat:send', text),
  readNarrative: () => ipcRenderer.invoke('narrative:read'),
  startChapter: () => ipcRenderer.invoke('narrative:start'),
  restartChapter: () => ipcRenderer.invoke('narrative:restart'),
  chooseNarrative: (choiceId) => ipcRenderer.invoke('narrative:choose', choiceId),
  retryNarrativeAct: () => ipcRenderer.invoke('narrative:act:retry'),
  continueFreeChat: () => ipcRenderer.invoke('narrative:continue'),
  confirmAdultAccess: () => ipcRenderer.invoke('narrative:adult:confirm'),
  revokeAdultAccess: () => ipcRenderer.invoke('narrative:adult:revoke'),
  quitChapter: () => ipcRenderer.invoke('narrative:quit'),
  onEvent: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('chat:event', listener);
    return () => ipcRenderer.removeListener('chat:event', listener);
  },
  ...(development ? {
    readDiagnostics: () => ipcRenderer.invoke('development:diagnostics:read'),
    openNarrativeStudio: () => ipcRenderer.invoke('development:studio:open'),
  } : {}),
});

contextBridge.exposeInMainWorld('candy', api);
if (development && process.argv.includes('--candy-studio')) contextBridge.exposeInMainWorld('candyStudio', Object.freeze({
  read: (chapterId) => ipcRenderer.invoke('development:studio:read', chapterId),
  save: (chapterId, graph) => ipcRenderer.invoke('development:studio:save', chapterId, graph),
  analyze: (graph) => ipcRenderer.invoke('development:studio:analyze', graph),
  publish: (chapterId, options) => ipcRenderer.invoke('development:studio:publish', chapterId, options),
  assist: (payload) => ipcRenderer.invoke('development:studio:assist', payload),
}));
