// App state: settings, runs and plan adjustments, persisted on the phone with AsyncStorage.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type Feel = 'Easy' | 'Just right' | 'Hard' | 'Too hard';
export type Run = {
  id: string; date: string; t?: string; km: number; sec: number; name: string;
  src: 'GPS' | 'Manual' | 'Apple Health' | 'GPX import'; splits?: number[]; key?: string; feel?: Feel;
  q?: { pace: number; target: number }; easy?: { pace: number; fastest: number };
  hrAvg?: number; hrMax?: number; startISO?: string;
};
export type Settings = {
  race: string; date: string; goalMode: 'finish' | 'time'; goal: string; level: 'new' | 'some' | 'regular';
  returning: boolean; runs: number; weekKm: number; longKm: number; recentDist: string; recentT: string;
  maxMins: number; style: 'cautious' | 'standard' | 'ambitious'; strength: 'home' | 'gym' | 'off';
  checkEvery: number; start: string; voice: boolean; autoPause: boolean; onboarded: boolean;
  age?: number; maxHr?: number; health: boolean;
};
export type Pause = { active: boolean; from: string; reason: 'ill' | 'injured' | 'holiday' | 'busy' } | null;

export type State = {
  settings: Settings; runs: Run[]; done: Record<string, true | 'skip'>; ease: Record<number, number>;
  mods: Record<string, 'short' | 'easy' | 'skip'>; fitAdj: number; seen: Record<string, true>;
  coachLog: { date: string; title: string }[]; checkin: { runs: number; date: string };
  strengthDone: Record<string, true>; pause: Pause;
};

export const DEFAULT_SETTINGS: Settings = {
  race: 'Half marathon', date: '', goalMode: 'finish', goal: '', level: 'some', returning: false, runs: 3, weekKm: 10,
  longKm: 6, recentDist: '', recentT: '', maxMins: 60, style: 'standard', strength: 'home', checkEvery: 3, start: '',
  voice: true, autoPause: true, onboarded: false, health: false
};

type Actions = {
  set: (fn: (s: State) => Partial<State>) => void;
  patchSettings: (p: Partial<Settings>) => void;
  addRun: (r: Run) => void;
  removeRun: (id: string) => Run | undefined;
  reset: () => void;
};

const initial: State = {
  settings: DEFAULT_SETTINGS, runs: [], done: {}, ease: {}, mods: {}, fitAdj: 1, seen: {}, coachLog: [],
  checkin: { runs: 0, date: '' }, strengthDone: {}, pause: null
};

export const useStore = create<State & Actions>()(
  persist(
    (set, get) => ({
      ...initial,
      set: fn => set(s => fn(s)),
      patchSettings: p => set(s => ({ settings: { ...s.settings, ...p } })),
      addRun: r => set(s => ({ runs: s.runs.some(x => x.id === r.id) ? s.runs : [...s.runs, r] })),
      removeRun: id => { const r = get().runs.find(x => x.id === id); set(s => ({ runs: s.runs.filter(x => x.id !== id) })); return r; },
      reset: () => set(() => ({ ...initial }))
    }),
    {
      name: 'runcoach-state',
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      merge: (persisted: any, current) => ({ ...current, ...persisted, settings: { ...DEFAULT_SETTINGS, ...(persisted?.settings || {}) } })
    }
  )
);

/* GPS tracks are kept separately (they're big) */
export const tracks = {
  put: (id: string, pts: number[][]) => AsyncStorage.setItem('track:' + id, JSON.stringify(pts)).catch(() => {}),
  get: async (id: string): Promise<number[][] | null> => { try { const v = await AsyncStorage.getItem('track:' + id); return v ? JSON.parse(v) : null; } catch { return null; } },
  del: (id: string) => AsyncStorage.removeItem('track:' + id).catch(() => {}),
  all: async () => { const keys = (await AsyncStorage.getAllKeys()).filter(k => k.startsWith('track:')); const out: Record<string, any> = {}; for (const [k, v] of await AsyncStorage.multiGet(keys)) if (v) out[k.slice(6)] = JSON.parse(v); return out; }
};
