'use strict';
const $ = i => document.getElementById(i); let tab = null, st = null, on = true;
const ask = async (id, m) => { try { return await chrome.tabs.sendMessage(id, m); } catch { return null; } };
async function find() {
  const tabs = await chrome.tabs.query({}); tabs.sort((a, b) => b.active - a.active);
  const all = await Promise.all(tabs.map(async t => [t.id, await Promise.race([ask(t.id, {}), new Promise(r => setTimeout(r, 400))])]));
  return all.find(([, s]) => s && s.active) || [null, null];
}
function draw() {
  $('room').disabled = !on || !st || st.saving; $('snap').disabled = $('ninja').disabled = $('portal').disabled = !on || !st || st.saving || !st.hasRoom;
  $('room').textContent = st && st.hasRoom ? 'Retake empty room' : 'Save empty room'; $('snap').textContent = st && st.gone ? 'Snap back' : 'Snap';
  $('room').className = st && !st.hasRoom ? 'main' : ''; $('snap').className = st && st.hasRoom ? 'main' : ''; $('level').value = st ? st.level : 0;
  $('msg').textContent = !on ? 'Snap is off. If you turn it on during a call, turn your camera off and on again.' : !st ? 'Open Google Meet, Zoom or Teams in the browser and turn on your camera. If a call was already open, reload it.'
    : st.saving ? 'Step out of view and keep the laptop still.' : st.gone ? 'You’re gone. Snap again to come back.' : st.note || (st.hasRoom ? 'Ready. Snap your fingers or use a hand pose.' : 'Camera found. Save your empty room first.');
}
async function tick() { if (tab !== null) st = await ask(tab, {}); if (!st) [tab, st] = await find(); draw(); setTimeout(tick, 200); }
for (const b of ['room', 'snap', 'ninja', 'portal']) $(b).onclick = async () => { if (tab !== null) { st = await ask(tab, { cmd: b }); draw(); } };
chrome.storage.local.get({ enabled: true, listen: true, hands: true, sensitivity: .5, volume: .6 }).then(s => { on = s.enabled; $('enabled').checked = s.enabled; $('listen').checked = s.listen; $('hands').checked = s.hands; $('sensitivity').value = s.sensitivity; $('volume').value = s.volume; tick(); });
$('enabled').onchange = e => { on = e.target.checked; chrome.storage.local.set({ enabled: on }); draw(); };
$('listen').onchange = e => chrome.storage.local.set({ listen: e.target.checked });
$('hands').onchange = e => chrome.storage.local.set({ hands: e.target.checked });
$('volume').onchange = e => chrome.storage.local.set({ volume: +e.target.value });
$('sensitivity').onchange = e => chrome.storage.local.set({ sensitivity: +e.target.value });
