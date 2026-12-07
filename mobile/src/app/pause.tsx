// Pause for illness, injury or time away, and resume with a gentle rebuild.
import { router } from 'expo-router';
import { useMemo, useState } from 'react';

import { Body, Btn, Choice, H1, Muted, Sheet } from '@/components/ui';
import { buildPlan, resumePatch, today, ymd } from '@/lib/model';
import { Pause, useStore } from '@/lib/store';

const REASONS: { v: NonNullable<Pause>['reason']; t: string; sub: string }[] = [
  { v: 'ill', t: 'I’m ill', sub: 'Rest until you’ve been symptom-free for a day or two. A fever or chest symptoms mean no running.' },
  { v: 'injured', t: 'I’m injured', sub: 'If pain changes how you run, stop. See a physio or GP if it lasts more than a few days.' },
  { v: 'holiday', t: 'Holiday or time away', sub: 'Easy runs while away help, and the app counts any you log.' },
  { v: 'busy', t: 'Life got busy', sub: 'Pause rather than skipping sessions so the plan doesn’t think you’re struggling.' }
];

export default function PauseScreen() {
  const s = useStore(), plan = useMemo(() => buildPlan(s), [s]);
  const [reason, setReason] = useState<NonNullable<Pause>['reason']>('ill');
  if (s.pause?.active) {
    const { days, res } = resumePatch(s, plan, s.pause.reason);
    return (
      <Sheet>
        <H1>Ready to come back?</H1>
        <Body>{res.note}</Body>
        <Muted>Your race date stays the same. Your runs are kept; the plan restarts from this week.</Muted>
        <Btn title="Resume my plan" onPress={() => {
          s.set(st => ({ settings: { ...st.settings, ...res.patch }, fitAdj: Math.round((st.fitAdj || 1) * res.fitFactor * 1e4) / 1e4, pause: null, done: {}, ease: {}, mods: {},
            coachLog: [...st.coachLog, { date: ymd(today()), title: `Resumed after ${days} days (${st.pause?.reason})` }] }));
          router.back();
        }} />
        <Btn kind="ghost" title="Not yet" onPress={() => router.back()} />
      </Sheet>);
  }
  return (
    <Sheet>
      <H1>Pause your plan</H1>
      <Muted>While paused, missed sessions don’t count against you and check-ins stop. When you resume, the plan rebuilds based on how long you were off.</Muted>
      {REASONS.map(r => <Choice key={r.v} title={r.t} sub={r.sub} selected={reason === r.v} onPress={() => setReason(r.v)} />)}
      <Btn title="Pause from today" onPress={() => { s.set(() => ({ pause: { active: true, from: ymd(today()), reason } })); router.back(); }} />
      <Muted>This isn’t medical advice. If you’re unsure whether you’re fit to run, check with a professional.</Muted>
    </Sheet>
  );
}
