'use strict';
const $ = i => document.getElementById(i); let tab = null, st = null, on = true, front = null, newer = '', stale = null, looked = false;
const ask = async (id, m) => { try { return await chrome.tabs.sendMessage(id, m); } catch { return null; } };
async function find() {
  const tabs = await chrome.tabs.query({}); tabs.sort((a, b) => b.active - a.active);
  const all = await Promise.all(tabs.map(async t => [t.id, await Promise.race([ask(t.id, {}), new Promise(r => setTimeout(r, 1300))])]));
  const [here] = await chrome.tabs.query({ active: true, currentWindow: true }), mine = here && all.find(([id]) => id === here.id); stale = mine && !mine[1] && here.status === 'complete' ? here.id : null; looked = true;
  front = tabs.length ? all.filter((_, i) => tabs[i].active).map(([, s]) => s).sort((a, b) => (b ? 1 + (b.asked || 0) : 0) - (a ? 1 + (a.asked || 0) : 0))[0] : null;
  return all.find(([, s]) => s && s.active) || [null, null];
}
function draw() {
  $('update').hidden = !newer; $('reload').hidden = !!newer || !on || !!st || !looked || stale === null; if (newer) { $('msg').textContent = 'Version ' + newer + ' is ready. Press Update Siddu, then reload your call page.'; for (const b of ['room', 'teach', 'snap', 'ninja', 'portal']) $(b).hidden = true; return; }
  $('room').disabled = $('teach').disabled = !on || !st || st.saving; $('teach').textContent = st && st.taught ? 'Teach my ninja pose again' : 'Teach my ninja pose'; $('snap').disabled = $('ninja').disabled = $('portal').disabled = !on || !st || st.saving || !st.hasRoom;
  $('room').textContent = st && st.hasRoom ? 'Retake empty room' : 'Save empty room'; $('snap').textContent = st && st.gone ? 'Snap back' : 'Snap';
  $('room').className = st && !st.hasRoom ? 'main' : ''; $('snap').className = st && st.hasRoom ? 'main' : ''; $('level').value = st ? st.level : 0;
  $('msg').textContent = !on ? 'Siddu is off. If you turn it on during a call, turn your camera off and on again.' : !st && stale !== null ? 'Siddu is not running on this page yet. If this is your call page, press Reload this page, then start the call again. It works on Meet, Zoom, Teams, Instagram, Messenger, Snapchat, WhatsApp Web and Discord.' : !st && front && front.trouble ? 'Siddu could not take over this camera: ' + front.trouble : !st && front && front.asked ? 'The call has let go of the camera. Turn it off and on again in the call.' : !st && front ? 'Siddu is running on this page and waiting for the camera to turn on.' : !st ? 'Start a call in the browser on Meet, Zoom, Teams, Instagram, Messenger, Snapchat, WhatsApp or Discord and turn on your camera. If a call was already open, reload it.'
    : st.saving ? 'Follow the message on the call page.' : st.gone ? 'You’re gone. Snap again to come back.' : st.note || (st.hasRoom ? (st.taught ? 'Ready. Snap, circle your palm, or hold your ninja pose.' : 'Ready to snap or draw a portal. Teach your ninja pose to use smoke.') : 'Camera found. Save your empty room first.');
}
// The files on disk can be newer than what the browser is running. One press loads them.
fetch('manifest.json', { cache: 'no-store' }).then(r => r.json()).then(m => { if (m.version !== chrome.runtime.getManifest().version) { newer = m.version; draw(); } }).catch(() => {});
$('reload').onclick = () => { const id = stale; stale = null; draw(); if (id !== null) chrome.tabs.reload(id); };
$('update').onclick = () => chrome.runtime.reload();
async function tick() { if (tab !== null) { st = await ask(tab, {}); if (st && !st.active) st = null; } if (!st) [tab, st] = await find(); draw(); setTimeout(tick, 200); }
for (const b of ['room', 'teach', 'snap', 'ninja', 'portal']) $(b).onclick = async () => { if (tab !== null) { st = await ask(tab, { cmd: b }); draw(); } };
chrome.storage.local.get({ enabled: true, listen: true, hands: true, sensitivity: .5, volume: .6 }).then(s => { on = s.enabled; $('enabled').checked = s.enabled; $('listen').checked = s.listen; $('hands').checked = s.hands; $('sensitivity').value = s.sensitivity; $('volume').value = s.volume; tick(); });
$('enabled').onchange = e => { on = e.target.checked; chrome.storage.local.set({ enabled: on }); draw(); };
$('listen').onchange = e => chrome.storage.local.set({ listen: e.target.checked });
$('hands').onchange = e => chrome.storage.local.set({ hands: e.target.checked });
$('volume').onchange = e => chrome.storage.local.set({ volume: +e.target.value });
$('sensitivity').onchange = e => chrome.storage.local.set({ sensitivity: +e.target.value });
