// Options for one planned run: run it, shorten, swap for easy, skip, or mark done.
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Text } from 'react-native';

import { tagFor } from '@/components/session';
import { Choice, H1, Muted, Sheet, useColors } from '@/components/ui';
import { buildPlan, fmtT, pr, status, stepsSec } from '@/lib/model';
import { useStore } from '@/lib/store';

export default function SessionOptions() {
  const { key } = useLocalSearchParams<{ key: string }>(), s = useStore(), c = useColors();
  const plan = useMemo(() => buildPlan(s), [s]);
  const [w, i] = String(key).split('-').map(Number), wk = plan.weeks[w], x = wk?.ss[i];
  if (!x) return <Sheet><Muted>Session not found.</Muted></Sheet>;
  const st = status(s, wk)[i];
  const mod = (v?: 'short' | 'easy' | 'skip') => { s.set(z => { const m = { ...z.mods }; if (v) m[key] = v; else delete m[key]; return { mods: m }; }); router.back(); };
  const tick = () => { s.set(z => { const d = { ...z.done }; if (st.done) { if (st.run) d[key] = 'skip'; else delete d[key]; } else d[key] = true; return { done: d }; }); router.back(); };
  return (
    <Sheet>
      {tagFor(x)}
      <H1>{x.n}</H1>
      <Muted>≈ {x.km} km · {fmtT(stepsSec(x.steps))}</Muted>
      {x.why ? <Text style={{ color: c.ink, lineHeight: 21 }}>{x.why}</Text> : null}
      {x.steps.map((y: any, j: number) => <Text key={j} style={{ color: c.ink }}>{j + 1}. {y.t} <Text style={{ color: c.mute }}>· {pr(y.p)}</Text></Text>)}
      {!x.skipped ? <Choice title="Run it now" sub="Start with voice guidance" onPress={() => { router.back(); router.push({ pathname: '/start', params: { key } }); }} /> : null}
      {x.mod ? <Choice title="Undo my change" sub="Back to the planned session" onPress={() => mod()} /> : x.ty !== 'race' ? <>
        <Choice title="Make it shorter" sub="About 30% less, for when you’re short on time" onPress={() => mod('short')} />
        {x.ty !== 'e' ? <Choice title="Swap for an easy run" sub="When you’re tired or something feels off" onPress={() => mod('easy')} /> : null}
        <Choice title="Skip it this week" sub="Won’t count as missed" onPress={() => mod('skip')} />
      </> : null}
      {!x.skipped ? <Choice title={st.done ? 'Mark as not done' : 'Mark as done'} sub={st.done ? undefined : 'If you did it without the app'} onPress={tick} /> : null}
    </Sheet>
  );
}
