const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { CharacterStore } = require('../src/server/character-store');
const { ConversationService } = require('../src/server/conversation-service');
const { ChapterRepository } = require('../src/server/chapter-repository');
const { DevelopmentDiagnostics } = require('../src/server/diagnostics');
const { tempStore } = require('./helpers');

function service(store) { return new ConversationService({ store, gateway: {}, diagnostics: new DevelopmentDiagnostics(), chapterRepository: new ChapterRepository() }); }

test('la confirmation 18+ est locale, requise et révocable', () => {
  const { store } = tempStore(); const svc = service(store);
  assert.equal(svc.startChapter().requiresAdultConfirmation, true); assert.equal(store.read().narrative.activeRun, null);
  svc.confirmAdultAccess(); assert.equal(svc.startChapter().active, true); assert.ok(store.read().contentConsent.adultConfirmedAt);
  svc.revokeAdultAccess(); assert.equal(store.read().contentConsent.adultConfirmedAt, null); assert.equal(store.read().narrative.activeRun, null);
});

test('la migration v4 vers v5 conserve profil, souvenirs, relation et conversation, mais annule la partie', () => {
  const { dir } = tempStore(); const file = path.join(dir, 'v4.json');
  const state = require('../src/server/state-schema').createDefaultState(); state.schemaVersion = 4; delete state.contentConsent;
  state.character.identity.name = 'Paige test'; state.character.relationship.trust = 61; state.character.memories = [{ id:'m',content:'Romain aime le café.',normalizedContent:'romain aime le cafe',createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:00:00.000Z',source:{userMessage:'café',assistantResponse:null} }];
  state.conversation.messages = [{ role:'user',content:'Bonsoir',at:'2026-01-01T00:00:00.000Z' }]; state.narrative = { activeRun: { id:'old' }, pendingExchanges:[], analyzedExchangeIds:[] };
  fs.writeFileSync(file, JSON.stringify(state)); const migrated = new CharacterStore(file).read();
  assert.equal(migrated.schemaVersion,5); assert.equal(migrated.character.identity.name,'Paige test'); assert.equal(migrated.character.relationship.trust,61); assert.equal(migrated.character.memories.length,1); assert.equal(migrated.conversation.messages.length,1); assert.equal(migrated.narrative.activeRun,null); assert.equal(migrated.recoveryEvents.at(-1).type,'narrative_v4_reset');
});

test('les écritures persistantes restent atomiques et récupérables', () => {
  const { file, store } = tempStore(); store.transaction((draft) => { draft.character.scene.mood='sereine'; return draft; });
  assert.doesNotThrow(()=>JSON.parse(fs.readFileSync(file,'utf8'))); assert.equal(fs.existsSync(`${file}.bak`),true);
});
