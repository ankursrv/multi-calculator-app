import React, { useId } from 'react';
import { View, StyleSheet } from 'react-native';
import Svg, {
  Path,
  Rect,
  Circle,
  Defs,
  LinearGradient as SvgLinearGradient,
  Stop,
  Line,
} from 'react-native-svg';

/**
 * DreamstimeTrainIcon
 * High-fidelity vector train illustration inspired by stock vector standards (Dreamstime / modern transport iconography).
 * Features:
 * - Front-view aerodynamic bullet train / locomotive
 * - Panoramic tinted windshield with specular reflection glints
 * - Dual glowing round headlights with bezels & intense center bulbs
 * - Roof pantograph & top marker beacon light
 * - Nose speed stripe & emblem
 * - Cowcatcher / aerodynamic chin bumper & bogie wheels
 * - Converging perspective railway tracks with cross ties (sleepers)
 *
 * Props:
 * - size: number (default: 32)
 * - variant: 'standalone' | 'badge' | 'hero' | 'flat' (default: 'standalone')
 * - primaryColor: string (optional body tone)
 * - stripeColor: string (optional accent stripe, default '#F59E0B')
 * - badgeBg: string (optional background for 'badge' variant)
 * - badgeBorder: string (optional border for 'badge' variant)
 * - style: ViewStyle
 */
export default function DreamstimeTrainIcon({
  size = 32,
  variant = 'standalone',
  primaryColor,
  stripeColor = '#F59E0B',
  badgeBg,
  badgeBorder,
  style,
}) {
  const s = size;
  const rawId = useId();
  const idSuffix = rawId.replace(/[^a-zA-Z0-9]/g, '_');

  // Gradient IDs unique per instance
  const bodyGradId = `dtBody_${idSuffix}`;
  const glassGradId = `dtGlass_${idSuffix}`;
  const lightGradId = `dtLight_${idSuffix}`;
  const badgeGradId = `dtBadge_${idSuffix}`;

  // Theme colors
  const bodyTop = primaryColor || '#38BDF8';
  const bodyMid = primaryColor ? '#0284C7' : '#1E293B';
  const bodyBot = primaryColor ? '#0369A1' : '#0F172A';

  const vector = (
    <Svg width={s} height={s} viewBox="0 0 64 64" fill="none">
      <Defs>
        <SvgLinearGradient id={bodyGradId} x1="32" y1="6" x2="32" y2="44" gradientUnits="userSpaceOnUse">
          <Stop offset="0%" stopColor={bodyTop} />
          <Stop offset="55%" stopColor={bodyMid} />
          <Stop offset="100%" stopColor={bodyBot} />
        </SvgLinearGradient>

        <SvgLinearGradient id={glassGradId} x1="32" y1="13" x2="32" y2="26" gradientUnits="userSpaceOnUse">
          <Stop offset="0%" stopColor="#0B132B" />
          <Stop offset="100%" stopColor="#020617" />
        </SvgLinearGradient>

        <SvgLinearGradient id={lightGradId} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0%" stopColor="#FEF08A" />
          <Stop offset="100%" stopColor="#F59E0B" />
        </SvgLinearGradient>

        <SvgLinearGradient id={badgeGradId} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0%" stopColor="#2A1B0A" />
          <Stop offset="100%" stopColor="#140D04" />
        </SvgLinearGradient>
      </Defs>

      {/* Track Sleepers (Cross Ties) */}
      <Rect x="10" y="55" width="44" height="3" rx="1.5" fill="#475569" opacity="0.85" />
      <Rect x="16" y="49" width="32" height="2.2" rx="1" fill="#475569" opacity="0.65" />

      {/* Converging Rails */}
      <Path d="M 14 62 L 22.5 45" stroke="#94A3B8" strokeWidth="2.4" strokeLinecap="round" />
      <Path d="M 50 62 L 41.5 45" stroke="#94A3B8" strokeWidth="2.4" strokeLinecap="round" />

      {/* Bogie Wheels under chassis */}
      <Rect x="18" y="43" width="5" height="4" rx="1" fill="#0F172A" />
      <Rect x="41" y="43" width="5" height="4" rx="1" fill="#0F172A" />
      <Rect x="23" y="44" width="18" height="2" fill="#1E293B" opacity="0.8" />

      {/* Cowcatcher / Front Pilot Bumper */}
      <Path
        d="M 18 40.5 L 22 45 L 42 45 L 46 40.5 Z"
        fill="#090D16"
        stroke="#1E293B"
        strokeWidth="1"
      />
      <Rect x="30" y="42" width="4" height="2.5" rx="0.8" fill="#64748B" />

      {/* Main Aerodynamic Train Body */}
      <Path
        d="M 20 13.5 C 23.5 7, 40.5 7, 44 13.5 L 46.5 38.5 C 46.5 40.5, 45 41, 43 41 L 21 41 C 19 41, 17.5 40.5, 17.5 38.5 Z"
        fill={`url(#${bodyGradId})`}
        stroke="#64748B"
        strokeWidth="1.2"
      />

      {/* Roof Pantograph / High-Speed Fin */}
      <Path
        d="M 27 5 L 37 5 M 32 5 L 32 7.5"
        stroke="#CBD5E1"
        strokeWidth="1.4"
        strokeLinecap="round"
      />

      {/* Panoramic Windshield */}
      <Path
        d="M 22 15 C 26 13.2, 38 13.2, 42 15 L 43 24.5 C 43 25.8, 41.8 26.2, 40.5 26.2 L 23.5 26.2 C 22.2 26.2, 21 25.8, 21 24.5 Z"
        fill={`url(#${glassGradId})`}
        stroke="#38BDF8"
        strokeWidth="0.8"
        strokeOpacity="0.45"
      />

      {/* Specular Reflection Glints across Windshield */}
      <Path d="M 23 23.5 L 30 15 L 32.5 15 L 25.5 23.5 Z" fill="#FFFFFF" fillOpacity="0.28" />
      <Path d="M 34.5 15 L 36 15 L 30 23.5 L 28.5 23.5 Z" fill="#FFFFFF" fillOpacity="0.16" />

      {/* Top Center Beacon / Marker Light */}
      <Circle cx="32" cy="10" r="1.8" fill="#F59E0B" />
      <Circle cx="32" cy="10" r="0.8" fill="#FFFBEB" />

      {/* Aerodynamic Nose Accent Stripe */}
      <Path d="M 18.2 29 L 45.8 29 L 45.3 32 L 18.7 32 Z" fill={stripeColor} />
      <Circle cx="32" cy="30.5" r="2.2" fill="#FFFFFF" />

      {/* Left Headlight (with Bezel + Glowing Lens + Filament Core) */}
      <Circle cx="23.5" cy="36.5" r="3.2" fill="#0F172A" stroke="#64748B" strokeWidth="0.8" />
      <Circle cx="23.5" cy="36.5" r="2.2" fill={`url(#${lightGradId})`} />
      <Circle cx="23" cy="36" r="0.8" fill="#FFFFFF" />

      {/* Right Headlight (with Bezel + Glowing Lens + Filament Core) */}
      <Circle cx="40.5" cy="36.5" r="3.2" fill="#0F172A" stroke="#64748B" strokeWidth="0.8" />
      <Circle cx="40.5" cy="36.5" r="2.2" fill={`url(#${lightGradId})`} />
      <Circle cx="40" cy="36" r="0.8" fill="#FFFFFF" />

      {/* Front Radiator / Air Intake Slits */}
      <Line x1="30" y1="35.5" x2="30" y2="38" stroke="#334155" strokeWidth="1" strokeLinecap="round" />
      <Line x1="32" y1="35" x2="32" y2="38.5" stroke="#334155" strokeWidth="1" strokeLinecap="round" />
      <Line x1="34" y1="35.5" x2="34" y2="38" stroke="#334155" strokeWidth="1" strokeLinecap="round" />
    </Svg>
  );

  if (variant === 'badge') {
    const badgeSize = s + 10;
    const innerSize = s * 0.82;
    const borderCol = badgeBorder || '#F59E0B';
    const bgCol = badgeBg || '#1E170A';

    return (
      <View
        style={[
          styles.badgeContainer,
          {
            width: badgeSize,
            height: badgeSize,
            borderRadius: badgeSize / 2,
            borderColor: borderCol,
            backgroundColor: bgCol,
          },
          style,
        ]}
      >
        <View
          style={[
            styles.badgeInnerRing,
            {
              width: badgeSize - 4,
              height: badgeSize - 4,
              borderRadius: (badgeSize - 4) / 2,
              borderColor: 'rgba(245, 158, 11, 0.45)',
            },
          ]}
        >
          {React.cloneElement(vector, { width: innerSize, height: innerSize })}
        </View>
      </View>
    );
  }

  if (variant === 'hero') {
    return (
      <View style={[styles.heroWrap, style]}>
        {vector}
      </View>
    );
  }

  return <View style={style}>{vector}</View>;
}

const styles = StyleSheet.create({
  badgeContainer: {
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#F59E0B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 5,
    elevation: 4,
  },
  badgeInnerRing: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
