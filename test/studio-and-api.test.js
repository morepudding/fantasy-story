const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { NarrativeStudio } = require('../src/server/narrative-studio');
const { ChapterRepository } = require('../src/server/chapter-repository');
const { createPreloadApi } = require('../src/preload-api');
const { parseLastJsonObject } = require('../src/server/codex-client');
const { tempStore } = require('./helpers');

function setup() {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'candy-studio-')); const content=path.join(root,'content');fs.mkdirSync(content);fs.copyFileSync(path.join(__dirname,'..','content','chapters','sept-nuits-ch1.json'),path.join(content,'sept-nuits-ch1.json'));
  const repo=new ChapterRepository({contentRoot:content});const {store}=tempStore();const studio=new NarrativeStudio({dataDir:root,chapterRepository:repo,store,codex:{},contentRoot:content});return{root,repo,store,studio};
}

test('le brouillon est atomique et indépendant du canonique', () => { const x=setup();const {graph}=x.studio.read('sept-nuits-ch1');graph.title='Brouillon';const saved=x.studio.save('sept-nuits-ch1',graph);assert.equal(saved.report.accepted,true);assert.equal(x.repo.get('sept-nuits-ch1').title,'Sept nuits — Chapitre 1');assert.deepEqual(fs.readdirSync(path.join(x.root,'narrative-studio','drafts')).filter((name)=>name.endsWith('.tmp')),[]); });
test('la publication crée une sauvegarde, écrit le canonique et invalide le cache', () => { const x=setup();const {graph}=x.studio.read('sept-nuits-ch1');graph.title='Version atelier';x.studio.save('sept-nuits-ch1',graph);const result=x.studio.publish('sept-nuits-ch1',{warningsAccepted:true});assert.ok(fs.existsSync(result.backup));assert.equal(x.repo.get('sept-nuits-ch1').title,'Version atelier'); });
test('une erreur, un avertissement non accepté ou un chapitre joué bloquent la publication', () => { const x=setup();let {graph}=x.studio.read('sept-nuits-ch1');assert.throws(()=>x.studio.publish('sept-nuits-ch1'),(e)=>e.code==='WARNINGS_NOT_ACCEPTED');graph.nodes[0].choices=[];x.studio.save('sept-nuits-ch1',graph);assert.throws(()=>x.studio.publish('sept-nuits-ch1',{warningsAccepted:true}),(e)=>e.code==='PUBLISH_BLOCKED');graph=x.repo.get('sept-nuits-ch1');x.store.transaction((draft)=>{draft.contentConsent.adultConfirmedAt=new Date().toISOString();return draft;});const {ConversationService}=require('../src/server/conversation-service');new ConversationService({store:x.store,gateway:{},diagnostics:null,chapterRepository:x.repo}).startChapter();x.studio.save('sept-nuits-ch1',graph);assert.throws(()=>x.studio.publish('sept-nuits-ch1',{warningsAccepted:true}),(e)=>e.code==='CHAPTER_IN_USE'); });
test('l’API de production n’expose aucune écriture Atelier', () => { const api=createPreloadApi({invoke:()=>{},subscribe:()=>{},development:false});assert.equal(api.openNarrativeStudio,undefined);assert.equal(api.saveDraft,undefined);assert.equal(api.publish,undefined);assert.equal(typeof api.chooseNarrative,'function'); });
test('l’API de développement expose seulement l’ouverture de l’Atelier côté jeu', () => { const api=createPreloadApi({invoke:()=>{},subscribe:()=>{},development:true});assert.equal(typeof api.openNarrativeStudio,'function');assert.equal(api.save,undefined); });
test('l’assistant conserve la dernière proposition structurée même après un préambule', () => { const value=parseLastJsonObject('{"summary":"préambule"}{"summary":"final","rationale":"raison","risks":[],"proposedChanges":[]}', ['summary','rationale','risks','proposedChanges']);assert.equal(value.summary,'final'); });

test('le nouveau livre-jeu est chargé comme brouillon de conception et ne remplace pas le chapitre jouable', () => {
  const x = setup();
  const seedRoot = path.join(__dirname, '..', 'content', 'drafts');
  const studio = new NarrativeStudio({ dataDir: x.root, chapterRepository: x.repo, store: x.store, codex: {}, contentRoot: path.join(x.root, 'content'), seedRoot });
  const loaded = studio.read('sept-jours-paige');
  assert.equal(loaded.source, 'seed');
  assert.equal(loaded.graph.schemaVersion, 3);
  assert.equal(loaded.report.accepted, true);
  assert.equal(loaded.publishable, false);
  assert.equal(x.repo.get('sept-nuits-ch1').title, 'Sept nuits — Chapitre 1');
  studio.save('sept-jours-paige', loaded.graph);
  assert.equal(studio.read('sept-jours-paige').source, 'draft');
  assert.throws(() => studio.publish('sept-jours-paige', { warningsAccepted: true }), (error) => error.code === 'RUNTIME_UPGRADE_REQUIRED');
  assert.equal(fs.existsSync(path.join(x.root, 'content', 'sept-jours-paige.json')), false);
});

test('un ancien brouillon local récupère automatiquement le nouveau résumé éditorial', () => {
  const x = setup();
  const seedRoot = path.join(__dirname, '..', 'content', 'drafts');
  const studio = new NarrativeStudio({ dataDir: x.root, chapterRepository: x.repo, store: x.store, codex: {}, contentRoot: path.join(x.root, 'content'), seedRoot });
  const oldDraft = structuredClone(studio.read('sept-jours-paige').graph);
  delete oldDraft.chapterSummary;
  studio.save('sept-jours-paige', oldDraft);
  const restored = studio.read('sept-jours-paige');
  assert.equal(restored.source, 'draft');
  assert.match(restored.graph.chapterSummary, /anniversaire de Léa/);
  assert.equal(restored.report.accepted, true);
});
