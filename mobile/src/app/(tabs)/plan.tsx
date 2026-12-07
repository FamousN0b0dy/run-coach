// Plan: the whole build at a glance, week by week, plus how it's built.
import { useMemo, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';

import { SessionRow, StrengthRow } from '@/components/session';
import { Card, H2, Muted, Screen, useColors } from '@/components/ui';
import { buildPlan, curIdx, fmtD, status } from '@/lib/model';
import { useStore } from '@/lib/store';

const RULES: [string, string, string?][] = [
  ['Single runs grow gradually', 'At most 10% (Cautious), 20% (Standard) or 30% (Ambitious) longer than your longest run in the past 30 days. Frandsen et al., BJSM 2025: bigger single-run jumps raised overuse injuries by 64%.', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12421110/'],
  ['Weekly distance builds steadily', 'About 10% a week, with a lighter week every 3–4 weeks. Nielsen et al.: novices increasing by more than 30% a week had more injuries.'],
  ['Long run capped', '35–50% of the week depending on runs per week, and 150 minutes (Daniels’ Running Formula).'],
  ['Hard running limited', 'Threshold ≤10% and intervals ≤8% of weekly distance per session (Daniels). About 80% of running time is easy (Muñoz, Seiler et al. 2014).', 'https://pubmed.ncbi.nlm.nih.gov/23752040/'],
  ['Two-week taper', 'Volume cut 41–60% while keeping some intensity (Bosquet et al. 2007 meta-analysis).', 'https://pubmed.ncbi.nlm.nih.gov/17762369/'],
  ['Strength twice a week', 'Strength training cut sports injuries to under a third (Lauersen et al. 2014) and improves running economy 2–8% (Blagrove et al. 2018).', 'https://pubmed.ncbi.nlm.nih.gov/24100287/'],
  ['Coming back after a break', 'Volume restarts lower the longer you were off; paces ease ~0.33% per day off (Coyle et al.: VO2max −7% after 21 days).']
];

export default function PlanTab() {
  const s = useStore(), c = useColors(), plan = useMemo(() => buildPlan(s), [s]), ci = curIdx(plan);
  const [open, setOpen] = useState<number>(ci), [how, setHow] = useState(false);
  const max = Math.max(...plan.weeks.map(w => w.km), 1);
  const peakLong = plan.info.peakLong;
  return (
    <Screen title={`Your ${plan.weeks.length}-week plan`} sub={`Builds to ≈ ${plan.info.peakKm} km a week and a ${peakLong} km long run`}>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 90 }} accessibilityLabel="Weekly distance chart">
          {plan.weeks.map(w => <View key={w.w} style={{ flex: 1, height: `${Math.max(4, w.km / max * 100)}%`, borderTopLeftRadius: 3, borderTopRightRadius: 3, backgroundColor: w.w === ci ? c.coral : /Recovery|Taper|Race/.test(w.phase) ? c.blue + '55' : c.blue }} />)}
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Muted>Week 1</Muted><Muted>Race</Muted></View>
        {plan.info.warnings.map((w: string, k: number) => <Muted key={k} style={{ color: c.coral }}>{w}</Muted>)}
      </Card>
      {plan.weeks.map(w => {
        const st = status(s, w), n = st.filter(x => x.done).length, isOpen = open === w.w;
        return (
          <Card key={w.w}>
            <Pressable onPress={() => setOpen(isOpen ? -1 : w.w)} accessibilityRole="button" accessibilityState={{ expanded: isOpen }}>
              <Text style={{ color: c.ink, fontWeight: '700', fontSize: 16 }}>Week {w.w + 1} · {w.phase} · ≈ {w.km} km</Text>
              <Muted>{fmtD(w.start)} · {n}/{w.ss.filter(x => !x.skipped).length} done{w.w === ci ? ' · this week' : ''}</Muted>
            </Pressable>
            {isOpen ? <>{w.ss.map((x, j) => <SessionRow key={j} wk={w.w} s={x} i={j} st={st[j]} />)}{w.strength.map((x: any) => <StrengthRow key={x.id} x={x} />)}</> : null}
          </Card>);
      })}
      <Card>
        <Pressable onPress={() => setHow(!how)} accessibilityRole="button"><H2>How your plan is built {how ? '▴' : '▾'}</H2></Pressable>
        {how ? RULES.map(([t, d, u]) => (
          <View key={t} style={{ gap: 2, marginTop: 6 }}>
            <Text style={{ color: c.ink, fontWeight: '700' }}>{t}</Text><Muted>{d}</Muted>
            {u ? <Text style={{ color: c.blue }} onPress={() => Linking.openURL(u)}>Source</Text> : null}
          </View>)) : null}
      </Card>
    </Screen>
  );
}
