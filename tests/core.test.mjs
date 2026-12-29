import test from 'node:test'; import assert from 'node:assert/strict';
import { decideV1, decideV2 } from '../app/core/decide.js';
import { ShotTracker } from '../app/core/tracker.js';
import { peaks, cropFor, HEAT, loadVerified, hex } from '../app/core/detector.js';
import { startSession, requirePermit, endSession, toRecord, Store, CONSENTS, GROUPS } from '../app/core/session.js';
import { ReplayBuffer, agreement } from '../app/core/replay.js';
import { RimLock } from '../app/core/rimlock.js';
const rim = { x: 300, y: 200, r: 20 }, G = 42.9 * 20;
// Falls to the rim at x offset dx, then: slow = share of free-fall kept below it, drift = sideways speed after
const fall = ({ dx = 0, slow = .5, drift = 0, fps = 30, vIn = 420 }) => { const p = []; for (let t = -.4; t < .5; t += 1 / fps) p.push(t < 0 ? { t: t + 1, x: 300 + dx + t * 30, y: 200 + vIn * t + G * t * t / 2 } : { t: t + 1, x: 300 + dx + drift * t, y: 200 + slow * (vIn * t + G * t * t / 2) }); return p; };

test('a ball slowed by the net is a make', () => assert.equal(decideV2(fall({}), rim).result, 'make'));
test('a ball outside the rim is a miss', () => assert.equal(decideV2(fall({ dx: 45, slow: 1 }), rim).result, 'miss'));
test('a ball kicked sideways off the rim is a miss', () => assert.equal(decideV2(fall({ drift: 300 }), rim).result, 'miss'));
test('depth: lined up but still in free fall is unsure (v1 wrongly says make)', () => { const p = fall({ slow: 1 }); assert.equal(decideV1(p, rim), 'make'); assert.equal(decideV2(p, rim).result, 'unsure'); });
test('never seen below the rim is unsure (v1 wrongly says make)', () => { const p = fall({}).filter(d => d.y < 208); assert.equal(decideV1(p, rim), 'make'); assert.equal(decideV2(p, rim).result, 'unsure'); });
test('the decision does not change with zoom', () => { for (const k of [.5, 1, 3]) assert.equal(decideV2(fall({}).map(d => ({ ...d, x: d.x * k, y: d.y * k })), { x: 300 * k, y: 200 * k, r: 20 * k }).result, 'make'); });
test('the decision does not change between 12 and 60 frames a second', () => { for (const fps of [12, 15, 30, 60]) assert.equal(decideV2(fall({ fps }), rim).result, 'make'); });
test('empty and single-point tracks do not crash', () => { assert.equal(decideV2([], rim).result, 'miss'); assert.equal(decideV2([{ t: 0, x: 1, y: 1 }], rim).result, 'miss'); });

const feed = pts => { const got = [], k = new ShotTracker(rim, s => got.push(s)); for (const p of pts) k.push(p.t, [].concat(p.c ?? { x: p.x, y: p.y, score: .9 })); k.flush(); return got; };
test('tracker reports two shots as two', () => { const a = fall({}); assert.deepEqual(feed([...a, ...a.map(d => ({ ...d, t: d.t + 3 }))]).map(s => s.result), ['make', 'make']); });
test('tracker ignores a dribble below the rim', () => assert.equal(feed(Array.from({ length: 40 }, (_, i) => ({ t: i / 30, x: 300, y: 330 + 30 * Math.sin(i / 3) }))).length, 0));
test('tracker ignores a far-off false detection', () => { const a = fall({}).map(d => ({ t: d.t, c: [{ x: d.x, y: d.y, score: .7 }, { x: 420, y: 90, score: .75 }] })); a[0].c.pop(); assert.equal(feed(a)[0].result, 'make'); });
test('heatmap peak maps back to video pixels', () => { const h = new Float32Array(HEAT * HEAT), c = cropFor(rim); h[44 * HEAT + 40] = .9; const [p] = peaks(h, c); assert.ok(Math.abs(p.x - (c.x + 40.5 / HEAT * c.side)) < .01 && Math.abs(p.y - (c.y + 44.5 / HEAT * c.side)) < .01); });
test('rim lock finds a camera that moved', () => { const w = 121, g = (ox, oy) => Float32Array.from({ length: w * w }, (_, i) => 100 + 60 * Math.sin((i % w - ox) / 3) * Math.cos((Math.floor(i / w) - oy) / 4) + 40 * Math.exp(-((i % w - ox - 60) ** 2 + (Math.floor(i / w) - oy - 60) ** 2) / 50)); const f = new RimLock(g(0, 0), w, w, 60, 60, 14).find(g(6, -4), w, w, 60, 60, 20); assert.deepEqual([f.dx, f.dy], [6, -4]); });

const ok = Object.fromEntries(Object.keys(CONSENTS).map(k => [k, true])), base = { group: GROUPS[0], drill: 'Free throws' };
test('security: no session without every consent box', () => { for (const k of Object.keys(ok)) assert.throws(() => startSession({ ...base, consent: { ...ok, [k]: false } }), { code: 'CONSENT' }); assert.throws(() => startSession({ ...base }), { code: 'CONSENT' }); });
test('security: a forged or expired permit is refused', () => { assert.throws(() => requirePermit({ ...base, at: 1 }), { code: 'CONSENT' }); const p = startSession({ ...base, consent: ok }); requirePermit(p); endSession(p); assert.throws(() => requirePermit(p), { code: 'CONSENT' }); });
test('privacy: a typed name is refused as a group', () => assert.throws(() => startSession({ ...base, group: 'Jamie Smith', consent: ok })));
test('privacy: saved record holds scores only, even if a shot carries footage', () => { const p = startSession({ ...base, consent: ok }); assert.deepEqual(Object.keys(toRecord(p, [{ result: 'make', frame: 'data:image/png', points: [1] }])), ['date', 'group', 'drill', 'makes', 'attempts', 'unsure']); });
test('privacy: records over 12 months old are removed', () => { const m = {}, s = new Store({ getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; }, removeItem: k => delete m[k] }); s.add({ date: '2025-01-01' }); s.add({ date: '2026-12-20' }); assert.equal(s.all(Date.parse('2026-12-29')).length, 1); });
test('security: an altered model file is refused', async () => { const real = globalThis.fetch, good = new Uint8Array([1, 2, 3]), h = hex(await crypto.subtle.digest('SHA-256', good)); try { globalThis.fetch = async () => new Response(good); assert.equal((await loadVerified('x', h)).byteLength, 3); globalThis.fetch = async () => new Response(new Uint8Array([1, 2, 4])); await assert.rejects(loadVerified('x', h), { code: 'INTEGRITY' }); } finally { globalThis.fetch = real; } });

test('replay keeps only frames around a shot and drops the rest', () => { const b = new ReplayBuffer(); let r; for (let i = 0; i < 600; i++) { const t = i / 15; b.add({ t }); if (i === 300) r = b.keep(19); } assert.ok(r.frames[0].t >= 17.7 && r.frames.at(-1).t <= 20 && r.frames.length > 30); assert.ok(b.recent.length < 105); assert.deepEqual(r.frames.map(f => f.t), [...new Set(r.frames.map(f => f.t))]); });
test('privacy: clearing replays empties every frame', () => { const b = new ReplayBuffer(); for (let i = 0; i < 60; i++) b.add({ t: i / 15 }); const r = b.keep(3); b.clear(); assert.equal(r.frames.length + b.recent.length + b.all.length, 0); });
test('agreement counts only checked shots that both sides called', () => assert.deepEqual(agreement([{ call: 'make', result: 'make', checked: true }, { call: 'make', result: 'miss', checked: true }, { call: 'unsure', result: 'make', checked: true }, { call: 'miss', result: 'miss' }]), { checked: 3, judged: 2, right: 1 }));
