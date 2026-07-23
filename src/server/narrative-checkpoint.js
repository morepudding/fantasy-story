const Ajv = require('ajv');
const crypto = require('crypto');
const { CHECKPOINT_SCHEMA } = require('./narrative-checkpoint-schema');
const { normalizeText } = require('./state-schema');

const validateSchema = new Ajv({ allErrors: true, strict: false }).compile(CHECKPOINT_SCHEMA);
const FORBIDDEN_CONSEQUENCES = [/rapport sexuel/i, /nudit[eé]/i, /(?:elle|paige).*(?:embrasse|accepte le baiser)/i, /tombe amoureuse/i];
const WORLD_PATHS=new Set(['zone','subzone','time','weather','distance','paige.position','paige.posture','paige.holding','romain.position','romain.posture','romain.holding','ongoingAction','recentMovements']);

class NarrativeCheckpoint {
  constructor({ gateway, store, chapterRepository, diagnostics, clock = () => Date.now() }) {
    Object.assign(this, { gateway, store, chapterRepository, diagnostics, clock });
    this.running = false; this.lastAttemptSignature = null;
  }
  schedule() { setTimeout(() => this.runIfDue().catch(() => {}), 0); }
  async runIfDue() {
    if (this.running) return { ran: false, reason: 'running' };
    const state = this.store.read(); const run = state.narrative.activeRun;
    if (!run || run.status !== 'active') return { ran:false, reason:'inactive' };
    const chapter = this.chapterRepository.get(run.chapterId);
    const batch = state.narrative.pendingExchanges.filter((x) => x.runId === run.id && x.sceneId === run.activeSceneId);
    if (batch.length < chapter.checkpointEveryExchanges) return { ran:false, reason:'threshold' };
    const signature = batch.map((x) => x.id).join('|');
    if (signature === this.lastAttemptSignature) return { ran:false, reason:'already-attempted' };
    this.lastAttemptSignature = signature; this.running = true;
    const started = this.clock();
    try {
      const scene = this.chapterRepository.getScene(run.chapterId, run.activeSceneId);
      const metrics=this.diagnostics.read()||{}; const callCount=(metrics.modelCallCount||0)+1;
      this.diagnostics.update({ modelCallCount:callCount, averageModelCallsPerMessage:metrics.playerMessageCount?callCount/metrics.playerMessageCount:0 });
      const result = await this.gateway.runCheckpointTurn({ input: checkpointPrompt(batch[0].stateBefore, scene, batch, run.establishedEvents), outputSchema: CHECKPOINT_SCHEMA });
      this.diagnostics.update({ checkpointThreadId: result.threadId, rawNarrativePatch: result.text });
      let patch; try { patch = JSON.parse(result.text); } catch (error) { return this.fail('invalid_json', error.message); }
      const validation = validateNarrativePatch(patch, state, chapter, scene, batch);
      this.diagnostics.update({ lastNarrativePatch: patch, checkpointValidation: validation });
      if (!validation.accepted) return { applied:false, reason:validation.errors[0]?.code };
      this.store.transaction((draft) => applyNarrativePatch(draft, validation.patch, chapter, scene, batch));
      this.lastAttemptSignature = null;
      return { applied:true };
    } catch (error) { return this.fail('checkpoint_failed', error.message); }
    finally { this.running = false; this.diagnostics.update({ lastCheckpointDurationMs: this.clock() - started, pendingExchangeCount: this.store.read().narrative.pendingExchanges.length }); }
  }
  fail(code, message) { const validation={accepted:false,errors:[{code,message}]}; this.diagnostics.update({checkpointValidation:validation}); return {applied:false,reason:code}; }
}

function checkpointPrompt(stateBefore, scene, exchanges, establishedEvents) {
  return ['Analyse narrative privée. Retourne exclusivement le JSON conforme au schéma.', 'Ne transforme jamais une affirmation ou tentative de Romain en conséquence. Une conséquence doit être explicitement établie par la réponse de Paige et citer un ou plusieurs extraits textuels exacts; sépare plusieurs extraits par « ... ».', 'worldChanges met à jour uniquement un changement physique explicitement établi dans la prose visible de Paige. Une tentative écrite par Romain ne suffit jamais. Chemins autorisés: zone, subzone, time, weather, distance, paige.position, paige.posture, paige.holding, romain.position, romain.posture, romain.holding, ongoingAction, recentMovements.', 'RÈGLE MÉMOIRE STRICTE : memoryAdds concerne seulement un fait personnel durable sur Romain, utile dans une autre conversation après la fin du séjour, et directement dit par lui. Une réservation, une preuve, une position dans la maison, une procédure, une décision de Paige, une banalité ou une impression momentanée ne sont JAMAIS des souvenirs : retourne memoryAdds vide dans ce cas.', `État canonique avant le lot: ${JSON.stringify(stateBefore)}`, `Fiche active: ${JSON.stringify(scene)}`, `Échanges: ${JSON.stringify(exchanges.map(({id,userMessage,assistantResponse})=>({id,userMessage,assistantResponse})))}`, `Événements établis: ${JSON.stringify(establishedEvents)}`].join('\n');
}

function validateNarrativePatch(patch, state, chapter, scene, batch) {
  if (!validateSchema(patch)) return {accepted:false,errors:validateSchema.errors.map((e)=>({code:'schema',message:`${e.instancePath} ${e.message}`}))};
  const errors=[]; const byId=new Map(batch.map((x)=>[x.id,x]));
  const evidenceOk=(id,evidence)=>byId.has(id)&&String(evidence||'').split(/(?:\.\.\.|…)/).map(normalizeText).filter(Boolean).every((part)=>normalizeText(byId.get(id).assistantResponse).includes(part));
  for(const item of patch.playerAttempts) if(!byId.has(item.exchangeId)) errors.push({code:'unknown_exchange',message:item.exchangeId});
  for(const item of [...patch.consequences,...patch.narrativeEvents.map((x)=>({exchangeId:x.evidenceExchangeId,evidence:x.evidence,description:x.description}))]) {
    if(!evidenceOk(item.exchangeId,item.evidence)) errors.push({code:'unestablished_consequence',message:item.description});
    if(FORBIDDEN_CONSEQUENCES.some((p)=>p.test(item.description))) errors.push({code:'intimacy_boundary',message:item.description});
  }
  for(const change of patch.worldChanges){if(!WORLD_PATHS.has(change.path))errors.push({code:'world_path',message:change.path});if(!evidenceOk(change.evidenceExchangeId,change.evidence))errors.push({code:'world_without_evidence',message:change.path});if(change.path.endsWith('.holding')||change.path==='recentMovements'){if(!Array.isArray(change.value))errors.push({code:'world_type',message:change.path});}else if(!(typeof change.value==='string'||change.value===null))errors.push({code:'world_type',message:change.path});}
  if(patch.sceneResolution.resolved && !evidenceOk(patch.sceneResolution.evidenceExchangeId,patch.sceneResolution.evidence)) errors.push({code:'resolution_without_evidence',message:'Résolution non établie.'});
  const sceneCount=state.conversation.messages.filter((m)=>m.role==='user'&&m.runId===state.narrative.activeRun.id&&m.sceneId===scene.id).length;
  if(patch.sceneResolution.resolved && sceneCount < (scene.minimumExchanges||1)) errors.push({code:'scene_too_short',message:'La scène doit durer davantage.'});
  if(patch.activateNextSceneId !== (patch.sceneResolution.resolved ? scene.nextSceneId : null)) errors.push({code:'invalid_next_scene',message:'Transition invalide.'});
  for(const id of patch.revealableInfoAdds) { const secret=chapter.secrets[id]; if(!scene.unlockableInfoIds.includes(id)||!secret||scene.index<secret.minimumSceneIndex) errors.push({code:'locked_secret',message:id}); }
  const known=new Set(state.character.memories.map((m)=>normalizeText(m.content))); const local=new Set();
  for(const memory of patch.memoryAdds){ if(!byId.has(memory.sourceExchangeId)||memory.content.trim().length<12||/^paige\b/i.test(memory.content)||/porte|confirmation|r[eé]servation/i.test(memory.content)||/sc[eè]ne|proc[eé]dure|porte|confirmation/i.test(memory.durabilityReason)) errors.push({code:'invalid_memory',message:memory.content}); const key=normalizeText(memory.content); if(known.has(key)||local.has(key)) errors.push({code:'duplicate_memory',message:memory.content}); local.add(key); }
  if(patch.relationDelta) for(const key of ['trust','attraction','irritation','curiosity','vulnerability']) { const current=state.narrative.activeRun.dimensions[key]; const next=current+patch.relationDelta[key]; if(next<0||next>100) errors.push({code:'relation_bounds',message:key}); }
  return errors.length?{accepted:false,errors}:{accepted:true,errors:[],patch:structuredClone(patch)};
}

function applyNarrativePatch(draft, patch, chapter, scene, batch) {
  const run=draft.narrative.activeRun; const now=new Date().toISOString();
  run.playerAttempts.push(...patch.playerAttempts); run.consequences.push(...patch.consequences); run.establishedEvents.push(...patch.narrativeEvents); run.questionEvolution=patch.questionEvolution; run.stagnationCount=patch.stagnation?run.stagnationCount+1:0;
  if(patch.relationDelta) for(const key of ['trust','attraction','irritation','curiosity','vulnerability']) { run.dimensions[key]+=patch.relationDelta[key]; draft.character.relationship[key]=run.dimensions[key]; }
  run.revealableInfo=[...new Set([...run.revealableInfo,...patch.revealableInfoAdds])];
  for(const change of patch.worldChanges)setWorldValue(run.worldState,change.path,structuredClone(change.value));
  for(const m of patch.memoryAdds) { const exchange=batch.find((x)=>x.id===m.sourceExchangeId); draft.character.memories.push({id:crypto.randomUUID(),content:m.content,normalizedContent:normalizeText(m.content),createdAt:now,updatedAt:now,source:{userMessage:exchange.userMessage,assistantResponse:exchange.assistantResponse},durabilityReason:m.durabilityReason}); }
  const ids=new Set(batch.map((x)=>x.id)); draft.narrative.analyzedExchangeIds.push(...ids); draft.narrative.analyzedExchangeIds=[...new Set(draft.narrative.analyzedExchangeIds)]; draft.narrative.pendingExchanges=draft.narrative.pendingExchanges.filter((x)=>!ids.has(x.id));
  if(patch.sceneResolution.resolved) {
    if(scene.nextSceneId){ run.activeSceneId=scene.nextSceneId; run.questionEvolution=null; const next=chapter.scenes.find((x)=>x.id===scene.nextSceneId); run.worldState=structuredClone(next.initialWorldState); draft.conversation.messages.push({role:'assistant',content:next.opening,at:now,runId:run.id,sceneId:next.id,canonicalOpening:true}); }
    else { run.status='completed'; run.completedAt=now; run.conclusion=deriveConclusion(run.dimensions); run.consequenceSummary=patch.consequenceSummary||chapter.conclusions[run.conclusion]; }
  }
  return draft;
}
function setWorldValue(world,path,value){const parts=path.split('.');let target=world;for(const key of parts.slice(0,-1))target=target[key];target[parts.at(-1)]=value;}
function deriveConclusion(d){ if(d.attraction>=55&&d.trust>=50)return'attraction-with-tension'; if(d.trust>=55)return'beginning-trust'; return'cold-cohabitation'; }
module.exports={NarrativeCheckpoint,checkpointPrompt,validateNarrativePatch,applyNarrativePatch,deriveConclusion,setWorldValue};
