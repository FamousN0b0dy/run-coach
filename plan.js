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
const fmtP = s => (!isFinite(s) || s <= 0) ? '–' : Math.floor(s / 60) + ':' + pad(Math.round(s % 60) % 60) + '/km';
const pr = a => a == null ? 'walk' : Array.isArray(a) ? fmtP(a[0]).replace('/km', '') + '–' + fmtP(a[1]) : fmtP(a);
const mid = a => Array.isArray(a) ? (a[0] + a[1]) / 2 : a;
const riegel = (km, t, toKm = HM) => (km >= 1 && t > 0) ? t * Math.pow(toKm / km, 1.06) : 0;

const LEVEL = {
  new:     { label: 'New to running',     guess: 9000, peak: { 3: 28, 4: 32, 5: 36 }, ramp: 1.10, cut: 3, peakLong: 16, easyMin: 2 },
  some:    { label: 'I run now and then', guess: 7800, peak: { 3: 34, 4: 38, 5: 44 }, ramp: 1.10, cut: 4, peakLong: 19, easyMin: 4 },
  regular: { label: 'I run most weeks',   guess: 6900, peak: { 3: 38, 4: 45, 5: 52 }, ramp: 1.10, cut: 4, peakLong: 20, easyMin: 5 }
};
const LONG_SHARE = { 3: 0.50, 4: 0.42, 5: 0.35 }; // R3
const LONG_MAX_SEC = 150 * 60;                     // R3
const SPIKE = 1.10;                                // R1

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
  const tKm = 0.10 * wkKm * frac; let min = Math.round(tKm * P.tempo / 60);
  min = Math.min(min, 30);
  if (min < 8) return fartlek(P, 5);
  let core;
  if (min <= 20) core = { t: `${min} min tempo`, d: min * 60, p: P.tempo };
  else { const reps = min >= 27 ? 3 : 2, each = Math.round(min / reps); core = { t: `${reps} × ${each} min tempo, 2 min jog`, rep: reps, on: each * 60, off: 120, p: P.tempo, offP: P.easy }; }
  return fit({ n: min > 20 ? 'Cruise intervals' : 'Tempo run', k: 'tempo', steps: [...WU(P), core, ...CD(P)] }, capSec);
}
function intervalSession(P, wkKm, frac, capSec, w) {
  const iKm = Math.min(0.08 * wkKm * frac, 10), on = w > 6 ? 240 : 180; // reps ≤5 min (Daniels)
  const reps = Math.min(8, Math.floor(iKm * P.int / on));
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
function fit(q, cap) {
  const r = q.steps.find(x => x.rep), m = q.steps.find(x => !x.rep && x.p && !Array.isArray(x.p));
  if (r) { while (stepsSec(q.steps) > cap && r.rep > 2) r.rep--; r.t = r.t.replace(/^\d+ ×/, r.rep + ' ×'); }
  else if (m) { while (stepsSec(q.steps) > cap && m.d > 480) m.d -= 60; m.t = m.t.replace(/^\d+ min/, Math.round(m.d / 60) + ' min'); }
  return q;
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
  const l0 = Math.max(isNew ? 2 : 3, +s.longKm || 0, 0);
  const peakIdx = Math.max(1, N - 3);
  const ramp = w => (s.returning && w < 6) ? 1.05 : L.ramp;
  const warnings = [];
  const weeks = [], longest = [];  // longest run each week (for R1)
  let bKm = k0, bLong = Math.max(Math.min(l0, share * k0), Math.min(l0, 2)), peakKm = k0, peakLong = 0, timeLimited = false;
  // even long-run growth target so it peaks before the taper (subject to R1/R3)
  let builds = 0; for (let w = 1; w < N - 2; w++) if (!((w + 1) % L.cut === 0 && w < peakIdx)) builds++;

  for (let w = 0; w < N; w++) {
    const raceWk = w === N - 1, taper = w >= N - 2, cut = !taper && w > 0 && (w + 1) % L.cut === 0 && w < peakIdx;
    const prior30 = Math.max(w < 4 ? l0 : 0, ...longest.slice(-4), 0);     // R1 reference
    const spikeCap = Math.max(prior30 * SPIKE, 2);
    const chronic = Math.max(k0, ...weeks.slice(-3).map(x => x.km));       // recent weekly load
    const P = pacesFor(F.cur + (Math.max(F.tgt, F.reach) - F.cur) * clamp(w / Math.max(1, N - 3), 0, 1) * (F.tgt < F.cur ? 1 : 0));
    const easyCapKm = Math.min(capSec / mid(P.easy), spikeCap);
    // the most a week can hold if weekday runs are limited by the time you have
    const timeCapKm = (R - 1) * easyCapKm;
    let sh = share;
    // long run first: even growth to the level's peak, limited by R1 (spike), 150 min and the level peak
    let long, km;
    if (raceWk) { long = HM; km = peakKm * 0.45; }
    else if (w === N - 2) { km = peakKm * 0.70; long = Math.min(peakLong * 0.65 + 1, share * km); }
    else if (cut) { km = bKm * 0.75; long = Math.min(bLong * 0.8, share * km); }
    else {
      const remaining = Math.max(1, builds - weeks.filter(x => x.build).length);
      const want = w === 0 ? bLong : Math.min(bLong + Math.max(0.4, (L.peakLong - bLong) / remaining), spikeCap, LONG_MAX_SEC / mid(P.long), L.peakLong);
      km = w === 0 ? k0 : Math.min(Math.max(L.peak[R], k0), bKm * ramp(w));
      // let the week grow enough to carry the long run (R3), but never >25% over recent weeks (R2)
      if (timeCapKm + want < want / share) sh = Math.min(0.55, want / (timeCapKm + want)); // weekday time limits volume
      km = Math.min(Math.max(km, want / sh), chronic * 1.25);
      long = Math.min(want, sh * km);
      bKm = km; bLong = Math.max(bLong, long);
    }
    km *= (+ease[w] || 1); if (!raceWk) long = Math.min(long, Math.max(2, long * (+ease[w] || 1)));
    if (!raceWk) { long = Math.max(long, Math.min(2, spikeCap)); peakLong = Math.max(peakLong, long); }
    if (!taper && !cut) peakKm = Math.max(peakKm, km);
    if (sh > share + 0.02) timeLimited = true;
    const rw = isNew && !raceWk && long < 6;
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
    if (raceWk) q = { n: 'Shakeout + pickups', k: 'shake', steps: [...WU(P), { t: '4 × 1 min at goal pace', rep: 4, on: 60, off: 90, p: RP.hm, offP: P.easy }, ...CD(P)] };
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
    const easyMax = raceWk ? Math.min(easyCapKm, 6, 40 * 60 / mid(P.easy)) : easyCapKm; // race week: short and relaxed
    const easyMin = raceWk ? 2 : Math.min(L.easyMin, easyMax);
    for (let i = 0; i < left; i++) {
      const e = r1(clamp((km - used) / left, easyMin, Math.max(easyMin, easyMax)));
      const strides = i === left - 1 && !raceWk && !rw;
      const steps = rw ? runWalk(e * mid(P.easy) / 60, P) : [{ t: `${e} km easy`, d: e * mid(P.easy), p: P.easy }, ...(strides ? [{ t: '6 × 20 s strides, walk back', rep: 6, on: 20, off: 60, p: P.str }] : [])];
      ss.push({ n: rw ? 'Easy run/walk' : strides ? 'Easy + strides' : 'Easy run', ty: 'e', why: rw ? WHY.rw : WHY.e, km: e, steps });
    }
    // R4 against the week as actually built: trim threshold/interval volume if over its cap
    const actual = ss.reduce((a, b) => a + (b.ty === 'race' ? 0 : b.km), 0);
    ss.filter(x => x.k === 'tempo' || x.k === 'int').forEach(x => {
      const pace = x.k === 'tempo' ? P.tempo : P.int, lim = (x.k === 'tempo' ? 0.10 : 0.08) * Math.max(actual, taper ? peakKm : 0);
      const core = x.steps.find(y => y.p === pace); if (!core) return;
      const kmOf = () => (core.rep ? core.rep * core.on : core.d) / pace;
      while (kmOf() > lim + 0.3 && (core.rep ? core.rep > 2 : core.d > 480)) { if (core.rep) core.rep--; else core.d -= 60; }
      core.t = core.rep ? core.t.replace(/^\d+ ×/, core.rep + ' ×') : core.t.replace(/^\d+ min/, Math.round(core.d / 60) + ' min');
      x.km = r1(stepsKm(x.steps));
    });
    // R1 applies to every run, not just the long one: shorten warm-ups, then reps, if a session would spike
    ss.filter(x => x.ty === 'q').forEach(x => {
      const wu = x.steps[0], cd = x.steps[x.steps.length - 1], core = x.steps.find(y => y.rep && !Array.isArray(y.p)) || x.steps.find(y => !y.rep && y.p && !Array.isArray(y.p));
      let guard = 40;
      while (stepsKm(x.steps) > spikeCap && guard--) {
        if (wu.d > 300 && wu !== core) wu.d -= 60; else if (cd.d > 300 && cd !== core) cd.d -= 60;
        else if (core && core.rep > 2) core.rep--; else if (core && !core.rep && core.d > 360) core.d -= 60; else break;
      }
      if (core) core.t = core.rep ? core.t.replace(/^\d+ ×/, core.rep + ' ×') : core.t.replace(/^\d+ min/, Math.round(core.d / 60) + ' min');
      x.km = r1(stepsKm(x.steps));
    });
    // R5: keep at least ~80% of time easy; drop strides first if a small week tips over
    const tSec = ss.reduce((a, x) => a + (x.ty === 'race' ? 0 : stepsSec(x.steps)), 0), hSec = ss.reduce((a, x) => a + (x.ty === 'race' ? 0 : hardSec(x.steps)), 0);
    if (tSec && hSec / tSec > 0.2) ss.forEach(x => { if (x.n === 'Easy + strides') { x.steps = x.steps.slice(0, 1); x.n = 'Easy run'; } });
    ss.forEach((x, i) => applyMod(x, mods[w + '-' + i], P));
    const live = ss.filter(x => !x.skipped);
    longest.push(Math.max(...live.filter(x => x.ty !== 'race').map(x => x.km), 0));
    weeks.push({ w, start: addD(st, w * 7), phase: raceWk ? 'Race week' : taper ? 'Taper' : cut ? 'Recovery week' : w >= N - 7 ? 'Race-specific' : w < N * 0.35 ? 'Base' : 'Build', build: !cut && !taper && w > 0, km: r1(live.reduce((a, b) => a + b.km, 0)), ss, P });
  }
  if (timeLimited) warnings.push('Your weekday time limit caps how much you can run midweek, so the long run carries more of each week than ideal. Adding a fourth run, or 10–15 more minutes on one weekday run, would spread the load better.');
  if (peakLong < 14) warnings.push(`Safe progression only gets your long run to ${r1(peakLong)} km before race day. Plans like Higdon’s Novice 1 expect you can already run about 5–6 km. Consider a later race, or plan to run/walk on the day.`);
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
  const out = [], W = plan.weeks, R = clamp(+s.runs || 3, 3, 5), l0 = +s.longKm || 0;
  const longest = W.map(w => Math.max(...w.ss.filter(x => x.ty !== 'race' && !x.skipped).map(x => x.km), 0));
  W.forEach((w, i) => {
    const prior = Math.max(i < 4 ? l0 : 0, ...longest.slice(Math.max(0, i - 4), i), 0);
    if (prior >= 2 && longest[i] > prior * SPIKE + 0.05) out.push(`W${i + 1} spike: ${longest[i]} km vs 30-day longest ${r1(prior)} km`);
    const recent = Math.max(+s.weekKm || 0, ...W.slice(Math.max(0, i - 3), i).map(x => x.km)); // returning to a recent level after a down week is fine
    if (i > 0 && w.ss.every(x => x.ty !== 'race') && w.km > recent * 1.30 + 0.5) out.push(`W${i + 1} weekly jump ${r1((w.km / recent - 1) * 100)}% over recent weeks`);
    const lr = w.ss.find(x => x.ty === 'l');
    if (lr && lr.km > (plan.info.timeLimited ? 0.55 : LONG_SHARE[R]) * w.km + 0.6 && w.w > 0) out.push(`W${i + 1} long run ${r1(lr.km / w.km * 100)}% of week`);
    if (lr && stepsSec(lr.steps) > LONG_MAX_SEC + 60) out.push(`W${i + 1} long run over 150 min`);
    const tot = w.ss.reduce((a, x) => a + (x.skipped || x.ty === 'race' ? 0 : stepsSec(x.steps)), 0), hard = w.ss.reduce((a, x) => a + (x.skipped || x.ty === 'race' ? 0 : hardSec(x.steps)), 0);
    if (tot && hard / tot > 0.22) out.push(`W${i + 1} ${r1(hard / tot * 100)}% of time hard (>20%)`);
    w.ss.filter(x => x.k === 'tempo').forEach(x => { const tk = x.steps.reduce((a, y) => a + (y.p === w.P.tempo ? (y.rep ? y.rep * y.on : y.d) / w.P.tempo : 0), 0); if (tk > 0.1 * Math.max(w.km, plan.info.peakKm * (w.phase === 'Taper' ? 1 : 0)) + 0.6) out.push(`W${i + 1} tempo ${r1(tk)} km >10% of week`); });
    w.ss.filter(x => x.k === 'int').forEach(x => { const ik = x.steps.reduce((a, y) => a + (y.p === w.P.int ? y.rep * y.on / w.P.int : 0), 0); if (ik > 0.08 * w.km + 0.6) out.push(`W${i + 1} intervals ${r1(ik)} km >8% of week`); });
    if (s.level === 'new' && w.ss.some(x => x.k === 'int')) out.push(`W${i + 1} intervals for a beginner`);
    if (s.returning && i < 3 && w.ss.some(x => x.ty === 'q')) out.push(`W${i + 1} hard session while returning`);
  });
  const N = W.length, peak = plan.info.peakKm;
  const taperAvg = (W[N - 2].km + (W[N - 1].km - HM)) / 2;
  const cut = 1 - taperAvg / peak;
  if (cut < 0.38 || cut > 0.65) out.push(`Taper cut ${r1(cut * 100)}% (target 41–60%)`);
  if (W[N - 1].ss.length < Math.min(3, R)) out.push('Taper drops run frequency');
  return out;
}

const API = { HM, LEVEL, WHY, fitness, pacesFor, build, audit, stepsSec, stepsKm, hardSec, pr, mid, riegel, defaultRaceDate, weeksTotal, parseT };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.PlanEngine = API;
})(typeof window !== 'undefined' ? window : globalThis);
