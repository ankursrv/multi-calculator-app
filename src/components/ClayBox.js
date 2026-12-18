import React from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

/**
 * Soft 3D Claymorphism surfaces tuned to the PC Cloud Backup design.md palette
 * (#0e1323 canvas, #080d1d inset, #25293a -> #1a1f30 -> #161b2b raised clay,
 * #38bdf8 primary cyan glow) using smooth inner cushion gradients instead of
 * rigid hard borders.
 */
export function ClaySurface({
  children,
  style,
  wrapperStyle,
  colors = ['#25293A', '#1A1F30', '#161B2B'],
  radius = 26,
  small = false,
}) {
  return (
    <View style={[small ? styles.outerShadowSm : styles.outerShadow, { borderRadius: radius }, wrapperStyle]}>
      <LinearGradient
        colors={colors}
        locations={[0, 0.55, 1]}
        start={{ x: 0.08, y: 0 }}
        end={{ x: 0.92, y: 1 }}
        style={[
          small ? styles.raisedRimSm : styles.raisedRim,
          { borderRadius: radius },
          style,
        ]}
      >
        {/* Top-left puffy inner white pillow sheen */}
        <LinearGradient
          colors={['rgba(255, 255, 255, 0.10)', 'rgba(255, 255, 255, 0.03)', 'rgba(255, 255, 255, 0)']}
          locations={[0, 0.25, 0.65]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.75, y: 0.75 }}
          style={[StyleSheet.absoluteFillObject, { borderRadius: radius }]}
          pointerEvents="none"
        />
        {/* Bottom-right soft inner depth cushion */}
        <LinearGradient
          colors={['rgba(8, 13, 29, 0)', 'rgba(8, 13, 29, 0.35)', 'rgba(4, 7, 18, 0.68)']}
          locations={[0.45, 0.8, 1]}
          start={{ x: 0.15, y: 0.15 }}
          end={{ x: 1, y: 1 }}
          style={[StyleSheet.absoluteFillObject, { borderRadius: radius }]}
          pointerEvents="none"
        />
        {children}
      </LinearGradient>
    </View>
  );
}

export function ClayInset({ children, style, wrapperStyle, radius = 999 }) {
  return (
    <LinearGradient
      colors={['#050814', '#080D1D', '#0E1428']}
      locations={[0, 0.45, 1]}
      start={{ x: 0.08, y: 0 }}
      end={{ x: 0.92, y: 1 }}
      style={[styles.insetRim, { borderRadius: radius }, wrapperStyle, style]}
    >
      {children}
    </LinearGradient>
  );
}

export function ClayCyanSurface({ children, style, wrapperStyle, radius = 16, disabled = false }) {
  return (
    <View style={[styles.cyanOuterShadow, { borderRadius: radius }, wrapperStyle, disabled && styles.disabledWrap]}>
      <LinearGradient
        colors={['#7AD7FF', '#38BDF8', '#0EA5E9']}
        locations={[0, 0.5, 1]}
        start={{ x: 0.08, y: 0 }}
        end={{ x: 0.92, y: 1 }}
        style={[styles.cyanRim, { borderRadius: radius }, style]}
      >
        {/* Soft pillowy gloss along top-left edge */}
        <LinearGradient
          colors={['rgba(255, 255, 255, 0.48)', 'rgba(255, 255, 255, 0.08)', 'rgba(255, 255, 255, 0)']}
          locations={[0, 0.28, 0.65]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.65, y: 0.7 }}
          style={[StyleSheet.absoluteFillObject, { borderRadius: radius }]}
          pointerEvents="none"
        />
        {/* Soft deeper cyan inner shade bottom-right */}
        <LinearGradient
          colors={['rgba(2, 132, 199, 0)', 'rgba(2, 132, 199, 0.52)']}
          locations={[0.55, 1]}
          start={{ x: 0.2, y: 0.2 }}
          end={{ x: 1, y: 1 }}
          style={[StyleSheet.absoluteFillObject, { borderRadius: radius }]}
          pointerEvents="none"
        />
        {children}
      </LinearGradient>
    </View>
  );
}

const styles = StyleSheet.create({
  outerShadow: {
    backgroundColor: '#161B2B',
    elevation: 10,
    shadowColor: '#03060F',
    shadowOffset: { width: 6, height: 10 },
    shadowOpacity: 0.75,
    shadowRadius: 16,
  },
  outerShadowSm: {
    backgroundColor: '#161B2B',
    elevation: 6,
    shadowColor: '#03060F',
    shadowOffset: { width: 4, height: 6 },
    shadowOpacity: 0.65,
    shadowRadius: 10,
  },
  raisedRim: {
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  raisedRimSm: {
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.085)',
  },
  insetRim: {
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.045)',
    borderTopColor: 'rgba(2, 4, 12, 0.85)',
  },
  cyanOuterShadow: {
    backgroundColor: '#0EA5E9',
    elevation: 9,
    shadowColor: '#38BDF8',
    shadowOffset: { width: 3, height: 6 },
    shadowOpacity: 0.42,
    shadowRadius: 12,
  },
  cyanRim: {
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
  },
  disabledWrap: {
    opacity: 0.55,
  },
});
