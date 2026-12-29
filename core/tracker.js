// Turns per-frame ball candidates into shot attempts.
import { decideV2 } from './decide.js';

export const TRACK = {
  minScore: 0.35,
  speed: 34,          // max believable ball speed, rim radii per second (about 7.8 m/s)
  slack: 1.3,         // plus this many radii for detector jitter
  idle: 0.7,          // seconds without a detection that ends an attempt
  longest: 4,         // seconds before an attempt is closed regardless
  above: -0.6,        // an attempt must be seen this many radii above the rim...
  reach: 3.2,         // ...within this many radii of it
  minPoints: 3,
};

export class ShotTracker {
  constructor(rim, onShot, opts = {}) { this.rim = rim; this.onShot = onShot; this.o = { ...TRACK, ...opts }; this.points = []; }
  setRim(rim) { this.rim = rim; }
  /** candidates: [{x, y, score}] for one frame at time t */
  push(t, candidates) {
    const o = this.o, last = this.points.at(-1);
    if (last && (t - last.t > o.idle || t - this.points[0].t > o.longest)) this.flush();
    const p = this.points.at(-1), ok = candidates.filter(c => c.score >= o.minScore);
    if (!ok.length) return null;
    let pick;
    if (!p) pick = ok.reduce((a, b) => b.score > a.score ? b : a);
    else {
      const q = this.points.at(-2), dt = t - p.t, R = this.rim.r;
      const g = 42.9 * R;   // 9.81 m/s^2 with a rim radius of 0.2286 m
      const useV = q && p.t - q.t < 0.25 && p.t > q.t;
      const px = useV ? p.x + (p.x - q.x) / (p.t - q.t) * dt : p.x;
      const py = useV ? p.y + (p.y - q.y) / (p.t - q.t) * dt + 0.5 * g * dt * (dt + p.t - q.t) : p.y;
      let best = Infinity;
      for (const c of ok) {
        if (Math.hypot(c.x - p.x, c.y - p.y) > (o.speed * dt + o.slack) * R) continue;
        const cost = Math.min(Math.hypot(c.x - px, c.y - py), Math.hypot(c.x - p.x, c.y - p.y) + R) / R - 2 * c.score;
        if (cost < best) { best = cost; pick = c; }
      }
      if (!pick) return null;
    }
    const d = { t, x: pick.x, y: pick.y, score: pick.score };
    this.points.push(d); return d;
  }
  flush() {
    const P = this.points, o = this.o; this.points = [];
    if (P.length < o.minPoints) return;
    const u = P.map(d => ({ x: (d.x - this.rim.x) / this.rim.r, y: (d.y - this.rim.y) / this.rim.r }));
    // The ball must be above the rim and then come down close to it: dribbles and passes are not attempts.
    const top = u.findIndex(d => d.y < o.above && Math.abs(d.x) < o.reach);
    if (top < 0) return;
    const close = u.slice(top).some(d => Math.hypot(d.x, d.y) < 2.2);
    const falling = u.slice(top).some((d, i, a) => i && d.y > a[i - 1].y);
    if (!close || !falling) return;
    this.onShot({ ...decideV2(P, this.rim), points: P });
  }
}
