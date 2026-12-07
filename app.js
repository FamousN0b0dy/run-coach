'use strict';
/* Run Coach — half-marathon plan + GPS run tracker. All data stays on your phone. */
(() => {
/* ---------- helpers ---------- */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const pd = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const addD = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const monday = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); return addD(x, -((x.getDay() + 6) % 7)); };
const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
const fmtT = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? h + ':' + pad(m) + ':' + pad(x) : m + ':' + pad(x); };
const fmtP = s => (!isFinite(s) || s <= 0) ? '–' : Math.floor(s / 60) + ':' + pad(Math.round(s % 60) % 60) + '/km';
const parseT = str => { const p = String(str).trim().split(':').map(Number); if (!str || p.some(isNaN)) return 0; return p.reduce((a, b) => a * 60 + b, 0); };
const r1 = n => Math.round(n * 10) / 10;
const r2 = n => Math.round(n * 100) / 100;
const fmtD = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const HM = 21.0975;
const hav = (a, b) => { const R = 6371000, t = x => x * Math.PI / 180, dl = t(b[0] - a[0]), dn = t(b[1] - a[1]); const h = Math.sin(dl / 2) ** 2 + Math.cos(t(a[0])) * Math.cos(t(b[0])) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }; // metres

/* ---------- storage: settings/runs in localStorage, GPS tracks in IndexedDB ---------- */
const KEY = 'runcoach-v1';
const DEF = { settings: { race: 'Half marathon', date: '2027-03-21', goal: '2:00:00', recentKm: '', recentT: '', runs: 3, weekKm: 10, longKm: 6, start: '', voice: true }, runs: [], done: {}, ease: {}, paceAdj: 1, seen: {}, coachLog: [] };
let S = JSON.parse(JSON.stringify(DEF));
function load() { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v) { S = { ...S, ...v, settings: { ...DEF.settings, ...(v.settings || {}) } }; } } catch (e) {} }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { alertBox('Couldn’t save — your phone storage may be full. Export a backup from Setup.'); } }

let idbP = null;
function idb() {
  if (!idbP) idbP = new Promise((res, rej) => { const r = indexedDB.open('runcoach', 1); r.onupgradeneeded = () => r.result.createObjectStore('tracks'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  return idbP;
}
async function trackPut(id, pts) { try { const db = await idb(); await new Promise((res, rej) => { const tx = db.transaction('tracks', 'readwrite'); tx.objectStore('tracks').put(pts, id); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); } catch (e) {} }
async function trackGet(id) { try { const db = await idb(); return await new Promise(res => { const q = db.transaction('tracks').objectStore('tracks').get(id); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch (e) { return null; } }
async function trackDel(id) { try { const db = await idb(); db.transaction('tracks', 'readwrite').objectStore('tracks').delete(id); } catch (e) {} }
async function trackAll() { try { const db = await idb(); return await new Promise(res => { const out = {}; const c = db.transaction('tracks').objectStore('tracks').openCursor(); c.onsuccess = () => { const cur = c.result; if (cur) { out[cur.key] = cur.value; cur.continue(); } else res(out); }; c.onerror = () => res(out); }); } catch (e) { return {}; } }
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* ---------- paces ---------- */
function predFrom(km, t) { if (!(km >= 1 && t > 0)) return 0; return t * Math.pow(HM / km, 1.06); }
function goalSec() { const s = S.settings; const g = parseT(s.goal); if (g > 3000) return g; return predFrom(+s.recentKm, parseT(s.recentT)) || 7200; }
function paces() { const p = goalSec() / HM * (+S.paceAdj || 1); return { hm: p, easy: [p * 1.18, p * 1.30], long: [p * 1.12, p * 1.24], tempo: p * 0.96, int: p * 0.91, str: p * 0.85 }; }
const pr = a => Array.isArray(a) ? fmtP(a[0]).replace('/km', '') + '–' + fmtP(a[1]) : fmtP(a);

/* ---------- plan generator ---------- */
function stepsSec(st) { return st.reduce((a, x) => a + (x.rep ? x.rep * (x.on + x.off) : x.d), 0); }
function buildPlan() {
  const s = S.settings, race = pd(s.date);
  if (!s.start) { s.start = ymd(monday(today())); save(); }
  const st = pd(s.start);
  const N = Math.max(4, Math.min(30, Math.ceil((monday(race) - st) / 864e5 / 7) + 1));
  const R = Math.max(3, Math.min(5, +s.runs || 3)), k0 = Math.max(8, +s.weekKm || 10), l0 = Math.max(4, +s.longKm || 6);
  const peakIdx = Math.max(0, N - 3);
  const peak = Math.max(k0, Math.min({ 3: 34, 4: 42, 5: 50 }[R], k0 * Math.pow(1.1, peakIdx)));
  const P = paces(), weeks = [];
  for (let w = 0; w < N; w++) {
    const taper = w >= N - 2, raceWk = w === N - 1, cut = !taper && w > 0 && (w + 1) % 4 === 0 && w < peakIdx;
    const f = peakIdx ? Math.min(1, (cut ? w - 1 : w) / peakIdx) : 1;
    let km = k0 + (peak - k0) * f, long = l0 + (19 - l0) * Math.pow(f, .9);
    if (cut) { km *= .75; long *= .8; }
    if (w === N - 2) { km = peak * .7; long = 13; }
    if (raceWk) km = peak * .5;
    const ease = +S.ease[w] || 1; km *= ease; long = Math.min(long * ease, 21);
    const phase = raceWk ? 'Race week' : taper ? 'Taper' : cut ? 'Cutback' : w >= N - 7 ? 'Race-specific' : w < N * 0.35 ? 'Base' : 'Build';
    const ss = [];
    const wu = [{ t: 'Warm-up jog', d: 600, p: P.easy }], cd = [{ t: 'Cool-down jog', d: 420, p: P.easy }];
    const q = w >= N - 7 && !taper ? (w % 2 ? 'hmp' : 'tempo') : (w % 2 ? 'int' : 'tempo');
    let qs;
    if (raceWk) qs = { n: 'Shakeout + pickups', ty: 'q', steps: [...wu, { t: '4 × 1 min at half-marathon pace', rep: 4, on: 60, off: 90, p: P.hm }, ...cd] };
    else if (cut) qs = { n: 'Fartlek', ty: 'q', steps: [...wu, { t: '6 × 1 min brisk, 1 min easy', rep: 6, on: 60, off: 60, p: P.tempo }, ...cd] };
    else if (taper) qs = { n: 'Tempo sharpener', ty: 'q', steps: [...wu, { t: '12 min tempo', d: 720, p: P.tempo }, ...cd] };
    else if (q === 'tempo') { const m = Math.min(30, 14 + 2 * Math.floor(w / 2)); qs = { n: m > 20 ? 'Tempo run' : 'Steady tempo', ty: 'q', steps: [...wu, m > 20 ? { t: `2 × ${Math.round(m / 2)} min tempo, 2 min jog`, rep: 2, on: Math.round(m / 2) * 60, off: 120, p: P.tempo } : { t: `${m} min tempo`, d: m * 60, p: P.tempo }, ...cd] }; }
    else if (q === 'int') { const n = Math.min(7, 4 + Math.floor(w / 3)), on = w > 6 ? 240 : 180; qs = { n: 'Intervals', ty: 'q', steps: [...wu, { t: `${n} × ${on / 60} min fast, 90 s jog`, rep: n, on, off: 90, p: P.int }, ...cd] }; }
    else { const n = Math.min(4, 2 + Math.floor((w - (N - 7)) / 2)), m = Math.min(20, 12 + 2 * Math.floor(w / 4)); qs = { n: 'Race-pace blocks', ty: 'q', steps: [...wu, { t: `${n} × ${m} min at half-marathon pace, 3 min jog`, rep: n, on: m * 60, off: 180, p: P.hm }, ...cd] }; }
    qs.km = r1(stepsSec(qs.steps) / (P.hm * 1.08));
    if (raceWk) ss.push({ n: 'Race day — ' + s.race, ty: 'race', km: HM, steps: [{ t: 'Start steady, settle into goal pace by 3 km', d: goalSec(), p: P.hm }] });
    else ss.push({ n: 'Long run', ty: 'l', km: r1(long), steps: w >= N - 6 && !taper && !cut ? [{ t: `Easy ${r1(long - 4)} km`, d: (long - 4) * P.long[1], p: P.long }, { t: 'Last 4 km at half-marathon pace', d: 4 * P.hm, p: P.hm }] : [{ t: `${r1(long)} km easy and conversational`, d: long * (P.long[0] + P.long[1]) / 2, p: P.long }] });
    ss.push(qs);
    if (R >= 5 && !taper) { const m = 20 + Math.min(15, w); const pg = { n: 'Progression run', ty: 'q', steps: [{ t: `${m} min easy`, d: m * 60, p: P.easy }, { t: '10 min steady, finishing near tempo', d: 600, p: P.tempo }] }; pg.km = r1(stepsSec(pg.steps) / P.easy[0]); ss.push(pg); }
    const used = ss.reduce((a, b) => a + (b.ty === 'race' ? 0 : b.km), 0), left = Math.max(0, R - ss.length);
    for (let i = 0; i < left; i++) {
      const e = raceWk ? 3 : Math.max(3, r1((km - used) / left)); const strides = i === left - 1 && !raceWk;
      ss.push({ n: strides ? 'Easy + strides' : 'Easy run', ty: 'e', km: e, steps: [{ t: `${e} km easy`, d: e * (P.easy[0] + P.easy[1]) / 2, p: P.easy }, ...(strides ? [{ t: '6 × 20 s strides, walk back', rep: 6, on: 20, off: 60, p: P.str }] : [])] });
    }
    weeks.push({ w, start: addD(st, w * 7), phase, km: r1(ss.reduce((a, b) => a + b.km, 0)), ss });
  }
  return weeks;
}

/* ---------- match runs to sessions ---------- */
function weekRuns(wk) { const a = +wk.start, b = +addD(wk.start, 7); return S.runs.filter(r => { const t = +pd(r.date); return t >= a && t < b; }); }
function status(wk) {
  const out = wk.ss.map(() => null), pool = weekRuns(wk).slice();
  // runs started from a specific session claim it first
  pool.slice().forEach(r => { if (r.key && r.key.startsWith(wk.w + '-')) { const i = +r.key.split('-')[1]; if (wk.ss[i] && !out[i]) { out[i] = r; pool.splice(pool.indexOf(r), 1); } } });
  pool.sort((x, y) => y.km - x.km);
  wk.ss.map((s, i) => i).sort((i, j) => wk.ss[j].km - wk.ss[i].km).forEach(i => {
    if (out[i] || S.done[wk.w + '-' + i] === 'skip') return;
    const j = pool.findIndex(r => r.km >= wk.ss[i].km * 0.6); if (j >= 0) { out[i] = pool[j]; pool.splice(j, 1); }
  });
  return wk.ss.map((s, i) => { const v = S.done[wk.w + '-' + i]; return { run: out[i], done: v === true || (!!out[i] && v !== 'skip') }; });
}

/* ---------- views ---------- */
let PLAN = [];
const curIdx = () => { const t = today(); const i = PLAN.findIndex(w => t >= w.start && t < addD(w.start, 7)); return i < 0 ? (t < PLAN[0].start ? 0 : PLAN.length - 1) : i; };
const stepHTML = st => '<ol class="steps">' + st.map(x => `<li>${esc(x.t)} <span class="mute nowrap">· ${esc(pr(x.p))}</span></li>`).join('') + '</ol>';
function sessHTML(wk, s, i, stt) {
  const tag = s.ty === 'q' ? '<span class="tag q">Quality</span>' : s.ty === 'l' ? '<span class="tag">Long</span>' : s.ty === 'race' ? '<span class="tag q">Race</span>' : '<span class="tag">Easy</span>';
  const m = stt.run ? `<div class="src">Done: ${esc(stt.run.name || 'Run')} · ${r2(stt.run.km)} km · ${esc(fmtD(pd(stt.run.date)))}</div>` : '';
  return `<div class="sess"><button class="tick ${stt.done ? 'done' : ''}" data-tick="${wk.w}-${i}" aria-label="Mark ${esc(s.n)} ${stt.done ? 'not done' : 'done'}">✓</button>
  <div><div>${tag}<b>${esc(s.n)}</b></div><div class="mute sm">≈ ${s.km} km · ${fmtT(stepsSec(s.steps))}</div>${stepHTML(s.steps)}${m}</div>
  <button class="small" data-go="${wk.w}-${i}" aria-label="Run ${esc(s.n)} now">Run</button></div>`;
}
function renderRun() {
  const i = curIdx(), wk = PLAN[i], stt = status(wk);
  const next = wk.ss.findIndex((s, j) => !stt[j].done);
  const opts = wk.ss.map((s, j) => `<option value="${wk.w}-${j}" ${j === next ? 'selected' : ''}>${esc(s.n)} · ≈ ${s.km} km${stt[j].done ? ' (done)' : ''}</option>`).join('');
  const pend = pendingRun();
  $('#v-run').innerHTML = `${pend ? `<div class="card banner"><b>You have an unfinished run</b> <span class="mute">(${r2(pend.dist / 1000)} km, ${fmtT(pend.elapsed / 1000)})</span><div class="row" style="margin-top:10px"><button id="resumeRun">Resume it</button><button class="ghost" id="savePending">Save as is</button><button class="ghost" id="dropPending">Discard</button></div></div>` : ''}
  <div class="card"><h2>Ready to run?</h2>
  <div style="margin:14px 0"><label for="rSess">Session</label><select id="rSess"><option value="">Free run (no plan session)</option>${opts}</select></div>
  <div id="rDetail"></div>
  <button class="wide" id="startRun">Start run</button>
  <p class="mute sm" style="margin:12px 0 0">Keep the app open with the screen on while you run. The app keeps the screen awake, and voice cues tell you each km split and when to change pace. Turn the brightness down to save battery.</p></div>`;
  showSessDetail();
}
function showSessDetail() { const v = $('#rSess')?.value; const el = $('#rDetail'); if (!el) return; if (!v) { el.innerHTML = '<p class="mute sm">Tracks distance, pace and your route, with a voice split every km.</p>'; return; } const [w, j] = v.split('-').map(Number); const s = PLAN[w].ss[j]; el.innerHTML = stepHTML(s.steps) + '<p class="mute sm">Voice cues will guide you through each step.</p>'; }
function renderWeek() {
  const i = curIdx(), wk = PLAN[i], stt = status(wk), n = stt.filter(x => x.done).length;
  const behind = '';
  $('#v-week').innerHTML = `${coachHTML()}<div class="card"><div class="row" style="justify-content:space-between"><div><h2>Week ${i + 1} of ${PLAN.length}</h2><div class="mute">${esc(wk.phase)} · ${fmtD(wk.start)} – ${fmtD(addD(wk.start, 6))}</div></div><div class="num" style="font-size:34px">${n}/${wk.ss.length}</div></div>
  <p class="mute sm" style="margin:10px 0 0">Do these on whichever days suit you. Keep a rest or easy day between the quality session and the long run.</p>
  ${wk.ss.map((s, j) => sessHTML(wk, s, j, stt[j])).join('')}</div>${behind}
  ${PLAN[i + 1] ? `<div class="card"><h3>Next week</h3><p class="mute" style="margin:6px 0 0">${esc(PLAN[i + 1].phase)} · ≈ ${PLAN[i + 1].km} km · ${PLAN[i + 1].ss.map(s => esc(s.n)).join(', ')}</p></div>` : ''}`;
}
function renderPlan() {
  const ci = curIdx();
  $('#v-plan').innerHTML = `<div class="card"><h2>Your ${PLAN.length}-week plan</h2><p class="mute" style="margin:6px 0 0">Builds to ≈ ${Math.max(...PLAN.map(w => w.km))} km a week and a 19 km long run, with a lighter week every fourth week and a two-week taper.</p></div>` +
    PLAN.map(wk => { const stt = status(wk), n = stt.filter(x => x.done).length; return `<details class="card" ${wk.w === ci ? 'open' : ''}><summary>Week ${wk.w + 1} · ${esc(wk.phase)} · ≈ ${wk.km} km <span class="mute">(${fmtD(wk.start)}) · ${n}/${wk.ss.length}</span></summary>${wk.ss.map((s, j) => sessHTML(wk, s, j, stt[j])).join('')}</details>`; }).join('');
}
function renderLog() {
  const runs = S.runs.slice().sort((a, b) => (b.date + (b.t || '')).localeCompare(a.date + (a.t || '')));
  $('#v-log').innerHTML = `<div class="card"><h2>History</h2><div class="row" style="margin-top:12px"><button class="ghost" id="addManual">Log a run by hand</button><button class="ghost" id="gpxBtn">Import GPX</button><input type="file" id="gpx" accept=".gpx,application/gpx+xml" multiple hidden></div><p class="mute sm" id="logMsg" style="margin:10px 0 0"></p></div>
  <div class="card"><h3>${runs.length} run${runs.length === 1 ? '' : 's'}</h3>${runs.length ? runs.map(r => `<div class="runrow"><div><b>${esc(r.name || 'Run')}</b><div class="mute sm">${esc(fmtD(pd(r.date)))} · ${r2(r.km)} km · ${fmtT(r.sec)} · ${fmtP(r.sec / r.km)}</div><div class="src">${esc(r.src || 'Manual')}</div></div><button class="small ghost" data-open="${esc(r.id)}">View</button></div>`).join('') : '<p class="mute">No runs yet. Tap the Run tab to record your first one.</p>'}</div>`;
}
function renderProgress() {
  const ci = curIdx(), P = paces();
  const recent = S.runs.filter(r => r.km >= 5 && r.sec > 0 && (today() - pd(r.date)) < 42 * 864e5);
  const best = recent.reduce((b, r) => { const t = predFrom(r.km, r.sec); return t && (!b || t < b.t) ? { t, r } : b; }, null);
  const maxKm = Math.max(...PLAN.map(w => w.km), ...PLAN.map(w => weekRuns(w).reduce((a, r) => a + r.km, 0)), 1);
  $('#v-progress').innerHTML = `<div class="card"><h2>${best ? 'On course for ' + fmtT(best.t) : 'Prediction needs a run'}</h2>
  <p class="mute" style="margin:6px 0 0">${best ? `From your best recent effort (${r2(best.r.km)} km in ${fmtT(best.r.sec)}, ${esc(fmtD(pd(best.r.date)))}). Goal: ${fmtT(goalSec())}. Easy runs make this look slower than you are; a hard 5–10 km gives a truer number.` : 'Record a run of 5 km or more to see a predicted finish time.'}</p></div>
  <div class="card"><h3>Weekly distance</h3><p class="mute sm" style="margin:4px 0 8px">Pale bar is planned, coral is what you ran.</p><div class="bars">${PLAN.map(w => { const a = weekRuns(w).reduce((x, r) => x + r.km, 0); return `<div class="br ${w.w === ci ? 'cur' : ''}"><span>W${w.w + 1}</span><div class="tr"><i class="pl" style="width:${w.km / maxKm * 100}%"></i><i class="ac" style="width:${Math.min(100, a / maxKm * 100)}%"></i></div><span class="nowrap" style="text-align:right">${r1(a)}/${w.km}</span></div>`; }).join('')}</div></div>
  <div class="card"><h3>Your training paces</h3><table class="paces"><tbody>
  <tr><td>Easy</td><td>${pr(P.easy)}</td></tr><tr><td>Long run</td><td>${pr(P.long)}</td></tr><tr><td>Half-marathon pace</td><td>${fmtP(P.hm)}</td></tr><tr><td>Tempo</td><td>${fmtP(P.tempo)}</td></tr><tr><td>Intervals</td><td>${fmtP(P.int)}</td></tr><tr><td>Strides</td><td>${fmtP(P.str)}</td></tr></tbody></table>
  <p class="sm">${(+S.paceAdj || 1) === 1 ? 'Paces are set from your goal time. They will adapt as you complete sessions.' : `Paces adapted ${(+S.paceAdj) < 1 ? 'quicker' : 'gentler'} by ${Math.abs(Math.round(((+S.paceAdj) - 1) * 1000) / 10)}% from your runs, equivalent to a ${fmtT(goalSec() * S.paceAdj)} half marathon.`}</p>
  ${(S.coachLog || []).length ? `<details><summary>Plan changes (${S.coachLog.length})</summary><ul class="sm">${S.coachLog.map(c => `<li>${esc(fmtD(pd(c.date)))}: ${esc(c.title)}</li>`).join('')}</ul></details>` : ''}
  <p class="mute sm">Easy should feel conversational. If you can’t chat, slow down — pace guides are a ceiling, not a target.</p></div>`;
}
function renderSetup() {
  const s = S.settings;
  $('#v-setup').innerHTML = `<form class="card" id="setupF"><h2>Race and starting point</h2><p class="mute sm">Changing these rebuilds the plan. Ticked sessions stay ticked.</p>
  <div class="grid2"><div><label for="fRace">Race name</label><input id="fRace" value="${esc(s.race)}"></div><div><label for="fDate">Race date</label><input type="date" id="fDate" value="${esc(s.date)}"></div>
  <div><label for="fGoal">Goal time (h:mm:ss)</label><input id="fGoal" value="${esc(s.goal)}" placeholder="2:00:00"></div>
  <div><label for="fRuns">Runs per week</label><select id="fRuns">${[3, 4, 5].map(n => `<option ${+s.runs === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
  <div><label for="fWk">Current km per week</label><input id="fWk" type="number" inputmode="decimal" min="0" step="1" value="${esc(s.weekKm)}"></div>
  <div><label for="fLong">Longest recent run (km)</label><input id="fLong" type="number" inputmode="decimal" min="0" step="0.5" value="${esc(s.longKm)}"></div>
  <div><label for="fRk">Recent race or time trial (km, optional)</label><input id="fRk" type="number" inputmode="decimal" step="0.1" value="${esc(s.recentKm)}"></div>
  <div><label for="fRt">…and its time (optional)</label><input id="fRt" value="${esc(s.recentT)}" placeholder="27:30"></div></div>
  <label style="display:flex;gap:10px;align-items:center;margin:14px 0"><input type="checkbox" id="fVoice" style="width:22px;min-height:22px" ${s.voice ? 'checked' : ''}> Voice cues during runs</label>
  <p class="mute sm">Leave goal blank to set paces from the recent result instead. Coming back after time off? Enter what you’re running now, not what you used to run.</p>
  <div class="row"><button type="submit">Save and rebuild plan</button><button type="button" class="ghost" id="resetPace">Reset adapted paces</button><button type="button" class="ghost" id="restart">Restart plan from this week</button></div></form>
  <div class="card"><h3>Backup</h3><p class="mute sm">Everything is stored on this phone only. Export a backup now and then (e.g. to Files or iCloud Drive) so you never lose your runs.</p>
  <div class="row"><button class="ghost" id="exportBk">Export backup</button><button class="ghost" id="importBk">Restore backup</button><input type="file" id="bkFile" accept=".json,application/json" hidden></div><p class="mute sm" id="bkMsg"></p></div>`;
}
function renderBib() {
  const s = S.settings, race = pd(s.date), days = Math.round((race - today()) / 864e5), i = curIdx(), wk = PLAN[i];
  const a = weekRuns(wk).reduce((x, r) => x + r.km, 0);
  $('#bRace').textContent = s.race || 'Half marathon';
  $('#bDate').textContent = race.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  $('#bDays').innerHTML = Math.max(0, days) + '<small>' + (days > 0 ? 'days to go' : days === 0 ? 'race day!' : 'days since race') + '</small>';
  $('#bWeek').textContent = (i + 1) + '/' + PLAN.length; $('#bKm').textContent = r1(a) + '/' + wk.km; $('#bGoal').textContent = fmtT(goalSec());
  $('#bBar').style.width = Math.min(100, a / wk.km * 100) + '%';
}
const VIEWS = ['run', 'week', 'plan', 'log', 'progress', 'setup'];
const view = () => { const h = location.hash.slice(1); return VIEWS.includes(h) ? h : 'week'; };
function render() { PLAN = buildPlan(); renderBib(); ({ run: renderRun, week: renderWeek, plan: renderPlan, log: renderLog, progress: renderProgress, setup: renderSetup })[view()](); }
function show() { const v = view(); VIEWS.forEach(x => { $('#v-' + x).hidden = x !== v; }); document.querySelectorAll('nav.tabs a').forEach(a => a.setAttribute('aria-current', a.getAttribute('href') === '#' + v ? 'page' : 'false')); render(); }
window.addEventListener('hashchange', show);

/* ---------- modal ---------- */
function openModal(html) { $('#modalBody').innerHTML = html; $('#modal').hidden = false; }
function closeModal() { $('#modal').hidden = true; if (detailMap) { detailMap.remove(); detailMap = null; } }
function alertBox(t) { openModal(`<p>${esc(t)}</p><button id="mClose">OK</button>`); }
function manualForm(pre = {}) {
  openModal(`<form id="mf"><h3>Log a run</h3><div class="grid2" style="margin-top:10px">
  <div><label for="mDate">Date</label><input type="date" id="mDate" value="${esc(pre.date || ymd(today()))}"></div>
  <div><label for="mKm">Distance (km)</label><input type="number" inputmode="decimal" step="0.01" min="0" id="mKm" value="${esc(pre.km ?? '')}" required></div>
  <div><label for="mT">Time (h:mm:ss or mm:ss)</label><input id="mT" value="${esc(pre.t || '')}" placeholder="32:15" required></div>
  <div><label for="mN">Name</label><input id="mN" value="${esc(pre.name || 'Run')}"></div>
  <div><label for="mF">How did it feel?</label><select id="mF"><option value="">—</option><option>Easy</option><option>Just right</option><option>Hard</option><option>Too hard</option></select></div></div>
  <div class="row" style="margin-top:14px"><button type="submit">Save run</button><button type="button" class="ghost" id="mClose">Cancel</button></div></form>`);
}

/* ---------- run detail with route map ---------- */
let detailMap = null;
async function openRun(id) {
  const r = S.runs.find(x => x.id === id); if (!r) return;
  const pts = await trackGet(id);
  const sp = (r.splits || []).map((s, i) => `<tr><td>Km ${i + 1}</td><td>${fmtP(s)}</td></tr>`).join('');
  openModal(`<h3>${esc(r.name || 'Run')}</h3><div class="mute">${esc(pd(r.date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }))}${r.t ? ' · ' + esc(r.t) : ''}</div>
  <div class="row" style="gap:18px;margin-top:10px"><div><b class="num" style="font-size:30px">${r2(r.km)}</b> km</div><div><b class="num" style="font-size:30px">${fmtT(r.sec)}</b></div><div><b class="num" style="font-size:30px">${fmtP(r.sec / r.km).replace('/km', '')}</b> /km</div></div>
  ${pts && pts.length > 1 ? '<div class="routemap" id="dMap"></div>' : '<p class="mute sm">No route recorded for this run.</p>'}
  ${r.q ? `<p class="sm"><b>Hard efforts:</b> ${fmtP(r.q.pace)} vs target ${fmtP(r.q.target)}</p>` : ''}${r.feel ? `<p class="sm mute">Felt: ${esc(r.feel)}</p>` : ''}
  ${sp ? `<table class="splits"><tbody>${sp}</tbody></table>` : ''}
  <div class="row" style="margin-top:14px">${pts && pts.length > 1 ? '<button class="ghost" id="dGpx">Export GPX</button>' : ''}<button class="ghost" data-del="${esc(r.id)}">Delete run</button><button id="mClose">Close</button></div>`);
  $('#modalBody').dataset.run = id;
  if (pts && pts.length > 1 && window.L) {
    detailMap = L.map('dMap', { zoomControl: false, attributionControl: true });
    tiles().addTo(detailMap);
    const line = L.polyline(pts.map(p => [p[0], p[1]]), { color: '#ff5a36', weight: 5 }).addTo(detailMap);
    L.circleMarker([pts[0][0], pts[0][1]], { radius: 6, color: '#fff', fillColor: '#0f8a5f', fillOpacity: 1 }).addTo(detailMap);
    L.circleMarker([pts[pts.length - 1][0], pts[pts.length - 1][1]], { radius: 6, color: '#fff', fillColor: '#1f45ff', fillOpacity: 1 }).addTo(detailMap);
    setTimeout(() => { detailMap.invalidateSize(); detailMap.fitBounds(line.getBounds(), { padding: [20, 20] }); }, 60);
  }
}
const tiles = () => L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' });

/* ---------- files: GPX in/out, backup ---------- */
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }
function toGPX(r, pts) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Run Coach" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${esc(r.name)}</name><type>running</type><trkseg>\n` +
    pts.map(p => `<trkpt lat="${p[0]}" lon="${p[1]}"><time>${new Date(p[2]).toISOString()}</time></trkpt>`).join('\n') + '\n</trkseg></trk></gpx>';
}
async function readGPX(file) {
  const xml = new DOMParser().parseFromString(await file.text(), 'application/xml');
  const pts = [...xml.getElementsByTagName('trkpt')].map(p => [+p.getAttribute('lat'), +p.getAttribute('lon'), +new Date(p.getElementsByTagName('time')[0]?.textContent)]);
  if (pts.length < 2) return null; let m = 0; for (let i = 1; i < pts.length; i++) m += hav(pts[i - 1], pts[i]);
  const t0 = pts[0][2], t1 = pts[pts.length - 1][2], ok = isFinite(t0) && isFinite(t1);
  const id = 'gpx-' + (ok ? t0 : Date.now());
  const name = xml.getElementsByTagName('name')[0]?.textContent || file.name.replace(/\.gpx$/i, '');
  return { run: { id, date: ok ? ymd(new Date(t0)) : ymd(today()), t: ok ? new Date(t0).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '', km: r2(m / 1000), sec: ok ? (t1 - t0) / 1000 : 0, name, src: 'GPX import', splits: splitsOf(pts) }, pts };
}
function splitsOf(pts) { const out = []; let d = 0, lastT = pts[0][2]; for (let i = 1; i < pts.length; i++) { d += hav(pts[i - 1], pts[i]); if (d >= 1000 * (out.length + 1)) { out.push((pts[i][2] - lastT) / 1000); lastT = pts[i][2]; } } return out.filter(isFinite); }

/* ---------- live GPS tracking ---------- */
const PKEY = 'runcoach-pending';
let REC = null, watchId = null, liveMap = null, liveLine = null, liveDot = null, wakeLock = null, timerIv = null;
function pendingRun() { try { return JSON.parse(localStorage.getItem(PKEY)); } catch (e) { return null; } }
function savePending() { if (!REC) return; try { localStorage.setItem(PKEY, JSON.stringify({ ...REC, elapsed: elapsedMs() })); } catch (e) {} }
function clearPending() { try { localStorage.removeItem(PKEY); } catch (e) {} }
const elapsedMs = () => REC ? REC.elapsedBase + (REC.paused ? 0 : Date.now() - REC.resumeAt) : 0;

function say(t) { if (!S.settings.voice || !('speechSynthesis' in window)) return; try { const u = new SpeechSynthesisUtterance(t); u.lang = 'en-GB'; u.rate = 1.02; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) {} }
function buzz() { try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) {} }
function paceWords(s) { if (!isFinite(s) || s <= 0) return ''; const m = Math.floor(s / 60), x = Math.round(s % 60) % 60; return `${m} ${x ? (x < 10 ? 'oh ' + x : x) : "o'clock"}`.replace("o'clock", 'flat'); }
async function keepAwake() { try { if ('wakeLock' in navigator) { wakeLock = await navigator.wakeLock.request('screen'); } } catch (e) {} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && REC) keepAwake(); if (document.visibilityState === 'hidden') savePending(); });

function flatten(steps) { const o = []; steps.forEach(x => { if (x.rep) { for (let i = 1; i <= x.rep; i++) { o.push({ t: `Rep ${i} of ${x.rep}`, d: x.on, p: x.p, fast: true }); if (x.off) o.push({ t: `Recovery ${i} of ${x.rep}`, d: x.off, p: null }); } } else o.push({ t: x.t, d: Math.round(x.d), p: x.p }); }); let acc = 0; o.forEach(s => { s.at = acc; acc += s.d; }); return o; }

function startRun(key, resume) {
  if (!('geolocation' in navigator)) { alertBox('This browser can’t use GPS. Open the app in Safari.'); return; }
  if (resume) { REC = resume; REC.paused = true; }
  else {
    let steps = null, name = 'Free run';
    if (key) { const [w, j] = key.split('-').map(Number); const s = PLAN[w]?.ss[j]; if (s) { steps = flatten(s.steps); name = s.n; } }
    REC = { key: key || '', name, steps, stepIdx: -1, stepDist: {}, pts: [], dist: 0, elapsedBase: 0, resumeAt: Date.now(), paused: false, splits: [], lastSplitMs: 0, startedAt: Date.now() };
  }
  say(resume ? 'Run resumed. Tap resume when ready.' : 'Run started. Good luck.');
  $('#live').hidden = false; $('#lSkip').hidden = !REC.steps; $('#lPause').textContent = REC.paused ? 'Resume' : 'Pause';
  keepAwake();
  if (window.L && !liveMap) { liveMap = L.map('liveMap', { zoomControl: false, attributionControl: false }); tiles().addTo(liveMap); liveMap.setView([52.7077, -2.7541], 14); }
  if (liveMap) { setTimeout(() => liveMap.invalidateSize(), 50); if (liveLine) liveLine.remove(); liveLine = L.polyline(REC.pts.map(p => [p[0], p[1]]), { color: '#ff5a36', weight: 5 }).addTo(liveMap); }
  watchId = navigator.geolocation.watchPosition(onPos, onPosErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  clearInterval(timerIv); timerIv = setInterval(tickLive, 500); tickLive();
}
function onPosErr(e) { $('#gpsState').textContent = e.code === 1 ? 'Location is blocked. Allow it in Settings › Privacy › Location Services › Safari Websites.' : 'Waiting for GPS signal…'; }
function onPos(pos) {
  if (!REC) return;
  const { latitude: la, longitude: lo, accuracy: acc } = pos.coords, t = pos.timestamp || Date.now();
  $('#gpsState').textContent = acc <= 25 ? `GPS good (±${Math.round(acc)} m)` : `GPS weak (±${Math.round(acc)} m)…`;
  if (liveMap) { const ll = [la, lo]; if (!liveDot) liveDot = L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#1f45ff', fillOpacity: 1 }).addTo(liveMap); else liveDot.setLatLng(ll); liveMap.panTo(ll, { animate: false }); }
  if (REC.paused || acc > 30) return;
  const p = [r6(la), r6(lo), t];
  const last = REC.pts[REC.pts.length - 1];
  if (last) {
    if (last.gap) { REC.pts.push(p); liveLine && liveLine.addLatLng([p[0], p[1]]); return; } // first point after a pause: don't count the gap
    const d = hav(last, p), dt = (t - last[2]) / 1000;
    if (dt <= 0 || d < 4) return;          // jitter
    if (d / dt > 9) return;                // faster than ~1:50/km: a GPS jump
    REC.dist += d;
    if (REC.steps && REC.stepIdx >= 0 && REC.stepIdx < REC.steps.length) REC.stepDist[REC.stepIdx] = (REC.stepDist[REC.stepIdx] || 0) + d;
  }
  REC.pts.push(p); liveLine && liveLine.addLatLng([p[0], p[1]]);
  const km = Math.floor(REC.dist / 1000);
  if (km > REC.splits.length) {
    const nowMs = elapsedMs(), sp = (nowMs - REC.lastSplitMs) / 1000; REC.splits.push(sp); REC.lastSplitMs = nowMs;
    say(`${km} kilometre${km > 1 ? 's' : ''}. Split ${paceWords(sp)}. Average ${paceWords(nowMs / 1000 / (REC.dist / 1000))}.`); buzz();
  }
  if (REC.pts.length % 10 === 0) savePending();
}
const r6 = n => Math.round(n * 1e6) / 1e6;
function curPace() {
  const pts = REC.pts, n = pts.length; if (n < 2) return 0;
  const tEnd = pts[n - 1][2]; let d = 0, i = n - 1;
  while (i > 0 && tEnd - pts[i - 1][2] <= 30000 && !pts[i].gap) { d += hav(pts[i - 1], pts[i]); i--; }
  const dt = (tEnd - pts[i][2]) / 1000; return d > 20 && dt > 5 ? dt / (d / 1000) : 0;
}
function tickLive() {
  if (!REC) return;
  const s = elapsedMs() / 1000, km = REC.dist / 1000;
  $('#lDist').textContent = km.toFixed(2); $('#lTime').textContent = fmtT(s);
  $('#lPace').textContent = REC.paused ? 'Paused' : fmtP(curPace()).replace('/km', '');
  $('#lAvg').textContent = km > 0.05 ? fmtP(s / km).replace('/km', '') : '–';
  if (REC.steps) {
    let i = REC.steps.findIndex(x => s >= x.at && s < x.at + x.d); if (i < 0) i = REC.steps.length;
    if (i !== REC.stepIdx) {
      REC.stepIdx = i;
      if (i < REC.steps.length) { const st = REC.steps[i]; say(`${st.t}. ${st.fast ? 'Go!' : ''} ${st.p ? 'Target ' + (Array.isArray(st.p) ? paceWords(st.p[0]) + ' to ' + paceWords(st.p[1]) : paceWords(st.p)) + ' per k.' : 'Easy jog.'}`); buzz(); }
      else say('Session complete. Keep going or tap finish.');
    }
    const el = $('#lStep');
    if (i < REC.steps.length) { const st = REC.steps[i]; el.hidden = false; el.innerHTML = `<b>${fmtT(st.at + st.d - s)}</b>${esc(st.t)}<br><span style="font-weight:400;opacity:.85">${st.p ? 'Target ' + esc(pr(st.p)) : 'Easy jog'}${REC.steps[i + 1] ? ' · then ' + esc(REC.steps[i + 1].t) : ''}</span>`; }
    else { el.hidden = false; el.innerHTML = 'Session complete — cool down or tap Finish'; }
  }
}
function togglePause() {
  if (!REC) return;
  if (REC.paused) { REC.paused = false; REC.resumeAt = Date.now(); const l = REC.pts[REC.pts.length - 1]; if (l) l.gap = true; say('Resumed'); }
  else { REC.elapsedBase = elapsedMs(); REC.paused = true; say('Paused'); }
  $('#lPause').textContent = REC.paused ? 'Resume' : 'Pause'; savePending(); tickLive();
}
function skipStep() { if (!REC || !REC.steps) return; const s = elapsedMs() / 1000; const i = REC.steps.findIndex(x => s >= x.at && s < x.at + x.d); if (i < 0) return; const shift = REC.steps[i].at + REC.steps[i].d - s; for (let k = i + 1; k < REC.steps.length; k++) REC.steps[k].at -= shift; REC.steps[i].d -= shift; tickLive(); }
async function finishRun(rec = REC) {
  if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null; clearInterval(timerIv);
  try { wakeLock && wakeLock.release(); } catch (e) {} wakeLock = null;
  const ms = rec === REC ? elapsedMs() : rec.elapsed;
  $('#live').hidden = true; REC = null;
  if (liveDot) { liveDot.remove(); liveDot = null; }
  if (rec.dist < 50) { clearPending(); say('Run discarded — too short to save.'); alertBox('That run was under 50 m, so it wasn’t saved.'); render(); return; }
  const id = 'gps-' + rec.startedAt, st = new Date(rec.startedAt);
  const run = { id, date: ymd(st), t: st.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), km: r2(rec.dist / 1000), sec: ms / 1000, name: rec.name, src: 'GPS', splits: rec.splits, key: rec.key, ...sessionStats(rec) };
  await trackPut(id, rec.pts.map(p => [p[0], p[1], p[2]]));
  S.runs.push(run); if (rec.key) S.done[rec.key] = true; save(); clearPending();
  say(`Run saved. ${r2(run.km)} kilometres in ${fmtT(run.sec).replace(':', ' minutes ')}.`);
  location.hash = '#week'; render(); askFeel(id);
}
/* how the hard parts and easy parts of a guided session actually went */
function sessionStats(rec) {
  if (!rec.steps || !rec.stepDist) return {};
  let qT = 0, qD = 0, qTarget = 0, eT = 0, eD = 0, eMax = 0;
  rec.steps.forEach((st, i) => {
    const d = rec.stepDist[i] || 0; if (d < 50 || !st.p) return;
    if (!Array.isArray(st.p) && st.d >= 60) { qT += st.d; qD += d; qTarget += st.p * st.d; }
    else if (Array.isArray(st.p)) { eT += st.d; eD += d; eMax += st.p[0] * st.d; }
  });
  const out = {};
  if (qD > 200) out.q = { pace: qT / (qD / 1000), target: qTarget / qT };
  if (eD > 500) out.easy = { pace: eT / (eD / 1000), fastest: eMax / eT };
  return out;
}
function askFeel(id) {
  openModal(`<h3>How did that feel?</h3><p class="mute sm">Your coach uses this, along with your paces, to adjust the plan.</p><div class="grid2" style="margin-top:10px">${['Easy', 'Just right', 'Hard', 'Too hard'].map(f => `<button class="ghost" data-feel="${f}" data-id="${esc(id)}">${f}</button>`).join('')}</div><div class="row" style="margin-top:12px"><button class="small ghost" data-feel="" data-id="${esc(id)}">Skip</button></div>`);
}

/* ---------- adaptive coach: reads your recent runs and proposes plan changes ---------- */
const r4 = n => Math.round(n * 10000) / 10000;
function coach() {
  const out = [], seen = S.seen || {}, adj = +S.paceAdj || 1;
  const recent = S.runs.filter(r => (today() - pd(r.date)) <= 21 * 864e5).sort((a, b) => (a.date + (a.t || '')).localeCompare(b.date + (b.t || '')));
  const last = recent[recent.length - 1];
  const q = recent.filter(r => r.q && r.q.target > 0).slice(-2);
  const hard = recent.slice(-3).filter(r => r.feel === 'Too hard' || r.feel === 'Hard').length;
  const pct = x => Math.abs(Math.round((x - 1) * 1000) / 10);
  if (last && ((q.length === 2 && q.every(r => r.q.pace / r.q.target > 1.04)) || hard >= 2)) {
    const id = 'slow-' + last.id;
    if (!seen[id]) out.push({ id, title: 'Let’s ease off a little', body: (hard >= 2 ? 'Your last few runs have felt hard.' : `Your last two quality sessions were ${pct(q[0].q.pace / q[0].q.target)}% and ${pct(q[1].q.pace / q[1].q.target)}% slower than target.`) + ' Your paces will be 2% gentler and next week’s distance trimmed by 10%, so you absorb the training instead of digging a hole.', apply: () => { S.paceAdj = r4(adj * 1.02); const i = curIdx() + 1; S.ease[i] = Math.min(+S.ease[i] || 1, 0.9); } });
  } else if (last && q.length === 2 && q.every(r => r.q.pace / r.q.target < 0.975 && r.feel !== 'Too hard' && r.feel !== 'Hard')) {
    const id = 'fast-' + last.id;
    if (!seen[id]) out.push({ id, title: 'You’re getting fitter', body: `You beat target pace in your last two quality sessions (by ${pct(q[0].q.pace / q[0].q.target)}% and ${pct(q[1].q.pace / q[1].q.target)}%). Paces will move 1.5% quicker, which puts your predicted finish at ${fmtT(goalSec() * adj * 0.985)}.`, apply: () => { S.paceAdj = r4(adj * 0.985); } });
  }
  const easyFast = recent.slice(-4).filter(r => r.easy && r.easy.pace < r.easy.fastest * 0.97).length;
  if (last && easyFast >= 2) { const id = 'easy-' + last.id; if (!seen[id]) out.push({ id, tip: true, title: 'Slow your easy runs down', body: `Your easy running has been quicker than ${fmtP(paces().easy[0])} in ${easyFast} recent runs. Easy days build your engine and let you nail the hard days, so they should feel almost too slow.` }); }
  const i = curIdx(), prev = PLAN.slice(Math.max(0, i - 2), i);
  if (prev.length) { const tot = prev.reduce((a, w) => a + w.ss.length, 0), dn = prev.reduce((a, w) => a + status(w).filter(x => x.done).length, 0);
    const id = 'missed-w' + i; if (dn / tot < 0.6 && !S.ease[i] && !seen[id]) out.push({ id, title: 'You’ve missed a few sessions', body: 'Rather than cramming, this week and next drop to 80% distance so you rebuild safely. The plan still finishes on race day.', apply: () => { S.ease[i] = .8; S.ease[i + 1] = .8; } }); }
  return out;
}
function coachHTML() {
  return coach().map(x => `<div class="card banner"><b>${esc(x.title)}</b><p class="mute" style="margin:6px 0 10px">${esc(x.body)}</p><div class="row">${x.tip ? `<button class="small" data-dismiss="${esc(x.id)}">Got it</button>` : `<button class="small" data-accept="${esc(x.id)}">Adjust my plan</button><button class="small ghost" data-dismiss="${esc(x.id)}">Not now</button>`}</div></div>`).join('');
}


/* ---------- events ---------- */
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.tick) { const k = b.dataset.tick, [w, i] = k.split('-').map(Number), st = status(PLAN[w])[i]; if (st.done) { if (st.run) S.done[k] = 'skip'; else delete S.done[k]; } else S.done[k] = true; save(); render(); }
  else if (b.dataset.go) { location.hash = '#run'; setTimeout(() => { const sel = $('#rSess'); if (sel) { sel.value = b.dataset.go; showSessDetail(); } }, 0); }
  else if (b.dataset.accept || b.dataset.dismiss) { const id = b.dataset.accept || b.dataset.dismiss, c = coach().find(x => x.id === id); S.seen = S.seen || {}; S.seen[id] = true; if (b.dataset.accept && c && c.apply) { c.apply(); (S.coachLog = S.coachLog || []).push({ date: ymd(today()), title: c.title }); } save(); render(); }
  else if (b.dataset.feel !== undefined && b.dataset.id) { const r = S.runs.find(x => x.id === b.dataset.id); if (r && b.dataset.feel) { r.feel = b.dataset.feel; save(); } closeModal(); render(); openRun(b.dataset.id); }
  else if (b.dataset.ease) { const i = +b.dataset.ease; S.ease[i] = .8; S.ease[i + 1] = .8; save(); render(); }
  else if (b.dataset.open) openRun(b.dataset.open);
  else if (b.dataset.del) { const id = b.dataset.del; S.runs = S.runs.filter(r => r.id !== id); trackDel(id); save(); closeModal(); render(); }
  else switch (b.id) {
    case 'startRun': say(''); startRun($('#rSess').value); break;
    case 'resumeRun': startRun(null, pendingRun()); break;
    case 'savePending': finishRun(pendingRun()); break;
    case 'dropPending': clearPending(); render(); break;
    case 'lPause': togglePause(); break;
    case 'lSkip': skipStep(); break;
    case 'lStop': openModal(`<h3>Finish this run?</h3><div class="row" style="margin-top:14px"><button id="confirmFinish">Finish and save</button><button class="ghost" id="mClose">Keep running</button></div>`); break;
    case 'confirmFinish': closeModal(); finishRun(); break;
    case 'mClose': closeModal(); break;
    case 'addManual': manualForm(); break;
    case 'gpxBtn': $('#gpx').click(); break;
    case 'dGpx': { const id = $('#modalBody').dataset.run, r = S.runs.find(x => x.id === id), pts = await trackGet(id); if (r && pts) download((r.name || 'run').replace(/[^\w -]/g, '') + ' ' + r.date + '.gpx', toGPX(r, pts), 'application/gpx+xml'); break; }
    case 'resetPace': S.paceAdj = 1; save(); render(); break;
    case 'restart': S.settings.start = ymd(monday(today())); S.done = {}; S.ease = {}; save(); render(); break;
    case 'exportBk': { const tracks = await trackAll(); download('run-coach-backup-' + ymd(today()) + '.json', JSON.stringify({ app: 'run-coach', v: 1, state: S, tracks }), 'application/json'); $('#bkMsg').textContent = 'Backup exported.'; break; }
    case 'importBk': $('#bkFile').click(); break;
  }
});
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('change', async e => {
  if (e.target.id === 'rSess') showSessDetail();
  if (e.target.id === 'gpx') { let n = 0; for (const f of e.target.files) { try { const g = await readGPX(f); if (g && !S.runs.some(r => r.id === g.run.id)) { S.runs.push(g.run); await trackPut(g.run.id, g.pts); n++; } } catch (x) {} } save(); render(); $('#logMsg').textContent = n ? `Imported ${n} run${n === 1 ? '' : 's'}.` : 'Nothing new imported.'; }
  if (e.target.id === 'bkFile') { const f = e.target.files[0]; if (!f) return; try { const d = JSON.parse(await f.text()); if (d.app !== 'run-coach' || !d.state) throw 0; S = { ...JSON.parse(JSON.stringify(DEF)), ...d.state, settings: { ...DEF.settings, ...d.state.settings } }; for (const [k, v] of Object.entries(d.tracks || {})) await trackPut(k, v); save(); render(); $('#bkMsg').textContent = 'Backup restored.'; } catch (x) { $('#bkMsg').textContent = 'That file isn’t a Run Coach backup.'; } }
});
document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'mf') { const km = +$('#mKm').value, sec = parseT($('#mT').value); if (!(km > 0 && sec > 0)) return; S.runs.push({ id: 'm-' + Date.now(), date: $('#mDate').value || ymd(today()), km: r2(km), sec, name: $('#mN').value || 'Run', src: 'Manual', feel: $('#mF').value || undefined }); save(); closeModal(); render(); }
  if (e.target.id === 'setupF') { const s = S.settings; s.race = $('#fRace').value.trim() || 'Half marathon'; if ($('#fDate').value) s.date = $('#fDate').value; s.goal = $('#fGoal').value.trim(); s.runs = +$('#fRuns').value; s.weekKm = +$('#fWk').value || 0; s.longKm = +$('#fLong').value || 0; s.recentKm = $('#fRk').value; s.recentT = $('#fRt').value.trim(); s.voice = $('#fVoice').checked; save(); location.hash = '#week'; render(); }
});
window.addEventListener('beforeunload', savePending);

/* ---------- boot ---------- */
load();
if (!location.hash) location.hash = pendingRun() ? '#run' : '#week';
show();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
