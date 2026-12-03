import React from 'react';
import { View, StyleSheet } from 'react-native';

/**
 * RailwayTrackLine
 * Renders an authentic railway track (patri) featuring two parallel
 * steel rails and horizontal sleepers (ties) for the station timeline.
 */
export default function RailwayTrackLine({
  isDeparted = false,
  isFirst = false,
  isLast = false,
  c,
}) {
  if (isFirst || isLast) {
    return <View style={styles.trackSpacer} />;
  }

  const railColor = isDeparted
    ? (c?.emerald || '#10B981')
    : (c?.railTrack || '#475569');

  const sleeperColor = isDeparted
    ? 'rgba(16, 185, 129, 0.4)'
    : (c?.themeMode === 'light' ? 'rgba(100, 116, 139, 0.35)' : 'rgba(148, 163, 184, 0.28)');

  return (
    <View style={styles.trackContainer}>
      {/* Left Parallel Steel Rail */}
      <View style={[styles.steelRail, { left: 4, backgroundColor: railColor }]} />
      {/* Right Parallel Steel Rail */}
      <View style={[styles.steelRail, { right: 4, backgroundColor: railColor }]} />

      {/* Cross Sleepers / Ties (Patri ke sleepers) */}
      <View style={[styles.sleeperTie, { backgroundColor: sleeperColor }]} />
      <View style={[styles.sleeperTie, { backgroundColor: sleeperColor }]} />
      <View style={[styles.sleeperTie, { backgroundColor: sleeperColor }]} />
      <View style={[styles.sleeperTie, { backgroundColor: sleeperColor }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  trackSpacer: {
    flex: 1,
    width: 28,
  },
  trackContainer: {
    flex: 1,
    width: 28,
    alignItems: 'center',
    justifyContent: 'space-evenly',
    position: 'relative',
    overflow: 'hidden',
  },
  steelRail: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 2.2,
    borderRadius: 1,
  },
  sleeperTie: {
    width: 24,
    height: 2.4,
    borderRadius: 1,
    marginVertical: 1,
  },
});
