// Keeps the rim marker on the rim if the phone is knocked. Compares a small grey
// patch around the rim with the one saved at setup (normalised cross-correlation).
export class RimLock {
  constructor(grey, w, h, cx, cy, half) { this.half = half; this.t = this.patch(grey, w, h, cx, cy); }
  patch(g, w, h, cx, cy) {
    const n = this.half, a = new Float32Array((2 * n + 1) ** 2); let m = 0, i = 0;
    for (let y = cy - n; y <= cy + n; y++) for (let x = cx - n; x <= cx + n; x++) { const v = g[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))]; a[i++] = v; m += v; }
    m /= a.length; let s = 0; for (i = 0; i < a.length; i++) { a[i] -= m; s += a[i] * a[i]; }
    s = Math.sqrt(s) || 1; for (i = 0; i < a.length; i++) a[i] /= s; return a;
  }
  /** Best offset within +-search pixels of (cx, cy): {dx, dy, score} */
  find(g, w, h, cx, cy, search) {
    const at = (dx, dy) => { const p = this.patch(g, w, h, cx + dx, cy + dy); let s = 0; for (let i = 0; i < p.length; i++) s += p[i] * this.t[i]; return s; };
    let best = { dx: 0, dy: 0, score: at(0, 0) };
    if (best.score > 0.9) return best;
    for (let dy = -search; dy <= search; dy += 2) for (let dx = -search; dx <= search; dx += 2) { const s = at(dx, dy); if (s > best.score) best = { dx, dy, score: s }; }
    const c = best; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const s = at(c.dx + dx, c.dy + dy); if (s > best.score) best = { dx: c.dx + dx, dy: c.dy + dy, score: s }; }
    return best;
  }
}
