// Make / miss / unsure decision. Pure functions, no AI, no browser APIs, so the
// app, the simulation and the unit tests all run exactly this code.
// A detection is {t: seconds, x, y, r?} in pixels, with y increasing downwards.
// The rim is {x, y, r}: centre of the hoop and half its visible width.

/** Version 1: the rule shown in the 001 presentation, ported line by line from Python. */
export function decideV1(track, rim, { margin = 1, fps = 30 } = {}) {
  for (let i = 0; i + 1 < track.length; i++) {
    const a = track[i], b = track[i + 1];
    if (a.y < rim.y && rim.y <= b.y) {
      const k = (rim.y - a.y) / (b.y - a.y);
      const xCross = a.x + k * (b.x - a.x);
      if (Math.abs(xCross - rim.x) > rim.r * margin) continue;
      const below = track.filter(d => d.t >= b.t && d.t <= b.t + 12 / fps && d.y > rim.y + 8);
      if (!below.length || below.every(d => Math.abs(d.x - rim.x) <= rim.r * 1.8)) return 'make';
    }
  }
  return 'miss';
}

export const V2 = {
  inside: 1.0,        // crossing point must be within this many rim radii
  netDepth: 0.55,     // "below" starts this many radii under the rim
  netWidth: 1.25,     // a made ball leaves through the net, about this wide...
  spread: 2.0,        // ...widening by this many radii per second once it is out
  exitWithin: 1.0,    // seconds allowed for the ball to appear under the rim (nets slow it)
  maxGap: 0.35,       // longest blind gap across the rim we are willing to interpolate
  freeFall: 0.88,     // falling at more than this share of free-fall speed means no net was touched
  g: 42.9,            // gravity in rim radii per second squared
};

/**
 * Version 2. Differences from v1, each prompted by a test:
 *  - works in rim radii and seconds, so it does not depend on zoom or frame rate
 *  - says "unsure" when the ball was never seen under the rim (v1 said "make")
 *  - checks that the net slowed the ball. A ball passing in front of or behind the
 *    hoop looks inside the rim to one camera, but keeps falling freely.
 */
export function decideV2(track, rim, o = V2) {
  const u = track.map(d => ({ t: d.t, x: (d.x - rim.x) / rim.r, y: (d.y - rim.y) / rim.r }));
  let near = false, blind = false, side = false, free = false;
  for (let i = 0; i + 1 < u.length; i++) {
    const a = u[i], b = u[i + 1];
    if (!(a.y < 0 && b.y >= 0)) continue;
    const k = -a.y / (b.y - a.y), x = a.x + k * (b.x - a.x), t = a.t + k * (b.t - a.t);
    if (Math.abs(x) > o.inside) { if (Math.abs(x) < 2.5) near = true; continue; }
    const exit = u.filter(d => d.t >= b.t && d.t <= t + o.exitWithin && d.y > o.netDepth && d.y < 3.2);
    if (!exit.length || b.t - a.t > o.maxGap) { blind = true; continue; }
    if (exit.some(d => Math.abs(d.x) > o.netWidth + o.spread * (d.t - exit[0].t))) { side = true; continue; }
    const ratio = fallRatio(u, i, t, exit, o.g);
    if (ratio !== null && ratio > o.freeFall) { free = true; continue; }
    return { result: 'make', why: 'fell through the rim and the net slowed it', t, ratio };
  }
  const t = u.length ? u.reduce((m, d) => Math.hypot(d.x, d.y) < Math.hypot(m.x, m.y) ? d : m).t : 0;
  if (free) return { result: 'unsure', why: 'lined up with the rim but the net did not slow it, so it may have passed in front or behind', t };
  if (blind) return { result: 'unsure', why: 'reached the rim but was not seen underneath', t };
  if (side) return { result: 'miss', why: 'came off the rim to the side', t };
  return { result: 'miss', why: near ? 'dropped outside the rim' : 'never crossed the rim', t };
}

/** Distance fallen below the rim, as a share of what free fall from the same entry speed would give. */
export function fallRatio(u, i, tCross, exit, g = V2.g) {
  const before = u.filter((d, j) => j <= i && tCross - d.t < 0.25 && d.y < 0);
  if (!before.length) return null;
  // Each earlier point gives an estimate of speed at the rim: 0 - y = v*s - g*s^2/2 looking backwards.
  const vs = before.map(d => { const s = tCross - d.t; return s > 0.03 ? -d.y / s + g * s / 2 : null; }).filter(v => v !== null).sort((p, q) => p - q);
  if (!vs.length) return null;
  const v = vs[vs.length >> 1], last = exit.at(-1), s = last.t - tCross;
  if (s < 0.05) return null;
  return last.y / (v * s + g * s * s / 2);
}
