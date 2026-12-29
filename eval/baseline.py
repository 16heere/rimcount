"""Same tracker and same rule, but with an off-the-shelf detector (YOLOX-S, Apache-2.0, COCO 'sports ball') on whole frames.
Usage: python3 eval/baseline.py yolox_s.onnx 640   (then: node eval/baseline.mjs)"""
import cv2, json, sys, subprocess, numpy as np, onnxruntime as ort, pathlib
root = pathlib.Path(__file__).resolve().parent.parent; s = ort.InferenceSession(sys.argv[1]); Z = int(sys.argv[2]) if len(sys.argv) > 2 else 416
g, st = [], []
for k in (8, 16, 32): n = Z // k; yy, xx = np.mgrid[:n, :n]; g.append(np.stack([xx, yy], -1).reshape(-1, 2)); st.append(np.full((n * n, 1), k))
g = np.concatenate(g); st = np.concatenate(st)
def det(f):
    r = Z / max(f.shape[:2]); p = np.full((Z, Z, 3), 114, np.uint8); q = cv2.resize(f, None, fx=r, fy=r); p[:q.shape[0], :q.shape[1]] = q
    o = s.run(None, {s.get_inputs()[0].name: p.transpose(2, 0, 1)[None].astype(np.float32)})[0][0]; c = (o[:, :2] + g) * st / r; v = o[:, 4] * o[:, 37]
    return [dict(x=float(c[i, 0]), y=float(c[i, 1]), score=float(v[i])) for i in np.argsort(-v)[:4]]
lab = json.loads((root / "eval/labels.json").read_text()); trained = {c["file"]: c for c in json.loads((root / "eval/test.json").read_text())["clips"]}; out = []
for c in lab["clips"]:
    cap = cv2.VideoCapture(str(root / "eval/clips" / c["file"])); fps = cap.get(5); n = int(cap.get(7)); F = []; want = 0; i = 0
    while True:
        ok, f = cap.read()
        if not ok: break
        if i / fps >= want / 20 - 1e-6: F.append(dict(t=want / 20, c=det(f))); want += 1
        i += 1
    out.append(dict(**c, frames=F))
json.dump(out, open(root / "eval/baseline-detections.json", "w"))
