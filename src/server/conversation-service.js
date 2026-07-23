const { ContextComposer } = require('./context-composer');
const { cleanVisibleResponse } = require('./codex-client');
const { NarrativeRuntime } = require('./narrative-runtime');
const { VisualDirector } = require('./visual-director');

class ConversationService {
  constructor({ store, gateway, diagnostics, chapterRepository, composer = null, visualDirector = null, clock = () => Date.now() }) {
    Object.assign(this, { store, gateway, diagnostics, chapterRepository, clock });
    this.composer = composer || new ContextComposer({ chapterRepository });
    this.visualDirector = visualDirector || new VisualDirector();
    this.runtime = new NarrativeRuntime({ store, chapterRepository, diagnostics });
    this.inFlight = false;
    this.playerMessageCount = 0;
  }

  readNarrative() {
    const state = this.store.read();
    const run = state.narrative.activeRun;
    if (!run) return { active: false, status: 'idle', choices: [], requiresAdultConfirmation: false };
    const graph = this.chapterRepository.get(run.chapterId);
    const node = graph.nodes.find((item) => item.id === run.activeNodeId);
    const act = graph.acts.find((item) => item.id === run.activeActId);
    const visual = this.visualDirector.resolve(run.chapterId, { nodeId: node?.id, actId: act?.id, previousNodeId: run.choiceHistory.at(-1)?.nodeId || null });
    return {
      active: true, chapterId: graph.id, title: graph.title, rating: graph.rating,
      act: act ? { id: act.id, index: act.index, title: act.title } : null,
      node: node ? { id: node.id, kind: node.kind, title: node.title, paigeText: node.paigeText } : null,
      status: run.status, terminal: run.status !== 'active', ending: structuredClone(run.ending),
      choices: run.status === 'active' ? node.choices.map((choice, index) => ({ id: choice.id, number: index + 1, label: choice.label })) : [],
      canRetryAct: run.status === 'failed' && Boolean(run.lastRetryActId), canRestart: true,
      canContinueFreeChat: run.status === 'completed', worldState: structuredClone(run.worldState),
      dimensions: structuredClone(run.dimensions), pathLength: run.choiceHistory.length,
      visual,
      requiresAdultConfirmation: false,
    };
  }

  startChapter(chapterId = 'sept-nuits-ch1') {
    const graph = this.chapterRepository.get(chapterId);
    if (graph.rating === '18+' && !this.store.read().contentConsent.adultConfirmedAt) {
      return { active: false, status: 'age-gate', choices: [], requiresAdultConfirmation: true, rating: graph.rating, warnings: graph.contentWarnings, participantsAllAdults: graph.participantsAllAdults };
    }
    const transition = this.runtime.start(chapterId);
    return { ...this.readNarrative(), opening: transition.paigeText };
  }

  restartChapter() { return this.startChapter(this.store.read().narrative.activeRun?.chapterId || 'sept-nuits-ch1'); }
  chooseNarrative(choiceId) { const transition = this.runtime.choose(choiceId); return { ...transition, narrative: this.readNarrative() }; }
  retryNarrativeAct() { const transition = this.runtime.retryAct(); return { ...this.readNarrative(), opening: transition.paigeText }; }
  confirmAdultAccess() { this.store.transaction((draft) => { draft.contentConsent.adultConfirmedAt = new Date().toISOString(); return draft; }); return { confirmed: true }; }
  revokeAdultAccess() { this.store.transaction((draft) => { draft.contentConsent.adultConfirmedAt = null; if (draft.narrative.activeRun) draft.narrative.activeRun = null; return draft; }); return { confirmed: false }; }
  quitChapter() { this.store.transaction((draft) => { draft.narrative.activeRun = null; draft.conversation.threadId = null; return draft; }); return this.readNarrative(); }
  continueFreeChat() {
    const run = this.store.read().narrative.activeRun;
    if (!run || run.status !== 'completed') throw codedError('NARRATIVE_CONTINUE_UNAVAILABLE', 'La conversation libre se rouvre après une réussite.');
    return this.quitChapter();
  }

  async send(text, onEvent = () => {}) {
    if (this.inFlight) throw new Error('Paige répond déjà.');
    const rawText = text && typeof text === 'object' ? text.text : text;
    if (typeof rawText !== 'string' || !rawText.trim()) throw new Error('Le message est vide.');
    const run = this.store.read().narrative.activeRun;
    if (run?.status === 'active') throw codedError('NARRATIVE_CHOICE_REQUIRED', 'Choisis l’une des réponses proposées pour poursuivre l’aventure.');
    if (run) throw codedError('NARRATIVE_TERMINAL_ACTION_REQUIRED', 'Choisis de reprendre, recommencer ou continuer avec Paige.');
    this.inFlight = true;
    const userMessage = rawText.trim(); const started = this.clock(); let firstDeltaAt = null;
    try {
      let state = this.store.read();
      const thread = await this.gateway.ensureConversationThread(state.conversation.threadId);
      if (thread.threadId !== state.conversation.threadId || thread.recovery) state = this.store.transaction((draft) => { draft.conversation.threadId = thread.threadId; if (thread.recovery) draft.recoveryEvents.push(thread.recovery); return draft; });
      const composed = this.composer.compose(state, userMessage);
      this.playerMessageCount += 1;
      const old = this.diagnostics?.read?.() || {};
      this.diagnostics?.update?.({ assembledContext: composed.context, selectedMemories: composed.selectedMemories, conversationThreadId: thread.threadId, activeScene: null, modelCallCount: (old.modelCallCount || 0) + 1, playerMessageCount: this.playerMessageCount });
      const stream = new GuardedVisibleStream((event) => { if (event.type === 'delta' && firstDeltaAt === null) firstDeltaAt = this.clock(); onEvent(event); });
      const result = await this.gateway.runConversationTurn({ threadId: thread.threadId, input: composed.context, onDelta: (delta) => stream.push(delta) });
      const visible = cleanVisibleResponse(result.text);
      if (visible.valid) stream.flush(); else onEvent({ type: 'replace', text: visible.text });
      const at = new Date().toISOString();
      this.store.transaction((draft) => { draft.conversation.threadId = thread.threadId; draft.conversation.messages.push({ role: 'user', content: userMessage, at }, { role: 'assistant', content: visible.text, at }); draft.conversation.messages = draft.conversation.messages.slice(-160); return draft; });
      this.diagnostics?.update?.({ firstDeltaMs: firstDeltaAt === null ? null : firstDeltaAt - started, visibleTurnDurationMs: this.clock() - started });
      return { text: visible.text, threadId: thread.threadId, narrative: this.readNarrative() };
    } finally { this.inFlight = false; }
  }
}

class GuardedVisibleStream {
  constructor(onEvent, window = 64) { this.onEvent = onEvent; this.window = window; this.pending = ''; this.raw = ''; this.blocked = false; }
  push(delta) { this.raw += delta; this.pending += delta; if (!cleanVisibleResponse(this.raw).valid) { this.blocked = true; return; } if (this.pending.length > this.window) { const safe = this.pending.slice(0, -this.window); this.pending = this.pending.slice(-this.window); if (safe) this.onEvent({ type: 'delta', text: safe }); } }
  flush() { if (!this.blocked && this.pending) this.onEvent({ type: 'delta', text: this.pending }); this.pending = ''; }
}
function codedError(code, text) { const error = new Error(text); error.code = code; return error; }

module.exports = { ConversationService, GuardedVisibleStream };
