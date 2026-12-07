// Audit: build plans for a range of runners and check them against the engine's evidence-based rules
// and against published plans. Run with:  node tools/audit.js [--verbose]
const E = require('../plan.js');
const verbose = process.argv.includes('--verbose');
const today = new Date(2026, 11, 7); // Mon 7 Dec 2026
const race = (weeks) => { const d = new Date(today); d.setDate(d.getDate() + 7 * (weeks - 1) + 6); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

const profiles = [
  { name: 'Beginner, 12 wk, 3 runs, 5 km long', level: 'new', weekKm: 6, longKm: 5, runs: 3, weeks: 12 },
  { name: 'Beginner, 16 wk, 4 runs, 3 km long', level: 'new', weekKm: 6, longKm: 3, runs: 4, weeks: 16 },
  { name: 'Beginner, 16 wk, 3 runs, can’t run yet', level: 'new', weekKm: 0, longKm: 0, runs: 3, weeks: 16 },
  { name: 'Christopher-like: some, returning, 15 km/wk, 10 km long, 3 runs, 15 wk', level: 'some', returning: true, weekKm: 15, longKm: 10, runs: 3, weeks: 15, recentDist: '5', recentT: '27:30', goalMode: 'time', goal: '1:59:00' },
  { name: 'Some, 12 wk, 4 runs, 20 km/wk, 8 km long', level: 'some', weekKm: 20, longKm: 8, runs: 4, weeks: 12 },
  { name: 'Some, 8 wk (short), 3 runs, 15 km/wk', level: 'some', weekKm: 15, longKm: 8, runs: 3, weeks: 8 },
  { name: 'Some, 30-min weekday cap, 4 runs', level: 'some', weekKm: 20, longKm: 10, runs: 4, weeks: 14, maxMins: 30 },
  { name: 'Regular, 14 wk, 5 runs, 35 km/wk, 14 km long, sub-1:40', level: 'regular', weekKm: 35, longKm: 14, runs: 5, weeks: 14, recentDist: '10', recentT: '45:00', goalMode: 'time', goal: '1:39:00' },
  { name: 'Regular, 12 wk, 4 runs, 30 km/wk, 12 km long', level: 'regular', weekKm: 30, longKm: 12, runs: 4, weeks: 12 },
  { name: 'Regular, slow (2:30 HM), 4 runs, 25 km/wk', level: 'regular', weekKm: 25, longKm: 12, runs: 4, weeks: 14, recentDist: '21.0975', recentT: '2:30:00' },
  { name: 'Regular, 20 wk long build, 5 runs', level: 'regular', weekKm: 30, longKm: 12, runs: 5, weeks: 20 }
];

// Published reference points (from the plans' own descriptions)
const BENCH = {
  new: 'Higdon Novice 1: 12 wk, long run 6.4 → 16 km (wk 11), no speedwork. Marathon Handbook beginner: peak ~40 km/wk, long 18–19 km.',
  some: 'Pfitzinger Level 1: for runners already doing ≥24 km/wk, 26–48 km/wk, 4 days with 2 workouts.',
  regular: 'Intermediate plans: 51–72 km/wk with long runs to ~19 km (TrainingPeaks intermediate), Pfitzinger tier 2 long run to ~26 km.'
};

let fails = 0;
for (const p of profiles) {
  const s = { race: 'Test', date: race(p.weeks), start: '2026-12-07', goalMode: p.goalMode || 'finish', goal: p.goal || '', level: p.level, returning: !!p.returning, runs: p.runs, weekKm: p.weekKm, longKm: p.longKm, recentDist: p.recentDist || '', recentT: p.recentT || '', maxMins: p.maxMins || 60 };
  const plan = E.build(s, { today });
  const issues = E.audit(plan, s);
  fails += issues.length;
  const W = plan.weeks, hardShare = W.slice(0, -1).map(w => { const t = w.ss.reduce((a, x) => a + E.stepsSec(x.steps), 0), h = w.ss.reduce((a, x) => a + E.hardSec(x.steps), 0); return h / t; });
  console.log(`\n=== ${p.name}`);
  console.log(`  ${W.length} wk · peak ${plan.info.peakKm} km/wk · peak long ${plan.info.peakLong} km · avg hard time ${Math.round(hardShare.reduce((a, b) => a + b, 0) / hardShare.length * 100)}% · taper ${W[W.length - 2].km} / ${Math.round((W[W.length - 1].km - E.HM) * 10) / 10}+race km`);
  console.log('  benchmark: ' + BENCH[p.level]);
  if (plan.info.warnings.length) plan.info.warnings.forEach(x => console.log('  warning shown to runner: ' + x));
  console.log(issues.length ? '  RULE FAILURES:\n   - ' + issues.join('\n   - ') : '  all rule checks pass');
  if (verbose) W.forEach(w => console.log(`   W${w.w + 1} ${w.phase.padEnd(13)} ${String(w.km).padStart(5)} km | ` + w.ss.map(x => `${x.n} ${x.km}`).join(' · ')));
}
console.log(`\n${fails} rule failures across ${profiles.length} profiles`);
process.exitCode = fails ? 1 : 0;
