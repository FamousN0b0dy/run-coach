// Live run screen: map, big numbers, guided steps, pace band, hold-to-finish.
import { router } from 'expo-router';
import { useState, useSyncExternalStore } from 'react';
import { Pressable, Text, View } from 'react-native';
import { MapView, Polyline } from '@/components/map';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { brand, Btn } from '@/components/ui';
import * as Health from '@/lib/health';
import { fmtP, fmtT, pr } from '@/lib/model';
import { tracks, useStore } from '@/lib/store';
import * as T from '@/lib/tracker';

export default function Live() {
  useSyncExternalStore(T.subscribe, T.getVersion);
  const rec = T.getRec(), insets = useSafeAreaInsets(), s = useStore();
  const [holding, setHolding] = useState(false);
  const count = T.countdownLeft(); // the tracker waits for a GPS lock, then counts in 3-2-1

  if (!rec) return <View style={{ flex: 1, backgroundColor: brand.ink }} />;
  const el = T.elapsedMs() / 1000, km = rec.dist / 1000, cp = T.curPace(), cur = T.currentStep();
  const last = rec.pts[rec.pts.length - 1];

  const finish = async () => {
    const out = await T.finishRun(); if (!out) { router.back(); return; }
    let run: any = out.run;
    if (s.settings.health) { const hr = await Health.heartRate(new Date(run.startISO), new Date(+new Date(run.startISO) + run.sec * 1000 + 60000)); if (hr) run = { ...run, hrAvg: hr.avg, hrMax: hr.max }; }
    await tracks.put(run.id, out.pts);
    useStore.getState().addRun(run);
    if (run.key) useStore.getState().set(st => ({ done: { ...st.done, [run.key]: true } }));
    router.replace({ pathname: '/activity/[id]', params: { id: run.id, fresh: '1' } });
  };
  const target = cur?.st?.p;
  let off = 0;
  if (target && cp) { const lo = Array.isArray(target) ? target[0] : target * 0.97, hi = Array.isArray(target) ? target[1] : target * 1.03; off = cp < lo ? (cp - lo) / lo : cp > hi ? (cp - hi) / hi : 0; }

  return (
    <View style={{ flex: 1, backgroundColor: brand.ink }}>
      <MapView style={{ flex: 1 }} showsUserLocation followsUserLocation userInterfaceStyle="dark"
        initialRegion={last ? { latitude: last[0], longitude: last[1], latitudeDelta: 0.01, longitudeDelta: 0.01 } : undefined}>
        {rec.pts.length > 1 ? <Polyline coordinates={rec.pts.map(p => ({ latitude: p[0], longitude: p[1] }))} strokeColor={brand.coral} strokeWidth={5} /> : null}
      </MapView>
      <View style={{ backgroundColor: rec.paused ? '#5a6178' : brand.blue, padding: 18, paddingBottom: insets.bottom + 16, gap: 8 }}>
        <Text style={{ color: '#fff', opacity: 0.85, fontSize: 13 }}>{rec.acc <= 25 ? `GPS good (±${Math.round(rec.acc)} m)` : 'GPS weak…'} · {rec.mode === 'background' ? 'tracks with the screen locked' : 'keep the app open'}</Text>
        {rec.steps ? (
          <View style={{ backgroundColor: 'rgba(255,255,255,.15)', borderRadius: 12, padding: 10 }}>
            {cur?.st ? <>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ color: '#fff', fontWeight: '700', fontSize: 17, flex: 1 }}>{cur.st.t}</Text><Text style={{ color: '#fff', fontWeight: '900', fontSize: 26, fontVariant: ['tabular-nums'] }}>{fmtT(cur.left)}</Text></View>
              <Text style={{ color: '#fff', opacity: 0.85 }}>{cur.st.p ? 'Target ' + pr(cur.st.p) : cur.st.walk ? 'Walk' : 'Easy jog'}{rec.steps[cur.i + 1] ? ' · then ' + rec.steps[cur.i + 1].t : ''}</Text>
            </> : <Text style={{ color: '#fff', fontWeight: '700' }}>Session complete. Cool down, or hold Finish to save.</Text>}
          </View>) : null}
        <View style={{ flexDirection: 'row' }}>
          <Stat big v={km.toFixed(2)} l="km" /><Stat big v={fmtT(el)} l="time" />
        </View>
        <View style={{ flexDirection: 'row' }}>
          <Stat v={rec.paused ? (rec.auto ? 'Auto-paused' : 'Paused') : fmtP(cp)} l="current pace" /><Stat v={km > 0.05 ? fmtP(el / km) : '–'} l="average pace" />
        </View>
        {target && cp && !rec.paused ? (
          <View accessibilityLabel={off < -0.02 ? 'Faster than target' : off > 0.02 ? 'Slower than target' : 'On target'} style={{ height: 22, justifyContent: 'center' }}>
            <View style={{ height: 8, borderRadius: 4, backgroundColor: '#ffffff55' }} />
            <View style={{ position: 'absolute', left: `${Math.max(4, Math.min(96, 50 - off * 400))}%`, width: 16, height: 16, marginLeft: -8, borderRadius: 8, backgroundColor: brand.ink, borderWidth: 3, borderColor: '#fff' }} />
          </View>) : null}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Btn title={rec.paused ? 'Resume' : 'Pause'} kind="ghost" style={{ flex: 1, backgroundColor: '#fff' }} onPress={() => T.togglePause()} disabled={!rec.started} />
          {rec.steps ? <Btn title="Next step" kind="ghost" style={{ flex: 1, borderColor: '#ffffff99' }} onPress={T.skipStep} /> : null}
          <Pressable accessibilityRole="button" accessibilityLabel="Hold to finish" delayLongPress={900} onPressIn={() => setHolding(true)} onPressOut={() => setHolding(false)}
            onLongPress={() => { setHolding(false); if (rec.started) finish(); else T.cancelRun().then(() => router.back()); }}
            style={{ flex: 1, minHeight: 50, borderRadius: 12, backgroundColor: holding ? '#c23a1c' : brand.coral, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontWeight: '800' }}>{holding ? 'Keep holding…' : rec.started ? 'Hold to finish' : 'Hold to cancel'}</Text>
          </Pressable>
        </View>
      </View>
      {!rec.started ? (
        <View style={{ position: 'absolute', inset: 0, backgroundColor: 'rgba(12,16,32,.92)', alignItems: 'center', justifyContent: 'center', padding: 30, gap: 16 }}>
          {count > 0 ? <Text style={{ color: '#fff', fontSize: 140, fontWeight: '900' }}>{count}</Text> : <>
            <Text style={{ color: '#fff', fontSize: 28, fontWeight: '800' }}>Finding GPS…</Text>
            <Text style={{ color: '#fff', opacity: 0.8, textAlign: 'center' }}>Stand still somewhere open for a few seconds.</Text>
            <Btn title="Start anyway" kind="ghost" style={{ backgroundColor: '#fff', alignSelf: 'stretch' }} onPress={T.startCountdown} />
            <Btn title="Cancel" kind="ghost" style={{ alignSelf: 'stretch', borderColor: '#ffffff66' }} onPress={() => T.cancelRun().then(() => router.back())} />
          </>}
        </View>) : null}
    </View>
  );
}
function Stat({ v, l, big }: { v: string; l: string; big?: boolean }) {
  return <View style={{ flex: 1 }}><Text style={{ color: '#fff', fontSize: big ? 56 : 28, fontWeight: '900', fontVariant: ['tabular-nums'] }} adjustsFontSizeToFit numberOfLines={1}>{v}</Text><Text style={{ color: '#fff', opacity: 0.8, fontSize: 13 }}>{l}</Text></View>;
}
