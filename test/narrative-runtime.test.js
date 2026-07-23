const test = require('node:test');
const assert = require('node:assert/strict');
const { ConversationService } = require('../src/server/conversation-service');
const { ChapterRepository } = require('../src/server/chapter-repository');
const { DevelopmentDiagnostics } = require('../src/server/diagnostics');
const { tempStore } = require('./helpers');

const PERFECT = ['a1-comply','a1-show-booking','a1-give-control','a2-compare','a2-call-owner','a2-share-decision','a3-take-sofa','a3-mutual-rules','a4-offer-drink','a4-answer-honestly','a4-listen-silence','a5-stabilize','a5-safe-return'];
const REPAIRED = ['a1-justify','repair-stop','repair-apologize',...PERFECT.slice(1)];

function setup() {
  const { store, file } = tempStore(); let modelCalls = 0;
  const gateway = { ensureConversationThread: async () => { modelCalls += 1; return { threadId: 'x' }; }, runConversationTurn: async () => { modelCalls += 1; return { text: 'IA' }; } };
  const diagnostics = new DevelopmentDiagnostics({ enabled: true });
  const service = new ConversationService({ store, gateway, diagnostics, chapterRepository: new ChapterRepository() });
  return { store, file, service, diagnostics, modelCalls: () => modelCalls };
}
function start(x) { x.service.confirmAdultAccess(); return x.service.startChapter(); }
function replay(service, route) { let result; for (const choice of route) result = service.chooseNarrative(choice); return result; }

test('la route parfaite comporte 13 décisions, sans modèle, et persiste sa conclusion', () => {
  const x = setup(); start(x); const result = replay(x.service, PERFECT);
  assert.equal(result.narrative.status, 'completed'); assert.equal(result.narrative.pathLength, 13); assert.equal(x.modelCalls(), 0);
  assert.equal(result.narrative.ending.endingId, 'desire-with-trust');
  assert.match(x.store.read().character.relationshipEvents.at(-1).description, /consentement respecté/);
});

test('la route de réparation comporte 15 décisions et finit plus fragile', () => {
  const ideal = setup(); start(ideal); replay(ideal.service, PERFECT); const idealTrust = ideal.store.read().character.relationship.trust;
  const repaired = setup(); start(repaired); const result = replay(repaired.service, REPAIRED);
  assert.equal(result.narrative.pathLength, 15); assert.equal(result.narrative.status, 'completed');
  assert.ok(repaired.store.read().character.relationship.trust < idealTrust);
});

test('validation, texte joueur et effets locaux précèdent la réplique écrite', () => {
  const x = setup(); start(x); const before = x.store.read(); const result = x.service.chooseNarrative('a1-comply'); const after = x.store.read();
  assert.equal(result.effectsAppliedBeforeReply, true); assert.equal(result.playerText, graphChoice('a1-entry','a1-comply').playerText);
  assert.notDeepEqual(result.worldBefore, result.worldAfter);
  assert.deepEqual(after.conversation.messages.slice(-2).map((message) => message.role), ['user','assistant']);
  assert.equal(after.conversation.messages.at(-1).content, result.paigeText);
  assert.equal(before.conversation.messages.length + 2, after.conversation.messages.length);
});

test('le texte libre est refusé pendant une décision et aucun modèle ne démarre', async () => {
  const x = setup(); start(x); await assert.rejects(x.service.send('Je contourne les choix.'), (error) => error.code === 'NARRATIVE_CHOICE_REQUIRED'); assert.equal(x.modelCalls(), 0);
});

test('un identifiant de choix hors nœud est refusé sans mutation', () => {
  const x = setup(); start(x); const before = x.store.read(); assert.throws(() => x.service.chooseNarrative('a5-safe-return'), (error) => error.code === 'INVALID_NARRATIVE_CHOICE'); assert.deepEqual(x.store.read(), before);
});

test('une fin d’échec propose la reprise du bon acte', () => {
  const x = setup(); start(x); let result = x.service.chooseNarrative('a1-force-entry');
  assert.equal(result.narrative.status, 'failed'); assert.equal(result.narrative.canRetryAct, true);
  result = x.service.retryNarrativeAct(); assert.equal(result.status, 'active'); assert.equal(result.act.id, 'act-1'); assert.equal(result.pathLength, 0);
  assert.equal(x.store.read().character.relationshipEvents.length, 0);
});

test('la reprise d’un acte avancé tronque seulement la tentative échouée', () => {
  const x = setup(); start(x); replay(x.service, PERFECT.slice(0,6)); const act3Length = x.store.read().conversation.messages.length;
  x.service.chooseNarrative('a3-claim-bed'); assert.equal(x.service.readNarrative().status, 'failed');
  const retry = x.service.retryNarrativeAct(); assert.equal(retry.act.id, 'act-3'); assert.equal(retry.status, 'active');
  assert.equal(x.store.read().conversation.messages.length, act3Length);
});

test('la partie et sa position survivent à une relance du service', () => {
  const x = setup(); start(x); replay(x.service, PERFECT.slice(0,4));
  const next = new ConversationService({ store: new (require('../src/server/character-store').CharacterStore)(x.file), gateway: {}, diagnostics: new DevelopmentDiagnostics(), chapterRepository: new ChapterRepository() });
  assert.equal(next.readNarrative().node.id, 'a2-compare-details'); assert.equal(next.readNarrative().pathLength, 4);
});

test('le libre reprend après réussite avec le transcript et le souvenir narratif', async () => {
  const x = setup(); start(x); replay(x.service, PERFECT); x.service.continueFreeChat();
  assert.equal(x.service.readNarrative().active, false); assert.ok(x.store.read().conversation.messages.length >= 27); assert.equal(x.store.read().character.relationshipEvents.length, 1);
});

function graphChoice(nodeId, choiceId) { const graph = new ChapterRepository().get('sept-nuits-ch1'); return graph.nodes.find((node) => node.id === nodeId).choices.find((choice) => choice.id === choiceId); }

module.exports = { PERFECT, REPAIRED };
