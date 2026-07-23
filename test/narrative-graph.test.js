const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { validateNarrativeGraph } = require('../src/server/narrative-graph');

const graph = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content', 'chapters', 'sept-nuits-ch1.json'), 'utf8'));
const clone = () => structuredClone(graph);

test('le graphe Paige publié satisfait le contrat exhaustif', () => {
  const report = validateNarrativeGraph(graph);
  assert.equal(report.accepted, true, JSON.stringify(report.errors));
  assert.equal(report.metrics.nodeCount, 31);
  assert.equal(report.metrics.routeCount, 65);
  assert.equal(report.metrics.successPathCount, 2);
  assert.equal(report.metrics.failureEndingCount, 10);
  assert.deepEqual(report.metrics.winningPaths.map((route) => route.length), [13, 15]);
});

test('chaque décision offre deux à quatre choix préfixés et chaque route termine', () => {
  const prefixes = new Set(graph.prefixes.map((prefix) => prefix.id));
  for (const node of graph.nodes) {
    if (node.kind === 'choice') assert.ok(node.choices.length >= 2 && node.choices.length <= 4, node.id);
    else assert.equal(node.choices.length, 0, node.id);
    for (const choice of node.choices) assert.ok(prefixes.has(choice.prefixId), choice.id);
  }
  const report = validateNarrativeGraph(graph);
  assert.equal(report.metrics.routeCount, report.metrics.successPathCount + report.metrics.failurePathCount);
});

test('les identifiants dupliqués et cibles inconnues bloquent la publication', () => {
  const bad = clone(); bad.nodes[1].id = bad.nodes[0].id; bad.nodes[0].choices[0].targetNodeId = 'absent';
  const report = validateNarrativeGraph(bad);
  assert.equal(report.accepted, false);
  assert.ok(report.errors.some((error) => error.code === 'duplicate_node'));
  assert.ok(report.errors.some((error) => error.code === 'unknown_target'));
});

test('les cycles et nœuds inaccessibles sont détectés', () => {
  const bad = clone(); bad.nodes.find((node) => node.id === 'a1-proof').choices[0].targetNodeId = 'a1-entry';
  const report = validateNarrativeGraph(bad);
  assert.ok(report.errors.some((error) => error.code === 'cycle'));
  assert.ok(report.errors.some((error) => error.code === 'unreachable'));
});

test('le nombre de routes gagnantes est une règle de publication', () => {
  const bad = clone(); bad.nodes.find((node) => node.id === 'a5-ladder').choices.find((choice) => choice.id === 'a5-kiss').targetNodeId = 'success-desire';
  const report = validateNarrativeGraph(bad);
  assert.ok(report.errors.some((error) => error.code === 'success_path_count'));
});

test('les effets mal formés sont bloquants', () => {
  const bad = clone(); bad.nodes[0].choices[0].localEffects = { distance: { set: 'loin', add: 1 } };
  assert.ok(validateNarrativeGraph(bad).errors.some((error) => error.code === 'effect_operation'));
});

test('les avertissements éditoriaux ne rendent pas le graphe invalide', () => {
  const report = validateNarrativeGraph(graph);
  assert.equal(report.accepted, true);
  assert.ok(report.warnings.some((warning) => warning.code === 'same_target'));
});
