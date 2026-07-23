const fs = require('fs');
const path = require('path');
const { validateNarrativeGraph } = require('./narrative-graph');

class ChapterRepository {
  constructor({ contentRoot = path.join(__dirname, '..', '..', 'content', 'chapters') } = {}) {
    this.contentRoot = path.resolve(contentRoot);
    this.cache = new Map();
  }

  fileFor(chapterId) {
    if (!/^[a-z0-9-]+$/i.test(chapterId || '')) throw new Error('Identifiant de chapitre invalide.');
    return path.join(this.contentRoot, `${chapterId}.json`);
  }

  get(chapterId) {
    if (this.cache.has(chapterId)) return structuredClone(this.cache.get(chapterId));
    const graph = JSON.parse(fs.readFileSync(this.fileFor(chapterId), 'utf8'));
    const report = validateNarrativeGraph(graph, { publish: true });
    if (!report.accepted) throw new Error(`Graphe narratif invalide: ${report.errors.map((item) => item.message).join('; ')}`);
    this.cache.set(chapterId, graph);
    return structuredClone(graph);
  }

  getNode(chapterId, nodeId) {
    const node = this.get(chapterId).nodes.find((item) => item.id === nodeId);
    if (!node) throw new Error(`Nœud narratif inconnu: ${nodeId}`);
    return node;
  }

  getAct(chapterId, actId) {
    const act = this.get(chapterId).acts.find((item) => item.id === actId);
    if (!act) throw new Error(`Acte narratif inconnu: ${actId}`);
    return act;
  }

  invalidate(chapterId) { this.cache.delete(chapterId); }
}

function validateChapter(chapter) {
  const report = validateNarrativeGraph(chapter, { publish: true });
  if (!report.accepted) throw new Error(`Contenu de chapitre invalide: ${report.errors.map((item) => item.message).join('; ')}`);
  return chapter;
}

module.exports = { ChapterRepository, validateChapter };
