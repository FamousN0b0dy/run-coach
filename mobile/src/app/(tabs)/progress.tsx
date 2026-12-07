// Progress: predicted time, weekly distance, paces, plan changes, and settings.
import { File, Paths } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useMemo, useState } from 'react';
import { Alert, Switch, Text, View } from 'react-native';

import { Btn, Card, Field, H2, Muted, Row, Screen, Seg, useColors } from '@/components/ui';
import * as Health from '@/lib/health';
import { buildPlan, curIdx, fmtD, fmtP, fmtT, monday, pd, pr, r1, today, weekRuns, ymd } from '@/lib/model';
import { DEFAULT_SETTINGS, tracks, useStore } from '@/lib/store';

export default function Progress() {
  const s = useStore(), c = useColors(), plan = useMemo(() => buildPlan(s), [s]), ci = curIdx(plan), F = plan.info.F, P = plan.weeks[ci].P;
  const max = Math.max(...plan.weeks.map(w => Math.max(w.km, weekRuns(s, w).reduce((a, r) => a + r.km, 0))), 1);
  const [age, setAge] = useState(s.settings.age ? String(s.settings.age) : ''), [hk, setHk] = useState('');
  const adj = +s.fitAdj || 1;
  const strengthDone = Object.keys(s.strengthDone).length;

  return (
    <Screen title="Progress">
      <Card>
        <Muted>Predicted half marathon today</Muted>
        <Text style={{ fontSize: 56, fontWeight: '900', color: c.ink, fontVariant: ['tabular-nums'] }}>{fmtT(F.cur)}</Text>
        <Muted>{s.settings.goalMode === 'time' ? `Goal ${fmtT(F.tgt)}. ${F.ambitious ? `Ambitious for ${plan.weeks.length} weeks: around ${fmtT(F.reach)} is realistic.` : 'On track if you keep doing the sessions.'}` : `By race day you could be close to ${fmtT(F.tgt)}.`}</Muted>
        <Muted>{adj === 1 ? 'Adapts as you complete sessions and rate how they felt.' : `Adapted ${adj < 1 ? 'quicker' : 'gentler'} by ${Math.abs(r1((adj - 1) * 100))}% from your runs.`}</Muted>
      </Card>
      <Card>
        <H2>Weekly distance</H2><Muted>Pale bar is planned, coral is what you ran. {strengthDone} strength session{strengthDone === 1 ? '' : 's'} done.</Muted>
        {plan.weeks.map(w => { const a = weekRuns(s, w).reduce((x, r) => x + r.km, 0); return (
          <View key={w.w} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ width: 34, color: c.ink, fontWeight: w.w === ci ? '800' : '400' }}>W{w.w + 1}</Text>
            <View style={{ flex: 1, height: 16, borderRadius: 4, backgroundColor: c.soft, overflow: 'hidden' }}>
              <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${w.km / max * 100}%`, backgroundColor: c.blue + '44' }} />
              <View style={{ position: 'absolute', left: 0, top: 3, bottom: 3, width: `${Math.min(100, a / max * 100)}%`, backgroundColor: c.coral, borderRadius: 3 }} />
            </View>
            <Text style={{ width: 70, textAlign: 'right', color: c.ink }}>{r1(a)}/{w.km}</Text>
          </View>); })}
      </Card>
      <Card>
        <H2>This week’s paces</H2>
        {[['Easy', pr(P.easy)], ['Long run', pr(P.long)], ['Half-marathon pace', fmtP(P.hm) + '/km'], ['Tempo', fmtP(P.tempo) + '/km'], ['Intervals', fmtP(P.int) + '/km']].map(([a, b]) => (
          <Row key={a} style={{ justifyContent: 'space-between', paddingVertical: 4 }}><Text style={{ color: c.ink }}>{a}</Text><Text style={{ color: c.ink, fontWeight: '700' }}>{b}</Text></Row>))}
        {s.coachLog.length ? <><H2 style={{ marginTop: 8 }}>Plan changes</H2>{s.coachLog.slice(-8).map((x, i) => <Muted key={i}>{fmtD(pd(x.date))}: {x.title}</Muted>)}</> : null}
      </Card>

      <Card>
        <H2>Settings</H2>
        <Btn kind="ghost" title="Edit my plan" onPress={() => router.push({ pathname: '/onboarding', params: { edit: '1' } })} />
        <Btn kind="ghost" title="Check in now" onPress={() => router.push('/checkin')} />
        <Text style={{ color: c.ink, fontWeight: '600', marginTop: 6 }}>Check-ins</Text>
        <Seg options={[{ l: 'Every 3 runs', v: 3 }, { l: 'Every 6', v: 6 }, { l: 'Off', v: 0 }]} value={s.settings.checkEvery} onChange={v => s.patchSettings({ checkEvery: v })} />
        <Text style={{ color: c.ink, fontWeight: '600', marginTop: 6 }}>Strength sessions</Text>
        <Seg options={[{ l: 'At home', v: 'home' as const }, { l: 'In the gym', v: 'gym' as const }, { l: 'Off', v: 'off' as const }]} value={s.settings.strength} onChange={v => s.patchSettings({ strength: v })} />
        <Toggle label="Voice cues during runs" value={s.settings.voice} onChange={v => s.patchSettings({ voice: v })} />
        <Toggle label="Auto-pause on free runs" value={s.settings.autoPause} onChange={v => s.patchSettings({ autoPause: v })} />
        <Toggle label="Use Apple Health (heart rate, Apple Watch runs)" value={s.settings.health} onChange={async v => {
          if (!v) { s.patchSettings({ health: false }); return; }
          const ok = await Health.connect();
          if (ok) { s.patchSettings({ health: true }); setHk(''); } else setHk('Apple Health isn’t available in this version of the app. It works in the installed (TestFlight) build, not in Expo Go.');
        }} />
        {hk ? <Muted style={{ color: c.coral }}>{hk}</Muted> : null}
        <Field label="Age (for heart-rate zones, optional)" value={age} onChangeText={t => { setAge(t); const n = parseInt(t, 10); s.patchSettings({ age: n > 10 && n < 100 ? n : undefined }); }} keyboardType="decimal-pad" />
        <Row style={{ marginTop: 6 }}>
          <Btn small kind="ghost" title="Reset adapted paces" onPress={() => s.set(() => ({ fitAdj: 1 }))} />
          <Btn small kind="ghost" title="Restart plan this week" onPress={() => Alert.alert('Restart plan?', 'Your plan starts again from this week. Your runs are kept.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Restart', onPress: () => s.set(st => ({ settings: { ...st.settings, start: ymd(monday(today())) }, done: {}, ease: {}, mods: {} })) }])} />
        </Row>
        <Row>
          <Btn small kind="ghost" title="Export backup" onPress={exportBackup} />
          <Btn small kind="ghost" title="Restore backup" onPress={restoreBackup} />
        </Row>
        <Muted>Everything is stored on this phone. Export a backup now and then (to Files or iCloud Drive).</Muted>
      </Card>
    </Screen>
  );
}
function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  const c = useColors();
  return <Row style={{ justifyContent: 'space-between', paddingVertical: 4, flexWrap: 'nowrap' }}><Text style={{ color: c.ink, flex: 1 }}>{label}</Text><Switch value={value} onValueChange={onChange} /></Row>;
}
async function exportBackup() {
  const st = useStore.getState();
  const data = { app: 'run-coach', v: 3, state: { settings: st.settings, runs: st.runs, done: st.done, ease: st.ease, mods: st.mods, fitAdj: st.fitAdj, seen: st.seen, coachLog: st.coachLog, checkin: st.checkin, strengthDone: st.strengthDone, pause: st.pause }, tracks: await tracks.all() };
  const f = new File(Paths.cache, `run-coach-backup-${ymd(today())}.json`);
  if (f.exists) f.delete();
  f.create(); f.write(JSON.stringify(data));
  await Sharing.shareAsync(f.uri, { mimeType: 'application/json', dialogTitle: 'Save your Run Coach backup' });
}
async function restoreBackup() {
  const res = await DocumentPicker.getDocumentAsync({ type: 'application/json', copyToCacheDirectory: true });
  if (res.canceled) return;
  try {
    const d = JSON.parse(await new File(res.assets[0].uri).text());
    if (d.app !== 'run-coach' || !d.state) throw new Error('bad');
    useStore.getState().set(() => ({ ...d.state, settings: { ...DEFAULT_SETTINGS, ...d.state.settings } })); // also accepts backups from the web app
    for (const [k, v] of Object.entries(d.tracks || {})) await tracks.put(k, v as any);
    Alert.alert('Backup restored');
  } catch { Alert.alert('That file isn’t a Run Coach backup.'); }
}
