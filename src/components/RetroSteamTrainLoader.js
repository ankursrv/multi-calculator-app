import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Animated, Easing } from 'react-native';
import Svg, {
  Path,
  Rect,
  Circle,
  Defs,
  LinearGradient,
  Stop,
} from 'react-native-svg';

/**
 * RetroSteamTrainLoader
 * A charming vintage steam locomotive with animated smoke puffs (fog)
 * and rolling track movement for the train live telemetry connecting state.
 */
export default function RetroSteamTrainLoader({
  title = 'Connecting live signal...',
  subtitle = 'Syncing live telemetry from train...',
  lang = 'en',
  c,
}) {
  // Animation for the locomotive chug-chug bounce
  const [chugAnim] = useState(() => new Animated.Value(0));

  // Animations for 3 staggered smoke / fog puffs
  const [smokeAnim1] = useState(() => new Animated.Value(0));
  const [smokeAnim2] = useState(() => new Animated.Value(0));
  const [smokeAnim3] = useState(() => new Animated.Value(0));

  // Track dashed lines scrolling
  const [trackAnim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    // 1. Locomotive gentle chug bounce
    const chugLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(chugAnim, {
          toValue: -2.5,
          duration: 220,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(chugAnim, {
          toValue: 0,
          duration: 220,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ])
    );
    chugLoop.start();

    // 2. Smoke puffs staggered loop
    const createSmokeLoop = (anim, delay) => {
      return Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(anim, {
            toValue: 1,
            duration: 1600,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(anim, {
            toValue: 0,
            duration: 0,
            useNativeDriver: true,
          }),
        ])
      );
    };

    const s1 = createSmokeLoop(smokeAnim1, 0);
    const s2 = createSmokeLoop(smokeAnim2, 530);
    const s3 = createSmokeLoop(smokeAnim3, 1060);

    s1.start();
    s2.start();
    s3.start();

    // 3. Track motion
    const trackLoop = Animated.loop(
      Animated.timing(trackAnim, {
        toValue: -40,
        duration: 900,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    trackLoop.start();

    return () => {
      chugLoop.stop();
      s1.stop();
      s2.stop();
      s3.stop();
      trackLoop.stop();
    };
  }, [chugAnim, smokeAnim1, smokeAnim2, smokeAnim3, trackAnim]);

  // Helper to interpolate smoke puff style
  const getPuffStyle = (anim, initialOffsetLeft = 0) => {
    const translateY = anim.interpolate({
      inputRange: [0, 1],
      outputRange: [0, -38],
    });
    const translateX = anim.interpolate({
      inputRange: [0, 1],
      outputRange: [0, 24], // drifts backwards as train faces left
    });
    const scale = anim.interpolate({
      inputRange: [0, 0.3, 1],
      outputRange: [0.35, 1, 1.85],
    });
    const opacity = anim.interpolate({
      inputRange: [0, 0.2, 0.7, 1],
      outputRange: [0, 0.85, 0.5, 0],
    });

    return {
      position: 'absolute',
      left: 72 + initialOffsetLeft,
      top: 2,
      opacity,
      transform: [{ translateY }, { translateX }, { scale }],
    };
  };

  const isDark = !c || c.themeMode !== 'light';
  const textColor = c?.text || (isDark ? '#F1F5F9' : '#0F172A');
  const textMuted = c?.textMuted || (isDark ? '#94A3B8' : '#64748B');
  const amber = c?.amber || '#F59E0B';

  return (
    <View style={styles.container}>
      {/* Locomotive & Smoke Scene */}
      <View style={styles.stage}>
        {/* Animated Smoke Puffs emerging from Chimney (left ~72px, top ~2px) */}
        <Animated.View style={getPuffStyle(smokeAnim1, 0)}>
          <View style={styles.smokeCloud}>
            <View style={[styles.smokeBubble, styles.sb1]} />
            <View style={[styles.smokeBubble, styles.sb2]} />
            <View style={[styles.smokeBubble, styles.sb3]} />
          </View>
        </Animated.View>

        <Animated.View style={getPuffStyle(smokeAnim2, -4)}>
          <View style={styles.smokeCloud}>
            <View style={[styles.smokeBubble, styles.sb1, { width: 14, height: 14 }]} />
            <View style={[styles.smokeBubble, styles.sb2, { width: 18, height: 18 }]} />
            <View style={[styles.smokeBubble, styles.sb3, { width: 12, height: 12 }]} />
          </View>
        </Animated.View>

        <Animated.View style={getPuffStyle(smokeAnim3, 4)}>
          <View style={styles.smokeCloud}>
            <View style={[styles.smokeBubble, styles.sb1, { width: 16, height: 16 }]} />
            <View style={[styles.smokeBubble, styles.sb2, { width: 20, height: 20 }]} />
            <View style={[styles.smokeBubble, styles.sb3, { width: 14, height: 14 }]} />
          </View>
        </Animated.View>

        {/* Vintage Steam Engine Vector Illustration */}
        <Animated.View
          style={[
            styles.locoWrap,
            { transform: [{ translateY: chugAnim }] },
          ]}
        >
          <Svg width={180} height={70} viewBox="0 0 180 70">
            <Defs>
              <LinearGradient id="boilerGrad" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor="#1E293B" />
                <Stop offset="50%" stopColor="#334155" />
                <Stop offset="100%" stopColor="#0F172A" />
              </LinearGradient>
              <LinearGradient id="chimneyGrad" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0%" stopColor="#D97706" />
                <Stop offset="50%" stopColor="#F59E0B" />
                <Stop offset="100%" stopColor="#B45309" />
              </LinearGradient>
              <LinearGradient id="cabGrad" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor="#0369A1" />
                <Stop offset="60%" stopColor="#0284C7" />
                <Stop offset="100%" stopColor="#075985" />
              </LinearGradient>
              <LinearGradient id="cowGrad" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0%" stopColor="#EF4444" />
                <Stop offset="100%" stopColor="#B91C1C" />
              </LinearGradient>
            </Defs>

            {/* Cowcatcher / Pilot on left */}
            <Path d="M 22 54 L 10 54 L 20 40 Z" fill="url(#cowGrad)" />
            <Path d="M 12 52 L 20 42" stroke="#FFFFFF" strokeWidth={1} opacity={0.6} />

            {/* Main Locomotive Boiler Cylinder */}
            <Rect x={22} y={24} width={74} height={28} rx={6} fill="url(#boilerGrad)" />
            {/* Golden boiler bands */}
            <Rect x={38} y={24} width={2.5} height={28} fill="#F59E0B" opacity={0.85} />
            <Rect x={58} y={24} width={2.5} height={28} fill="#F59E0B" opacity={0.85} />
            <Rect x={78} y={24} width={2.5} height={28} fill="#F59E0B" opacity={0.85} />

            {/* Front Headlight with glowing beam */}
            <Rect x={17} y={28} width={6} height={10} rx={2} fill="#F59E0B" />
            <Circle cx={19} cy={33} r={3} fill="#FEF08A" />
            {/* Subtle beam */}
            <Path d="M 17 31 L 2 24 L 2 42 L 17 35 Z" fill="#FDE047" opacity={0.22} />

            {/* Chimney / Smoke Funnel */}
            <Path
              d="M 30 24 L 27 11 L 39 11 L 36 24 Z"
              fill="url(#chimneyGrad)"
            />
            {/* Chimney rim */}
            <Rect x={25} y={8} width={16} height={3.5} rx={1.5} fill="#F59E0B" />

            {/* Steam Dome on boiler */}
            <Path d="M 50 24 C 50 17 62 17 62 24 Z" fill="#F59E0B" />

            {/* Locomotive Driver Cab */}
            <Path
              d="M 96 15 L 140 15 L 140 52 L 96 52 Z"
              fill="url(#cabGrad)"
            />
            {/* Cab Roof curved overhang */}
            <Path d="M 93 15 Q 118 10 143 15 Z" fill="#0284C7" />
            <Rect x={92} y={14} width={52} height={2.5} rx={1} fill="#F59E0B" />

            {/* Cab Windows */}
            <Rect x={103} y={20} width={13} height={15} rx={2} fill="#E0F2FE" opacity={0.9} />
            <Rect x={121} y={20} width={13} height={15} rx={2} fill="#E0F2FE" opacity={0.9} />
            {/* Window frame cross */}
            <Path d="M 109.5 20 L 109.5 35" stroke="#0284C7" strokeWidth={1} />
            <Path d="M 127.5 20 L 127.5 35" stroke="#0284C7" strokeWidth={1} />

            {/* Coal Tender / Car attached at back */}
            <Rect x={143} y={26} width={32} height={26} rx={3} fill="#1E293B" />
            {/* Coal mound */}
            <Path d="M 145 26 Q 159 20 173 26 Z" fill="#0F172A" />
            {/* Coupler buffer */}
            <Rect x={175} y={42} width={5} height={4} rx={1} fill="#475569" />

            {/* Running Board / Chassis Line */}
            <Rect x={18} y={51} width={158} height={4} rx={1.5} fill="#475569" />

            {/* Wheels & Side Rods */}
            {/* Small pilot wheels under front */}
            <Circle cx={28} cy={57} r={6} fill="#0F172A" stroke="#94A3B8" strokeWidth={1.5} />
            <Circle cx={28} cy={57} r={2} fill="#F59E0B" />

            {/* 3 Large Driving Wheels */}
            <Circle cx={50} cy={56} r={9} fill="#0F172A" stroke="#CBD5E1" strokeWidth={2} />
            <Circle cx={50} cy={56} r={3} fill="#F59E0B" />

            <Circle cx={74} cy={56} r={9} fill="#0F172A" stroke="#CBD5E1" strokeWidth={2} />
            <Circle cx={74} cy={56} r={3} fill="#F59E0B" />

            <Circle cx={98} cy={56} r={9} fill="#0F172A" stroke="#CBD5E1" strokeWidth={2} />
            <Circle cx={98} cy={56} r={3} fill="#F59E0B" />

            {/* Tender Wheels */}
            <Circle cx={152} cy={57} r={6.5} fill="#0F172A" stroke="#94A3B8" strokeWidth={1.5} />
            <Circle cx={152} cy={57} r={2} fill="#F59E0B" />
            <Circle cx={168} cy={57} r={6.5} fill="#0F172A" stroke="#94A3B8" strokeWidth={1.5} />
            <Circle cx={168} cy={57} r={2} fill="#F59E0B" />

            {/* Connecting Side-Rod across the 3 driver wheels */}
            <Rect x={48} y={55} width={52} height={2.5} rx={1} fill="#F59E0B" />
          </Svg>
        </Animated.View>

        {/* Moving Railway Track Lines Under the Wheels */}
        <View style={styles.trackBed}>
          {/* Top Rail */}
          <View style={styles.steelRail} />
          {/* Moving Sleepers / Ties */}
          <View style={styles.sleepersContainer}>
            <Animated.View
              style={[
                styles.sleepersRow,
                { transform: [{ translateX: trackAnim }] },
              ]}
            >
              {[...Array(14)].map((_, i) => (
                <View key={i} style={styles.sleeperTie} />
              ))}
            </Animated.View>
          </View>
          {/* Bottom Rail */}
          <View style={styles.steelRail} />
        </View>
      </View>

      {/* Signal Status Typography */}
      <View style={styles.textWrap}>
        <View style={styles.radarLiveBadge}>
          <View style={[styles.radarLiveDot, { backgroundColor: amber }]} />
          <Text style={[styles.radarLiveText, { color: amber }]}>
            {lang === 'hi' ? 'लाइव रडार सिंक' : 'RADAR SYNC'}
          </Text>
        </View>

        <Text style={[styles.title, { color: textColor }]}>{title}</Text>
        <Text style={[styles.subtitle, { color: textMuted }]}>{subtitle}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: 24,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stage: {
    width: 220,
    height: 98,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'visible',
  },
  locoWrap: {
    zIndex: 2,
    position: 'relative',
  },
  smokeCloud: {
    width: 28,
    height: 28,
    position: 'relative',
  },
  smokeBubble: {
    position: 'absolute',
    borderRadius: 999,
    backgroundColor: '#E2E8F0',
    shadowColor: '#94A3B8',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.3,
    shadowRadius: 3,
    elevation: 2,
  },
  sb1: {
    width: 15,
    height: 15,
    top: 4,
    left: 2,
  },
  sb2: {
    width: 20,
    height: 20,
    top: 0,
    left: 8,
    backgroundColor: '#CBD5E1',
  },
  sb3: {
    width: 14,
    height: 14,
    top: 8,
    left: 12,
  },
  trackBed: {
    width: 210,
    height: 10,
    marginTop: -4,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  steelRail: {
    width: '100%',
    height: 1.5,
    backgroundColor: '#475569',
  },
  sleepersContainer: {
    width: 210,
    height: 6,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  sleepersRow: {
    flexDirection: 'row',
    width: 320,
  },
  sleeperTie: {
    width: 4,
    height: 6,
    backgroundColor: '#334155',
    marginHorizontal: 8,
    borderRadius: 1,
  },
  textWrap: {
    alignItems: 'center',
    marginTop: 14,
  },
  radarLiveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 10,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    marginBottom: 8,
  },
  radarLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 5,
  },
  radarLiveText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  title: {
    fontSize: 15,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 11.5,
    textAlign: 'center',
  },
});
