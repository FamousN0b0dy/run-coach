'use strict';
/* Run Coach plan engine — builds a personalised half-marathon plan from evidence-based rules.
   Pure functions: works in the browser (window.PlanEngine) and in Node (for the audit script).

   RULES AND SOURCES
   R1 Single-run spikes: no planned run is more than 10% longer than the longest run in the previous
      30 days. Frandsen et al., BJSM 2025 (5,205 runners): runs >10% longer than the 30-day longest run
      raised overuse-injury rate (HRR 1.64 for 10–30% spikes).
   R2 Weekly progression: build ~8–10%/week and never more than 30% week to week. Nielsen et al. 2014:
      novices progressing >30%/week had more injuries; the classic "10% rule" itself isn't proven.
   R3 Long run share and length: Daniels caps the long run at 25–30% of weekly volume and 150 min. That's
      impossible on 3–4 runs a week, so the cap scales with runs per week (50/42/35%), plus 150 min.
   R4 Quality volume (Daniels): threshold ≤10% of weekly distance per session (continuous ~20 min, broken
      ≤30 min); intervals ≤8% of weekly distance and ≤10 km; reps ≤5 min.
   R5 Intensity distribution: ~80% easy. Muñoz, Seiler et al. 2014: recreational runners on ~77% easy
      improved 10K more than those doing lots of moderate running. Half marathon is a threshold event
      (McMillan, Pfitzinger), so threshold is the main quality session; VO2 intervals are secondary.
   R6 Taper: 2 weeks, volume cut 41–60% in a progressive pattern, keeping intensity and frequency.
      Bosquet et al. 2007 meta-analysis (MSSE).
   R7 Recovery weeks every 3–4 weeks at ~75% (common to Higdon, Pfitzinger, Daniels' "hold" weeks).
   R8 Easy runs ≥ ~30 min for established runners (Daniels); beginners use run/walk.
   R9 Beginners get no VO2 intervals (Higdon Novice plans have no speedwork); returning runners get
      three weeks of easy running + strides before hard sessions.
   R10 Race readiness: published plans peak the long run at ~16 km (Higdon Novice 1: 10 mi) to
      ~19–24 km (intermediate/advanced). We warn if safe progression can't reach ~14 km.
*/
(function (root) {
const HM = 21.0975;
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const pd = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const addD = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const monday = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return addD(x, -((x.getDay() + 6) % 7)); };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const r1 = n => Math.round(n * 10) / 10;
const parseT = str => { if (!str) return 0; const p = String(str).trim().split(':').map(Number); if (p.some(isNaN)) return 0; return p.reduce((a, b) => a * 60 + b, 0); };
const fmtP = s => { if (!isFinite(s) || s <= 0) return '–'; s = Math.round(s); return Math.floor(s / 60) + ':' + pad(s % 60) + '/km'; };
const pr = a => a == null ? 'walk' : Array.isArray(a) ? fmtP(a[0]).replace('/km', '') + '–' + fmtP(a[1]) : fmtP(a);
const mid = a => Array.isArray(a) ? (a[0] + a[1]) / 2 : a;
const riegel = (km, t, toKm = HM) => (km >= 1 && t > 0) ? t * Math.pow(toKm / km, 1.06) : 0;

const LEVEL = {
  new:     { label: 'New to running',     guess: 9000, peak: { 3: 34, 4: 40, 5: 44 }, ramp: 1.10, cut: 3, peakLong: 16, easyMin: 2 },
  some:    { label: 'I run now and then', guess: 7800, peak: { 3: 34, 4: 38, 5: 44 }, ramp: 1.10, cut: 4, peakLong: 19, easyMin: 4 },
  regular: { label: 'I run most weeks',   guess: 6900, peak: { 3: 38, 4: 45, 5: 52 }, ramp: 1.10, cut: 4, peakLong: 20, easyMin: 5 }
};
const LONG_SHARE = { 3: 0.50, 4: 0.42, 5: 0.35 }; // R3
const LONG_MAX_SEC = 150 * 60;                     // R3
const SPIKE = 1.10;                                // R1 (cautious)
/* Progression styles. Cautious follows Frandsen 2025 strictly. Standard is close to classic plans such as
   Higdon's (long run +1 mile a week early on, ~10–20% later). Ambitious suits runners who recover well. */
const STYLE = {
  cautious:  { label: 'Cautious',  spike: SPIKE, minStep: 0.5, chronic: 1.25, ramp: 0 },
  standard:  { label: 'Standard',  spike: 1.20, minStep: 1.0, chronic: 1.30, ramp: 0.02 },
  ambitious: { label: 'Ambitious', spike: 1.30, minStep: 1.5, chronic: 1.35, ramp: 0.04 }
};
const styleOf = s => STYLE[s && s.style] || STYLE.standard;
// R1: no run more than X% longer than the 30-day longest; short runs may grow by a fixed step instead, never more than +3 km
const spikeLimit = (prior, st = STYLE.cautious) => Math.min(prior + 3, prior < 8 ? Math.max(prior * st.spike, prior + st.minStep) : prior * st.spike);

const WHY = {
  l: 'Builds the endurance to go the full distance. Keep it conversational; time on your feet matters more than pace.',
  ml: 'A medium-long easy run adds endurance without the recovery cost of a second long run.',
  e: 'Easy running builds your aerobic engine and helps you recover. It should feel almost too slow.',
  tempo: 'Threshold running raises the pace you can hold for an hour or more, which matters most for a half marathon.',
  int: 'Short fast reps raise your top-end fitness, which makes race pace feel easier.',
  hmp: 'Practises your exact race pace so it feels familiar on the day.',
  fart: 'Playful pace changes that introduce faster running gently.',
  shake: 'Keeps your legs sharp without tiring them before race day.',
  race: 'Race day! Start steady, settle into goal pace, and enjoy it.',
  rw: 'Run/walk builds fitness safely while you’re starting out. The walk breaks are part of the plan, not a failure.'
};

const startLong = s => Math.max(1, +s.longKm || (s.level === 'new' ? 2 : 3)); // the runner's stated longest run
function defaultRaceDate(today) { return ymd(addD(monday(today), 7 * 16 + 6)); }
function weeksTotal(s, today) { const st = s.start ? pd(s.start) : monday(today); return clamp(Math.ceil((monday(pd(s.date || defaultRaceDate(today))) - st) / 864e5 / 7) + 1, 4, 30); }
const maxGain = n => Math.min(0.08, 0.006 * n); // realistic improvement over n weeks of training

/* Fitness: today's half-marathon ability, goal, and what's realistic by race day */
function fitness(s, fitAdj, today) {
  const L = LEVEL[s.level] || LEVEL.some, g = parseT(s.goal);
  let base = riegel(+s.recentDist, parseT(s.recentT));
  if (!base) base = s.goalMode === 'time' && g > 3000 ? Math.max(g * 1.06, g + 300) : L.guess;
  const n = weeksTotal(s, today), cur = base * (+fitAdj || 1), reach = cur * (1 - maxGain(n));
  const tgt = s.goalMode === 'time' && g > 3000 ? g : cur * (1 - maxGain(n) * 0.5);
  return { cur, tgt, reach, n, ambitious: tgt < reach * 0.995 };
}
function pacesFor(hmSec) { const p = hmSec / HM; return { hm: p, easy: [p * 1.18, p * 1.30], long: [p * 1.12, p * 1.24], tempo: p * 0.96, int: p * 0.91, str: p * 0.85 }; }

function stepsSec(st) { return st.reduce((a, x) => a + (x.rep ? x.rep * (x.on + (x.off || 0)) : x.d), 0); }
function stepsKm(st) { return st.reduce((a, x) => a + (x.rep ? x.rep * (x.on / mid(x.p) + (x.off ? x.off / (x.offP ? mid(x.offP) : 600) : 0)) : x.d / (x.p ? mid(x.p) : 600)), 0); }
/* seconds spent above easy effort (for the 80/20 check) */
function hardSec(st) { return st.reduce((a, x) => a + ((x.p && !Array.isArray(x.p)) ? (x.rep ? x.rep * x.on : x.d) : 0), 0); }
function runWalk(min, P) { const n = Math.max(2, Math.round(min / 5)); return [{ t: `${n} × run 4 min, walk 1 min`, rep: n, on: 240, off: 60, p: P.easy, offLabel: 'Walk' }]; }

/* ---------- quality sessions, sized by Daniels' volume caps (R4) ---------- */
const WU = P => [{ t: 'Warm-up jog', d: 600, p: P.easy }], CD = P => [{ t: 'Cool-down jog', d: 420, p: P.easy }];
function tempoSession(P, wkKm, frac, capSec) {
  // Daniels' 10% is built for high mileage; recreational plans (McMillan: 15–40 min) need a usable minimum of ~12 min
  const tKm = 0.10 * wkKm * frac; let min = Math.max(Math.round(tKm * P.tempo / 60), wkKm >= 15 ? 12 : 0);
  min = Math.min(min, 30);
  if (min < 8) return fartlek(P, 5);
  let core;
  if (min <= 20) core = { t: `${min} min tempo`, d: min * 60, p: P.tempo };
  else { const reps = min >= 27 ? 3 : 2, each = Math.round(min / reps); core = { t: `${reps} × ${each} min tempo, 2 min jog`, rep: reps, on: each * 60, off: 120, p: P.tempo, offP: P.easy }; }
  return fit({ n: min > 20 ? 'Cruise intervals' : 'Tempo run', k: 'tempo', steps: [...WU(P), core, ...CD(P)] }, capSec);
}
function intervalSession(P, wkKm, frac, capSec, w) {
  const iKm = Math.min(0.08 * wkKm * frac, 10), on = w > 6 ? 240 : 180; // reps ≤5 min (Daniels)
  const reps = Math.min(8, Math.max(Math.floor(iKm * P.int / on), wkKm >= 20 ? 3 : 0)); // at least 3 reps once the week can carry it
  if (reps < 3) return fartlek(P, 6);
  const off = Math.round(on * 0.75);
  return fit({ n: 'Intervals', k: 'int', steps: [...WU(P), { t: `${reps} × ${on / 60} min fast, ${Math.round(off / 60 * 10) / 10} min jog`, rep: reps, on, off, p: P.int, offP: P.easy }, ...CD(P)] }, capSec);
}
function hmpSession(P, RP, wkKm, capSec, k) {
  const hKm = Math.min(0.15 * wkKm, 8), blockMin = k < 2 ? 10 : 15;
  const reps = clamp(Math.floor(hKm * RP.hm / 60 / blockMin), 2, 4);
  return fit({ n: 'Race-pace blocks', k: 'hmp', steps: [...WU(P), { t: `${reps} × ${blockMin} min at goal pace, 3 min jog`, rep: reps, on: blockMin * 60, off: 180, p: RP.hm, offP: P.easy }, ...CD(P)] }, capSec);
}
function fartlek(P, n) { return { n: 'Fartlek', k: 'fart', steps: [...WU(P), { t: `${n} × 1 min brisk, 1 min easy`, rep: n, on: 60, off: 60, p: P.tempo, offP: P.easy }, ...CD(P)] }; }
/* shrink a session to fit the time available: warm-up/cool-down first, then reps, then rep length */
function fit(q, cap) {
  const st = q.steps, wu = st[0].t === 'Warm-up jog' ? st[0] : null, cd = st[st.length - 1].t === 'Cool-down jog' ? st[st.length - 1] : null;
  const core = st.find(x => x.rep && !Array.isArray(x.p)) || st.find(x => !x.rep && x.p && !Array.isArray(x.p));
  let guard = 80;
  while (stepsSec(st) > cap && guard--) {
    if (wu && wu.d > 300) wu.d -= 60;
    else if (cd && cd.d > 300) cd.d -= 60;
    else if (core && core.rep > 2 && (core.on <= 300 || core.rep > 3)) core.rep--;
    else if (core && core.rep && core.on > 300) core.on -= 60;
    else if (core && core.rep > 2) core.rep--;
    else if (core && !core.rep && core.d > 480) core.d -= 60;
    else break;
  }
  relabel(core);
  return q;
}
function relabel(core) {
  if (!core) return;
  if (core.rep) core.t = core.t.replace(/^\d+ × \d+ min/, `${core.rep} × ${Math.round(core.on / 60)} min`).replace(/^\d+ ×/, core.rep + ' ×');
  else core.t = core.t.replace(/^\d+ min/, Math.round(core.d / 60) + ' min');
}
/* ---------- the plan ---------- */
function build(s, opts) {
  opts = opts || {};
  const today = opts.today || new Date(), ease = opts.ease || {}, mods = opts.mods || {};
  if (!s.date) s.date = defaultRaceDate(today);
  if (!s.start) s.start = ymd(monday(today));
  const L = LEVEL[s.level] || LEVEL.some, isNew = s.level === 'new';
  const st = pd(s.start), N = weeksTotal(s, today), R = clamp(+s.runs || 3, 3, 5), capSec = (+s.maxMins || 60) * 60;
  const F = fitness(s, opts.fitAdj, today), RP = pacesFor(F.tgt);
  const share = LONG_SHARE[R];
  const k0 = Math.max(isNew ? 6 : 8, +s.weekKm || 8);
  const l0 = startLong(s);
  const peakIdx = Math.max(1, N - 3);
  const ST = styleOf(s);
  const ramp = w => (s.returning && w < 6) ? 1.05 : L.ramp + ST.ramp;
  const warnings = [];
  const weeks = [], longest = [];  // longest run each week (for R1)
  // start the long run from what you already do (not cut by more than 20%), but no more than the week can carry
  let bKm = k0, bLong = Math.min(Math.max(Math.min(l0, share * k0), l0 * 0.8, Math.min(l0, 2)), LONG_MAX_SEC / mid(pacesFor(F.cur).long)), continuous = false, peakKm = 0, peakLong = 0, timeLimited = false;
  // even long-run growth target so it peaks before the taper (subject to R1/R3)
  let builds = 0; for (let w = 1; w < N - 2; w++) if (!((w + 1) % L.cut === 0 && w < peakIdx)) builds++;

  for (let w = 0; w < N; w++) {
    const raceWk = w === N - 1, taper = w >= N - 2, cut = !taper && w > 0 && (w + 1) % L.cut === 0 && w < peakIdx;
    const prior30 = Math.max(w < 4 ? l0 : 0, ...longest.slice(-4), 0);     // R1 reference
    const spikeCap = spikeLimit(prior30, ST), prevBest = bLong;
    const chronic = weeks.length ? Math.max(+s.weekKm || 0, ...weeks.slice(-3).map(x => x.km)) : k0;   // recent weekly load (as actually planned)
    const P = pacesFor(F.cur + (Math.max(F.tgt, F.reach) - F.cur) * clamp(w / Math.max(1, N - 3), 0, 1) * (F.tgt < F.cur ? 1 : 0));
    const easyCapKm = Math.min(capSec / mid(P.easy), spikeCap);
    // the most a week can hold if weekday runs are limited by the time you have
    const timeCapKm = (R - 1) * easyCapKm;
    let sh = share;
    // long run first: even growth to the level's peak, limited by R1 (spike), 150 min and the level peak
    let long, km;
    if (raceWk) { long = HM; km = peakKm * 0.40; }
    else if (w === N - 2) { km = peakKm * 0.68; long = Math.min(peakLong * 0.65 + 1, share * km); }
    else if (cut) { km = bKm * 0.75; long = Math.min(bLong * 0.8, share * km); }
    else {
      const remaining = Math.max(1, builds - weeks.filter(x => x.build).length);
      let want = w === 0 ? bLong : Math.min(bLong + Math.max(0.4, (L.peakLong - bLong) / remaining), spikeCap, LONG_MAX_SEC / mid(P.long), L.peakLong);
      km = w === 0 ? k0 : Math.min(Math.max(L.peak[R], k0), bKm * ramp(w));
      // let the week grow enough to carry the long run (R3), but never >25% over recent weeks (R2)
      if (timeCapKm + want < want / share) { sh = Math.min(0.55, want / (timeCapKm + want)); want = Math.max(bLong, Math.min(want, timeCapKm * 0.9 * 0.55 / 0.45)); } // weekday time limits volume: long ≤55% of what the week can hold
      km = Math.min(Math.max(km, want / sh), Math.max(chronic * ST.chronic, chronic + 3)); // small weeks can add a few km
      long = Math.min(want, Math.max(sh * km, bLong));   // share cap limits growth, never undoes progress
      bKm = km; bLong = Math.max(bLong, long);
    }
    km *= (+ease[w] || 1); if (!raceWk) long = Math.min(long, Math.max(2, long * (+ease[w] || 1)));
    if (!raceWk) { long = Math.max(long, Math.min(2, spikeCap)); peakLong = Math.max(peakLong, long); }
    if (sh > share + 0.02) timeLimited = true;
    const rw = isNew && !raceWk && long < 6 && !continuous;   // once running continuously, stay there
    if (isNew && !raceWk && long >= 6) continuous = true;
    const ss = [];
    if (raceWk) ss.push({ n: 'Race day: ' + (s.race || 'Half marathon'), ty: 'race', why: WHY.race, km: HM, steps: [{ t: 'Start steady, settle into goal pace by 3 km', d: F.tgt, p: RP.hm }] });
    else {
      const finishHMP = w >= N - 6 && !taper && !cut && long >= 12 && !isNew;
      const steps = rw ? runWalk(long * mid(P.long) / 60, P) : finishHMP ? [{ t: `Easy ${r1(long - 3)} km`, d: (long - 3) * mid(P.long), p: P.long }, { t: 'Last 3 km at goal pace', d: 3 * RP.hm, p: RP.hm }] : [{ t: `${r1(long)} km easy and conversational`, d: long * mid(P.long), p: P.long }];
      ss.push({ n: rw ? 'Long run/walk' : 'Long run', ty: 'l', why: rw ? WHY.rw : WHY.l, km: r1(long), steps });
    }
    // quality session (R4, R5, R9)
    const hardOK = !(s.returning && w < 3) && !(isNew && w < 2);
    const frac = 0.6 + 0.4 * clamp(w / Math.max(1, N * 0.55), 0, 1);  // grow within the cap
    let q = null;
    if (raceWk) { const j = clamp(peakKm * 0.06 * mid(P.easy), 300, 600); q = { n: 'Shakeout + pickups', k: 'shake', steps: [{ t: 'Easy jog', d: j, p: P.easy }, { t: '4 × 1 min at goal pace', rep: 4, on: 60, off: 90, p: RP.hm, offP: P.easy }, { t: 'Easy jog', d: 300, p: P.easy }] }; }
    else if (!hardOK) q = null;
    else if (cut || (isNew && w < 5)) q = fartlek(P, isNew ? 5 : 6);
    else if (w === N - 2) q = tempoSession(P, peakKm, 0.6, capSec);     // keep intensity in the taper (R6)
    else if (w >= N - 7) q = (w % 2 && !isNew) ? hmpSession(P, RP, km, capSec, w - (N - 7)) : (w % 2 ? fartlek(P, 6) : tempoSession(P, km, frac, capSec)); // beginners: no race-pace blocks (Higdon Novice 1)
    else q = (w % 3 === 2 && !isNew) ? intervalSession(P, km, frac, capSec, w) : tempoSession(P, km, frac, capSec);
    if (q) ss.push({ n: q.n, ty: 'q', k: q.k, why: WHY[q.k], steps: q.steps, km: r1(stepsKm(q.steps)) });
    // medium-long run for 5-a-week (Pfitzinger-style), easy effort
    if (R >= 5 && !taper && !isNew && w > 1) { const ml = r1(Math.min(long * 0.65, capSec / mid(P.easy), spikeCap)); if (ml >= 6) ss.push({ n: 'Medium-long run', ty: 'e', k: 'ml', why: WHY.ml, km: ml, steps: [{ t: `${ml} km easy`, d: ml * mid(P.easy), p: P.easy }] }); }
    // easy runs fill the rest (R8)
    const used = ss.reduce((a, b) => a + (b.ty === 'race' ? 0 : b.km), 0), left = Math.max(0, R - ss.length);
    const longKm = raceWk ? 99 : long;
    const easyMax = raceWk ? Math.min(easyCapKm, 6, 40 * 60 / mid(P.easy)) : Math.min(easyCapKm, taper ? 99 : longKm); // race week short; never longer than the long run
    const easyMin = raceWk ? 1.5 : Math.min(taper ? 2 : L.easyMin, easyMax);
    for (let i = 0; i < left; i++) {
      const strides = i === left - 1 && !raceWk && !rw;
      const eMax = strides ? Math.min(easyMax, (capSec - 480) / mid(P.easy)) : easyMax;   // strides add ~8 min
      const e = r1(clamp((km - used) / left, Math.min(easyMin, eMax), Math.max(Math.min(easyMin, eMax), eMax)));
      const steps = rw ? runWalk(e * mid(P.easy) / 60, P) : [{ t: `${e} km easy`, d: e * mid(P.easy), p: P.easy }, ...(strides ? [{ t: '6 × 20 s strides, walk back', rep: 6, on: 20, off: 60, p: P.str }] : [])];
      ss.push({ n: rw ? 'Easy run/walk' : strides ? 'Easy + strides' : 'Easy run', ty: 'e', why: rw ? WHY.rw : WHY.e, km: e, steps });
    }
    // time-limited weeks: use spare time on the hard-session day for easy running (a longer cool-down), so the week can grow
    { const qx = ss.find(x => x.ty === 'q' && x.k !== 'shake'), tot = ss.reduce((a, b) => a + (b.ty === 'race' ? 0 : b.km), 0);
      if (qx && !taper && km - tot > 0.5) { const cdn = qx.steps[qx.steps.length - 1];
        if (cdn.t === 'Cool-down jog') { const room = Math.min((capSec - stepsSec(qx.steps)) / mid(P.easy), km - tot - 0.3, spikeCap - stepsKm(qx.steps), long - stepsKm(qx.steps)); // never longer than the long run
          if (room > 0.5) { cdn.d += room * mid(P.easy); cdn.t = 'Easy running to finish'; qx.km = r1(stepsKm(qx.steps)); } } } }
    // R4 against the week as actually built: trim threshold/interval volume if over its cap
    const actual = ss.reduce((a, b) => a + (b.ty === 'race' ? 0 : b.km), 0);
    ss.filter(x => x.k === 'tempo' || x.k === 'int').forEach(x => {
      const pace = x.k === 'tempo' ? P.tempo : P.int, lim = Math.max((x.k === 'tempo' ? 0.10 : 0.08) * Math.max(actual, taper ? peakKm : 0), (x.k === 'tempo' ? 12 * 60 : 9 * 60) / pace);
      const core = x.steps.find(y => y.p === pace); if (!core) return;
      const kmOf = () => (core.rep ? core.rep * core.on : core.d) / pace;
      while (kmOf() > lim * 0.95 + 0.2 && (core.rep ? (core.rep > 2 || core.on > 240) : core.d > 480)) { if (core.rep > 2) core.rep--; else if (core.rep) core.on -= 60; else core.d -= 60; }
      relabel(core);
      x.km = r1(stepsKm(x.steps));
    });
    // R1 applies to every run, not just the long one: shorten warm-ups, then reps, if a session would spike
    // …and no hard session longer than the week's long run (outside the taper)
    const qMax = (!taper && ss[0].ty === 'l') ? Math.min(spikeCap, ss[0].km + 0.5) : spikeCap;
    ss.filter(x => x.ty === 'q').forEach(x => {
      const wu = x.steps[0], cd = x.steps[x.steps.length - 1], core = x.steps.find(y => y.rep && !Array.isArray(y.p)) || x.steps.find(y => !y.rep && y.p && !Array.isArray(y.p));
      let guard = 40;
      while (stepsKm(x.steps) > qMax && guard--) {
        if (wu.d > 300 && wu !== core) wu.d -= 60; else if (cd.d > 300 && cd !== core) cd.d -= 60;
        else if (core && core.rep > 2) core.rep--; else if (core && core.rep && core.on > 300) core.on -= 60; else if (core && !core.rep && core.d > 360) core.d -= 60; else break;
      }
      relabel(core);
      x.km = r1(stepsKm(x.steps));
      if (x.km > qMax + 0.05) { const f = fartlek(P, 4); f.steps[0].d = f.steps[2].d = 300; Object.assign(x, { n: f.n, k: f.k, why: WHY.fart, steps: f.steps, km: r1(stepsKm(f.steps)) }); }
      if (x.km > qMax + 0.05) { const e = r1(Math.max(1.5, qMax - 0.5)); Object.assign(x, { n: 'Easy + strides', ty: 'e', k: undefined, why: WHY.e, km: e, steps: [{ t: `${e} km easy`, d: e * mid(P.easy), p: P.easy }, { t: '4 × 20 s strides, walk back', rep: 4, on: 20, off: 60, p: P.str }] }); }
    });
    // R5: keep at least ~80% of time easy; drop strides first if a small week tips over
    const tSec = ss.reduce((a, x) => a + (x.ty === 'race' ? 0 : stepsSec(x.steps)), 0), hSec = ss.reduce((a, x) => a + (x.ty === 'race' ? 0 : hardSec(x.steps)), 0);
    if (tSec && hSec / tSec > 0.2) ss.forEach(x => { if (x.n === 'Easy + strides') { x.steps = x.steps.slice(0, 1); x.n = 'Easy run'; } });
    // R2 against the week as built: if minimum run lengths pushed the week too far above recent weeks, trim easy runs
    if (!raceWk && w > 0) { const lim = Math.max(chronic * ST.chronic, chronic + 3); let tot = ss.reduce((a, b) => a + b.km, 0), g = 50;
      while (tot > lim + 0.3 && g--) { const e = ss.filter(x => x.ty === 'e' && x.km > 1.6).sort((a, b) => b.km - a.km)[0]; if (!e) break; const cut = Math.min(0.5, e.km - 1.5); e.km = r1(e.km - cut); e.steps[0].d = e.km * mid(P.easy); e.steps[0].t = e.steps[0].t.replace(/^[\d.]+ km/, e.km + ' km'); tot -= cut; } }
    // R5 again: if still >20% hard after dropping strides, shorten the hard session
    { const tS = () => ss.reduce((a, x) => a + (x.ty === 'race' ? 0 : stepsSec(x.steps)), 0), hS = () => ss.reduce((a, x) => a + (x.ty === 'race' ? 0 : hardSec(x.steps)), 0);
      const qx = ss.find(x => x.ty === 'q'); if (qx) { const core = qx.steps.find(y => y.rep && !Array.isArray(y.p)) || qx.steps.find(y => !y.rep && y.p && !Array.isArray(y.p)); let g = 30;
        while (core && hS() / tS() > 0.2 && g--) { if (core.rep > 2) core.rep--; else if (core.rep && core.on > 120) core.on -= 30; else if (!core.rep && core.d > 360) core.d -= 60; else break; }
        relabel(core); qx.km = r1(stepsKm(qx.steps)); } }
    // R3 against the week as built: the long run only grows if the rest of the week supports it
    if (!raceWk) { const lr = ss.find(x => x.ty === 'l'), tot = ss.reduce((a, b) => a + b.km, 0), lim = lr ? sh / (1 - sh) * (tot - lr.km) : 0; // long ≤ share of the week including itself
      if (lr && lr.km > lim + 0.2 && lr.km > prevBest) { const nk = r1(Math.max(prevBest, lim)), f = nk / lr.km; lr.steps.forEach(y => { if (y.rep) y.rep = Math.max(2, Math.round(y.rep * f)); else y.d *= f; }); lr.steps[0].t = lr.steps[0].t.replace(/^(Easy )?[\d.]+ km/, (m0, e) => (e || '') + r1(lr.steps.length > 1 ? nk - 3 : nk) + ' km').replace(/^\d+ ×/, m0 => (lr.steps[0].rep || '') + ' ×'); lr.km = nk; bLong = Math.max(prevBest, nk); peakLong = Math.max(...[prevBest, nk, ...weeks.map(x => (x.ss.find(y => y.ty === 'l') || { km: 0 }).km)]); } }
    ss.forEach((x, i) => applyMod(x, mods[w + '-' + i], P));
    const live = ss.filter(x => !x.skipped);
    longest.push(Math.max(...live.filter(x => x.ty !== 'race').map(x => x.km), 0));
    const wkTotal = r1(live.reduce((a, b) => a + b.km, 0));
    if (!taper && !cut) peakKm = Math.max(peakKm, wkTotal);
    weeks.push({ w, start: addD(st, w * 7), longShare: sh, phase: raceWk ? 'Race week' : taper ? 'Taper' : cut ? 'Recovery week' : w >= N - 7 ? 'Race-specific' : w < N * 0.35 ? 'Base' : 'Build', build: !cut && !taper && w > 0, km: wkTotal, ss, P });
  }
  // R10 race readiness, with a personalised "what would help most" found by re-planning with each lever
  if (peakLong < 16 && !opts.noSuggest) {
    const tryIt = (label, ch) => { const alt = build({ ...s, ...ch }, { ...opts, noSuggest: true, mods: {}, ease: {} }); return { label, km: alt.info.peakLong }; };
    const caps = [30, 45, 60, 90, 120], nextCap = caps.find(c => c > (+s.maxMins || 60));
    const levers = [];
    if (R < 5) levers.push(tryIt(`run ${R + 1} times a week`, { runs: R + 1 }));
    if (nextCap) levers.push(tryIt(`allow ${nextCap} min for weekday runs`, { maxMins: nextCap }));
    if (s.style !== 'ambitious') levers.push(tryIt('switch to a faster-building plan (Ambitious)', { style: 'ambitious' }));
    const later = addD(pd(s.date), 28); levers.push(tryIt('pick a race about 4 weeks later', { date: ymd(later) }));
    const useful = levers.filter(l => l.km >= peakLong + 1.5).sort((a, b) => b.km - a.km).slice(0, 2);
    const lead = peakLong < 12 ? `Your longest run only reaches ${r1(peakLong)} km before race day.` : `Your longest run peaks at ${r1(peakLong)} km. Most half-marathon plans peak around 16 km or more (Higdon Novice 1: 16 km).`;
    warnings.push(lead + (useful.length ? ' What would help most: ' + useful.map(l => `${l.label} (long run reaches ${r1(l.km)} km)`).join(', or ') + '.' : peakLong < 12 ? ' Building any faster would risk injury, so plan to run/walk on race day if you need to.' : ' You can still finish; expect the last few km to be tough.'));
  } else if (timeLimited) warnings.push('Your weekday time limit means the long run carries more of each week than ideal. Adding a run, or 10–15 more minutes on one weekday run, would spread the load better.');
  if (+s.weekKm > 0 && peakKm < +s.weekKm * 0.8) warnings.push(`You run about ${+s.weekKm} km a week now, but ${R} runs with ${+s.maxMins || 60}-minute weekday runs only fit about ${r1(peakKm)} km. Add a run or more weekday time to keep your current volume.`);
  if (N < 8) warnings.push(`Only ${N} weeks to race day. Most published half-marathon plans run 10–16 weeks, so this plan is compressed.`);
  if (F.ambitious) warnings.push(`Your goal is ambitious: you’re around ${fmtT(F.cur)} today and about ${fmtT(F.reach)} looks realistic by race day.`);
  return { weeks, info: { N, F, peakKm: r1(peakKm), peakLong: r1(peakLong), timeLimited, warnings } };
}
function fmtT(s) { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? h + ':' + pad(m) + ':' + pad(x) : m + ':' + pad(x); }

function applyMod(x, mod, P) {
  if (!mod || x.ty === 'race') return;
  x.mod = mod;
  if (mod === 'skip') { x.skipped = true; return; }
  if (mod === 'short') { x.steps = x.steps.map(s => { if (s.rep) { const n = Math.max(2, Math.round(s.rep * 0.7)); return { ...s, rep: n, t: s.t.replace(/^\d+ ×/, n + ' ×') }; } return { ...s, d: s.d * 0.7, t: s.t.replace(/^([\d.]+) km/, (m0, k) => r1(k * 0.7) + ' km').replace(/^(\d+) min/, (m0, k) => Math.round(k * 0.7) + ' min') }; }); x.km = r1(x.km * 0.7); x.n += ' (shorter)'; }
  if (mod === 'easy') { const e = r1(Math.max(3, x.km * 0.8)); x.steps = [{ t: `${e} km easy`, d: e * mid(P.easy), p: P.easy }]; x.km = e; x.n = 'Easy run (swapped)'; x.ty = 'e'; x.why = WHY.e; }
}

/* ---------- rule checker: used by the audit script and shown in the app ---------- */
function audit(plan, s) {
  const out = [], W = plan.weeks, R = clamp(+s.runs || 3, 3, 5), l0 = startLong(s);
  const longest = W.map(w => Math.max(...w.ss.filter(x => x.ty !== 'race' && !x.skipped).map(x => x.km), 0));
  W.forEach((w, i) => {
    const prior = Math.max(i < 4 ? l0 : 0, ...longest.slice(Math.max(0, i - 4), i), 0);
    if (prior >= 1 && longest[i] > spikeLimit(prior, styleOf(s)) + 0.05) out.push(`W${i + 1} spike: ${longest[i]} km vs 30-day longest ${r1(prior)} km`);
    const recent = Math.max(+s.weekKm || 0, ...W.slice(Math.max(0, i - 3), i).map(x => x.km)); // returning to a recent level after a down week is fine
    if (i > 0 && w.ss.every(x => x.ty !== 'race') && w.km > Math.max(recent * (styleOf(s).chronic + 0.05), recent + 3) + 0.5) out.push(`W${i + 1} weekly jump ${r1((w.km / recent - 1) * 100)}% over recent weeks`);
    const lr = w.ss.find(x => x.ty === 'l');
    const prevLong = Math.max(l0, ...W.slice(0, i).map(x => (x.ss.find(y => y.ty === 'l') || { km: 0 }).km));
    if (lr && lr.km > prevLong + 0.05 && lr.km > Math.max(w.longShare || 0, plan.info.timeLimited ? 0.55 : LONG_SHARE[R]) * w.km + 0.6 && w.w > 0) out.push(`W${i + 1} long run ${r1(lr.km / w.km * 100)}% of week`);
    if (lr && stepsSec(lr.steps) > LONG_MAX_SEC + 60) out.push(`W${i + 1} long run over 150 min`);
    const tot = w.ss.reduce((a, x) => a + (x.skipped || x.ty === 'race' ? 0 : stepsSec(x.steps)), 0), hard = w.ss.reduce((a, x) => a + (x.skipped || x.ty === 'race' ? 0 : hardSec(x.steps)), 0);
    if (tot && hard / tot > 0.22) out.push(`W${i + 1} ${r1(hard / tot * 100)}% of time hard (>20%)`);
    w.ss.filter(x => x.k === 'tempo').forEach(x => { const tk = x.steps.reduce((a, y) => a + (y.p === w.P.tempo ? (y.rep ? y.rep * y.on : y.d) / w.P.tempo : 0), 0); if (tk > Math.max(0.1 * Math.max(w.km, plan.info.peakKm * (w.phase === 'Taper' ? 1 : 0)), 12 * 60 / w.P.tempo) + 0.6) out.push(`W${i + 1} tempo ${r1(tk)} km >10% of week`); });
    w.ss.filter(x => x.k === 'int').forEach(x => { const ik = x.steps.reduce((a, y) => a + (y.p === w.P.int ? y.rep * y.on / w.P.int : 0), 0); if (ik > Math.max(0.08 * w.km, 9 * 60 / w.P.int) + 0.6) out.push(`W${i + 1} intervals ${r1(ik)} km >8% of week`); });
    if (s.level === 'new' && w.ss.some(x => x.k === 'int')) out.push(`W${i + 1} intervals for a beginner`);
    if (s.returning && i < 3 && w.ss.some(x => x.ty === 'q')) out.push(`W${i + 1} hard session while returning`);
  });
  const N = W.length, peak = plan.info.peakKm;
  const taperAvg = (W[N - 2].km + (W[N - 1].km - HM)) / 2;
  const cut = 1 - taperAvg / peak;
  // below ~20 km/week the minimum sensible run lengths dominate, so the taper % isn't meaningful
  if (peak >= 20 && (cut < 0.38 || cut > 0.65)) out.push(`Taper cut ${r1(cut * 100)}% (target 41–60%)`);
  if (W[N - 1].ss.length < Math.min(3, R)) out.push('Taper drops run frequency');
  return out;
}

/* ---------- strength (R11) ----------
   Lauersen et al. 2014 (BJSM meta-analysis): strength training cut sports injuries to under a third and
   nearly halved overuse injuries. Blagrove et al. 2018 (Sports Medicine): 2–8% better running economy.
   Heavy loads and plyometrics help most (Llanos-Lagos et al. 2024), so later phases get heavier.
   Phases: foundation (bodyweight, technique) → build (heavier + hops) → maintain (short, heavy) → taper. */
const EX = {
  squat:    { n: 'Squat', home: 'Bodyweight squat', gym: 'Goblet or back squat', cue: 'Sit back and down, knees track over toes, chest up.' },
  lunge:    { n: 'Reverse lunge', home: 'Reverse lunge', gym: 'Bulgarian split squat (dumbbells)', cue: 'Long step back, front shin near vertical, drive up through the front heel.' },
  bridge:   { n: 'Glute bridge', home: 'Single-leg glute bridge', gym: 'Hip thrust (barbell or machine)', cue: 'Squeeze glutes to lift; ribs down, no arching.' },
  rdl:      { n: 'Single-leg RDL', home: 'Single-leg RDL (bodyweight)', gym: 'Single-leg RDL (dumbbell)', cue: 'Hinge at the hip, back flat, standing knee soft.' },
  calf:     { n: 'Calf raise', home: 'Single-leg calf raise (step)', gym: 'Weighted calf raise', cue: 'Full range: heel below the step to high on your toes, slow down.' },
  soleus:   { n: 'Bent-knee calf raise', home: 'Bent-knee calf raise', gym: 'Seated calf raise', cue: 'Knee bent ~45° to load the soleus, which takes big forces when running.' },
  foot:     { n: 'Short-foot hold', home: 'Short-foot hold', gym: 'Short-foot hold', cue: 'Pull the ball of the foot towards the heel to lift the arch, toes relaxed. Builds the small foot muscles.' },
  step:     { n: 'Step-up', home: 'Step-up (stairs)', gym: 'Weighted step-up', cue: 'Whole foot on the box, push through the heel, control the lowering.' },
  pogo:     { n: 'Pogo hops', home: 'Pogo hops', gym: 'Pogo hops', cue: 'Small quick bounces on the balls of your feet, stiff ankles. Stop if anything hurts.' },
  plank:    { n: 'Plank', home: 'Plank', gym: 'Plank', cue: 'Straight line head to heels, squeeze glutes, breathe.' },
  side:     { n: 'Side plank', home: 'Side plank', gym: 'Copenhagen plank (short lever)', cue: 'Hips high, body in one line.' },
  deadbug:  { n: 'Dead bug', home: 'Dead bug', gym: 'Dead bug', cue: 'Lower back pressed down; move opposite arm and leg slowly.' }
};
const SPLANS = {
  foundation: { n: 'Strength: foundation', min: 25, why: 'Bodyweight strength to build tendon and muscle resilience. Strength training is one of the best-evidenced ways to cut running injuries.', ex: [['squat', '3 × 12'], ['lunge', '3 × 8 each leg'], ['bridge', ['3 × 10 each leg', '3 × 10']], ['calf', ['3 × 12 each leg', '3 × 12']], ['soleus', '3 × 15'], ['foot', '3 × 20 s each'], ['plank', '3 × 30 s'], ['deadbug', '2 × 8 each']] },
  build:      { n: 'Strength: build', min: 35, why: 'Heavier lifts and hops make each stride cheaper (better running economy) and keep you robust as mileage climbs.', ex: [['squat', '4 × 6 heavy (2 reps in reserve)'], ['rdl', '3 × 8 each'], ['lunge', '3 × 8 each'], ['calf', '3 × 10 heavy'], ['soleus', '3 × 12'], ['pogo', '3 × 20'], ['side', '3 × 20 s each'], ['foot', '2 × 20 s each']] },
  maintain:   { n: 'Strength: maintain', min: 20, why: 'Short and heavy: keeps the strength you’ve built without tiring your legs for key runs.', ex: [['squat', '3 × 5 heavy'], ['rdl', '2 × 6 each'], ['calf', '3 × 10 heavy'], ['pogo', '2 × 15'], ['plank', '2 × 40 s']] },
  light:      { n: 'Strength: light', min: 15, why: 'A lighter session to stay in the habit during a recovery or taper week.', ex: [['squat', '2 × 10'], ['bridge', ['2 × 10 each leg', '2 × 10']], ['calf', ['2 × 12 each leg', '2 × 12']], ['foot', '2 × 20 s each'], ['plank', '2 × 30 s']] }
};
function strengthFor(week, s, N) {
  const place = s.strength || 'home'; if (place === 'off' || week.phase === 'Race week') return [];
  const newOrBack = s.level === 'new' || s.returning;
  let kinds;
  if (week.phase === 'Taper' || week.phase === 'Recovery week') kinds = ['light'];
  else if (week.phase === 'Race-specific') kinds = ['maintain'];
  else if (week.phase === 'Base' || (newOrBack && week.w < 6)) kinds = ['foundation', 'foundation'];
  else kinds = ['build', 'foundation'];
  return kinds.map((k, i) => { const t = SPLANS[k]; return { id: `${week.w}-s${i}`, n: t.n, k, min: t.min, why: t.why, place,
    ex: t.ex.filter(([e]) => !(e === 'pogo' && (s.level === 'new' && week.w < 4))).map(([e, dose]) => ({ n: EX[e][place] || EX[e].n, dose: Array.isArray(dose) ? dose[place === 'gym' ? 1 : 0] : dose, cue: EX[e].cue })) }; });
}

/* ---------- breaks: pause for illness/injury/holiday and come back safely (R12) ----------
   Fitness: Coyle et al. 1984 saw VO2max fall ~7% after 21 days and ~16% after 56 days without training,
   so paces slow ~0.33%/day off (max 12%). Volume restarts lower the longer you were off, and injured or long
   breaks restart in "returning" mode (easy weeks first). Short illness (<5 days) changes almost nothing. */
function resumeAfterBreak(s, info) {
  const days = Math.max(0, Math.round(info.days || 0)), reason = info.reason || 'ill';
  const vol = days <= 4 ? 1 : days <= 7 ? 0.85 : days <= 14 ? 0.7 : days <= 28 ? 0.55 : 0.4;
  const baseWeek = Math.max(+info.recentWeekKm || 0, (+s.weekKm || 0) * 0.5), baseLong = Math.max(+info.recentLong || 0, (+s.longKm || 0) * 0.5);
  const slow = days <= 4 ? 0 : Math.min(0.12, days * 0.0033);
  const returning = reason === 'injured' || days > 14 || !!s.returning && days > 7;
  return {
    patch: { weekKm: r1(Math.max(5, baseWeek * vol)), longKm: r1(Math.max(2, baseLong * (vol + 0.1 > 1 ? 1 : vol + 0.1))), returning, start: ymd(monday(info.resume || new Date())) },
    fitFactor: 1 + slow,
    note: days <= 4 ? 'Short break, so you pick up where you left off.' : `${days} days off: this week restarts at about ${Math.round(vol * 100)}% of your previous running${returning ? ', with easy running only for the first three weeks' : ''}, and paces are ${Math.round(slow * 100)}% gentler while your fitness comes back.`
  };
}

/* what-if: how a settings change would reshape the plan (used by check-ins) */
function whatIf(s, opts, change, at) { const p = build({ ...s, ...change }, { ...opts, noSuggest: true }); const w = p.weeks[Math.min(p.weeks.length - 1, at || 0)]; return { peakLong: p.info.peakLong, peakKm: p.info.peakKm, next: w ? { km: w.km, long: (w.ss.find(x => x.ty === 'l') || { km: 0 }).km } : null }; }
const API = { HM, LEVEL, STYLE, whatIf, strengthFor, resumeAfterBreak, EX, SPLANS, WHY, fitness, pacesFor, build, audit, stepsSec, stepsKm, hardSec, pr, mid, riegel, defaultRaceDate, weeksTotal, parseT };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.PlanEngine = API;
})(typeof window !== 'undefined' ? window : globalThis);
