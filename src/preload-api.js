function createPreloadApi({ invoke, subscribe, development = false }) {
  const api = Object.freeze({
    readCharacter: () => invoke('character:read'),
    updateCharacterProfile: (profile) => invoke('character:profile:update', profile),
    status: () => invoke('chat:status'),
    send: (text) => invoke('chat:send', text),
    readNarrative: () => invoke('narrative:read'),
    startChapter: () => invoke('narrative:start'),
    restartChapter: () => invoke('narrative:restart'),
    chooseNarrative: (choiceId) => invoke('narrative:choose', choiceId),
    retryNarrativeAct: () => invoke('narrative:act:retry'),
    continueFreeChat: () => invoke('narrative:continue'),
    confirmAdultAccess: () => invoke('narrative:adult:confirm'),
    revokeAdultAccess: () => invoke('narrative:adult:revoke'),
    quitChapter: () => invoke('narrative:quit'),
    onEvent: (callback) => subscribe('chat:event', callback),
    ...(development ? { readDiagnostics: () => invoke('development:diagnostics:read'), openNarrativeStudio: () => invoke('development:studio:open') } : {}),
  });
  return api;
}

module.exports = { createPreloadApi };
