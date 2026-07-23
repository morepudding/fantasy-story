const { selectActionShortcuts, evaluateConditions } = require('./action-shortcuts');

class SceneRuntime {
  constructor({ store, chapterRepository, diagnostics, schedule = (fn) => setTimeout(fn, 0) }) {
    Object.assign(this, { store, chapterRepository, diagnostics, schedule });
  }

  resolve(input) {
    const request = normalizeRequest(input);
    const stateBefore = this.store.read();
    const runBefore = stateBefore.narrative.activeRun;
    if (!runBefore || runBefore.status !== 'active') return { request, action:null, stateBefore, stateAfter:stateBefore, sceneEntries:[] };
    const chapter = this.chapterRepository.get(runBefore.chapterId);
    const scene = this.chapterRepository.getScene(runBefore.chapterId, runBefore.activeSceneId);
    const shortcutsBefore = selectActionShortcuts(scene, runBefore.worldState);
  const action = resolveAction(request, scene, shortcutsBefore);
    const evaluations = action ? evaluateConditions(runBefore.worldState, action.preconditions || action.conditions || []) : [];
    const allowed = !action || evaluations.every((item) => item.passed);
    const sceneEntries = [];
    const appliedEffects = [];
    const scriptedEvents = [];
    if (action && !allowed) {
      const error = new Error(`Action impossible : ${evaluations.filter((x) => !x.passed).map((x) => x.description).join(', ')}`);
      error.code = 'ACTION_PRECONDITION_FAILED'; throw error;
    }
    if (action && action.resolutionPolicy !== 'contested') {
      this.store.transaction((draft) => {
        const run = draft.narrative.activeRun;
        applyEffects(run.worldState, action.localEffects || {}, appliedEffects);
        for (const eventId of action.scriptedEvents || []) {
          run.pendingScriptedEvents ??= [];
          if (!run.pendingScriptedEvents.includes(eventId)) run.pendingScriptedEvents.push(eventId);
          scriptedEvents.push(eventId);
        }
        run.satisfiedActions ??= [];
        if (!run.satisfiedActions.includes(action.actionId || action.id)) run.satisfiedActions.push(action.actionId || action.id);
        deriveFacts(run.worldState);
        this.progress(draft, chapter, sceneEntries);
        return draft;
      });
    }
    const stateAfter = this.store.read();
    const activeScene = this.chapterRepository.getScene(stateAfter.narrative.activeRun.chapterId, stateAfter.narrative.activeRun.activeSceneId);
    const shortcutsAfter = selectActionShortcuts(activeScene, stateAfter.narrative.activeRun.worldState);
    const resolution = evaluateResolution(activeScene, stateAfter.narrative.activeRun.worldState);
    this.diagnostics.update({ lastSceneRuntimeTurn: {
      actionId: action?.actionId || action?.id || null,
      resolutionPolicy: action?.resolutionPolicy || (request.action ? null : 'free'),
      preconditionsEvaluated: evaluations,
      localEffectsApplied: appliedEffects,
      worldStateBefore: structuredClone(runBefore.worldState),
      worldStateAfter: structuredClone(stateAfter.narrative.activeRun.worldState),
      shortcutsBefore, shortcutsAfter,
      pendingScriptedEvents: structuredClone(stateAfter.narrative.activeRun.pendingScriptedEvents || []),
      sceneResolutionCriteria: resolution.criteria,
      nonProgressionReason: resolution.resolved ? null : resolution.reason,
      activeSceneNumber: activeScene.index,
      entryDelivered: Boolean(stateAfter.narrative.activeRun.sceneStates?.[activeScene.id]?.entryDelivered),
    }});
    return { request, action, stateBefore, stateAfter, sceneEntries, scriptedEvents };
  }

  afterPaigeResponse() {
    const entries=[];
    this.store.transaction((draft) => {
      const run=draft.narrative.activeRun;
      if (!run || run.status !== 'active') return draft;
      if ((run.pendingScriptedEvents || []).includes('owner_unreachable')) {
        run.pendingScriptedEvents=run.pendingScriptedEvents.filter((id)=>id!=='owner_unreachable');
        run.worldState.call ??= {};
        run.worldState.call.status='unreachable';
        run.worldState.ownerUnreachable=true;
        run.worldState.dramaticQuestionResolvable=true;
        run.establishedEvents.push({id:'owner_unreachable',description:"L'appel au propriétaire reste sans réponse et tombe sur la messagerie."});
      }
      const chapter=this.chapterRepository.get(run.chapterId);
      this.progress(draft,chapter,entries);
      return draft;
    });
    return entries;
  }

  progress(draft, chapter, entries) {
    const run=draft.narrative.activeRun;
    let scene=chapter.scenes.find((x)=>x.id===run.activeSceneId);
    const resolution=evaluateResolution(scene,run.worldState);
    run.lastResolutionEvaluation=resolution;
    if (!resolution.resolved) return;
    run.sceneStates ??= {};
    run.sceneStates[scene.id] ??= {entryDelivered:false,resolved:false};
    run.sceneStates[scene.id].resolved=true;
    if (!scene.nextSceneId) { run.status='completed'; return; }
    const previous=structuredClone(run.worldState);
    scene=chapter.scenes.find((x)=>x.id===scene.nextSceneId);
    run.activeSceneId=scene.id;
    run.worldState=mergeWorldState(scene.initialWorldState,previous);
    run.questionEvolution=null;
    run.sceneStates[scene.id] ??= {entryDelivered:false,resolved:false};
    if (!run.sceneStates[scene.id].entryDelivered) {
      const at=new Date().toISOString();
      draft.conversation.messages.push({role:'assistant',content:scene.opening,at,runId:run.id,sceneId:scene.id,canonicalOpening:true});
      run.sceneStates[scene.id].entryDelivered=true;
      entries.push({sceneId:scene.id,text:scene.opening});
    }
  }
}

function normalizeRequest(input) {
  if (typeof input === 'string') return { text:input.trim(), action:null };
  if (!input || typeof input !== 'object' || typeof input.text !== 'string') throw new Error('Entrée joueur invalide.');
  return {text:input.text.trim(),action:input.action && typeof input.action==='object'?structuredClone(input.action):null};
}
function resolveAction(request,scene,available) {
  const source=(candidate)=>candidate&&((scene.shortcuts||[]).find((x)=>(x.actionId||x.id)===(candidate.actionId||candidate.id))||candidate);
  if(request.action){const id=request.action.actionId||request.action.id;return (scene.shortcuts||[]).find((x)=>(x.actionId||x.id)===id)||null;}
  const normalized=request.text.toLowerCase();
  return source(available.find((x)=>x.inputText && normalized===x.inputText.toLowerCase())) || null;
}
function applyEffects(world,effects,applied){for(const [path,operation] of Object.entries(effects)){const parts=path.split('.');let target=world;for(const key of parts.slice(0,-1)){target[key]??={};target=target[key];}const key=parts.at(-1);if(operation?.remove){target[key]=(target[key]||[]).filter((x)=>x!==operation.remove);}else if(operation?.add){target[key]=[...new Set([...(target[key]||[]),operation.add])];}else target[key]=structuredClone(operation?.set!==undefined?operation.set:operation);applied.push({path,operation:structuredClone(operation),value:structuredClone(target[key])});}}
function deriveFacts(world){if(world.romainBookingShown&&world.bookingIdentityVisible&&world.bookingDatesVisible)world.romainBookingCredible=true;if(world.romainBookingShown&&world.paigeBookingShown)world.bothBookingsVisible=true;}
function evaluateResolution(scene,world){const criteria=(scene.resolutionCriteria||[]).map((item)=>({...item,passed:conditionValue(world,item.condition)}));return{resolved:criteria.length>0&&criteria.every((x)=>x.passed),criteria,reason:criteria.filter((x)=>!x.passed).map((x)=>x.label).join('; ')||null};}
function conditionValue(world,c){const value=c.path.split('.').reduce((v,k)=>v?.[k],world);if('equals'in c)return value===c.equals;if('includes'in c)return Array.isArray(value)&&value.includes(c.includes);if('notEquals'in c)return value!==c.notEquals;return Boolean(value);}
function mergeWorldState(initial,previous){const next=structuredClone(initial);next.romain.holding=structuredClone(previous.romain?.holding||next.romain.holding);next.objects={...next.objects,...structuredClone(previous.objects||{})};for(const key of ['romainBookingShown','romainBookingCredible','bookingIdentityVisible','bookingDatesVisible','nonThreatening','paigeBookingShown','bothBookingsVisible','call','ownerUnreachable','dramaticQuestionResolvable'])if(previous[key]!==undefined)next[key]=structuredClone(previous[key]);return next;}

module.exports={SceneRuntime,evaluateResolution,normalizeRequest};
