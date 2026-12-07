// Plan engine tests: run with `npm test` (Node's built-in test runner).
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const E = require('../src/engine/plan.js');
const today = new Date(2026, 11, 7);
const base = { date: '2027-03-14', start: '2026-12-07', level: 'some', runs: 3, weekKm: 15, longKm: 10, maxMins: 60, goalMode: 'finish', style: 'standard', strength: 'gym' };

test('app copy of the engine matches the shared one', () => {
  const shared = path.join(__dirname, '..', '..', 'plan.js');
  if (fs.existsSync(shared)) assert.strictEqual(fs.readFileSync(path.join(__dirname, '..', 'src', 'engine', 'plan.js'), 'utf8'), fs.readFileSync(shared, 'utf8'), 'run npm run sync-engine');
});

test('plans pass every training rule for 500 random runners', () => {
  let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296, pick = a => a[Math.floor(rnd() * a.length)];
  for (let i = 0; i < 500; i++) {
    const level = pick(['new', 'some', 'regular']), weekKm = Math.round(rnd() * ({ new: 10, some: 30, regular: 60 })[level]);
    const weeks = pick([6, 8, 12, 16, 20]), d = new Date(today); d.setDate(d.getDate() + 7 * (weeks - 1) + 6);
    const s = { ...base, level, weekKm, longKm: Math.round(weekKm * (0.3 + rnd() * 0.3)), runs: pick([3, 4, 5]), maxMins: pick([30, 45, 60, 90]), style: pick(['cautious', 'standard', 'ambitious']), returning: rnd() < 0.2, date: d.toISOString().slice(0, 10) };
    const plan = E.build({ ...s }, { today });
    assert.deepStrictEqual(E.audit(plan, s), [], JSON.stringify(s));
  }
});

test('strength: two sessions early, one in race-specific weeks, none in race week', () => {
  const p = E.build({ ...base }, { today }), N = p.weeks.length;
  assert.strictEqual(E.strengthFor(p.weeks[0], base, N).length, 2);
  assert.strictEqual(E.strengthFor(p.weeks[N - 1], base, N).length, 0);
  const rs = p.weeks.find(w => w.phase === 'Race-specific'); assert.strictEqual(E.strengthFor(rs, base, N).length, 1);
  assert.ok(E.strengthFor(p.weeks[0], { ...base, strength: 'off' }, N).length === 0);
  assert.match(E.strengthFor(p.weeks[0], base, N)[0].ex[0].n, /squat/i);
});

test('coming back after a break: longer breaks restart lower and slower', () => {
  const r = days => E.resumeAfterBreak(base, { days, reason: 'ill', recentWeekKm: 25, recentLong: 14, resume: today });
  const a = r(3), b = r(10), c = r(21), d = r(60);
  assert.strictEqual(a.fitFactor, 1); assert.strictEqual(a.patch.weekKm, 25);
  assert.ok(b.patch.weekKm > c.patch.weekKm && c.patch.weekKm > d.patch.weekKm);
  assert.ok(d.fitFactor <= 1.12 && d.fitFactor > c.fitFactor);
  assert.strictEqual(E.resumeAfterBreak(base, { days: 5, reason: 'injured', recentWeekKm: 20, recentLong: 10 }).patch.returning, true);
});

test('what-if: adding a run never shortens the longest run', () => {
  const now = E.whatIf(base, { today }, {}), more = E.whatIf(base, { today }, { runs: 4 });
  assert.ok(more.peakLong >= now.peakLong);
});
