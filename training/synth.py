"""Synthetic training images for the RimCount ball detector.

No basketball footage and no pictures of players are used. Every sample is drawn from
scratch (some backgrounds are stock test photos from scikit-image, one of which shows a
man with a camera):
three moments in time of a hoop, a moving ball and moving distractors, cropped
and scaled the way the app crops real video (rim centred, 11 rim-radii wide).
Channels: R, G, B of the middle frame, grey of the previous and next frames.
"""
import cv2, numpy as np
from skimage import data

S = 160                 # crop size in pixels
R = S / 11              # rim radius in crop pixels
CX, CY = S / 2, S * 0.55  # rim centre in the crop
H = S // 2              # heatmap size

def _photos():
    out = []
    for n in ("brick", "grass", "gravel", "coffee", "rocket", "chelsea", "text", "page", "camera", "coins", "moon"):
        try:
            im = getattr(data, n)()
        except Exception:
            continue
        if im.ndim == 2: im = np.stack([im] * 3, -1)
        out.append(im[..., :3].astype(np.uint8))
    return out
PHOTOS = _photos()

def background(g):
    k = g.integers(5)
    base = g.integers(30, 235, 3).astype(np.float32)
    im = np.ones((S, S, 3), np.float32) * base
    if k == 0:      # sky style gradient
        im = np.linspace(0, 1, S)[:, None, None] * (g.integers(40, 250, 3) - base) + base
        im = np.repeat(im, S, 1).astype(np.float32)
    elif k == 1:    # brick or panel wall
        bh, bw = g.integers(6, 30), g.integers(14, 60)
        for r in range(S // bh + 1):
            off = (r % 2) * bw // 2
            for c in range(-1, S // bw + 1):
                cv2.rectangle(im, (c * bw + off, r * bh), ((c + 1) * bw + off - 1, (r + 1) * bh - 1), (base + g.normal(0, 12, 3)).tolist(), -1)
    elif k in (2, 3) and PHOTOS:
        p = PHOTOS[g.integers(len(PHOTOS))]; s = int(g.integers(60, min(p.shape[:2])))
        y, x = g.integers(p.shape[0] - s + 1), g.integers(p.shape[1] - s + 1)
        im = cv2.resize(p[y:y + s, x:x + s], (S, S)).astype(np.float32) * g.uniform(.4, 1.1)
    for _ in range(g.integers(0, 9)):   # beams, windows, shadows
        c = g.integers(0, 255, 3).tolist(); p = g.integers(-20, S + 20, 4)
        if g.random() < .6: cv2.line(im, tuple(map(int, p[:2])), tuple(map(int, p[2:])), c, int(g.integers(1, 7)))
        else: cv2.rectangle(im, tuple(map(int, p[:2])), tuple(map(int, p[:2] + g.integers(4, 50, 2))), c, -1)
    if g.random() < .65:   # most halls are not neon
        im = im * .3 + im.mean(2, keepdims=True) * np.array([1.05, 1, .9], np.float32) * .7
    return im.astype(np.float32)

def hoop_params(g):
    return dict(sq=g.uniform(.08, .4), col=tuple(map(int, (g.integers(150, 255), g.integers(30, 110), g.integers(10, 80)))),
                net=(np.array([1, 1, 1]) * g.integers(130, 255)).tolist(), nl=g.uniform(.9, 1.7), n=int(g.integers(5, 11)),
                board=g.random() < .85, bw=g.uniform(1.6, 3.4), bh=g.uniform(1.8, 2.9), dx=g.uniform(-.4, 1.8), skew=g.uniform(-.35, .35),
                bc=g.integers(120, 255, 3).tolist(), alpha=g.uniform(.1, 1), edge=g.integers(0, 255, 3).tolist(), red=g.random() < .3)

def draw_board(im, h):
    if not h["board"]: return
    x0, x1 = CX + (h["dx"] - h["bw"]) * R, CX + (h["dx"] + h["bw"]) * R; y1 = CY + .35 * R; y0 = y1 - h["bh"] * R
    sk = h["skew"] * (x1 - x0)
    P = np.array([[x0, y0], [x1, y0 - sk], [x1, y1 - sk * .5], [x0, y1]], np.int32)
    o = im.copy(); cv2.fillPoly(o, [P], h["bc"]); im[:] = o * h["alpha"] + im * (1 - h["alpha"])
    cv2.polylines(im, [P], True, h["edge"], 2)
    c = P.mean(0); w = np.array([[-.8, -.5], [.8, -.5], [.8, .7], [-.8, .7]]) * R
    cv2.polylines(im, [(c + w).astype(np.int32)], True, h["col"] if h["red"] else (235, 235, 235), 1)

def draw_net(im, h, sway):
    top = [(CX + np.cos(a) * R, CY + np.sin(a) * R * h["sq"]) for a in np.linspace(0, np.pi, h["n"])]
    L = h["nl"] * R
    bot = [(CX + (x - CX) * .5 + sway[0], y + L + sway[1]) for x, y in top]
    for i in range(h["n"]):
        for j in (i - 1, i + 1):
            if 0 <= j < h["n"]: cv2.line(im, tuple(np.int32(top[i])), tuple(np.int32(bot[j])), h["net"], 1, cv2.LINE_AA)
    cv2.ellipse(im, (int(CX), int(CY)), (int(R), max(1, int(R * h["sq"]))), 0, 0, 180, tuple(map(int, h["col"])), 2, cv2.LINE_AA)

def draw_rim_back(im, h):
    cv2.ellipse(im, (int(CX), int(CY)), (int(R), max(1, int(R * h["sq"]))), 0, 180, 360, tuple(map(int, h["col"])), 1, cv2.LINE_AA)

def ball_patch(g, r, col, ang):
    n = int(np.ceil(r)) * 2 + 3; c = n / 2 - .5
    yy, xx = np.mgrid[:n, :n].astype(np.float32); d = np.hypot(xx - c, yy - c)
    lx, ly = ang[1], ang[2]
    k = ang[3]
    shade = np.clip(1.05 - k * np.hypot(xx - c - lx * r, yy - c - ly * r) / r, .25, 1.25)
    p = np.array(col, np.float32)[None, None] * shade[..., None]
    q = p.copy()
    ca, sa = np.cos(ang[0]), np.sin(ang[0])
    pt = lambda u, v: (int(c + (u * ca - v * sa) * r), int(c + (u * sa + v * ca) * r))
    cv2.line(q, pt(-1, 0), pt(1, 0), (25, 18, 15), 1); cv2.line(q, pt(0, -1), pt(0, 1), (25, 18, 15), 1)
    if r > 5: cv2.ellipse(q, pt(1.1, 0), (int(r * .8), int(r * .8)), 0, 0, 360, (25, 18, 15), 1)
    p = p * .45 + q * .55
    return p, np.clip(r - d + .5, 0, 1)

def paste_ball(im, g, x0, y0, x1, y1, r, col, ang):
    """Motion blur: average the ball over the distance covered while the shutter is open."""
    n = int(np.clip(np.hypot(x1 - x0, y1 - y0) / 1.5, 1, 9)); acc = np.zeros((S, S, 3), np.float32); A = np.zeros((S, S), np.float32)
    p, a = ball_patch(g, r, col, ang); m = p.shape[0]
    for i in range(n):
        f = i / max(1, n - 1); x = x0 + (x1 - x0) * f; y = y0 + (y1 - y0) * f
        M = np.float32([[1, 0, x - m / 2 + .5], [0, 1, y - m / 2 + .5]])
        aa = cv2.warpAffine(a, M, (S, S)); A += aa / n; acc += cv2.warpAffine(p * a[..., None], M, (S, S)) / n
    im[:] = im * (1 - A[..., None]) + acc

def person(g):
    r = g.uniform(.45, .85) * R
    return dict(x=g.uniform(-5, 5) * R + CX, y=CY + g.uniform(.5, 5.2) * R, r=r, v=g.normal(0, 1.2, 2) * R, arm=g.random() < .7,
                hair=g.integers(5, 75, 3).tolist(), skin=(np.array([225, 175, 140]) * g.uniform(.3, 1.05)).tolist(), shirt=g.integers(0, 255, 3).tolist(), a=g.uniform(-.5, .5), w=g.normal(0, 3))

def draw_person(im, p, t):
    x, y = p["x"] + p["v"][0] * t, p["y"] + p["v"][1] * t; r = p["r"]; I = lambda a, b: (int(a), int(b))
    cv2.ellipse(im, I(x, y + 4.6 * r), I(1.9 * r, 3.4 * r), 0, 0, 360, p["shirt"], -1)
    if p["arm"]:
        for s in (-1, 1):
            a = p["a"] * s + p["w"] * t; e = (x + s * 1.7 * r, y + 1.2 * r); h = (e[0] + np.sin(a) * 3.2 * r, e[1] - np.cos(a) * 3.2 * r)
            cv2.line(im, I(x + s * 1.4 * r, y + 2.4 * r), I(*e), p["skin"], max(2, int(.6 * r))); cv2.line(im, I(*e), I(*h), p["skin"], max(2, int(.5 * r)))
    cv2.ellipse(im, I(x, y), I(r, 1.2 * r), 0, 0, 360, p["skin"], -1); cv2.ellipse(im, I(x, y - .25 * r), I(r, r), 0, 0, 360, p["hair"], -1)

def sample(g):
    bg = background(g); h = hoop_params(g); hoop = g.random() < .95
    if hoop: draw_board(bg, h); draw_rim_back(bg, h)
    dt = g.uniform(1 / 32, 1 / 12); sh = g.uniform(.15, .6) * min(dt, 1 / 30)
    people = [person(g) for _ in range(g.choice([0, 0, 1, 1, 2]))]
    balls = []
    grav = 9.81 / .2286 * R             # gravity in crop pixels, from the real rim radius (22.86 cm)
    for _ in range(g.choice([0, 1, 2], p=[.25, .7, .05])):
        k = g.random(); r = g.uniform(.40, .62) * R if g.random() < .75 else g.uniform(.62, 1.05) * R
        if k < .45: x, y = CX + g.normal(0, 1) * R, CY + g.uniform(-2, 3) * R
        else: x, y = g.uniform(2, S - 2), g.uniform(2, S - 2)
        v = np.array([g.normal(0, 14), g.normal(5, 16)]) * R if g.random() < .93 else np.zeros(2)
        hue = g.random()
        col = np.array([200, 100, 45]) * g.uniform(.28, 1.15) if hue < .6 else np.array([120, 62, 50]) * g.uniform(.4, 1.4) if hue < .93 else g.integers(20, 250, 3)
        balls.append((x, y, v, r, np.clip(col + g.normal(0, 10, 3), 0, 255), (g.uniform(0, 3), g.uniform(-.5, .5), g.uniform(-.8, .1), g.uniform(.1, .6)), g.normal(0, 8)))
    sway = [g.normal(0, .25, 2) * R if g.random() < .5 else np.zeros(2) for _ in range(3)]
    jit = g.normal(0, .25, (3, 2)); gain = g.uniform(.65, 1.25); noise = g.uniform(0, 7); blur = g.uniform(0, 1.1); front = g.random() < .5
    fr = []
    for i, t in enumerate((-dt, 0, dt)):
        im = bg.copy()
        for p in people: draw_person(im, p, t)
        def B():
            for x, y, v, r, col, ang, sp in balls:
                f = lambda u: (x + v[0] * u, y + v[1] * u + .5 * grav * u * u * (v.any()))
                paste_ball(im, g, *f(t - sh / 2), *f(t + sh / 2), r, col, (ang[0] + sp * t, *ang[1:]))
        if front:
            if hoop: draw_net(im, h, sway[i])
            B()
        else:
            B()
            if hoop: draw_net(im, h, sway[i])
        im = cv2.warpAffine(im, np.float32([[1, 0, jit[i, 0]], [0, 1, jit[i, 1]]]), (S, S), borderMode=cv2.BORDER_REPLICATE)
        if blur > .3: im = cv2.GaussianBlur(im, (0, 0), blur)
        im = np.clip(im * gain + g.normal(0, noise, (S, S, 1)), 0, 255).astype(np.uint8)
        if g.random() < .6: im = cv2.imdecode(cv2.imencode(".jpg", im, [1, int(g.integers(35, 92))])[1], 1)
        fr.append(im)
    gy = lambda a: cv2.cvtColor(a, cv2.COLOR_RGB2GRAY)[..., None]
    x = np.concatenate([fr[1], gy(fr[0]), gy(fr[2])], -1)
    hm = np.zeros((H, H), np.float32); yy, xx = np.mgrid[:H, :H]
    for b in balls: hm = np.maximum(hm, np.exp(-((xx + .5 - b[0] / 2) ** 2 + (yy + .5 - b[1] / 2) ** 2) / (2 * 1.6 ** 2)))
    return x, (hm * 255).astype(np.uint8)

if __name__ == "__main__":
    import sys
    g = np.random.default_rng(1); T = [sample(g) for _ in range(40)]
    a = np.vstack([np.hstack([np.where((cv2.resize(T[r * 10 + c][1], (S, S))[..., None] > 150) & (np.indices((S, S)).sum(0)[..., None] % 3 == 0), [0, 255, 0], T[r * 10 + c][0][..., :3]) for c in range(10)]) for r in range(4)])
    cv2.imwrite(sys.argv[1], a[..., ::-1].astype(np.uint8))
