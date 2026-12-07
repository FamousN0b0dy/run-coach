// History: every run, plus logging by hand and importing from Apple Health.
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Btn, Card, Muted, Row, Screen, useColors } from '@/components/ui';
import { fmtD, fmtP, fmtT, pd, r1, r2 } from '@/lib/model';
import { useStore } from '@/lib/store';
import { importHealthRuns } from '@/lib/sync';

export default function History() {
  const runs = useStore(s => s.runs), health = useStore(s => s.settings.health), c = useColors();
  const [msg, setMsg] = useState('');
  const sorted = runs.slice().sort((a, b) => (b.date + (b.t || '')).localeCompare(a.date + (a.t || '')));
  return (
    <Screen title="History" sub={`${runs.length} run${runs.length === 1 ? '' : 's'} · ${r1(runs.reduce((a, r) => a + r.km, 0))} km in total`}>
      <Row>
        <Btn small kind="ghost" title="Log a run by hand" onPress={() => router.push('/log')} />
        {health ? <Btn small kind="ghost" title="Import from Apple Health" onPress={async () => { const n = await importHealthRuns(); setMsg(n ? `Imported ${n} run${n === 1 ? '' : 's'}.` : 'No new runs in Apple Health.'); }} /> : null}
      </Row>
      {msg ? <Muted>{msg}</Muted> : null}
      <Card>
        {sorted.length ? sorted.map(r => (
          <Pressable key={r.id} onPress={() => router.push({ pathname: '/activity/[id]', params: { id: r.id } })} accessibilityRole="button"
            style={{ paddingVertical: 10, borderTopWidth: 0.5, borderColor: c.line, flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: c.ink, fontWeight: '700', fontSize: 16 }}>{r.name}</Text>
              <Muted>{fmtD(pd(r.date))} · {r2(r.km)} km · {fmtT(r.sec)} · {fmtP(r.sec / r.km)}/km{r.hrAvg ? ` · ${r.hrAvg} bpm` : ''}{r.feel ? ' · ' + r.feel : ''}</Muted>
              <Text style={{ color: c.mute, fontSize: 12 }}>{r.src}</Text>
            </View>
            <Text style={{ color: c.mute, fontSize: 22 }}>›</Text>
          </Pressable>)) : <Muted>No runs yet. Tap Run to record your first one.</Muted>}
      </Card>
    </Screen>
  );
}
