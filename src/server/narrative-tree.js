const NODE_KINDS = new Set(['choice', 'success', 'failure']);
const TREE_FIELDS = new Set(['schemaVersion', 'format', 'status', 'id', 'title', 'globalPremise', 'chapterSummary', 'rating', 'participantsAllAdults', 'contentWarnings', 'designRules', 'entryNodeId', 'acts', 'nodes']);
const ACT_FIELDS = new Set(['id', 'index', 'title', 'entryNodeId', 'summary']);
const NODE_FIELDS = new Set(['id', 'actId', 'kind', 'title', 'paigeText', 'choices', 'terminal']);
const CHOICE_FIELDS = new Set(['id', 'label', 'playerText', 'targetNodeId']);
const TERMINAL_FIELDS = new Set(['endingId', 'reason', 'outcomeSummary', 'retryActId']);

function validateNarrativeTree(tree, { publish = false } = {}) {
  const errors = [];
  const warnings = [];
  const fail = (code, message, location = null) => errors.push({ code, message, location });
  const warn = (code, message, location = null) => warnings.push({ code, message, location });

  if (!tree || typeof tree !== 'object' || Array.isArray(tree)) {
    return { accepted: false, errors: [{ code: 'tree_type', message: 'Le brouillon doit être un objet.', location: null }], warnings, metrics: emptyMetrics() };
  }
  if (tree.schemaVersion !== 3) fail('schema_version', 'schemaVersion doit valoir 3.', 'schemaVersion');
  if (tree.format !== 'branching-book') fail('format', 'Le format doit être branching-book.', 'format');
  rejectUnknownFields(tree, TREE_FIELDS, fail, 'tree');
  for (const key of ['id', 'title', 'globalPremise', 'chapterSummary', 'entryNodeId']) if (!nonEmpty(tree[key])) fail('tree_field', `${key} est obligatoire.`, key);
  if (!['draft', 'approved'].includes(tree.status)) fail('status', 'Le statut doit être draft ou approved.', 'status');
  if (!['general', '18+'].includes(tree.rating)) fail('rating', 'La classification doit être general ou 18+.', 'rating');
  if (tree.rating === '18+' && tree.participantsAllAdults !== true) fail('adult_cast', 'Tous les participants d’un scénario 18+ doivent être majeurs.', 'participantsAllAdults');
  if (!Array.isArray(tree.contentWarnings)) fail('content_warnings', 'contentWarnings doit être un tableau.', 'contentWarnings');
  if (!Array.isArray(tree.designRules) || !tree.designRules.every(nonEmpty)) fail('design_rules', 'designRules doit contenir les règles éditoriales du brouillon.', 'designRules');

  const acts = Array.isArray(tree.acts) ? tree.acts : [];
  const actIds = new Set(); const actById = new Map();
  for (const [index, act] of acts.entries()) {
    rejectUnknownFields(act, ACT_FIELDS, fail, `acts.${index}`);
    if (!nonEmpty(act?.id) || !Number.isInteger(act?.index) || !nonEmpty(act?.title) || !nonEmpty(act?.entryNodeId) || !nonEmpty(act?.summary)) fail('act', 'Chaque acte exige id, index, title, entryNodeId et summary.', `acts.${index}`);
    if (actIds.has(act?.id)) fail('duplicate_act', `Acte dupliqué : ${act?.id}`, `acts.${index}`);
    actIds.add(act?.id); actById.set(act?.id, act);
  }
  if (acts.length !== 5) fail('act_count', 'Sept jours avec Paige doit contenir cinq actes.', 'acts');
  [...acts].sort((a, b) => a.index - b.index).forEach((act, index) => { if (act.index !== index + 1) fail('act_index', 'Les actes doivent être numérotés de 1 à 5.', act.id); });

  const nodes = Array.isArray(tree.nodes) ? tree.nodes : [];
  const nodeById = new Map(); const choiceIds = new Set();
  for (const [nodeIndex, node] of nodes.entries()) {
    const location = `nodes.${nodeIndex}`;
    rejectUnknownFields(node, NODE_FIELDS, fail, location);
    if (!nonEmpty(node?.id) || !nonEmpty(node?.actId) || !nonEmpty(node?.title) || !nonEmpty(node?.paigeText)) fail('node', 'Chaque nœud exige id, actId, title et paigeText.', location);
    if (!NODE_KINDS.has(node?.kind)) fail('node_kind', `Type de nœud invalide : ${node?.kind}`, location);
    if (nodeById.has(node?.id)) fail('duplicate_node', `Nœud dupliqué : ${node?.id}`, location);
    nodeById.set(node?.id, node);
    if (!actIds.has(node?.actId)) fail('node_act', `Acte inconnu : ${node?.actId}`, location);
    const choices = Array.isArray(node?.choices) ? node.choices : [];
    if (node?.kind === 'choice' && (choices.length < 2 || choices.length > 4)) fail('choice_count', `${node?.id} doit proposer entre 2 et 4 choix.`, location);
    if (node?.kind !== 'choice' && choices.length) fail('terminal_choices', `${node?.id} est terminal et ne doit pas proposer de choix.`, location);
    if (node?.kind !== 'choice') validateTerminal(node, actIds, fail, location);
    const localLabels = new Set(); const localTargets = new Set();
    for (const [choiceIndex, choice] of choices.entries()) {
      const choiceLocation = `${location}.choices.${choiceIndex}`;
      rejectUnknownFields(choice, CHOICE_FIELDS, fail, choiceLocation);
      for (const key of ['id', 'label', 'playerText', 'targetNodeId']) if (!nonEmpty(choice?.[key])) fail('choice_field', `${key} est obligatoire.`, choiceLocation);
      if (choiceIds.has(choice?.id)) fail('duplicate_choice', `Choix dupliqué : ${choice?.id}`, choiceLocation);
      choiceIds.add(choice?.id);
      if (String(choice?.label || '').length > 78) warn('long_choice', `Le bouton « ${choice?.label} » dépasse 78 caractères.`, choiceLocation);
      const label = normalize(choice?.label);
      if (localLabels.has(label)) warn('similar_choices', `Deux choix de ${node?.id} ont le même libellé.`, location);
      if (localTargets.has(choice?.targetNodeId)) warn('same_target', `Deux choix de ${node?.id} mènent directement au même nœud.`, location);
      localLabels.add(label); localTargets.add(choice?.targetNodeId);
    }
  }

  if (!nodeById.has(tree.entryNodeId)) fail('entry_node', `Nœud d’entrée inconnu : ${tree.entryNodeId}`, 'entryNodeId');
  for (const act of acts) {
    const entry = nodeById.get(act.entryNodeId);
    if (!entry) fail('act_entry', `Entrée inconnue pour ${act.id}.`, act.id);
    else if (entry.actId !== act.id) fail('act_entry_scope', `L’entrée de ${act.id} appartient à ${entry.actId}.`, act.id);
  }
  for (const node of nodes) for (const choice of node.choices || []) {
    const target = nodeById.get(choice.targetNodeId);
    if (!target) { fail('unknown_target', `Cible inconnue : ${choice.targetNodeId}`, `${node.id}.${choice.id}`); continue; }
    if (target.kind === 'choice') {
      const fromAct = actById.get(node.actId)?.index; const toAct = actById.get(target.actId)?.index;
      if (toAct < fromAct || toAct > fromAct + 1) fail('act_direction', `${node.id} ne peut cibler ${target.id}.`, `${node.id}.${choice.id}`);
    }
  }

  const analysis = analyzeNarrativeTree(tree, nodeById);
  errors.push(...analysis.errors); warnings.push(...analysis.warnings);
  if (analysis.metrics.successPathCount !== 2) fail('success_path_count', `Le brouillon doit avoir exactement deux routes gagnantes, il en possède ${analysis.metrics.successPathCount}.`, 'nodes');
  if (analysis.metrics.failureEndingCount < 10) fail('failure_ending_count', `Le brouillon doit avoir au moins dix fins d’échec distinctes, il en possède ${analysis.metrics.failureEndingCount}.`, 'nodes');
  if (publish && tree.status !== 'approved') fail('draft_not_approved', 'Le brouillon doit être approuvé avant publication.', 'status');
  return { accepted: errors.length === 0, errors, warnings, metrics: analysis.metrics };
}

function analyzeNarrativeTree(tree, suppliedNodeById = null) {
  const nodes = Array.isArray(tree?.nodes) ? tree.nodes : [];
  const nodeById = suppliedNodeById || new Map(nodes.map((node) => [node.id, node]));
  const errors = []; const warnings = []; const state = new Map(); const reachable = new Set(); let cyclic = false;
  function visit(id) {
    if (state.get(id) === 1) { cyclic = true; return; }
    if (state.get(id) === 2) return;
    const node = nodeById.get(id); if (!node) return;
    state.set(id, 1); reachable.add(id);
    for (const choice of node.choices || []) visit(choice.targetNodeId);
    state.set(id, 2);
  }
  visit(tree.entryNodeId);
  if (cyclic) errors.push({ code: 'cycle', message: 'Le brouillon contient au moins une boucle.', location: 'nodes' });
  for (const node of nodes) if (!reachable.has(node.id)) errors.push({ code: 'unreachable', message: `Nœud inaccessible : ${node.id}`, location: node.id });

  const paths = [];
  if (!cyclic && nodeById.has(tree.entryNodeId)) enumerate(tree.entryNodeId, [], [], new Set());
  function enumerate(nodeId, choicePath, nodePath, guard) {
    if (guard.has(nodeId) || paths.length > 100000) return;
    const node = nodeById.get(nodeId); if (!node) return;
    const nextGuard = new Set(guard); nextGuard.add(nodeId); const nextNodes = [...nodePath, nodeId];
    if (node.kind === 'success' || node.kind === 'failure') {
      paths.push({ outcome: node.kind, endingId: node.terminal?.endingId || node.id, choices: choicePath, nodes: nextNodes, length: choicePath.length }); return;
    }
    if (!(node.choices || []).length) { errors.push({ code: 'dead_end', message: `${node.id} ne mène à aucune fin.`, location: node.id }); return; }
    for (const choice of node.choices || []) enumerate(choice.targetNodeId, [...choicePath, choice.id], nextNodes, nextGuard);
  }
  if (paths.length > 100000) errors.push({ code: 'route_limit', message: 'Le brouillon dépasse 100 000 routes.', location: 'nodes' });
  const successPaths = paths.filter((path) => path.outcome === 'success'); const failurePaths = paths.filter((path) => path.outcome === 'failure');
  const lengths = paths.map((path) => path.length); const failureDepths = failurePaths.map((path) => path.length);
  const immediateFailures = failurePaths.filter((path) => path.length <= 2).length;
  if (failurePaths.length && immediateFailures / failurePaths.length > 0.45) warnings.push({ code: 'too_many_fast_failures', message: 'Plus de 45 % des routes échouent en deux décisions ou moins.', location: 'nodes' });
  return { errors, warnings, metrics: {
    nodeCount: nodes.length, routeCount: paths.length, successPathCount: successPaths.length,
    failurePathCount: failurePaths.length, failureEndingCount: new Set(failurePaths.map((path) => path.endingId)).size,
    minPathLength: lengths.length ? Math.min(...lengths) : 0, maxPathLength: lengths.length ? Math.max(...lengths) : 0,
    averageFailureDepth: failureDepths.length ? Number((failureDepths.reduce((a, b) => a + b, 0) / failureDepths.length).toFixed(2)) : 0,
    winningPaths: successPaths.map((path) => ({ endingId: path.endingId, length: path.length, choices: path.choices, nodes: path.nodes })), paths,
  } };
}

function validateTerminal(node, actIds, fail, location) {
  const terminal = node?.terminal;
  if (!terminal || !nonEmpty(terminal.endingId) || !nonEmpty(terminal.reason) || !nonEmpty(terminal.outcomeSummary)) return fail('terminal', 'Une fin exige endingId, reason et outcomeSummary.', location);
  rejectUnknownFields(terminal, TERMINAL_FIELDS, fail, `${location}.terminal`);
  if (node.kind === 'failure' && (!nonEmpty(terminal.retryActId) || !actIds.has(terminal.retryActId))) fail('retry_act', `Acte de reprise invalide pour ${node.id}.`, location);
  if (node.kind === 'success' && terminal.retryActId != null) fail('success_retry', 'Une réussite ne doit pas définir retryActId.', location);
}

function emptyMetrics() { return { nodeCount: 0, routeCount: 0, successPathCount: 0, failurePathCount: 0, failureEndingCount: 0, minPathLength: 0, maxPathLength: 0, averageFailureDepth: 0, winningPaths: [], paths: [] }; }
function nonEmpty(value) { return typeof value === 'string' && value.trim().length > 0; }
function normalize(value) { return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(); }
function rejectUnknownFields(value, allowed, fail, location) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  for (const key of Object.keys(value)) if (!allowed.has(key)) fail('unknown_field', `Le champ ${key} n’appartient pas au format livre-jeu minimal.`, `${location}.${key}`);
}

module.exports = { analyzeNarrativeTree, validateNarrativeTree };
