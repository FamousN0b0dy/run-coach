// Pulls runs recorded in Apple Health (e.g. on an Apple Watch) into the app.
import * as Health from './health';
import { addD, today, ymd } from './model';
import { tracks, useStore } from './store';

/* Apple Health import: runs from an Apple Watch or another app, skipping ones already recorded here */
export async function importHealthRuns() {
  const st = useStore.getState();
  const since = addD(today(), -45);
  const hr = await Health.recentRuns(since); if (!hr.length) return 0;
  let n = 0;
  for (const h of hr) {
    if (st.runs.some(r => r.id === h.id)) continue;
    const start = new Date(h.startISO);
    if (st.runs.some(r => r.startISO && Math.abs(+new Date(r.startISO) - +start) < 10 * 60000)) continue; // same run recorded in the app
    const pad = (x: number) => String(x).padStart(2, '0');
    useStore.getState().addRun({ id: h.id, date: ymd(start), t: `${pad(start.getHours())}:${pad(start.getMinutes())}`, startISO: h.startISO, km: h.km, sec: h.sec, name: 'Apple Health run', src: 'Apple Health', hrAvg: h.hrAvg, hrMax: h.hrMax });
    if (h.route) tracks.put(h.id, h.route);
    n++;
  }
  return n;
}
