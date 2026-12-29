// Repeatable simulation of the make/miss rule. No AI and no video: it asks only
// "if the ball positions were this patchy, would the rule still be right?"
// Usage: node sim/simulate.mjs   -> writes sim/results.json and sim/results.csv
import { writeFileSync } from 'node:fs';
import { decideV1, decideV2 } from '../app/core/decide.js';

export function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const RIM = 0.2286, BALL = 0.12, RIM_H = 3.05, G = 9.81;

/** One shot in real 3D units. x: along the backboard, z: towards the shooter, y: up. */
export function shot(R) {
  const n = () => Math.sqrt(-2 * Math.log(1 - R())) * Math.cos(2 * Math.PI * R());
  const a = (R() - 0.5) * Math.PI * 0.9, far = 2 + R() * 5;                       // shooter position
  const from = { x: Math.sin(a) * far, z: Math.cos(a) * far, y: 2.2 };
  const wild = R() < 0.25 ? 3.2 : 1, aim = { x: n() * 0.15 * wild, z: n() * 0.2 * wild };   // where it meets the rim plane
  const apex = RIM_H + 0.6 + R() * 1.3, vy = Math.sqrt(2 * G * (apex - from.y)), T = vy / G + Math.sqrt(2 * (apex - RIM_H) / G);
  const v = { x: (aim.x - from.x) / T, z: (aim.z - from.z) / T };
  const d = Math.hypot(aim.x, aim.z), vDown = G * (T - vy / G);
  let kind, make = false;
  if (d < RIM - BALL * 0.55) { kind = 'clean make'; make = true; }
  else if (d < RIM) { make = R() < 0.6; kind = make ? 'rim and in' : 'rim out'; }
  else if (d < RIM + BALL) kind = 'rim out'; else kind = 'air ball';
  const out = { x: aim.x / (d || 1), z: aim.z / (d || 1) }, kick = 0.8 + R() * 1.6, up = 0.8 + R() * 1.6, side = (R() - 0.5) * 0.6, slow = 0.25 + R() * 0.45;
  const at = t => {
    if (t <= T) return { x: from.x + v.x * t, z: from.z + v.z * t, y: from.y + vy * t - G * t * t / 2 };
    const s = t - T;
    if (make) return { x: aim.x * Math.max(0.2, 1 - 3 * s) + side * s * 0.6, z: aim.z * Math.max(0.2, 1 - 3 * s), y: RIM_H - vDown * slow * s - G * s * s / 2 * 0.8 };
    if (kind === 'rim out') return { x: aim.x + out.x * kick * s, z: aim.z + out.z * kick * s, y: RIM_H + 0.08 + up * s - G * s * s / 2 };
    return { x: aim.x + v.x * s, z: aim.z + v.z * s, y: RIM_H - vDown * s - G * s * s / 2 };
  };
  return { kind, make, T, at };
}

/** Pinhole phone camera on a tripod. angle 0 = facing the backboard, 90 = side on. */
export function camera(angleDeg, dist = 7, height = 1.4, f = 1000) {
  const a = angleDeg * Math.PI / 180, C = { x: Math.sin(a) * dist, z: Math.cos(a) * dist, y: height }, pitch = Math.atan2(RIM_H - height, dist);
  return p => {
    const dx = p.x - C.x, dz = p.z - C.z, dy = p.y - C.y, fwd = -(dx * Math.sin(a) + dz * Math.cos(a)), right = dx * Math.cos(a) - dz * Math.sin(a);
    const z = fwd * Math.cos(pitch) + dy * Math.sin(pitch), y = dy * Math.cos(pitch) - fwd * Math.sin(pitch);
    return { x: 480 + f * right / z, y: 270 - f * y / z };
  };
}

export function observe(s, cam, R, { fps, drop, jitter = 1.5 }) {
  const n = () => Math.sqrt(-2 * Math.log(1 - R())) * Math.cos(2 * Math.PI * R()), track = [], off = R() / fps;
  for (let t = Math.max(0, s.T - 0.9) + off; t < s.T + 0.8; t += 1 / fps) {
    if (R() < drop) continue; const p = cam(s.at(t)); track.push({ t, x: p.x + n() * jitter, y: p.y + n() * jitter });
  }
  return track;
}

export function run({ shots = 2000, fps = 30, drop = 0, angle = null, seed = 1 }) {
  const R = rng(seed), out = { v1: 0, v2: 0, v2called: 0, unsure: 0, v1falseMake: 0, v2falseMake: 0, misses: 0, makes: 0 };
  for (let i = 0; i < shots; i++) {
    const s = shot(R), cam = camera(angle ?? R() * 90), c = cam({ x: 0, y: RIM_H, z: 0 }), rim = { ...c, r: RIM * 1000 / Math.hypot(7, RIM_H - 1.4) };
    const tr = observe(s, cam, R, { fps, drop }), truth = s.make ? 'make' : 'miss', a = decideV1(tr, rim, { fps }), b = decideV2(tr, rim).result;
    s.make ? out.makes++ : out.misses++;
    if (a === truth) out.v1++; if (b === truth) out.v2++; if (b === 'unsure') out.unsure++; else out.v2called++;
    if (!s.make && a === 'make') out.v1falseMake++; if (!s.make && b === 'make') out.v2falseMake++;
  }
  const pc = (a, b) => +(100 * a / b).toFixed(1);
  return { fps, drop, angle, shots, seed, makes: out.makes, misses: out.misses, v1Accuracy: pc(out.v1, shots), v2AccuracyWhenCalled: pc(out.v2, out.v2called), v2Unsure: pc(out.unsure, shots), v1FalseMakes: pc(out.v1falseMake, out.misses), v2FalseMakes: pc(out.v2falseMake, out.misses) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const res = { missing: [], fps: [], angle: [] };
  for (const d of [0, .1, .2, .3, .4, .5, .6, .7]) res.missing.push(run({ drop: d, seed: 100 + d * 10 }));
  for (const f of [8, 10, 15, 20, 30]) res.fps.push(run({ fps: f, drop: .3, seed: 200 + f }));
  for (const a of [0, 15, 30, 45, 60, 75, 90]) res.angle.push(run({ angle: a, drop: .3, seed: 300 + a }));
  for (const [k, v] of Object.entries(res)) { console.log(`\n${k}`); console.table(v.map(({ seed, shots, ...r }) => r)); }
  writeFileSync('sim/results.json', JSON.stringify(res, null, 1));
  const all = Object.entries(res).flatMap(([k, v]) => v.map(r => ({ sweep: k, ...r }))); writeFileSync('sim/results.csv', [Object.keys(all[0]).join(), ...all.map(r => Object.values(r).join())].join('\n'));
}
