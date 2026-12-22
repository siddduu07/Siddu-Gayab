'use strict';
/* Snap engine: our own code, no libraries, no network.
   SnapEngine   - turns camera frames into frames where you dissolve into particles.
   SnapDetector - decides whether a stretch of sound is a finger snap. */

/* ---------- sound ---------- */
class SnapDetector {
  constructor(rate, sensitivity = .5) { this.rate = rate; this.sensitivity = sensitivity; this.reset(); }
  reset() { this.lp = 0; this.lp2 = 0; this.floor = 1e-4; this.hist = new Float32Array(Math.ceil(.04 * this.rate / 128)); this.hi = 0; this.cand = null; this.block = 0; this.last = -1e9; }
  /* Feed 128 samples; returns true when they complete a snap. */
  push(x) {
    const k = 1 - Math.exp(-2 * Math.PI * 1400 / this.rate); let h = 0, l = 0;
    for (let i = 0; i < x.length; i++) { this.lp += k * (x[i] - this.lp); this.lp2 += k * (this.lp - this.lp2); const hp = x[i] - this.lp2; h += hp * hp; l += this.lp2 * this.lp2; }
    h = Math.sqrt(h / x.length); l = Math.sqrt(l / x.length);
    const ms = n => n * x.length / this.rate * 1000, now = this.block++; let hit = false;
    const before = this.hist.reduce((a, b) => a + b, 0) / this.hist.length;
    if (this.cand) {
      const c = this.cand, age = ms(now - c.at);
      if (h > c.peak && age < 12) { c.peak = h; c.low = l; }
      if (age >= 45 && age < 90) { c.tail += h; c.n++; }
      if (age >= 90) {                                     // a snap is sharp, bright, and gone almost at once
        if (c.tail / c.n < c.peak * .16 && c.peak > c.low * .8) { hit = true; this.last = now; }
        this.cand = null;
      }
    } else if (ms(now - this.last) > 700) {
      const s = this.sensitivity, need = .09 * Math.pow(.08, s), jump = 14 - 9 * s;
      if (h > need && h > before * jump && h > this.floor * jump) this.cand = { at: now, peak: h, low: l, tail: 0, n: 0 };
    }
    this.hist[this.hi = (this.hi + 1) % this.hist.length] = h;
    this.floor += (h - this.floor) * (h > this.floor ? .002 : .02);
    return hit;
  }
}
async function listenForSnaps(stream, onSnap, onLevel) {
  const ctx = new AudioContext(), src = ctx.createMediaStreamSource(stream), wake = () => ctx.state === 'suspended' && ctx.resume();
  wake(); for (const e of ['pointerdown', 'keydown']) addEventListener(e, wake, true);
  const stop = () => { for (const e of ['pointerdown', 'keydown']) removeEventListener(e, wake, true); return ctx.close(); };
  try {
    const code = `${SnapDetector.toString()}
    registerProcessor('snap', class extends AudioWorkletProcessor {
      constructor(){ super(); this.d=new SnapDetector(sampleRate); this.n=0; this.m=0; this.port.onmessage=e=>this.d.sensitivity=e.data; }
      process(i){ const x=i[0][0]; if(x){ if(this.d.push(x)) this.port.postMessage({snap:1}); for(const v of x) this.m=Math.max(this.m,Math.abs(v)); if(++this.n%16===0){ this.port.postMessage({level:this.m}); this.m=0; } } return true; }
    });`;
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    const node = new AudioWorkletNode(ctx, 'snap', { numberOfOutputs: 0 }); src.connect(node);
    node.port.onmessage = e => e.data.snap ? onSnap() : onLevel && onLevel(e.data.level);
    return { kind: 'worklet', node, setSensitivity: v => node.port.postMessage(v), stop };
  } catch {
    const d = new SnapDetector(ctx.sampleRate), node = ctx.createScriptProcessor(1024, 1, 1); src.connect(node); node.connect(ctx.destination);   // output stays silent
    node.onaudioprocess = e => { const x = e.inputBuffer.getChannelData(0); let m = 0; for (let i = 0; i < x.length; i += 128) if (d.push(x.subarray(i, i + 128))) onSnap(); for (const v of x) m = Math.max(m, Math.abs(v)); onLevel && onLevel(m); };
    return { kind: 'processor', node, setSensitivity: v => { d.sensitivity = v; }, stop };
  }
}

/* Sound effects, computed from scratch: 'dust' and 'smoke', each with a version for coming back. */
class SnapSounds {
  constructor() { this.volume = .6; this.cache = {}; }
  static make(kind, back, rate) {
    const smoke = kind === 'smoke', len = smoke ? 1.7 : 1.9, n = Math.round(len * rate), o = new Float32Array(n), r = () => Math.random() * 2 - 1, TAU = Math.PI * 2;
    let lp = 0, bp = 0, lo = 0, ph = 0, ph2 = 0, grain = 0, gf = 0, gp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate, u = t / len; let v = 0;
      if (smoke) {                              // blade ring, then a thump and a soft burst of air
        const b = t - .16, ring = Math.exp(-t * 6.5) * Math.min(1, t * 90);
        for (const [f, g] of [[2093, .5], [3322, .35], [4711, .22], [6270, .12]]) v += Math.sin(TAU * f * t * (back ? 1 : 1.003)) * g * ring * .22;
        if (b > 0) {
          ph += TAU * (38 + 120 * Math.exp(-b * 16)) / rate; v += Math.sin(ph) * Math.exp(-b * 7) * .85 * Math.min(1, b * 300);
          const cut = 1 - Math.exp(-TAU * (260 + 3200 * Math.exp(-b * 5)) / rate); lp += cut * (r() - lp); lo += cut * (lp - lo); v += lo * 5 * Math.min(1, b * 60) * Math.exp(-b * 3.2);
        }
      } else {                                  // rush of wind breaking into grains; reversed when you return
        const s = back ? 1 - u : u, env = Math.pow(Math.sin(Math.PI * Math.pow(s, .55)), 1.3), f = 380 + 2600 * Math.exp(-Math.pow((s - .28) / .22, 2)), k = 2 * Math.sin(Math.PI * f / rate), x = r();
        lp += k * bp; const hi = x - lp - .55 * bp; bp += k * hi; v += bp * .26 * env;
        if (Math.random() < 900 * env * s / rate) { grain = .16 + Math.random() * .22; gf = 2200 + Math.random() * 5200; gp = 0; }
        gp += TAU * gf / rate; v += Math.sin(gp) * grain; grain *= Math.exp(-900 / rate);
        ph2 += TAU * (back ? 90 + 130 * u : 210 - 140 * u) / rate; v += Math.sin(ph2) * .16 * env;
      }
      o[i] = v * Math.min(1, (len - t) * 12, t * 400);
    }
    let m = 0; for (const v of o) m = Math.max(m, Math.abs(v)); for (let i = 0; i < n; i++) o[i] = Math.tanh(o[i] / m * 1.2) * .9; return o;
  }
  play(kind, back) {
    if (!this.volume) return; const c = this.ctx = this.ctx || new AudioContext(); if (c.state === 'suspended') c.resume();
    const id = kind + (back ? '-back' : ''); if (!this.cache[id]) { const d = SnapSounds.make(kind, back, c.sampleRate), b = c.createBuffer(1, d.length, c.sampleRate); b.copyToChannel(d, 0); this.cache[id] = b; }
    const s = c.createBufferSource(), g = c.createGain(); g.gain.value = this.volume * this.volume; s.buffer = this.cache[id]; s.connect(g).connect(c.destination); s.start(); this.until = performance.now() + s.buffer.duration * 1000;
  }
  get busy() { return performance.now() < (this.until || 0); }
}

/* ---------- picture ---------- */
const SNAP_GLSL = {
  quad: `#version 300 es
  out vec2 uv; void main(){ uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(uv*2.-1.,0,1); }`,
  common: `#version 300 es
  precision highp float;
  float h2(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y); }
  // When each spot lets go: 0 = first, 1 = last. Patchy, sweeping across and up.
  float when(vec2 u){ return clamp(.50*n2(u*vec2(9.,6.))+.22*n2(u*vec2(34.,22.))+.12*h2(floor(u*vec2(320.,180.)))+.24*(1.-u.x)*.6+.10*u.y,0.,1.); }`,
};
class SnapEngine {
  constructor(canvas, w, h) {
    this.cv = canvas; canvas.width = w; canvas.height = h; this.w = w; this.h = h; this.gone = false; this.p = 0; this.hasRoom = false; this.gain = [1, 1, 1]; this.moved = 0; this.t = 0;
    const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false }); if (!gl) throw Error('This browser has no WebGL2.');
    const G = SNAP_GLSL, C = G.common;
    this.pMask = this.prog(G.quad, C + `in vec2 uv; out vec4 o; uniform sampler2D cam,room,prev; uniform vec3 gain; uniform float keep;
      void main(){ vec3 a=texture(cam,uv).rgb,b=min(texture(room,uv).rgb*gain,1.); vec3 d=a-b; float l=dot(d,vec3(.3,.59,.11)); vec3 c=d-l;
        float m=smoothstep(.055,.17,abs(l)*.85+length(c)*1.6); o=vec4(mix(m,texture(prev,uv).r,keep)); }`);
    this.pBlur = this.prog(G.quad, C + `in vec2 uv; out vec4 o; uniform sampler2D src; uniform vec2 d;
      void main(){ float s=0.,t=0.; for(int i=-4;i<=4;i++){ float w=exp(-float(i*i)*.12); s+=texture(src,uv+d*float(i)).r*w; t+=w; } o=vec4(s/t); }`);
    this.pCopy = this.prog(G.quad, C + `in vec2 uv; out vec4 o; uniform sampler2D src; void main(){ o=texture(src,uv); }`);
    this.pOut = this.prog(G.quad, C + `in vec2 uv; out vec4 o; uniform sampler2D cam,room,mask; uniform vec3 gain; uniform float p,time;
      void main(){ vec3 a=texture(cam,uv).rgb,b=min(texture(room,uv).rgb*gain,1.); 
        float m=smoothstep(.10,.38,texture(mask,uv).r), left=smoothstep(0.,.035,p/.62-when(uv));
        float k=max(m*left,smoothstep(.55,.80,p));                      // finish on the pure room, so nothing of you can remain
        b+=(h2(uv*vec2(913.,517.)+fract(time))-.5)*.014*k; o=vec4(mix(a,b,k),1); }`);
    this.pPart = this.prog(C + `uniform sampler2D shot,mask; uniform float p,time; uniform vec2 grid,res; out vec4 c; flat out float seed;
      void main(){ vec2 g=vec2(float(gl_VertexID%int(grid.x)),float(gl_VertexID/int(grid.x))); float r=h2(g+.7),r2=h2(g*1.7+3.1); seed=r;
        vec2 u=(g+vec2(r,r2))/grid; float m=smoothstep(.22,.5,textureLod(mask,u,0.).r), t=(p/.62-when(u))/.60;
        if(m<.25||t<=0.||t>=1.){ gl_Position=vec4(2,2,2,1); gl_PointSize=0.; return; }
        float e=t*t*(1.6-.6*t); vec2 q=u*5.+vec2(time*.12,0.); vec2 swirl=vec2(n2(q+7.)-.5,n2(q+31.)-.5);
        vec2 v=vec2(.16+.26*r,.10+.30*r2)*e+swirl*.42*e+vec2(r-.5,r2-.5)*.10*e; v.y-=.10*t*t*t;
        vec3 k=textureLod(shot,u,0.).rgb; k=mix(k,r2>.80?vec3(.95):k*.72,smoothstep(.05,.45,t)*.75);
        c=vec4(k,(1.-smoothstep(.45,1.,t))*smoothstep(.0,.06,t)); gl_Position=vec4((u+v)*2.-1.,0,1);
        gl_PointSize=res.y/720.*mix(5.6,1.6+1.8*r,smoothstep(0.,.35,t)); }`,
      `#version 300 es
      precision highp float; in vec4 c; flat in float seed; out vec4 o; void main(){ vec2 q=gl_PointCoord-.5; if(seed>.4&&dot(q,q)>.25) discard; o=c; }`);
    // Ninja vanish: a burst of smoke, with the swap hidden behind it.
    this.pSmoke = this.prog(G.quad, C + `in vec2 uv; out vec4 o; uniform sampler2D cam,room; uniform vec3 gain; uniform float q,cross,time; uniform vec4 body; uniform vec2 res;
      float f(vec2 p){ return n2(p)*.5+n2(p*2.1+5.)*.27+n2(p*4.3+11.)*.15+n2(p*9.1+3.)*.08; }
      void main(){ vec3 a=texture(cam,uv).rgb,b=min(texture(room,uv).rgb*gain,1.),c=mix(a,b,cross); vec2 s=vec2(res.x/res.y,1.);
        vec2 d=(uv-body.xy)/body.zw; float ang=atan(d.y,d.x), r=length(d), grow=1.-exp(-q*13.);
        vec2 w=uv*s*3.4+vec2(0.,-q*1.3); float n=f(w+vec2(f(w*1.3+q*1.5),f(w*1.3+9.-q))*1.1);
        float e=grow*(1.45+q*.5)-r+(n-.5)*1.5, thin=smoothstep(.22,1.,q);
        float k=smoothstep(0.,.38,e)*smoothstep(thin*1.05-.12,thin*1.05+.22,n+.18*(1.-thin)+.05); k*=1.-smoothstep(.86,1.,q);
        float lit=f(w*1.15+vec2(-.12,.30))-n; vec3 sm=mix(vec3(.50,.52,.57),vec3(.93,.94,.97),clamp(.55+lit*1.9+d.y*.14,0.,1.));
        sm+=vec3(1.,.93,.80)*exp(-r*2.2)*exp(-q*22.)*.9; o=vec4(mix(c,sm,k),1); }`);
    this.q = 1; this.body = [.5, .4, .3, .5]; this.hold = 0; this.armed = true; this.onHandsUp = null;
    const mw = this.mw = w >> 2, mh = this.mh = h >> 2;
    this.cam = this.tex(w, h); this.room = this.target(w, h); this.shot = this.target(w, h); this.m = [0, 1, 2, 3].map(() => this.target(mw, mh)); this.shotMask = this.target(mw, mh);
    gl.bindVertexArray(gl.createVertexArray()); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    this.small = Object.assign(document.createElement('canvas'), { width: 64, height: 36 }).getContext('2d', { willReadFrequently: true });
    this.acc = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d'); this.frame = 0;
  }
  prog(v, f) {
    const gl = this.gl, p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(o)); gl.attachShader(p, o); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const a = gl.getActiveUniform(p, i); u[a.name] = [gl.getUniformLocation(p, a.name), a.type]; } return { p, u };
  }
  tex(w, h) {
    const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); return { t, w, h };
  }
  target(w, h) { const gl = this.gl, o = this.tex(w, h); o.f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, o.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, o.t, 0); return o; }
  run(pr, to, vals, points) {
    const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null); gl.viewport(0, 0, to ? to.w : this.w, to ? to.h : this.h); gl.useProgram(pr.p); let n = 0;
    for (const k in vals) { const u = pr.u[k], v = vals[k]; if (!u) continue; if (u[1] === gl.SAMPLER_2D) { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, v.t); gl.uniform1i(u[0], n++); } else if (Array.isArray(v)) gl['uniform' + v.length + 'fv'](u[0], v); else gl.uniform1f(u[0], v); }
    points ? gl.drawArrays(gl.POINTS, 0, points) : gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  upload(t, src) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src); }
  tiny(src) { this.small.drawImage(src, 0, 0, 64, 36); return this.small.getImageData(0, 0, 64, 36).data; }

  /* Average a few frames of the empty room. Resolves to how much moved meanwhile (0 = still). */
  saveRoom(frames = 16) { return new Promise(done => { this.job = { i: 0, frames, moved: 0, at: -1e9, first: null, done }; }); }
  collect(src, now) {
    const j = this.job; if (now - j.at < 35) return; j.at = now;
    this.acc.globalAlpha = 1 / (j.i + 1); this.acc.drawImage(src, 0, 0, this.w, this.h);
    const b = this.tiny(src).slice(); if (j.first) { let n = 0; for (let k = 0; k < b.length; k += 4) if (Math.abs(b[k + 1] - j.first[k + 1]) > 22) n++; j.moved = Math.max(j.moved, n / 2304); } else j.first = b;
    if (++j.i === j.frames) { this.job = null; this.useRoom(this.acc.canvas); j.done(j.moved); }
  }
  /* Also used to hand a saved room to a new engine when the call restarts the camera. */
  useRoom(canvas) {
    if (canvas !== this.acc.canvas) { this.acc.globalAlpha = 1; this.acc.drawImage(canvas, 0, 0, this.w, this.h); }
    this.upload(this.room, this.acc.canvas); this.roomTiny = this.tiny(this.acc.canvas).slice(); this.gain = [1, 1, 1]; this.hasRoom = true;
  }
  /* Webcams change exposure when you walk in. Match the saved room to the current light. */
  matchLight(src) {
    const a = this.tiny(src), b = this.roomTiny; let changed = 0;
    for (let c = 0; c < 3; c++) {
      const r = []; for (let i = c; i < a.length; i += 4) if (b[i] > 24 && b[i] < 245 && a[i] < 250) r.push(a[i] / b[i]);
      if (r.length < 200) continue; r.sort((x, y) => x - y); const m = Math.min(1.6, Math.max(.6, r[r.length >> 1])); this.gain[c] += (m - this.gain[c]) * .25;
    }
    for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i + 1] - b[i + 1] * this.gain[1]) > 26) changed++;
    this.moved = changed / 2304;
  }
  /* Low-resolution outline of you: 1 where the picture differs from the saved room. Row 0 is the top. */
  outline(src) {
    const a = this.tiny(src), b = this.roomTiny, g = this.gain, m = new Uint8Array(2304);
    for (let i = 0; i < 2304; i++) { const k = i * 4, r = a[k] - b[k] * g[0], v = a[k + 1] - b[k + 1] * g[1], l = a[k + 2] - b[k + 2] * g[2], y = r * .3 + v * .59 + l * .11; m[i] = Math.abs(y) * .85 + (Math.abs(r - y) + Math.abs(v - y) + Math.abs(l - y)) * .9 > 26 ? 1 : 0; }
    return m;
  }
  /* Both hands up: rows at head height where there is something on each side, with gaps between it and the head. */
  static handsUp(m) {
    const W = 64, H = 36; let n = 0, sum = 0, low = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (m[y * W + x]) { n++; if (y >= 24) { sum += x; low++; } }
    if (n < 130 || low < 40) return false; const cx = Math.round(sum / low); let top = -1;
    for (let y = 0; y < 26 && top < 0; y++) { let c = 0; for (let x = cx - 3; x <= cx + 3; x++) c += m[y * W + x] || 0; if (c >= 4) top = y; }
    if (top < 0) return false; let good = 0;
    for (let y = Math.max(0, top - 7); y <= Math.min(H - 1, top + 7); y++) {
      let l = 0, r = 0, x = cx; if (y >= top) { while (x > 0 && m[y * W + x]) x--; } let gap = 0; for (; x >= 0; x--) { if (!m[y * W + x]) { if (!l) gap++; } else if (gap >= 1 && x < cx - 2) l++; }
      x = cx; gap = 0; if (y >= top) { while (x < W && m[y * W + x]) x++; } for (; x < W; x++) { if (!m[y * W + x]) { if (!r) gap++; } else if (gap >= 1 && x > cx + 2) r++; }
      if (l >= 2 && r >= 2 && l < 16 && r < 16) good++;
    }
    return good >= 4;
  }
  watch(src, now) {
    if (now - (this.seen || 0) < 90) return; this.seen = now; const m = this.outline(src), up = SnapEngine.handsUp(m);
    if (this.q >= 1 && !this.gone) { let x0 = 64, x1 = 0, y0 = 36, n = 0; for (let i = 0; i < 2304; i++) if (m[i]) { const x = i % 64; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, i >> 6); n++; } if (n > 60) this.body = [(x0 + x1 + 1) / 128, .42 * (1 - y0 / 36), Math.max(.16, (x1 - x0) / 128 * 1.2), Math.max(.3, .62 * (1 - y0 / 36))]; }
    this.hold = up ? Math.min(4, this.hold + 1) : Math.max(0, this.hold - 1); if (!this.hold) this.armed = true;
    if (this.armed && this.hold >= 4) { this.armed = false; if (this.q >= 1) this.onHandsUp(); }
  }
  toggle(ninja) {
    if (!this.hasRoom) return false;
    if (this.q < 1) { this.q = 1; this.p = this.gone ? 1 : 0; }              // finish a running smoke puff first
    this.gone = !this.gone; if (ninja) { this.q = 0; this.cross = this.p; } else this.snapNow = true; return true;
  }
  render(src, now) {
    const dt = Math.min(.05, Math.max(0, (now - this.t) / 1000)); this.t = now; const time = now / 1000, gl = this.gl;
    this.upload(this.cam, src); if (this.job) this.collect(src, now);
    if (this.hasRoom) {
      if (this.frame++ % 6 === 0 && !(this.gone && this.p === 1)) this.matchLight(src);
      const [m0, m1, b0, b1] = this.m; this.m[0] = m1; this.m[1] = m0;
      this.run(this.pMask, m1, { cam: this.cam, room: this.room, prev: m0, gain: this.gain, keep: .45 });
      this.run(this.pBlur, b0, { src: m1, d: [1.3 / this.mw, 0] }); this.run(this.pBlur, b1, { src: b0, d: [0, 1.3 / this.mh] });
      // Leaving: particles keep the look you had at the snap. Returning: they follow you live.
      if (this.snapNow || !this.gone) { this.run(this.pCopy, this.shot, { src: this.cam }); this.run(this.pCopy, this.shotMask, { src: b1 }); this.snapNow = false; }
      if (this.onHandsUp) this.watch(src, now);
      if (this.q < 1) {
        this.q = Math.min(1, this.q + dt / 2.1); const go = Math.min(1, Math.max(0, (this.q - .14) / .06)), to = this.gone ? 1 : 0; this.p = to;
        return this.run(this.pSmoke, null, { cam: this.cam, room: this.room, gain: this.gain, q: this.q, cross: this.cross + (to - this.cross) * go, time, body: this.body, res: [this.w, this.h] });
      }
      this.p = Math.min(1, Math.max(0, this.p + (this.gone ? dt / 1.9 : -dt / 1.5)));
    }
    const s = { cam: this.cam, room: this.room, mask: this.m[3], shot: this.shot, gain: this.gain, p: this.p, time, grid: [320, 180], res: [this.w, this.h] };
    if (this.p === 0) return this.run(this.pCopy, null, { src: this.cam });
    this.run(this.pOut, null, s);
    if (this.p < 1) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); this.run(this.pPart, null, { ...s, mask: this.shotMask }, 320 * 180); gl.disable(gl.BLEND); }
  }
}
