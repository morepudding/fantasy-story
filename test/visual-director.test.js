const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { VisualDirector } = require('../src/server/visual-director');
const { ConversationService } = require('../src/server/conversation-service');
const { ChapterRepository } = require('../src/server/chapter-repository');
const { tempStore } = require('./helpers');

test('le réalisateur visuel résout une scène et une humeur par nœud', () => {
  const visual = new VisualDirector().resolve('sept-nuits-ch1', { nodeId: 'a1-repair-stop', actId: 'act-1' });
  assert.equal(visual.scene.id, 'act-1-threshold');
  assert.equal(visual.portrait.id, 'paige-irritated');
  assert.match(visual.portrait.src, /^assets\/visuals\//);
});

test('le réalisateur visuel retombe sur le visuel de l’acte', () => {
  const visual = new VisualDirector().resolve('sept-nuits-ch1', { nodeId: 'nœud-sans-cadrage', actId: 'act-2' });
  assert.equal(visual.scene.id, 'act-1-bookings');
  assert.equal(visual.portrait.id, 'paige-softened');
});

test('un chemin sortant du catalogue est refusé', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'candy-visuals-'));
  fs.writeFileSync(path.join(root, 'bad.json'), JSON.stringify({
    schemaVersion: 1, chapterId: 'bad', default: { sceneId: 'escape' },
    scenes: { escape: { src: '../secret.png' } }, portraits: {}, acts: {}, nodes: {},
  }));
  assert.throws(() => new VisualDirector({ contentRoot: root }).resolve('bad'), /Chemin d’asset visuel invalide/);
});

test('le replay de l’acte 1 synchronise décors et réactions avec la branche jouée', () => {
  const { store } = tempStore();
  const service = new ConversationService({ store, gateway: {}, diagnostics: null, chapterRepository: new ChapterRepository() });
  service.confirmAdultAccess();
  let narrative = service.startChapter();
  assert.deepEqual([narrative.visual.scene.id, narrative.visual.portrait.id], ['act-1-threshold', 'paige-vigilant']);
  narrative = service.chooseNarrative('a1-comply').narrative;
  assert.deepEqual([narrative.visual.scene.id, narrative.visual.portrait.id], ['act-1-threshold', 'paige-evaluating']);
  service.chooseNarrative('a1-show-booking');
  narrative = service.chooseNarrative('a1-give-control').narrative;
  assert.deepEqual([narrative.visual.scene.id, narrative.visual.portrait.id], ['act-1-bookings', 'paige-softened']);
  service.restartChapter(); service.chooseNarrative('a1-leave');
  narrative = service.chooseNarrative('leave-anyway').narrative;
  assert.deepEqual([narrative.visual.scene.id, narrative.visual.portrait.id], ['act-1-storm-departure', 'paige-alarmed']);
});

test('chaque nœud publié possède une scène centrale et les fins partagées respectent leur origine', () => {
  const graph = new ChapterRepository().get('sept-nuits-ch1');
  const director = new VisualDirector();
  for (const node of graph.nodes) {
    const visual = director.resolve(graph.id, { nodeId: node.id, actId: node.actId });
    assert.ok(visual?.scene?.src, `scène visuelle absente pour ${node.id}`);
    assert.ok(visual?.portrait?.src, `portrait absent pour ${node.id}`);
  }
  const terraceRefusal = director.resolve(graph.id, { nodeId: 'fail-consent', actId: 'act-5', previousNodeId: 'a5-ladder' });
  assert.equal(terraceRefusal.scene.id, 'act-5-ladder');
});

test('tous les fichiers référencés par le manifeste visuel sont livrés avec le jeu', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content', 'visuals', 'sept-nuits-ch1.json'), 'utf8'));
  for (const group of [manifest.scenes, manifest.portraits]) {
    for (const [id, entry] of Object.entries(group)) {
      assert.ok(fs.existsSync(path.join(__dirname, '..', 'src', 'renderer', entry.src)), `fichier absent pour ${id}`);
    }
  }
});
