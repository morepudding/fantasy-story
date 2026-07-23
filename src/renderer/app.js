let state;
let inputMode = 'speech';
let activeVisualKey = '';
const DEFAULT_PORTRAIT = 'assets/paige-portrait-v2.png';
const $ = (selector) => document.querySelector(selector);

function setText(selector, value) { $(selector).textContent = value; }
function renderProfile() {
  const c = state.character;
  setText('#name', c.identity.name); setText('#header-name', c.identity.name);
  setText('#age', c.identity.age);
  setText('#occupation', c.identity.occupation); setText('#trust', c.relationship.trust);
  setText('#attraction', c.relationship.attraction);
  setText('#scene-location', c.scene.location); setText('#scene-time', `${c.scene.time} · ${c.scene.outfit}`);
  $('#trust-meter').style.width = `${c.relationship.trust}%`; $('#attraction-meter').style.width = `${c.relationship.attraction}%`;
  const relationMood = c.relationship.trust < 30 ? 'Sur ses gardes' : c.relationship.trust < 55 ? 'Méfiante, mais intriguée' : 'En confiance';
  setText('#relation-mood', relationMood); $('.relationship-card').title = `Confiance ${c.relationship.trust}% · Attirance ${c.relationship.attraction}%`;
  $('#traits').replaceChildren(...c.personality.traits.map((trait) => { const node = document.createElement('span'); node.className = 'trait'; node.textContent = trait; return node; }));
}
function parseMessageParts(content, role) {
  if (role === 'assistant' && !content.includes('*') && /^\s*—/m.test(content)) {
    return content.split(/\n\s*\n/).map((text) => text.trim()).filter(Boolean).map((text) => ({
      type: /^—/.test(text) ? 'speech' : 'action',
      text,
    }));
  }
  const parts = []; let last = 0; const actionPattern = /\*([^*]+)\*/g; let match;
  while ((match = actionPattern.exec(content))) {
    if (content.slice(last, match.index).trim()) parts.push({ type: 'speech', text: content.slice(last, match.index).trim() });
    if (match[1].trim()) parts.push({ type: 'action', text: match[1].trim() });
    last = actionPattern.lastIndex;
  }
  const tail = content.slice(last).trim();
  if (tail) parts.push(tail.startsWith('*') ? { type: 'action', text: tail.slice(1).trim() } : { type: 'speech', text: tail });
  if (!parts.length && content) parts.push({ type: 'speech', text: content });
  return parts;
}
function renderMessageContent(body, content, role = body.dataset.role) {
  body.replaceChildren();
  body.dataset.role = role;
  const parts = parseMessageParts(content, role);
  body.classList.toggle('action-only', parts.length > 0 && parts.every((part) => part.type === 'action'));
  for (const part of parts) {
    const block = document.createElement('span'); block.className = `message-part ${part.type}`;
    if (part.type === 'action') {
      const marker = document.createElement('small');
      const symbol = document.createElement('b'); symbol.textContent = role === 'user' ? '→' : '✦';
      const actor = document.createElement('span'); actor.textContent = role === 'user' ? 'Vous agissez' : 'Paige agit';
      marker.append(symbol, actor); block.append(marker);
    }
    const text = document.createElement(part.type === 'action' ? 'i' : 'span');
    text.className = part.type === 'speech' ? 'speech-text' : '';
    text.textContent = part.type === 'speech' ? part.text.replace(/^—\s*/, '') : part.text;
    block.append(text); body.append(block);
  }
}
function queueTypewriter(body, addition, { replace = false } = {}) {
  body.classList.add('is-typing');
  if (replace) {
    body.dataset.typewriterTarget = addition;
    body.dataset.typewriterShown = '';
  } else {
    body.dataset.typewriterTarget = `${body.dataset.typewriterTarget || ''}${addition}`;
  }
  if (body.typewriterTimer) return;
  const tick = () => {
    const target = body.dataset.typewriterTarget || '';
    let shown = body.dataset.typewriterShown || '';
    if (shown.length >= target.length) { body.typewriterTimer = null; body.classList.remove('is-typing'); return; }
    const next = target.slice(shown.length, shown.length + (target.length - shown.length > 32 ? 4 : 2));
    shown += next; body.dataset.typewriterShown = shown;
    renderMessageContent(body, shown);
    $('#messages').scrollTop = $('#messages').scrollHeight;
    const pause = /[.!?…]\s?$/.test(shown) ? 70 : /[,;:]\s?$/.test(shown) ? 34 : 12;
    body.typewriterTimer = setTimeout(tick, pause);
  };
  tick();
}
function finishTypewriter(body) {
  if (!body?.classList.contains('is-typing')) return;
  clearTimeout(body.typewriterTimer); body.typewriterTimer = null;
  body.dataset.typewriterShown = body.dataset.typewriterTarget || '';
  body.classList.remove('is-typing');
  renderMessageContent(body, body.dataset.typewriterShown);
}
function appendMessage(role, content, visual = null) {
  $('#empty-state')?.remove();
  const node = document.createElement('article'); node.className = `message ${role}`;
  if (role === 'assistant' && visual?.portrait?.src) node.style.setProperty('--message-avatar', `url("${visual.portrait.src}")`);
  const label = document.createElement('span'); label.className = 'label'; label.textContent = role === 'user' ? 'ROMAIN' : state.character.identity.name.toUpperCase();
  const body = document.createElement('div'); body.className = 'message-content'; body.dataset.raw = content; body.dataset.role = role; renderMessageContent(body, content, role);
  node.append(label, body); node.addEventListener('click',()=>finishTypewriter(body)); $('#messages').append(node); $('#messages').scrollTop = $('#messages').scrollHeight;
  return body;
}
function resetConversationView() {
  $('#messages').replaceChildren();
  window.liveReply = null;
}
function setConnection(kind, text) { $('#connection-dot').parentElement.className = `connection ${kind}`; setText('#connection-text', text); }

async function boot() {
  state = await window.candy.readCharacter(); renderProfile();
  const narrative = await window.candy.readNarrative();
  const lastAssistant = state.conversation.messages.findLastIndex((message) => message.role === 'assistant');
  state.conversation.messages.forEach((message, index) => appendMessage(message.role, message.content, index === lastAssistant ? narrative.visual : null));
  renderNarrative(narrative);
  const status = await window.candy.status(); if (status.connected) setConnection('online', 'Paige est là');
  installDevelopmentDiagnostics();
}

function renderNarrative(narrative) {
  renderVisual(narrative.visual || null);
  document.body.classList.toggle('narrative-mode', Boolean(narrative.active));
  $('.conversation').classList.toggle('narrative-active', Boolean(narrative.active));
  $('#narrative-bar').dataset.active = narrative.active ? 'true' : 'false';
  setText('#chapter-title', narrative.title || 'Sept nuits — Chapitre 1');
  setText('#scene-title', narrative.active ? narrative.terminal ? narrative.status === 'completed' ? 'Réussite' : 'Fin de route' : `Acte ${narrative.act?.index} · ${narrative.act?.title}` : 'Conversation libre');
  setText('#chapter-summary', narrative.ending?.summary || narrative.node?.title || '');
  $('#chapter-action').hidden = narrative.active;
  $('#chapter-menu').hidden = !narrative.active;
  $('#act-retry').hidden = !narrative.canRetryAct;
  $('#chapter-continue').hidden = !narrative.canContinueFreeChat;
  setText('#scene-dialogue-text', narrative.active ? narrative.node?.paigeText || narrative.ending?.summary || '' : '');
  const choices = narrative.choices || []; $('#choices').hidden = !choices.length;
  $('.composer-wrap').classList.toggle('narrative-active', narrative.active);
  $('#action-shortcuts').replaceChildren(...choices.map((choice,index)=>{const button=document.createElement('button');button.type='button';button.innerHTML=`<kbd>${index+1}</kbd><span></span>`;button.querySelector('span').textContent=choice.label;button.addEventListener('click',()=>playNarrativeChoice(choice.id));return button;}));
}

function renderVisual(visual) {
  const key = JSON.stringify(visual || null);
  if (key === activeVisualKey) return;
  activeVisualKey = key;
  const portrait = visual?.portrait;
  const portraitSrc = portrait?.src || DEFAULT_PORTRAIT;
  for (const selector of ['#profile-portrait', '#mobile-portrait', '#empty-portrait', '#scene-dialogue-portrait']) {
    const image = $(selector); if (!image || image.getAttribute('src') === portraitSrc) continue;
    image.src = portraitSrc; if (portrait?.alt && selector === '#profile-portrait') image.alt = portrait.alt;
    replayVisualAnimation(image, 'visual-image-swap');
  }
  const frame = $('#scene-visual'); const art = $('#scene-art'); const scene = visual?.scene;
  if (!scene) { frame.hidden = true; return; }
  const changed = art.getAttribute('src') !== scene.src;
  art.src = scene.src; art.alt = scene.alt || ''; art.style.objectPosition = scene.focus || '50% 50%';
  setText('#scene-visual-label', scene.label || '');
  frame.hidden = false;
  if (changed) replayVisualAnimation(frame, 'visual-scene-swap');
}
function replayVisualAnimation(node, className) { node.classList.remove(className); void node.offsetWidth; node.classList.add(className); }

$('#chapter-action').addEventListener('click', async () => {
  const narrative = await window.candy.startChapter();
  if (narrative.requiresAdultConfirmation) { $('#adult-warnings').textContent=(narrative.warnings||[]).join(' · ');$('#adult-gate').showModal();return; }
  resetConversationView(); if (narrative.opening) appendMessage('assistant', narrative.opening, narrative.visual); renderNarrative(narrative); state = await window.candy.readCharacter(); renderProfile();
});
$('#chapter-restart').addEventListener('click',async()=>{const narrative=await window.candy.restartChapter();resetConversationView();if(narrative.opening)appendMessage('assistant',narrative.opening,narrative.visual);renderNarrative(narrative);state=await window.candy.readCharacter();renderProfile();$('#chapter-menu').open=false;});
$('#act-retry').addEventListener('click',async()=>{const narrative=await window.candy.retryNarrativeAct();await reloadConversation();renderNarrative(narrative);});
$('#chapter-continue').addEventListener('click',async()=>{renderNarrative(await window.candy.continueFreeChat());state=await window.candy.readCharacter();renderProfile();$('#prompt').focus();});
$('#chapter-quit').addEventListener('click',async()=>{renderNarrative(await window.candy.quitChapter());$('#chapter-menu').open=false;});

async function playNarrativeChoice(choiceId) {
  const buttons=[...document.querySelectorAll('#action-shortcuts button')];buttons.forEach((button)=>button.disabled=true);
  try { const result=await window.candy.chooseNarrative(choiceId);appendMessage('user',result.playerText);appendMessage('assistant',result.paigeText,result.narrative.visual);renderNarrative(result.narrative);state=await window.candy.readCharacter();renderProfile();await refreshDevelopmentDiagnostics(); }
  catch(error){setConnection('error',error.message);buttons.forEach((button)=>button.disabled=false);}
}
async function reloadConversation(){state=await window.candy.readCharacter();resetConversationView();state.conversation.messages.forEach((message)=>appendMessage(message.role,message.content));renderProfile();}

$('#adult-confirm').addEventListener('change',(event)=>{$('#adult-start').disabled=!event.target.checked;});
$('#adult-gate-form').addEventListener('submit',async(event)=>{if(event.submitter?.value==='cancel')return;event.preventDefault();if(!$('#adult-confirm').checked)return;await window.candy.confirmAdultAccess();$('#adult-gate').close();const narrative=await window.candy.startChapter();resetConversationView();appendMessage('assistant',narrative.opening,narrative.visual);renderNarrative(narrative);state=await window.candy.readCharacter();renderProfile();});

window.candy.onEvent((event) => {
  if (event.type === 'status') setConnection(event.state === 'connected' ? 'online' : 'error', event.state === 'connected' ? 'Paige est là' : event.message || 'Paige est indisponible');
  if (event.type === 'delta' && window.liveReply) { window.liveReply.dataset.raw += event.text; queueTypewriter(window.liveReply,event.text); }
  if (event.type === 'replace' && window.liveReply) { window.liveReply.dataset.raw = event.text; queueTypewriter(window.liveReply,event.text,{replace:true}); }
});

$('#composer').addEventListener('submit', async (event) => {
  event.preventDefault(); const input = $('#prompt'); const draft = input.value.trim(); if (!draft) return; const text = inputMode === 'action' && !/^\*[^*]+\*$/.test(draft) ? `*${draft}*` : draft;
  appendMessage('user', text); input.value = ''; input.disabled = true; $('#send').disabled = true;
  const typing = document.createElement('p'); typing.className = 'typing'; typing.textContent = `${state.character.identity.name} écrit…`; $('#messages').append(typing);
  window.liveReply = appendMessage('assistant', '');
  try { const result = await window.candy.send(text); window.liveReply.dataset.raw = result.text; if ((window.liveReply.dataset.typewriterTarget||'') !== result.text) queueTypewriter(window.liveReply,result.text,{replace:true}); state = await window.candy.readCharacter(); renderNarrative(result.narrative); await refreshDevelopmentDiagnostics(); }
  catch (error) { const message = `Connexion impossible : ${error.message}`; window.liveReply.dataset.raw = message; renderMessageContent(window.liveReply, message); setConnection('error', 'Paige est indisponible'); }
  finally { typing.remove(); window.liveReply = null; input.disabled = false; $('#send').disabled = false; input.focus(); }
});

$('#prompt').addEventListener('input', (event) => {
  event.currentTarget.style.height = 'auto';
  event.currentTarget.style.height = `${Math.min(event.currentTarget.scrollHeight, 120)}px`;
});
$('#prompt').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); $('#composer').requestSubmit(); }
});
function setInputMode(mode) {
  inputMode = mode;
  document.querySelectorAll('.input-mode').forEach((button) => { const active = button.dataset.mode === mode; button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active)); });
  $('#prompt').placeholder = mode === 'action' ? 'Décrivez ce que vous faites…' : 'Dites quelque chose ou décrivez votre action…';
}
document.querySelectorAll('.input-mode').forEach((button) => button.addEventListener('click', () => { setInputMode(button.dataset.mode); $('#prompt').focus(); }));
document.addEventListener('keydown', (event) => { if (/^[1-4]$/.test(event.key) && !['INPUT','TEXTAREA'].includes(event.target.tagName)) $('#action-shortcuts button:nth-child('+event.key+')')?.click(); });

$('#edit-character').addEventListener('click', () => {
  const c = state.character; const form = $('#editor-form');
  form.elements.name.value = c.identity.name; form.elements.occupation.value = c.identity.occupation; form.elements.mood.value = c.scene.mood; form.elements.location.value = c.scene.location; form.elements.time.value = c.scene.time; form.elements.outfit.value = c.scene.outfit; form.elements.temperament.value = c.personality.traits.join(', '); $('#editor').showModal();
});
$('#profile-shortcut').addEventListener('click', () => $('#edit-character').click());
$('#header-profile').addEventListener('click', () => $('#edit-character').click());
$('#editor-form').addEventListener('submit', async (event) => {
  if (event.submitter.value === 'cancel') return; event.preventDefault(); const f = event.currentTarget.elements;
  state = await window.candy.updateCharacterProfile({ name: f.name.value.trim(), occupation: f.occupation.value.trim(), traits: f.temperament.value.split(',').map((x) => x.trim()).filter(Boolean), mood: f.mood.value.trim(), location: f.location.value.trim(), time: f.time.value.trim(), outfit: f.outfit.value.trim() });
  renderProfile(); $('#editor').close();
});

let diagnosticPanel;
async function installDevelopmentDiagnostics() {
  if (typeof window.candy.readDiagnostics !== 'function') return;
  $('#studio-shortcut').hidden=false;
  $('#studio-shortcut').addEventListener('click',()=>window.candy.openNarrativeStudio());
  diagnosticPanel = document.createElement('details');
  diagnosticPanel.id = 'development-diagnostics';
  diagnosticPanel.innerHTML = '<summary title="Outils de développement">Dev</summary><pre></pre>';
  document.body.append(diagnosticPanel);
  diagnosticPanel.addEventListener('toggle', () => { if (diagnosticPanel.open) refreshDevelopmentDiagnostics(); });
}
async function refreshDevelopmentDiagnostics() {
  if (!diagnosticPanel?.open) return;
  const data = await window.candy.readDiagnostics();
  diagnosticPanel.querySelector('pre').textContent = JSON.stringify(data, null, 2);
}
setInterval(async () => { try { renderNarrative(await window.candy.readNarrative()); } catch { /* fenêtre en fermeture */ } }, 1200);
boot();
