const SCHEMA_VERSION = 5;
const RELATION_KEYS = ['trust', 'attraction', 'irritation', 'curiosity', 'vulnerability'];

function nowIso() { return new Date().toISOString(); }
function createNarrativeState() { return { activeRun: null }; }

function createDefaultState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    revision: 0,
    updatedAt: nowIso(),
    contentConsent: { adultConfirmedAt: null },
    character: {
      identity: { name: 'Paige', age: 27, occupation: 'hacker indépendante' },
      personality: {
        traits: ['directe', 'observatrice', 'sûre d’elle', 'méfiante', 'difficile à impressionner'],
        speakingStyle: ['français naturel et contemporain', 'phrases plutôt courtes', 'humour sec occasionnel', 'franche sans devenir caricaturale'],
        permanentInstructions: ['Rester Paige à chaque réponse.', 'Ne jamais adopter un ton d’assistante.', 'Distinguer toujours attirance, confiance et consentement.'],
      },
      relationship: { trust: 34, attraction: 48, irritation: 18, curiosity: 42, vulnerability: 12, status: 'elle apprend encore à connaître Romain' },
      scene: { location: 'appartement de Paige', time: 'soirée', outfit: 'tenue noire', mood: 'curieuse' },
      memories: [],
      relationshipEvents: [],
    },
    conversation: { threadId: null, messages: [] },
    narrative: createNarrativeState(),
    recoveryEvents: [],
  };
}

function migrateState(input) {
  if (!input || typeof input !== 'object') return createDefaultState();
  if (input.schemaVersion === SCHEMA_VERSION) return input;
  if ([2, 3, 4].includes(input.schemaVersion)) {
    const next = structuredClone(input);
    const hadRun = Boolean(next.narrative?.activeRun);
    next.schemaVersion = SCHEMA_VERSION;
    next.contentConsent = { adultConfirmedAt: null };
    next.narrative = createNarrativeState();
    next.recoveryEvents = Array.isArray(next.recoveryEvents) ? next.recoveryEvents : [];
    if (hadRun) next.recoveryEvents.push({ type: 'narrative_v4_reset', at: nowIso(), reason: 'Le scénario écrit V1 remplace les anciennes scènes cumulatives.' });
    return next;
  }
  if (input.version === 1 && input.character) {
    const base = createDefaultState();
    const old = input.character;
    base.character.identity = { name: old.name || 'Paige', age: old.identity?.age ?? 27, occupation: old.identity?.occupation || base.character.identity.occupation };
    base.character.relationship = { ...base.character.relationship, trust: old.relationship?.trust ?? 34, attraction: old.relationship?.attraction ?? 48, status: `niveau historique ${old.relationship?.level ?? 1}` };
    base.character.scene = { ...base.character.scene, ...(old.scene || {}) };
    base.character.memories = (old.memories_about_user || []).map((content, index) => ({ id: `migrated-${index + 1}`, content: String(content), normalizedContent: normalizeText(content), createdAt: nowIso(), updatedAt: nowIso(), source: { userMessage: 'Migration depuis Candy v1', assistantResponse: null } }));
    base.conversation.threadId = input.codexThreadId || null;
    base.conversation.messages = Array.isArray(input.messages) ? input.messages.slice(-120) : [];
    return base;
  }
  throw new Error('Version de données Candy non prise en charge.');
}

function validateCanonicalState(state) {
  const errors = [];
  const fail = (message) => errors.push(message);
  if (!state || typeof state !== 'object' || Array.isArray(state)) fail('state doit être un objet');
  if (state?.schemaVersion !== SCHEMA_VERSION) fail(`schemaVersion doit valoir ${SCHEMA_VERSION}`);
  if (!Number.isInteger(state?.revision) || state.revision < 0) fail('revision invalide');
  if (!isIsoDate(state?.updatedAt)) fail('updatedAt invalide');
  if (!(state?.contentConsent?.adultConfirmedAt === null || isIsoDate(state?.contentConsent?.adultConfirmedAt))) fail('contentConsent invalide');
  const c = state?.character;
  if (!nonEmpty(c?.identity?.name) || !Number.isInteger(c?.identity?.age) || !nonEmpty(c?.identity?.occupation)) fail('identity invalide');
  if (!Array.isArray(c?.personality?.traits) || !Array.isArray(c?.personality?.speakingStyle) || !Array.isArray(c?.personality?.permanentInstructions)) fail('personality invalide');
  for (const dimension of RELATION_KEYS) if (!boundedNumber(c?.relationship?.[dimension], 0, 100)) fail(`relationship.${dimension} invalide`);
  if (!nonEmpty(c?.relationship?.status)) fail('relationship.status invalide');
  for (const key of ['location', 'time', 'outfit', 'mood']) if (!nonEmpty(c?.scene?.[key])) fail(`scene.${key} invalide`);
  if (!Array.isArray(c?.memories) || !Array.isArray(c?.relationshipEvents)) fail('mémoire personnage invalide');
  if (!state?.conversation || !Array.isArray(state.conversation.messages) || !(state.conversation.threadId === null || nonEmpty(state.conversation.threadId))) fail('conversation invalide');
  else state.conversation.messages.forEach((message, index) => { if (!['user', 'assistant'].includes(message?.role) || !nonEmpty(message?.content) || !isIsoDate(message?.at)) fail(`message ${index} invalide`); });
  validateNarrative(state?.narrative, fail);
  if (!Array.isArray(state?.recoveryEvents)) fail('recoveryEvents doit être un tableau');
  if (errors.length) throw new Error(`État canonique invalide: ${errors.join('; ')}`);
  return state;
}

function validateNarrative(narrative, fail) {
  if (!narrative || !Object.prototype.hasOwnProperty.call(narrative, 'activeRun')) return fail('narrative invalide');
  if (narrative.activeRun === null) return;
  const run = narrative.activeRun;
  if (![run.id, run.chapterId, run.activeNodeId, run.activeActId, run.status, run.startedAt].every(nonEmpty)) fail('activeRun invalide');
  if (!['active', 'completed', 'failed'].includes(run.status)) fail('activeRun.status invalide');
  if (!Array.isArray(run.choiceHistory) || !Array.isArray(run.actSnapshots)) fail('activeRun collections invalides');
  if (!validWorldState(run.worldState)) fail('activeRun.worldState invalide');
  for (const dimension of RELATION_KEYS) if (!boundedNumber(run.dimensions?.[dimension], 0, 100)) fail(`activeRun.dimensions.${dimension} invalide`);
  if (!(run.ending === null || typeof run.ending === 'object')) fail('activeRun.ending invalide');
}

function validWorldState(world) {
  return Boolean(world && typeof world === 'object' && !Array.isArray(world));
}

function compactStateBefore(state) {
  return { schemaVersion: state.schemaVersion, relationship: structuredClone(state.character.relationship), memories: structuredClone(state.character.memories), activeRun: structuredClone(state.narrative.activeRun) };
}

function nonEmpty(value) { return typeof value === 'string' && value.trim().length > 0; }
function boundedNumber(value, min, max) { return Number.isFinite(value) && value >= min && value <= max; }
function isIsoDate(value) { return typeof value === 'string' && !Number.isNaN(Date.parse(value)); }
function normalizeText(value) { return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(); }

module.exports = { SCHEMA_VERSION, RELATION_KEYS, compactStateBefore, createDefaultState, createNarrativeState, migrateState, normalizeText, validateCanonicalState, validWorldState };
