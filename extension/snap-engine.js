'use strict';
/* Snap engine: our own code, no libraries, no network.
   SnapEngine   - turns camera frames into frames where you vanish: 'dust', 'smoke' or 'portal'.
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

const SNAP_PORTAL_SECONDS = 4.8;

/* Sound effects, computed from scratch: 'dust' crumbles, 'smoke' goes poof, 'portal' crackles. Each has a version for coming back. */
class SnapSounds {
  constructor() { this.volume = .6; this.cache = {}; }
  static make(kind, back, rate) {
    const len = { dust: 1.9, smoke: 1.7, portal: SNAP_PORTAL_SECONDS }[kind], n = Math.round(len * rate), o = new Float32Array(n), r = () => Math.random() * 2 - 1, TAU = Math.PI * 2, shut = len * (back ? .4 : .76);   // when the portal is fully open / shut
    let lp = 0, bp = 0, lo = 0, ph = 0, ph2 = 0, grain = 0, gf = 0, gp = 0, clod = 0, c1 = 0, c2 = 0, cf = .2, spark = 0, last = 0, spin = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate, u = t / len; let v = 0;
      if (kind === 'smoke') {                   // a short fuse, a deep pop, then a soft burst of air
        const b = t - .14, x = r(); v += (x - last) * .10 * Math.min(1, t * 60) * (b < 0 ? 1 : Math.exp(-b * 40)); last = x;
        if (b > 0) {
          ph += TAU * (back ? 72 + 260 * Math.exp(-b * 30) : 40 + 190 * Math.exp(-b * 26)) / rate; v += Math.sin(ph) * Math.exp(-b * 8) * 1.05 * Math.min(1, b * 500);
          const cut = 1 - Math.exp(-TAU * (back ? 500 + 5200 * Math.exp(-b * 9) : 240 + 4200 * Math.exp(-b * 7)) / rate); lp += cut * (x - lp); lo += cut * (lp - lo); v += lo * 5.2 * Math.min(1, b * 120) * Math.exp(-b * 3.4) * (1 + .25 * Math.sin(TAU * 7 * b));
        }
      } else if (kind === 'portal') {           // a spinning whoosh, showers of sparks, and a thud as it shuts
        const open = Math.min(1, t * 1.6), fade = back ? Math.min(1, Math.max(0, (len - t) / 2)) : t < shut ? 1 : Math.exp(-(t - shut) * 6), close = back ? 0 : Math.min(1, Math.max(0, (t - len * .36) / (len * .4))), e = open * fade;
        spin += (7 + 13 * (back ? Math.max(0, 1 - t / shut) : close)) / rate; const turn = .55 + .45 * Math.sin(TAU * spin), f = (back ? 420 + 900 * Math.min(1, t / shut) : 620 + 1900 * close * close) * (.8 + .4 * turn), k = 2 * Math.sin(Math.PI * f / rate), x = r();
        lp += k * bp; const hi = x - lp - .42 * bp; bp += k * hi; v += bp * .30 * e * (.45 + .55 * turn);
        if (Math.random() < (70 + 260 * turn * e) * e / rate) spark = .35 + Math.random() * .75; v += (x - last) * spark * .42; last = x; spark *= Math.exp(-(520 + 500 * turn) / rate);
        ph += TAU * (58 + 40 * close) / rate; v += (Math.sin(ph) + .4 * Math.sin(2 * ph + 1)) * .17 * e;
        const b = t - (back ? .02 : shut); if (b > 0) { ph2 += TAU * (42 + 120 * Math.exp(-b * 20)) / rate; v += Math.sin(ph2) * Math.exp(-b * 8) * (back ? .45 : .9) * Math.min(1, b * 300); }
      } else {                                  // crumbling: dry clods and grit carried off by wind; reversed when you return
        const s = back ? 1 - u : u, env = Math.pow(Math.sin(Math.PI * Math.pow(s, .55)), 1.3), f = 380 + 2600 * Math.exp(-Math.pow((s - .28) / .22, 2)), k = 2 * Math.sin(Math.PI * f / rate), x = r();
        lp += k * bp; const hi = x - lp - .55 * bp; bp += k * hi; v += bp * .20 * env;
        if (Math.random() < 150 * Math.pow(1 - s, .7) * Math.min(1, s * 12) / rate) { clod = .5 + Math.random() * .9; cf = .04 + Math.random() * .16; } c1 += cf * (x * clod - c1); c2 += cf * (c1 - c2); v += c2 * 1.5; clod *= Math.exp(-210 / rate);
        if (Math.random() < 900 * env * s / rate) { grain = .12 + Math.random() * .18; gf = 2200 + Math.random() * 5200; gp = 0; }
        gp += TAU * gf / rate; v += Math.sin(gp) * grain; grain *= Math.exp(-900 / rate);
        ph2 += TAU * (back ? 90 + 130 * u : 210 - 140 * u) / rate; v += Math.sin(ph2) * .12 * env;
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
    // Portal: a ring of sparks is drawn around you, then shuts with you inside. Ring = radius, how much is drawn, brightness.
    const ring = `
      uniform float q,back; uniform vec3 spot; uniform vec2 res;
      vec2 mid(){ return vec2(spot.x*res.x/res.y,spot.y); }                         // on your head and body
      vec3 ring(float t){ float R=spot.z;
        if(back>.5){ float o=smoothstep(0.,.40,t); return vec3(R*o*(2.-o),1.,smoothstep(0.,.05,t)*(1.-smoothstep(.52,.80,t))); }
        float c=smoothstep(.36,.76,t); return vec3(R*(1.-c*c),smoothstep(.0,.24,t),smoothstep(0.,.04,t)*(1.-smoothstep(.75,.79,t))); }`;
    this.pPortal = this.prog(G.quad, C + ring + `in vec2 uv; out vec4 o; uniform sampler2D cam,room; uniform vec3 gain; uniform float time;
      void main(){ vec2 a=vec2(res.x/res.y,1.), d=uv*a-mid(); vec3 g=ring(q); float r=length(d), an=atan(d.x,d.y), R=max(g.x,.0001);
        vec2 un=d/max(r,.0001), sp=mat2(cos(time*4.),-sin(time*4.),sin(time*4.),cos(time*4.))*un;
        float w=(n2(un*5.+vec2(9.,time*7.))-.5)*.024+(n2(un*15.+vec2(time*13.,40.))-.5)*.012, e=r-R-w*min(1.,R*6.);
        float shutting=back>.5?0.:smoothstep(.36,.76,q), tw=shutting*2.4*(1.-smoothstep(0.,R,r)*.5); vec2 z=mat2(cos(tw),-sin(tw),sin(tw),cos(tw))*d*(1.+shutting*shutting*1.6);
        vec3 room3=min(texture(room,uv).rgb*gain,1.), you=texture(cam,clamp((z+mid())/a,0.,1.)).rgb, live=texture(cam,uv).rgb;
        float outer=back>.5?1.-smoothstep(.40,.54,q):smoothstep(.22,.35,q);           // the room takes over outside the ring
        vec3 c=mix(you,mix(live,room3,outer),smoothstep(-.004,.004,e)); if(back<.5&&q>.77) c=room3; if(back>.5&&q>.54) c=live;
        float sweep=fract(an/6.2832+1.), head=back>.5?1.:smoothstep(0.,.03,g.y-sweep)*max(smoothstep(0.,.04,sweep),smoothstep(.85,1.,g.y)), f=.55+.75*n2(sp*7.+20.);
        float line=exp(-abs(e)*150.)*1.5+exp(-abs(e)*34.)*.55; vec3 hot=mix(vec3(1.,.36,.05),vec3(1.,.86,.55),clamp(line*f-.55,0.,1.));
        c+=hot*line*f*g.z*head; c+=(c*1.3+.05)*vec3(1.,.45,.12)*exp(-abs(e)*6.)*g.z*(back>.5?1.:g.y)*.75;
        float pop=back>.5?0.:exp(-pow((q-.77)*38.,2.)); c+=vec3(1.,.62,.25)*pop*exp(-r*7.)*1.5; o=vec4(c,1); }`);
    this.pSpark = this.prog(C + ring + `uniform float time; out vec4 c; out vec2 k;
      float rnd(uint a,uint b){ uint n=a*747796405u+b*2891336453u+1u; n=((n>>((n>>28u)+4u))^n)*277803737u; n=(n>>22u)^n; n*=2654435769u; return float(n>>8u)/16777216.; }
      void main(){ int id=gl_VertexID/6, v=gl_VertexID%6; uint i=uint(id); float s=float(id), r1=rnd(i,1u), r2=rnd(i,2u), r3=rnd(i,3u), r4=rnd(i,4u);
        float born=r1*.80, age=(q-born)*${SNAP_PORTAL_SECONDS.toFixed(1)}, life=.28+.75*r2*r2; vec3 g=ring(born); float an=r3*6.2832; gl_Position=vec4(2,2,2,1); c=vec4(0); k=vec2(0);
        if(back<.5&&born<.26) an=6.2832*g.y-r3*.35;                                   // while drawing, sparks fly from the tip
        if(age<=0.||age>=life||g.z<.05) return;
        vec2 u=vec2(sin(an),cos(an)), t=vec2(u.y,-u.x); vec2 vel=t*(.45+1.25*r4)+u*(.12+.75*r2)*(back<.5&&born>.7?1.8:1.);
        float drag=1.-exp(-age*3.); vec2 p=mid()+u*g.x+vel*drag/3.-vec2(0.,.75*age*age), dir=vel*exp(-age*3.)-vec2(0.,1.5*age);
        float len=clamp(length(dir)*.062,.008,.085), fade=1.-age/life, wd=mix(.0016,.0036,r4*r4); vec2 n=normalize(dir+1e-5), m=vec2(-n.y,n.x);
        k=vec2(v==0||v==3||v==5?0.:1.,v==0||v==1||v==3?-1.:1.); p+=n*len*(k.x-1.)+m*wd*k.y;
        gl_Position=vec4(p/vec2(res.x/res.y,1.)*2.-1.,0,1); c=vec4(mix(vec3(1.,.26,.03),vec3(1.,.70,.30),fade*fade),fade*(.6+.4*h2(vec2(s,floor(time*30.))))*g.z); }`,
      `#version 300 es
      precision highp float; in vec4 c; in vec2 k; out vec4 o; void main(){ o=vec4(c.rgb*c.a*k.x*(1.-k.y*k.y*.7)*2.4,1); }`);
    this.q = 1; this.kind = 'smoke'; this.body = [.5, .4, .3, .5]; this.spot = [.5, .5, .46]; this.hold = 0; this.armed = true; this.onPose = null;
    const mw = this.mw = w >> 2, mh = this.mh = h >> 2;
    this.cam = this.tex(w, h); this.room = this.target(w, h); this.shot = this.target(w, h); this.m = [0, 1, 2, 3].map(() => this.target(mw, mh)); this.shotMask = this.target(mw, mh);
    gl.bindVertexArray(gl.createVertexArray()); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    this.small = Object.assign(document.createElement('canvas'), { width: 64, height: 36 }).getContext('2d', { willReadFrequently: true });
    const thumb = (w, h) => { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true }); c.imageSmoothingQuality = 'medium'; return c; };
    this.hw = 240; this.hh = Math.round(240 * h / w); this.hands = thumb(this.hw, this.hh); this.sw = 80; this.sh = Math.round(80 * h / w); this.motion = thumb(this.sw, this.sh); this.spiral = new SnapSpiral(); this.taught = null;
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
  run(pr, to, vals, points, triangles) {
    const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null); gl.viewport(0, 0, to ? to.w : this.w, to ? to.h : this.h); gl.useProgram(pr.p); let n = 0;
    for (const k in vals) { const u = pr.u[k], v = vals[k]; if (!u) continue; if (u[1] === gl.SAMPLER_2D) { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, v.t); gl.uniform1i(u[0], n++); } else if (Array.isArray(v)) gl['uniform' + v.length + 'fv'](u[0], v); else gl.uniform1f(u[0], v); }
    points ? gl.drawArrays(triangles ? gl.TRIANGLES : gl.POINTS, 0, points) : gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  upload(t, src) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src); }
  tiny(src) { this.small.drawImage(src, 0, 0, 64, 36); return this.small.getImageData(0, 0, 64, 36).data; }

  /* Brightness only, small: colour and uneven light do not matter to the move detection. */
  gray(ctx, src, w, h) { ctx.drawImage(src, 0, 0, w, h); const d = ctx.getImageData(0, 0, w, h).data, L = new Float32Array(w * h); for (let i = 0; i < L.length; i++) L[i] = d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11; return L; }
  /* Collect brightness pictures for teaching a pose. */
  record(count, gap) { return new Promise(done => { this.tape = { list: [], count, gap, at: -1e9, done }; }); }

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
      if (r.length < 200) continue; r.sort((x, y) => x - y); const m = Math.min(2.2, Math.max(.42, r[r.length >> 1])); this.gain[c] += (m - this.gain[c]) * .25;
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
  /* Portal: a spiral drawn with your palm. Smoke: the pose you taught, held still for a moment, then let go before it can work again. */
  watch(src, now) {
    if (now - (this.seen || 0) >= 60) { this.seen = now; if (this.spiral.push(this.gray(this.motion, src, this.sw, this.sh), this.sw, this.sh, now) && this.q >= 1) { this.onPose('portal'); return; } }
    if (!this.taught || now - (this.seen2 || 0) < 130) return; this.seen2 = now;
    const r = SnapHands.find(this.gray(this.hands, src, this.hw, this.hh), this.hw, this.hh, this.taught), l = this.lastPose, yes = r.s > this.taught.cut; this.match = r.s;
    if (yes) { this.hold = !l || Math.hypot(r.x - l.x, r.y - l.y) < r.w * .35 ? Math.min(5, this.hold + 1) : 1; this.lastPose = r; } else if (this.hold && !--this.hold) { this.lastPose = null; this.armed = true; }
    if (this.armed && yes && this.hold >= 4) { this.armed = false; if (this.q >= 1) this.onPose('smoke'); }
  }
  /* Where you are in the picture, so the smoke covers you. */
  measure(src) {
    if (this.gone) return; const m = this.outline(src); let x0 = 64, x1 = 0, y0 = 36, n = 0; for (let i = 0; i < 2304; i++) if (m[i]) { const x = i % 64; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, i >> 6); n++; }
    if (n > 60) this.body = [(x0 + x1 + 1) / 128, .42 * (1 - y0 / 36), Math.max(.16, (x1 - x0) / 128 * 1.2), Math.max(.3, .62 * (1 - y0 / 36))];
  }
  /* The middle of your head and body, for the portal. Thin things such as a raised arm are left out:
     each spot counts by how far it is from the edge of your outline. */
  locate(src) {
    let m = this.outline(src); const W = 64, H = 36, d = new Float32Array((W + 2) * (H + 2)), S = W + 2;
    for (let y = 0; y < H; y++) for (let x = 0, last = -9; x < W; x++) if (m[y * W + x]) { if (x - last <= 4) for (let k = last + 1; k < x; k++) m[y * W + k] = 1; last = x; }   // close small gaps
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (m[y * W + x]) d[(y + 1) * S + x + 1] = 99;
    for (let x = 1; x <= W; x++) d[(H + 1) * S + x] = m[(H - 1) * W + x - 1] ? 99 : 0;                 // you go on below the picture
    const low = (i, j, c) => { if (d[j] + c < d[i]) d[i] = d[j] + c; };
    for (let y = 1; y <= H + 1; y++) for (let x = 1; x <= W; x++) { const i = y * S + x; low(i, i - 1, 1); low(i, i - S, 1); low(i, i - S - 1, 1.4); low(i, i - S + 1, 1.4); }
    for (let y = H + 1; y >= 1; y--) for (let x = W; x >= 1; x--) { const i = y * S + x; low(i, i + 1, 1); if (y <= H) { low(i, i + S, 1); low(i, i + S + 1, 1.4); low(i, i + S - 1, 1.4); } }
    let max = 0; for (let y = 1; y <= H; y++) for (let x = 1; x <= W; x++) max = Math.max(max, d[y * S + x]); if (max < 3) return null;
    const thick = Math.max(2.5, max * .5); let n = 0, bx = 0, start = H, at = 32, best = 0, hx = 0, hn = 0;
    for (let y = 1; y <= H; y++) for (let x = 1; x <= W; x++) { const v = d[y * S + x]; if (v < thick) continue; const w = v * v * v; n += w; bx += w * (x - .5); if (y < start) { start = y; best = 0; } if (y === start && v > best) { best = v; at = x; } }
    let top = start;                                                                                 // climb from the chest through the neck to the top of the head
    for (let y = start; y >= 1; y--) {
      let l = at; for (const k of [0, -1, 1, -2, 2, -3, 3]) if (m[(y - 1) * W + at - 1 + k] && at + k >= 1 && at + k <= W) { l = at + k; break; }
      if (!m[(y - 1) * W + l - 1]) break; let r = l; while (l > 1 && m[(y - 1) * W + l - 2]) l--; while (r < W && m[(y - 1) * W + r]) r++; if (r - l < 2) break;
      let c = 0, w = 0; for (let x = l; x <= r; x++) { const v = d[y * S + x] ** 3; c += v * x; w += v; } at = Math.round(at + Math.max(-2, Math.min(2, c / w - at))); top = y - 1; hx += w * (c / w - .5); hn += w;
    }
    if (max > 24) return null;                                                                       // the whole picture changed, so this is not you
    const t = Math.min(.7, Math.max(0, top / H)); return [(hx / hn * .65 + bx / n * .35) / W, Math.min(.5, Math.max(.33, (1 - t) * .52)), Math.min(.5, Math.max(.32, (1 - t) * .58))];
  }
  /* Keep the portal on you while it opens and shuts. */
  follow(src, now, dt) {
    if (this.fresh || now - (this.looked || 0) > 80) { this.looked = now; const p = this.locate(src); if (p) { if (this.fresh) this.spot = p; this.aim = p; } else if (this.fresh) this.aim = null; this.fresh = false; }
    if (this.aim) { const k = 1 - Math.exp(-dt / .16); this.spot = this.spot.map((v, i) => v + (this.aim[i] - v) * k); }
  }
  /* Use a pose that was just taught. Your hands are still in it, so they must relax before it works. */
  learned(T) { this.taught = T; this.armed = false; this.hold = 5; this.lastPose = null; }
  toggle(kind = 'dust') {
    if (!this.hasRoom) return false;
    if (this.q < 1) { this.q = 1; this.p = this.gone ? 1 : 0; }              // finish a running effect first
    this.wantBody = kind !== 'dust' && !this.gone; this.gone = !this.gone; if (kind === 'dust') this.snapNow = true; else { this.kind = kind; this.fresh = true; this.q = 0; this.cross = this.p; } return true;
  }
  render(src, now) {
    const dt = Math.min(.05, Math.max(0, (now - this.t) / 1000)); this.t = now; const time = now / 1000, gl = this.gl;
    this.upload(this.cam, src); if (this.job) this.collect(src, now);
    if (this.tape && now - this.tape.at >= this.tape.gap) { const j = this.tape; j.at = now; j.list.push(this.gray(this.hands, src, this.hw, this.hh)); if (j.list.length >= j.count) { this.tape = null; j.done(j.list); } }
    if (this.wantBody) { this.wantBody = false; const g = this.gone; this.gone = false; this.measure(src); this.gone = g; }
    if (this.hasRoom) {
      if (this.frame++ % 6 === 0 && !(this.gone && this.p === 1)) this.matchLight(src);
      const [m0, m1, b0, b1] = this.m; this.m[0] = m1; this.m[1] = m0;
      this.run(this.pMask, m1, { cam: this.cam, room: this.room, prev: m0, gain: this.gain, keep: .45 });
      this.run(this.pBlur, b0, { src: m1, d: [1.3 / this.mw, 0] }); this.run(this.pBlur, b1, { src: b0, d: [0, 1.3 / this.mh] });
      // Leaving: particles keep the look you had at the snap. Returning: they follow you live.
      if (this.snapNow || !this.gone) { this.run(this.pCopy, this.shot, { src: this.cam }); this.run(this.pCopy, this.shotMask, { src: b1 }); this.snapNow = false; }
      if (this.onPose) this.watch(src, now);
      if (this.q < 1 && this.kind === 'portal') {
        this.follow(src, now, dt); this.q = Math.min(1, this.q + dt / SNAP_PORTAL_SECONDS); this.p = this.gone ? 1 : 0; const v = { cam: this.cam, room: this.room, gain: this.gain, q: this.q, back: this.gone ? 0 : 1, time, spot: this.spot, res: [this.w, this.h] };
        this.run(this.pPortal, null, v); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); this.run(this.pSpark, null, v, 4400 * 6, true); gl.disable(gl.BLEND); return;
      }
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
