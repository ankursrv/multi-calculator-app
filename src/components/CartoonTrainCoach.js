import React, { useState, useMemo } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import Svg, {
  Path,
  Rect,
  Circle,
} from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { resolveDynamicCoachPosition } from '../lib/trainData';

// Coach type dictionary with descriptions
const COACH_INFO = {
  ENG: { name: 'Engine (Locomotive)', class: 'WAP-7 / WDP-4D', color: '#0284C7', berths: '-' },
  LOCO: { name: 'Engine (Locomotive)', class: 'Electric / Diesel', color: '#0284C7', berths: '-' },
  SLRD: { name: 'Seating cum Luggage & Rake', class: 'Divyang & Guard', color: '#64748B', berths: '16 Seats' },
  SLR: { name: 'Seating cum Luggage Rake', class: 'Luggage & Guard', color: '#64748B', berths: '16 Seats' },
  EOG: { name: 'End On Generation', class: 'Power Car & Guard', color: '#64748B', berths: '-' },
  GS: { name: 'General Second Class', class: 'Unreserved (GEN)', color: '#F59E0B', berths: '100+ Seats' },
  GEN: { name: 'General Unreserved', class: 'General (UR)', color: '#F59E0B', berths: '100+ Seats' },
  UR: { name: 'Unreserved Coach', class: 'General', color: '#F59E0B', berths: '100+ Seats' },
  S1: { name: 'Sleeper Class (S1)', class: 'Non-AC Sleeper', color: '#10B981', berths: '72 Berths' },
  S2: { name: 'Sleeper Class (S2)', class: 'Non-AC Sleeper', color: '#10B981', berths: '72 Berths' },
  S3: { name: 'Sleeper Class (S3)', class: 'Non-AC Sleeper', color: '#10B981', berths: '72 Berths' },
  S4: { name: 'Sleeper Class (S4)', class: 'Non-AC Sleeper', color: '#10B981', berths: '72 Berths' },
  S5: { name: 'Sleeper Class (S5)', class: 'Non-AC Sleeper', color: '#10B981', berths: '72 Berths' },
  S6: { name: 'Sleeper Class (S6)', class: 'Non-AC Sleeper', color: '#10B981', berths: '72 Berths' },
  S7: { name: 'Sleeper Class (S7)', class: 'Non-AC Sleeper', color: '#10B981', berths: '72 Berths' },
  S8: { name: 'Sleeper Class (S8)', class: 'Non-AC Sleeper', color: '#10B981', berths: '72 Berths' },
  B1: { name: 'AC 3 Tier (B1)', class: '3rd AC Sleeper', color: '#38BDF8', berths: '64 Berths' },
  B2: { name: 'AC 3 Tier (B2)', class: '3rd AC Sleeper', color: '#38BDF8', berths: '64 Berths' },
  B3: { name: 'AC 3 Tier (B3)', class: '3rd AC Sleeper', color: '#38BDF8', berths: '64 Berths' },
  B4: { name: 'AC 3 Tier (B4)', class: '3rd AC Sleeper', color: '#38BDF8', berths: '64 Berths' },
  A1: { name: 'AC 2 Tier (A1)', class: '2nd AC Sleeper', color: '#818CF8', berths: '48 Berths' },
  A2: { name: 'AC 2 Tier (A2)', class: '2nd AC Sleeper', color: '#818CF8', berths: '48 Berths' },
  H1: { name: 'AC First Class (H1)', class: '1st AC Luxury', color: '#F43F5E', berths: '24 Berths' },
  HA1: { name: 'First AC cum 2-Tier (HA1)', class: '1A + 2A Hybrid', color: '#EC4899', berths: '36 Berths' },
  PC: { name: 'Pantry Car', class: 'Kitchen & Catering', color: '#EAB308', berths: '-' },
  VP: { name: 'Parcel Van', class: 'Luggage / Mail', color: '#475569', berths: '-' },
  '3E': { name: '3-Tier AC Economy', class: '3E Economy AC', color: '#0284C7', berths: '83 Berths' },
  DMC: { name: 'Driving Motor Coach', class: 'MEMU Engine Cab', color: '#475569', berths: '65 Seats' },
  TC: { name: 'Trailer Coach', class: 'MEMU Passenger', color: '#64748B', berths: '96 Seats' },
};

function getCoachDetails(code) {
  const clean = String(code || '').trim().toUpperCase();
  if (COACH_INFO[clean]) return COACH_INFO[clean];
  if (clean.startsWith('S')) return { name: `Sleeper (${clean})`, class: 'Non-AC Sleeper', color: '#10B981', berths: '72 Berths' };
  if (clean.startsWith('B') || clean.startsWith('M')) return { name: `AC 3 Tier (${clean})`, class: '3rd AC', color: '#38BDF8', berths: '64 Berths' };
  if (clean.startsWith('A')) return { name: `AC 2 Tier (${clean})`, class: '2nd AC', color: '#818CF8', berths: '48 Berths' };
  if (clean.startsWith('H')) return { name: `First AC (${clean})`, class: '1st AC', color: '#F43F5E', berths: '24 Berths' };
  if (clean.startsWith('G')) return { name: `Garib Rath 3AC (${clean})`, class: 'Economy 3AC', color: '#14B8A6', berths: '81 Berths' };
  if (clean.startsWith('D') && clean !== 'DMC') return { name: `Second Sitting (${clean})`, class: '2S Reserved', color: '#F59E0B', berths: '108 Seats' };
  if (clean.startsWith('C')) return { name: `Chair Car (${clean})`, class: 'AC Chair Car', color: '#06B6D4', berths: '78 Seats' };
  if (clean.startsWith('E') && clean !== 'EOG' && clean !== 'ENG') return { name: `Executive Class (${clean})`, class: 'Exec Chair Car', color: '#8B5CF6', berths: '56 Seats' };
  return { name: `Coach ${clean}`, class: 'Passenger Coach', color: '#64748B', berths: 'Standard' };
}

/**
 * Cartoon Locomotive SVG component
 * Recreates the blue & orange cartoon engine with chimney & smoke from the user image
 */
function CartoonLocoEngine() {
  return (
    <View style={styles.engineWrap}>
      <Svg width={96} height={76} viewBox="0 0 96 76" fill="none">
        {/* Smoke Puffs */}
        <Circle cx="24" cy="6" r="4.5" fill="#E2E8F0" fillOpacity="0.8" />
        <Circle cx="30" cy="8" r="6" fill="#F1F5F9" fillOpacity="0.9" />
        <Circle cx="21" cy="9" r="3.5" fill="#CBD5E1" fillOpacity="0.7" />

        {/* Chimney / Smokestack */}
        <Path d="M 23 15 L 29 15 L 31 28 L 21 28 Z" fill="#0284C7" />
        <Rect x="20" y="13" width="12" height="3" rx="1.5" fill="#FF5722" />

        {/* Engine Cab Roof Cap (Blue) */}
        <Path
          d="M 44 14 C 44 14 54 8 68 8 C 76 8 82 12 82 22 L 82 56 L 44 56 Z"
          fill="#0284C7"
        />

        {/* Front Nose / Boiler (Orange) */}
        <Path
          d="M 12 40 C 12 32 18 28 26 28 L 48 28 L 48 56 L 12 56 Z"
          fill="#FF5722"
        />

        {/* White Accent Stripe on Front Nose */}
        <Rect x="12" y="47" width="36" height="6" fill="#FFFFFF" />

        {/* Cowcatcher / Front Pilot Grill (Blue with Slats) */}
        <Path d="M 0 62 L 14 48 L 14 62 Z" fill="#0284C7" />
        <Path d="M 3 62 L 14 51" stroke="#005B94" strokeWidth="1.5" />
        <Path d="M 7 62 L 14 55" stroke="#005B94" strokeWidth="1.5" />
        <Path d="M 11 62 L 14 59" stroke="#005B94" strokeWidth="1.5" />

        {/* Cab Window (White with blue tint border) */}
        <Rect x="54" y="20" width="16" height="15" rx="3" fill="#FFFFFF" stroke="#005B94" strokeWidth="1.2" />

        {/* Underbody Chassis Bar */}
        <Rect x="12" y="56" width="70" height="4" fill="#334155" />

        {/* Wheels (3 wheels with rims & center pins) */}
        <Circle cx="22" cy="64" r="7" fill="#1E293B" stroke="#475569" strokeWidth="1.5" />
        <Circle cx="22" cy="64" r="2.5" fill="#FF5722" />

        <Circle cx="44" cy="64" r="7" fill="#1E293B" stroke="#475569" strokeWidth="1.5" />
        <Circle cx="44" cy="64" r="2.5" fill="#FF5722" />

        <Circle cx="66" cy="64" r="7" fill="#1E293B" stroke="#475569" strokeWidth="1.5" />
        <Circle cx="66" cy="64" r="2.5" fill="#FF5722" />

        {/* Coupler bar to next coach */}
        <Rect x="82" y="50" width="14" height="4" fill="#64748B" />
      </Svg>
      <View style={styles.engineBadge}>
        <Text style={styles.engineBadgeText}>LOCO</Text>
      </View>
    </View>
  );
}

/**
 * Cartoon Coach SVG + Layout
 * Recreates the tri-color (Blue / White / Orange) coach from the user image
 */
function CartoonCoachItem({ code, index, isSelected, onSelect }) {
  const details = getCoachDetails(code);

  return (
    <TouchableOpacity
      style={[styles.coachTouch, isSelected && styles.coachTouchSelected]}
      onPress={() => onSelect(code, index, details)}
      activeOpacity={0.85}
    >
      <View style={styles.coachSvgWrap}>
        <Svg width={118} height={76} viewBox="0 0 118 76" fill="none">
          {/* Top Blue Band / Roof */}
          <Path
            d="M 6 12 C 6 8 10 4 15 4 L 97 4 C 102 4 106 8 106 12 L 106 20 L 6 20 Z"
            fill="#0284C7"
          />

          {/* Middle White Band with Windows */}
          <Rect x="6" y="20" width="100" height="20" fill="#FFFFFF" />

          {/* Passenger Windows (4 dark rounded windows) */}
          <Rect x="14" y="24" width="14" height="11" rx="2.5" fill="#0F172A" />
          <Rect x="36" y="24" width="14" height="11" rx="2.5" fill="#0F172A" />
          <Rect x="58" y="24" width="14" height="11" rx="2.5" fill="#0F172A" />
          <Rect x="80" y="24" width="14" height="11" rx="2.5" fill="#0F172A" />

          {/* Bottom Orange Band */}
          <Path
            d="M 6 40 L 106 40 L 106 52 C 106 54 104 56 102 56 L 10 56 C 8 56 6 54 6 52 Z"
            fill="#FF5722"
          />

          {/* Sparkle Glint on Orange Body */}
          <Path d="M 98 47 L 100 44 L 102 47 L 100 50 Z" fill="#FFFFFF" fillOpacity="0.75" />

          {/* Underbody Chassis */}
          <Rect x="8" y="56" width="96" height="3" fill="#334155" />

          {/* Left Bogie Wheels */}
          <Circle cx="24" cy="64" r="6.5" fill="#1E293B" stroke="#475569" strokeWidth="1.5" />
          <Circle cx="24" cy="64" r="2.2" fill="#E2E8F0" />
          <Circle cx="40" cy="64" r="6.5" fill="#1E293B" stroke="#475569" strokeWidth="1.5" />
          <Circle cx="40" cy="64" r="2.2" fill="#E2E8F0" />

          {/* Right Bogie Wheels */}
          <Circle cx="72" cy="64" r="6.5" fill="#1E293B" stroke="#475569" strokeWidth="1.5" />
          <Circle cx="72" cy="64" r="2.2" fill="#E2E8F0" />
          <Circle cx="88" cy="64" r="6.5" fill="#1E293B" stroke="#475569" strokeWidth="1.5" />
          <Circle cx="88" cy="64" r="2.2" fill="#E2E8F0" />

          {/* Coupling link to next coach */}
          <Rect x="106" y="49" width="12" height="4" fill="#64748B" />
        </Svg>

        {/* Coach Label overlay */}
        <View style={styles.coachLabelBadge}>
          <Text style={styles.coachCodeText}>{code}</Text>
          <Text style={styles.coachClassText} numberOfLines={1}>{details.class.split(' ')[0]}</Text>
        </View>

        {/* Position number */}
        <View style={styles.posBadge}>
          <Text style={styles.posBadgeText}>#{index + 1}</Text>
        </View>
      </View>
    </TouchableOpacity>
  );
}

/**
 * CartoonTrainCoach
 * Displays the complete train rake formation in horizontal cartoon style
 */
export default function CartoonTrainCoach({
  trainNumber = '',
  trainName = '',
  coachPosition,
  lang = 'en',
  c,
}) {
  const isHi = lang === 'hi';

  // Compute dynamic authentic coach list for THIS specific train
  const coaches = useMemo(() => {
    return resolveDynamicCoachPosition(trainNumber, trainName, coachPosition);
  }, [trainNumber, trainName, coachPosition]);

  const [selectedCoachIndex, setSelectedCoachIndex] = useState(3);
  const activeIndex = Math.min(Math.max(0, selectedCoachIndex), Math.max(0, coaches.length - 1));
  const activeCode = coaches[activeIndex] || 'S1';
  const activeDetails = getCoachDetails(activeCode);

  const handleSelect = (_code, index) => {
    setSelectedCoachIndex(index);
  };

  return (
    <View style={[styles.container, { backgroundColor: c.glassStrong, borderColor: c.borderStrong }]}>
      {/* Header bar */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Ionicons name="git-commit-outline" size={16} color={c.amber} style={{ marginRight: 6 }} />
          <Text style={[styles.title, { color: c.text }]}>
            {isHi ? `ट्रेन ${trainNumber} का कोच लेआउट` : `Train ${trainNumber} Coach Layout`}
          </Text>
        </View>
        <Text style={[styles.countBadge, { color: c.emerald, backgroundColor: c.emeraldSoft }]}>
          {coaches.length} Coaches
        </Text>
      </View>

      {/* Horizontal Train Track Strip */}
      <View style={styles.trackContainer}>
        {/* Continuous Ground Rail Track under wheels */}
        <View style={[styles.railLine, { backgroundColor: c.railTrack }]} />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          {/* Front Engine */}
          <CartoonLocoEngine />

          {/* Connected Coaches */}
          {coaches.map((code, idx) => (
            <CartoonCoachItem
              key={`${code}-${idx}`}
              code={code}
              index={idx}
              isSelected={activeIndex === idx}
              onSelect={handleSelect}
            />
          ))}
        </ScrollView>
      </View>

      {/* Selected Coach Inspector Card */}
      <View style={[styles.infoCard, { backgroundColor: c.glassSoft, borderColor: c.border }]}>
        <View style={styles.infoTop}>
          <View style={[styles.infoCodePill, { backgroundColor: activeDetails.color }]}>
            <Text style={styles.infoCodeText}>{activeCode}</Text>
          </View>
          <View style={styles.infoTextWrap}>
            <Text style={[styles.infoTitle, { color: c.text }]}>
              {activeDetails.name}
            </Text>
            <Text style={[styles.infoSub, { color: c.textMuted }]}>
              {activeDetails.class} • {activeDetails.berths} • Position: #{activeIndex + 1} from Engine
            </Text>
          </View>
        </View>
      </View>

      {/* Legend */}
      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#F59E0B' }]} />
          <Text style={[styles.legendText, { color: c.textDim }]}>GEN (General)</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#10B981' }]} />
          <Text style={[styles.legendText, { color: c.textDim }]}>SL (Sleeper)</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#38BDF8' }]} />
          <Text style={[styles.legendText, { color: c.textDim }]}>3A (AC 3 Tier)</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: '#818CF8' }]} />
          <Text style={[styles.legendText, { color: c.textDim }]}>2A (AC 2 Tier)</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 14,
    borderRadius: 20,
    borderWidth: 1.5,
    paddingTop: 12,
    paddingBottom: 10,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    marginBottom: 8,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  countBadge: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  trackContainer: {
    position: 'relative',
    paddingVertical: 4,
  },
  railLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 22,
    height: 3,
    zIndex: 0,
  },
  scrollContent: {
    paddingHorizontal: 12,
    alignItems: 'flex-end',
    zIndex: 1,
  },
  engineWrap: {
    alignItems: 'center',
    marginRight: -4,
  },
  engineBadge: {
    position: 'absolute',
    top: 36,
    left: 24,
    backgroundColor: 'rgba(2, 6, 23, 0.75)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  engineBadgeText: {
    color: '#38BDF8',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  coachTouch: {
    marginRight: -4,
    alignItems: 'center',
    borderRadius: 8,
  },
  coachTouchSelected: {
    transform: [{ translateY: -4 }],
  },
  coachSvgWrap: {
    position: 'relative',
  },
  coachLabelBadge: {
    position: 'absolute',
    top: 25,
    left: 36,
    right: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coachCodeText: {
    color: '#0F172A',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  coachClassText: {
    color: '#475569',
    fontSize: 7.5,
    fontWeight: '700',
  },
  posBadge: {
    position: 'absolute',
    top: 6,
    right: 18,
    backgroundColor: 'rgba(2, 6, 23, 0.65)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  posBadgeText: {
    color: '#FFFFFF',
    fontSize: 8,
    fontWeight: '700',
  },
  infoCard: {
    marginHorizontal: 14,
    marginTop: 8,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  infoTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  infoCodePill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    marginRight: 10,
  },
  infoCodeText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 13,
  },
  infoTextWrap: {
    flex: 1,
  },
  infoTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  infoSub: {
    fontSize: 11,
    marginTop: 2,
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
    paddingHorizontal: 10,
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.15)',
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 4,
    marginVertical: 2,
  },
  legendDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    marginRight: 4,
  },
  legendText: {
    fontSize: 10,
    fontWeight: '500',
  },
});
