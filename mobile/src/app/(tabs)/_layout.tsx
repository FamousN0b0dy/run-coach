import { NativeTabs } from 'expo-router/native-tabs';

import { useColors } from '@/components/ui';

export default function TabsLayout() {
  const c = useColors();
  return (
    <NativeTabs tintColor={c.coral}>
      <NativeTabs.Trigger name="index"><NativeTabs.Trigger.Label>Today</NativeTabs.Trigger.Label><NativeTabs.Trigger.Icon sf="house.fill" /></NativeTabs.Trigger>
      <NativeTabs.Trigger name="plan"><NativeTabs.Trigger.Label>Plan</NativeTabs.Trigger.Label><NativeTabs.Trigger.Icon sf="calendar" /></NativeTabs.Trigger>
      <NativeTabs.Trigger name="start"><NativeTabs.Trigger.Label>Run</NativeTabs.Trigger.Label><NativeTabs.Trigger.Icon sf="figure.run" /></NativeTabs.Trigger>
      <NativeTabs.Trigger name="history"><NativeTabs.Trigger.Label>History</NativeTabs.Trigger.Label><NativeTabs.Trigger.Icon sf="clock.arrow.circlepath" /></NativeTabs.Trigger>
      <NativeTabs.Trigger name="progress"><NativeTabs.Trigger.Label>Progress</NativeTabs.Trigger.Label><NativeTabs.Trigger.Icon sf="chart.bar.fill" /></NativeTabs.Trigger>
    </NativeTabs>
  );
}
