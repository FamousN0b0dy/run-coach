// Small design system: race-bib blue, coral accent, system fonts. Works in light and dark mode.
import { ReactNode, useSyncExternalStore } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, TextStyle, useColorScheme, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useStore } from '@/lib/store';

export const brand = { blue: '#1f45ff', coral: '#ff5a36', ok: '#0f8a5f', ink: '#0d1020' };
export function useColors() {
  const dark = useColorScheme() === 'dark';
  return dark
    ? { bg: '#0c1020', card: '#161b31', ink: '#eef1fb', mute: '#9aa3c0', line: '#2a3152', soft: '#1d2550', blue: '#5b7bff', coral: '#ff7a5c', ok: '#38c98f', dark }
    : { bg: '#eef1f6', card: '#ffffff', ink: '#0d1020', mute: '#5a6178', line: '#dde2ec', soft: '#e6ebff', blue: brand.blue, coral: brand.coral, ok: brand.ok, dark };
}
export function useHydrated() {
  return useSyncExternalStore(cb => useStore.persist.onFinishHydration(cb), () => useStore.persist.hasHydrated());
}

export function Screen({ children, title, sub, noTitle }: { children: ReactNode; title?: string; sub?: string; noTitle?: boolean }) {
  const c = useColors(), insets = useSafeAreaInsets();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 100, gap: 12 }} contentInsetAdjustmentBehavior="never">
      {!noTitle && title ? <View style={{ marginBottom: 4 }}><H1>{title}</H1>{sub ? <Muted>{sub}</Muted> : null}</View> : null}
      {children}
    </ScrollView>
  );
}
export function Sheet({ children }: { children: ReactNode }) {
  const c = useColors(), insets = useSafeAreaInsets();
  return <ScrollView style={{ flex: 1, backgroundColor: c.card }} contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 24, gap: 10 }}>{children}</ScrollView>;
}
export function Card({ children, style, tone }: { children: ReactNode; style?: ViewStyle; tone?: 'hero' | 'warn' }) {
  const c = useColors();
  const bg = tone === 'hero' ? (c.dark ? '#eef1fb' : brand.ink) : c.card;
  return <View style={[{ backgroundColor: bg, borderRadius: 18, padding: 16, borderWidth: tone === 'hero' ? 0 : StyleSheet.hairlineWidth, borderColor: c.line, gap: 8 }, tone === 'warn' && { borderLeftWidth: 4, borderLeftColor: c.coral }, style]}>{children}</View>;
}
export function H1({ children, style }: { children: ReactNode; style?: TextStyle }) { const c = useColors(); return <Text style={[{ fontSize: 32, fontWeight: '800', color: c.ink, letterSpacing: -0.5 }, style]}>{children}</Text>; }
export function H2({ children, style }: { children: ReactNode; style?: TextStyle }) { const c = useColors(); return <Text style={[{ fontSize: 21, fontWeight: '700', color: c.ink }, style]}>{children}</Text>; }
export function Body({ children, style }: { children: ReactNode; style?: TextStyle }) { const c = useColors(); return <Text style={[{ fontSize: 16, lineHeight: 22, color: c.ink }, style]}>{children}</Text>; }
export function Muted({ children, style }: { children: ReactNode; style?: TextStyle }) { const c = useColors(); return <Text style={[{ fontSize: 14, lineHeight: 20, color: c.mute }, style]}>{children}</Text>; }
export function Big({ children, style }: { children: ReactNode; style?: TextStyle }) { const c = useColors(); return <Text style={[{ fontSize: 44, fontWeight: '800', color: c.ink, fontVariant: ['tabular-nums'] }, style]}>{children}</Text>; }

export function Btn({ title, onPress, kind = 'primary', small, disabled, style, accessibilityLabel }: { title: string; onPress: () => void; kind?: 'primary' | 'ghost' | 'coral' | 'danger'; small?: boolean; disabled?: boolean; style?: ViewStyle; accessibilityLabel?: string }) {
  const c = useColors();
  const bg = kind === 'primary' ? c.blue : kind === 'coral' ? c.coral : kind === 'danger' ? '#d33' : 'transparent';
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel || title} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [{ minHeight: small ? 38 : 50, paddingHorizontal: small ? 12 : 18, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.75 : 1 }, kind === 'ghost' && { borderWidth: 1.5, borderColor: c.line }, style]}>
      <Text style={{ color: kind === 'ghost' ? c.ink : '#fff', fontWeight: '700', fontSize: small ? 14 : 17 }}>{title}</Text>
    </Pressable>
  );
}
export function Tag({ label, tone = 'blue' }: { label: string; tone?: 'blue' | 'coral' | 'ok' }) {
  const c = useColors(), col = tone === 'coral' ? c.coral : tone === 'ok' ? c.ok : c.blue;
  return <View style={{ alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 20, backgroundColor: col + '22' }}><Text style={{ color: col, fontSize: 12, fontWeight: '700' }}>{label}</Text></View>;
}
export function Seg<T extends string | number>({ options, value, onChange }: { options: { l: string; v: T }[]; value: T; onChange: (v: T) => void }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {options.map(o => (
        <Pressable key={String(o.v)} accessibilityRole="button" accessibilityState={{ selected: o.v === value }} onPress={() => onChange(o.v)}
          style={{ flex: 1, minHeight: 46, borderRadius: 12, borderWidth: 2, borderColor: o.v === value ? c.blue : c.line, backgroundColor: o.v === value ? c.soft : c.card, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
          <Text style={{ color: c.ink, fontWeight: '600', textAlign: 'center' }}>{o.l}</Text>
        </Pressable>
      ))}
    </View>
  );
}
export function Choice({ title, sub, selected, onPress, badge }: { title: string; sub?: string; selected?: boolean; onPress: () => void; badge?: string }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ borderRadius: 14, borderWidth: 2, borderColor: selected ? c.blue : c.line, backgroundColor: selected ? c.soft : c.card, padding: 14, opacity: pressed ? 0.8 : 1, gap: 2 })}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}><Text style={{ color: c.ink, fontSize: 16, fontWeight: '700' }}>{title}</Text>{badge ? <Tag label={badge} tone="coral" /> : null}</View>
      {sub ? <Text style={{ color: c.mute, fontSize: 14, lineHeight: 19 }}>{sub}</Text> : null}
    </Pressable>
  );
}
export function Field({ label, value, onChangeText, placeholder, keyboardType }: { label: string; value: string; onChangeText: (t: string) => void; placeholder?: string; keyboardType?: 'default' | 'decimal-pad' | 'numbers-and-punctuation' }) {
  const c = useColors();
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: c.ink, fontWeight: '600', fontSize: 14 }}>{label}</Text>
      <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={c.mute} keyboardType={keyboardType}
        style={{ minHeight: 48, borderRadius: 12, borderWidth: 1.5, borderColor: c.line, backgroundColor: c.card, color: c.ink, paddingHorizontal: 12, fontSize: 17 }} />
    </View>
  );
}
export function Tick({ done, onPress, label }: { done: boolean; onPress: () => void; label: string }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: done }} accessibilityLabel={label} onPress={onPress} hitSlop={10}
      style={{ width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: done ? c.ok : c.line, backgroundColor: done ? c.ok : 'transparent', alignItems: 'center', justifyContent: 'center', marginTop: 2 }}>
      {done ? <Text style={{ color: '#fff', fontWeight: '800' }}>✓</Text> : null}
    </Pressable>
  );
}
export function Row({ children, style }: { children: ReactNode; style?: ViewStyle }) { return <View style={[{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }, style]}>{children}</View>; }
export function Divider() { const c = useColors(); return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.line, marginVertical: 4 }} />; }
