// Short replays so a coach can check each call. Only the square around the rim is kept,
// only for a couple of seconds either side of a shot, and only in memory.
export const REPLAY = { size: 320, fps: 15, before: 1.3, after: 1.0, hold: 6.5, quality: 0.72 };

/** Decides which frames to keep. No browser APIs, so it can be tested directly. */
export class ReplayBuffer {
  constructor(o = {}) { this.o = { ...REPLAY, ...o }; this.recent = []; this.open = []; this.all = []; this.last = -Infinity; }
  due(t) { return t - this.last >= 1 / this.o.fps - 0.004; }
  add(frame) {
    this.last = frame.t; this.recent.push(frame);
    while (this.recent.length && frame.t - this.recent[0].t > this.o.hold) this.recent.shift();   // everything between shots is dropped here
    this.open = this.open.filter(r => { if (frame.t > r.t + this.o.after) return false; r.frames.push(frame); return true; });
  }
  /** Call when a shot is found: keeps the frames around time t. */
  keep(t) {
    const r = { t, frames: this.recent.filter(f => f.t >= t - this.o.before && f.t <= t + this.o.after) };
    this.open.push(r); this.all.push(r); return r;
  }
  clear() { for (const r of this.all) r.frames.length = 0; this.recent = []; this.open = []; this.all = []; }
}

/** Copies the analysed square out of the video as a small JPEG. The copy is taken at once; compression finishes later. */
export function snapshot(ctx, src, t, crop) {
  const n = ctx.canvas.width; ctx.fillStyle = '#000'; ctx.fillRect(0, 0, n, n); ctx.drawImage(src, crop.x, crop.y, crop.side, crop.side, 0, 0, n, n);
  return { t, crop, blob: new Promise(r => ctx.canvas.toBlob(r, 'image/jpeg', REPLAY.quality)) };
}

/** How often the coach agreed with RimCount, over the shots they have checked. */
export function agreement(shots) {
  const seen = shots.filter(s => s.checked), judged = seen.filter(s => s.call !== 'unsure' && s.result !== 'unsure');
  return { checked: seen.length, judged: judged.length, right: judged.filter(s => s.call === s.result).length };
}
