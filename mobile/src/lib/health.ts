// Apple Health: heart rate for runs recorded in the app, and importing runs recorded on an Apple Watch.
// The HealthKit module only exists in a development/App Store build, so it's loaded lazily: in Expo Go
// (or on Android) every function quietly reports "not available".
import { Platform } from 'react-native';

let HK: any = null, tried = false;
function hk() {
  if (tried) return HK; tried = true;
  if (Platform.OS !== 'ios') return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded lazily so Expo Go (no HealthKit) doesn't crash
  try { HK = require('@kingstinct/react-native-healthkit'); } catch { HK = null; }
  return HK;
}
const RUNNING = 37; // HKWorkoutActivityType.running

export async function available(): Promise<boolean> {
  const h = hk(); if (!h) return false;
  try { return !!(await (h.isHealthDataAvailableAsync ? h.isHealthDataAvailableAsync() : h.isHealthDataAvailable())); } catch { return false; }
}
export async function connect(): Promise<boolean> {
  const h = hk(); if (!h || !(await available())) return false;
  try { await h.requestAuthorization({ toRead: ['HKQuantityTypeIdentifierHeartRate', 'HKWorkoutTypeIdentifier'] }); return true; } catch { return false; }
}
/* average and max heart rate between two times */
export async function heartRate(start: Date, end: Date): Promise<{ avg: number; max: number } | null> {
  const h = hk(); if (!h) return null;
  try {
    const samples = await h.queryQuantitySamples('HKQuantityTypeIdentifierHeartRate', { limit: 0, unit: 'count/min', filter: { date: { startDate: start, endDate: end } } });
    if (!samples?.length) return null;
    const v = samples.map((x: any) => x.quantity).filter((x: number) => x > 30 && x < 240);
    if (!v.length) return null;
    return { avg: Math.round(v.reduce((a: number, b: number) => a + b, 0) / v.length), max: Math.round(Math.max(...v)) };
  } catch { return null; }
}
export type HealthRun = { id: string; startISO: string; km: number; sec: number; hrAvg?: number; hrMax?: number; route?: number[][] };
/* running workouts from Apple Health (e.g. recorded on an Apple Watch) since a date */
export async function recentRuns(since: Date): Promise<HealthRun[]> {
  const h = hk(); if (!h) return [];
  try {
    const ws = await h.queryWorkoutSamples({ limit: 50, ascending: false, filter: { workoutActivityType: RUNNING, date: { startDate: since, endDate: new Date() } } });
    const out: HealthRun[] = [];
    for (const w of ws || []) {
      const dist = w.totalDistance, dur = w.duration;
      const km = dist ? (/km/i.test(dist.unit) ? dist.quantity : /mi/i.test(dist.unit) ? dist.quantity * 1.609344 : dist.quantity / 1000) : 0;
      const sec = dur ? (/min/i.test(dur.unit) ? dur.quantity * 60 : /hr|h$/i.test(dur.unit) ? dur.quantity * 3600 : dur.quantity) : (+new Date(w.endDate) - +new Date(w.startDate)) / 1000;
      if (km < 0.5) continue;
      let hrAvg, hrMax;
      try { const st = await w.getStatistic('HKQuantityTypeIdentifierHeartRate', 'count/min'); hrAvg = st?.averageQuantity?.quantity ? Math.round(st.averageQuantity.quantity) : undefined; hrMax = st?.maximumQuantity?.quantity ? Math.round(st.maximumQuantity.quantity) : undefined; } catch {}
      let route: number[][] | undefined;
      try { const rs = await w.getWorkoutRoutes(); const locs = (rs || []).flatMap((r: any) => r.locations || []); if (locs.length > 1) route = locs.map((l: any) => [l.latitude, l.longitude, +new Date(l.date)]); } catch {}
      out.push({ id: 'hk-' + w.uuid, startISO: new Date(w.startDate).toISOString(), km: Math.round(km * 100) / 100, sec, hrAvg, hrMax, route });
    }
    return out;
  } catch { return []; }
}
