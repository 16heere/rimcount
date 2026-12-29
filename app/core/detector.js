// The AI step. Crops around the rim, runs the network, returns ball candidates.
export const SIZE = 160, SPAN = 11, CENTRE_Y = 0.55, HEAT = 80;

/** Region of the video that is analysed. Nothing outside it is ever read by the model. */
export function cropFor(rim) {
  const side = rim.r * SPAN;
  return { x: rim.x - side / 2, y: rim.y - side * CENTRE_Y, side };
}

export const toGrey = (rgba, out = new Uint8Array(SIZE * SIZE)) => {
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return out;
};

/** Middle frame in colour, previous and next frames in grey: movement gives the ball away. */
export function pack(prevGrey, rgba, nextGrey) {
  const n = SIZE * SIZE, x = new Float32Array(5 * n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    x[i] = rgba[j]; x[n + i] = rgba[j + 1]; x[2 * n + i] = rgba[j + 2]; x[3 * n + i] = prevGrey[i]; x[4 * n + i] = nextGrey[i];
  }
  return x;
}

/** Local maxima of the heatmap, in video pixels. */
export function peaks(heat, crop, min = 0.2, max = 4) {
  const out = [], k = crop.side / HEAT;
  for (let y = 0; y < HEAT; y++) for (let x = 0; x < HEAT; x++) {
    const v = heat[y * HEAT + x]; if (v < min) continue;
    let top = true, sx = 0, sy = 0, sw = 0;
    for (let b = -2; b <= 2 && top; b++) for (let a = -2; a <= 2; a++) {
      const X = x + a, Y = y + b; if (X < 0 || Y < 0 || X >= HEAT || Y >= HEAT) continue;
      const w = heat[Y * HEAT + X];
      if (w > v || (w === v && (b < 0 || (b === 0 && a < 0)))) { top = false; break; }
      sx += w * X; sy += w * Y; sw += w;
    }
    if (top) out.push({ x: crop.x + (sx / sw + 0.5) * k, y: crop.y + (sy / sw + 0.5) * k, score: v });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max);
}

export const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

/** Refuse to run a model file whose fingerprint does not match the one shipped with the code. */
export async function loadVerified(url, expected) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Model could not be loaded (${res.status})`);
  const buf = await res.arrayBuffer(), got = hex(await crypto.subtle.digest('SHA-256', buf));
  if (got !== expected) throw Object.assign(new Error('Model file failed its integrity check, so RimCount will not run it.'), { code: 'INTEGRITY', got, expected });
  return buf;
}
