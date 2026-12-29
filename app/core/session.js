// Consent gate and storage rules, kept apart from the interface so they can be
// tested directly and cannot be skipped by editing the page.
export const CONSENTS = {
  written: 'Written consent is held for everyone who could be in shot',
  optOut: 'Anyone without consent has a spot out of frame and can still train',
  device: 'This phone belongs to the club, not to a coach personally',
};
export const GROUPS = ['U10', 'U12', 'U14', 'U16', 'U18', 'Adults'].flatMap(a => ['A', 'B', 'C'].map(g => `${a} Group ${g}`));
export const DRILLS = ['Free throws', 'Spot shots', 'Lay-ups', 'Threes', 'Mixed shooting'];

const issued = new WeakSet();
/** The only way to get a permit. The analyser refuses to read a frame without one. */
export function startSession({ group, drill, consent }) {
  const missing = Object.keys(CONSENTS).filter(k => consent?.[k] !== true);
  if (missing.length) throw Object.assign(new Error('Consent has not been confirmed for this session.'), { code: 'CONSENT', missing });
  if (!GROUPS.includes(group)) throw new Error('Pick a group from the list. Names are not accepted.');
  if (!DRILLS.includes(drill)) throw new Error('Pick a drill from the list.');
  const permit = Object.freeze({ group, drill, at: Date.now() }); issued.add(permit); return permit;
}
export function requirePermit(p) { if (!issued.has(p)) throw Object.assign(new Error('No consent permit: frames cannot be analysed.'), { code: 'CONSENT' }); }
export const endSession = p => issued.delete(p);

/** Builds the saved record field by field, so footage, positions and names cannot slip in. */
export function toRecord(permit, shots) {
  const n = k => shots.filter(s => s.result === k).length;
  return { date: new Date(permit.at).toISOString().slice(0, 10), group: permit.group, drill: permit.drill, makes: n('make'), attempts: n('make') + n('miss'), unsure: n('unsure') };
}

const KEY = 'rimcount.sessions', KEEP_DAYS = 365;
export class Store {
  constructor(area) { this.area = area; }
  all(now = Date.now()) {
    let v = []; try { v = JSON.parse(this.area.getItem(KEY)) || []; } catch { /* unreadable: treat as empty */ }
    const kept = v.filter(r => now - Date.parse(r.date) < KEEP_DAYS * 864e5);
    if (kept.length !== v.length) this.area.setItem(KEY, JSON.stringify(kept));
    return kept;
  }
  add(r) { const v = this.all(); v.push(r); this.area.setItem(KEY, JSON.stringify(v)); }
  remove(i) { const v = this.all(); v.splice(i, 1); this.area.setItem(KEY, JSON.stringify(v)); }
  clear() { this.area.removeItem(KEY); }
}
