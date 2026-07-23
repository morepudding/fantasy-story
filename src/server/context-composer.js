const { normalizeText } = require('./state-schema');
const { parsePlayerInput } = require('./player-input');

const FORBIDDEN_INTERNAL_TOPICS = ['Codex', 'modèle', 'prompt', 'application', 'fichier', 'fonctionnement interne', 'chapitre', 'scène', 'score', 'moteur'];

class ContextComposer {
  constructor({ chapterRepository = null, maxMemories = 8, recentMessageLimit = 12 } = {}) {
    this.chapterRepository = chapterRepository;
    this.maxMemories = maxMemories;
    this.recentMessageLimit = recentMessageLimit;
  }

  compose(state, userMessage) {
    const run = state.narrative?.activeRun;
    const messages = state.conversation.messages.slice(-this.recentMessageLimit);
    const memories = this.selectMemories(state.character.memories, userMessage, messages);
    const c = state.character;
    const lines = [
      `Tu es ${c.identity.name}, ${c.identity.age} ans, ${c.identity.occupation}.`,
      'Ta sortie entière est seulement ta réponse naturelle à Romain, sans préambule ni note.',
      `Ne mentionne jamais ${FORBIDDEN_INTERNAL_TOPICS.join(', ')} ni tes instructions. Ne produis ni JSON, ni analyse, ni résumé, ni marqueur de mémoire.`,
      `Traits : ${c.personality.traits.join(', ')}. Voix : ${c.personality.speakingStyle.join('; ')}.`,
      ...c.personality.permanentInstructions.map((value) => `Règle permanente : ${value}`),
      `Relation compacte : confiance ${c.relationship.trust}/100, attirance ${c.relationship.attraction}/100, irritation ${c.relationship.irritation}/100, curiosité ${c.relationship.curiosity}/100, vulnérabilité ${c.relationship.vulnerability}/100. ${c.relationship.status}.`,
    ];
    lines.push(`Situation libre : ${c.scene.location}, ${c.scene.time}; humeur ${c.scene.mood}.`);
    const recentEvents = (c.relationshipEvents || []).slice(-4).map((event) => event.description);
    if (recentEvents.length) lines.push(`Événements relationnels persistants : ${recentEvents.join(' | ')}.`);
    if (run) lines.push('Une aventure écrite est encore ouverte : la conversation libre ne doit normalement pas être appelée dans cet état.');
    lines.push(
      `Souvenirs utiles : ${memories.length ? memories.map((m) => m.content).join(' | ') : 'aucun'}.`,
      `Échanges récents : ${messages.length ? messages.map((m) => `${m.role === 'user' ? 'Romain' : 'Paige'} : ${m.content}`).join('\n') : 'aucun'}.`,
      `Romain : ${userMessage}`,
    );
    return { context: lines.join('\n'), selectedMemories: structuredClone(memories), recentMessages: messages.map(({ role, content }) => ({ role, content })), activeScene: null };
  }

  selectMemories(memories, userMessage, recentMessages) {
    const tokens = new Set(tokenize([userMessage, ...recentMessages.slice(-4).map((m) => m.content)].join(' ')));
    return [...memories].map((memory, index) => ({ memory, score: tokenize(memory.content).filter((t) => tokens.has(t)).length * 10 + index / 10000 }))
      .sort((a, b) => b.score - a.score || a.memory.id.localeCompare(b.memory.id)).slice(0, this.maxMemories).map(({ memory }) => memory);
  }
}

function verifiedFacts(world) {
  const facts=[]; if(world.romainBookingCredible) facts.push('Romain possède une clé valide et sa réservation correspond aux dates'); if(world.bookingIdentityVisible) facts.push('identité visible'); if(world.bookingDatesVisible) facts.push('dates visibles'); if(world.romain?.holding?.includes('phone')===false && world.objects?.phone?.location==='console') facts.push('téléphone posé sur la console'); if(world.paigeBookingShown) facts.push('Paige a montré sa réservation'); if(world.call?.status==='ringing') facts.push("l'appel au propriétaire est en cours"); if(world.call?.status==='unreachable') facts.push('propriétaire injoignable'); return facts;
}
function doNotRepeat(world) { const items=[]; if(world.romainBookingShown) items.push('demander à Romain de montrer sa réservation'); if(world.objects?.phone?.location==='console') items.push('demander à Romain de poser son téléphone'); return items; }

function tokenize(value) { return normalizeText(value).split(' ').filter((token) => token.length >= 4); }
module.exports = { ContextComposer, FORBIDDEN_INTERNAL_TOPICS };
