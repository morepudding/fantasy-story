const CHAPTER_ID = 'sept-jours-paige';
const $ = (selector) => document.querySelector(selector);
let graph;
let report;
let selectedNodeId;
let cy;
let saveTimer;
let play = null;

async function boot() {
  const loaded = await window.candyStudio.read(CHAPTER_ID);
  graph = loaded.graph;
  report = loaded.report;
  selectedNodeId = graph.entryNodeId;
  renderOverview();
  renderLibrary();
  renderInspector();
  buildCytoscape();
  setSaveStatus(loaded.source === 'draft' ? 'Brouillon restauré' : 'Brouillon chargé');
}

function showView(id) {
  document.querySelectorAll('.view,.main-tabs button').forEach((item) => item.classList.remove('active'));
  $(`#${id}`).classList.add('active');
  $(`.main-tabs button[data-view="${id}"]`).classList.add('active');
  if (id === 'tree') setTimeout(() => { cy.resize(); cy.fit(undefined, 36); }, 0);
  if (id === 'play' && !play) startPlay(graph.entryNodeId);
}

document.querySelectorAll('.main-tabs button').forEach((button) => button.addEventListener('click', () => showView(button.dataset.view)));

function renderOverview() {
  const metrics = report.metrics;
  $('#story-title').textContent = graph.title;
  $('#story-summary').textContent = graph.chapterSummary;
  const values = [
    [graph.acts.length, 'actes'],
    [metrics.nodeCount, 'scènes écrites'],
    [metrics.successPathCount, 'routes gagnantes'],
    [metrics.failureEndingCount, 'fins d’échec'],
  ];
  $('#key-metrics').innerHTML = values.map(([value, label]) => `<div class="key-metric"><b>${value}</b><span>${label}</span></div>`).join('');
  $('#act-overview').replaceChildren(...graph.acts.map((act) => {
    const article = document.createElement('article');
    article.className = 'act-card';
    article.innerHTML = `<span class="act-number">${act.index}</span><h3>${escapeHtml(act.title)}</h3><div><p>${escapeHtml(act.summary)}</p><button>Tester cet acte</button></div>`;
    article.querySelector('button').addEventListener('click', () => startPlay(act.entryNodeId));
    return article;
  }));
  const valid = report.accepted;
  $('#quality-badge').className = `quality-badge ${valid ? 'ok' : 'bad'}`;
  $('#quality-badge').textContent = valid ? '✓ Structure valide' : `${report.errors.length} problème(s)`;
  $('#quality-summary').className = `summary-card quality-summary ${valid ? 'good' : 'bad'}`;
  $('#quality-summary').innerHTML = valid
    ? '<b>Prêt à être relu</b><span>Aucune erreur de structure. Le brouillon reste séparé du jeu jusqu’à la partie 2.</span>'
    : `<b>${report.errors.length} erreur(s) à corriger</b><span>${escapeHtml(report.errors[0]?.message || '')}</span>`;
}

$('#start-story').addEventListener('click', () => startPlay(graph.entryNodeId));

function buildCytoscape() {
  cy = cytoscape({
    container: $('#graph'),
    elements: graphElements(),
    style: [
      { selector: 'node', style: { label: 'data(label)', color: '#eee9e1', 'font-size': 10, 'text-wrap': 'wrap', 'text-max-width': 105, width: 128, height: 42, shape: 'round-rectangle', 'background-color': '#3b5877', 'border-width': 1, 'border-color': '#6683a2' } },
      { selector: 'node[kind="success"]', style: { 'background-color': '#326644', 'border-color': '#72c68b' } },
      { selector: 'node[kind="failure"]', style: { 'background-color': '#67363a', 'border-color': '#e56b72' } },
      { selector: 'node:selected', style: { 'border-width': 3, 'border-color': '#ef786a' } },
      { selector: 'node:parent', style: { label: 'data(label)', 'text-valign': 'top', 'text-halign': 'left', 'font-size': 13, 'background-opacity': .12, 'border-style': 'dashed', padding: 22 } },
      { selector: 'edge', style: { label: 'data(label)', color: '#aaa49b', 'font-size': 8, width: 1.4, 'line-color': '#706a61', 'target-arrow-color': '#706a61', 'target-arrow-shape': 'triangle', 'curve-style': 'bezier', 'text-wrap': 'ellipsis', 'text-max-width': 95, 'text-background-color': '#171613', 'text-background-opacity': .85, 'text-background-padding': 2 } },
    ],
    layout: graphLayout(false),
  });
  cy.on('tap', 'node[kind]', (event) => {
    selectedNodeId = event.target.id();
    renderLibrary();
    renderInspector();
  });
}

function graphElements() {
  const acts = graph.acts.map((act) => ({ data: { id: `group-${act.id}`, label: `${act.index}. ${act.title}` } }));
  const nodes = graph.nodes.map((node) => ({ data: { id: node.id, label: node.title, kind: node.kind, parent: `group-${node.actId}` } }));
  const edges = graph.nodes.flatMap((node) => (node.choices || []).map((choice) => ({ data: { id: `${node.id}--${choice.id}`, source: node.id, target: choice.targetNodeId, label: choice.label } })));
  return [...acts, ...nodes, ...edges];
}

function graphLayout(animate) { return { name: 'breadthfirst', directed: true, padding: 34, spacingFactor: 1.35, roots: `#${graph.entryNodeId}`, animate }; }
function rebuildGraph() { cy.destroy(); buildCytoscape(); if ($('#tree').classList.contains('active')) setTimeout(() => cy.fit(undefined, 36), 0); }
$('#layout').addEventListener('click', () => cy.layout(graphLayout(true)).run());
$('#fit').addEventListener('click', () => cy.fit(undefined, 36));

function renderLibrary() {
  $('#node-list').replaceChildren(...graph.acts.map((act) => {
    const group = document.createElement('section');
    group.className = 'act-group';
    const heading = document.createElement('button');
    heading.innerHTML = `<span>${act.index}. ${escapeHtml(act.title)}</span><small>${graph.nodes.filter((node) => node.actId === act.id).length}</small>`;
    group.append(heading);
    for (const node of graph.nodes.filter((item) => item.actId === act.id)) {
      const button = document.createElement('button');
      button.className = `node-link ${node.id === selectedNodeId ? 'active' : ''}`;
      button.innerHTML = `<i class="node-dot ${node.kind}"></i><span>${escapeHtml(node.title)}</span>`;
      button.addEventListener('click', () => selectNode(node.id));
      group.append(button);
    }
    return group;
  }));
}

function selectNode(id) {
  selectedNodeId = id;
  renderLibrary();
  renderInspector();
}

function selectedNode() { return graph.nodes.find((node) => node.id === selectedNodeId); }

function renderInspector() {
  const node = selectedNode();
  if (!node) return;
  $('#selection-title').textContent = node.title;
  $('#selection-kind').textContent = kindLabel(node.kind);
  const form = $('#node-form');
  form.elements.actId.replaceChildren(...graph.acts.map((act) => option(act.id, `${act.index}. ${act.title}`)));
  for (const key of ['id', 'actId', 'kind', 'title', 'paigeText']) form.elements[key].value = node[key] || '';

  const terminalEditor = $('#terminal-editor');
  terminalEditor.hidden = node.kind === 'choice';
  if (node.kind !== 'choice') {
    const terminal = node.terminal || {};
    terminalEditor.querySelector('[name="endingId"]').value = terminal.endingId || '';
    terminalEditor.querySelector('[name="reason"]').value = terminal.reason || '';
    terminalEditor.querySelector('[name="outcomeSummary"]').value = terminal.outcomeSummary || '';
    const retry = terminalEditor.querySelector('[name="retryActId"]');
    retry.replaceChildren(...graph.acts.map((act) => option(act.id, `${act.index}. ${act.title}`)));
    retry.value = terminal.retryActId || node.actId;
    $('#retry-act-label').hidden = node.kind === 'success';
  }
  $('#choice-list').replaceChildren(...(node.choices || []).map((choice) => choiceCard(node, choice)));
  $('#add-choice').disabled = node.kind !== 'choice' || node.choices.length >= 4;
}

function choiceCard(node, choice) {
  const card = document.createElement('article');
  card.className = 'choice-card';
  card.innerHTML = `<div class="choice-head"><input data-field="id" aria-label="Identifiant du choix"/><button type="button" title="Supprimer">×</button></div><label>Libellé<input data-field="label"/></label><label>Texte exact de Romain<textarea data-field="playerText" rows="2"></textarea></label><label>Scène suivante<select data-field="targetNodeId"></select></label>`;
  const targets = card.querySelector('[data-field="targetNodeId"]');
  targets.replaceChildren(...graph.nodes.filter((item) => validTarget(node, item) || item.id === choice.targetNodeId).map((item) => option(item.id, `${item.title} · ${kindLabel(item.kind)}`)));
  for (const field of ['id', 'label', 'playerText', 'targetNodeId']) card.querySelector(`[data-field="${field}"]`).value = choice[field] || '';
  const update = () => { for (const field of ['id', 'label', 'playerText', 'targetNodeId']) choice[field] = card.querySelector(`[data-field="${field}"]`).value; changed(true); };
  card.addEventListener('input', update);
  card.addEventListener('change', update);
  card.querySelector('button').addEventListener('click', () => { node.choices = node.choices.filter((item) => item !== choice); renderInspector(); changed(true); });
  return card;
}

function validTarget(source, target) {
  if (target.id === source.id) return false;
  if (target.kind !== 'choice') return true;
  const from = graph.acts.find((act) => act.id === source.actId)?.index;
  const to = graph.acts.find((act) => act.id === target.actId)?.index;
  return to >= from && to <= from + 1;
}

$('#node-form').addEventListener('input', (event) => {
  const node = selectedNode();
  const field = event.target.name;
  if (!node || !field || field === 'id') return;
  const oldKind = node.kind;
  node[field] = event.target.value;
  if (field === 'kind' && oldKind !== node.kind) {
    if (node.kind === 'choice') { node.choices = []; delete node.terminal; }
    else {
      node.choices = [];
      node.terminal = { endingId: uniqueId(`ending-${node.id}`, graph.nodes.map((item) => item.terminal?.endingId).filter(Boolean)), reason: 'Raison narrative à écrire.', outcomeSummary: 'Résumé de cette fin à écrire.', ...(node.kind === 'failure' ? { retryActId: node.actId } : {}) };
    }
    renderInspector();
  }
  changed(['actId', 'kind', 'title'].includes(field));
});

$('#terminal-editor').addEventListener('input', (event) => {
  const node = selectedNode();
  if (!node || node.kind === 'choice' || !event.target.name) return;
  node.terminal ||= {};
  node.terminal[event.target.name] = event.target.value;
  if (node.kind === 'success') delete node.terminal.retryActId;
  changed(false);
});

$('#add-choice').addEventListener('click', () => {
  const node = selectedNode();
  if (node.kind !== 'choice' || node.choices.length >= 4) return;
  const target = graph.nodes.find((item) => validTarget(node, item));
  if (!target) return setSaveStatus('Ajoute d’abord une scène cible.', true);
  const id = uniqueId(`${node.id}-choice`, graph.nodes.flatMap((item) => item.choices.map((choice) => choice.id)));
  node.choices.push({ id, label: 'Nouveau choix', playerText: 'Texte exact de Romain.', targetNodeId: target.id });
  renderInspector();
  changed(true);
});

$('#add-node').addEventListener('click', () => {
  const act = graph.acts.find((item) => item.id === selectedNode()?.actId) || graph.acts[0];
  const id = uniqueId('nouveau-noeud', graph.nodes.map((item) => item.id));
  graph.nodes.push({ id, actId: act.id, kind: 'choice', title: 'Nouvelle scène', paigeText: 'Texte exact de Paige à écrire.', choices: [] });
  selectedNodeId = id;
  renderLibrary();
  renderInspector();
  changed(true);
});

async function changed(rebuild = false) {
  if (rebuild) rebuildGraph();
  clearTimeout(saveTimer);
  setSaveStatus('Modifications…');
  saveTimer = setTimeout(async () => {
    try {
      const saved = await window.candyStudio.save(CHAPTER_ID, graph);
      report = saved.report;
      renderOverview();
      setSaveStatus('Sauvegardé');
    } catch (error) { setSaveStatus(error.message, true); }
  }, 450);
}

$('#analyze').addEventListener('click', async () => {
  report = await window.candyStudio.analyze(graph);
  renderOverview();
  setSaveStatus(report.accepted ? 'Structure valide' : `${report.errors.length} erreur(s)`, !report.accepted);
});

function startPlay(nodeId) {
  play = { nodeId, history: [], choices: [] };
  showView('play');
  renderPlay();
}

$('#play-start').addEventListener('click', () => startPlay(graph.entryNodeId));
$('#play-back').addEventListener('click', () => {
  if (!play?.history.length) return;
  play.nodeId = play.history.pop();
  play.choices.pop();
  renderPlay();
});
$('#play-retry').addEventListener('click', () => {
  if (!play) return;
  const node = graph.nodes.find((item) => item.id === play.nodeId);
  const actId = node?.kind === 'failure' ? node.terminal?.retryActId : node?.actId;
  play = { nodeId: graph.acts.find((item) => item.id === actId)?.entryNodeId || graph.entryNodeId, history: [], choices: [] };
  renderPlay();
});

function renderPlay() {
  const node = graph.nodes.find((item) => item.id === play?.nodeId);
  if (!node) return;
  const currentAct = graph.acts.find((act) => act.id === node.actId);
  $('#play-path').textContent = `Acte ${currentAct?.index} · ${play.choices.length} décision(s) · touches 1–4`;
  $('#play-acts').innerHTML = graph.acts.map((act) => `<div class="play-act ${act.index < currentAct.index ? 'passed' : act.id === currentAct.id ? 'current' : ''}"><i></i><span>${act.index}. ${escapeHtml(act.title)}</span></div>`).join('');
  const terminal = node.terminal ? `<div class="play-ending"><b>${node.kind === 'success' ? 'Réussite' : 'Fin de cette branche'}</b><span>${escapeHtml(node.terminal.reason)}</span></div>` : '';
  $('#play-card').innerHTML = `<h2>${escapeHtml(node.title)}</h2><p>${escapeHtml(node.paigeText)}</p>${terminal}`;
  $('#play-choices').replaceChildren(...(node.choices || []).map((choice, index) => {
    const button = document.createElement('button');
    button.innerHTML = `<strong>${index + 1}. ${escapeHtml(choice.label)}</strong><span>« ${escapeHtml(choice.playerText)} »</span>`;
    button.addEventListener('click', () => { play.history.push(play.nodeId); play.choices.push(choice.id); play.nodeId = choice.targetNodeId; renderPlay(); });
    return button;
  }));
}

document.addEventListener('keydown', (event) => {
  if (!play || !$('#play').classList.contains('active') || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
  const button = document.querySelectorAll('#play-choices button')[Number(event.key) - 1];
  if (button) { event.preventDefault(); button.click(); }
});

function setSaveStatus(text, error = false) { $('#save-status').textContent = text; $('#save-status').style.color = error ? 'var(--bad)' : ''; }
function kindLabel(kind) { return kind === 'choice' ? 'décision' : kind === 'success' ? 'réussite' : 'échec'; }
function option(value, label) { const element = document.createElement('option'); element.value = value; element.textContent = label; return element; }
function uniqueId(base, values) { const used = new Set(values); let id = base; let index = 2; while (used.has(id)) id = `${base}-${index++}`; return id; }
function escapeHtml(value) { const span = document.createElement('span'); span.textContent = String(value ?? ''); return span.innerHTML; }

boot().catch((error) => setSaveStatus(error.message, true));
