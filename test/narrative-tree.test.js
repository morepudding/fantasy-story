const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { validateNarrativeTree } = require('../src/server/narrative-tree');

const tree = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content', 'drafts', 'sept-jours-paige.json'), 'utf8'));
const clone = () => structuredClone(tree);

test('le livre-jeu Sept jours avec Paige possède exactement ses deux routes gagnantes', () => {
  const report = validateNarrativeTree(tree);
  assert.equal(report.accepted, true, JSON.stringify(report.errors));
  assert.deepEqual(report.warnings, []);
  assert.equal(report.metrics.nodeCount, 56);
  assert.equal(report.metrics.routeCount, 185);
  assert.equal(report.metrics.successPathCount, 2);
  assert.equal(report.metrics.failurePathCount, 183);
  assert.equal(report.metrics.failureEndingCount, 16);
  assert.deepEqual(report.metrics.winningPaths.map((route) => route.length), [13, 15]);
});

test('le brouillon ne contient ni préfixes, ni états, ni effets cachés', () => {
  const forbidden = new Set(['prefixes', 'prefixId', 'entryEffects', 'localEffects', 'relationshipDelta', 'worldState', 'conditions', 'designIntent']);
  function inspect(value, location = 'tree') {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      assert.equal(forbidden.has(key), false, `${location}.${key}`);
      inspect(child, `${location}.${key}`);
    }
  }
  inspect(tree);
  for (const node of tree.nodes) {
    if (node.kind === 'choice') assert.ok(node.choices.length >= 2 && node.choices.length <= 4, node.id);
    else assert.equal(node.choices.length, 0, node.id);
    for (const choice of node.choices) assert.deepEqual(Object.keys(choice).sort(), ['id', 'label', 'playerText', 'targetNodeId']);
  }
});

test('le schéma refuse la réintroduction de préfixes ou d’effets cachés', () => {
  const bad = clone();
  bad.prefixes = [{ id: 'rassurer', label: 'Rassurer' }];
  bad.nodes[0].choices[0].prefixId = 'rassurer';
  bad.nodes[0].choices[0].localEffects = { trust: 1 };
  const report = validateNarrativeTree(bad);
  assert.equal(report.accepted, false);
  assert.equal(report.errors.filter((error) => error.code === 'unknown_field').length, 3);
});

test('les deux suites victorieuses sont stables et entièrement rejouables', () => {
  const expected = [
    ['ask-lea-history', 'ask-disaster-role', 'join-corner-shop', 'say-needed-air', 'ask-interesting-conversation', 'ask-number-with-callback', 'send-specific-callback', 'set-thursday-plan', 'light-punctual-reply', 'admit-no-tech-performance', 'honest-about-paige', 'accept-her-choice-playfully', 'say-want-to-go-up'],
    ['announce-attraction', 'admit-too-direct', 'restart-with-lea', 'ask-disaster-role', 'join-corner-shop', 'say-needed-air', 'ask-interesting-conversation', 'ask-number-with-callback', 'send-specific-callback', 'set-thursday-plan', 'light-punctual-reply', 'admit-no-tech-performance', 'honest-about-paige', 'accept-her-choice-playfully', 'say-want-to-go-up'],
  ];
  const report = validateNarrativeTree(tree);
  assert.deepEqual(report.metrics.winningPaths.map((route) => route.choices), expected);
  for (const route of expected) {
    let node = tree.nodes.find((item) => item.id === tree.entryNodeId);
    for (const choiceId of route) {
      const choice = node.choices.find((item) => item.id === choiceId);
      assert.ok(choice, `${node.id} -> ${choiceId}`);
      node = tree.nodes.find((item) => item.id === choice.targetNodeId);
    }
    assert.equal(node.kind, 'success');
  }
});

test('les cibles inconnues et les nœuds inaccessibles sont bloquants', () => {
  const bad = clone();
  bad.nodes[0].choices[0].targetNodeId = 'noeud-absent';
  bad.nodes.push({
    id: 'fin-detachee', actId: 'act-1', kind: 'failure', title: 'Fin détachée', paigeText: 'Cette fin ne peut jamais être atteinte.', choices: [],
    terminal: { endingId: 'detached', reason: 'Nœud de test inaccessible.', outcomeSummary: 'Test.', retryActId: 'act-1' },
  });
  const report = validateNarrativeTree(bad);
  assert.equal(report.accepted, false);
  assert.ok(report.errors.some((error) => error.code === 'unknown_target'));
  assert.ok(report.errors.some((error) => error.code === 'unreachable'));
});

test('une boucle et une troisième route gagnante sont refusées', () => {
  const cyclic = clone();
  cyclic.nodes.find((node) => node.id === 'kitchen-lea').choices[0].targetNodeId = cyclic.entryNodeId;
  assert.ok(validateNarrativeTree(cyclic).errors.some((error) => error.code === 'cycle'));

  const extraWin = clone();
  const failure = extraWin.nodes.find((node) => node.kind === 'failure');
  failure.kind = 'success';
  delete failure.terminal.retryActId;
  assert.ok(validateNarrativeTree(extraWin).errors.some((error) => error.code === 'success_path_count'));
});
