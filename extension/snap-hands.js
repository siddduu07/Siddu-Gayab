'use strict';
/* Reads your moves with plain geometry. Colour is never used, so tinted or uneven light does not matter.
   SnapSpiral - a palm drawing circles in the air.   SnapHands - a still hand pose, compared by its edges. */
class SnapSpiral {
  constructor() { this.clear(); this.quietAt = 0; this.armed = true; }
  clear() { this.pts = []; this.prev = null; this.at = null; }
  /* L = brightness of a W x H thumbnail, about 15 times a second. True when a spiral has just been drawn. */
  push(L, W, H, t) {
    const p = this.prev; this.prev = L; if (!p || p.length !== L.length) return false;
    let a = 0, b = 0; for (let i = 0; i < L.length; i++) { a += L[i]; b += p[i]; } const k = b > 0 ? a / b : 1, D = new Float32Array(L.length); let sum = 0, sx = 0, sy = 0, n = 0;
    for (let i = 0; i < L.length; i++) { const d = Math.abs(L[i] - p[i] * k); if (d > 5) { D[i] = Math.min(45, d); sum += D[i]; sx += D[i] * (i % W); sy += D[i] * (i / W | 0); n++; } }
    if (n >= L.length * .003 && n < L.length * .45) {
      let x = sx / sum, y = sy / sum; if (this.at && t - this.at[2] < 250) { x = (x + this.at[0]) / 2; y = (y + this.at[1]) / 2; }
      for (let r = H * .55, j = 0; j < 4; j++, r *= .85) { let s = 0, u = 0, v = 0; for (let i = 0; i < D.length; i++) if (D[i]) { const dx = i % W - x, dy = (i / W | 0) - y; if (dx * dx + dy * dy < r * r) { s += D[i]; u += D[i] * dx; v += D[i] * dy; } } if (!s) break; x += u / s; y += v / s; }
      this.at = [x, y, t]; this.pts.push([x / H, y / H, t]);
    }
    while (this.pts.length && t - this.pts[0][2] > 3600) this.pts.shift();
    const hit = this.circling(t), c = this.best; if (hit || (!this.armed && c && c.pure > .45 && c.size > .05)) this.quietAt = Math.max(this.quietAt, t + 1200); else if (t > this.quietAt) this.armed = true;
    if (hit && this.armed) { this.armed = false; this.quietAt = t + 2500; return true; } return false;
  }
  /* A circle is one steady rotation: nearly all of the movement sits at a single turning speed, in one direction. */
  circling(now) {
    const P = this.pts; this.best = null; if (P.length < 12 || now - P[P.length - 1][2] > 220) return false;
    for (const span of [1300, 1700, 2200, 2800, 3500]) {
      const q = P.filter(p => now - p[2] <= span), n = q.length; if (n < span / 66 * .62 || now - q[0][2] < span * .85) continue;
      let mt = 0, mx = 0, my = 0; for (const [x, y, t] of q) { mt += t / n; mx += x / n; my += y / n; }
      let tt = 0, tx = 0, ty = 0; for (const [x, y, t] of q) { tt += (t - mt) ** 2; tx += (t - mt) * (x - mx); ty += (t - mt) * (y - my); }
      const X = q.map(([x, , t]) => x - mx - tx / tt * (t - mt)), Y = q.map(([, y, t]) => y - my - ty / tt * (t - mt)); let all = 0; for (let i = 0; i < n; i++) all += (X[i] ** 2 + Y[i] ** 2) / n;
      for (let f = Math.max(.45, 1500 / span); f <= 2.4; f *= 1.07) {
        let ar = 0, ai = 0, br = 0, bi = 0; for (let i = 0; i < n; i++) { const w = 2 * Math.PI * f * q[i][2] / 1000, c = Math.cos(w), s = Math.sin(w); ar += X[i] * c + Y[i] * s; ai += Y[i] * c - X[i] * s; br += X[i] * c - Y[i] * s; bi += Y[i] * c + X[i] * s; }
        const A = (ar * ar + ai * ai) / n / n, B = (br * br + bi * bi) / n / n, hi = Math.max(A, B), lo = Math.min(A, B), pure = hi / all, size = Math.sqrt(hi);
        if (!this.best || pure > this.best.pure) this.best = { pure, size, lean: lo / hi, f };
        if (pure > SnapSpiral.PURE && lo < hi * .16 && size > .065) return true;
      }
    }
    return false;
  }
}
SnapSpiral.PURE = .64;
class SnapHands {
  /* Edge directions everywhere, summed so that any box can be read quickly. */
  static edges(L, W, H) {
    const N = W * H, B = 9, S = W + 1, I = Array.from({ length: B }, () => new Float32Array(S * (H + 1))), lg = new Float32Array(N), row = new Float32Array(B);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, l = x ? i - 1 : i, r = x < W - 1 ? i + 1 : i, u = y ? i - W : i, d = y < H - 1 ? i + W : i; lg[i] = Math.log((L[i] * 4 + L[l] + L[r] + L[u] + L[d]) / 8 + 14); }
    for (let y = 0; y < H; y++) { row.fill(0); for (let x = 0; x < W; x++) {
      const i = y * W + x; if (x && y && x < W - 1 && y < H - 1) { const gx = lg[i + 1] - lg[i - 1], gy = lg[i + W] - lg[i - W], g = Math.min(.4, Math.hypot(gx, gy)); if (g > .035) { const a = (Math.atan2(gy, gx) / Math.PI + 1) % 1 * B, k = a | 0, f = a - k; row[k % B] += g * (1 - f); row[(k + 1) % B] += g * f; } }
      for (let k = 0; k < B; k++) I[k][(y + 1) * S + x + 1] = I[k][y * S + x + 1] + row[k];
    } }
    return I;
  }
  /* 8 x 9 cells of 9 directions for one box. */
  static box(I, W, H, x, y, w, h, out) {
    const S = W + 1; let n = 0;
    for (let r = 0; r < 9; r++) for (let c = 0; c < 8; c++) {
      const x0 = Math.max(0, Math.round(x + w * c / 8)), x1 = Math.min(W, Math.round(x + w * (c + 1) / 8)), y0 = Math.min(H, Math.max(0, Math.round(y + h * r / 9))), y1 = Math.min(H, Math.round(y + h * (r + 1) / 9)); let s = 1e-3;
      const at = n; for (let k = 0; k < 9; k++) { const J = I[k], v = x1 > x0 && y1 > y0 ? Math.max(0, J[y1 * S + x1] - J[y0 * S + x1] - J[y1 * S + x0] + J[y0 * S + x0]) : 0; out[n++] = v; s += v; }
      const area = Math.max(1, (x1 - x0) * (y1 - y0)) * .03; for (let k = 0; k < 9; k++) out[at + k] = Math.sqrt(out[at + k] / (s + area));
    }
    return out;
  }
  /* Likeness of a box to a pose, after removing what ordinary pictures of you have. The worse half counts double. */
  static score(v, pose, mean) {
    const part = (a, b) => { let d = 0, n = 0, m = 0; for (let i = a; i < b; i++) { const p = v[i] - mean[i], q = pose[i] - mean[i]; d += p * q; n += p * p; m += q * q; } return d / Math.sqrt(n * m + 1e-9); };
    const a = part(0, 324), b = part(324, 648); return Math.min(a, b) * .5 + (a + b) * .25;
  }
  /* Best match near where the pose was taught, a little larger or smaller too. T = { box: [x, y, w] as parts of W, poses, mean } */
  static find(L, W, H, T) {
    const I = SnapHands.edges(L, W, H), v = new Float32Array(648), [bx, by, bw] = T.box.map(n => n * W); let best = { s: -1, x: 0, y: 0, w: bw };
    const look = (x, y, w) => { SnapHands.box(I, W, H, x, y, w, w * 1.125, v); for (const p of T.poses) { const s = SnapHands.score(v, p, T.mean); if (s > best.s) best = { s, x, y, w }; } };
    for (const z of [.76, .88, 1, 1.14, 1.3]) { const w = bw * z, st = w / 9, X = bx + (bw - w) / 2, Y = by + (bw - w) * .56; for (let j = -4; j <= 4; j++) for (let i = -5; i <= 5; i++) look(X + i * st, Y + j * st, w); }
    for (const r of [.5, .25]) { const { x, y, w } = best, d = w / 9 * r; for (const z of [.95, 1, 1.05]) for (const j of [-d, 0, d]) for (const i of [-d, 0, d]) look(x + i - w * (z - 1) / 2, y + j - w * (z - 1) * .56, w * z); }
    return best;
  }
  /* Learn a pose from brightness pictures of you sitting normally and of you holding it. */
  static learn(calm, held, W, H) {
    const avg = A => { const o = new Float32Array(W * H); for (const a of A) { let m = 0; for (const v of a) m += v; m = 110 * a.length / m; for (let i = 0; i < o.length; i++) o[i] += Math.log(a[i] * m + 14) / A.length; } return o; }, p = avg(calm), q = avg(held), S = W + 1, K = new Float32Array(S * (H + 1));
    for (let y = 0; y < H; y++) { let r = 0; for (let x = 0; x < W; x++) { r += Math.min(.8, Math.abs(p[y * W + x] - q[y * W + x])); K[(y + 1) * S + x + 1] = K[y * S + x + 1] + r; } }
    const mean = K[K.length - 1] / (W * H); let top = -1, box = null;                  // the box where most has changed is where your hands are
    for (let w = W * .16; w <= W * .4; w *= 1.12) { const h = w * 1.125; for (let y = 0; y + h * .7 <= H; y += 3) for (let x = 1; x + w < W; x += 3) { const x0 = x | 0, x1 = x + w | 0, y0 = y | 0, y1 = Math.min(H, y + h | 0), s = (K[y1 * S + x1] - K[y0 * S + x1] - K[y1 * S + x0] + K[y0 * S + x0] - 1.6 * mean * (x1 - x0) * (y1 - y0)) / Math.pow(w * h, .55); if (s > top) { top = s; box = [x, y, w]; } } }
    if (!box) return null;
    const T = { box: box.map(n => n / W), poses: [], mean: new Float32Array(648) }, v = new Float32Array(648), [x, y, w] = box; let n = 0;
    for (const L of calm) { const I = SnapHands.edges(L, W, H); for (const i of [-.3, -.15, 0, .15, .3]) for (const j of [-.2, 0, .2]) { SnapHands.box(I, W, H, x + i * w, y + j * w, w, w * 1.125, v); for (let k = 0; k < 648; k++) T.mean[k] += v[k]; n++; } } for (let k = 0; k < 648; k++) T.mean[k] /= n;
    // your pose as shown, and tilted a little each way
    const cx = x + w / 2, cy = y + w * .56, tilt = (L, r) => { if (!r) return L; const o = new Float32Array(W * H), c = Math.cos(r), z = Math.sin(r); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const a = i - cx, b = j - cy, u = Math.min(W - 1.01, Math.max(0, a * c + b * z + cx)), v = Math.min(H - 1.01, Math.max(0, b * c - a * z + cy)), p = u | 0, q = v | 0, f = u - p, g = v - q, k = q * W + p; o[j * W + i] = (L[k] * (1 - f) + L[k + 1] * f) * (1 - g) + (L[k + W] * (1 - f) + L[k + W + 1] * f) * g; } return o; };
    for (const r of [0, .17, -.17]) { const o = new Float32Array(648); for (const L of held) { SnapHands.box(SnapHands.edges(tilt(L, r), W, H), W, H, x, y, w, w * 1.125, v); for (let k = 0; k < 648; k++) o[k] += v[k] / held.length; } T.poses.push(o); }
    const no = calm.map(L => SnapHands.find(L, W, H, T).s).sort((a, b) => b - a)[0], yes = held.map(L => SnapHands.find(L, W, H, T).s).sort((a, b) => a - b)[held.length >> 2];
    T.cut = no + (yes - no) * .38; T.gap = yes - no; T.no = no; T.yes = yes; return T;
  }
  /* To and from text, for saving on this computer. */
  static pack(T) { const b = a => btoa(String.fromCharCode(...Array.from(a, v => Math.round(Math.min(1, Math.max(0, v)) * 255)))); return JSON.stringify({ v: 1, box: T.box, cut: T.cut, mean: b(T.mean), poses: T.poses.map(b) }); }
  static unpack(s) { try { const o = JSON.parse(s), d = t => Float32Array.from(atob(t), c => c.charCodeAt(0) / 255); return o.v === 1 && o.box.length === 3 ? { box: o.box, cut: o.cut, mean: d(o.mean), poses: o.poses.map(d) } : null; } catch { return null; } }
}
if (typeof module !== 'undefined') module.exports = { SnapSpiral, SnapHands };
