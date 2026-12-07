// Run tab: choose a session (or a free run) and start tracking.
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Text } from 'react-native';

import { Btn, Card, Choice, Muted, Screen, useColors } from '@/components/ui';
import { buildPlan, curIdx, fmtT, nextUp, pr, r2, status, stepsSec } from '@/lib/model';
import { useStore } from '@/lib/store';
import * as T from '@/lib/tracker';

export default function Start() {
  const s = useStore(), c = useColors(), plan = useMemo(() => buildPlan(s), [s]);
  const params = useLocalSearchParams<{ key?: string }>();
  const wk = plan.weeks[curIdx(plan)], st = status(s, wk), nu = nextUp(s, plan);
  // a session passed in (e.g. from Today) wins until you pick something else on this screen
  const [pick, setPick] = useState<{ p?: string; v: string } | null>(null);
  const key = pick && pick.p === params.key ? pick.v : (params.key || (nu ? `${wk.w}-${nu.j}` : ''));
  const setKey = (v: string) => setPick({ p: params.key, v });
  const [pending, setPending] = useState<T.Rec | null>(null);
  useEffect(() => { T.pendingRun().then(setPending); }, []);
  const sel = key ? plan.weeks[+key.split('-')[0]]?.ss[+key.split('-')[1]] : null;

  const go = async (resume?: T.Rec | null) => {
    try {
      await T.startRun({ key: resume ? resume.key : key, name: resume ? resume.name : sel ? sel.n : 'Free run', steps: resume ? null : sel ? sel.steps : null, voice: s.settings.voice, autoPause: s.settings.autoPause, resume });
      router.push('/live');
    } catch { Alert.alert('Location needed', 'Allow location for Run Coach in Settings › Privacy › Location Services to track your runs.'); }
  };

  return (
    <Screen title="Ready to run?">
      {pending ? (
        <Card tone="warn">
          <Text style={{ color: c.ink, fontWeight: '700', fontSize: 17 }}>You have an unfinished run</Text>
          <Muted>{r2(pending.dist / 1000)} km, {fmtT(pending.elapsedBase / 1000)}</Muted>
          <Btn title="Resume it" onPress={() => go(pending)} />
          <Btn kind="ghost" title="Discard it" onPress={() => { T.clearPending(); setPending(null); }} />
        </Card>) : null}
      <Choice title="Free run" sub="Distance, pace and route, with a voice split every km." selected={!key} onPress={() => setKey('')} />
      {wk.ss.map((x, j) => x.skipped ? null : (
        <Choice key={j} title={`${x.n}${st[j].done ? ' ✓' : ''}`} sub={`≈ ${x.km} km · ${fmtT(stepsSec(x.steps))}`} selected={key === `${wk.w}-${j}`} onPress={() => setKey(`${wk.w}-${j}`)} badge={nu && nu.j === j ? 'Next up' : undefined} />))}
      {sel ? <Card>{sel.why ? <Muted>{sel.why}</Muted> : null}{sel.steps.map((x: any, j: number) => <Text key={j} style={{ color: c.ink }}>{j + 1}. {x.t} <Text style={{ color: c.mute }}>· {pr(x.p)}</Text></Text>)}</Card> : null}
      <Btn title="Start run" kind="coral" onPress={() => go(null)} />
      <Muted>Voice cues give your split every km and tell you when to change pace. Silent mode must be off to hear them.</Muted>
    </Screen>
  );
}
