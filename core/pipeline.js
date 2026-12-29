// Camera or clip -> crop -> network -> tracker -> shots. Everything runs in this page.
import { SIZE, HEAT, cropFor, toGrey, pack, peaks, loadVerified } from './detector.js';
import { ShotTracker } from './tracker.js';
import { RimLock } from './rimlock.js';
import { requirePermit } from './session.js';
import * as ort from '../vendor/ort.wasm.min.mjs';

ort.env.wasm.numThreads = 1;   // threads need special server headers that free static hosting cannot send
ort.env.wasm.wasmPaths = new URL('../vendor/', import.meta.url).href;

let model;
export async function loadModel(manifest) {
  if (!model) model = ort.InferenceSession.create(await loadVerified(new URL('../model/ball.onnx', import.meta.url), manifest.sha256), { executionProviders: ['wasm'] }).catch(e => { model = null; throw e; });
  return model;
}
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; return g; };

const LOCK_R = 7, LOCK = 2 * (Math.round(2 * LOCK_R) + 6 * LOCK_R) + 1;    // rim is 7 px wide in the lock view
export class Analyser {
  constructor(session, permit, rim, onShot, opts = {}) {
    requirePermit(permit);
    Object.assign(this, { session, permit, rim: { ...rim }, buf: [], ms: [], frames: 0, seen: 0, moved: 0, lost: false, lockT: -1 });
    this.follow = opts.follow !== false; this.minPeak = opts.minPeak ?? 0.2; this.onGrab = opts.onGrab;
    this.tracker = new ShotTracker(this.rim, s => onShot({ ...s, rim: { ...this.rim } }), opts.track);
    this.view = canvas(SIZE, SIZE); this.lockView = canvas(LOCK, LOCK);
  }
  grab(src, t) {
    const c = cropFor(this.rim); this.view.fillStyle = '#000'; this.view.fillRect(0, 0, SIZE, SIZE);
    this.view.drawImage(src, c.x, c.y, c.side, c.side, 0, 0, SIZE, SIZE);
    const rgba = this.view.getImageData(0, 0, SIZE, SIZE).data; return { t, crop: c, rgba, grey: toGrey(rgba) };
  }
  lockGrey(src) {
    const k = this.rim.r / LOCK_R, side = LOCK * k; this.lockView.fillStyle = '#000'; this.lockView.fillRect(0, 0, LOCK, LOCK);
    this.lockView.drawImage(src, this.rim.x - side / 2, this.rim.y - side / 2, side, side, 0, 0, LOCK, LOCK);
    const d = this.lockView.getImageData(0, 0, LOCK, LOCK).data, g = new Float32Array(LOCK * LOCK);
    for (let i = 0; i < g.length; i++) g[i] = d[4 * i] * .3 + d[4 * i + 1] * .59 + d[4 * i + 2] * .11; return g;
  }
  checkRim(src, t) {
    if (!this.follow || t - this.lockT < 0.5 && this.lockT >= 0) return; this.lockT = t;
    const g = this.lockGrey(src), c = LOCK >> 1;
    if (!this.lock) { this.lock = new RimLock(g, LOCK, LOCK, c, c, 2 * LOCK_R); return; }
    const f = this.lock.find(g, LOCK, LOCK, c, c, 6 * LOCK_R - 2);
    this.lost = f.score < 0.45;
    const far = Math.hypot(f.dx, f.dy) > 1.5;
    if (far && f.score > 0.6 && this.pending && Math.hypot(f.dx - this.pending.dx, f.dy - this.pending.dy) <= 2) {   // same answer twice running
      const k = this.rim.r / LOCK_R; this.tracker.flush(); this.rim = { ...this.rim, x: this.rim.x + f.dx * k, y: this.rim.y + f.dy * k };
      this.tracker.setRim(this.rim); this.buf = []; this.moved++; this.pending = null;
    } else this.pending = far && f.score > 0.6 ? f : null;
  }
  /** Feed one frame. Results are for the previous frame, because the network needs one frame either side. */
  async push(src, t) {
    requirePermit(this.permit);
    this.checkRim(src, t); const f = this.grab(src, t); this.buf.push(f); this.onGrab?.(src, t, f.crop);
    if (this.buf.length > 3) this.buf.shift(); if (this.buf.length < 3) return null;
    const [a, b, c] = this.buf; if (c.t - a.t > 0.5) return null;
    const t0 = performance.now();
    const out = await this.session.run({ frames: new ort.Tensor('float32', pack(a.grey, b.rgba, c.grey), [1, 5, SIZE, SIZE]) });
    this.ms.push(performance.now() - t0); this.frames++;
    const cand = peaks(out.heatmap.data, b.crop, this.minPeak); if (cand[0]?.score > 0.35) this.seen++;
    return { t: b.t, candidates: cand, ball: this.tracker.push(b.t, cand), crop: b.crop };
  }
  finish() { this.tracker.flush(); this.buf = []; }
}

/** Steps through a clip at a fixed rate, so a slow phone takes longer but misses nothing. */
export async function analyseClip(video, analyser, { fps = 20, onFrame, signal } = {}) {
  const seek = t => new Promise((ok, no) => { video.onseeked = ok; video.onerror = () => no(new Error('This clip could not be read.')); video.currentTime = t; });
  for (let i = 0; i / fps < video.duration - 0.02; i++) {
    if (signal?.aborted) return;
    await seek(i / fps + 0.001); const r = await analyser.push(video, i / fps); await onFrame?.(r, i / fps / video.duration);
  }
  analyser.finish();
}

/** Live camera: takes the newest frame whenever the phone is free. The session is never recorded. */
export async function analyseLive(video, analyser, { onFrame, signal }) {
  const t0 = performance.now(); let last = -1;
  while (!signal.aborted) {
    await new Promise(r => video.requestVideoFrameCallback ? video.requestVideoFrameCallback(r) : requestAnimationFrame(r));
    const t = (performance.now() - t0) / 1000; if (t - last < 1 / 31) continue; last = t;
    await onFrame?.(await analyser.push(video, t), null);
  }
  analyser.finish();
}
