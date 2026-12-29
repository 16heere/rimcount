"""Runs the real app code in a real browser on labelled clips and scores it.
Usage: python3 eval/evaluate.py tune|test [out.json]"""
import json, sys, subprocess, time, pathlib
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent; split = sys.argv[1]; lab = json.loads((root / "eval/labels.json").read_text())
srv = subprocess.Popen(["node", "serve.mjs", "8099"], cwd=root, stdout=subprocess.DEVNULL); time.sleep(1)
JS = """async ({rim, until}) => {
  const [{startSession}, P, {decideV1}] = await Promise.all([import('/core/session.js'), import('/core/pipeline.js'), import('/core/decide.js')]);
  const m = await (await fetch('/model/manifest.json')).json(), file = document.getElementById('evalclip').files[0], v = document.createElement('video');
  v.muted = true; v.src = URL.createObjectURL(file); await new Promise(r => v.onloadeddata = r);
  const shots = [], permit = startSession({group:'Adults Group A', drill:'Mixed shooting', consent:{written:true, optOut:true, device:true}});
  const an = new P.Analyser(await P.loadModel(m), permit, rim, s => shots.push(s)); const ctl = new AbortController(), t0 = performance.now(), det = [];
  await P.analyseClip(v, an, {signal: ctl.signal, onFrame: r => { if (r) { const b = r.candidates[0]; det.push([+r.t.toFixed(2), b ? +b.x.toFixed(1) : 0, b ? +b.y.toFixed(1) : 0, b ? +b.score.toFixed(2) : 0]); if (until && r.t > until) ctl.abort(); } }}); an.finish();
  const ms = an.ms.slice().sort((a,b)=>a-b);
  return {shots: shots.map(s => ({t:s.t, result:s.result, why:s.why, ratio:s.ratio, v1:decideV1(s.points, s.rim, {fps:20}), rim:s.rim, points:s.points})), det, frames:an.frames, medianMs:ms[ms.length>>1], wall:(performance.now()-t0)/1000, duration:v.duration, moved:an.moved};
}"""
out = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome"); 
        for c in lab["clips"]:
            gt = [s for s in c["shots"] if s["split"] == split]
            if not gt: continue
            pg = b.new_page(); pg.goto("http://localhost:8099/"); pg.evaluate("()=>{const i=document.createElement('input');i.type='file';i.id='evalclip';document.body.append(i)}")
            pg.set_input_files("#evalclip", str(root / "eval/clips" / c["file"])); pg.set_default_timeout(0)
            r = pg.evaluate(JS, {"rim": c["rim"], "until": 47.5 if split == "tune" else None}); pg.close()
            other = [s["t"] for s in c["shots"] if s["split"] != split]; got = [s for s in r["shots"] if s["t"] >= c.get("skipBefore", 0) and not any(abs(s["t"] - t) < 1.2 for t in other)]
            used = set()
            for s in gt:
                k = min((i for i in range(len(got)) if i not in used and abs(got[i]["t"] - s["t"]) < 1.2), key=lambda i: abs(got[i]["t"] - s["t"]), default=None)
                s["v2"] = got[k]["result"] if k is not None else "not found"; s["v1"] = got[k]["v1"] if k is not None else "not found"; s["why"] = got[k]["why"] if k is not None else ""; s["ratio"] = got[k].get("ratio") if k is not None else None
                if k is not None: used.add(k)
            out.append(dict(file=c["file"], shots=gt, extra=[{"t": g["t"], "result": g["result"], "why": g["why"]} for i, g in enumerate(got) if i not in used], frames=r["frames"], medianMs=round(r["medianMs"], 1), seconds=round(r["wall"], 1), duration=round(r["duration"], 1), moved=r["moved"], det=r["det"]))
        ver = b.version; b.close()
finally: srv.terminate()
S = [s for c in out for s in c["shots"]]; n = len(S)
sm = {"split": split, "shots": n, "makes": sum(s["truth"] == "make" for s in S), "misses": sum(s["truth"] == "miss" for s in S), "browser": "Chrome " + ver}
for v in ("v1", "v2"):
    sm[v] = {"correct": sum(s[v] == s["truth"] for s in S), "wrong": sum(s[v] in ("make", "miss") and s[v] != s["truth"] for s in S), "unsure": sum(s[v] == "unsure" for s in S), "notFound": sum(s[v] == "not found" for s in S), "missesCalledMake": sum(s["truth"] == "miss" and s[v] == "make" for s in S)}
sm["extraShots"] = sum(len(c["extra"]) for c in out)
json.dump({"summary": sm, "clips": out}, open(sys.argv[2] if len(sys.argv) > 2 else root / f"eval/{split}.json", "w"), indent=0)
print(json.dumps(sm, indent=1))
for c in out:
    print(c["file"], "frames", c["frames"], "ms", c["medianMs"], "took", c["seconds"], "of", c["duration"], "moved", c["moved"], "extra", c["extra"])
    for s in c["shots"]: print("  ", s["t"], s["truth"], "->", s["v2"], "| v1", s["v1"], "|", s["why"], s["ratio"] and round(s["ratio"], 2))
