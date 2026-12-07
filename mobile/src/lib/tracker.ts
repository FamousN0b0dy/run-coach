// Live run recording. GPS comes from a background location task so tracking continues with the screen locked
// (in a development/App Store build). In Expo Go, where background location isn't available, it falls back to
// foreground tracking and keeps the screen awake.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setAudioModeAsync } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Location from 'expo-location';
import * as Speech from 'expo-speech';
import * as TaskManager from 'expo-task-manager';

export const TASK = 'runcoach-location';
const PKEY = 'runcoach-pending-run';

export type Step = { t: string; d: number; p: any; at: number; fast?: boolean; walk?: boolean };
export type Rec = {
  key: string; name: string; steps: Step[] | null; stepIdx: number; stepDist: Record<number, number>;
  pts: number[][]; gaps: number[]; dist: number; elapsedBase: number; resumeAt: number; paused: boolean; auto: boolean; autoAt?: number[];
  started: boolean; startedAt: number; splits: number[]; lastSplitMs: number; goodFixes: number; nudgeAt: number; offSince: number;
  acc: number; mode: 'background' | 'foreground'; voice: boolean; autoPause: boolean; countFrom?: number;
};

/* ---------- tiny observable so screens can follow the run ---------- */
let REC: Rec | null = null, version = 0;
const subs = new Set<() => void>();
const emit = () => { version++; subs.forEach(f => f()); };
export const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const getVersion = () => version;
export const getRec = () => REC;

/* ---------- helpers ---------- */
const hav = (a: number[], b: number[]) => { const R = 6371000, t = (x: number) => x * Math.PI / 180, dl = t(b[0] - a[0]), dn = t(b[1] - a[1]); const h = Math.sin(dl / 2) ** 2 + Math.cos(t(a[0])) * Math.cos(t(b[0])) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
export const elapsedMs = () => REC ? REC.elapsedBase + (REC.paused || !REC.started ? 0 : Date.now() - REC.resumeAt) : 0;
const paceWords = (s: number) => { if (!isFinite(s) || s <= 0) return ''; s = Math.round(s); const m = Math.floor(s / 60), x = s % 60; return x ? `${m} ${x < 10 ? 'oh ' + x : x}` : `${m} flat`; };
function say(t: string) { if (!REC?.voice || !t) return; try { Speech.stop(); Speech.speak(t, { language: 'en-GB', rate: 1.0 }); } catch {} }
const buzz = () => { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); };
const save = () => { if (REC?.started) AsyncStorage.setItem(PKEY, JSON.stringify({ ...REC, elapsedBase: elapsedMs(), resumeAt: Date.now() })).catch(() => {}); };
export const pendingRun = async (): Promise<Rec | null> => { try { const v = await AsyncStorage.getItem(PKEY); return v ? JSON.parse(v) : null; } catch { return null; } };
export const clearPending = () => AsyncStorage.removeItem(PKEY).catch(() => {});

export function flatten(steps: any[]): Step[] {
  const o: any[] = [];
  steps.forEach(x => { if (x.rep) { for (let i = 1; i <= x.rep; i++) { o.push({ t: x.offLabel ? `Run ${i} of ${x.rep}` : `Rep ${i} of ${x.rep}`, d: x.on, p: x.p, fast: !x.offLabel && !Array.isArray(x.p) }); if (x.off) o.push({ t: x.offLabel ? `Walk ${i} of ${x.rep}` : `Recovery ${i} of ${x.rep}`, d: x.off, p: x.offP || null, walk: !!x.offLabel }); } } else o.push({ t: x.t, d: Math.round(x.d), p: x.p }); });
  let acc = 0; o.forEach(s => { s.at = acc; acc += s.d; }); return o;
}

/* ---------- location handling (runs in the background task too) ---------- */
function onLocation(loc: Location.LocationObject) {
  if (!REC) return;
  const { latitude: la, longitude: lo, accuracy } = loc.coords, acc = accuracy ?? 99, t = loc.timestamp || Date.now();
  REC.acc = acc; if (acc <= 25) REC.goodFixes++;
  if (!REC.started && !REC.countFrom && REC.goodFixes >= 2) startCountdown();
  if (!REC.started || acc > 30) { emit(); return; }
  const p = [Math.round(la * 1e6) / 1e6, Math.round(lo * 1e6) / 1e6, t], last = REC.pts[REC.pts.length - 1];
  if (REC.paused) { if (REC.auto && REC.autoAt && hav(REC.autoAt, p) > 10) togglePause(true); else { emit(); return; } }
  const lastIsGap = last && REC.gaps.includes(REC.pts.length - 1);
  if (last && !lastIsGap) {
    const d = hav(last, p), dt = (t - last[2]) / 1000;
    if (dt <= 0) return;
    if (d < 4) { if (REC.autoPause && !REC.steps && dt > 10) { REC.auto = true; REC.autoAt = last; togglePause(true); } return; }
    if (d / dt > 9) return; // faster than ~1:50/km: a GPS jump
    REC.dist += d;
    if (REC.steps && REC.stepIdx >= 0 && REC.stepIdx < REC.steps.length) REC.stepDist[REC.stepIdx] = (REC.stepDist[REC.stepIdx] || 0) + d;
  }
  REC.pts.push(p);
  const km = Math.floor(REC.dist / 1000);
  if (km > REC.splits.length) { const nowMs = elapsedMs(), sp = (nowMs - REC.lastSplitMs) / 1000; REC.splits.push(sp); REC.lastSplitMs = nowMs; say(`${km} kilometre${km > 1 ? 's' : ''}. Split ${paceWords(sp)}. Average ${paceWords(nowMs / 1000 / (REC.dist / 1000))}.`); buzz(); }
  tick();
  if (REC.pts.length % 10 === 0) save();
}

TaskManager.defineTask(TASK, async ({ data, error }: any) => {
  if (error || !data) return;
  if (!REC) { const p = await pendingRun(); if (p) REC = p; else return; } // app was relaunched in the background
  (data.locations || []).forEach(onLocation);
});

export function curPace() {
  if (!REC) return 0; const pts = REC.pts, n = pts.length; if (n < 2) return 0;
  const tEnd = pts[n - 1][2]; let d = 0, i = n - 1;
  while (i > 0 && tEnd - pts[i - 1][2] <= 30000 && !REC.gaps.includes(i - 1)) { d += hav(pts[i - 1], pts[i]); i--; }
  const dt = (tEnd - pts[i][2]) / 1000; return d > 20 && dt > 5 ? dt / (d / 1000) : 0;
}
export function currentStep() { if (!REC?.steps) return null; const s = elapsedMs() / 1000; const i = REC.steps.findIndex(x => s >= x.at && s < x.at + x.d); return i < 0 ? { i: REC.steps.length, st: null as Step | null, left: 0 } : { i, st: REC.steps[i], left: REC.steps[i].at + REC.steps[i].d - s }; }

/* step changes, pace nudges: called on every GPS fix and every second while the screen is on */
export function tick() {
  if (!REC) return;
  if (!REC.started) { // 3-2-1 countdown once GPS is locked (or "Start anyway")
    const left = countdownLeft();
    if (REC.countFrom && left <= 0) begin(); else if (left > 0 && left !== lastSaid) { lastSaid = left; say(String(left)); }
    emit(); return;
  }
  const s = elapsedMs() / 1000;
  if (REC.steps) {
    const c = currentStep()!;
    if (c.i !== REC.stepIdx) {
      REC.stepIdx = c.i; REC.offSince = 0;
      if (c.st) { const x = c.st; say(`${x.t}. ${x.fast ? 'Go!' : ''} ${x.p ? 'Target ' + (Array.isArray(x.p) ? paceWords(x.p[0]) + ' to ' + paceWords(x.p[1]) : paceWords(x.p)) + ' per k.' : x.walk ? 'Walk.' : 'Easy jog.'}`); buzz(); }
      else say('Session complete. Cool down, or hold finish to save.');
    }
    const target = c.st?.p, cp = curPace();
    if (target && cp && !REC.paused) {
      const lo = Array.isArray(target) ? target[0] : target * 0.97, hi = Array.isArray(target) ? target[1] : target * 1.03;
      const off = cp < lo ? (cp - lo) / lo : cp > hi ? (cp - hi) / hi : 0;
      if (Math.abs(off) > 0.04) { REC.offSince = REC.offSince || Date.now(); if (Date.now() - REC.offSince > 20000 && Date.now() - REC.nudgeAt > 60000 && s - c.st!.at > 30) { say(off < 0 ? 'A little quick. Ease off to target.' : 'Bit slow. Pick it up if you can.'); REC.nudgeAt = Date.now(); } } else REC.offSince = 0;
    }
  }
  emit();
}

/* ---------- controls ---------- */
let fgSub: Location.LocationSubscription | null = null, timer: any = null, lastSaid = 0;
export function startCountdown() { if (REC && !REC.started && !REC.countFrom) { REC.countFrom = Date.now(); lastSaid = 0; tick(); } }
export function countdownLeft() { return REC?.countFrom && !REC.started ? Math.max(0, 3 - Math.floor((Date.now() - REC.countFrom) / 1000)) : -1; }
export async function requestPermissions() {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return { ok: false, background: false };
  let background = false;
  try { const bg = await Location.requestBackgroundPermissionsAsync(); background = bg.status === 'granted'; } catch {}
  return { ok: true, background };
}
export async function startRun(opts: { key: string; name: string; steps: any[] | null; voice: boolean; autoPause: boolean; resume?: Rec | null }) {
  const perm = await requestPermissions();
  if (!perm.ok) throw new Error('location');
  if (opts.resume) { REC = { ...opts.resume, paused: true, started: true }; }
  else REC = { key: opts.key, name: opts.name, steps: opts.steps ? flatten(opts.steps) : null, stepIdx: -1, stepDist: {}, pts: [], gaps: [], dist: 0, elapsedBase: 0, resumeAt: 0, paused: false, auto: false, started: false, startedAt: 0, splits: [], lastSplitMs: 0, goodFixes: 0, nudgeAt: 0, offSince: 0, acc: 99, mode: 'foreground', voice: opts.voice, autoPause: opts.autoPause };
  try { await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'duckOthers' }); } catch {}
  activateKeepAwakeAsync('run').catch(() => {});
  let bgOk = false;
  if (perm.background) {
    try {
      await Location.startLocationUpdatesAsync(TASK, { accuracy: Location.Accuracy.BestForNavigation, activityType: Location.ActivityType.Fitness, distanceInterval: 3, pausesUpdatesAutomatically: false, showsBackgroundLocationIndicator: true });
      bgOk = true;
    } catch {} // Expo Go: background location isn't available
  }
  if (!bgOk) fgSub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 3, timeInterval: 1000 }, onLocation);
  REC.mode = bgOk ? 'background' : 'foreground';
  clearInterval(timer); timer = setInterval(tick, 250);
  emit();
  return REC.mode;
}
export function begin() { if (!REC || REC.started) return; REC.started = true; REC.startedAt = Date.now(); REC.resumeAt = Date.now(); REC.stepIdx = -1; say(REC.steps ? 'Go! ' + REC.steps[0].t : 'Go!'); tick(); }
export function togglePause(auto?: boolean) {
  if (!REC || !REC.started) return;
  if (REC.paused) { REC.paused = false; REC.auto = false; REC.resumeAt = Date.now(); if (REC.pts.length) REC.gaps.push(REC.pts.length - 1); say(auto ? 'Moving again' : 'Resumed'); }
  else { REC.elapsedBase = elapsedMs(); REC.paused = true; if (auto !== true) REC.auto = false; say(auto === true ? 'Auto paused' : 'Paused'); }
  save(); emit();
}
export function skipStep() { if (!REC?.steps) return; const c = currentStep(); if (!c?.st) return; const shift = c.left; c.st.d -= shift; for (let k = c.i + 1; k < REC.steps.length; k++) REC.steps[k].at -= shift; tick(); }
async function stopUpdates() {
  clearInterval(timer); timer = null; fgSub?.remove(); fgSub = null;
  try { if (await Location.hasStartedLocationUpdatesAsync(TASK)) await Location.stopLocationUpdatesAsync(TASK); } catch {}
  try { await deactivateKeepAwake('run'); } catch {}
}
export async function cancelRun() { await stopUpdates(); REC = null; await clearPending(); emit(); }

function sessionStats(rec: Rec) {
  if (!rec.steps) return {};
  let qT = 0, qD = 0, qTarget = 0, eT = 0, eD = 0, eMax = 0;
  rec.steps.forEach((st, i) => { const d = rec.stepDist[i] || 0; if (d < 50 || !st.p) return; if (!Array.isArray(st.p) && st.d >= 60) { qT += st.d; qD += d; qTarget += st.p * st.d; } else if (Array.isArray(st.p)) { eT += st.d; eD += d; eMax += st.p[0] * st.d; } });
  const out: any = {}; if (qD > 200) out.q = { pace: qT / (qD / 1000), target: qTarget / qT }; if (eD > 500) out.easy = { pace: eT / (eD / 1000), fastest: eMax / eT }; return out;
}
/* finish: returns the run (or null if too short); the caller saves it and the track */
export async function finishRun(fromPending?: Rec | null) {
  const rec = fromPending || REC; if (!rec) return null;
  const ms = fromPending ? fromPending.elapsedBase : elapsedMs();
  await stopUpdates(); REC = null; await clearPending(); emit();
  if (rec.dist < 50) return null;
  const st = new Date(rec.startedAt), pad = (n: number) => String(n).padStart(2, '0');
  const run = { id: 'gps-' + rec.startedAt, date: `${st.getFullYear()}-${pad(st.getMonth() + 1)}-${pad(st.getDate())}`, t: `${pad(st.getHours())}:${pad(st.getMinutes())}`, startISO: st.toISOString(), km: Math.round(rec.dist / 10) / 100, sec: ms / 1000, name: rec.name, src: 'GPS' as const, splits: rec.splits, key: rec.key, ...sessionStats(rec) };
  Speech.speak(`Run saved. ${run.km} kilometres.`, { language: 'en-GB' });
  return { run, pts: rec.pts };
}
