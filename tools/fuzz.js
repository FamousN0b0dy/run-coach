// Fuzz test: random runners → build plans → check rules + sanity. Usage: node tools/fuzz.js [count] [seed] [--show N]
const E = require('../plan.js');
const N = +process.argv[2] || 500, SEED = +process.argv[3] || 42;
const showIdx = process.argv.indexOf('--show'), SHOW = showIdx > 0 ? +process.argv[showIdx + 1] : 0;
let seed = SEED; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pick = a => a[Math.floor(rnd() * a.length)], between = (a, b) => a + rnd() * (b - a);
const today = new Date(2026, 11, 7);
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const fmt = s => { s = Math.round(s); return Math.floor(s / 3600) + ':' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };

function randomRunner(i) {
  const level = pick(['new', 'new', 'some', 'some', 'some', 'regular', 'regular']);
  const base = { new: [0, 10], some: [5, 30], regular: [15, 60] }[level];
  const weekKm = Math.round(between(...base));
  const longKm = Math.round(Math.min(weekKm * between(0.25, 0.7), level === 'regular' ? 22 : 15) * 2) / 2;
  const weeks = pick([4, 5, 6, 8, 10, 12, 12, 14, 16, 16, 18, 20, 24, 30]);
  const d = new Date(today); d.setDate(d.getDate() + 7 * (weeks - 1) + pick([0, 2, 5, 6]));
  // 5K time loosely tied to level; sometimes no result, sometimes a half result
  const five = { new: between(1680, 2700), some: between(1380, 2100), regular: between(1020, 1620) }[level];
  const rd = pick(['', '', '5', '5', '10', '21.0975']);
  const rt = rd ? fmt(five * Math.pow(+rd / 5, 1.06) * between(0.97, 1.03)) : '';
  const goalMode = pick(['finish', 'time']);
  const goal = goalMode === 'time' ? fmt(between(0.82, 1.08) * (five * Math.pow(21.0975 / 5, 1.06))) : '';
  return { id: i, race: 'Race ' + i, date: iso(d), start: '2026-12-07', level, returning: rnd() < 0.25, runs: pick([3, 3, 4, 4, 5]), weekKm, longKm, recentDist: rd, recentT: rt, goalMode, goal, maxMins: pick([30, 45, 60, 60, 90]), style: pick(['cautious', 'standard', 'standard', 'ambitious']), _weeks: weeks };
}

/* extra sanity checks beyond the training rules */
function sanity(plan, s) {
  const out = [], W = plan.weeks, R = +s.runs;
  W.forEach((w, i) => {
    w.ss.forEach(x => {
      if (!isFinite(x.km) || x.km <= 0) out.push(`W${i + 1} ${x.n}: bad distance ${x.km}`);
      if (x.steps.some(st => !isFinite(E.stepsSec([st])) || E.stepsSec([st]) <= 0)) out.push(`W${i + 1} ${x.n}: bad step`);
      if (x.ty !== 'l' && x.ty !== 'race' && E.stepsSec(x.steps) > s.maxMins * 60 + 90) out.push(`W${i + 1} ${x.n}: ${Math.round(E.stepsSec(x.steps) / 60)} min > weekday limit ${s.maxMins}`);
      if (/NaN|undefined/.test(x.n + x.steps.map(st => st.t).join())) out.push(`W${i + 1} ${x.n}: NaN/undefined text`);
    });
    if (w.ss.length !== R) out.push(`W${i + 1}: ${w.ss.length} sessions, expected ${R}`);
    const long = w.ss.find(x => x.ty === 'l');
    if (long && i < W.length - 2 && w.ss.some(x => x.ty !== 'l' && !x.mod && x.km > long.km + 0.6)) out.push(`W${i + 1}: another run (${Math.max(...w.ss.filter(x => x.ty !== 'l').map(x => x.km))}) is longer than the long run (${long.km})`);
    const q = w.ss.filter(x => x.ty === 'q').length;
    if (q > 1) out.push(`W${i + 1}: ${q} hard sessions`);
    const p = w.P;
    if (!(p.hm > 150 && p.hm < 720)) out.push(`W${i + 1}: implausible HM pace ${p.hm}`);
    if (i > 0 && W[i - 1].P.hm < p.hm - 0.5) out.push(`W${i + 1}: paces got slower without adaptation`);
  });
  const race = W[W.length - 1].ss.find(x => x.ty === 'race');
  if (!race) out.push('No race in final week');
  if (W.length - 2 >= 0 && W[W.length - 2].phase !== 'Taper' && W.length >= 4) out.push('No taper week');
  // a runner who's already capable shouldn't get a big drop in long run at the start
  const w1long = (W[0].ss.find(x => x.ty === 'l') || {}).km || 0;
  if (s.longKm >= 6 && w1long < s.longKm * 0.6 && w1long < E.LEVEL[s.level].peakLong * 0.5) out.push(`W1 long run ${w1long} km is much shorter than current longest ${s.longKm} km`);
  if (plan.info.peakLong < 14 && !plan.info.warnings.some(x => /longest run/.test(x))) out.push('Low peak long run without a warning');
  return out;
}

const tally = {}, examples = {}, runners = [];
let bad = 0, warnCount = 0;
for (let i = 0; i < N; i++) {
  const s = randomRunner(i), plan = E.build({ ...s }, { today });
  const issues = [...E.audit(plan, s), ...sanity(plan, s)];
  if (plan.info.warnings.length) warnCount++;
  if (issues.length) bad++;
  issues.forEach(x => { const k = x.replace(/W\d+/, 'W#').replace(/[\d.]+( km| min|%)/g, 'n$1').replace(/\(.*\)/, '').slice(0, 70); tally[k] = (tally[k] || 0) + 1; if (!examples[k]) examples[k] = { s, x }; });
  runners.push({ s, plan, issues });
}
console.log(`${N} random runners · ${bad} plans with issues · ${warnCount} plans show the runner a warning\n`);
Object.entries(tally).sort((a, b) => b[1] - a[1]).forEach(([k, n]) => { const e = examples[k]; console.log(`${String(n).padStart(4)} × ${k}\n       e.g. #${e.s.id} ${e.s.level}${e.s.returning ? '/returning' : ''} ${e.s.runs} runs ${e.s.weekKm} km/wk long ${e.s.longKm} ${e.s._weeks} wk cap ${e.s.maxMins} min → ${e.x}`); });

// distribution summary by level
for (const lv of ['new', 'some', 'regular']) {
  const g = runners.filter(r => r.s.level === lv && r.s._weeks >= 12);
  if (!g.length) continue;
  const avg = f => Math.round(g.reduce((a, r) => a + f(r), 0) / g.length * 10) / 10;
  console.log(`\n${lv} (12+ wk, n=${g.length}): avg peak ${avg(r => r.plan.info.peakKm)} km/wk, avg peak long ${avg(r => r.plan.info.peakLong)} km, ${Math.round(g.filter(r => r.plan.info.peakLong >= 16).length / g.length * 100)}% reach a 16 km+ long run`);
}
// show a few full plans for a human read-through
for (let k = 0; k < SHOW; k++) {
  const r = runners[Math.floor(rnd() * runners.length)], s = r.s;
  console.log(`\n--- #${s.id}: ${s.level}${s.returning ? ' (returning)' : ''}, ${s.runs} runs/wk, now ${s.weekKm} km/wk, longest ${s.longKm} km, ${s.recentDist ? s.recentDist + 'K in ' + s.recentT : 'no race time'}, goal ${s.goalMode === 'time' ? s.goal : 'finish'}, ${s._weeks} wk, weekday cap ${s.maxMins} min`);
  console.log(`    today ≈ ${fmt(r.plan.info.F.cur)} HM · target ${fmt(r.plan.info.F.tgt)} · ${r.plan.info.warnings.length} warning(s)`);
  r.plan.weeks.forEach(w => console.log(`    W${String(w.w + 1).padEnd(2)} ${w.phase.padEnd(13)} ${String(w.km).padStart(5)} km | ` + w.ss.map(x => `${x.n} ${x.km}`).join(' · ')));
}
if (process.argv.includes('--why')) {
  const g = runners.filter(r => r.s.level === 'some' && r.s._weeks >= 12 && r.plan.info.peakLong < 16);
  const by = k => { const m = {}; g.forEach(r => { const v = k(r.s); m[v] = (m[v] || 0) + 1; }); return JSON.stringify(m); };
  console.log('\nsome-level 12+ wk not reaching 16 km:', g.length, 'by runs', by(s => s.runs), 'by cap', by(s => s.maxMins), 'by start long', by(s => s.longKm < 5 ? '<5' : s.longKm < 8 ? '5-8' : '8+'), 'returning', by(s => s.returning));
}
if (process.argv.includes('--warn')) {
  const m = {}; runners.forEach(r => r.plan.info.warnings.forEach(w => { const k = w.slice(0, 40); m[k] = (m[k] || 0) + 1; }));
  console.log('\nwarnings:', m);
  const tl = runners.filter(r => r.plan.info.timeLimited), by = {}; tl.forEach(r => { const k = r.s.runs + ' runs/' + r.s.maxMins + 'min'; by[k] = (by[k] || 0) + 1; }); console.log('time-limited by runs/cap:', by);
}
const ci = process.argv.indexOf('--case');
if (ci > 0) { const r = runners[+process.argv[ci + 1]]; console.log(JSON.stringify(r.s), '\n', r.issues); r.plan.weeks.forEach(w => console.log(`  W${w.w + 1} ${w.phase.padEnd(13)} ${String(w.km).padStart(5)} sh ${w.longShare.toFixed(2)} | ` + w.ss.map(x => `${x.n} ${x.km}`).join(' · '))); }
if (process.argv.includes('--levers')) { const m = {}; runners.forEach(r => r.plan.info.warnings.forEach(w => { const k = /What would help most: ([a-z]+)/.exec(w); const key = k ? 'lever: ' + k[1] : w.slice(0, 34); m[key] = (m[key] || 0) + 1; })); console.log(m); }
