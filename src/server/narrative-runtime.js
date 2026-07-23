const crypto = require('crypto');
const { RELATION_KEYS } = require('./state-schema');

class NarrativeRuntime {
  constructor({ store, chapterRepository, diagnostics = null, clock = () => new Date() }) {
    Object.assign(this, { store, chapterRepository, diagnostics, clock });
  }

  start(chapterId) {
    const graph = this.chapterRepository.get(chapterId);
    const entry = graph.nodes.find((node) => node.id === graph.entryNodeId);
    const now = this.clock().toISOString();
    const runId = crypto.randomUUID();
    this.store.transaction((draft) => {
      const dimensions = pickDimensions(draft.character.relationship);
      const run = {
        id: runId, chapterId, activeNodeId: entry.id, activeActId: entry.actId,
        status: 'active', startedAt: now, completedAt: null,
        worldState: structuredClone(graph.initialWorldState), dimensions,
        choiceHistory: [], actSnapshots: [], ending: null, lastRetryActId: null,
      };
      draft.narrative.activeRun = run;
      draft.conversation.threadId = null;
      draft.conversation.messages = [];
      saveActSnapshot(draft, run, entry);
      applyEffects(run.worldState, entry.entryEffects);
      draft.conversation.messages.push(message('assistant', entry.paigeText, now, run, entry));
      return draft;
    });
    this.record({ type: 'narrative_started', chapterId, nodeId: entry.id, modelCalled: false });
    return { playerText: null, paigeText: entry.paigeText };
  }

  choose(choiceId) {
    const before = this.store.read();
    const runBefore = before.narrative.activeRun;
    if (!runBefore || runBefore.status !== 'active') throw codedError('NARRATIVE_NOT_ACTIVE', 'Aucune décision narrative n’est attendue.');
    const graph = this.chapterRepository.get(runBefore.chapterId);
    const source = graph.nodes.find((node) => node.id === runBefore.activeNodeId);
    const choice = source?.choices?.find((item) => item.id === choiceId);
    if (!choice) throw codedError('INVALID_NARRATIVE_CHOICE', 'Ce choix n’est pas disponible à ce nœud.');
    const target = graph.nodes.find((node) => node.id === choice.targetNodeId);
    if (!target) throw codedError('INVALID_NARRATIVE_TARGET', 'La cible de ce choix est introuvable.');
    const at = this.clock().toISOString();
    let result;
    this.store.transaction((draft) => {
      const run = draft.narrative.activeRun;
      if (!run || run.id !== runBefore.id || run.activeNodeId !== source.id || run.status !== 'active') throw codedError('NARRATIVE_STATE_CHANGED', 'La partie a changé avant l’application du choix.');
      const relationshipBefore = structuredClone(run.dimensions);
      const worldBefore = structuredClone(run.worldState);
      draft.conversation.messages.push(message('user', choice.playerText, at, run, source, choice.id));
      applyEffects(run.worldState, choice.localEffects);
      applyRelationshipDelta(run.dimensions, choice.relationshipDelta);
      run.choiceHistory.push({ choiceId: choice.id, nodeId: source.id, targetNodeId: target.id, prefixId: choice.prefixId, at });
      run.activeNodeId = target.id;
      run.activeActId = target.actId;
      if (target.kind === 'choice' && target.actId !== source.actId) saveActSnapshot(draft, run, target);
      applyEffects(run.worldState, target.entryEffects);
      draft.conversation.messages.push(message('assistant', target.paigeText, at, run, target));
      if (target.kind !== 'choice') finishRun(draft, run, target, source.actId, at);
      result = {
        choiceId: choice.id, prefixId: choice.prefixId, playerText: choice.playerText, paigeText: target.paigeText,
        effectsAppliedBeforeReply: true, worldBefore, worldAfter: structuredClone(run.worldState),
        relationshipBefore, relationshipAfter: structuredClone(run.dimensions), terminal: target.kind !== 'choice',
      };
      return draft;
    });
    this.record({ type: 'narrative_choice', chapterId: runBefore.chapterId, sourceNodeId: source.id, targetNodeId: target.id, choiceId, modelCalled: false, effectsAppliedBeforeReply: true, ...result });
    return result;
  }

  retryAct() {
    const current = this.store.read().narrative.activeRun;
    if (!current || current.status !== 'failed' || !current.lastRetryActId) throw codedError('NARRATIVE_RETRY_UNAVAILABLE', 'Aucun acte échoué à reprendre.');
    let paigeText;
    this.store.transaction((draft) => {
      const run = draft.narrative.activeRun;
      const snapshot = [...run.actSnapshots].reverse().find((item) => item.actId === run.lastRetryActId);
      if (!snapshot) throw codedError('NARRATIVE_SNAPSHOT_MISSING', 'L’instantané de cet acte est introuvable.');
      const graph = this.chapterRepository.get(run.chapterId);
      const node = graph.nodes.find((item) => item.id === snapshot.nodeId);
      run.activeNodeId = node.id; run.activeActId = node.actId; run.status = 'active'; run.completedAt = null;
      run.worldState = structuredClone(snapshot.worldState); run.dimensions = structuredClone(snapshot.dimensions);
      for (const key of RELATION_KEYS) draft.character.relationship[key] = snapshot.dimensions[key];
      draft.character.relationship.status = 'elle apprend encore à connaître Romain';
      run.choiceHistory = run.choiceHistory.slice(0, snapshot.choiceHistoryLength);
      run.actSnapshots = run.actSnapshots.slice(0, run.actSnapshots.findIndex((item) => item.actId === snapshot.actId) + 1);
      if (run.ending?.relationshipEventId) draft.character.relationshipEvents = draft.character.relationshipEvents.filter((event) => event.id !== run.ending.relationshipEventId);
      run.ending = null; run.lastRetryActId = null;
      draft.conversation.messages = draft.conversation.messages.slice(0, snapshot.conversationLength);
      draft.conversation.threadId = null;
      applyEffects(run.worldState, node.entryEffects);
      paigeText = node.paigeText;
      draft.conversation.messages.push(message('assistant', paigeText, this.clock().toISOString(), run, node));
      return draft;
    });
    this.record({ type: 'narrative_act_retried', actId: current.lastRetryActId, modelCalled: false });
    return { playerText: null, paigeText };
  }

  record(event) {
    if (!this.diagnostics?.update) return;
    const previous = this.diagnostics.read?.() || {};
    this.diagnostics.update({ lastNarrativeEvent: event, narrativeEvents: [...(previous.narrativeEvents || []).slice(-49), event] });
  }
}

function saveActSnapshot(draft, run, node) {
  if (run.actSnapshots.some((item) => item.actId === node.actId)) return;
  run.actSnapshots.push({ actId: node.actId, nodeId: node.id, worldState: structuredClone(run.worldState), dimensions: structuredClone(run.dimensions), conversationLength: draft.conversation.messages.length, choiceHistoryLength: run.choiceHistory.length });
}

function finishRun(draft, run, node, retryActId, at) {
  applyRelationshipDelta(run.dimensions, node.terminal.relationshipDelta);
  run.status = node.kind === 'success' ? 'completed' : 'failed';
  run.completedAt = at;
  run.lastRetryActId = node.kind === 'failure' ? retryActId : null;
  const relationshipEventId = crypto.randomUUID();
  run.ending = { kind: node.kind, endingId: node.terminal.endingId, reason: node.terminal.reason, summary: node.terminal.outcomeSummary, relationshipEventId };
  for (const key of RELATION_KEYS) draft.character.relationship[key] = run.dimensions[key];
  draft.character.relationship.status = node.kind === 'success' ? 'une confiance éprouvée et un désir réciproque avec Romain' : 'marquée par l’échec de leur nuit sous la tempête';
  draft.character.relationshipEvents.push({ id: relationshipEventId, type: `narrative_${node.kind}`, description: node.terminal.outcomeSummary, endingId: node.terminal.endingId, chapterId: run.chapterId, createdAt: at, source: { userMessage: `Route ${run.choiceHistory.map((item) => item.choiceId).join(' > ')}`, assistantResponse: node.paigeText } });
}

function applyEffects(target, effects = {}) {
  for (const [path, operation] of Object.entries(effects || {})) {
    const parts = path.split('.'); let parent = target;
    for (const part of parts.slice(0, -1)) { if (!parent[part] || typeof parent[part] !== 'object') parent[part] = {}; parent = parent[part]; }
    const key = parts.at(-1);
    if (Object.prototype.hasOwnProperty.call(operation, 'set')) parent[key] = structuredClone(operation.set);
    else if (Object.prototype.hasOwnProperty.call(operation, 'add')) {
      if (Array.isArray(parent[key])) {
        for (const value of [].concat(operation.add)) if (!parent[key].includes(value)) parent[key].push(structuredClone(value));
      } else parent[key] = (Number(parent[key]) || 0) + Number(operation.add);
    } else if (Object.prototype.hasOwnProperty.call(operation, 'remove') && Array.isArray(parent[key])) parent[key] = parent[key].filter((value) => ![].concat(operation.remove).includes(value));
  }
}

function applyRelationshipDelta(dimensions, delta = {}) { for (const key of RELATION_KEYS) dimensions[key] = clamp((dimensions[key] || 0) + (delta[key] || 0)); }
function pickDimensions(relationship) { return Object.fromEntries(RELATION_KEYS.map((key) => [key, relationship[key]])); }
function clamp(value) { return Math.max(0, Math.min(100, value)); }
function message(role, content, at, run, node, choiceId = null) { return { role, content, at, runId: run.id, nodeId: node.id, actId: node.actId, ...(choiceId ? { choiceId } : {}) }; }
function codedError(code, text) { const error = new Error(text); error.code = code; return error; }

module.exports = { NarrativeRuntime, applyEffects, applyRelationshipDelta };
