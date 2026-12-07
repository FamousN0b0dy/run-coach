// Check-in: every few runs, offer ways to adapt the plan, each with its predicted effect.
import { router } from 'expo-router';
import { useMemo } from 'react';

import { Btn, Choice, H1, Muted, Row, Sheet, Tag } from '@/components/ui';
import { buildPlan, checkinOptions, today, ymd } from '@/lib/model';
import { useStore } from '@/lib/store';

export default function Checkin() {
  const s = useStore(), plan = useMemo(() => buildPlan(s), []); // eslint-disable-line react-hooks/exhaustive-deps
  const { o, summary, now } = useMemo(() => checkinOptions(s, plan), []); // eslint-disable-line react-hooks/exhaustive-deps
  const close = (extra: any = {}) => { s.set(st => ({ checkin: { runs: st.runs.length, date: ymd(today()) }, ...extra })); router.back(); };
  const pick = (id: string) => {
    const x = o.find(y => y.id === id)!;
    s.set(st => ({ ...(x.patch ? x.patch(st) : {}), coachLog: [...st.coachLog, { date: ymd(today()), title: 'Check-in: ' + x.t }] }));
    close();
  };
  return (
    <Sheet>
      <Tag label="Check-in" />
      <H1>How’s the plan fitting your life?</H1>
      <Muted>{summary} Right now your longest run peaks at {now.peakLong} km.</Muted>
      {o.slice(0, 4).map((x, i) => <Choice key={x.id} title={x.t} sub={x.d} badge={i === 0 && x.score > 0 ? 'Suggested' : undefined} onPress={() => pick(x.id)} />)}
      <Choice title="Keep it as it is" sub="Your plan stays the same." onPress={() => close()} />
      <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
        <Btn small kind="ghost" title="Ask me less often" onPress={() => close({ settings: { ...s.settings, checkEvery: 6 } })} />
        <Btn small kind="ghost" title="Turn check-ins off" onPress={() => close({ settings: { ...s.settings, checkEvery: 0 } })} />
      </Row>
    </Sheet>
  );
}
