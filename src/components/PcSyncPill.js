import React, { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { ClayInset, ClaySurface } from './ClayBox';
import Svg, { Defs, LinearGradient as SvgGradient, Path, Rect, Stop, Line } from 'react-native-svg';

/**
 * Glossy 3D titanium Phone SVG matching Stitch Claymorphism design.
 */
export function PhoneDeviceIcon({ size = 20, tone = 'dark' }) {
  const isOnCyan = tone === 'onCyan';
  const bodyColors = isOnCyan
    ? ['#0F172A', '#090D1A', '#020617']
    : ['#334155', '#1E293B', '#0F172A'];
  const screenColors = isOnCyan
    ? ['#E0F2FE', '#7DD3FC', '#0284C7']
    : ['#7DD3FC', '#38BDF8', '#0284C7'];

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Defs>
        <SvgGradient id="phoneBodyGrad" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0%" stopColor={bodyColors[0]} />
          <Stop offset="55%" stopColor={bodyColors[1]} />
          <Stop offset="100%" stopColor={bodyColors[2]} />
        </SvgGradient>
        <SvgGradient id="phoneScreenGrad" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0%" stopColor={screenColors[0]} />
          <Stop offset="50%" stopColor={screenColors[1]} />
          <Stop offset="100%" stopColor={screenColors[2]} />
        </SvgGradient>
      </Defs>
      <Rect
        x={6}
        y={2}
        width={12}
        height={20}
        rx={3}
        fill="url(#phoneBodyGrad)"
        stroke={isOnCyan ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.22)'}
        strokeWidth={0.9}
      />
      <Rect x={7.6} y={4} width={8.8} height={14} rx={1.5} fill="url(#phoneScreenGrad)" />
      <Path d="M8.2 4.5H15.8L10 14H8.2V4.5Z" fill="rgba(255,255,255,0.28)" />
      <Rect x={10.5} y={19.3} width={3} height={1} rx={0.5} fill="rgba(255,255,255,0.48)" />
    </Svg>
  );
}

/**
 * Glossy 3D titanium Monitor/PC SVG matching Stitch Claymorphism design.
 */
export function PcDeviceIcon({ size = 20, tone = 'dark' }) {
  const isOnCyan = tone === 'onCyan';
  const bezelColors = isOnCyan
    ? ['#1E293B', '#0F172A', '#020617']
    : ['#475569', '#1E293B', '#0F172A'];
  const screenColors = isOnCyan
    ? ['#BAE6FD', '#0284C7', '#0F172A']
    : ['#38BDF8', '#1D4ED8', '#0F172A'];
  const standColors = isOnCyan ? ['#334155', '#0F172A'] : ['#64748B', '#1E293B'];

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Defs>
        <SvgGradient id="pcBezelGrad" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0%" stopColor={bezelColors[0]} />
          <Stop offset="55%" stopColor={bezelColors[1]} />
          <Stop offset="100%" stopColor={bezelColors[2]} />
        </SvgGradient>
        <SvgGradient id="pcScreenGrad" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0%" stopColor={screenColors[0]} stopOpacity={0.9} />
          <Stop offset="60%" stopColor={screenColors[1]} stopOpacity={0.8} />
          <Stop offset="100%" stopColor={screenColors[2]} />
        </SvgGradient>
        <SvgGradient id="pcStandGrad" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0%" stopColor={standColors[0]} />
          <Stop offset="100%" stopColor={standColors[1]} />
        </SvgGradient>
      </Defs>
      <Rect
        x={2.5}
        y={3.5}
        width={19}
        height={13}
        rx={2.5}
        fill="url(#pcBezelGrad)"
        stroke={isOnCyan ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.22)'}
        strokeWidth={0.9}
      />
      <Rect x={4} y={5} width={16} height={10} rx={1.2} fill="url(#pcScreenGrad)" />
      <Path d="M4.5 5.5H14.5L7.5 14.5H4.5V5.5Z" fill="rgba(255,255,255,0.2)" />
      <Path d="M10 16.5H14L14.8 19.5H9.2L10 16.5Z" fill="url(#pcStandGrad)" />
      <Rect
        x={7}
        y={19.5}
        width={10}
        height={1.8}
        rx={0.9}
        fill="url(#pcStandGrad)"
        stroke="rgba(255,255,255,0.2)"
        strokeWidth={0.5}
      />
    </Svg>
  );
}

/**
 * Claymorphism Phone -> PC Sync Pill (supports 'live' | 'offline' | 'syncing').
 */
export default function PcSyncPill({ state = 'offline', fullWidth = false }) {
  const [packet1] = useState(() => new Animated.Value(0));
  const [packet2] = useState(() => new Animated.Value(0));
  const [spin] = useState(() => new Animated.Value(0));
  const [trackW, setTrackW] = useState(56);

  const isOffline = state === 'offline';
  const isSyncing = state === 'syncing';

  useEffect(() => {
    packet1.setValue(0);
    packet2.setValue(0);
    if (isOffline) return undefined;

    const duration = isSyncing ? 850 : 1500;
    const half = Math.round(duration / 2);

    const makeFlow = (val) =>
      Animated.loop(
        Animated.timing(val, {
          toValue: 1,
          duration,
          easing: isSyncing ? Easing.linear : Easing.inOut(Easing.ease),
          useNativeDriver: true,
        })
      );

    const loop1 = makeFlow(packet1);
    const loop2 = makeFlow(packet2);
    loop1.start();
    const delayTimer = setTimeout(() => {
      loop2.start();
    }, half);

    return () => {
      clearTimeout(delayTimer);
      loop1.stop();
      loop2.stop();
    };
  }, [isOffline, isSyncing, packet1, packet2]);

  useEffect(() => {
    spin.setValue(0);
    if (!isSyncing) return undefined;
    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 1100,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [isSyncing, spin]);

  const travel = Math.max(trackW, 44);
  const packetStyle = (anim) => ({
    transform: [
      {
        translateX: anim.interpolate({
          inputRange: [0, 1],
          outputRange: [0, travel],
        }),
      },
    ],
    opacity: anim.interpolate({
      inputRange: [0, 0.15, 0.85, 1],
      outputRange: [0, 1, 1, 0],
    }),
  });

  const spinDeg = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  return (
    <ClayInset
      radius={999}
      style={[
        styles.pill,
        fullWidth && styles.pillFull,
        isOffline ? styles.pillOffline : styles.pillLive,
      ]}
    >
      <View
        style={styles.pillInner}
        accessibilityRole="text"
        accessibilityLabel={`Phone to PC sync status: ${state}`}
      >
        {/* Continuous dotted connector dead-centered vertically */}
        <View
          style={styles.trackBg}
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (w > 0 && Math.abs(w - trackW) > 4) setTrackW(w);
          }}
          pointerEvents="none"
        >
          <Svg width={trackW} height={4} style={styles.trackSvg}>
            <Line
              x1={0}
              y1={2}
              x2={trackW}
              y2={2}
              stroke={isOffline ? '#FBBF24' : '#34D399'}
              strokeWidth={2}
              strokeDasharray="2 5"
              strokeLinecap="round"
              opacity={isOffline ? 0.75 : 0.72}
            />
          </Svg>
        </View>

        {/* Phone Clay Node */}
        <ClaySurface small radius={17} style={styles.node}>
          <PhoneDeviceIcon size={19} />
        </ClaySurface>

        {/* Center Flow Packets or Offline X */}
        <View style={styles.centerSlot}>
          {isOffline ? (
            <View style={styles.offlineBadge}>
              <Svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="#080D1D" strokeWidth={3}>
                <Path d="M6 18L18 6M6 6l12 12" strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
            </View>
          ) : (
            <View style={styles.packetTrack} pointerEvents="none">
              <Animated.View style={[styles.packet, packetStyle(packet1)]} />
              <Animated.View style={[styles.packet, packetStyle(packet2)]} />
            </View>
          )}
        </View>

        {/* PC Clay Node */}
        <ClaySurface small radius={17} style={styles.node}>
          <PcDeviceIcon size={19} />
        </ClaySurface>

        {/* Syncing Spinner Badge */}
        {isSyncing ? (
          <Animated.View style={[styles.spinnerWrap, { transform: [{ rotate: spinDeg }] }]}>
            <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#34D399" strokeWidth={2.2}>
              <Path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" strokeLinecap="round" strokeLinejoin="round" />
              <Path d="M3 3v5h5" strokeLinecap="round" strokeLinejoin="round" />
              <Path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" strokeLinecap="round" strokeLinejoin="round" />
              <Path d="M16 16h5v5" strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
          </Animated.View>
        ) : null}
      </View>
    </ClayInset>
  );
}

const styles = StyleSheet.create({
  pill: {
    padding: 5,
  },
  pillFull: {
    flex: 1,
  },
  pillLive: {
    borderBottomColor: 'rgba(52, 211, 153, 0.22)',
  },
  pillOffline: {
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  pillInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    position: 'relative',
    width: '100%',
  },
  trackBg: {
    position: 'absolute',
    left: 20,
    right: 20,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 0,
  },
  trackSvg: {
    width: '100%',
  },
  node: {
    zIndex: 10,
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerSlot: {
    flex: 1,
    minWidth: 28,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  packetTrack: {
    position: 'relative',
    width: '100%',
    height: 10,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  packet: {
    position: 'absolute',
    left: 0,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#10B981',
  },
  offlineBadge: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#FBBF24',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#FBBF24',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 6,
  },
  spinnerWrap: {
    zIndex: 10,
    marginLeft: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
