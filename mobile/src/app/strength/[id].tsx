// A strength session: exercises with doses and coaching cues, tick each off.
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Btn, H1, Muted, Sheet, Tick, useColors } from '@/components/ui';
import { buildPlan } from '@/lib/model';
import { useStore } from '@/lib/store';

export default function Strength() {
  const { id } = useLocalSearchParams<{ id: string }>(), s = useStore(), c = useColors();
  const plan = useMemo(() => buildPlan(s), [s]);
  const x = plan.weeks.flatMap(w => w.strength).find((y: any) => y.id === id);
  const [ticks, setTicks] = useState<Record<number, boolean>>({});
  if (!x) return <Sheet><Muted>Session not found.</Muted></Sheet>;
  const done = !!s.strengthDone[x.id];
  return (
    <Sheet>
      <H1>{x.n.replace('Strength: ', 'Strength · ')}</H1>
      <Muted>{x.min} min · {x.place === 'gym' ? 'gym' : 'at home'} · {x.why}</Muted>
      <Muted>Best done after an easy run or on a rest day, not the day before your long run or hard session. Stop any exercise that causes pain.</Muted>
      {x.ex.map((e: any, i: number) => (
        <Pressable key={i} onPress={() => setTicks(t => ({ ...t, [i]: !t[i] }))} style={{ flexDirection: 'row', gap: 12, paddingVertical: 10, borderTopWidth: 0.5, borderColor: c.line }} accessibilityRole="checkbox" accessibilityState={{ checked: !!ticks[i] }}>
          <Tick done={!!ticks[i]} onPress={() => setTicks(t => ({ ...t, [i]: !t[i] }))} label={e.n} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: c.ink, fontWeight: '700', fontSize: 16 }}>{e.n} <Text style={{ color: c.blue }}>{e.dose}</Text></Text>
            <Muted>{e.cue}</Muted>
          </View>
        </Pressable>))}
      <Btn title={done ? 'Mark as not done' : 'Session done'} onPress={() => { s.set(st => { const d = { ...st.strengthDone }; if (d[x.id]) delete d[x.id]; else d[x.id] = true; return { strengthDone: d }; }); router.back(); }} />
    </Sheet>
  );
}
