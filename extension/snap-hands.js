'use strict';
/* Reads hand shapes with plain geometry: skin colour is taken from your own face in the same frame, then
   'seal' = two joined fingers pointing up out of clasped hands; 'palm' = an open hand with the fingers spread. */
class SnapHands {
  /* Light rarely changes evenly. Fit a smooth slope of brightness over the frame, leaving out whatever is not room. */
  static slope(a, b, g, W, H) {
    const P = []; for (let y = 2; y < H; y += 5) for (let x = 2; x < W; x += 5) { const k = (y * W + x) * 4, p = a[k] * .3 + a[k + 1] * .59 + a[k + 2] * .11, q = b[k] * g[0] * .3 + b[k + 1] * g[1] * .59 + b[k + 2] * g[2] * .11; if (q > 18 && p > 8 && p < 250) P.push([x / W - .5, y / H - .5, Math.log(p / q)]); }
    let c = [0, 0, 0];
    for (const tol of [.45, .3, .2, .13, .1]) {
      let n = 0, X = 0, Y = 0, Z = 0, XX = 0, YY = 0, XY = 0, XZ = 0, YZ = 0; for (const [x, y, z] of P) if (Math.abs(z - c[0] - c[1] * x - c[2] * y) < tol) { n++; X += x; Y += y; Z += z; XX += x * x; YY += y * y; XY += x * y; XZ += x * z; YZ += y * z; }
      if (n < P.length * .15) break; const A = XX - X * X / n + .5, B = YY - Y * Y / n + .5, C = XY - X * Y / n, D = XZ - X * Z / n, E = YZ - Y * Z / n, d = A * B - C * C, u = (D * B - E * C) / d, v = (E * A - D * C) / d; c = [(Z - u * X - v * Y) / n, u, v];
    }
    return c;
  }
  static skin(a, b, g, W, H) {
    const N = W * H, on = new Uint8Array(N), L = new Float32Array(N), B = new Float32Array(N), R = new Float32Array(N), G = new Float32Array(N), warm = [];
    const sl = SnapHands.slope(a, b, g, W, H), ex = Float32Array.from({ length: W }, (_, x) => Math.exp(sl[1] * (x / W - .5))), ey = Float32Array.from({ length: H }, (_, y) => Math.exp(sl[0] + sl[2] * (y / H - .5))); let sum = 0, low = 0, top = H;
    for (let i = 0; i < N; i++) {
      const k = i * 4, e = ex[i % W] * ey[i / W | 0], g0 = g[0] * e, g1 = g[1] * e, g2 = g[2] * e, r = a[k], v = a[k + 1], l = a[k + 2], t = r + v + l + 1; L[i] = r * .3 + v * .59 + l * .11; B[i] = b[k] * g0 * .3 + b[k + 1] * g1 * .59 + b[k + 2] * g2 * .11; R[i] = r / t; G[i] = v / t;
      const x = r - b[k] * g0, y = v - b[k + 1] * g1, z = l - b[k + 2] * g2, q = x * .3 + y * .59 + z * .11;
      if (Math.abs(q) * .85 + (Math.abs(x - q) + Math.abs(y - q) + Math.abs(z - q)) * .9 > 20) { on[i] = 1; if (i >= N * .7) { sum += i % W; low++; } }
    }
    if (low < N * .02) return null; const cx = sum / low;
    for (let y = 0; y < H && top === H; y++) { let c = 0; for (let x = Math.max(0, cx - W * .06 | 0); x < Math.min(W, cx + W * .06); x++) c += on[y * W + x]; if (c > W * .05) top = y; }
    for (let y = top; y < Math.min(H, top + (H - top) * .5); y++) for (let x = Math.max(0, cx - W * .14 | 0); x < Math.min(W, cx + W * .14); x++) { const i = y * W + x; if (on[i] && R[i] > .36 && R[i] > G[i] * 1.12 && G[i] > .24 && L[i] > 30) warm.push(i); }
    if (warm.length < N * .003) return null; warm.sort((p, q) => L[p] - L[q]);
    const lit = warm.slice(warm.length >> 1), mid = A => { const s = lit.map(i => A[i]).sort((p, q) => p - q); return s[s.length >> 1]; }, l0 = mid(L), r0 = mid(R), g0 = mid(G);
    return { cx, top, L, B, at: t => { const m = new Uint8Array(N); for (let i = 0; i < N; i++) m[i] = on[i] && L[i] > l0 * t && Math.abs(R[i] - r0) + Math.abs(G[i] - g0) < .085 ? 1 : 0;
      const o = new Uint8Array(N); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; o[i] = m[i] * 2 + m[i - 1] + m[i + 1] + m[i - W] + m[i + W] >= 3 ? 1 : 0; } return o; } };
  }
  static runs(m, W, H) {
    const out = []; for (let y = 0; y < H; y++) { const r = []; let s = -1; for (let x = 0; x <= W; x++) { const v = x < W && m[y * W + x]; if (v && s < 0) s = x; if (!v && s >= 0) { if (x - s >= 2) r.push([s, x - 1]); s = -1; } } out.push(r); } return out;
  }
  /* Edge directions around skin, summed so that any box can be read quickly. */
  static edges(sk, W, H) {
    const N = W * H, near = new Uint8Array(N), m = sk.at(.42), B = 9, I = Array.from({ length: B }, () => new Float32Array((W + 1) * (H + 1))), lg = new Float32Array(N), row = new Float32Array(B);
    for (let i = 0; i < N; i++) lg[i] = Math.log(sk.L[i] + 12);
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) if (m[y * W + x]) for (let j = -2; j <= 2; j += 2) for (let i = -2; i <= 2; i += 2) near[(y + j) * W + x + i] = 1;
    for (let y = 0; y < H; y++) { row.fill(0); for (let x = 0; x < W; x++) {
      const i = y * W + x; if (near[i] && x && y && x < W - 1 && y < H - 1) {
        const gx = lg[i + 1] - lg[i - 1], gy = lg[i + W] - lg[i - W], g = Math.min(.5, Math.hypot(gx, gy)); if (g > .03) { const a = (Math.atan2(gy, gx) / Math.PI + 1) % 1 * B, k = a | 0, f = a - k; row[k % B] += g * (1 - f); row[(k + 1) % B] += g * f; }
      }
      for (let k = 0; k < B; k++) I[k][(y + 1) * (W + 1) + x + 1] = I[k][y * (W + 1) + x + 1] + row[k];
    } }
    return I;
  }
  /* 8 x 9 cells of 9 directions for one box. */
  static box(I, W, H, x, y, w, h, out) {
    const S = W + 1; let n = 0;
    for (let r = 0; r < 9; r++) for (let c = 0; c < 8; c++) {
      const x0 = Math.round(x + w * c / 8), x1 = Math.round(x + w * (c + 1) / 8), y0 = Math.round(y + h * r / 9), y1 = Math.min(H, Math.round(y + h * (r + 1) / 9)); let s = 1e-3;
      const at = n; for (let k = 0; k < 9; k++) { const J = I[k], v = Math.max(0, J[y1 * S + x1] - J[y0 * S + x1] - J[y1 * S + x0] + J[y0 * S + x0]); out[n++] = v; s += v; }
      const area = (x1 - x0) * (y1 - y0) * .02; for (let k = 0; k < 9; k++) out[at + k] = Math.sqrt(out[at + k] / (s + area));
    }
    return out;
  }
  static score(v, pose, mean) {        // [fingers, fist]: likeness to the pose after removing what any picture has
    const part = (a, b) => { let d = 0, n = 0, m = 0; for (let i = a; i < b; i++) { const p = v[i] - mean[i], q = pose[i] - mean[i]; d += p * q; n += p * p; m += q * q; } return d / Math.sqrt(n * m + 1e-9); };
    return [part(0, 288), part(288, 648)];
  }
  static seal(sk, W, H, T) {
    const S = W + 1, sum = m => { const K = new Float32Array(S * (H + 1)); for (let y = 0; y < H; y++) { let r = 0; for (let x = 0; x < W; x++) { r += m[y * W + x]; K[(y + 1) * S + x + 1] = K[y * S + x + 1] + r; } } return K; }, Ks = [sum(sk.at(.5)), sum(sk.at(.72))];
    const fill = (K, x0, y0, x1, y1) => { x0 = Math.max(0, x0 | 0); x1 = Math.min(W, x1 | 0); y0 = Math.max(0, y0 | 0); y1 = Math.min(H, y1 | 0); return x1 > x0 && y1 > y0 ? (K[y1 * S + x1] - K[y0 * S + x1] - K[y1 * S + x0] + K[y0 * S + x0]) / ((x1 - x0) * (y1 - y0)) : 0; };
    let I = null, best = { s: -1 }; const v = new Float32Array(648);
    const look = (x, y, w) => {
      const h = w * 1.125; if (x < 1 || x + w > W - 1 || y < sk.top || y + h > H * 1.02) return;
      // cheap test first: skin where the fist is, mostly not skin beside it
      if (!Ks.some(K => { const f = fill(K, x + w * .3, y + h * .5, x + w * .68, y + h * .85); return f > .5 && fill(K, x, y + h * .5, x + w * .14, y + h * .9) < f * .7 && fill(K, x + w * .86, y + h * .5, x + w, y + h * .9) < f * .7; })) return;
      I = I || SnapHands.edges(sk, W, H); SnapHands.box(I, W, H, x, y, w, h, v);
      for (const pose of T.poses) { const [a, b] = SnapHands.score(v, pose, T.mean), s = Math.min(a, b) * .5 + (a + b) * .25; if (s > best.s) best = { s, a, b, x, y, w }; }
    };
    for (let w = W * .085; w < W * .36; w *= 1.2) { const st = Math.max(2, w / 9); for (let y = sk.top + (H - sk.top) * .15; y < H - w * .9; y += st) for (let x = sk.cx - W * .2 - w / 2; x < sk.cx + W * .2 - w / 2; x += st) look(x, y, w); }
    if (best.s > .5) for (let r = .5; r > .2; r /= 2) { const { x, y, w } = best, d = Math.max(1, w / 9 * r); for (const z of [1, .92, 1.09]) for (const i of [-d, 0, d]) for (const j of [-d, 0, d]) look(x + i - w * (z - 1) / 2, y + j - w * (z - 1) / 2, w * z); }
    return best;
  }
  static palm(R, W, H, cx, L, B) {
    // an edge that is also in the empty room is furniture or a curtain fold, not a finger
    const lit = (A, y, x) => Math.log(A[y * W + Math.min(W - 1, Math.max(0, x))] + 12), old = (y, i, o) => lit(B, y, i) - lit(B, y, o) > .5 * (lit(L, y, i) - lit(L, y, o)) && lit(B, y, i) - lit(B, y, o) > .03;
    for (let y = Math.round(H * .08); y < H * .95; y++) for (const f of R[y]) {
      const F = f[1] - f[0] + 1; if (F < W * .05 || F > W * .32 || Math.abs((f[0] + f[1]) / 2 - cx) < W * .085) continue;   // beside you, not in front of you
      let solid = 0; for (let k = 1; k <= F * .5 && y + k < H; k++) if (R[y + k].some(r => Math.min(r[1], f[1]) - Math.max(r[0], f[0]) > F * .6 && r[1] - r[0] < F * 2)) solid++; if (solid < F * .4) continue;
      let three = 0, four = 0;
      for (let k = 1; k < F * 1.3 && y - k >= 0; k++) {
        const s = R[y - k].filter(r => { const w = r[1] - r[0] + 1; return w >= F * .08 && w <= F * .4 && r[0] > f[0] - F * .45 && r[1] < f[1] + F * .45; });
        if (s.length < 3 || s.length > 5) continue; let ok = true; for (let i = 1; i < s.length; i++) if (s[i][0] - s[i - 1][1] > F * .5) ok = false; if (!ok) continue;
        let same = 0; for (const r of s) same += old(y - k, r[0] + 1, r[0] - 2) + old(y - k, r[1] - 1, r[1] + 2); if (same > s.length) continue; three++; if (s.length > 3) four++;
      }
      if (three >= Math.max(5, F * .4) && four >= Math.max(3, F * .16)) return { x: (f[0] + f[1]) / 2, y, F, three, four };
    }
    return null;
  }
  static read(a, b, gain, W, H, T = SnapHands.pattern) {
    const s = SnapHands.skin(a, b, gain, W, H); if (!s) return null;
    const q = SnapHands.seal(s, W, H, T); if (q.s > .74 && q.a > .75 && q.b > .66) return { pose: 'seal', ...q };
    for (const t of [.55, .7, .85]) { const p = SnapHands.palm(SnapHands.runs(s.at(t), W, H), W, H, s.cx, s.L, s.B); if (p) return { pose: 'palm', t, ...p }; }
    return { pose: null, ...q };
  }
}
/* The ninja pose as numbers: how strongly edges run in each of 9 directions, in 8 x 9 boxes. No picture is stored. */
SnapHands.pattern = (d => ({ mean: d('QzouJSMiJCw3RTkvJiUlJi85RjkuJiYmKDE7RTgtJSYmKTE6RDYrJCYmKTI6RDUpIiQlKTI7RDMoISQlKTI8QTAmICMkKTI6RjsuJCIhJC86RzsvJiUkJzE7SDouJiYkKDM8RjkuJiYmKTM7RjcsJCUlKTM8RTUqIiQlKjQ8RDQpIiMlKjQ7QTEnICMkKTM6SDsuJCIgJDE8STovJCIiJjI9SDovJSQjKDQ9SDkvJSQkKDQ9RzcrIyMjKTQ9RTYqIiIjKDM7RDMoICEiKDQ7QTEmHiAhKDI5STotIiEgJDE9STovJCIhJjI9SDguJCMiJjM9RjcuJCMjJzM8RTUqISIiJzQ8QzMoICAgJjE6QTEnHh8fJjE4Py8lHB4fJjA2STktIiAfIzE9RzguJCEgJDI9RzctIyEgJTI8RDUtIiEgJTI7QzQqICAfJTE5QDEnHx8eJC83Py8nHh0eIy41PCwkHBwdIy0zRzctIyEgIS87RTUsIiAgJDE7RTMrIR8fIzA6QjIqIR8fJDA5QDEpIB4dIi42Pi8oHx4dIi00OywlHRwbISsxNykiHBsbICovQjMrIiAeIC03QTEpIR4eIS04PjApIB4dICw1PS4oHx0bICw0OiwmHx0bICsyOCslHhwaHyowNigjHRsaHicuMiYgGxkYHSYqOiwmHx0bHCcxOiwlHhwbHScyOSslHhwaHSgwNikkHRoYHScvNCgiGxkYHCYsMSUhGxgXGyUrLiMfGRgWGiIoLSIdGBYVGSEmMychGhoYGSIsNCYhGhkXGSIsMSUgGhgWGCIqLyQgGRYVGSIpLSIeGBYVGCEnKyEdFxUUGCAlKB4bFhQSFh4jJhwZFRMSFh0h'), poses: ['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'].map(d) }))(s => Float32Array.from(atob(s), c => c.charCodeAt(0) / 255));
if (typeof module !== 'undefined') module.exports = SnapHands;
