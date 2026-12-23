'use strict';
/* Runs inside the call page. Hands the call an edited camera track in place of the real one. */
(() => {
  const md = window.MediaDevices && MediaDevices.prototype; if (!md || !window.MediaStreamTrackProcessor || !window.MediaStreamTrackGenerator) return;
  const realGUM = md.getUserMedia, ours = new WeakSet(), cams = new Set(), sounds = new SnapSounds();
  let settings = null, gone = false, room = null, saving = false, note = '', taught = null, ears = null, earsBusy = false, level = 0, asked = 0, trouble = '', ready;
  const settled = new Promise(r => { ready = r; }), wait = ms => new Promise(r => setTimeout(r, ms));
  const report = () => dispatchEvent(new CustomEvent('snapcam:state', { detail: JSON.stringify({ active: cams.size > 0, gone, hasRoom: !!room, taught: !!taught, saving, note, listening: !!ears, level, asked, trouble }) }));

  addEventListener('snapcam:cmd', e => {
    let m; try { m = JSON.parse(e.detail); } catch { return; }
    if (m.settings) { settings = m.settings; taught = settings.pose ? SnapHands.unpack(settings.pose) : null; for (const c of cams) if (c.engine) c.engine.taught = taught; ready(); if (!settings.enabled) setGone(false); tuneEars(); }
    if (m.cmd === 'snap') snap(); if (m.cmd === 'ninja') snap('smoke'); if (m.cmd === 'portal') snap('portal'); if (m.cmd === 'room') saveRoom(); if (m.cmd === 'teach') teach();
  });
  dispatchEvent(new CustomEvent('snapcam:hello'));

  /* ---------- small notes on the page; only you see these ---------- */
  let box, hideAt;
  function show(text, big, ms) {
    if (!box) { box = document.createElement('div'); box.setAttribute('role', 'status'); Object.assign(box.style, { position: 'fixed', left: '50%', top: '18%', transform: 'translateX(-50%)', zIndex: 2147483647, padding: '12px 20px', borderRadius: '12px', background: 'rgba(16,18,20,.92)', color: '#fff', font: '600 16px/1.4 system-ui, sans-serif', textAlign: 'center', pointerEvents: 'none', maxWidth: '80vw' }); }
    box.style.fontSize = big ? '84px' : '16px'; box.textContent = text; (document.body || document.documentElement).append(box);
    clearTimeout(hideAt); if (ms) hideAt = setTimeout(() => box.remove(), ms);
  }

  /* ---------- actions ---------- */
  function setGone(v, kind) { gone = v; for (const c of cams) if (c.engine && c.engine.hasRoom && c.engine.gone !== v) c.engine.toggle(kind); report(); }
  function snap(kind = 'dust') {
    if (saving || !cams.size || !settings || !settings.enabled) return;
    if (!room) return show('Save your empty room first: open Siddu in the toolbar.', false, 3500);
    setGone(!gone, kind); sounds.volume = settings.volume; sounds.play(kind, !gone);
  }
  async function saveRoom() {
    const cam = [...cams].pop(); if (saving || !cam || !cam.engine || !settings.enabled) return;
    saving = true; note = ''; setGone(false);
    show('Step out of view and keep the laptop still', false); await wait(1500);
    for (let i = 5; i > 0; i--) { show(String(i), true); report(); await wait(1000); }
    show('Saving…', false);
    const moved = await Promise.race([cam.engine.saveRoom(), wait(5000).then(() => null)]);
    saving = false;
    if (moved === null) note = 'The camera stopped. Turn it on and try again.';
    else {
      room = document.createElement('canvas'); room.width = cam.engine.w; room.height = cam.engine.h; room.getContext('2d').drawImage(cam.engine.acc.canvas, 0, 0);
      for (const c of cams) if (c !== cam && c.engine) c.engine.useRoom(room);
      note = moved > .02 ? 'Something moved while saving. Retake it with nobody in view.' : 'Room saved. Come back and snap your fingers.';
    }
    show(note, false, 3500); report();
  }
  /* Learns your own ninja pose, in your own light and at your own camera angle. Kept on this computer. */
  async function teach() {
    const cam = [...cams].pop(); if (saving || !cam || !cam.engine || !settings.enabled) return;
    saving = true; note = ''; setGone(false); report(); const e = cam.engine, orStop = p => Promise.race([p, wait(12000).then(() => null)]);
    show('First, sit normally. Move and talk a little.', false); await wait(1800); const calm = await orStop(e.record(16, 220));
    for (let i = 4; i > 0; i--) { show('Now your ninja pose, both hands fully in view… ' + i, false); report(); await wait(1000); }
    show('Hold it still…', false); const held = calm && await orStop(e.record(12, 130)); show('Learning…', false); await wait(60);
    const T = held && SnapHands.learn(calm, held, e.hw, e.hh); saving = false;
    if (!held) note = 'The camera stopped. Turn it on and try again.';
    else if (!T || T.gap < .22) note = 'I could not tell the pose from sitting. Sit back so both hands are fully in view, then teach it again.';
    else { taught = T; for (const c of cams) if (c.engine) c.engine.learned(T); dispatchEvent(new CustomEvent('snapcam:learned', { detail: SnapHands.pack(T) })); note = 'Ninja pose learned. Relax your hands, then try it.'; }
    show(note, false, 4000); report();
  }
  async function tuneEars() {
    const want = cams.size > 0 && settings && settings.enabled && settings.listen;
    if (ears && want) ears.setSensitivity(settings.sensitivity);
    if (ears && !want) { const e = ears; ears = null; e.stream.getTracks().forEach(t => t.stop()); e.stop(); level = 0; report(); }
    if (ears || !want || earsBusy) return; earsBusy = true;
    try {                                     // a second, unfiltered listen of the mic; it is only analysed here and never sent
      const stream = await realGUM.call(navigator.mediaDevices, { audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const e = await listenForSnaps(stream, () => sounds.busy || snap(), l => { level = l; }); e.stream = stream; ears = e;
    } catch { note = 'The microphone is blocked, so use the shortcut or the Snap button.'; }
    earsBusy = false; report(); tuneEars.again = (tuneEars.again || 0) + 1; if (ears) tuneEars();
  }

  /* ---------- the camera ---------- */
  function newEngine(w, h) {
    const e = new SnapEngine(document.createElement('canvas'), w, h); e.taught = taught;
    if (room) { e.useRoom(room); if (gone) { e.gone = true; e.p = 1; } }      // still gone if the call restarts the camera
    return e;
  }
  function wrap(real) {
    const out = new MediaStreamTrackGenerator({ kind: 'video' }), cam = { engine: null }, live = new Set();
    const reader = new MediaStreamTrackProcessor({ track: real }).readable.getReader(), writer = out.writable.getWriter();
    const nativeStop = MediaStreamTrack.prototype.stop, nativeClone = MediaStreamTrack.prototype.clone;
    const end = () => { if (!cams.delete(cam)) return; nativeStop.call(real); reader.cancel().catch(() => {}); if (!cams.size) tuneEars(); report(); };
    const dress = t => {                     // the call should still see your camera's own name and settings
      live.add(t); ours.add(t);
      for (const k of ['getSettings', 'getCapabilities', 'getConstraints', 'applyConstraints']) if (real[k]) Object.defineProperty(t, k, { configurable: true, value: (...a) => real[k](...a) });
      Object.defineProperty(t, 'label', { configurable: true, get: () => real.label });
      Object.defineProperty(t, 'stop', { configurable: true, value: () => { nativeStop.call(t); live.delete(t); if (!live.size) end(); } });
      Object.defineProperty(t, 'clone', { configurable: true, value: () => dress(nativeClone.call(t)) });
      return t;
    };
    dress(out); cams.add(cam);
    real.addEventListener('ended', () => { for (const t of [...live]) { nativeStop.call(t); t.dispatchEvent(new Event('ended')); } live.clear(); end(); });
    (async () => {
      for (;;) {
        const { value: f, done } = await reader.read(); if (done) break;
        let send = null;
        try {
          const w = f.displayWidth, h = f.displayHeight;
          if (settings && !settings.enabled) send = f.clone();
          else {
            if (!cam.engine || cam.engine.w !== w || cam.engine.h !== h || cam.engine.gl.isContextLost()) cam.engine = newEngine(w, h);
            cam.engine.onPose = settings && settings.hands && !saving && cam === [...cams].pop() ? snap : null;
            cam.engine.render(f, performance.now()); send = new VideoFrame(cam.engine.cv, { timestamp: f.timestamp });
          }
        } catch (err) {                      // never show the real picture by accident while you are gone
          console.warn('[Siddu]', err); cam.engine = null; send = gone ? null : f.clone();
        }
        f.close(); if (send) try { await writer.write(send); } catch { send.close(); if (!live.size) break; }
      }
    })().catch(() => {});
    tuneEars(); report(); return out;
  }
  md.getUserMedia = async function getUserMedia(c) {
    if (c && c.video) asked++;
    const stream = await realGUM.call(this, c); if (!c || !c.video) return stream;
    await Promise.race([settled, wait(800)]); if (settings && !settings.enabled) return stream;
    try { for (const t of stream.getVideoTracks()) { const w = wrap(t); stream.removeTrack(t); stream.addTrack(w); } } catch (err) { trouble = String(err && err.message || err); console.warn('[Siddu]', err); }
    report(); return stream;
  };
  // The older camera commands, and copies of a whole stream, must go through Snap as well.
  for (const k of ['getUserMedia', 'webkitGetUserMedia']) if (Navigator.prototype[k]) Navigator.prototype[k] = function (c, ok, no) { navigator.mediaDevices.getUserMedia(c).then(ok, no); };
  const cloneStream = MediaStream.prototype.clone;
  MediaStream.prototype.clone = function clone() { const all = this.getTracks(); return all.some(t => ours.has(t)) ? new MediaStream(all.map(t => t.clone())) : cloneStream.call(this); };
  setInterval(() => cams.size && report(), 250);
})();
