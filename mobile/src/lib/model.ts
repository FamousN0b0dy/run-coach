// Plan logic shared by the screens: builds the plan from the engine and works out progress, coach advice and check-ins.
// Pure functions of the stored state, ported from the web app.
import E from '@/engine/plan';
import type { Run, State } from './store';

/* ---------- formatting ---------- */
export const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (d: Date) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const pd = (s: string) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
export const addD = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const monday = (d: Date) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return addD(x, -((x.getDay() + 6) % 7)); };
export const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
export const fmtT = (s: number) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`; };
export const fmtP = (s: number) => { if (!isFinite(s) || s <= 0) return '–'; s = Math.round(s); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };
export const parseT = (str: string) => { if (!str) return 0; const p = String(str).trim().split(':').map(Number); if (p.some(isNaN)) return 0; return p.reduce((a, b) => a * 60 + b, 0); };
export const r1 = (n: number) => Math.round(n * 10) / 10;
export const r2 = (n: number) => Math.round(n * 100) / 100;
export const fmtD = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export const pr = (a: any) => E.pr(a);
export const stepsSec = (st: any[]) => E.stepsSec(st);
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
export const riegel = (km: number, t: number) => E.riegel(km, t);

export type Session = { n: string; ty: 'l' | 'q' | 'e' | 'race'; k?: string; why?: string; km: number; steps: any[]; mod?: string; skipped?: boolean };
export type Week = { w: number; start: Date; phase: string; km: number; ss: Session[]; P: any; strength: any[] };
export type Plan = { weeks: Week[]; info: any };

/* ---------- plan ---------- */
export function buildPlan(s: State): Plan {
  const settings = { ...s.settings };
  if (!settings.date) settings.date = E.defaultRaceDate(today());
  if (!settings.start) settings.start = ymd(monday(today()));
  const r = E.build(settings, { today: today(), ease: s.ease, mods: s.mods, fitAdj: s.fitAdj });
  const N = r.weeks.length;
  r.weeks.forEach((w: Week) => { w.strength = E.strengthFor(w, settings, N); });
  return r;
}
export const fitness = (s: State) => E.fitness(s.settings, s.fitAdj, today());

export function curIdx(plan: Plan) {
  const t = today(), W = plan.weeks; const i = W.findIndex(w => t >= w.start && t < addD(w.start, 7));
  return i < 0 ? (t < W[0].start ? 0 : W.length - 1) : i;
}
export function weekRuns(s: State, wk: Week) { const a = +wk.start, b = +addD(wk.start, 7); return s.runs.filter(r => { const t = +pd(r.date); return t >= a && t < b; }); }
export function status(s: State, wk: Week) {
  const out: (Run | null)[] = wk.ss.map(() => null), pool = weekRuns(s, wk).slice();
  pool.slice().forEach(r => { if (r.key && r.key.startsWith(wk.w + '-')) { const i = +r.key.split('-')[1]; if (wk.ss[i] && !out[i]) { out[i] = r; pool.splice(pool.indexOf(r), 1); } } });
  pool.sort((x, y) => y.km - x.km);
  wk.ss.map((_, i) => i).sort((i, j) => wk.ss[j].km - wk.ss[i].km).forEach(i => {
    if (out[i] || wk.ss[i].skipped || s.done[wk.w + '-' + i] === 'skip') return;
    const j = pool.findIndex(r => r.km >= wk.ss[i].km * 0.6); if (j >= 0) { out[i] = pool[j]; pool.splice(j, 1); }
  });
  return wk.ss.map((x, i) => { const v = s.done[wk.w + '-' + i]; return { run: out[i], skipped: !!x.skipped, done: !x.skipped && (v === true || (!!out[i] && v !== 'skip')) }; });
}
export function nextUp(s: State, plan: Plan) {
  const wk = plan.weeks[curIdx(plan)], st = status(s, wk);
  const order = wk.ss.map((_, j) => j).filter(j => !st[j].done && !st[j].skipped).sort((a, b) => Number(wk.ss[a].ty === 'l') - Number(wk.ss[b].ty === 'l'));
  return order.length ? { wk, j: order[0], s: wk.ss[order[0]] } : null;
}
export const maxHr = (s: State) => s.settings.maxHr || (s.settings.age ? Math.round(208 - 0.7 * s.settings.age) : 0); // Tanaka et al. 2001

/* ---------- adaptive coach (same rules as the web app, plus heart rate) ---------- */
export type CoachCard = { id: string; title: string; body: string; tip?: boolean; apply?: (s: State) => Partial<State> };
export function coach(s: State, plan: Plan): CoachCard[] {
  const out: CoachCard[] = [], seen = s.seen || {}, adj = +s.fitAdj || 1, F = fitness(s), ci = curIdx(plan);
  const recent = s.runs.filter(r => (+today() - +pd(r.date)) <= 21 * 864e5).sort((a, b) => (a.date + (a.t || '')).localeCompare(b.date + (b.t || '')));
  const last = recent[recent.length - 1];
  const q = recent.filter(r => r.q && r.q.target > 0).slice(-3);
  const avgRatio = q.length ? q.reduce((a, r) => a + r.q!.pace / r.q!.target, 0) / q.length : 1;
  const hardFeel = recent.slice(-3).reduce((a, r) => a + (r.feel === 'Too hard' ? 1 : r.feel === 'Hard' ? 0.5 : 0), 0);
  const pct = (x: number) => Math.abs(r1((x - 1) * 100));
  const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
  if (last && ((q.length >= 2 && avgRatio > 1.04) || hardFeel >= 1.5)) {
    const id = 'slow-' + last.id, step = clamp((avgRatio - 1) * 0.6, 0.015, 0.035);
    if (!seen[id]) out.push({ id, title: 'Let’s ease off a little', body: (hardFeel >= 1.5 ? 'Your recent runs have felt hard.' : `Your hard sessions have averaged ${pct(avgRatio)}% slower than target.`) + ` Paces become ${r1(step * 100)}% gentler and next week is trimmed by 10%.`,
      apply: st => ({ fitAdj: r4(adj * (1 + step)), ease: { ...st.ease, [ci + 1]: Math.min(+st.ease[ci + 1] || 1, 0.9) } }) });
  } else if (last) {
    const strong = recent.filter(r => r.km >= 3 && r.sec > 0 && !r.q && !r.easy && r.feel !== 'Too hard').map(r => ({ r, pred: riegel(r.km, r.sec) })).filter(x => x.pred && x.pred < F.cur * 0.97).pop();
    if (q.length >= 2 && avgRatio < 0.975 && q.slice(-2).every(r => r.feel !== 'Too hard' && r.feel !== 'Hard')) {
      const step = clamp((1 - avgRatio) * 0.6, 0.01, 0.03), id = 'fast-' + last.id;
      if (!seen[id]) out.push({ id, title: 'You’re getting fitter', body: `You’ve beaten target pace in hard sessions by ${pct(avgRatio)}% on average. Paces move ${r1(step * 100)}% quicker: predicted half ${fmtT(F.cur * (1 - step))}.`, apply: () => ({ fitAdj: r4(adj * (1 - step)) }) });
    } else if (strong) {
      const step = clamp((1 - strong.pred / F.cur) * 0.5, 0.01, 0.03), id = 'strong-' + strong.r.id;
      if (!seen[id]) out.push({ id, title: 'That was a strong run', body: `${r2(strong.r.km)} km in ${fmtT(strong.r.sec)} suggests about ${fmtT(strong.pred)} for a half. Update paces ${r1(step * 100)}% quicker?`, apply: () => ({ fitAdj: r4(adj * (1 - step)) }) });
    }
  }
  const easyFast = recent.slice(-4).filter(r => r.easy && r.easy.pace < r.easy.fastest * 0.97).length;
  if (last && easyFast >= 2) { const id = 'easy-' + last.id; if (!seen[id]) out.push({ id, tip: true, title: 'Slow your easy runs down', body: `Your easy running has been quicker than ${fmtP(plan.weeks[ci].P.easy[0])}/km in ${easyFast} recent runs. Easy days should feel almost too slow.` }); }
  const hrMax = maxHr(s), hot = hrMax ? recent.slice(-4).filter(r => r.easy && r.hrAvg && r.hrAvg > hrMax * 0.82).length : 0;
  if (last && hot >= 2) { const id = 'hr-' + last.id; if (!seen[id]) out.push({ id, tip: true, title: 'Heart rate is high on easy runs', body: `Your average heart rate on ${hot} recent easy runs was above ${Math.round(hrMax * 0.82)} bpm (82% of your max). Slow down until it settles, especially on hills or warm days.` }); }
  const prev2 = plan.weeks.slice(Math.max(0, ci - 2), ci);
  if (prev2.length) { const tot = prev2.reduce((a, w) => a + w.ss.filter(x => !x.skipped).length, 0), dn = prev2.reduce((a, w) => a + status(s, w).filter(x => x.done).length, 0);
    const id = 'missed-w' + ci; if (tot && dn / tot < 0.6 && !s.ease[ci] && !seen[id]) out.push({ id, title: 'You’ve missed a few sessions', body: 'Rather than cramming, this week and next drop to 80% so you rebuild safely. If you were ill or injured, use Pause instead.', apply: st => ({ ease: { ...st.ease, [ci]: 0.8, [ci + 1]: 0.8 } }) }); }
  const lastQ = recent.filter(r => r.q).pop();
  if (lastQ && lastQ.feel === 'Too hard') { const wk = plan.weeks[ci], stt = status(s, wk), i = wk.ss.findIndex((x, j) => x.ty === 'q' && !stt[j].done && !x.mod), id = 'shortq-' + lastQ.id;
    if (i >= 0 && !seen[id]) out.push({ id, title: 'Lighter next hard session?', body: `Your last hard session felt too hard. I can make this week’s ${wk.ss[i].n.toLowerCase()} about 30% shorter.`, apply: st => ({ mods: { ...st.mods, [wk.w + '-' + i]: 'short' } }) }); }
  return out;
}

/* ---------- check-ins ---------- */
const CAPS = [30, 45, 60, 90, 120], STYLES = ['cautious', 'standard', 'ambitious'] as const;
export function checkinDue(s: State, plan: Plan) {
  const every = +s.settings.checkEvery || 0; if (!every || s.pause?.active || !plan.weeks.length) return false;
  if (/Taper|Race/.test(plan.weeks[curIdx(plan)].phase)) return false;
  return s.runs.length - (s.checkin?.runs || 0) >= every && s.checkin?.date !== ymd(today());
}
export type CheckOpt = { id: string; t: string; d: string; score: number; patch?: (st: State) => Partial<State> };
export function checkinOptions(s: State, plan: Plan) {
  const set = s.settings, opts = { today: today(), ease: s.ease, mods: s.mods, fitAdj: s.fitAdj }, nx = curIdx(plan) + 1;
  const now = E.whatIf(set, opts, {}, nx), cap = +set.maxMins || 60, R = +set.runs || 3, si = Math.max(0, STYLES.indexOf(set.style || 'standard'));
  const recent = s.runs.slice().sort((a, b) => (a.date + (a.t || '')).localeCompare(b.date + (b.t || ''))).slice(-(+set.checkEvery || 3));
  const easy = recent.filter(r => r.feel === 'Easy').length, hard = recent.filter(r => r.feel === 'Hard' || r.feel === 'Too hard').length;
  const ci = curIdx(plan), wks = plan.weeks.slice(Math.max(0, ci - 2), ci + 1);
  const tot = wks.reduce((a, w) => a + w.ss.filter(x => !x.skipped).length, 0), dn = wks.reduce((a, w) => a + status(s, w).filter(x => x.done).length, 0), done = tot ? dn / tot : 1;
  const gain: Record<string, number> = {};
  const eff = (ch: any, id: string) => {
    const r = E.whatIf(set, opts, ch, nx), d = r1(r.peakLong - now.peakLong); gain[id] = d;
    const nxt = r.next && now.next && Math.abs(r.next.km - now.next.km) >= 0.5 ? ` Next week: ${r.next.km} km with a ${r.next.long} km long run (now ${now.next.km} / ${now.next.long} km).` : '';
    return (d === 0 ? `Longest run stays at ${r.peakLong} km.` : `Longest run ${d > 0 ? 'rises' : 'drops'} to ${r.peakLong} km (${d > 0 ? '+' : ''}${d}), peak week ${r.peakKm} km.`) + nxt;
  };
  const o: CheckOpt[] = [];
  if (si < 2) o.push({ id: 'faster', score: Math.min(2, easy) + (done > 0.8 ? 1 : 0) - hard * 2, t: 'Build up a bit faster', d: `Switch to ${E.STYLE[STYLES[si + 1]].label.toLowerCase()} progression. ` + eff({ style: STYLES[si + 1] }, 'faster'), patch: st => ({ settings: { ...st.settings, style: STYLES[si + 1] } }) });
  const up = CAPS.find(c => c > cap); if (up) o.push({ id: 'time', score: 1 + (now.peakLong < 16 ? 2 : 0), t: `I have more time on weekdays (${up} min)`, d: eff({ maxMins: up }, 'time'), patch: st => ({ settings: { ...st.settings, maxMins: up } }) });
  if (R < 5) o.push({ id: 'run', score: (now.peakLong < 16 ? 2 : 0) + (easy ? 1 : 0) + (done > 0.9 ? 1 : 0), t: `I could fit in ${R + 1} runs a week`, d: eff({ runs: R + 1 }, 'run'), patch: st => ({ settings: { ...st.settings, runs: R + 1 } }) });
  if (si > 0) o.push({ id: 'slower', score: hard * 2 + (done < 0.6 ? 2 : 0), t: 'Ease off a bit', d: `Next week about 10% lighter, then ${E.STYLE[STYLES[si - 1]].label.toLowerCase()} progression. ` + eff({ style: STYLES[si - 1] }, 'slower'), patch: st => ({ settings: { ...st.settings, style: STYLES[si - 1] }, ease: { ...st.ease, [ci + 1]: Math.min(+st.ease[ci + 1] || 1, 0.9) } }) });
  else o.push({ id: 'lighter', score: hard * 2 + (done < 0.6 ? 2 : 0), t: 'Make next week lighter', d: 'About 15% less next week, then back on plan.', patch: st => ({ ease: { ...st.ease, [ci + 1]: Math.min(+st.ease[ci + 1] || 1, 0.85) } }) });
  const down = [...CAPS].reverse().find(c => c < cap); if (down) o.push({ id: 'lesstime', score: done < 0.6 ? 2 : 0, t: `Less weekday time than I thought (${down} min)`, d: eff({ maxMins: down }, 'lesstime'), patch: st => ({ settings: { ...st.settings, maxMins: down } }) });
  if (R > 3) o.push({ id: 'fewer', score: done < 0.5 ? 2 : 0, t: `Drop to ${R - 1} runs a week`, d: eff({ runs: R - 1 }, 'fewer'), patch: st => ({ settings: { ...st.settings, runs: R - 1 } }) });
  o.forEach(x => { if (['faster', 'time', 'run'].includes(x.id)) { const g = gain[x.id] || 0; x.score += Math.min(4, g); if (g < 0.5 && x.id === 'faster') { x.score -= 4; x.d += ' Your weekday time is what’s holding the plan back, so more time or another run helps more.'; } } });
  o.sort((a, b) => b.score - a.score);
  const feelTxt = (['Easy', 'Just right', 'Hard', 'Too hard'] as const).map(f => [f, recent.filter(r => r.feel === f).length] as const).filter(x => x[1]).map(x => `${x[1]} felt ${x[0].toLowerCase()}`).join(', ');
  const summary = recent.length ? `Your last ${recent.length} runs: ${feelTxt || 'no feel ratings yet'}. You’ve done ${dn} of ${tot} sessions recently.` : '';
  return { o, summary, now };
}

/* ---------- pause / resume ---------- */
export function resumePatch(s: State, plan: Plan, reason: string) {
  const from = s.pause ? pd(s.pause.from) : today(), days = Math.round((+today() - +from) / 864e5);
  const before = s.runs.filter(r => pd(r.date) < from && +from - +pd(r.date) <= 28 * 864e5);
  // what you were doing before the break: logged runs, or the plan's own week if the app hasn't seen all your runs
  const wkAt = plan.weeks.find(w => from >= w.start && from < addD(w.start, 7)) || plan.weeks[0];
  const plannedLong = (wkAt.ss.find(x => x.ty === 'l') || { km: 0 }).km;
  const recentWeekKm = Math.max(before.reduce((a, r) => a + r.km, 0) / 4, wkAt.km * 0.9), recentLong = Math.max(0, plannedLong * 0.9, ...before.map(r => r.km));
  const res = E.resumeAfterBreak(s.settings, { days, reason, recentWeekKm, recentLong, resume: today() });
  return { days, res };
}

export { E };
