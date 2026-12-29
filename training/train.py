"""Train the ball detector on synthetic data only and export it to ONNX.

A small U-Net that sees three moments at once and outputs a heatmap of where
the ball is, in the spirit of TrackNet (Huang et al., 2019) but ~100x smaller.
"""
import argparse, time, numpy as np, torch, torch.nn as nn, torch.nn.functional as F
from concurrent.futures import ProcessPoolExecutor
from synth import sample, S, H

def C(i, o, s=1): return nn.Sequential(nn.Conv2d(i, o, 3, s, 1, bias=False), nn.BatchNorm2d(o), nn.ReLU(inplace=True))
class Net(nn.Module):
    def __init__(s, w=16):
        super().__init__()
        s.a = nn.Sequential(C(5, w, 2), C(w, w)); s.b = nn.Sequential(C(w, 2 * w, 2), C(2 * w, 2 * w))
        s.c = nn.Sequential(C(2 * w, 3 * w, 2), C(3 * w, 3 * w)); s.d = nn.Sequential(C(3 * w, 4 * w, 2), C(4 * w, 4 * w), C(4 * w, 3 * w))
        s.u1 = C(6 * w, 2 * w); s.u2 = C(4 * w, w); s.u3 = C(2 * w, w); s.o = nn.Conv2d(w, 1, 1); nn.init.constant_(s.o.bias, -5.)
    def forward(s, x):
        x = x / 127.5 - 1; a = s.a(x); b = s.b(a); c = s.c(b); d = s.d(c); U = lambda t: F.interpolate(t, scale_factor=2., mode="nearest")
        return s.o(s.u3(torch.cat([a, U(s.u2(torch.cat([b, U(s.u1(torch.cat([c, U(d)], 1)))], 1)))], 1)))

def loss_fn(p, y):   # focal loss for heatmaps (CenterNet)
    q = torch.sigmoid(p).clamp(1e-5, 1 - 1e-5); pos = y > .95
    l = torch.where(pos, -(1 - q) ** 2 * q.log(), -(1 - y) ** 4 * q ** 2 * (1 - q).log())
    return l.sum() / max(1, pos.sum())

def chunk(a):
    seed, n = a; g = np.random.default_rng(seed); X = np.empty((n, 5, S, S), np.uint8); Y = np.empty((n, 1, H, H), np.uint8)
    for i in range(n): x, y = sample(g); X[i] = x.transpose(2, 0, 1); Y[i, 0] = y
    return X, Y
def make(seed, n):
    with ProcessPoolExecutor(2) as e: r = list(e.map(chunk, [(seed * 1000 + i, n // 8) for i in range(8)]))
    return np.concatenate([a for a, _ in r]), np.concatenate([b for _, b in r])

if __name__ == "__main__":
    P = argparse.ArgumentParser(); P.add_argument("--rounds", type=int, default=5); P.add_argument("--n", type=int, default=6000); P.add_argument("--epochs", type=int, default=2)
    P.add_argument("--out", default="ball.onnx"); A = P.parse_args(); torch.manual_seed(0); net = Net().to(memory_format=torch.channels_last)
    print("parameters", sum(p.numel() for p in net.parameters()), flush=True)
    bs = 32; tot = A.rounds * A.epochs * (A.n // bs); opt = torch.optim.AdamW(net.parameters(), 3e-3, weight_decay=1e-4); sch = torch.optim.lr_scheduler.OneCycleLR(opt, 4e-3, total_steps=tot + 1)
    VX, VY = make(99, 800); t0 = time.time()
    for r in range(A.rounds):
        X, Y = make(r + 1, A.n)     # fresh images every round
        for e in range(A.epochs):
            net.train(); L = 0; idx = np.random.default_rng(r * 10 + e).permutation(len(X))
            for i in range(0, len(X) - bs + 1, bs):
                j = np.sort(idx[i:i + bs]); x = torch.from_numpy(X[j]).float(); y = torch.from_numpy(Y[j]).float() / 255
                if np.random.random() < .5: x = x.flip(3); y = y.flip(3)
                l = loss_fn(net(x), y); opt.zero_grad(); l.backward(); opt.step(); sch.step(); L += l.item()
            net.eval(); hit = n = fp = neg = 0
            with torch.no_grad():
                for i in range(0, len(VX), 50):
                    p = torch.sigmoid(net(torch.from_numpy(VX[i:i + 50]).float()))[:, 0].flatten(1); y = torch.from_numpy(VY[i:i + 50]).float()[:, 0].flatten(1) / 255
                    m, k = p.max(1); has = y.max(1)[0] > .8; near = y.gather(1, k[:, None])[:, 0] > .2
                    hit += int((has & near & (m > .3)).sum()); n += int(has.sum()); fp += int((~has & (m > .3)).sum()); neg += int((~has).sum())
            print(f"round {r+1} epoch {e+1} loss {L/(len(X)//bs):.3f} synthetic recall {hit/n:.3f} false alarms {fp/neg:.3f} {time.time()-t0:.0f}s", flush=True)
        torch.save(net.state_dict(), A.out.replace(".onnx", ".pt"))
    class W(nn.Module):
        def __init__(s): super().__init__(); s.n = net
        def forward(s, x): return torch.sigmoid(s.n(x))
    torch.onnx.export(W().eval(), torch.zeros(1, 5, S, S), A.out, input_names=["frames"], output_names=["heatmap"], opset_version=17, dynamo=False)
    print("exported", flush=True)
