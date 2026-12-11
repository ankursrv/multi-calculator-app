import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

/**
 * High-craft Fintech "PLACE ORDER" CTA Button.
 * Features:
 * - Height 48px, borderRadius 12px, bold uppercase tracking
 * - Smooth gradient morph (0.3s cubic-bezier(0.22, 1, 0.36, 1)):
 *   Buy (#10B981 -> #059669) <-> Sell (#F43F5E -> #E11D48)
 * - Top-lit inner rim highlight + ambient outer glow (intensifies & lifts -1px on hover)
 * - Periodic diagonal light shimmer sweep every 3.5 seconds (-120% -> +120%)
 * - Tactile press scale(0.97)
 */
export default function PlaceOrderButton({
  side = 'Buy', // 'Buy' | 'Sell'
  onPress,
  loading = false,
  disabled = false,
  label = 'PLACE ORDER',
  style,
}) {
  const isSell = String(side).toLowerCase() === 'sell';

  const [morphAnim] = useState(() => new Animated.Value(isSell ? 1 : 0));
  const [pressScale] = useState(() => new Animated.Value(1));
  const [hoverLift] = useState(() => new Animated.Value(0));
  const [shimmerAnim] = useState(() => new Animated.Value(0));
  const [hovered, setHovered] = useState(false);
  const [btnWidth, setBtnWidth] = useState(200);

  // Smooth 0.3s cubic-bezier(0.22, 1, 0.36, 1) gradient morph between Buy & Sell
  useEffect(() => {
    Animated.timing(morphAnim, {
      toValue: isSell ? 1 : 0,
      duration: 300,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: true,
    }).start();
  }, [isSell, morphAnim]);

  // Periodic diagonal light shimmer every 3.5 seconds
  useEffect(() => {
    const shimmerLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(shimmerAnim, {
          toValue: 1,
          duration: 950,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.delay(2550),
        Animated.timing(shimmerAnim, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ])
    );
    shimmerLoop.start();
    return () => shimmerLoop.stop();
  }, [shimmerAnim]);

  const handlePressIn = () => {
    Animated.timing(pressScale, {
      toValue: 0.97,
      duration: 90,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(pressScale, {
      toValue: 1,
      friction: 6,
      tension: 180,
      useNativeDriver: true,
    }).start();
  };

  const handleHoverIn = () => {
    setHovered(true);
    Animated.timing(hoverLift, {
      toValue: -1,
      duration: 180,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: true,
    }).start();
  };

  const handleHoverOut = () => {
    setHovered(false);
    Animated.timing(hoverLift, {
      toValue: 0,
      duration: 180,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: true,
    }).start();
  };

  // Sweep from -120% to +120% of button width
  const shimmerTranslateX = shimmerAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-btnWidth * 1.2, btnWidth * 1.2],
  });

  const webShadow = isSell
    ? hovered
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.42), 0 12px 28px -3px rgba(244, 63, 94, 0.62)'
      : 'inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 8px 24px -4px rgba(244, 63, 94, 0.45)'
    : hovered
    ? 'inset 0 1px 0 rgba(255, 255, 255, 0.42), 0 12px 28px -3px rgba(16, 185, 129, 0.62)'
    : 'inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 8px 24px -4px rgba(16, 185, 129, 0.45)';

  return (
    <Animated.View
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - btnWidth) > 2) setBtnWidth(w);
      }}
      style={[
        styles.outerGlow,
        {
          shadowColor: isSell ? '#F43F5E' : '#10B981',
          shadowOpacity: hovered ? 0.6 : 0.45,
          transform: [{ translateY: hoverLift }, { scale: pressScale }],
        },
        Platform.OS === 'web' && {
          boxShadow: webShadow,
          transitionProperty: 'box-shadow',
          transitionDuration: '300ms',
          transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
        },
        style,
      ]}
    >
      <Pressable
        onPress={onPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        onHoverIn={handleHoverIn}
        onHoverOut={handleHoverOut}
        disabled={disabled || loading}
        style={styles.pressable}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        {/* Base Emerald Layer (Buy) */}
        <LinearGradient
          colors={['#10B981', '#059669']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />

        {/* Smoothly Morphing Crimson Layer (Sell) */}
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { opacity: morphAnim }]}
        >
          <LinearGradient
            colors={['#F43F5E', '#E11D48']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        {/* Top-Lit Rim Highlight (cross-platform inset 0 1px 0 rgba(255,255,255,0.35)) */}
        <View pointerEvents="none" style={styles.topRimHighlight} />

        {/* Periodic Diagonal Light Shimmer */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.shimmerBeam,
            {
              width: Math.max(80, btnWidth * 0.55),
              transform: [{ translateX: shimmerTranslateX }, { skewX: '-22deg' }],
            },
          ]}
        >
          <LinearGradient
            colors={[
              'rgba(255, 255, 255, 0)',
              'rgba(255, 255, 255, 0.25)',
              'rgba(255, 255, 255, 0)',
            ]}
            locations={[0.2, 0.5, 0.8]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        {/* CTA Label */}
        {loading ? (
          <ActivityIndicator size="small" color="#FFFFFF" />
        ) : (
          <Text style={styles.ctaText}>{String(label).toUpperCase()}</Text>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  outerGlow: {
    height: 48,
    borderRadius: 12,
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 16,
    elevation: 8,
  },
  pressable: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topRimHighlight: {
    position: 'absolute',
    top: 0,
    left: 1,
    right: 1,
    height: 1.2,
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
  },
  shimmerBeam: {
    position: 'absolute',
    top: -10,
    bottom: -10,
    left: 0,
  },
  ctaText: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 1.1,
    textTransform: 'uppercase',
  },
});
