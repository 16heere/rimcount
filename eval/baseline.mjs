import { readFileSync, writeFileSync } from 'node:fs'; import { ShotTracker } from '../app/core/tracker.js';
const C = JSON.parse(readFileSync('eval/baseline-detections.json')), T = JSON.parse(readFileSync('eval/test.json')).clips, res = {};
// Rim positions after each camera jump in indoor.mp4, measured by hand for the baseline only.
const rimAt = (c, t) => c.file !== 'indoor.mp4' ? c.rim : t < 18.95 || (t >= 30.75 && t < 50.2) ? c.rim : t < 81.6 ? { x: 360, y: 146, r: 19.5 } : { x: 404, y: 170, r: 17.5 };
for (const min of [.35, .1]) { let ok = 0, wrong = 0, unsure = 0, lost = 0, n = 0, extra = 0, seen = 0, ours = 0, fr = 0;
  for (const c of C) { const got = [], k = new ShotTracker(rimAt(c, 0), s => got.push(s), { minScore: min }); for (const f of c.frames) { k.setRim(rimAt(c, f.t)); k.push(f.t, f.c); } k.flush();
    const D = T.find(x => x.file === c.file)?.det ?? [];
    for (const s of c.shots.filter(s => s.split === 'test')) { n++; const g = got.find(g => Math.abs(g.t - s.t) < 1.2); !g ? lost++ : g.result === s.truth ? ok++ : g.result === 'unsure' ? unsure++ : wrong++;
      // Ball visible near the rim: 0.4 s before to 0.3 s after. Count frames with a detection inside the analysed square.
      for (const f of c.frames) if (f.t > s.t - .4 && f.t < s.t + .3) { const r = rimAt(c, f.t); fr++; if (f.c.some(d => d.score >= min && Math.abs(d.x - r.x) < 5.5 * r.r && Math.abs(d.y - r.y) < 5.5 * r.r)) seen++; const d = D.find(d => Math.abs(d[0] - f.t) < .03); if (d && d[3] >= .35) ours++; } } }
  res[`minScore ${min}`] = { shots: n, correct: ok, wrong, unsure, notFound: lost, framesNearRim: fr, baselineSawBall: +(100 * seen / fr).toFixed(1), rimcountSawBall: +(100 * ours / fr).toFixed(1) }; }
console.log(res); writeFileSync('eval/baseline.json', JSON.stringify(res, null, 1));
