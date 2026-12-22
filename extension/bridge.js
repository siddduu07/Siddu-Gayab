'use strict';
/* Passes settings and commands between the extension and the call page. */
const DEFAULTS = { enabled: true, listen: true, hands: true, sensitivity: .5, volume: .6, pose: '' };
let state = null;
const tell = m => dispatchEvent(new CustomEvent('snapcam:cmd', { detail: JSON.stringify(m) }));
const sendSettings = () => chrome.storage.local.get(DEFAULTS).then(settings => tell({ settings }));
addEventListener('snapcam:state', e => { try { state = JSON.parse(e.detail); } catch {} });
addEventListener('snapcam:learned', e => { if (typeof e.detail === 'string' && e.detail.length < 20000) chrome.storage.local.set({ pose: e.detail }); });
addEventListener('snapcam:hello', sendSettings); sendSettings();
chrome.storage.onChanged.addListener(sendSettings);
chrome.runtime.onMessage.addListener((m, _, reply) => {
  if (!state || !state.active) { if (m.cmd) return; setTimeout(() => reply({ active: false, asked: state ? state.asked : 0, trouble: state ? state.trouble : '' }), state && state.asked ? 120 : 220); return true; }   // the frame that holds the camera answers first
  if (m.cmd) tell({ cmd: m.cmd });
  setTimeout(() => reply(state), m.cmd ? 60 : 0); return true;
});
