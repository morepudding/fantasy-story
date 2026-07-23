const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { BranchingBookRuntime } = require('../src/server/branching-book-runtime');
const { loadBook } = require('../tools/play-branching-book');

const tree = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content', 'drafts', 'sept-jours-paige.json'), 'utf8'));

test('le runtime suit uniquement les liens écrits dans l’arbre', () => {
  const runtime = new BranchingBookRuntime(tree);
  assert.equal(runtime.read().node.id, 'party-kitchen');
  const result = runtime.choose('ask-lea-history');
  assert.equal(result.choice.playerText, 'Tu la connais depuis longtemps ?');
  assert.equal(result.node.id, 'kitchen-lea');
  assert.equal(result.historyLength, 1);
});

test('une route gagnante peut être jouée jusqu’à sa conclusion', () => {
  const runtime = new BranchingBookRuntime(tree);
  const route = ['ask-lea-history', 'ask-disaster-role', 'join-corner-shop', 'say-needed-air', 'ask-interesting-conversation', 'ask-number-with-callback', 'send-specific-callback', 'set-thursday-plan', 'light-punctual-reply', 'admit-no-tech-performance', 'honest-about-paige', 'accept-her-choice-playfully', 'say-want-to-go-up'];
  for (const choiceId of route) runtime.choose(choiceId);
  assert.equal(runtime.read().node.kind, 'success');
  assert.equal(runtime.read().node.id, 'success-week');
});

test('un échec peut reprendre au point d’entrée de son acte', () => {
  const runtime = new BranchingBookRuntime(tree);
  runtime.choose('leave-her-alone');
  runtime.choose('stay-away-all-night');
  assert.equal(runtime.read().node.kind, 'failure');
  const retry = runtime.retryAct();
  assert.equal(retry.node.id, 'party-kitchen');
  assert.equal(retry.historyLength, 0);
});

test('le CLI adapte et parcourt l\'arborescence dialoguée', () => {
  const file = path.join(__dirname, '..', 'artifacts', 'branching-comparison', 'sept-nuits-ch1-concevoir-branches.json');
  const loaded = loadBook(file);
  const runtime = new BranchingBookRuntime(loaded.tree, { validate: loaded.validate });
  assert.equal(loaded.validate, false);
  assert.equal(loaded.showChapterSummary, false);
  assert.equal(runtime.read().node.id, 'intro-arrival');
  assert.match(runtime.read().node.paigeText, /Quatre heures de route/);
  const anchored = runtime.choose(0);
  assert.equal(anchored.node.id, 'a1-threshold');
  assert.match(anchored.node.paigeText, /pose ton sac/i);
  const result = runtime.choose(0);
  assert.equal(result.node.id, 'a2-direct');
  assert.match(result.choice.playerText, /D’accord\. Je le pose/);
  assert.equal(Object.hasOwn(result.node, 'playerText'), false);
});


test('toutes les scènes et tous les choix possèdent un texte dialogué', () => {
  const file = path.join(__dirname, '..', 'artifacts', 'branching-comparison', 'sept-nuits-ch1-concevoir-branches.json');
  const book = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const node of book.nodes) {
    assert.ok(node.sceneText?.trim(), 'texte manquant pour ' + node.id);
    for (const choice of node.choices || []) {
      assert.ok(choice.label?.trim(), 'libellé manquant pour ' + choice.id);
      assert.ok(choice.playerText?.trim(), 'réplique manquante pour ' + choice.id);
    }
  }
});

test('chaque scène stratégique porte un mouvement relationnel', () => {
  const file = path.join(__dirname, '..', 'artifacts', 'branching-comparison', 'sept-nuits-ch1-concevoir-branches.json');
  const book = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const node of book.nodes.filter((node) => node.choices?.length && node.role !== 'anchoring')) {
    assert.ok(node.humanStake?.trim(), 'enjeu humain manquant pour ' + node.id);
    assert.ok(node.relationalMovement?.trim(), 'mouvement relationnel manquant pour ' + node.id);
  }
  const success = book.nodes.find((node) => node.id === 'ending-chosen-possibility');
  assert.match(success.sceneText, /l’embrasse/);
});

test('l’arborescence respecte le contrat Candy à deux routes gagnantes', () => {
  const file = path.join(__dirname, '..', 'artifacts', 'branching-comparison', 'sept-nuits-ch1-concevoir-branches.json');
  const book = JSON.parse(fs.readFileSync(file, 'utf8'));
  const nodes = new Map(book.nodes.map((node) => [node.id, node]));
  const endings = new Map(book.endings.map((ending) => [ending.id, ending]));
  const paths = [];
  const reached = new Set();

  function walk(nodeId, choices = [], seen = new Set()) {
    assert.equal(seen.has(nodeId), false, 'le graphe ne doit contenir aucun cycle');
    const node = nodes.get(nodeId);
    assert.ok(node, 'chaque cible doit exister');
    reached.add(nodeId);
    if (node.endingId) {
      paths.push({ kind: endings.get(node.endingId).kind, endingId: node.endingId, choices });
      return;
    }
    const nextSeen = new Set(seen);
    nextSeen.add(nodeId);
    if (node.role === 'anchoring') {
      assert.equal(new Set(node.choices.map((choice) => choice.targetNodeId)).size, 1);
      for (const choice of node.choices) {
        assert.equal(choice.role, 'anchoring');
        for (const forbidden of ['value', 'benefit', 'cost', 'risk', 'immediateConsequence', 'delayedTrace']) {
          assert.equal(Object.hasOwn(choice, forbidden), false);
        }
      }
      walk(node.choices[0].targetNodeId, choices, nextSeen);
      return;
    }
    for (const choice of node.choices) walk(choice.targetNodeId, [...choices, choice.id], nextSeen);
  }

  function positionalRoute(selectIndex) {
    let node = nodes.get(book.entryNodeId);
    let depth = 0;
    while (!node.endingId) {
      if (node.role === 'anchoring') {
        node = nodes.get(node.choices[0].targetNodeId);
        continue;
      }
      const index = Math.min(selectIndex(node.choices.length, depth), node.choices.length - 1);
      node = nodes.get(node.choices[index].targetNodeId);
      depth += 1;
    }
    return endings.get(node.endingId).kind;
  }

  assert.equal(book.nodes.filter((node) => node.role === 'anchoring').length, 1);
  walk(book.entryNodeId);
  assert.equal(paths.filter((route) => route.kind === 'success').length, 2);
  assert.ok(new Set(paths.filter((route) => route.kind === 'failure').map((route) => route.endingId)).size >= 10);
  assert.equal(reached.size, nodes.size);
  assert.deepEqual([
    positionalRoute(() => 0),
    positionalRoute(() => 1),
    positionalRoute(() => 2),
    positionalRoute((length) => length - 1),
    positionalRoute((length, depth) => depth % 2),
  ], ['failure', 'failure', 'failure', 'failure', 'failure']);
});
