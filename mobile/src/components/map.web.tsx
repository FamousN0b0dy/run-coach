// Browser stand-in for the native map (used only for testing the app in a browser).
import { ReactNode } from 'react';
import { Text, View, ViewStyle } from 'react-native';

export function MapView({ style, children }: { style?: ViewStyle; children?: ReactNode; [k: string]: any }) {
  return <View style={[{ backgroundColor: '#1d2550', alignItems: 'center', justifyContent: 'center' }, style]}><Text style={{ color: '#9aa3c0' }}>Map</Text>{children}</View>;
}
export const Polyline = (_: any) => null;
export const Marker = (_: any) => null;
