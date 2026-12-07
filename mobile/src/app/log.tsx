// Log a run by hand (e.g. a treadmill run).
import { router } from 'expo-router';
import { useState } from 'react';

import { Btn, Field, H1, Seg, Sheet, useColors } from '@/components/ui';
import { parseT, r2, today, ymd } from '@/lib/model';
import { Feel, useStore } from '@/lib/store';
import { Text } from 'react-native';

export default function Log() {
  const c = useColors();
  const [date, setDate] = useState(ymd(today())), [km, setKm] = useState(''), [t, setT] = useState(''), [name, setName] = useState('Run'), [feel, setFeel] = useState<Feel | undefined>(), [err, setErr] = useState('');
  const save = () => {
    const k = parseFloat(km), sec = parseT(t);
    if (!(k > 0 && sec > 0) || !/^\d{4}-\d\d-\d\d$/.test(date)) { setErr('Enter a date (YYYY-MM-DD), distance and time.'); return; }
    useStore.getState().addRun({ id: 'm-' + Date.now(), date, km: r2(k), sec, name: name || 'Run', src: 'Manual', feel });
    router.back();
  };
  return (
    <Sheet>
      <H1>Log a run</H1>
      <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} keyboardType="numbers-and-punctuation" />
      <Field label="Distance (km)" value={km} onChangeText={setKm} keyboardType="decimal-pad" />
      <Field label="Time (h:mm:ss or mm:ss)" value={t} onChangeText={setT} placeholder="32:15" keyboardType="numbers-and-punctuation" />
      <Field label="Name" value={name} onChangeText={setName} />
      <Text style={{ color: c.ink, fontWeight: '600' }}>How did it feel?</Text>
      <Seg options={(['Easy', 'Just right', 'Hard', 'Too hard'] as Feel[]).map(f => ({ l: f, v: f }))} value={feel as Feel} onChange={setFeel} />
      {err ? <Text style={{ color: c.coral }}>{err}</Text> : null}
      <Btn title="Save run" onPress={save} />
    </Sheet>
  );
}
