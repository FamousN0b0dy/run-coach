// Run detail / post-run summary: stats, route map, splits, heart rate, feel rating.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { MapView, Marker, Polyline } from '@/components/map';

import { Body, brand, Btn, H1, Muted, Row, Seg, Sheet, Tag, useColors } from '@/components/ui';
import { fmtP, fmtT, pd, r2 } from '@/lib/model';
import { Feel, tracks, useStore } from '@/lib/store';

export default function Activity() {
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>(), c = useColors();
  const r = useStore(s => s.runs.find(x => x.id === id)), set = useStore(s => s.set);
  const [pts, setPts] = useState<number[][] | null>(null);
  useEffect(() => { if (id) tracks.get(id).then(setPts); }, [id]);
  if (!r) return <Sheet><Muted>Run not found.</Muted></Sheet>;
  const note = r.q ? (r.q.pace / r.q.target < 0.97 ? 'You ran the hard parts quicker than target. Great, as long as it felt controlled.' : r.q.pace / r.q.target > 1.05 ? 'The hard parts were slower than target. That happens on tough days. Rate how it felt and the plan will adjust.' : 'You nailed the target pace on the hard parts.')
    : r.easy && r.easy.pace < r.easy.fastest * 0.97 ? 'That was quicker than easy pace. Slowing down on easy days will make you faster on race day.' : r.key ? 'Session complete and ticked off your plan.' : 'Nice work. It’s counted towards your week.';
  const sp = r.splits || [], min = Math.min(...sp), max = Math.max(...sp);
  const coords = (pts || []).map(p => ({ latitude: p[0], longitude: p[1] }));
  const setFeel = (f: Feel) => set(s => ({ runs: s.runs.map(x => x.id === r.id ? { ...x, feel: f } : x) }));

  return (
    <Sheet>
      {fresh ? <Tag label="Run saved" tone="coral" /> : null}
      <H1>{r.name}</H1>
      <Muted>{pd(r.date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}{r.t ? ' · ' + r.t : ''} · {r.src}</Muted>
      <Row style={{ justifyContent: 'space-between', marginVertical: 6 }}>
        {[[String(r2(r.km)), 'km'], [fmtT(r.sec), 'time'], [fmtP(r.sec / r.km), 'avg /km'], ...(r.hrAvg ? [[String(r.hrAvg), 'avg bpm']] : [])].map(([v, l]) => (
          <View key={l}><Text style={{ fontSize: 26, fontWeight: '800', color: c.ink }}>{v}</Text><Muted>{l}</Muted></View>))}
      </Row>
      {fresh ? <Body>{note}</Body> : null}
      <Text style={{ color: c.ink, fontWeight: '700', marginTop: 6 }}>How did it feel? <Text style={{ fontWeight: '400', color: c.mute }}>Your answer tunes the plan.</Text></Text>
      <Seg options={(['Easy', 'Just right', 'Hard', 'Too hard'] as Feel[]).map(f => ({ l: f, v: f }))} value={r.feel as Feel} onChange={setFeel} />
      {coords.length > 1 ? (
        <MapView style={{ height: 240, borderRadius: 14, marginTop: 6 }} initialRegion={{ latitude: coords[0].latitude, longitude: coords[0].longitude, latitudeDelta: 0.02, longitudeDelta: 0.02 }}
          onMapReady={() => {}} scrollEnabled={false}>
          <Polyline coordinates={coords} strokeColor={brand.coral} strokeWidth={5} />
          <Marker coordinate={coords[0]} pinColor="green" /><Marker coordinate={coords[coords.length - 1]} pinColor="blue" />
        </MapView>) : null}
      {r.q ? <Body>Hard efforts: {fmtP(r.q.pace)}/km vs target {fmtP(r.q.target)}/km</Body> : null}
      {r.hrMax ? <Muted>Heart rate: average {r.hrAvg} bpm, max {r.hrMax} bpm</Muted> : null}
      {sp.length ? <View style={{ gap: 4, marginTop: 6 }}>{sp.map((x, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ width: 44, color: c.ink }}>Km {i + 1}</Text>
          <View style={{ flex: 1, height: 14, borderRadius: 4, backgroundColor: c.soft }}><View style={{ width: `${max === min ? 100 : 55 + 45 * (max - x) / (max - min)}%`, height: 14, borderRadius: 4, backgroundColor: x === min && sp.length > 1 ? c.coral : c.blue }} /></View>
          <Text style={{ width: 52, textAlign: 'right', color: c.ink }}>{fmtP(x)}</Text>
        </View>))}</View> : null}
      <Row style={{ marginTop: 12 }}>
        <Btn title="Done" onPress={() => router.back()} style={{ flex: 1 }} />
        <Btn kind="ghost" title="Delete" onPress={() => { useStore.getState().removeRun(r.id); tracks.del(r.id); router.back(); }} />
      </Row>
    </Sheet>
  );
}
