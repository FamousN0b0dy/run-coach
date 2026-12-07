// Setup: seven short questions, then a preview of the plan. Also used for "Edit my plan".
import DateTimePicker from '@react-native-community/datetimepicker';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';

import { Body, Btn, Card, Choice, Field, H1, H2, Muted, Row, Screen, Seg, useColors } from '@/components/ui';
import { addD, buildPlan, E, fmtT, monday, parseT, pd, today, ymd } from '@/lib/model';
import { Settings, useStore } from '@/lib/store';

const KMB = [{ l: 'Under 10', v: 6 }, { l: '10–20', v: 15 }, { l: '20–30', v: 25 }, { l: '30+', v: 35 }];
const STEPS = 7;

export default function Onboarding() {
  const { edit } = useLocalSearchParams<{ edit?: string }>(), c = useColors();
  const s = useStore();
  const [o, setO] = useState<Settings>(() => ({ ...s.settings, date: s.settings.date || E.defaultRaceDate(today()) }));
  const [step, setStep] = useState(0), [err, setErr] = useState('');
  const up = (p: Partial<Settings>) => setO(x => ({ ...x, ...p }));
  const start = edit ? s.settings.start || ymd(monday(today())) : ymd(monday(today()));
  const preview = useMemo(() => buildPlan({ ...s, settings: { ...o, start }, ease: edit ? s.ease : {}, mods: edit ? s.mods : {} }), [o, s, start, edit]);
  const F = preview.info.F;

  const valid = () => {
    if (step === 0 && !(pd(o.date) > addD(today(), 27))) return 'Pick a race date at least 4 weeks away.';
    if (step === 3 && o.recentDist && !(parseT(o.recentT) > 600)) return 'Enter the time for that run, or choose None.';
    if (step === 4 && o.goalMode === 'time' && !(parseT(o.goal) > 3000)) return 'Enter a target time like 1:55:00.';
    return '';
  };
  const next = () => {
    const e = valid(); setErr(e); if (e) return;
    if (step < STEPS - 1) { setStep(step + 1); return; }
    const resetPace = edit && (o.recentDist !== s.settings.recentDist || o.recentT !== s.settings.recentT);
    s.set(st => ({ settings: { ...o, onboarded: true, start }, ...(edit ? {} : { done: {}, ease: {}, mods: {}, strengthDone: {} }), ...(resetPace ? { fitAdj: 1 } : {}) }));
    router.dismissTo('/');
  };

  return (
    <Screen noTitle>
      <View style={{ flexDirection: 'row', gap: 6 }}>{Array.from({ length: STEPS }, (_, i) => <View key={i} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i <= step ? c.blue : c.line }} />)}</View>

      {step === 0 && <>
        <H1>{edit ? 'Edit your plan' : 'Let’s build your half-marathon plan'}</H1>
        <Muted>A few quick questions and you’ll have a plan made for you that adapts as you train.</Muted>
        <Field label="Race name" value={o.race} onChangeText={t => up({ race: t })} placeholder="e.g. Shrewsbury Half" />
        <Text style={{ color: c.ink, fontWeight: '600', fontSize: 14 }}>Race date</Text>
        <DateTimePicker value={pd(o.date)} mode="date" display="inline" minimumDate={addD(today(), 28)} onChange={(_, d) => d && up({ date: ymd(d) })} themeVariant={c.dark ? 'dark' : 'light'} accentColor={c.blue} />
      </>}

      {step === 1 && <>
        <H1>Where are you with running?</H1>
        {(['new', 'some', 'regular'] as const).map(k => <Choice key={k} title={E.LEVEL[k].label} selected={o.level === k} onPress={() => up({ level: k })}
          sub={{ new: 'Little or no regular running yet. You’ll start with run/walk.', some: 'You can run 5 km but not every week.', regular: 'You run 2+ times most weeks.' }[k]} />)}
        <Choice title="I’m coming back from a break or a niggle" sub="Builds more gently and holds off hard sessions for the first three weeks." selected={o.returning} onPress={() => up({ returning: !o.returning })} />
      </>}

      {step === 2 && <>
        <H1>What are you running right now?</H1>
        <Muted>Be honest. The plan starts from where you are today, not where you used to be.</Muted>
        <Text style={{ color: c.ink, fontWeight: '600' }}>Kilometres per week, lately</Text>
        <Seg options={KMB} value={KMB.reduce((b, x) => Math.abs(x.v - o.weekKm) < Math.abs(b.v - o.weekKm) ? x : b).v} onChange={v => up({ weekKm: v })} />
        <Field label="Longest run in the last month (km)" value={String(o.longKm || '')} onChangeText={t => up({ longKm: parseFloat(t) || 0 })} keyboardType="decimal-pad" />
      </>}

      {step === 3 && <>
        <H1>Any recent race or timed run?</H1>
        <Muted>This sets your paces. A parkrun counts. No time? Choose None and the app learns from your first runs.</Muted>
        <Seg options={[{ l: 'None', v: '' }, { l: '5K', v: '5' }, { l: '10K', v: '10' }, { l: 'Half', v: '21.0975' }]} value={o.recentDist} onChange={v => up({ recentDist: v })} />
        {o.recentDist ? <Field label="Time (mm:ss or h:mm:ss)" value={o.recentT} onChangeText={t => up({ recentT: t })} placeholder="27:30" keyboardType="numbers-and-punctuation" /> : null}
      </>}

      {step === 4 && <>
        <H1>What’s your goal?</H1>
        <Choice title="Finish feeling strong" sub={`Paces come from your fitness. Predicted around ${fmtT(E.fitness({ ...o, goalMode: 'finish' }, s.fitAdj, today()).tgt)} on race day.`} selected={o.goalMode === 'finish'} onPress={() => up({ goalMode: 'finish' })} />
        <Choice title="Hit a target time" sub="Train towards a specific finish time." selected={o.goalMode === 'time'} onPress={() => up({ goalMode: 'time' })} />
        {o.goalMode === 'time' ? <>
          <Field label="Target time (h:mm:ss)" value={o.goal} onChangeText={t => up({ goal: t })} placeholder="2:00:00" keyboardType="numbers-and-punctuation" />
          {parseT(o.goal) > 3000 ? <Muted style={F.ambitious ? { color: c.coral } : undefined}>{F.ambitious ? `That’s ambitious. Today you’re around ${fmtT(F.cur)}; about ${fmtT(F.reach)} is realistic by race day. Your paces will build gradually towards your goal.` : `Today you’re around ${fmtT(F.cur)}, so this is realistic.`}</Muted> : null}
        </> : null}
      </>}

      {step === 5 && <>
        <H1>How much time do you have?</H1>
        <Text style={{ color: c.ink, fontWeight: '600' }}>Runs per week</Text>
        <Seg options={[3, 4, 5].map(v => ({ l: String(v), v }))} value={o.runs} onChange={v => up({ runs: v })} />
        <Text style={{ color: c.ink, fontWeight: '600' }}>Longest weekday run you can fit in</Text>
        <Seg options={[30, 45, 60, 90].map(v => ({ l: v + ' min', v }))} value={o.maxMins} onChange={v => up({ maxMins: v })} />
        <Muted>Long runs can go over this, so save them for when you have more time.</Muted>
        <Text style={{ color: c.ink, fontWeight: '600' }}>How quickly should it build?</Text>
        <Seg options={[{ l: 'Cautious', v: 'cautious' as const }, { l: 'Standard', v: 'standard' as const }, { l: 'Ambitious', v: 'ambitious' as const }]} value={o.style} onChange={v => up({ style: v })} />
        <Muted>{{ cautious: 'Builds slowly: no run more than 10% longer than your longest in the past month. Lowest injury risk.', standard: 'Similar to classic plans like Hal Higdon’s. Right for most people.', ambitious: 'Builds faster, for people who recover well. Check-ins let you ease off.' }[o.style]}</Muted>
      </>}

      {step === 6 && <>
        <H1>Strength training</H1>
        <Muted>Two short sessions a week, scheduled around your runs. Strength training cut sports injuries to under a third in a large review, and makes your running more economical.</Muted>
        <Choice title="At home" sub="Bodyweight and a step or stairs. 20–35 min." selected={o.strength === 'home'} onPress={() => up({ strength: 'home' })} />
        <Choice title="In the gym" sub="Dumbbells, barbell or machines, for heavier lifts." selected={o.strength === 'gym'} onPress={() => up({ strength: 'gym' })} />
        <Choice title="No strength sessions" selected={o.strength === 'off'} onPress={() => up({ strength: 'off' })} />
        <Card>
          <H2>Your plan</H2>
          <Body>{preview.weeks.length} weeks · builds to ≈ {preview.info.peakKm} km a week · longest run {preview.info.peakLong} km · {o.goalMode === 'time' ? 'goal ' + fmtT(parseT(o.goal)) : 'predicted ' + fmtT(F.tgt)}</Body>
          <Muted>Week 1: {preview.weeks[0].ss.map(x => `${x.n} ${x.km} km`).join(', ')}{preview.weeks[0].strength.length ? `, plus ${preview.weeks[0].strength.length} strength` : ''}.</Muted>
          {preview.info.warnings.map((w: string, i: number) => <Muted key={i} style={{ color: c.coral }}>{w}</Muted>)}
        </Card>
      </>}

      {err ? <Text style={{ color: c.coral, fontWeight: '600' }}>{err}</Text> : null}
      <Row style={{ marginTop: 8, flexWrap: 'nowrap' }}>
        {step > 0 ? <Btn kind="ghost" title="Back" onPress={() => { setErr(''); setStep(step - 1); }} style={{ flex: 1 }} /> : edit ? <Btn kind="ghost" title="Cancel" onPress={() => router.back()} style={{ flex: 1 }} /> : null}
        <Btn title={step === STEPS - 1 ? (edit ? 'Update my plan' : 'Start my plan') : step === 0 && !edit ? 'Get started' : 'Next'} onPress={next} style={{ flex: 2 }} />
      </Row>
    </Screen>
  );
}
