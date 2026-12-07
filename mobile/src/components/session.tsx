// One planned session (run or strength) in a week list.
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { fmtD, fmtT, pd, pr, r2, Session, stepsSec } from '@/lib/model';
import { useStore } from '@/lib/store';
import { Muted, Tag, Tick, useColors } from './ui';

export const tagFor = (s: Session) => s.ty === 'q' ? <Tag label="Quality" tone="coral" /> : s.ty === 'l' ? <Tag label="Long" /> : s.ty === 'race' ? <Tag label="Race" tone="coral" /> : <Tag label="Easy" />;

export function SessionRow({ wk, s, i, st }: { wk: number; s: Session; i: number; st: { done: boolean; skipped: boolean; run: any } }) {
  const c = useColors(), set = useStore(x => x.set), key = `${wk}-${i}`;
  const toggle = () => set(x => { const d = { ...x.done }; if (st.done) { if (st.run) d[key] = 'skip'; else delete d[key]; } else d[key] = true; return { done: d }; });
  return (
    <View style={{ flexDirection: 'row', gap: 12, paddingVertical: 12, borderTopWidth: 0.5, borderColor: c.line, opacity: st.skipped ? 0.45 : 1 }}>
      <Tick done={st.done} onPress={toggle} label={`Mark ${s.n} ${st.done ? 'not done' : 'done'}`} />
      <Pressable style={{ flex: 1, gap: 3 }} onPress={() => router.push({ pathname: '/session/[key]', params: { key } })} accessibilityRole="button" accessibilityLabel={`${s.n}, about ${s.km} kilometres. Options`}>
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>{tagFor(s)}<Text style={{ color: c.ink, fontWeight: '700', fontSize: 16 }}>{s.n}</Text></View>
        <Muted>≈ {s.km} km · {fmtT(stepsSec(s.steps))}</Muted>
        {s.steps.map((x: any, j: number) => <Text key={j} style={{ color: c.ink, fontSize: 14 }}>{j + 1}. {x.t} <Text style={{ color: c.mute }}>· {pr(x.p)}</Text></Text>)}
        {st.run ? <Text style={{ color: c.mute, fontSize: 12 }}>Done: {st.run.name} · {r2(st.run.km)} km · {fmtD(pd(st.run.date))}</Text> : st.skipped ? <Text style={{ color: c.coral, fontSize: 12, fontWeight: '600' }}>Skipped</Text> : null}
      </Pressable>
      <Text style={{ color: c.mute, fontSize: 22 }}>›</Text>
    </View>
  );
}

export function StrengthRow({ x }: { x: any }) {
  const c = useColors(), done = useStore(s => !!s.strengthDone[x.id]), set = useStore(s => s.set);
  const toggle = () => set(s => { const d = { ...s.strengthDone }; if (d[x.id]) delete d[x.id]; else d[x.id] = true; return { strengthDone: d }; });
  return (
    <View style={{ flexDirection: 'row', gap: 12, paddingVertical: 12, borderTopWidth: 0.5, borderColor: c.line }}>
      <Tick done={done} onPress={toggle} label={`Mark ${x.n} ${done ? 'not done' : 'done'}`} />
      <Pressable style={{ flex: 1, gap: 3 }} onPress={() => router.push({ pathname: '/strength/[id]', params: { id: x.id } })} accessibilityRole="button">
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}><Tag label="Strength" tone="ok" /><Text style={{ color: c.ink, fontWeight: '700', fontSize: 16 }}>{x.n.replace('Strength: ', '')}</Text></View>
        <Muted>{x.min} min · {x.ex.length} exercises · {x.place === 'gym' ? 'gym' : 'at home'}</Muted>
      </Pressable>
      <Text style={{ color: c.mute, fontSize: 22 }}>›</Text>
    </View>
  );
}
