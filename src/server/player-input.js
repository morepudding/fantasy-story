function parsePlayerInput(text){
  const raw=String(text||'').trim(); const actions=[]; const speech=[]; let last=0; const re=/\*([^*]+)\*/g; let match;
  while((match=re.exec(raw))){const spoken=raw.slice(last,match.index).trim();if(spoken)speech.push(spoken);if(match[1].trim())actions.push(match[1].trim());last=re.lastIndex;}
  const tail=raw.slice(last).trim();if(tail)speech.push(tail);
  return {raw,mode:actions.length&&speech.length?'combined':actions.length?'action':'speech',actions,speech};
}
module.exports={parsePlayerInput};
