'use strict';
/* Run Coach — personalised half-marathon plan, GPS tracker and adaptive coach.
   Everything is stored on this phone (localStorage + IndexedDB). */
(() => {
/* ================= helpers ================= */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const pd = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const addD = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const monday = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return addD(x, -((x.getDay() + 6) % 7)); };
const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
const fmtT = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? h + ':' + pad(m) + ':' + pad(x) : m + ':' + pad(x); };
const fmtP = s => { if (!isFinite(s) || s <= 0) return '–'; s = Math.round(s); return Math.floor(s / 60) + ':' + pad(s % 60) + '/km'; };
const fmtPs = s => fmtP(s).replace('/km', '');
const parseT = str => { if (!str) return 0; const p = String(str).trim().split(':').map(Number); if (p.some(isNaN)) return 0; return p.reduce((a, b) => a * 60 + b, 0); };
const r1 = n => Math.round(n * 10) / 10, r2 = n => Math.round(n * 100) / 100, r4 = n => Math.round(n * 1e4) / 1e4;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const fmtD = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const HM = 21.0975;
const hav = (a, b) => { const R = 6371000, t = x => x * Math.PI / 180, dl = t(b[0] - a[0]), dn = t(b[1] - a[1]); const h = Math.sin(dl / 2) ** 2 + Math.cos(t(a[0])) * Math.cos(t(b[0])) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
const riegel = (km, t, toKm = HM) => (km >= 1 && t > 0) ? t * Math.pow(toKm / km, 1.06) : 0;

/* ================= storage ================= */
const KEY = 'runcoach-v1';
const DEF = {
  settings: { race: 'Half marathon', date: '', goalMode: 'finish', goal: '', level: 'some', returning: false, runs: 3, weekKm: 10, longKm: 6, recentDist: '', recentT: '', maxMins: 60, style: 'standard', checkEvery: 3, start: '', voice: true, autoPause: true, onboarded: false },
  runs: [], done: {}, ease: {}, mods: {}, fitAdj: 1, seen: {}, coachLog: [], checkin: { runs: 0, date: '' }
};
let S = JSON.parse(JSON.stringify(DEF));
function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY)); if (!v) return;
    S = { ...JSON.parse(JSON.stringify(DEF)), ...v, settings: { ...DEF.settings, ...(v.settings || {}) } };
    const s = S.settings; // migrate v1 data
    if (v.paceAdj && !v.fitAdj) S.fitAdj = v.paceAdj;
    if (s.recentKm && !s.recentDist) s.recentDist = String(s.recentKm);
    if (v.settings && v.settings.goal && !v.settings.goalMode) s.goalMode = 'time';
    if (v.settings && !('onboarded' in v.settings) && (v.runs || []).length) s.onboarded = true;
  } catch (e) {}
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('Couldn’t save, storage may be full. Export a backup in Progress → Settings.'); } }

let idbP = null;
const idb = () => idbP || (idbP = new Promise((res, rej) => { const r = indexedDB.open('runcoach', 1); r.onupgradeneeded = () => r.result.createObjectStore('tracks'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
async function trackPut(id, pts) { try { const db = await idb(); await new Promise((res, rej) => { const tx = db.transaction('tracks', 'readwrite'); tx.objectStore('tracks').put(pts, id); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); } catch (e) {} }
async function trackGet(id) { try { const db = await idb(); return await new Promise(res => { const q = db.transaction('tracks').objectStore('tracks').get(id); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch (e) { return null; } }
async function trackDel(id) { try { const db = await idb(); db.transaction('tracks', 'readwrite').objectStore('tracks').delete(id); } catch (e) {} }
async function trackAll() { try { const db = await idb(); return await new Promise(res => { const out = {}; const c = db.transaction('tracks').objectStore('tracks').openCursor(); c.onsuccess = () => { const cur = c.result; if (cur) { out[cur.key] = cur.value; cur.continue(); } else res(out); }; c.onerror = () => res(out); }); } catch (e) { return {}; } }
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* ================= plan engine (plan.js) ================= */
const E = window.PlanEngine;
const LEVEL = E.LEVEL, pr = E.pr, stepsSec = E.stepsSec;
const defaultRaceDate = () => E.defaultRaceDate(today());
const realism = () => E.fitness(S.settings, S.fitAdj, today());
const currentHM = () => realism().cur, targetHM = () => realism().tgt;
let PLANINFO = null;
function buildPlan() { const r = E.build(S.settings, { today: today(), ease: S.ease, mods: S.mods, fitAdj: S.fitAdj }); PLANINFO = r.info; return r.weeks; }

/* ================= match runs to sessions ================= */
function weekRuns(wk) { const a = +wk.start, b = +addD(wk.start, 7); return S.runs.filter(r => { const t = +pd(r.date); return t >= a && t < b; }); }
function status(wk) {
  const out = wk.ss.map(() => null), pool = weekRuns(wk).slice();
  pool.slice().forEach(r => { if (r.key && r.key.startsWith(wk.w + '-')) { const i = +r.key.split('-')[1]; if (wk.ss[i] && !out[i]) { out[i] = r; pool.splice(pool.indexOf(r), 1); } } });
  pool.sort((x, y) => y.km - x.km);
  wk.ss.map((s, i) => i).sort((i, j) => wk.ss[j].km - wk.ss[i].km).forEach(i => {
    if (out[i] || wk.ss[i].skipped || S.done[wk.w + '-' + i] === 'skip') return;
    const j = pool.findIndex(r => r.km >= wk.ss[i].km * 0.6); if (j >= 0) { out[i] = pool[j]; pool.splice(j, 1); }
  });
  return wk.ss.map((s, i) => { const v = S.done[wk.w + '-' + i]; return { run: out[i], skipped: !!s.skipped, done: !s.skipped && (v === true || (!!out[i] && v !== 'skip')) }; });
}

/* ================= adaptive coach ================= */
function coach() {
  const out = [], seen = S.seen || {}, adj = +S.fitAdj || 1;
  if (!PLAN.length) return out;
  const recent = S.runs.filter(r => (today() - pd(r.date)) <= 21 * 864e5).sort((a, b) => (a.date + (a.t || '')).localeCompare(b.date + (b.t || '')));
  const last = recent[recent.length - 1], ci = curIdx();
  const q = recent.filter(r => r.q && r.q.target > 0).slice(-3);
  const avgRatio = q.length ? q.reduce((a, r) => a + r.q.pace / r.q.target, 0) / q.length : 1;
  const hardFeel = recent.slice(-3).reduce((a, r) => a + (r.feel === 'Too hard' ? 1 : r.feel === 'Hard' ? 0.5 : 0), 0);
  const pct = x => Math.abs(r1((x - 1) * 100));
  // 1. struggling → gentler paces, lighter next week
  if (last && ((q.length >= 2 && avgRatio > 1.04) || hardFeel >= 1.5)) {
    const id = 'slow-' + last.id, step = clamp((avgRatio - 1) * 0.6, 0.015, 0.035);
    if (!seen[id]) out.push({ id, title: 'Let’s ease off a little', body: (hardFeel >= 1.5 ? 'Your recent runs have felt hard.' : `Your hard sessions have averaged ${pct(avgRatio)}% slower than target.`) + ` I’ll make your paces ${r1(step * 100)}% gentler and trim next week by 10%, so you absorb the training instead of digging a hole.`, apply: () => { S.fitAdj = r4(adj * (1 + step)); S.ease[ci + 1] = Math.min(+S.ease[ci + 1] || 1, 0.9); } });
  }
  // 2. getting fitter → quicker paces (from hard sessions, or one strong unplanned run)
  else if (last) {
    const strong = recent.filter(r => r.km >= 3 && r.sec > 0 && !r.q && !r.easy && r.feel !== 'Too hard').map(r => ({ r, pred: riegel(r.km, r.sec) })).filter(x => x.pred && x.pred < currentHM() * 0.97).pop();
    if (q.length >= 2 && avgRatio < 0.975 && q.slice(-2).every(r => r.feel !== 'Too hard' && r.feel !== 'Hard')) {
      const step = clamp((1 - avgRatio) * 0.6, 0.01, 0.03), id = 'fast-' + last.id;
      if (!seen[id]) out.push({ id, title: 'You’re getting fitter', body: `You’ve beaten target pace in your hard sessions by ${pct(avgRatio)}% on average. I’ll move your paces ${r1(step * 100)}% quicker, which puts your predicted half at ${fmtT(currentHM() * (1 - step))}.`, apply: () => { S.fitAdj = r4(adj * (1 - step)); } });
    } else if (strong) {
      const step = clamp((1 - strong.pred / currentHM()) * 0.5, 0.01, 0.03), id = 'strong-' + strong.r.id;
      if (!seen[id]) out.push({ id, title: 'That was a strong run', body: `${r2(strong.r.km)} km in ${fmtT(strong.r.sec)} suggests you’re fitter than your plan assumes (about ${fmtT(strong.pred)} for a half). Update your paces ${r1(step * 100)}% quicker?`, apply: () => { S.fitAdj = r4(adj * (1 - step)); } });
    }
  }
  // 3. easy runs too fast
  const easyFast = recent.slice(-4).filter(r => r.easy && r.easy.pace < r.easy.fastest * 0.97).length;
  if (last && easyFast >= 2) { const id = 'easy-' + last.id; if (!seen[id]) out.push({ id, tip: true, title: 'Slow your easy runs down', body: `Your easy running has been quicker than ${fmtP(PLAN[ci].P.easy[0])} in ${easyFast} recent runs. Easy days build your engine and let you nail the hard days, so they should feel almost too slow.` }); }
  // 4. running a lot more than planned
  const prev2 = PLAN.slice(Math.max(0, ci - 2), ci);
  if (prev2.length === 2 && prev2.every(w => weekRuns(w).reduce((a, r) => a + r.km, 0) > w.km * 1.3 + 2)) { const id = 'over-w' + ci; if (!seen[id]) out.push({ id, tip: true, title: 'You’re running more than planned', body: 'Two weeks well over plan raises injury risk. If it feels good, update your weekly distance in Progress → Edit my plan so the plan builds from there.' }); }
  // 5. missed sessions → ease back rather than cram
  if (prev2.length) { const tot = prev2.reduce((a, w) => a + w.ss.filter(x => !x.skipped).length, 0), dn = prev2.reduce((a, w) => a + status(w).filter(x => x.done).length, 0);
    const id = 'missed-w' + ci; if (tot && dn / tot < 0.6 && !S.ease[ci] && !seen[id]) out.push({ id, title: 'You’ve missed a few sessions', body: 'Rather than cramming, this week and next drop to 80% distance so you rebuild safely. The plan still finishes on race day.', apply: () => { S.ease[ci] = .8; S.ease[ci + 1] = .8; } }); }
  // 6. last hard session felt too hard → offer a shorter next one
  const lastQ = recent.filter(r => r.q).pop();
  if (lastQ && lastQ.feel === 'Too hard') { const wk = PLAN[ci], stt = status(wk), i = wk.ss.findIndex((x, j) => x.ty === 'q' && !stt[j].done && !x.mod), id = 'shortq-' + lastQ.id;
    if (i >= 0 && !seen[id]) out.push({ id, title: 'Lighter next hard session?', body: `Your last hard session felt too hard. I can make this week’s ${wk.ss[i].n.toLowerCase()} about 30% shorter.`, apply: () => { S.mods[wk.w + '-' + i] = 'short'; } }); }
  return out;
}

/* ================= views ================= */
let PLAN = [];
const curIdx = () => { const t = today(); const i = PLAN.findIndex(w => t >= w.start && t < addD(w.start, 7)); return i < 0 ? (t < PLAN[0].start ? 0 : PLAN.length - 1) : i; };
const stepHTML = st => '<ol class="steps">' + st.map(x => `<li>${esc(x.t)} <span class="mute nowrap">· ${esc(pr(x.p))}</span></li>`).join('') + '</ol>';
const tagHTML = s => s.ty === 'q' ? '<span class="tag q">Quality</span>' : s.ty === 'l' ? '<span class="tag">Long</span>' : s.ty === 'race' ? '<span class="tag q">Race</span>' : '<span class="tag">Easy</span>';
function sessHTML(wk, s, i, stt) {
  const m = stt.run ? `<div class="src">Done: ${esc(stt.run.name || 'Run')} · ${r2(stt.run.km)} km · ${esc(fmtD(pd(stt.run.date)))}</div>` : stt.skipped ? '<div class="modtag">Skipped</div>' : '';
  return `<div class="sess"><button class="tick ${stt.done ? 'done' : ''}" data-tick="${wk.w}-${i}" aria-label="Mark ${esc(s.n)} ${stt.done ? 'not done' : 'done'}" ${stt.skipped ? 'disabled style="opacity:.35"' : ''}>✓</button>
  <div ${stt.skipped ? 'style="opacity:.5"' : ''}><div>${tagHTML(s)}<b>${esc(s.n)}</b></div><div class="mute sm">≈ ${s.km} km · ${fmtT(stepsSec(s.steps))}</div>${stepHTML(s.steps)}${m}</div>
  <button class="more" data-opts="${wk.w}-${i}" aria-label="Options for ${esc(s.n)}">⋯</button></div>`;
}
function coachHTML() {
  return coach().map(x => `<div class="card banner"><b>${esc(x.title)}</b><p class="mute" style="margin:6px 0 10px">${esc(x.body)}</p><div class="row">${x.tip ? `<button class="small" data-dismiss="${esc(x.id)}">Got it</button>` : `<button class="small" data-accept="${esc(x.id)}">Adjust my plan</button><button class="small ghost" data-dismiss="${esc(x.id)}">Not now</button>`}</div></div>`).join('');
}
function nextUp() { const i = curIdx(), wk = PLAN[i], stt = status(wk); const order = wk.ss.map((s, j) => j).filter(j => !stt[j].done && !stt[j].skipped).sort((a, b) => (wk.ss[a].ty === 'l') - (wk.ss[b].ty === 'l')); return order.length ? { wk, j: order[0], s: wk.ss[order[0]] } : null; }
function renderWeek() {
  const i = curIdx(), wk = PLAN[i], stt = status(wk), n = stt.filter(x => x.done).length, live = wk.ss.filter(x => !x.skipped).length;
  const nu = nextUp(), runs = weekRuns(wk);
  const strip = [0, 1, 2, 3, 4, 5, 6].map(k => { const d = addD(wk.start, k), ran = runs.some(r => r.date === ymd(d)); return `<div class="${ran ? 'ran' : ''} ${ymd(d) === ymd(today()) ? 'today' : ''}">${d.toLocaleDateString('en-GB', { weekday: 'narrow' })}<b>${d.getDate()}</b><i></i></div>`; }).join('');
  $('#v-week').innerHTML = `${nu ? `<div class="card hero"><div>${tagHTML(nu.s)}<span class="sm" style="opacity:.8">Next up</span></div><h2>${esc(nu.s.n)}</h2><div class="meta">≈ ${nu.s.km} km · ${fmtT(stepsSec(nu.s.steps))}</div><p class="why">${esc(nu.s.why || '')}</p><button class="wide" data-go="${wk.w}-${nu.j}">Start this run</button></div>` : `<div class="card hero"><h2>Week done</h2><p class="why">Every session this week is complete. Rest up; next week is below.</p></div>`}
  ${coachHTML()}
  <div class="card"><div class="row" style="justify-content:space-between"><div><h3>Week ${i + 1} of ${PLAN.length} · ${esc(wk.phase)}</h3><div class="mute sm">${fmtD(wk.start)} – ${fmtD(addD(wk.start, 6))} · ≈ ${wk.km} km</div></div><div class="num" style="font-size:30px">${n}/${live}</div></div>
  <div class="days">${strip}</div>
  <p class="mute sm" style="margin:8px 0 0">Do these on whichever days suit you. Keep a rest or easy day between the hard session and the long run. Tap ⋯ to shorten, swap or skip a run.</p>
  ${wk.ss.map((s, j) => sessHTML(wk, s, j, stt[j])).join('')}</div>
  ${PLAN[i + 1] ? `<div class="card"><h3>Next week</h3><p class="mute" style="margin:6px 0 0">${esc(PLAN[i + 1].phase)} · ≈ ${PLAN[i + 1].km} km · ${PLAN[i + 1].ss.map(s => esc(s.n)).join(', ')}</p></div>` : ''}`;
}
function planBars(plan, ci) { const max = Math.max(...plan.map(w => w.km), 1); return `<div style="display:flex;align-items:flex-end;gap:3px;height:90px;margin:10px 0 4px" aria-hidden="true">${plan.map(w => `<div style="flex:1;height:${Math.max(4, w.km / max * 100)}%;border-radius:3px 3px 0 0;background:${w.w === ci ? 'var(--coral)' : /Recovery|Taper|Race/.test(w.phase) ? 'color-mix(in srgb,var(--blue) 35%,transparent)' : 'var(--blue)'}"></div>`).join('')}</div><div class="row mute sm" style="justify-content:space-between"><span>Week 1</span><span>Race</span></div>`; }
function renderPlan() {
  const ci = curIdx(), peak = Math.max(...PLAN.slice(0, -1).map(w => w.km)), pl = Math.max(...PLAN.map(w => (w.ss.find(x => x.ty === 'l') || { km: 0 }).km));
  $('#v-plan').innerHTML = `<div class="card"><h2>Your ${PLAN.length}-week plan</h2><p class="mute" style="margin:6px 0 0">Builds to ≈ ${peak} km a week and a ${pl} km long run. Pale bars are recovery and taper weeks.</p>${planBars(PLAN, ci)}</div>${warnHTML()}${HOW}` +
    PLAN.map(wk => { const stt = status(wk), n = stt.filter(x => x.done).length; return `<details class="card" ${wk.w === ci ? 'open' : ''}><summary>Week ${wk.w + 1} · ${esc(wk.phase)} · ≈ ${wk.km} km <span class="mute">(${fmtD(wk.start)}) · ${n}/${wk.ss.filter(x => !x.skipped).length}</span></summary>${wk.ss.map((s, j) => sessHTML(wk, s, j, stt[j])).join('')}</details>`; }).join('');
}
function renderRun() {
  const i = curIdx(), wk = PLAN[i], stt = status(wk), nu = nextUp();
  const opts = wk.ss.map((s, j) => s.skipped ? '' : `<option value="${wk.w}-${j}" ${nu && j === nu.j ? 'selected' : ''}>${esc(s.n)} · ≈ ${s.km} km${stt[j].done ? ' (done)' : ''}</option>`).join('');
  const pend = pendingRun();
  $('#v-run').innerHTML = `${pend ? `<div class="card banner"><b>You have an unfinished run</b> <span class="mute">(${r2(pend.dist / 1000)} km, ${fmtT(pend.elapsed / 1000)})</span><div class="row" style="margin-top:10px"><button id="resumeRun">Resume it</button><button class="ghost" id="savePending">Save as is</button><button class="ghost" id="dropPending">Discard</button></div></div>` : ''}
  <div class="card"><h2>Ready to run?</h2>
  <div style="margin:14px 0"><label for="rSess">Session</label><select id="rSess"><option value="">Free run (no plan session)</option>${opts}</select></div>
  <div id="rDetail"></div>
  <button class="wide" id="startRun">Start run</button>
  <p class="mute sm" style="margin:12px 0 0">Keep the app open while you run. It keeps your screen awake, and a voice tells you your split every km and when to change pace. Turn the brightness down to save battery.</p></div>`;
  showSessDetail();
}
function showSessDetail() { const v = $('#rSess')?.value, el = $('#rDetail'); if (!el) return; if (!v) { el.innerHTML = '<p class="mute sm">Tracks distance, pace and your route, with a voice split every km.</p>'; return; } const [w, j] = v.split('-').map(Number), s = PLAN[w].ss[j]; el.innerHTML = `<p class="sm" style="margin:0">${esc(s.why || '')}</p>` + stepHTML(s.steps); }
function renderLog() {
  const runs = S.runs.slice().sort((a, b) => (b.date + (b.t || '')).localeCompare(a.date + (a.t || '')));
  const tot = runs.reduce((a, r) => a + r.km, 0);
  $('#v-log').innerHTML = `<div class="card"><h2>History</h2><p class="mute" style="margin:4px 0 0">${runs.length} run${runs.length === 1 ? '' : 's'} · ${r1(tot)} km in total</p><div class="row" style="margin-top:12px"><button class="ghost small" id="addManual">Log a run by hand</button><button class="ghost small" id="gpxBtn">Import GPX</button><input type="file" id="gpx" accept=".gpx,application/gpx+xml" multiple hidden></div></div>
  <div class="card">${runs.length ? runs.map(r => `<div class="runrow"><div><b>${esc(r.name || 'Run')}</b><div class="mute sm">${esc(fmtD(pd(r.date)))} · ${r2(r.km)} km · ${fmtT(r.sec)} · ${fmtP(r.sec / r.km)}${r.feel ? ' · ' + esc(r.feel) : ''}</div><div class="src">${esc(r.src || 'Manual')}</div></div><button class="small ghost" data-open="${esc(r.id)}">View</button></div>`).join('') : '<p class="mute">No runs yet. Tap the orange Run button to record your first one.</p>'}</div>`;
}
function renderProgress() {
  const ci = curIdx(), rl = realism(), P = PLAN[ci].P, adj = +S.fitAdj || 1;
  const maxKm = Math.max(...PLAN.map(w => w.km), ...PLAN.map(w => weekRuns(w).reduce((a, r) => a + r.km, 0)), 1);
  $('#v-progress').innerHTML = `<div class="card"><span class="mute sm">Predicted half marathon today</span><div class="num" style="font-size:clamp(52px,14vw,72px)">${fmtT(rl.cur)}</div>
  <p class="mute" style="margin:4px 0 0">${S.settings.goalMode === 'time' ? `Goal ${fmtT(rl.tgt)}. ${rl.ambitious ? `That’s ambitious for ${PLAN.length} weeks; around ${fmtT(rl.reach)} is realistic. Your paces build towards it safely.` : 'On track if you keep doing the sessions.'}` : `By race day you could be close to ${fmtT(rl.tgt)}.`}</p>
  <p class="sm" style="margin:8px 0 0">${adj === 1 ? 'This adapts as you complete sessions and tell the app how they felt.' : `Adapted ${adj < 1 ? 'quicker' : 'gentler'} by ${Math.abs(r1((adj - 1) * 100))}% from your runs.`}</p></div>
  <div class="card"><h3>Weekly distance</h3><p class="mute sm" style="margin:4px 0 8px">Pale bar is planned, coral is what you ran.</p><div class="bars">${PLAN.map(w => { const a = weekRuns(w).reduce((x, r) => x + r.km, 0); return `<div class="br ${w.w === ci ? 'cur' : ''}"><span>W${w.w + 1}</span><div class="tr"><i class="pl" style="width:${w.km / maxKm * 100}%"></i><i class="ac" style="width:${Math.min(100, a / maxKm * 100)}%"></i></div><span class="nowrap" style="text-align:right">${r1(a)}/${w.km}</span></div>`; }).join('')}</div></div>
  <div class="card"><h3>This week’s paces</h3><table class="paces"><tbody>
  <tr><td>Easy</td><td>${pr(P.easy)}</td></tr><tr><td>Long run</td><td>${pr(P.long)}</td></tr><tr><td>Half-marathon pace</td><td>${fmtP(P.hm)}</td></tr><tr><td>Tempo</td><td>${fmtP(P.tempo)}</td></tr><tr><td>Intervals</td><td>${fmtP(P.int)}</td></tr></tbody></table>
  <p class="mute sm">Paces move gradually from today’s fitness towards your goal. Easy should feel conversational; treat it as a ceiling, not a target.</p>
  ${(S.coachLog || []).length ? `<details><summary>Plan changes (${S.coachLog.length})</summary><ul class="sm">${S.coachLog.map(c => `<li>${esc(fmtD(pd(c.date)))}: ${esc(c.title)}</li>`).join('')}</ul></details>` : ''}</div>
  <div class="card"><h3>Settings</h3><div class="row" style="margin-top:8px"><button class="ghost small" id="editPlan">Edit my plan</button><button class="ghost small" id="exportBk">Export backup</button><button class="ghost small" id="importBk">Restore backup</button><input type="file" id="bkFile" accept=".json,application/json" hidden></div>
  <label style="display:flex;gap:10px;align-items:center;margin:14px 0 6px"><input type="checkbox" id="fVoice" style="width:22px;min-height:22px" ${S.settings.voice ? 'checked' : ''}> Voice cues during runs</label>
  <label style="display:flex;gap:10px;align-items:center;margin:6px 0"><input type="checkbox" id="fAuto" style="width:22px;min-height:22px" ${S.settings.autoPause ? 'checked' : ''}> Auto-pause when I stop on free runs</label>
  <label style="margin-top:12px">Check-ins</label><select id="fCheck"><option value="3" ${+S.settings.checkEvery === 3 ? 'selected' : ''}>Every 3 runs</option><option value="6" ${+S.settings.checkEvery === 6 ? 'selected' : ''}>Every 6 runs</option><option value="0" ${!+S.settings.checkEvery ? 'selected' : ''}>Off</option></select>
  <div class="row" style="margin-top:8px"><button class="ghost small" id="checkNow">Check in now</button><button class="ghost small" id="resetPace">Reset adapted paces</button><button class="ghost small" id="restart">Restart plan from this week</button></div>
  <p class="mute sm">Everything is stored on this phone only. Export a backup now and then (to Files or iCloud Drive).</p></div>`;
}
const warnHTML = () => (PLANINFO && PLANINFO.warnings.length) ? PLANINFO.warnings.map(w => `<div class="warn">${esc(w)}</div>`).join('') : '';
const SRC = [
  ['Single runs grow gradually: at most 10% (Cautious), 20% (Standard) or 30% (Ambitious) longer than your longest run in the past 30 days', 'Frandsen et al., British Journal of Sports Medicine 2025: 5,205 runners; runs 10–30% longer raised overuse-injury rate by 64%. Standard matches classic plans such as Higdon\u2019s, which add about 1.6 km a week to the long run. Check-ins let you change this any time.', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12421110/'],
  ['Weekly distance builds about 10% a week, never 25% above recent weeks', 'Nielsen et al. 2014: novices who increased by more than 30% a week had more injuries. The strict "10% rule" itself isn\u2019t proven, so recovery weeks and returning to a recent level are allowed.', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6253751/'],
  ['Long run capped at 35–50% of the week (by runs per week) and 150 minutes', 'Daniels\u2019 Running Formula caps long runs at 25–30% of weekly distance and 150 min. That isn\u2019t possible on 3–4 runs a week, so the cap scales with how often you run.', ''],
  ['Threshold work ≤10% and intervals ≤8% of weekly distance per session', 'Daniels\u2019 Running Formula volume limits for threshold (T) and interval (I) training.', ''],
  ['About 80% of your running time is easy', 'Muñoz, Seiler et al. 2014: recreational runners doing ~77% easy running improved their 10K more than those doing lots of moderate running.', 'https://pubmed.ncbi.nlm.nih.gov/23752040/'],
  ['Threshold is the main hard session', 'The half marathon is raced just under lactate threshold (McMillan, Pfitzinger), so tempo and cruise intervals lead, with occasional VO₂ intervals and race-pace blocks near the end.', ''],
  ['Two-week taper, cutting volume 41–60% but keeping some intensity and your usual number of runs', 'Bosquet et al. 2007 meta-analysis of 27 studies (Medicine & Science in Sports & Exercise).', 'https://pubmed.ncbi.nlm.nih.gov/17762369/'],
  ['A lighter week every 3–4 weeks', 'Common to Higdon, Pfitzinger and Daniels plans.', ''],
  ['Beginners: run/walk at first, no VO₂ intervals or race-pace blocks; coming back from a break: three easy weeks first', 'Higdon\u2019s Novice 1 half-marathon plan has no speedwork; returning runners rebuild before adding intensity.', '']
];
const HOW = `<details class="card"><summary>How your plan is built</summary><p class="mute sm">Every plan follows these rules, based on research and on well-known plans. The app checks each week against them.</p><ul class="sm" style="padding-left:18px">${SRC.map(([t, d, u]) => `<li style="margin:8px 0"><b>${t}.</b> <span class="mute">${d}</span>${u ? ` <a href="${u}" target="_blank" rel="noopener">Source</a>` : ''}</li>`).join('')}</ul></details>`;
const TITLES = { week: 'Today', plan: 'Plan', run: 'Run', log: 'History', progress: 'Progress' };
function renderHead() {
  const s = S.settings, race = pd(s.date), days = Math.round((race - today()) / 864e5), i = curIdx(), wk = PLAN[i];
  const a = weekRuns(wk).reduce((x, r) => x + r.km, 0), v = view();
  $('#bibHead').hidden = v !== 'week'; $('#miniHead').hidden = v === 'week';
  $('#mTitle').textContent = TITLES[v] || ''; $('#mDays').textContent = days >= 0 ? `${days} days to go` : '';
  $('#bRace').textContent = s.race || 'Half marathon';
  $('#bDate').textContent = race.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  $('#bDays').innerHTML = Math.max(0, days) + '<small>' + (days > 0 ? 'days to go' : days === 0 ? 'race day!' : 'days since race') + '</small>';
  $('#bWeek').textContent = (i + 1) + '/' + PLAN.length; $('#bKm').textContent = r1(a) + '/' + wk.km;
  $('#bGoal').textContent = fmtT(targetHM()); $('#bGoalL').textContent = s.goalMode === 'time' ? 'goal' : 'predicted';
  $('#bBar').style.width = Math.min(100, a / wk.km * 100) + '%';
}
const VIEWS = ['week', 'plan', 'run', 'log', 'progress'];
const view = () => { const h = location.hash.slice(1); return VIEWS.includes(h) ? h : 'week'; };
function render() { PLAN = buildPlan(); renderHead(); ({ week: renderWeek, plan: renderPlan, run: renderRun, log: renderLog, progress: renderProgress })[view()](); }
function show() { if (!S.settings.onboarded) { onboard(); return; } const v = view(); VIEWS.forEach(x => { $('#v-' + x).hidden = x !== v; }); document.querySelectorAll('.tabbar a').forEach(a => a.setAttribute('aria-current', a.getAttribute('href') === '#' + v ? 'page' : 'false')); render(); window.scrollTo(0, 0); maybeCheckin(); }
window.addEventListener('hashchange', show);

/* ================= onboarding ================= */
let O = null, oStep = 0;
const KMB = [{ l: 'Under 10', v: 6 }, { l: '10–20', v: 15 }, { l: '20–30', v: 25 }, { l: '30+', v: 35 }];
function onboard(edit) { if (!O) { O = JSON.parse(JSON.stringify(S.settings)); O._edit = !!edit; } if (!O.date) O.date = defaultRaceDate(); $('#onb').hidden = false; renderOnb(); }
function seg(name, opts, cur) { return `<div class="seg" role="group">${opts.map(o => `<button type="button" data-seg="${name}" data-v="${esc(o.v)}" aria-pressed="${String(o.v) === String(cur)}">${esc(o.l)}</button>`).join('')}</div>`; }
function withSettings(tmp, fn) { const keep = S.settings; S.settings = tmp; try { return fn(); } finally { S.settings = keep; } }
function onbPreview() { const tmp = { ...O, start: O._edit ? S.settings.start : ymd(monday(today())) }; return withSettings(tmp, () => ({ p: buildPlan(), rl: realism() })); }
function renderOnb() {
  const dots = `<div class="dots">${Array.from({ length: 6 }, (_, i) => `<i class="${i <= oStep ? 'on' : ''}"></i>`).join('')}</div>`;
  const nav = (next = 'Next') => `<div class="onbnav">${oStep ? '<button class="ghost" data-onb="back">Back</button>' : O._edit ? '<button class="ghost" data-onb="cancel">Cancel</button>' : ''}<button data-onb="next">${next}</button></div>`;
  let h = '';
  if (oStep === 0) h = `<h1>${O._edit ? 'Edit your plan' : 'Let’s build your half-marathon plan'}</h1><p class="mute">A few quick questions and you’ll have a plan made for you that adapts as you train.</p>
    <label for="oRace">Race name</label><input id="oRace" value="${esc(O.race)}" placeholder="e.g. Shrewsbury Half">
    <label for="oDate" style="margin-top:12px">Race date</label><input type="date" id="oDate" value="${esc(O.date)}">${nav(O._edit ? 'Next' : 'Get started')}`;
  if (oStep === 1) h = `<h1>Where are you with running?</h1><div class="choice">${Object.entries(LEVEL).map(([k, v]) => `<button type="button" data-level="${k}" aria-pressed="${O.level === k}">${v.label}<small>${{ new: 'Little or no regular running yet. You’ll start with run/walk.', some: 'You can run 5 km but not every week.', regular: 'You run 2+ times most weeks.' }[k]}</small></button>`).join('')}</div>
    <label style="display:flex;gap:10px;align-items:center"><input type="checkbox" id="oRet" style="width:22px;min-height:22px" ${O.returning ? 'checked' : ''}> I’m coming back from a break or a niggle</label><p class="mute sm">If ticked, the plan builds more gently and holds off hard sessions for the first three weeks.</p>${nav()}`;
  if (oStep === 2) h = `<h1>What are you running right now?</h1><p class="mute">Be honest. The plan starts from where you are today, not where you used to be.</p>
    <label>Kilometres per week, lately</label>${seg('weekKm', KMB, KMB.reduce((b, x) => Math.abs(x.v - O.weekKm) < Math.abs(b.v - O.weekKm) ? x : b).v)}
    <label for="oLong">Longest run in the last month (km)</label><input id="oLong" type="number" inputmode="decimal" step="0.5" min="0" value="${esc(O.longKm)}">${nav()}`;
  if (oStep === 3) h = `<h1>Any recent race or timed run?</h1><p class="mute">This sets your paces. A parkrun counts. No time? Choose None and the app will learn from your first few runs.</p>
    <label>Distance</label>${seg('recentDist', [{ l: 'None', v: '' }, { l: '5K', v: '5' }, { l: '10K', v: '10' }, { l: 'Half', v: '21.0975' }], O.recentDist)}
    <div ${O.recentDist ? '' : 'hidden'}><label for="oRt">Time (mm:ss or h:mm:ss)</label><input id="oRt" value="${esc(O.recentT)}" placeholder="27:30"></div>${nav()}`;
  if (oStep === 4) { const { rl } = withSettings({ ...O, goalMode: 'finish' }, () => ({ rl: realism() })), r2_ = onbPreview().rl;
    h = `<h1>What’s your goal?</h1><div class="choice"><button type="button" data-goal="finish" aria-pressed="${O.goalMode === 'finish'}">Finish feeling strong<small>Paces come from your fitness. Predicted around ${fmtT(rl.tgt)} on race day.</small></button><button type="button" data-goal="time" aria-pressed="${O.goalMode === 'time'}">Hit a target time<small>Train towards a specific finish time.</small></button></div>
    <div ${O.goalMode === 'time' ? '' : 'hidden'}><label for="oGoal">Target time (h:mm:ss)</label><input id="oGoal" value="${esc(O.goal)}" placeholder="2:00:00">
    ${O.goalMode === 'time' && parseT(O.goal) > 3000 ? (r2_.ambitious ? `<div class="warn">That’s ambitious. Today you’re around ${fmtT(r2_.cur)}, and about ${fmtT(r2_.reach)} is realistic by race day. You can keep the goal, but your paces will build gradually rather than jump straight to it.</div>` : `<p class="mute sm">Today you’re around ${fmtT(r2_.cur)}, so this is a realistic target.</p>`) : ''}</div>${nav()}`; }
  if (oStep === 5) { const { p, rl } = onbPreview(), peak = Math.max(...p.slice(0, -1).map(w => w.km)), pl = Math.max(...p.map(w => (w.ss.find(x => x.ty === 'l') || { km: 0 }).km));
    h = `<h1>How much time do you have?</h1><label>Runs per week</label>${seg('runs', [3, 4, 5].map(v => ({ l: v, v })), O.runs)}
    <label>Longest weekday run you can fit in</label>${seg('maxMins', [30, 45, 60, 90].map(v => ({ l: v + ' min', v })), O.maxMins)}
    <p class="mute sm" style="margin-top:-6px">Long runs can go over this, so save them for when you have more time.</p>
    <label>How quickly should it build?</label>${seg('style', [{ l: 'Cautious', v: 'cautious' }, { l: 'Standard', v: 'standard' }, { l: 'Ambitious', v: 'ambitious' }], O.style || 'standard')}
    <p class="mute sm" style="margin-top:-6px">${{ cautious: 'Builds slowly: no run more than 10% longer than your longest in the past month. Lowest injury risk.', standard: 'Similar to classic plans like Hal Higdon\u2019s: steady weekly progress. Right for most people.', ambitious: 'Builds faster, for people who recover well. You\u2019ll be asked how it\u2019s going so you can ease off if needed.' }[O.style || 'standard']}</p>
    <div class="card preview"><h3>Your plan</h3><p class="sm" style="margin:6px 0">${p.length} weeks · builds to ≈ ${peak} km a week · longest run ${pl} km · ${O.goalMode === 'time' ? 'goal ' + fmtT(parseT(O.goal)) : 'predicted ' + fmtT(rl.tgt)}</p>${planBars(p, -1)}
    <p class="mute sm">Week 1: ${p[0].ss.map(s => esc(s.n + ' ' + s.km + ' km')).join(', ')}.</p></div>${warnHTML()}${nav(O._edit ? 'Update my plan' : 'Start my plan')}`; }
  $('#onbBody').innerHTML = dots + h; $('#onb').scrollTo(0, 0);
}
function readOnb() {
  const v = id => $(id) ? $(id).value : undefined;
  if (oStep === 0) { O.race = (v('#oRace') || '').trim() || 'Half marathon'; if (v('#oDate')) O.date = v('#oDate'); }
  if (oStep === 1 && $('#oRet')) O.returning = $('#oRet').checked;
  if (oStep === 2 && $('#oLong')) O.longKm = +v('#oLong') || 0;
  if (oStep === 3) O.recentT = O.recentDist ? (v('#oRt') || '').trim() : '';
  if (oStep === 4 && $('#oGoal')) O.goal = v('#oGoal').trim();
}
function onbValid() {
  if (oStep === 0 && !(pd(O.date) > addD(today(), 27))) return 'Pick a race date at least 4 weeks away.';
  if (oStep === 3 && O.recentDist && !(parseT(O.recentT) > 600)) return 'Enter the time for that run, or choose None.';
  if (oStep === 4 && O.goalMode === 'time' && !(parseT(O.goal) > 3000)) return 'Enter a target time like 1:55:00.';
  return '';
}
function finishOnb() {
  const edit = O._edit; delete O._edit;
  const keepStart = edit && S.settings.start;
  if (edit && (O.recentDist !== S.settings.recentDist || O.recentT !== S.settings.recentT)) S.fitAdj = 1; // new race result replaces learned adjustment
  S.settings = { ...S.settings, ...O, onboarded: true, start: keepStart || ymd(monday(today())) };
  if (!keepStart) { S.done = {}; S.ease = {}; S.mods = {}; }
  save(); O = null; oStep = 0; $('#onb').hidden = true; location.hash = '#week'; show(); toast(edit ? 'Plan updated' : 'Your plan is ready');
}

/* ================= check-ins: every few runs, offer to adapt the plan ================= */
const CAPS = [30, 45, 60, 90, 120], STYLES = ['cautious', 'standard', 'ambitious'];
function checkinDue() {
  const s = S.settings, every = +s.checkEvery || 0; if (!every || !PLAN.length) return false;
  const wk = PLAN[curIdx()]; if (/Taper|Race/.test(wk.phase)) return false;
  return S.runs.length - ((S.checkin || {}).runs || 0) >= every && (S.checkin || {}).date !== ymd(today());
}
function checkinOptions() {
  const s = S.settings, opts = { today: today(), ease: S.ease, mods: S.mods, fitAdj: S.fitAdj };
  const nx = curIdx() + 1, now = E.whatIf(s, opts, {}, nx), cap = +s.maxMins || 60, R = +s.runs || 3, si = Math.max(0, STYLES.indexOf(s.style || 'standard'));
  const recent = S.runs.slice().sort((a, b) => (a.date + (a.t || '')).localeCompare(b.date + (b.t || ''))).slice(-(+s.checkEvery || 3));
  const easy = recent.filter(r => r.feel === 'Easy').length, hard = recent.filter(r => r.feel === 'Hard' || r.feel === 'Too hard').length;
  const prevWks = PLAN.slice(Math.max(0, curIdx() - 2), curIdx() + 1), tot = prevWks.reduce((a, w) => a + w.ss.filter(x => !x.skipped).length, 0), dn = prevWks.reduce((a, w) => a + status(w).filter(x => x.done).length, 0);
  const done = tot ? dn / tot : 1;
  const gain = {}, eff = (ch, id) => {
    const r = E.whatIf(s, opts, ch, nx), d = r1(r.peakLong - now.peakLong); gain[id] = d;
    const nxt = r.next && now.next && Math.abs(r.next.km - now.next.km) >= 0.5 ? ` Next week: ${r.next.km} km with a ${r.next.long} km long run (now ${now.next.km} km / ${now.next.long} km).` : '';
    return (d === 0 ? `Longest run stays at ${r.peakLong} km.` : `Longest run ${d > 0 ? 'rises' : 'drops'} to ${r.peakLong} km (${d > 0 ? '+' : ''}${d}), peak week ${r.peakKm} km.`) + nxt; };
  const o = [];
  if (si < 2) o.push({ id: 'faster', score: Math.min(2, easy) + (done > 0.8 ? 1 : 0) - hard * 2, t: 'Build up a bit faster', d: 'Switch to ' + E.STYLE[STYLES[si + 1]].label.toLowerCase() + ' progression. ' + eff({ style: STYLES[si + 1] }, 'faster'), ch: { style: STYLES[si + 1] } });
  if (CAPS.find(c => c > cap)) { const c = CAPS.find(c => c > cap); o.push({ id: 'time', score: 1 + (now.peakLong < 16 ? 2 : 0), t: `I have more time on weekdays (${c} min)`, d: eff({ maxMins: c }, 'time'), ch: { maxMins: c } }); }
  if (R < 5) o.push({ id: 'run', score: (now.peakLong < 16 ? 2 : 0) + (easy ? 1 : 0) + (done > 0.9 ? 1 : 0), t: `I could fit in ${R + 1} runs a week`, d: eff({ runs: R + 1 }, 'run'), ch: { runs: R + 1 } });
  if (si > 0) o.push({ id: 'slower', score: hard * 2 + (done < 0.6 ? 2 : 0), t: 'Ease off a bit', d: 'Next week about 10% lighter, then ' + E.STYLE[STYLES[si - 1]].label.toLowerCase() + ' progression from there. ' + eff({ style: STYLES[si - 1] }, 'slower'), ch: { style: STYLES[si - 1] }, apply: () => { const i = curIdx() + 1; S.ease[i] = Math.min(+S.ease[i] || 1, 0.9); } });
  else o.push({ id: 'lighter', score: hard * 2 + (done < 0.6 ? 2 : 0), t: 'Make next week lighter', d: 'About 15% less next week, then back on plan.', apply: () => { const i = curIdx() + 1; S.ease[i] = Math.min(+S.ease[i] || 1, 0.85); } });
  if (CAPS.find(c => c < cap)) { const c = [...CAPS].reverse().find(c => c < cap); o.push({ id: 'lesstime', score: (done < 0.6 ? 2 : 0), t: `Less time on weekdays than I thought (${c} min)`, d: eff({ maxMins: c }, 'lesstime'), ch: { maxMins: c } }); }
  if (R > 3) o.push({ id: 'fewer', score: (done < 0.5 ? 2 : 0), t: `Drop to ${R - 1} runs a week`, d: eff({ runs: R - 1 }, 'fewer'), ch: { runs: R - 1 } });
  // growth options are ranked by how much they actually help; one that changes nothing is explained, not suggested
  o.forEach(x => { if (['faster', 'time', 'run'].includes(x.id)) { const g = gain[x.id] || 0; x.score += Math.min(4, g); if (g < 0.5 && x.id === 'faster') { x.score -= 4; x.d += ' Your weekday time is what\u2019s holding the plan back, so more time or another run helps more.'; } } });
  o.sort((a, b) => b.score - a.score);
  const summary = recent.length ? `Your last ${recent.length} runs: ${['Easy', 'Just right', 'Hard', 'Too hard'].map(f => [f, recent.filter(r => r.feel === f).length]).filter(x => x[1]).map(x => x[1] + ' felt ' + x[0].toLowerCase()).join(', ') || 'no feel ratings yet'}. You\u2019ve done ${dn} of ${tot} sessions in the last few weeks.` : '';
  return { o, summary, now };
}
let CHECK = null;
function openCheckin() {
  CHECK = checkinOptions(); const { o, summary, now } = CHECK;
  openModal(`<span class="tag">Check-in</span><h3 style="margin:6px 0 4px">How\u2019s the plan fitting your life?</h3><p class="mute sm" style="margin:0 0 4px">${esc(summary)} Right now your longest run peaks at ${now.peakLong} km.</p>
  ${o.slice(0, 4).map((x, i) => `<button class="opt" data-ci="${x.id}">${esc(x.t)}${i === 0 && x.score > 0 ? ' <span class="tag q" style="margin-left:4px">Suggested</span>' : ''}<small>${esc(x.d)}</small></button>`).join('')}
  <button class="opt" data-ci="keep">Keep it as it is<small>Your plan stays the same.</small></button>
  <div class="row" style="margin-top:10px;justify-content:space-between"><button class="small ghost" data-ci="less">Ask me less often</button><button class="small ghost" data-ci="off">Turn check-ins off</button></div>`);
}
function answerCheckin(id) {
  S.checkin = { runs: S.runs.length, date: ymd(today()) };
  if (id === 'less') S.settings.checkEvery = 6; else if (id === 'off') S.settings.checkEvery = 0;
  const x = CHECK && CHECK.o.find(y => y.id === id);
  if (x) { const before = CHECK.now.peakLong; if (x.ch) Object.assign(S.settings, x.ch); if (x.apply) x.apply(); S.coachLog.push({ date: ymd(today()), title: 'Check-in: ' + x.t }); save(); closeModal(); render(); toast(PLANINFO ? `Plan updated. Longest run now peaks at ${PLANINFO.peakLong} km (was ${before}).` : 'Plan updated'); return; }
  save(); closeModal(); render(); toast(id === 'off' ? 'Check-ins turned off. Turn them back on in Progress.' : id === 'less' ? 'I\u2019ll check in every 6 runs' : 'Plan unchanged');
}
function maybeCheckin() { if ($('#modal').hidden && $('#onb').hidden && $('#live').hidden && view() === 'week' && checkinDue()) setTimeout(() => { if ($('#modal').hidden) openCheckin(); }, 600); }

/* ================= modal, toast, sheets ================= */
function openModal(html) { $('#modalBody').innerHTML = html; $('#modal').hidden = false; }
function closeModal() { $('#modal').hidden = true; if (detailMap) { detailMap.remove(); detailMap = null; } }
let toastT = null, undoFn = null;
function toast(t, undo) { undoFn = undo || null; $('#toast').innerHTML = `<span>${esc(t)}</span>${undo ? '<button id="undo">Undo</button>' : ''}`; $('#toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { $('#toast').hidden = true; undoFn = null; }, 5000); }
function manualForm() {
  openModal(`<form id="mf"><h3>Log a run</h3><div class="grid2" style="margin-top:10px">
  <div><label for="mDate">Date</label><input type="date" id="mDate" value="${ymd(today())}"></div>
  <div><label for="mKm">Distance (km)</label><input type="number" inputmode="decimal" step="0.01" min="0" id="mKm" required></div>
  <div><label for="mT">Time (h:mm:ss or mm:ss)</label><input id="mT" placeholder="32:15" required></div>
  <div><label for="mN">Name</label><input id="mN" value="Run"></div>
  <div><label for="mF">How did it feel?</label><select id="mF"><option value="">—</option><option>Easy</option><option>Just right</option><option>Hard</option><option>Too hard</option></select></div></div>
  <div class="row" style="margin-top:14px"><button type="submit">Save run</button><button type="button" class="ghost" id="mClose">Cancel</button></div></form>`);
}
function sessOptions(key) {
  const [w, i] = key.split('-').map(Number), s = PLAN[w].ss[i], st = status(PLAN[w])[i];
  openModal(`<div>${tagHTML(s)}</div><h3 style="margin:6px 0 4px">${esc(s.n)}</h3><p class="mute sm" style="margin:0 0 6px">${esc(s.why || '')}</p>
  ${s.skipped ? '' : `<button class="opt" data-go="${key}">Run it now<small>Start with voice guidance</small></button>`}
  ${s.mod ? `<button class="opt" data-mod="${key}" data-v="">Undo my change<small>Back to the planned session</small></button>` : s.ty !== 'race' ? `<button class="opt" data-mod="${key}" data-v="short">Make it shorter<small>About 30% less, for when you’re short on time</small></button>${s.ty !== 'e' ? `<button class="opt" data-mod="${key}" data-v="easy">Swap for an easy run<small>When you’re tired or something feels off</small></button>` : ''}<button class="opt" data-mod="${key}" data-v="skip">Skip it this week<small>Won’t count as missed</small></button>` : ''}
  ${s.skipped ? '' : `<button class="opt" data-tick="${key}">${st.done ? 'Mark as not done' : 'Mark as done'}<small>${st.done ? '' : 'If you did it without the app'}</small></button>`}
  <button class="opt" id="mClose" style="color:var(--mute)">Close</button>`);
}

/* ================= run detail / post-run summary ================= */
let detailMap = null;
const tiles = () => L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' });
function splitBars(sp) { if (!sp || !sp.length) return ''; const min = Math.min(...sp), max = Math.max(...sp); return `<div class="splitbars">${sp.map((s, i) => `<div class="sb ${s === min && sp.length > 1 ? 'best' : ''}"><span>Km ${i + 1}</span><i style="width:${max === min ? 100 : 55 + 45 * (max - s) / (max - min)}%"></i><span>${fmtP(s)}</span></div>`).join('')}</div>`; }
function coachNote(r) {
  if (r.q) { const x = r.q.pace / r.q.target; return x < 0.97 ? 'You ran the hard parts quicker than target. Great, as long as it felt controlled.' : x > 1.05 ? 'The hard parts were slower than target. That happens on tough days. Tell me how it felt and I’ll adjust.' : 'You nailed the target pace on the hard parts.'; }
  if (r.easy && r.easy.pace < r.easy.fastest * 0.97) return 'That was quicker than easy pace. Slowing down on easy days will make you faster on race day.';
  return r.key ? 'Session complete and ticked off your plan.' : 'Nice work. It’s counted towards your week.';
}
async function openRun(id, fresh) {
  const r = S.runs.find(x => x.id === id); if (!r) return;
  const pts = await trackGet(id), note = fresh ? coachNote(r) : '';
  openModal(`${fresh ? '<span class="tag q">Run saved</span>' : ''}<h3 style="margin-top:6px">${esc(r.name || 'Run')}</h3><div class="mute sm">${esc(pd(r.date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }))}${r.t ? ' · ' + esc(r.t) : ''}</div>
  <div class="statrow"><div><b>${r2(r.km)}</b><span>km</span></div><div><b>${fmtT(r.sec)}</b><span>time</span></div><div><b>${fmtPs(r.sec / r.km)}</b><span>avg /km</span></div></div>
  ${note ? `<p class="sm" style="margin:0 0 8px">${esc(note)}</p>` : ''}
  ${fresh ? `<p class="sm" style="margin:10px 0 4px"><b>How did it feel?</b> Your answer tunes the plan.</p><div class="seg">${['Easy', 'Just right', 'Hard', 'Too hard'].map(f => `<button type="button" data-feel="${f}" data-id="${esc(id)}" aria-pressed="${r.feel === f}">${f}</button>`).join('')}</div>` : r.feel ? `<p class="mute sm">Felt: ${esc(r.feel)}</p>` : ''}
  ${pts && pts.length > 1 ? '<div class="routemap" id="dMap"></div>' : ''}
  ${r.q ? `<p class="sm"><b>Hard efforts:</b> ${fmtP(r.q.pace)} vs target ${fmtP(r.q.target)}</p>` : ''}
  ${splitBars(r.splits)}
  <div class="row" style="margin-top:14px">${pts && pts.length > 1 ? '<button class="ghost small" id="dGpx">Export GPX</button>' : ''}<button class="ghost small" data-del="${esc(r.id)}">Delete</button><button id="mClose">${fresh ? 'Done' : 'Close'}</button></div>`);
  $('#modalBody').dataset.run = id;
  if (pts && pts.length > 1 && window.L) {
    detailMap = L.map('dMap', { zoomControl: false }); tiles().addTo(detailMap);
    const line = L.polyline(pts.map(p => [p[0], p[1]]), { color: '#ff5a36', weight: 5 }).addTo(detailMap);
    L.circleMarker([pts[0][0], pts[0][1]], { radius: 6, color: '#fff', fillColor: '#0f8a5f', fillOpacity: 1 }).addTo(detailMap);
    L.circleMarker([pts[pts.length - 1][0], pts[pts.length - 1][1]], { radius: 6, color: '#fff', fillColor: '#1f45ff', fillOpacity: 1 }).addTo(detailMap);
    setTimeout(() => { if (detailMap) { detailMap.invalidateSize(); detailMap.fitBounds(line.getBounds(), { padding: [20, 20] }); } }, 60);
  }
}

/* ================= files ================= */
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }
const toGPX = (r, pts) => `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Run Coach" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${esc(r.name)}</name><type>running</type><trkseg>\n` + pts.map(p => `<trkpt lat="${p[0]}" lon="${p[1]}"><time>${new Date(p[2]).toISOString()}</time></trkpt>`).join('\n') + '\n</trkseg></trk></gpx>';
function splitsOf(pts) { const out = []; let d = 0, lastT = pts[0][2]; for (let i = 1; i < pts.length; i++) { d += hav(pts[i - 1], pts[i]); if (d >= 1000 * (out.length + 1)) { out.push((pts[i][2] - lastT) / 1000); lastT = pts[i][2]; } } return out; }
async function readGPX(file) {
  const xml = new DOMParser().parseFromString(await file.text(), 'application/xml');
  const pts = [...xml.getElementsByTagName('trkpt')].map(p => [+p.getAttribute('lat'), +p.getAttribute('lon'), +new Date(p.getElementsByTagName('time')[0]?.textContent)]);
  if (pts.length < 2) return null; let m = 0; for (let i = 1; i < pts.length; i++) m += hav(pts[i - 1], pts[i]);
  const t0 = pts[0][2], t1 = pts[pts.length - 1][2], ok = isFinite(t0) && isFinite(t1);
  const name = xml.getElementsByTagName('name')[0]?.textContent || file.name.replace(/\.gpx$/i, '');
  return { run: { id: 'gpx-' + (ok ? t0 : Date.now()), date: ok ? ymd(new Date(t0)) : ymd(today()), t: ok ? new Date(t0).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '', km: r2(m / 1000), sec: ok ? (t1 - t0) / 1000 : 0, name, src: 'GPX import', splits: ok ? splitsOf(pts) : [] }, pts };
}

/* ================= live GPS tracking ================= */
const PKEY = 'runcoach-pending';
let REC = null, watchId = null, liveMap = null, liveLine = null, liveDot = null, wakeLock = null, timerIv = null;
const pendingRun = () => { try { return JSON.parse(localStorage.getItem(PKEY)); } catch (e) { return null; } };
function savePending() { if (!REC || !REC.started) return; try { localStorage.setItem(PKEY, JSON.stringify({ ...REC, gate: 0, elapsed: elapsedMs() })); } catch (e) {} }
const clearPending = () => { try { localStorage.removeItem(PKEY); } catch (e) {} };
const elapsedMs = () => REC ? REC.elapsedBase + (REC.paused || !REC.started ? 0 : Date.now() - REC.resumeAt) : 0;
function say(t) { if (!S.settings.voice || !('speechSynthesis' in window) || !t) return; try { const u = new SpeechSynthesisUtterance(t); u.lang = 'en-GB'; u.rate = 1.02; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) {} }
const buzz = () => { try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) {} };
function paceWords(s) { if (!isFinite(s) || s <= 0) return ''; const m = Math.floor(s / 60), x = Math.round(s % 60) % 60; return x ? `${m} ${x < 10 ? 'oh ' + x : x}` : `${m} flat`; }
async function keepAwake() { try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && REC) keepAwake(); if (document.visibilityState === 'hidden') savePending(); });
function flatten(steps) { const o = []; steps.forEach(x => { if (x.rep) { for (let i = 1; i <= x.rep; i++) { o.push({ t: x.offLabel ? `Run ${i} of ${x.rep}` : `Rep ${i} of ${x.rep}`, d: x.on, p: x.p, fast: !x.offLabel && !Array.isArray(x.p) }); if (x.off) o.push({ t: x.offLabel ? `Walk ${i} of ${x.rep}` : `Recovery ${i} of ${x.rep}`, d: x.off, p: x.offP || null, walk: !!x.offLabel }); } } else o.push({ t: x.t, d: Math.round(x.d), p: x.p }); }); let acc = 0; o.forEach(s => { s.at = acc; acc += s.d; }); return o; }

function startRun(key, resume) {
  if (!('geolocation' in navigator)) { toast('This browser can’t use GPS. Open the app in Safari.'); return; }
  say(' '); // unlocks speech on iOS from this tap
  if (resume) { REC = resume; REC.paused = true; REC.started = true; REC.elapsedBase = resume.elapsed || resume.elapsedBase; }
  else {
    let steps = null, name = 'Free run';
    if (key) { const [w, j] = key.split('-').map(Number); const s = PLAN[w]?.ss[j]; if (s) { steps = flatten(s.steps); name = s.n; } }
    REC = { key: key || '', name, steps, stepIdx: -1, stepDist: {}, pts: [], dist: 0, elapsedBase: 0, resumeAt: 0, paused: false, started: false, splits: [], lastSplitMs: 0, startedAt: 0, goodFixes: 0, nudgeAt: 0, offSince: 0 };
  }
  $('#live').hidden = false; $('#live').classList.toggle('paused', !!REC.paused); $('#lSkip').hidden = !REC.steps; $('#lPause').textContent = REC.paused ? 'Resume' : 'Pause';
  keepAwake();
  if (window.L && !liveMap) { liveMap = L.map('liveMap', { zoomControl: false, attributionControl: false }); tiles().addTo(liveMap); liveMap.setView([52.7077, -2.7541], 15); }
  if (liveMap) { setTimeout(() => liveMap.invalidateSize(), 50); if (liveLine) liveLine.remove(); liveLine = L.polyline(REC.pts.map(p => [p[0], p[1]]), { color: '#ff5a36', weight: 5 }).addTo(liveMap); }
  watchId = navigator.geolocation.watchPosition(onPos, onPosErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  clearInterval(timerIv); timerIv = setInterval(tickLive, 500); tickLive();
  if (!REC.started) countdownGate(); else say('Run restored. Tap resume when you’re ready.');
}
/* wait for a GPS lock (or let the runner go anyway), then 3-2-1 */
function countdownGate() {
  const c = $('#countdown'); c.hidden = false;
  c.innerHTML = `<div>GPS<small>Finding your location. Stand still in the open for a few seconds.</small><button id="goAnyway">Start anyway</button><br><button id="cancelRun" style="background:transparent;color:#fff">Cancel</button></div>`;
  REC.gate = setInterval(() => { if (REC && REC.goodFixes >= 2) go321(); }, 400);
}
function go321() {
  const c = $('#countdown'); if (!REC || REC.started || REC.counting) return; REC.counting = true; clearInterval(REC.gate);
  let n = 3; const step = () => { if (!REC) return; if (n === 0) { c.hidden = true; REC.started = true; REC.startedAt = Date.now(); REC.resumeAt = Date.now(); say(REC.steps ? 'Go! ' + REC.steps[0].t : 'Go!'); REC.stepIdx = 0; tickLive(); return; } c.innerHTML = `<div>${n}<small>${n === 3 ? 'Get ready' : ''}</small></div>`; say(String(n)); n--; setTimeout(step, 1000); };
  step();
}
function onPosErr(e) { $('#gpsState').textContent = e.code === 1 ? 'Location is blocked. Allow it in Settings › Privacy › Location Services › Safari Websites.' : 'Waiting for GPS signal…'; }
const r6 = n => Math.round(n * 1e6) / 1e6;
function onPos(pos) {
  if (!REC) return;
  const { latitude: la, longitude: lo, accuracy: acc } = pos.coords, t = pos.timestamp || Date.now();
  $('#gpsState').textContent = acc <= 25 ? `GPS good (±${Math.round(acc)} m)` : `GPS weak (±${Math.round(acc)} m)…`;
  if (acc <= 25) REC.goodFixes++;
  if (liveMap) { const ll = [la, lo]; if (!liveDot) liveDot = L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#1f45ff', fillOpacity: 1 }).addTo(liveMap); else liveDot.setLatLng(ll); liveMap.panTo(ll, { animate: false }); }
  if (!REC.started || acc > 30) return;
  const p = [r6(la), r6(lo), t], last = REC.pts[REC.pts.length - 1];
  if (REC.paused) { if (REC.auto && REC.autoAt && hav(REC.autoAt, p) > 10) togglePause(true); else return; } // auto-resume once you move off
  if (last && !last.gap) {
    const d = hav(last, p), dt = (t - last[2]) / 1000;
    if (dt <= 0) return;
    if (d < 4) { if (S.settings.autoPause && !REC.steps && dt > 10) { REC.auto = true; REC.autoAt = last; togglePause(true); } return; }
    if (d / dt > 9) return; // impossible speed: a GPS jump
    REC.dist += d;
    if (REC.steps && REC.stepIdx >= 0 && REC.stepIdx < REC.steps.length) REC.stepDist[REC.stepIdx] = (REC.stepDist[REC.stepIdx] || 0) + d;
  }
  REC.pts.push(p); liveLine && liveLine.addLatLng([p[0], p[1]]);
  const km = Math.floor(REC.dist / 1000);
  if (km > REC.splits.length) { const nowMs = elapsedMs(), sp = (nowMs - REC.lastSplitMs) / 1000; REC.splits.push(sp); REC.lastSplitMs = nowMs; say(`${km} kilometre${km > 1 ? 's' : ''}. Split ${paceWords(sp)}. Average ${paceWords(nowMs / 1000 / (REC.dist / 1000))}.`); buzz(); }
  if (REC.pts.length % 10 === 0) savePending();
}
function curPace() {
  const pts = REC.pts, n = pts.length; if (n < 2) return 0;
  const tEnd = pts[n - 1][2]; let d = 0, i = n - 1;
  while (i > 0 && tEnd - pts[i - 1][2] <= 30000 && !pts[i - 1].gap) { d += hav(pts[i - 1], pts[i]); i--; }
  const dt = (tEnd - pts[i][2]) / 1000; return d > 20 && dt > 5 ? dt / (d / 1000) : 0;
}
function tickLive() {
  if (!REC) return;
  const s = elapsedMs() / 1000, km = REC.dist / 1000, cp = REC.started ? curPace() : 0;
  $('#lDist').textContent = km.toFixed(2); $('#lTime').textContent = fmtT(s);
  $('#lPace').textContent = REC.paused ? (REC.auto ? 'Auto-paused' : 'Paused') : fmtPs(cp);
  $('#lAvg').textContent = km > 0.05 ? fmtPs(s / km) : '–';
  let target = null, st = null;
  if (REC.steps) {
    let i = REC.steps.findIndex(x => s >= x.at && s < x.at + x.d); if (i < 0) i = REC.steps.length;
    if (REC.started && i !== REC.stepIdx) {
      REC.stepIdx = i; REC.offSince = 0;
      if (i < REC.steps.length) { const x = REC.steps[i]; say(`${x.t}. ${x.fast ? 'Go!' : ''} ${x.p ? 'Target ' + (Array.isArray(x.p) ? paceWords(x.p[0]) + ' to ' + paceWords(x.p[1]) : paceWords(x.p)) + ' per k.' : x.walk ? 'Walk.' : 'Easy jog.'}`); buzz(); }
      else say('Session complete. Cool down, or hold finish to save.');
    }
    const el = $('#lStep');
    if (i < REC.steps.length) { st = REC.steps[i]; target = st.p; el.hidden = false; el.innerHTML = `<b>${fmtT(st.at + st.d - s)}</b>${esc(st.t)}<br><span style="font-weight:400;opacity:.85">${st.p ? 'Target ' + esc(pr(st.p)) : st.walk ? 'Walk' : 'Easy jog'}${REC.steps[i + 1] ? ' · then ' + esc(REC.steps[i + 1].t) : ''}</span>`; }
    else { el.hidden = false; el.textContent = 'Session complete. Cool down, or hold Finish to save.'; }
  }
  // pace band and gentle voice nudges when you drift off target
  const band = $('#paceBand');
  if (target && cp && !REC.paused) {
    const lo = Array.isArray(target) ? target[0] : target * 0.97, hi = Array.isArray(target) ? target[1] : target * 1.03;
    const off = cp < lo ? (cp - lo) / lo : cp > hi ? (cp - hi) / hi : 0; // negative = too fast
    band.hidden = false; $('#paceDot').style.left = clamp(50 - off * 400, 4, 96) + '%';
    if (Math.abs(off) > 0.04) { REC.offSince = REC.offSince || Date.now(); if (Date.now() - REC.offSince > 20000 && Date.now() - REC.nudgeAt > 60000 && s - st.at > 30) { say(off < 0 ? 'A little quick. Ease off to target.' : 'Bit slow. Pick it up if you can.'); REC.nudgeAt = Date.now(); } } else REC.offSince = 0;
  } else band.hidden = true;
}
function togglePause(auto) {
  if (!REC || !REC.started) return;
  if (REC.paused) { REC.paused = false; REC.auto = false; REC.resumeAt = Date.now(); const l = REC.pts[REC.pts.length - 1]; if (l) l.gap = true; say(auto ? 'Moving again' : 'Resumed'); }
  else { REC.elapsedBase = elapsedMs(); REC.paused = true; if (auto !== true) REC.auto = false; say(auto === true ? 'Auto paused' : 'Paused'); }
  $('#lPause').textContent = REC.paused ? 'Resume' : 'Pause'; $('#live').classList.toggle('paused', REC.paused); savePending(); tickLive();
}
function skipStep() { if (!REC || !REC.steps) return; const s = elapsedMs() / 1000, i = REC.steps.findIndex(x => s >= x.at && s < x.at + x.d); if (i < 0) return; const shift = REC.steps[i].at + REC.steps[i].d - s; REC.steps[i].d -= shift; for (let k = i + 1; k < REC.steps.length; k++) REC.steps[k].at -= shift; tickLive(); }
function cancelRun() { if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null; clearInterval(timerIv); if (REC) clearInterval(REC.gate); REC = null; $('#countdown').hidden = true; $('#live').hidden = true; try { wakeLock && wakeLock.release(); } catch (e) {} }
function sessionStats(rec) {
  if (!rec.steps || !rec.stepDist) return {};
  let qT = 0, qD = 0, qTarget = 0, eT = 0, eD = 0, eMax = 0;
  rec.steps.forEach((st, i) => { const d = rec.stepDist[i] || 0; if (d < 50 || !st.p) return; if (!Array.isArray(st.p) && st.d >= 60) { qT += st.d; qD += d; qTarget += st.p * st.d; } else if (Array.isArray(st.p)) { eT += st.d; eD += d; eMax += st.p[0] * st.d; } });
  const out = {}; if (qD > 200) out.q = { pace: qT / (qD / 1000), target: qTarget / qT }; if (eD > 500) out.easy = { pace: eT / (eD / 1000), fastest: eMax / eT }; return out;
}
async function finishRun(rec = REC) {
  const ms = rec === REC ? elapsedMs() : rec.elapsed; cancelRun(); $('#toast').hidden = true; if (liveDot) { liveDot.remove(); liveDot = null; }
  if (!rec || rec.dist < 50) { clearPending(); toast('Run under 50 m, so it wasn’t saved'); render(); return; }
  const id = 'gps-' + rec.startedAt, st = new Date(rec.startedAt);
  const run = { id, date: ymd(st), t: st.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), km: r2(rec.dist / 1000), sec: ms / 1000, name: rec.name, src: 'GPS', splits: rec.splits, key: rec.key, ...sessionStats(rec) };
  await trackPut(id, rec.pts.map(p => [p[0], p[1], p[2]]));
  S.runs.push(run); if (rec.key) S.done[rec.key] = true; save(); clearPending();
  say(`Run saved. ${r2(run.km)} kilometres.`);
  location.hash = '#week'; render(); openRun(id, true);
}
/* hold-to-finish, so a pocket tap can't end your run */
let holdT = null;
const stopBtn = $('#lStop');
stopBtn.addEventListener('pointerdown', e => { e.preventDefault(); stopBtn.classList.add('holding'); holdT = setTimeout(() => { holdT = null; stopBtn.classList.remove('holding'); if (REC && REC.started) finishRun(); else cancelRun(); }, 1000); });
['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => stopBtn.addEventListener(ev, () => { if (holdT) { clearTimeout(holdT); holdT = null; toast('Hold the button for a second to finish'); } stopBtn.classList.remove('holding'); }));
stopBtn.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && REC && REC.started) { e.preventDefault(); finishRun(); } });

/* ================= events ================= */
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b || b.id === 'lStop') return;
  const d = b.dataset;
  if (d.tick) { const k = d.tick, [w, i] = k.split('-').map(Number), st = status(PLAN[w])[i], prev = S.done[k]; if (st.done) { if (st.run) S.done[k] = 'skip'; else delete S.done[k]; } else S.done[k] = true; save(); closeModal(); render(); toast(st.done ? 'Marked as not done' : 'Marked as done', () => { if (prev === undefined) delete S.done[k]; else S.done[k] = prev; save(); render(); }); }
  else if (d.go) { closeModal(); location.hash = '#run'; setTimeout(() => { const sel = $('#rSess'); if (sel) { sel.value = d.go; showSessDetail(); } }, 0); }
  else if (d.opts) sessOptions(d.opts);
  else if (d.mod !== undefined) { const k = d.mod, prev = S.mods[k]; if (d.v) S.mods[k] = d.v; else delete S.mods[k]; save(); closeModal(); render(); toast(d.v === 'skip' ? 'Skipped' : d.v ? 'Session changed' : 'Back to the plan', () => { if (prev) S.mods[k] = prev; else delete S.mods[k]; save(); render(); }); }
  else if (d.accept || d.dismiss) { const id = d.accept || d.dismiss, c = coach().find(x => x.id === id); S.seen[id] = true; if (d.accept && c && c.apply) { c.apply(); S.coachLog.push({ date: ymd(today()), title: c.title }); toast('Plan updated'); } save(); render(); }
  else if (d.feel) { const r = S.runs.find(x => x.id === d.id); if (r) { r.feel = d.feel; save(); } document.querySelectorAll('[data-feel]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); render(); }
  else if (d.ci) answerCheckin(d.ci);
  else if (d.open) openRun(d.open);
  else if (d.del) { const id = d.del, r = S.runs.find(x => x.id === id), pts = await trackGet(id); S.runs = S.runs.filter(x => x.id !== id); save(); closeModal(); render(); toast('Run deleted', async () => { S.runs.push(r); if (pts) await trackPut(id, pts); save(); render(); }); setTimeout(() => { if (!S.runs.some(x => x.id === id)) trackDel(id); }, 5500); }
  else if (d.onb) { if (d.onb === 'cancel') { O = null; oStep = 0; $('#onb').hidden = true; return; } readOnb(); if (d.onb === 'back') { oStep--; renderOnb(); return; } const err = onbValid(); if (err) { toast(err); return; } if (oStep === 5) finishOnb(); else { oStep++; renderOnb(); } }
  else if (d.level) { O.level = d.level; document.querySelectorAll('[data-level]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); }
  else if (d.goal) { readOnb(); O.goalMode = d.goal; renderOnb(); }
  else if (d.seg) { readOnb(); O[d.seg] = (d.seg === 'recentDist' || d.seg === 'style') ? d.v : +d.v; renderOnb(); }
  else switch (b.id) {
    case 'startRun': startRun($('#rSess').value); break;
    case 'goAnyway': go321(); break;
    case 'cancelRun': cancelRun(); break;
    case 'resumeRun': startRun(null, pendingRun()); break;
    case 'savePending': finishRun(pendingRun()); break;
    case 'dropPending': clearPending(); render(); break;
    case 'lPause': togglePause(); break;
    case 'lSkip': skipStep(); break;
    case 'mClose': closeModal(); maybeCheckin(); break;
    case 'undo': if (undoFn) { const f = undoFn; undoFn = null; $('#toast').hidden = true; f(); } break;
    case 'addManual': manualForm(); break;
    case 'gpxBtn': $('#gpx').click(); break;
    case 'dGpx': { const id = $('#modalBody').dataset.run, r = S.runs.find(x => x.id === id), pts = await trackGet(id); if (r && pts) download((r.name || 'run').replace(/[^\w -]/g, '') + ' ' + r.date + '.gpx', toGPX(r, pts), 'application/gpx+xml'); break; }
    case 'editPlan': oStep = 0; O = null; onboard(true); break;
    case 'restart': S.settings.start = ymd(monday(today())); S.done = {}; S.ease = {}; S.mods = {}; save(); render(); toast('Plan restarted from this week'); break;
    case 'checkNow': openCheckin(); break;
    case 'resetPace': S.fitAdj = 1; save(); render(); toast('Paces reset'); break;
    case 'exportBk': { const tracks = await trackAll(); download('run-coach-backup-' + ymd(today()) + '.json', JSON.stringify({ app: 'run-coach', v: 2, state: S, tracks }), 'application/json'); toast('Backup exported'); break; }
    case 'importBk': $('#bkFile').click(); break;
  }
});
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('change', async e => {
  const id = e.target.id;
  if (id === 'rSess') showSessDetail();
  if (id === 'fVoice') { S.settings.voice = e.target.checked; save(); }
  if (id === 'fAuto') { S.settings.autoPause = e.target.checked; save(); }
  if (id === 'fCheck') { S.settings.checkEvery = +e.target.value; save(); }
  if (id === 'gpx') { let n = 0; for (const f of e.target.files) { try { const g = await readGPX(f); if (g && !S.runs.some(r => r.id === g.run.id)) { S.runs.push(g.run); await trackPut(g.run.id, g.pts); n++; } } catch (x) {} } save(); render(); toast(n ? `Imported ${n} run${n === 1 ? '' : 's'}` : 'Nothing new imported'); }
  if (id === 'bkFile') { const f = e.target.files[0]; if (!f) return; try { const dd = JSON.parse(await f.text()); if (dd.app !== 'run-coach' || !dd.state) throw 0; localStorage.setItem(KEY, JSON.stringify(dd.state)); load(); for (const [k, v] of Object.entries(dd.tracks || {})) await trackPut(k, v); save(); render(); toast('Backup restored'); } catch (x) { toast('That file isn’t a Run Coach backup'); } }
});
document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'mf') { const km = +$('#mKm').value, sec = parseT($('#mT').value); if (!(km > 0 && sec > 0)) { toast('Enter a distance and a time'); return; } S.runs.push({ id: 'm-' + Date.now(), date: $('#mDate').value || ymd(today()), km: r2(km), sec, name: $('#mN').value || 'Run', src: 'Manual', feel: $('#mF').value || undefined }); save(); closeModal(); render(); toast('Run logged'); }
});
window.addEventListener('beforeunload', savePending);

/* ================= boot ================= */
load();
if (!location.hash) location.hash = pendingRun() ? '#run' : '#week';
show();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
