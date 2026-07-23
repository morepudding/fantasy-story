const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { validateNarrativeGraph } = require('./narrative-graph');
const { validateNarrativeTree } = require('./narrative-tree');
const { parseLastJsonObject } = require('./codex-client');

class NarrativeStudio {
  constructor({ dataDir, chapterRepository, store, codex, contentRoot = chapterRepository.contentRoot, seedRoot = path.join(__dirname, '..', '..', 'content', 'drafts') }) {
    Object.assign(this, { chapterRepository, store, codex, contentRoot });
    this.seedRoot = path.resolve(seedRoot);
    this.draftDir = path.join(dataDir, 'narrative-studio', 'drafts');
    this.backupDir = path.join(dataDir, 'narrative-studio', 'backups');
    fs.mkdirSync(this.draftDir, { recursive: true });
    fs.mkdirSync(this.backupDir, { recursive: true });
  }

  read(chapterId) {
    const draft = this.draftFile(chapterId);
    const seed = this.seedFile(chapterId);
    let graph; let source;
    if (fs.existsSync(draft)) { graph = JSON.parse(fs.readFileSync(draft, 'utf8')); source = 'draft'; }
    else if (fs.existsSync(seed)) { graph = JSON.parse(fs.readFileSync(seed, 'utf8')); source = 'seed'; }
    else { graph = this.chapterRepository.get(chapterId); source = 'canonical'; }
    if (graph.schemaVersion === 3 && !graph.chapterSummary) {
      const seedGraph = fs.existsSync(seed) ? JSON.parse(fs.readFileSync(seed, 'utf8')) : null;
      graph.chapterSummary = seedGraph?.chapterSummary || graph.globalPremise;
    }
    return { graph, report: validateStudioContent(graph), source, publishable: graph.schemaVersion !== 3 };
  }

  save(chapterId, graph) {
    if (graph?.id !== chapterId) throw new Error('Le brouillon ne correspond pas au chapitre.');
    atomicJsonWrite(this.draftFile(chapterId), graph);
    return { savedAt: new Date().toISOString(), report: validateStudioContent(graph) };
  }

  analyze(graph) { return validateStudioContent(graph); }

  publish(chapterId, { warningsAccepted = false } = {}) {
    const { graph } = this.read(chapterId);
    if (graph.schemaVersion === 3) throw codedError('RUNTIME_UPGRADE_REQUIRED', 'Ce brouillon minimal reste volontairement non publiable pendant la partie 1.');
    const report = validateNarrativeGraph(graph, { publish: true });
    if (!report.accepted) throw codedError('PUBLISH_BLOCKED', `Publication bloquée : ${report.errors.map((item) => item.message).join(' ')}`);
    if (report.warnings.length && !warningsAccepted) throw codedError('WARNINGS_NOT_ACCEPTED', 'Les avertissements éditoriaux doivent être acceptés explicitement.');
    const active = this.store.read().narrative.activeRun;
    if (active?.chapterId === chapterId) throw codedError('CHAPTER_IN_USE', 'Ce chapitre est actuellement joué. Quitte la partie avant de le publier.');
    const canonical = this.chapterRepository.fileFor(chapterId);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backup = path.join(this.backupDir, `${chapterId}-${stamp}.json`);
    if (fs.existsSync(canonical)) fs.copyFileSync(canonical, backup);
    atomicJsonWrite(canonical, graph);
    this.chapterRepository.invalidate(chapterId);
    return { publishedAt: new Date().toISOString(), backup, report };
  }

  async assist({ graph, nodeId = null, operation }) {
    const allowed = new Set(['critique_node', 'critique_graph', 'distinct_choices', 'failure_branch', 'fairness_pacing_paige']);
    if (!allowed.has(operation)) throw new Error('Opération d’assistance inconnue.');
    const node = nodeId ? graph.nodes?.find((item) => item.id === nodeId) : null;
    const report = validateStudioContent(graph);
    const input = [
      'Tu es consultant narratif. Réponds en français avec une proposition éditoriale seulement. Ne modifie aucun fichier.',
      'L’aventure met en scène Paige et Romain, adultes. Respecte consentement, causalité visible, choix distincts et voix directe de Paige.',
      `Opération : ${operation}.`, `Métriques : ${JSON.stringify(report.metrics)}.`,
      `Nœud ciblé : ${JSON.stringify(node)}.`, `Graphe : ${JSON.stringify(graph)}.`,
      'Retourne un JSON avec summary, rationale, risks et proposedChanges. Chaque changement doit décrire before et after afin que l’auteur décide manuellement.',
    ].join('\n');
    const outputSchema = { type: 'object', additionalProperties: false, required: ['summary', 'rationale', 'risks', 'proposedChanges'], properties: { summary: { type: 'string' }, rationale: { type: 'string' }, risks: { type: 'array', items: { type: 'string' } }, proposedChanges: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['field', 'before', 'after'], properties: { field: { type: 'string' }, before: { type: 'string' }, after: { type: 'string' } } } } } };
    const result = await this.codex.runStudioTurn({ input, outputSchema });
    return parseLastJsonObject(result.text, ['summary', 'rationale', 'risks', 'proposedChanges']);
  }

  draftFile(chapterId) { if (!/^[a-z0-9-]+$/i.test(chapterId || '')) throw new Error('Identifiant invalide.'); return path.join(this.draftDir, `${chapterId}.json`); }
  seedFile(chapterId) { if (!/^[a-z0-9-]+$/i.test(chapterId || '')) throw new Error('Identifiant invalide.'); return path.join(this.seedRoot, `${chapterId}.json`); }
}

function validateStudioContent(graph) { return graph?.schemaVersion === 3 ? validateNarrativeTree(graph, { publish: false }) : validateNarrativeGraph(graph, { publish: true }); }

function atomicJsonWrite(file, value) {
  const dir = path.dirname(file); fs.mkdirSync(dir, { recursive: true });
  const temp = path.join(dir, `.${path.basename(file)}.${process.pid}-${crypto.randomUUID()}.tmp`);
  let fd;
  try {
    fd = fs.openSync(temp, 'wx'); fs.writeFileSync(fd, `${JSON.stringify(value, null, 2)}\n`, 'utf8'); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined;
    JSON.parse(fs.readFileSync(temp, 'utf8'));
    try { fs.renameSync(temp, file); } catch (error) { if (!fs.existsSync(file)) throw error; fs.rmSync(file); fs.renameSync(temp, file); }
  } finally { if (fd !== undefined) fs.closeSync(fd); if (fs.existsSync(temp)) fs.rmSync(temp); }
}
function codedError(code, text) { const error = new Error(text); error.code = code; return error; }

module.exports = { NarrativeStudio, atomicJsonWrite };
