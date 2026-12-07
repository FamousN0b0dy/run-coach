// Today: race countdown, next run, coach suggestions, this week's sessions and strength.
import { Redirect, router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { Text, View } from 'react-native';

import { SessionRow, StrengthRow, tagFor } from '@/components/session';
import { Btn, Card, H2, Muted, Row, Screen, useColors } from '@/components/ui';
import { importHealthRuns } from '@/lib/sync';
import { addD, buildPlan, checkinDue, coach, curIdx, fmtD, fmtT, nextUp, pd, r1, status, stepsSec, today, weekRuns, ymd } from '@/lib/model';
import { useStore } from '@/lib/store';

export default function Today() {
  const s = useStore(), c = useColors();
  const plan = useMemo(() => buildPlan(s), [s]);
  // pull in runs recorded on an Apple Watch (or elsewhere) whenever Today opens
  useFocusEffect(useCallback(() => { if (s.settings.health) importHealthRuns(); }, [s.settings.health]));
  useFocusEffect(useCallback(() => { if (s.settings.onboarded && checkinDue(s, plan)) { const t = setTimeout(() => router.push('/checkin'), 700); return () => clearTimeout(t); } }, [s, plan]));
  if (!s.settings.onboarded) return <Redirect href="/onboarding" />;

  const i = curIdx(plan), wk = plan.weeks[i], st = status(s, wk), nu = nextUp(s, plan);
  const race = pd(s.settings.date), days = Math.round((+race - +today()) / 864e5);
  const ran = weekRuns(s, wk).reduce((a, r) => a + r.km, 0), F = plan.info.F;
  const cards = s.pause?.active ? [] : coach(s, plan);

  return (
    <Screen noTitle>
      {/* race bib */}
      <View style={{ backgroundColor: c.blue, borderRadius: 22, padding: 14 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 16, padding: 16 }}>
          <Row style={{ justifyContent: 'space-between' }}><Text style={{ fontWeight: '700', color: '#0d1020' }}>{s.settings.race}</Text><Text style={{ color: '#5a6178' }}>{race.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</Text></Row>
          <Text style={{ fontSize: 72, fontWeight: '900', textAlign: 'center', color: '#0d1020', fontVariant: ['tabular-nums'] }} accessibilityLabel={`${days} days to go`}>{Math.max(0, days)}</Text>
          <Text style={{ textAlign: 'center', color: '#5a6178', marginTop: -6 }}>{days > 0 ? 'days to go' : days === 0 ? 'race day!' : 'days since race'}</Text>
          <View style={{ flexDirection: 'row', borderTopWidth: 2, borderStyle: 'dashed', borderColor: '#c9cfdf', marginTop: 12, paddingTop: 10 }}>
            {[[`${i + 1}/${plan.weeks.length}`, 'plan week'], [`${r1(ran)}/${wk.km}`, 'km this week'], [fmtT(F.tgt), s.settings.goalMode === 'time' ? 'goal' : 'predicted']].map(([a, b]) => (
              <View key={b} style={{ flex: 1, alignItems: 'center' }}><Text style={{ fontSize: 20, fontWeight: '800', color: '#0d1020' }}>{a}</Text><Text style={{ fontSize: 12, color: '#5a6178' }}>{b}</Text></View>))}
          </View>
        </View>
      </View>

      {s.pause?.active ? (
        <Card tone="warn">
          <H2>Plan paused</H2>
          <Muted>Paused since {fmtD(pd(s.pause.from))} ({s.pause.reason}). When you’re ready, resume and the plan rebuilds gently from where you are.</Muted>
          <Btn title="I’m ready to resume" onPress={() => router.push('/pause')} />
        </Card>
      ) : nu ? (
        <Card tone="hero">
          <Row>{tagFor(nu.s)}<Text style={{ color: c.dark ? '#5a6178' : '#c9cfdf' }}>Next up</Text></Row>
          <Text style={{ fontSize: 30, fontWeight: '800', color: c.dark ? '#0d1020' : '#fff' }}>{nu.s.n}</Text>
          <Text style={{ color: c.dark ? '#5a6178' : '#c9cfdf' }}>≈ {nu.s.km} km · {fmtT(stepsSec(nu.s.steps))}</Text>
          <Text style={{ color: c.dark ? '#0d1020' : '#eef1fb', lineHeight: 21 }}>{nu.s.why}</Text>
          <Btn title="Start this run" kind="coral" onPress={() => router.push({ pathname: '/start', params: { key: `${wk.w}-${nu.j}` } })} />
        </Card>
      ) : (
        <Card tone="hero"><Text style={{ fontSize: 26, fontWeight: '800', color: c.dark ? '#0d1020' : '#fff' }}>Week done</Text><Text style={{ color: c.dark ? '#0d1020' : '#eef1fb' }}>Every run this week is complete. Rest up.</Text></Card>
      )}

      {cards.map(x => (
        <Card key={x.id} tone="warn">
          <H2>{x.title}</H2><Muted>{x.body}</Muted>
          <Row>
            {x.tip ? <Btn small title="Got it" onPress={() => s.set(st => ({ seen: { ...st.seen, [x.id]: true } }))} /> : <>
              <Btn small title="Adjust my plan" onPress={() => s.set(st => ({ ...x.apply!(st), seen: { ...st.seen, [x.id]: true }, coachLog: [...st.coachLog, { date: ymd(today()), title: x.title }] }))} />
              <Btn small kind="ghost" title="Not now" onPress={() => s.set(st => ({ seen: { ...st.seen, [x.id]: true } }))} /></>}
          </Row>
        </Card>
      ))}

      {plan.info.warnings.length && i === 0 ? <Card tone="warn"><Muted>{plan.info.warnings[0]}</Muted></Card> : null}

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <View><H2>Week {i + 1} · {wk.phase}</H2><Muted>{fmtD(wk.start)} – {fmtD(addD(wk.start, 6))} · ≈ {wk.km} km</Muted></View>
          <Text style={{ fontSize: 28, fontWeight: '800', color: c.ink }}>{st.filter(x => x.done).length}/{wk.ss.filter(x => !x.skipped).length}</Text>
        </Row>
        <DayStrip start={wk.start} runs={weekRuns(s, wk).map(r => r.date)} />
        <Muted>Do these on whichever days suit you. Keep a rest or easy day between the hard session and the long run. Tap a run to shorten, swap or skip it.</Muted>
        {wk.ss.map((x, j) => <SessionRow key={j} wk={wk.w} s={x} i={j} st={st[j]} />)}
        {wk.strength.map((x: any) => <StrengthRow key={x.id} x={x} />)}
      </Card>

      {plan.weeks[i + 1] ? <Card><H2>Next week</H2><Muted>{plan.weeks[i + 1].phase} · ≈ {plan.weeks[i + 1].km} km · {plan.weeks[i + 1].ss.map(x => x.n).join(', ')}</Muted></Card> : null}
      {!s.pause?.active ? <Btn kind="ghost" title="Ill, injured or away? Pause the plan" onPress={() => router.push('/pause')} /> : null}
    </Screen>
  );
}

function DayStrip({ start, runs }: { start: Date; runs: string[] }) {
  const c = useColors(), t = ymd(today());
  return (
    <View style={{ flexDirection: 'row', gap: 4 }}>
      {[0, 1, 2, 3, 4, 5, 6].map(k => { const d = addD(start, k), key = ymd(d), ran = runs.includes(key);
        return (
          <View key={k} style={{ flex: 1, alignItems: 'center', paddingVertical: 6, borderRadius: 10, backgroundColor: key === t ? c.soft : 'transparent' }}>
            <Text style={{ fontSize: 12, color: c.mute }}>{d.toLocaleDateString('en-GB', { weekday: 'narrow' })}</Text>
            <Text style={{ fontSize: 17, fontWeight: '800', color: c.ink }}>{d.getDate()}</Text>
            <View style={{ width: 7, height: 7, borderRadius: 4, marginTop: 2, backgroundColor: ran ? c.coral : 'transparent' }} />
          </View>); })}
    </View>
  );
}

