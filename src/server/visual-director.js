const fs = require('fs');
const path = require('path');

class VisualDirector {
  constructor({ contentRoot = path.join(__dirname, '..', '..', 'content', 'visuals') } = {}) {
    this.contentRoot = path.resolve(contentRoot);
    this.cache = new Map();
  }

  resolve(chapterId, { nodeId = null, actId = null, previousNodeId = null } = {}) {
    const manifest = this.read(chapterId);
    if (!manifest) return null;
    const cue = manifest.routes?.[nodeId]?.[previousNodeId] || manifest.nodes?.[nodeId] || manifest.acts?.[actId] || manifest.default || null;
    if (!cue) return null;
    const scene = cue.sceneId ? asset(manifest.scenes?.[cue.sceneId], cue.sceneId) : null;
    const portrait = cue.portraitId ? asset(manifest.portraits?.[cue.portraitId], cue.portraitId) : null;
    if (!scene && !portrait) return null;
    return {
      scene,
      portrait,
      transition: cue.transition || 'crossfade',
    };
  }

  read(chapterId) {
    if (!/^[a-z0-9-]+$/i.test(chapterId || '')) return null;
    if (this.cache.has(chapterId)) return this.cache.get(chapterId);
    const file = path.join(this.contentRoot, `${chapterId}.json`);
    if (!fs.existsSync(file)) { this.cache.set(chapterId, null); return null; }
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (manifest.schemaVersion !== 1 || manifest.chapterId !== chapterId) throw new Error(`Manifeste visuel invalide: ${chapterId}`);
    this.cache.set(chapterId, manifest);
    return manifest;
  }

  invalidate(chapterId) { this.cache.delete(chapterId); }
}

function asset(source, id) {
  if (!source) return null;
  const src = String(source.src || '').replace(/\\/g, '/');
  if (!src.startsWith('assets/visuals/') || src.includes('..') || src.startsWith('/')) throw new Error(`Chemin d’asset visuel invalide: ${id}`);
  return {
    id,
    src,
    alt: String(source.alt || ''),
    label: String(source.label || ''),
    focus: String(source.focus || '50% 50%'),
  };
}

module.exports = { VisualDirector };
