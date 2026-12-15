import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, {
  Defs,
  LinearGradient as SvgLinearGradient,
  Stop,
  Rect,
  Path,
} from 'react-native-svg';

// Glow for the "PC Claude Storage" home card (indigo + cyan).
export default function PcStorageCardGlow() {
  return (
    <View style={styles.container} pointerEvents="none">
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 600 220"
        fill="none"
        preserveAspectRatio="none"
      >
        <Defs>
          <SvgLinearGradient id="ambientGlowPcStorage" x1="100%" y1="100%" x2="35%" y2="15%">
            <Stop offset="0%" stopColor="#6366F1" stopOpacity="0.48" />
            <Stop offset="34%" stopColor="#38BDF8" stopOpacity="0.22" />
            <Stop offset="70%" stopColor="#2563EB" stopOpacity="0.06" />
            <Stop offset="100%" stopColor="#2563EB" stopOpacity="0" />
          </SvgLinearGradient>

          <SvgLinearGradient id="ribbonWavePcStorage" x1="100%" y1="100%" x2="55%" y2="35%">
            <Stop offset="0%" stopColor="#A5B4FC" stopOpacity="0.26" />
            <Stop offset="45%" stopColor="#6366F1" stopOpacity="0.12" />
            <Stop offset="80%" stopColor="#2563EB" stopOpacity="0.02" />
            <Stop offset="100%" stopColor="#2563EB" stopOpacity="0" />
          </SvgLinearGradient>
        </Defs>

        <Rect x="0" y="0" width="600" height="220" fill="url(#ambientGlowPcStorage)" />

        <Path
          d="M600 102C534 128 503 152 453 175C413 193 378 206 331 220H600V102Z"
          fill="url(#ribbonWavePcStorage)"
        />
        <Path
          d="M600 145C541 161 501 183 469 201C444 215 420 220 392 220H600V145Z"
          fill="url(#ribbonWavePcStorage)"
        />
        <Path
          d="M600 128C551 149 523 164 489 181C456 198 425 211 400 220"
          stroke="#818CF8"
          strokeOpacity="0.24"
          strokeWidth="1.5"
        />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
    borderRadius: 24,
  },
});
