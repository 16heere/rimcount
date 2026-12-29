import { CONSENTS, GROUPS, DRILLS, startSession, endSession, toRecord, Store } from './core/session.js';
import { loadModel, Analyser, analyseClip, analyseLive } from './core/pipeline.js';
import { cropFor, hex } from './core/detector.js';
import { ReplayBuffer, REPLAY, snapshot, agreement } from './core/replay.js';

const main = document.getElementById('main'), store = new Store(localStorage);
const say = t => { document.getElementById('say').textContent = t; };
const manifest = await (await fetch('model/manifest.json')).json();
// Tiny element builder. Text always goes in as text, never as HTML.
const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k.startsWith('on')) e[k] = v; else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v);
  e.append(...kids.flat().filter(k => k != null)); return e;
};
const show = (...kids) => { main.replaceChildren(...kids.flat().filter(Boolean)); scrollTo(0, 0); main.focus({ preventScroll: true }); };
const pct = r => r.attempts ? Math.round(100 * r.makes / r.attempts) : 0;
let live = null;   // {permit, video, url, stream, rim, shots, stop}

/** Drops the footage: stops the camera, releases the clip and cancels the consent permit. */
function discard() {
  if (!live) return; live.stop?.abort(); live.replays?.clear(); live.stream?.getTracks().forEach(t => t.stop());
  if (live.url) URL.revokeObjectURL(live.url); if (live.video) { live.video.removeAttribute('src'); live.video.srcObject = null; live.video.load(); live.video.remove(); }
  if (live.permit) endSession(live.permit); live = null;
}

function home() {
  discard(); const all = store.all(), last = all.at(-1);
  if (!last) return show(h('h1', {}, 'Count makes without giving up a coach'), h('p', {}, 'Put a club phone on a tripod, line it up with the rim and let RimCount keep score. Video stays on this phone and is never saved.'), h('button', { class: 'go', onclick: setup }, 'New session'));
  const same = all.filter(r => r.group === last.group && r.drill === last.drill).slice(-6);
  show(h('h1', {}, last.group), h('p', { class: 'mute' }, `${last.drill}, ${day(last.date)}`),
    h('div', { class: 'big' }, `${last.makes}/${last.attempts}`), h('p', {}, h('strong', {}, `${pct(last)}% made`), last.unsure ? `. ${last.unsure} unsure, not counted.` : ''),
    same.length > 1 && [h('h2', {}, `Last ${same.length} sessions`), bars(same)],
    h('button', { class: 'go', onclick: setup }, 'New session'),
    h('h2', {}, 'All sessions'), h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, ['Date', 'Group', 'Drill', 'Made', ''].map(t => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, all.map((r, i) => h('tr', {}, h('td', { class: 'nw' }, day(r.date)), h('td', {}, r.group), h('td', {}, r.drill), h('td', {}, `${r.makes}/${r.attempts}`), h('td', {}, h('button', { class: 'sm', 'aria-label': `Delete ${r.group} ${r.drill} ${day(r.date)}`, onclick: () => { store.remove(i); home(); } }, 'Delete')))).reverse()))),
    h('p', { class: 'small mute' }, 'Sessions are removed automatically after 12 months.'));
}
const day = d => new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
function bars(rs) {
  return h('div', { class: 'bars', role: 'img', 'aria-label': rs.map(r => `${day(r.date)} ${pct(r)}%`).join(', ') }, rs.map(r => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), b = document.createElementNS('http://www.w3.org/2000/svg', 'rect'), p = pct(r);
    s.setAttribute('viewBox', '0 0 10 100'); s.setAttribute('preserveAspectRatio', 'none'); for (const [k, v] of Object.entries({ x: 0, y: 100 - p, width: 10, height: p })) b.setAttribute(k, v); s.append(b);
    return h('div', {}, `${p}%`, s, day(r.date));
  }));
}

function setup() {
  discard(); const consent = {}, pick = (id, label, list) => [h('label', { class: 'f', for: id }, label), h('select', { id }, list.map(o => h('option', {}, o)))];
  const err = h('div'), go = h('button', { class: 'go', disabled: true, onclick: () => {
    try { live = { permit: startSession({ group: document.getElementById('group').value, drill: document.getElementById('drill').value, consent }), shots: [] }; source(); }
    catch (e) { err.replaceChildren(h('p', { class: 'note bad', role: 'alert' }, e.message)); }
  } }, 'Start session');
  show(h('h1', {}, 'New session'), pick('group', 'Group', GROUPS), pick('drill', 'Drill', DRILLS), h('p', { class: 'small mute' }, 'Groups are chosen from a list so that players’ names are never typed in.'),
    h('h2', {}, 'Before you film'), Object.entries(CONSENTS).map(([k, t]) => h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'c-' + k, onchange: e => { consent[k] = e.target.checked; go.disabled = !Object.keys(CONSENTS).every(c => consent[c]); } }), t)), h('p'), go, err);
}

function source() {
  const input = h('input', { type: 'file', accept: 'video/*', class: 'sr', id: 'clip', onchange: () => input.files[0] && open({ file: input.files[0] }) });
  show(h('h1', {}, 'Point the phone at the rim'), h('p', {}, 'Stand it to the side of the hoop, between the corner and the wing. From straight in front, a ball that drops just short can look like a make.'),
    h('button', { class: 'go', onclick: () => open({}) }, 'Use the camera'), h('p'), h('div', { class: 'row' }, h('button', { onclick: () => input.click() }, 'Choose a clip on this phone')), input,
    h('p', { class: 'small mute' }, 'With the camera, only a short replay around each shot is held in memory, so you can check the calls. It is gone once you save or leave. A clip stays where it is on your phone, so delete it yourself afterwards if the club took it.'));
}

async function open({ file }) {
  // iPhones only decode a video that is on the page, marked playsinline and started from a tap.
  const video = h('video', { class: 'offstage', playsinline: true, muted: true, preload: 'auto' }); video.muted = true; video.playsInline = true; live.video = video; document.body.append(video);
  try {
    if (file) { live.url = URL.createObjectURL(file); video.src = live.url; video.load(); video.play().then(() => video.pause()).catch(() => {}); } else { live.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, frameRate: { ideal: 30 } } }); video.srcObject = live.stream; await video.play(); }
    await new Promise((ok, no) => { if (video.readyState >= 2) return ok(); video.onloadeddata = ok; video.onerror = () => no(new Error('This clip could not be read. On an iPhone, record with Settings, Camera, Formats set to Most Compatible.')); });
    if (file) await new Promise(ok => { video.onseeked = ok; video.currentTime = Math.min(0.1, video.duration / 2); });   // makes the first picture available to draw
  } catch (e) {
    const denied = e.name === 'NotAllowedError' || e.name === 'NotFoundError';
    return show(h('h1', {}, denied ? 'No camera available' : 'That did not open'), h('p', {}, denied ? 'Allow camera access in your browser settings, or choose a clip instead.' : e.message), h('button', { class: 'go', onclick: source }, 'Back'));
  }
  align();
}

function drawRim(g, rim, w) {
  const c = cropFor(rim); g.lineWidth = w / 260; g.strokeStyle = 'rgba(245,240,232,.75)'; g.setLineDash([w / 90, w / 120]); g.strokeRect(c.x, c.y, c.side, c.side); g.setLineDash([]);
  g.strokeStyle = '#ee7730'; g.lineWidth = w / 200; g.beginPath(); g.ellipse(rim.x, rim.y, rim.r, rim.r * .3, 0, 0, 7); g.stroke();
}
function align() {
  const v = live.video, W = v.videoWidth, H = v.videoHeight, c = h('canvas', { width: W, height: H, role: 'img', 'aria-label': 'Camera view with the rim marker' }), g = c.getContext('2d');
  live.rim ??= { x: W / 2, y: H / 3, r: W / 40 }; let on = true;
  const paint = () => { g.clearRect(0, 0, W, H); g.drawImage(v, 0, 0, W, H); drawRim(g, live.rim, W); }, loop = () => { if (!on || !live) return; paint(); if (live.stream) requestAnimationFrame(loop); };
  const move = e => { if (e.type === 'pointermove' && !e.buttons) return; const b = c.getBoundingClientRect(); live.rim.x = (e.clientX - b.left) / b.width * W; live.rim.y = (e.clientY - b.top) / b.height * H; paint(); };
  c.onpointerdown = e => { c.setPointerCapture(e.pointerId); move(e); }; c.onpointermove = move;
  const nudge = (dx, dy) => () => { live.rim.x += dx * W / 480; live.rim.y += dy * W / 480; paint(); };
  show(h('h1', {}, 'Line up the rim'), h('p', {}, 'Drag the orange ring onto the rim, then size it to match the rim’s width.'), h('div', { class: 'stage' }, c),
    h('label', { class: 'f', for: 'size' }, 'Ring size'), h('input', { type: 'range', id: 'size', min: 5, max: Math.round(W / 8), step: .5, value: live.rim.r, oninput: e => { live.rim.r = +e.target.value; paint(); } }),
    h('div', { class: 'row', role: 'group', 'aria-label': 'Fine position' }, h('button', { onclick: nudge(-1, 0) }, 'Left'), h('button', { onclick: nudge(1, 0) }, 'Right'), h('button', { onclick: nudge(0, -1) }, 'Up'), h('button', { onclick: nudge(0, 1) }, 'Down')),
    h('p', { class: 'small mute' }, 'Only the dashed square is analysed. Keep players’ faces out of it where you can.'), h('button', { class: 'go', id: 'count', onclick: () => { on = false; count(); } }, 'Start counting'));
  loop();
}

async function count() {
  const L = live, v = L.video, W = v.videoWidth, H = v.videoHeight, c = h('canvas', { width: W, height: H, role: 'img', 'aria-label': 'Video being analysed' }), g = c.getContext('2d');
  const n = { make: h('b', {}, '0'), miss: h('b', {}, '0'), unsure: h('b', {}, '0') }, bar = h('progress', { max: 1, value: 0, 'aria-label': 'Progress' }), msg = h('p', { class: 'small mute' }, 'Loading the ball detector…');
  L.stop = new AbortController(); L.shots = []; L.replays = new ReplayBuffer();
  const shot = document.createElement('canvas'); shot.width = shot.height = REPLAY.size; const sg = shot.getContext('2d');
  show(h('h1', {}, 'Counting'), h('div', { class: 'stage' }, c), !L.stream && bar, h('div', { class: 'tally' }, h('div', {}, n.make, h('span', {}, 'Made')), h('div', {}, n.miss, h('span', {}, 'Missed')), h('div', {}, n.unsure, h('span', {}, 'Unsure'))), msg,
    h('button', { class: L.stream ? 'go' : '', id: 'stop', onclick: () => L.stop.abort() }, L.stream ? 'Finish session' : 'Stop early'));
  let trail = [], flash = null;
  try {
    const an = new Analyser(await loadModel(manifest), L.permit, L.rim, s => { L.shots.push(Object.assign(s, { call: s.result, replay: L.replays.keep(s.t) })); n[s.result].textContent = L.shots.filter(x => x.result === s.result).length; flash = { s, until: performance.now() + 900 }; say(`Shot ${L.shots.length}: ${s.result}`); },
      { onGrab: (src, t, crop) => { if (L.replays.due(t)) L.replays.add(snapshot(sg, src, t, crop)); } });
    const onFrame = async (r, p) => {
      g.drawImage(v, 0, 0); drawRim(g, an.rim, W); if (r?.ball) trail.push(r.ball); if (r) trail = trail.filter(d => r.t - d.t < .8);
      g.fillStyle = '#ee7730'; trail.forEach((d, i) => { g.globalAlpha = .25 + .75 * i / trail.length; g.beginPath(); g.arc(d.x, d.y, an.rim.r * .22, 0, 7); g.fill(); }); g.globalAlpha = 1;
      if (flash && performance.now() < flash.until) { g.font = `500 ${W / 16}px Oswald`; g.fillStyle = '#14202b'; const t = { make: 'Made', miss: 'Missed', unsure: 'Unsure' }[flash.s.result], w = g.measureText(t).width; g.fillRect(W * .03, H - W * .11, w + W * .04, W * .085); g.fillStyle = '#f5f0e8'; g.fillText(t, W * .05, H - W * .045); }
      if (p != null) bar.value = p; const ms = an.ms.slice(-30).reduce((a, b) => a + b, 0) / Math.max(1, Math.min(30, an.ms.length));
      msg.textContent = an.lost ? 'The rim has moved out of place. Check the tripod.' : `Detector: ${ms.toFixed(0)} ms a frame on this device${an.moved ? `. Camera moved ${an.moved === 1 ? 'once' : an.moved + ' times'}, marker followed.` : ''}`;
      if (p != null) await new Promise(r => setTimeout(r));
    };
    await (L.stream ? analyseLive : analyseClip)(v, an, { onFrame, signal: L.stop.signal }); if (live !== L) return; an.finish(); L.stats = { frames: an.frames, ms: an.ms }; review();
  } catch (e) { if (live === L) { discard(); show(h('h1', {}, 'RimCount stopped'), h('p', { class: 'note bad', role: 'alert' }, e.message), h('button', { class: 'go', onclick: home }, 'Back to start')); } }
}

/** A replay that sits beside its shot. Shows the moment at the rim, plays at half speed when tapped. */
function replayView(s, label) {
  const N = REPLAY.size, c = h('canvas', { width: N, height: N }), g = c.getContext('2d'), F = s.replay.frames;
  const btn = h('button', { class: 'replay', 'aria-label': `Play replay of ${label}` }, c, h('span', { class: 'cue', 'aria-hidden': 'true' }, 'Play'));
  let run = 0;
  const draw = async f => {
    const u = URL.createObjectURL(await f.blob), im = new Image(); im.src = u; try { await im.decode(); } finally { URL.revokeObjectURL(u); }
    g.drawImage(im, 0, 0); const d = s.points.find(p => Math.abs(p.t - f.t) < .02);
    if (d) { const k = N / f.crop.side; g.strokeStyle = '#ee7730'; g.lineWidth = 2.5; g.beginPath(); g.arc((d.x - f.crop.x) * k, (d.y - f.crop.y) * k, N / 24, 0, 7); g.stroke(); }
  };
  const still = () => F.length && draw(F.reduce((a, f) => Math.abs(f.t - s.t) < Math.abs(a.t - s.t) ? f : a)).catch(() => {});
  btn.onclick = async () => {
    const me = ++run; btn.classList.add('on');
    try { for (let i = 0; i < F.length && me === run; i++) { const t0 = performance.now(); await draw(F[i]); await new Promise(r => setTimeout(r, Math.max(0, ((F[i + 1]?.t ?? F[i].t) - F[i].t) * 2000 - (performance.now() - t0)))); } } catch { /* replay was discarded */ }
    if (me === run) { btn.classList.remove('on'); still(); }
  };
  if (!F.length) return h('p', { class: 'small mute' }, 'No replay');
  // Pictures are drawn only when scrolled near, so a long session opens quickly.
  new IntersectionObserver((e, o) => { if (e.some(x => x.isIntersecting)) { o.disconnect(); still(); } }, { rootMargin: '300px' }).observe(btn);
  return btn;
}

function review() {
  const L = live; L.stream?.getTracks().forEach(t => t.stop());
  const names = { make: 'Made', miss: 'Missed', unsure: 'Unsure' }, unsure = L.shots.filter(s => s.result === 'unsure').length;
  L.video.className = ''; L.video.controls = true; const player = !L.stream && L.shots.length ? h('div', { class: 'stage' }, L.video) : null;
  const score = h('div', { class: 'note', id: 'agree', role: 'status' }), tally = () => {
    const a = agreement(L.shots), n = k => L.shots.filter(s => s.result === k).length;
    score.replaceChildren(h('strong', {}, `${n('make')} made from ${n('make') + n('miss')}${n('unsure') ? `, ${n('unsure')} unsure` : ''}`), h('div', { class: 'small' }, !a.checked ? 'Watch each replay, then tap what really happened. Tap the same answer to confirm it.' : `Checked ${a.checked} of ${L.shots.length}. RimCount was right on ${a.right} of the ${a.judged} it called.`));
  };
  tally();
  show(h('h1', {}, L.shots.length ? `${L.shots.length} ${L.shots.length === 1 ? 'shot' : 'shots'} found` : 'No shots found'),
    h('p', {}, !L.shots.length ? 'Check that the ring sits on the rim and that the ball is in the dashed square, then try again.' : `${unsure ? `RimCount was unsure about ${unsure}. Decide those yourself, or leave them out of the score. ` : ''}The orange circle shows where it saw the ball.`), L.shots.length > 0 && score, player,
    h('ol', { class: 'shots' }, L.shots.map((s, i) => { const tag = h('span', { class: 'tag ' + s.result }, names[s.result]), b = {}, li = h('li');
      const set = k => { s.result = k; s.checked = true; li.classList.add('done'); tag.className = 'tag ' + k; tag.textContent = names[k]; for (const j in b) b[j].setAttribute('aria-pressed', String(j === k)); tally(); };
      for (const k in names) b[k] = h('button', { 'aria-pressed': 'false', onclick: () => set(k) }, names[k]);
      li.append(replayView(s, `shot ${i + 1}`), h('div', { class: 'info' }, h('div', { class: 'top' }, h('span', {}, `Shot ${i + 1}`), tag), h('div', { class: 'small mute' }, `${clock(s.t)}. ${s.why[0].toUpperCase()}${s.why.slice(1)}.`), h('div', { class: 'seg', role: 'group', 'aria-label': `What happened on shot ${i + 1}` }, Object.values(b)))); return li; })),
    L.shots.length > 0 && h('button', { class: 'go', id: 'save', onclick: () => { store.add(toRecord(L.permit, L.shots)); home(); } }, 'Save score and discard video'), h('p'), h('button', { onclick: home }, 'Discard everything'));
}
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/** Runs the privacy claims as tests, in front of whoever is asking. */
async function privacy() {
  discard(); const list = h('div'), add = (ok, title, detail) => list.append(h('div', { class: 'res' }, h('b', { class: ok ? 'make' : 'miss' }, `${ok ? 'Pass' : 'Fail'}: ${title}`), h('code', {}, detail)));
  show(h('h1', {}, 'Privacy check'), h('p', {}, 'These tests run now, on this device. The first two try to break the rules on purpose.'), list, h('p'), h('button', { onclick: () => { store.clear(); privacy(); } }, 'Delete all saved sessions'));
  const blocked = new Promise(r => { document.addEventListener('securitypolicyviolation', e => r(`Browser blocked ${e.blockedURI} (${e.violatedDirective})`), { once: true }); setTimeout(() => r(null), 1500); });
  let sent = true; try { await fetch('https://example.com/upload', { method: 'POST', body: 'test frame' }); } catch { sent = false; } const why = await blocked;
  add(!sent && !!why, 'video cannot be uploaded to another site', why || 'The upload was not blocked by policy');
  let r; try { startSession({ group: GROUPS[0], drill: DRILLS[0], consent: { written: true } }); r = [false, 'A session started without full consent']; } catch (e) { r = [e.code === 'CONSENT', `${e.message} Missing: ${e.missing?.join(', ')}`]; } add(r[0], 'filming cannot start without consent', r[1]);
  const got = hex(await crypto.subtle.digest('SHA-256', await (await fetch('model/ball.onnx', { cache: 'no-store' })).arrayBuffer())); add(got === manifest.sha256, 'the AI model is the one that was tested', got);
  const s = store.all(), okKeys = ['date', 'group', 'drill', 'makes', 'attempts', 'unsure']; add(s.every(x => Object.keys(x).every(k => okKeys.includes(k))), 'only scores are stored', s.length ? JSON.stringify(s.at(-1)) : 'Nothing is stored on this device');
}

const route = () => location.hash === '#privacy' ? privacy() : home();
addEventListener('hashchange', route); document.querySelector('.brand').onclick = e => { e.preventDefault(); history.replaceState(null, '', ' '); home(); };
addEventListener('pagehide', discard); route();
