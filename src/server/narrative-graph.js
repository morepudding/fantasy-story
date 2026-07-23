const EFFECT_OPERATIONS = new Set(['set', 'add', 'remove']);

function validateNarrativeGraph(graph, { publish = true } = {}) {
  const errors = [];
  const warnings = [];
  const fail = (code, message, location = null) => errors.push({ code, message, location });
  const warn = (code, message, location = null) => warnings.push({ code, message, location });

  if (!graph || typeof graph !== 'object' || Array.isArray(graph)) {
    return { accepted: false, errors: [{ code: 'graph_type', message: 'Le chapitre doit être un objet.', location: null }], warnings, metrics: emptyMetrics() };
  }
  for (const key of ['id', 'title', 'globalPremise', 'entryNodeId']) if (!nonEmpty(graph[key])) fail('chapter_field', `${key} est obligatoire.`, key);
  if (graph.schemaVersion !== 2) fail('schema_version', 'schemaVersion doit valoir 2.', 'schemaVersion');
  if (!['general', '18+'].includes(graph.rating)) fail('rating', 'La classification doit être general ou 18+.', 'rating');
  if (graph.rating === '18+' && graph.participantsAllAdults !== true) fail('adult_cast', 'Un chapitre 18+ doit déclarer tous ses participants majeurs.', 'participantsAllAdults');
  if (!Array.isArray(graph.contentWarnings)) fail('content_warnings', 'contentWarnings doit être un tableau.', 'contentWarnings');
  if (!Array.isArray(graph.globalBoundaries)) fail('boundaries', 'globalBoundaries doit être un tableau.', 'globalBoundaries');
  if (!validWorldState(graph.initialWorldState)) fail('initial_world', 'initialWorldState est invalide.', 'initialWorldState');

  const prefixes = Array.isArray(graph.prefixes) ? graph.prefixes : [];
  const prefixIds = new Set();
  for (const [index, prefix] of prefixes.entries()) {
    if (!nonEmpty(prefix?.id) || !nonEmpty(prefix?.label) || !nonEmpty(prefix?.color)) fail('prefix', 'Chaque préfixe exige id, label et color.', `prefixes.${index}`);
    if (prefixIds.has(prefix?.id)) fail('duplicate_prefix', `Préfixe dupliqué : ${prefix?.id}`, `prefixes.${index}`);
    prefixIds.add(prefix?.id);
  }

  const acts = Array.isArray(graph.acts) ? graph.acts : [];
  const actIds = new Set();
  const actById = new Map();
  for (const [index, act] of acts.entries()) {
    if (!nonEmpty(act?.id) || !nonEmpty(act?.title) || !nonEmpty(act?.entryNodeId) || !nonEmpty(act?.goal) || !Number.isInteger(act?.index)) fail('act', 'Chaque acte exige id, index, title, entryNodeId et goal.', `acts.${index}`);
    if (actIds.has(act?.id)) fail('duplicate_act', `Acte dupliqué : ${act?.id}`, `acts.${index}`);
    actIds.add(act?.id); actById.set(act?.id, act);
  }
  if (acts.length !== 5) fail('act_count', 'La première aventure de Paige doit contenir cinq actes.', 'acts');
  const sortedActs = [...acts].sort((a, b) => a.index - b.index);
  sortedActs.forEach((act, index) => { if (act.index !== index + 1) fail('act_index', 'Les actes doivent être numérotés de 1 à 5.', `acts.${act.id}`); });

  const nodes = Array.isArray(graph.nodes) ? graph.nodes : [];
  const nodeById = new Map();
  for (const [index, node] of nodes.entries()) {
    const location = `nodes.${index}`;
    if (!nonEmpty(node?.id) || !nonEmpty(node?.actId) || !nonEmpty(node?.title) || !nonEmpty(node?.paigeText) || !nonEmpty(node?.designIntent)) fail('node', 'Chaque nœud exige id, actId, title, paigeText et designIntent.', location);
    if (!['choice', 'success', 'failure'].includes(node?.kind)) fail('node_kind', `Type de nœud invalide : ${node?.kind}`, location);
    if (nodeById.has(node?.id)) fail('duplicate_node', `Nœud dupliqué : ${node?.id}`, location);
    nodeById.set(node?.id, node);
    if (!actIds.has(node?.actId)) fail('node_act', `Acte inconnu : ${node?.actId}`, location);
    validateEffects(node?.entryEffects || {}, fail, `${location}.entryEffects`);
    const choices = Array.isArray(node?.choices) ? node.choices : [];
    if (node?.kind === 'choice' && (choices.length < 2 || choices.length > 4)) fail('choice_count', `${node?.id} doit proposer entre 2 et 4 choix.`, location);
    if (node?.kind !== 'choice' && choices.length) fail('terminal_choices', `${node?.id} est terminal et ne doit pas proposer de choix.`, location);
    if (node?.kind !== 'choice') validateTerminal(node, actIds, fail, location);
    const choiceIds = new Set();
    const labels = new Set();
    const texts = new Set();
    const targets = new Set();
    for (const [choiceIndex, choice] of choices.entries()) {
      const choiceLocation = `${location}.choices.${choiceIndex}`;
      for (const key of ['id', 'prefixId', 'label', 'playerText', 'targetNodeId', 'intent', 'consequence']) if (!nonEmpty(choice?.[key])) fail('choice_field', `${key} est obligatoire.`, choiceLocation);
      if (choiceIds.has(choice?.id)) fail('duplicate_choice', `Choix dupliqué dans ${node?.id} : ${choice?.id}`, choiceLocation);
      choiceIds.add(choice?.id);
      if (!prefixIds.has(choice?.prefixId)) fail('choice_prefix', `Préfixe inconnu : ${choice?.prefixId}`, choiceLocation);
      if (String(choice?.label || '').length > 90) warn('long_choice', `Le libellé « ${choice?.label} » dépasse 90 caractères.`, choiceLocation);
      const normalizedLabel = normalize(choice?.label);
      const normalizedText = normalize(choice?.playerText);
      if (labels.has(normalizedLabel)) warn('similar_choices', `Deux choix de ${node?.id} ont le même libellé.`, location);
      if (texts.has(normalizedText)) warn('similar_player_text', `Deux choix de ${node?.id} ont le même texte joueur.`, location);
      if (targets.has(choice?.targetNodeId)) warn('same_target', `Plusieurs choix de ${node?.id} mènent directement au même nœud.`, location);
      labels.add(normalizedLabel); texts.add(normalizedText); targets.add(choice?.targetNodeId);
      validateEffects(choice?.localEffects || {}, fail, `${choiceLocation}.localEffects`);
      validateRelationshipDelta(choice?.relationshipDelta, fail, `${choiceLocation}.relationshipDelta`);
      if (String(choice?.consequence || '').trim().length < 20) warn('thin_consequence', `La conséquence de ${choice?.id} est trop peu documentée.`, choiceLocation);
    }
  }

  if (!nodeById.has(graph.entryNodeId)) fail('entry_node', `Nœud d’entrée inconnu : ${graph.entryNodeId}`, 'entryNodeId');
  for (const act of acts) {
    const entry = nodeById.get(act.entryNodeId);
    if (!entry) fail('act_entry', `Entrée inconnue pour ${act.id} : ${act.entryNodeId}`, `acts.${act.id}`);
    else if (entry.actId !== act.id) fail('act_entry_scope', `L’entrée de ${act.id} appartient à ${entry.actId}.`, `acts.${act.id}`);
  }
  for (const node of nodes) {
    for (const choice of node.choices || []) {
      const target = nodeById.get(choice.targetNodeId);
      if (!target) fail('unknown_target', `Cible inconnue : ${choice.targetNodeId}`, `${node.id}.${choice.id}`);
      else {
        const fromAct = actById.get(node.actId)?.index;
        const toAct = actById.get(target.actId)?.index;
        // A terminal ending may be shared by several acts. Retrying still uses the
        // act where the terminal edge was taken, never the terminal's display act.
        if (target.kind === 'choice' && Number.isInteger(fromAct) && Number.isInteger(toAct) && (toAct < fromAct || toAct > fromAct + 1)) fail('act_direction', `${node.id} ne peut cibler ${target.id} depuis cet acte.`, `${node.id}.${choice.id}`);
      }
    }
  }

  const analysis = analyzeGraph(graph, nodeById);
  errors.push(...analysis.errors);
  warnings.push(...analysis.warnings);
  if (publish && analysis.metrics.successPathCount !== 2) fail('success_path_count', `Le graphe doit avoir exactement deux routes gagnantes, il en possède ${analysis.metrics.successPathCount}.`, 'nodes');
  if (publish && analysis.metrics.failureEndingCount < 10) fail('failure_ending_count', `Le graphe doit avoir au moins dix fins d’échec distinctes, il en possède ${analysis.metrics.failureEndingCount}.`, 'nodes');
  return { accepted: errors.length === 0, errors, warnings, metrics: analysis.metrics };
}

function analyzeGraph(graph, suppliedNodeById = null) {
  const nodeById = suppliedNodeById || new Map((graph.nodes || []).map((node) => [node.id, node]));
  const errors = [];
  const warnings = [];
  const state = new Map();
  const reachable = new Set();
  let cyclic = false;
  function visit(id) {
    if (state.get(id) === 1) { cyclic = true; return; }
    if (state.get(id) === 2) return;
    const node = nodeById.get(id); if (!node) return;
    state.set(id, 1); reachable.add(id);
    for (const choice of node.choices || []) visit(choice.targetNodeId);
    state.set(id, 2);
  }
  visit(graph.entryNodeId);
  if (cyclic) errors.push({ code: 'cycle', message: 'Le graphe contient au moins une boucle.', location: 'nodes' });
  for (const node of graph.nodes || []) if (!reachable.has(node.id)) errors.push({ code: 'unreachable', message: `Nœud inaccessible : ${node.id}`, location: node.id });

  const paths = [];
  if (!cyclic && nodeById.has(graph.entryNodeId)) enumerate(graph.entryNodeId, [], [], new Set());
  function enumerate(nodeId, choicePath, nodePath, guard) {
    if (guard.has(nodeId)) return;
    const node = nodeById.get(nodeId); if (!node) return;
    const nextGuard = new Set(guard); nextGuard.add(nodeId);
    const nextNodes = [...nodePath, nodeId];
    if (node.kind === 'success' || node.kind === 'failure') {
      paths.push({ outcome: node.kind, endingId: node.terminal?.endingId || node.id, choices: choicePath, nodes: nextNodes, length: choicePath.length });
      return;
    }
    if (!(node.choices || []).length) {
      errors.push({ code: 'dead_end', message: `Le nœud ${node.id} ne mène à aucune fin.`, location: node.id });
      return;
    }
    for (const choice of node.choices || []) enumerate(choice.targetNodeId, [...choicePath, choice.id], nextNodes, nextGuard);
  }

  const successPaths = paths.filter((path) => path.outcome === 'success');
  const failurePaths = paths.filter((path) => path.outcome === 'failure');
  const lengths = paths.map((path) => path.length);
  const failureDepths = failurePaths.map((path) => path.length);
  const failureDepthFrequency = new Map();
  for (const depth of failureDepths) failureDepthFrequency.set(depth, (failureDepthFrequency.get(depth) || 0) + 1);
  const mostCommonFailureDepth = Math.max(0, ...failureDepthFrequency.values());
  if (failurePaths.length >= 4 && mostCommonFailureDepth / failurePaths.length > 0.7) warnings.push({ code: 'clustered_failures', message: 'Plus de 70 % des routes d’échec ont la même profondeur.', location: 'nodes' });
  const prefixCounts = new Map(); let totalChoices = 0;
  for (const node of graph.nodes || []) for (const choice of node.choices || []) { totalChoices += 1; prefixCounts.set(choice.prefixId, (prefixCounts.get(choice.prefixId) || 0) + 1); }
  for (const [prefix, count] of prefixCounts) if (totalChoices >= 12 && count / totalChoices > 0.45) warnings.push({ code: 'prefix_imbalance', message: `Le préfixe ${prefix} représente plus de 45 % des choix.`, location: 'prefixes' });
  const successReachable = reverseReachable(nodeById, new Set((graph.nodes || []).filter((node) => node.kind === 'success').map((node) => node.id)));
  for (const id of reachable) {
    const node = nodeById.get(id);
    if (node?.kind === 'choice' && !canReachTerminal(id, nodeById)) errors.push({ code: 'no_terminal_path', message: `${id} ne peut atteindre aucune fin.`, location: id });
    if (node?.kind === 'choice' && !successReachable.has(id) && (node.choices || []).some((choice) => nodeById.get(choice.targetNodeId)?.kind === 'choice')) {
      // Une branche perdante longue est intentionnelle ; elle reste visible dans les métriques sans devenir une erreur.
    }
  }
  return {
    errors, warnings,
    metrics: {
      nodeCount: (graph.nodes || []).length,
      routeCount: paths.length,
      successPathCount: successPaths.length,
      failurePathCount: failurePaths.length,
      failureEndingCount: new Set(failurePaths.map((path) => path.endingId)).size,
      minPathLength: lengths.length ? Math.min(...lengths) : 0,
      maxPathLength: lengths.length ? Math.max(...lengths) : 0,
      averageFailureDepth: failureDepths.length ? Number((failureDepths.reduce((a, b) => a + b, 0) / failureDepths.length).toFixed(2)) : 0,
      winningPaths: successPaths.map((path) => ({ endingId: path.endingId, length: path.length, choices: path.choices, nodes: path.nodes })),
      paths,
    },
  };
}

function validateTerminal(node, actIds, fail, location) {
  const terminal = node?.terminal;
  if (!terminal || !nonEmpty(terminal.endingId) || !nonEmpty(terminal.reason) || !nonEmpty(terminal.outcomeSummary)) return fail('terminal', 'Une fin exige endingId, reason et outcomeSummary.', location);
  if (node.kind === 'failure' && (!nonEmpty(terminal.retryActId) || !actIds.has(terminal.retryActId))) fail('retry_act', `Acte de reprise invalide pour ${node.id}.`, location);
  if (node.kind === 'success' && terminal.retryActId != null) fail('success_retry', `Une réussite ne doit pas définir retryActId.`, location);
  validateRelationshipDelta(terminal.relationshipDelta, fail, `${location}.terminal.relationshipDelta`);
}

function validateEffects(effects, fail, location) {
  if (!effects || typeof effects !== 'object' || Array.isArray(effects)) return fail('effects', 'Les effets doivent être un objet.', location);
  for (const [path, operation] of Object.entries(effects)) {
    if (!nonEmpty(path) || !operation || typeof operation !== 'object' || Array.isArray(operation)) { fail('effect', `Effet invalide : ${path}`, location); continue; }
    const operations = Object.keys(operation).filter((key) => EFFECT_OPERATIONS.has(key));
    if (operations.length !== 1) fail('effect_operation', `${path} doit définir exactement une opération set, add ou remove.`, location);
  }
}

function validateRelationshipDelta(delta, fail, location) {
  if (delta == null) return;
  if (typeof delta !== 'object' || Array.isArray(delta)) return fail('relationship_delta', 'relationshipDelta doit être un objet.', location);
  for (const [key, value] of Object.entries(delta)) if (!['trust', 'attraction', 'irritation', 'curiosity', 'vulnerability'].includes(key) || !Number.isInteger(value) || value < -10 || value > 10) fail('relationship_delta', `Variation relationnelle invalide : ${key}`, location);
}

function reverseReachable(nodeById, starts) {
  const parents = new Map();
  for (const node of nodeById.values()) for (const choice of node.choices || []) { if (!parents.has(choice.targetNodeId)) parents.set(choice.targetNodeId, []); parents.get(choice.targetNodeId).push(node.id); }
  const seen = new Set(starts); const queue = [...starts];
  while (queue.length) for (const parent of parents.get(queue.shift()) || []) if (!seen.has(parent)) { seen.add(parent); queue.push(parent); }
  return seen;
}

function canReachTerminal(startId, nodeById) {
  const seen = new Set(); const queue = [startId];
  while (queue.length) {
    const id = queue.shift(); if (seen.has(id)) continue; seen.add(id);
    const node = nodeById.get(id); if (!node) continue;
    if (node.kind === 'success' || node.kind === 'failure') return true;
    queue.push(...(node.choices || []).map((choice) => choice.targetNodeId));
  }
  return false;
}

function validWorldState(world) {
  if (!world || typeof world !== 'object' || Array.isArray(world)) return false;
  if (!['zone', 'subzone', 'time', 'weather', 'distance'].every((key) => nonEmpty(world[key]))) return false;
  for (const who of ['paige', 'romain']) if (!nonEmpty(world[who]?.position) || !nonEmpty(world[who]?.posture) || !Array.isArray(world[who]?.holding)) return false;
  return world.objects && typeof world.objects === 'object' && world.access && typeof world.access === 'object' && Array.isArray(world.recentMovements) && (world.ongoingAction === null || typeof world.ongoingAction === 'string');
}

function emptyMetrics() { return { nodeCount: 0, routeCount: 0, successPathCount: 0, failurePathCount: 0, failureEndingCount: 0, minPathLength: 0, maxPathLength: 0, averageFailureDepth: 0, winningPaths: [], paths: [] }; }
function nonEmpty(value) { return typeof value === 'string' && value.trim().length > 0; }
function normalize(value) { return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(); }

module.exports = { analyzeGraph, validateNarrativeGraph, validWorldState };
