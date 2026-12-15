import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  Platform,
  Image,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Colors } from '../theme/colors';
import GradientText from '../components/GradientText';
import SamaaBhavCardGlow from '../components/SamaaBhavCardGlow';
import KharchaCardGlow from '../components/KharchaCardGlow';
import FdCardGlow from '../components/FdCardGlow';
import KhataCardGlow from '../components/KhataCardGlow';
import GoldRateCardGlow from '../components/GoldRateCardGlow';
import TyohaarCardGlow from '../components/TyohaarCardGlow';
import StockMarketCardGlow from '../components/StockMarketCardGlow';
import PcStorageCardGlow from '../components/PcStorageCardGlow';
import ProfileMenuModal from '../components/ProfileMenuModal';
import LoginModal from '../components/LoginModal';
import EditProfileModal from '../components/EditProfileModal';
import useTodayPanchang from '../hooks/useTodayPanchang';
import { useAuth, getUserBadgeInitials } from '../context/AuthContext';

export default function HomeScreen({ onSelectScreen }) {
  const { currentUser, isLoggedIn } = useAuth();
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showEditProfileModal, setShowEditProfileModal] = useState(false);

  // Today's tithi / nakshatra / yoga / karana / rashi, shown live in the card
  const { headLine, angaLine, subLine } = useTodayPanchang();

  return (
    <View style={styles.container}>
      {/* Fixed Sticky Header with Gradient, Shadow & Accent Line */}
      <LinearGradient
        colors={['#0B1220', '#151016', '#241307']}
        locations={[0, 0.55, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0.9 }}
        style={styles.headerWrapper}
      >
        <View style={styles.header}>
          <LinearGradient
            colors={Colors.gradientColors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.logoGradient}
          >
            <MaterialCommunityIcons name="calculator-variant" size={27} color="#FFFFFF" />
          </LinearGradient>
          <View style={styles.headerTextWrap}>
            <Text style={styles.headerOverline}>WELCOME 👋</Text>
            <GradientText
              text="All Calculators"
              style={styles.appTitle}
              colors={['#FBBF24', '#F97316', '#EA580C']}
            />
            <View style={styles.subtitleRow}>
              <Ionicons name="sparkles" size={12} color="#FB923C" style={{ marginRight: 5 }} />
              <Text style={styles.appSubtitle}>Smart Calculators Hub</Text>
            </View>
          </View>

          {/* User Profile / Login Header Button */}
          {isLoggedIn && currentUser ? (
            <TouchableOpacity
              onPress={() => setShowProfileMenu(true)}
              activeOpacity={0.8}
            >
              <LinearGradient
                colors={['#FBBF24', '#F97316', '#EA580C']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.avatarGradientRing}
              >
                <View style={styles.avatarInnerContainer}>
                  {currentUser.avatarImage ? (
                    <Image source={{ uri: currentUser.avatarImage }} style={styles.headerAvatarImg} />
                  ) : (
                    <Text style={styles.avatarInitialsText}>
                      {getUserBadgeInitials(currentUser.name || 'User')}
                    </Text>
                  )}
                </View>
              </LinearGradient>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.loginHeaderBtn}
              onPress={() => setShowLoginModal(true)}
              activeOpacity={0.8}
            >
              <Text style={styles.loginHeaderBtnText}>Login</Text>
            </TouchableOpacity>
          )}
        </View>
      </LinearGradient>

      {/* Fake drop-shadow fade (real shadows don't render on gradient views in Android) */}
      <LinearGradient
        colors={['rgba(100, 116, 139, 0.28)', 'rgba(100, 116, 139, 0)']}
        style={styles.headerShadowFade}
        pointerEvents="none"
      />

      {/* Scrollable Feature List (Only this scrolls when more items are added) */}
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        removeClippedSubviews={false}
      >
        {/* Featured Calculator Card: Kirana Calculator */}
        <View style={styles.cardsList}>
          <TouchableOpacity
            style={styles.popularCardWrapper}
            onPress={() => onSelectScreen('kirana')}
            activeOpacity={0.85}
          >
            <LinearGradient
              colors={['#211b1b', '#39251d', '#56270f']}
              locations={[0, 0.55, 1]}
              start={{ x: 0, y: 0.1 }}
              end={{ x: 0.85, y: 1 }}
              style={styles.popularCardGradient}
            >
              {/* Exact SVG glow from user's samaa-bhav-card-glow.svg */}
              <SamaaBhavCardGlow />

              {/* Left Weighing-Scale Icon (Kirana = weight ↔ price) */}
              <LinearGradient
                colors={['#FFAA00', '#FF7700', '#F54A00']}
                start={{ x: 0, y: 0 }}
                end={{ x: 0.2, y: 1 }}
                style={styles.popularIconBox}
              >
                <MaterialCommunityIcons name="scale-balance" size={30} color="#FFFFFF" />
              </LinearGradient>

              {/* Body */}
              <View style={styles.popularCardBody}>
                <Text style={styles.popularCardTitle}>Kirana Calculator</Text>

                <Text style={styles.popularCardDescHindi} numberOfLines={1}>
                  Calculate savings by rate or cost by weight
                </Text>
                <Text style={styles.popularCardDescEng} numberOfLines={1}>
                  Weight (kg/gm) to Price & Rate Variation Solver
                </Text>
              </View>

              {/* Right Arrow Chevron */}
              <Ionicons
                name="chevron-forward"
                size={26}
                color="#F59E0B"
                style={{ marginLeft: 8 }}
              />
            </LinearGradient>
          </TouchableOpacity>

          {/* Kharcha Tracker — Variant B (cool slate + emerald ledger glow) */}
          <TouchableOpacity
            style={styles.trackerCardWrapper}
            onPress={() => onSelectScreen('kharcha')}
            activeOpacity={0.85}
          >
            <LinearGradient
              colors={['#0B1220', '#12252C', '#0E3A2C']}
              locations={[0, 0.55, 1]}
              start={{ x: 0, y: 0.1 }}
              end={{ x: 0.85, y: 1 }}
              style={styles.trackerCardGradient}
            >
              <KharchaCardGlow />

              <LinearGradient
                colors={['#34D399', '#059669']}
                start={{ x: 0, y: 0 }}
                end={{ x: 0.2, y: 1 }}
                style={styles.trackerIconBox}
              >
                <MaterialCommunityIcons name="notebook-outline" size={30} color="#FFFFFF" />
              </LinearGradient>

              <View style={styles.trackerCardBody}>
                <Text style={styles.trackerCardTitle}>Daily Expenses</Text>
                <Text style={styles.trackerCardDescHindi} numberOfLines={1}>
                  Track day-by-day expenses — every item & price
                </Text>
                <Text style={styles.trackerCardDescEng} numberOfLines={1}>
                  Monthly & yearly expense register
                </Text>
              </View>

              <Ionicons
                name="chevron-forward"
                size={26}
                color="#34D399"
                style={{ marginLeft: 8 }}
              />
            </LinearGradient>
          </TouchableOpacity>

          {/* FD Calculator — banking deep-blue theme (same layout as other cards) */}
          <TouchableOpacity
            style={styles.fdCardWrapper}
            onPress={() => onSelectScreen('fd')}
            activeOpacity={0.85}
          >
            <LinearGradient
              colors={['#0B1220', '#12213F', '#0E2E63']}
              locations={[0, 0.55, 1]}
              start={{ x: 0, y: 0.1 }}
              end={{ x: 0.85, y: 1 }}
              style={styles.fdCardGradient}
            >
              <FdCardGlow />

              <LinearGradient
                colors={['#38BDF8', '#2563EB']}
                start={{ x: 0, y: 0 }}
                end={{ x: 0.2, y: 1 }}
                style={styles.fdIconBox}
              >
                <MaterialCommunityIcons name="bank" size={30} color="#FFFFFF" />
              </LinearGradient>

              <View style={styles.fdCardBody}>
                <Text style={styles.fdCardTitle}>FD Calculator</Text>
                <Text style={styles.fdCardDescHindi} numberOfLines={1}>
                  Calculate interest and maturity amount on FD
                </Text>
                <Text style={styles.fdCardDescEng} numberOfLines={1}>
                  Fixed Deposit maturity &amp; interest planner · Banking
                </Text>
              </View>

              <Ionicons
                name="chevron-forward"
                size={26}
                color="#38BDF8"
                style={{ marginLeft: 8 }}
              />
            </LinearGradient>
          </TouchableOpacity>

          {/* Smart Khata — violet ledger theme (same layout as other cards) */}
          <TouchableOpacity
            style={styles.khataCardWrapper}
            onPress={() => onSelectScreen('bill')}
            activeOpacity={0.85}
          >
            <LinearGradient
              colors={['#0B1220', '#1B1634', '#3A1E70']}
              locations={[0, 0.55, 1]}
              start={{ x: 0, y: 0.1 }}
              end={{ x: 0.85, y: 1 }}
              style={styles.khataCardGradient}
            >
              <KhataCardGlow />

              <LinearGradient
                colors={['#A78BFA', '#7C3AED']}
                start={{ x: 0, y: 0 }}
                end={{ x: 0.2, y: 1 }}
                style={styles.khataIconBox}
              >
                <MaterialCommunityIcons name="book-open-variant" size={30} color="#FFFFFF" />
              </LinearGradient>

              <View style={styles.khataCardBody}>
                <Text style={styles.khataCardTitle}>Smart Khata</Text>
                <Text style={styles.khataCardDescHindi} numberOfLines={1}>
                  Manage item bills & split equally with friends
                </Text>
                <Text style={styles.khataCardDescEng} numberOfLines={1}>
                  Bill split &amp; share summary · WhatsApp ready
                </Text>
              </View>

              <Ionicons
                name="chevron-forward"
                size={26}
                color="#A78BFA"
                style={{ marginLeft: 8 }}
              />
            </LinearGradient>
          </TouchableOpacity>

          {/* Live Gold-Silver Rates — radiant gold theme (same layout as other cards) */}
          <TouchableOpacity
            style={styles.goldCardWrapper}
            onPress={() => onSelectScreen('gold')}
            activeOpacity={0.85}
          >
            <LinearGradient
              colors={['#0B1220', '#2A1A08', '#4A2D06']}
              locations={[0, 0.55, 1]}
              start={{ x: 0, y: 0.1 }}
              end={{ x: 0.85, y: 1 }}
              style={styles.goldCardGradient}
            >
              <GoldRateCardGlow />

              <LinearGradient
                colors={['#FDE68A', '#F59E0B']}
                start={{ x: 0, y: 0 }}
                end={{ x: 0.2, y: 1 }}
                style={styles.goldIconBox}
              >
                <MaterialCommunityIcons name="cash" size={30} color="#FFFFFF" />
              </LinearGradient>

              <View style={styles.goldCardBody}>
                <Text style={styles.goldCardTitle}>Live Gold-Silver Rates</Text>
                <Text style={styles.goldCardDescHindi} numberOfLines={1}>
                  Live gold & silver prices per gram by city
                </Text>
                <Text style={styles.goldCardDescEng} numberOfLines={1}>
                  Live gold &amp; silver rates · Kanpur, Delhi, Mumbai
                </Text>
              </View>

              <Ionicons
                name="chevron-forward"
                size={26}
                color="#FCD34D"
                style={{ marginLeft: 8 }}
              />
            </LinearGradient>
          </TouchableOpacity>

          {/* Tyohaar Patra — sacred maroon + marigold panchang calendar */}
          <TouchableOpacity
            style={styles.calendarCardWrapper}
            onPress={() => onSelectScreen('calendar')}
            activeOpacity={0.85}
          >
            <LinearGradient
              colors={['#0B1220', '#2B0F14', '#6B1A24']}
              locations={[0, 0.55, 1]}
              start={{ x: 0, y: 0.1 }}
              end={{ x: 0.85, y: 1 }}
              style={styles.calendarCardGradient}
            >
              <TyohaarCardGlow />

              <LinearGradient
                colors={['#FDBA74', '#E11D48']}
                start={{ x: 0, y: 0 }}
                end={{ x: 0.2, y: 1 }}
                style={styles.calendarIconBox}
              >
                <MaterialCommunityIcons name="calendar-month" size={30} color="#FFFFFF" />
              </LinearGradient>

              <View style={styles.calendarCardBody}>
                <Text style={styles.calendarCardTitle}>Calendar</Text>
                {/* Every line is numberOfLines={1} so the card height is fixed
                    from the first paint — Android detaches a ScrollView child's
                    views if that height changes later */}
                <Text style={styles.calendarCardDescHindi} numberOfLines={1}>
                  {headLine || 'शुद्ध पंचांग · तिथि व त्योहार'}
                </Text>
                <Text style={styles.calendarCardDescHindi} numberOfLines={1}>
                  {angaLine || 'तिथि · नक्षत्र · योग · करण'}
                </Text>
                <Text style={styles.calendarCardDescEng} numberOfLines={1}>
                  {subLine || 'आज की तारीख · त्योहार / वार'}
                </Text>
              </View>

              <Ionicons
                name="chevron-forward"
                size={26}
                color="#FDBA74"
                style={{ marginLeft: 8 }}
              />
            </LinearGradient>
          </TouchableOpacity>

          {/* AI Stock Market — NSE / BSE Analysis & Risk Planner */}
          <TouchableOpacity
            style={styles.stockCardWrapper}
            onPress={() => onSelectScreen('stock')}
            activeOpacity={0.85}
          >
            <LinearGradient
              colors={['#0B1220', '#0D2626', '#063B31']}
              locations={[0, 0.55, 1]}
              start={{ x: 0, y: 0.1 }}
              end={{ x: 0.85, y: 1 }}
              style={styles.stockCardGradient}
            >
              <StockMarketCardGlow />

              <LinearGradient
                colors={['#34D399', '#0D9488']}
                start={{ x: 0, y: 0 }}
                end={{ x: 0.2, y: 1 }}
                style={styles.stockIconBox}
              >
                <MaterialCommunityIcons name="chart-line" size={30} color="#FFFFFF" />
              </LinearGradient>

              <View style={styles.stockCardBody}>
                <Text style={styles.stockCardTitle}>Stock Market</Text>
                <Text style={styles.stockCardDescHindi} numberOfLines={1}>
                  NSE &amp; BSE AI Stock Analysis · BUY/SELL/WAIT Signals
                </Text>
                <Text style={styles.stockCardDescEng} numberOfLines={1}>
                  NIFTY, SENSEX, Scanner, Target/SL &amp; Position Sizing
                </Text>
              </View>

              <Ionicons
                name="chevron-forward"
                size={26}
                color="#34D399"
                style={{ marginLeft: 8 }}
              />
            </LinearGradient>
          </TouchableOpacity>

          {/* PC Claude Storage — phone ki saari files category wise */}
          <TouchableOpacity
            style={styles.pcStorageCardWrapper}
            onPress={() => onSelectScreen('phonefiles')}
            activeOpacity={0.85}
          >
            <LinearGradient
              colors={['#0B1220', '#131B3A', '#1B2A6B']}
              locations={[0, 0.55, 1]}
              start={{ x: 0, y: 0.1 }}
              end={{ x: 0.85, y: 1 }}
              style={styles.pcStorageCardGradient}
            >
              <PcStorageCardGlow />

              <LinearGradient
                colors={['#38BDF8', '#6366F1']}
                start={{ x: 0, y: 0 }}
                end={{ x: 0.2, y: 1 }}
                style={styles.pcStorageIconBox}
              >
                <MaterialCommunityIcons name="folder-multiple" size={30} color="#FFFFFF" />
              </LinearGradient>

              <View style={styles.pcStorageCardBody}>
                <Text style={styles.pcStorageCardTitle}>PC Claude Storage</Text>
                <Text style={styles.pcStorageCardDescHindi} numberOfLines={1}>
                  Phone ki saari files — photos, videos, docs, PDF
                </Text>
                <Text style={styles.pcStorageCardDescEng} numberOfLines={1}>
                  Categories · Screenshots · WhatsApp · Instagram · Share
                </Text>
              </View>

              <Ionicons
                name="chevron-forward"
                size={26}
                color="#7DD3FC"
                style={{ marginLeft: 8 }}
              />
            </LinearGradient>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Profile & Login Modals */}
      <ProfileMenuModal
        visible={showProfileMenu}
        onClose={() => setShowProfileMenu(false)}
        onOpenLogin={() => setShowLoginModal(true)}
        onOpenEditProfile={() => setShowEditProfileModal(true)}
      />

      <LoginModal
        visible={showLoginModal}
        onClose={() => setShowLoginModal(false)}
      />

      <EditProfileModal
        visible={showEditProfileModal}
        onClose={() => setShowEditProfileModal(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.bgDark,
  },
  headerWrapper: {
    paddingHorizontal: 14,
    paddingTop: 16,
    paddingBottom: 16,
    zIndex: 20,
  },
  headerShadowFade: {
    height: 18,
    marginTop: -2,
    zIndex: 19,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  logoGradient: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    shadowColor: Colors.orange,
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 8,
  },
  headerTextWrap: {
    flex: 1,
    marginLeft: 2,
  },
  headerOverline: {
    fontSize: 10,
    fontWeight: '700',
    color: 'rgba(248, 250, 252, 0.55)',
    letterSpacing: 1.6,
    marginBottom: 1,
  },
  appTitle: {
    fontSize: 23,
    fontWeight: '800',
    color: Colors.text,
    letterSpacing: 0.3,
  },
  subtitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  appSubtitle: {
    fontSize: 13,
    color: '#FB923C',
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  loginHeaderBtn: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: 'rgba(251, 191, 36, 0.45)',
    backgroundColor: 'rgba(251, 191, 36, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loginHeaderBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FBBF24',
    letterSpacing: 0.5,
  },
  avatarGradientRing: {
    width: 44,
    height: 44,
    borderRadius: 22,
    padding: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#F59E0B',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.45,
    shadowRadius: 7,
    elevation: 5,
  },
  avatarInnerContainer: {
    width: '100%',
    height: '100%',
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerAvatarImg: {
    width: '100%',
    height: '100%',
  },
  avatarInitialsText: {
    fontSize: 15,
    fontWeight: '900',
    color: '#FBBF24',
    letterSpacing: 0.5,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 18,
    paddingBottom: 48,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(30, 41, 59, 0.45)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 20,
  },
  searchIcon: {
    marginRight: 10,
  },
  searchInput: {
    flex: 1,
    color: Colors.text,
    fontSize: 15,
    fontWeight: '500',
  },
  cardsList: {
    gap: 12,
  },
  popularCardWrapper: {
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 0,
    elevation: 0,
    shadowColor: 'transparent',
    shadowOpacity: 0,
  },
  popularCardGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 16,
    minHeight: 88,
    maxHeight: 104,
    position: 'relative',
    overflow: 'hidden',
    ...(Platform.OS === 'web' && {
      backgroundImage:
        'radial-gradient(ellipse at 100% 100%, rgba(255, 112, 0, 0.42) 0%, rgba(143, 55, 9, 0.24) 28%, transparent 55%), linear-gradient(115deg, #211b1b 0%, #39251d 55%, #56270f 100%)',
    }),
  },
  svgWave: {
    position: 'absolute',
    bottom: 0,
    right: 0,
  },
  popularIconBox: {
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
    shadowColor: '#F97316',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 10,
    elevation: 6,
  },
  popularCardBody: {
    flex: 1,
  },
  popularCardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.2,
    marginBottom: 6,
  },
  popularCardDescHindi: {
    fontSize: 12.5,
    color: '#F8FAFC',
    fontWeight: '600',
    lineHeight: 17,
  },
  popularCardDescEng: {
    fontSize: 11,
    color: '#FB923C',
    fontWeight: '600',
    marginTop: 3,
  },
  trackerCardWrapper: {
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 0,
    elevation: 0,
    shadowColor: 'transparent',
    shadowOpacity: 0,
  },
  trackerCardGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 16,
    minHeight: 88,
    maxHeight: 104,
    position: 'relative',
    overflow: 'hidden',
    ...(Platform.OS === 'web' && {
      backgroundImage:
        'radial-gradient(ellipse at 100% 100%, rgba(52, 211, 153, 0.35) 0%, rgba(16, 185, 129, 0) 55%), linear-gradient(115deg, #0B1220 0%, #12252C 55%, #0E3A2C 100%)',
    }),
  },
  trackerIconBox: {
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 6,
  },
  trackerCardBody: {
    flex: 1,
  },
  trackerCardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.2,
    marginBottom: 6,
  },
  trackerCardDescHindi: {
    fontSize: 12.5,
    color: '#F8FAFC',
    fontWeight: '600',
    lineHeight: 17,
  },
  trackerCardDescEng: {
    fontSize: 11,
    color: '#6EE7B7',
    fontWeight: '600',
    marginTop: 3,
  },
  fdCardWrapper: {
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 0,
    elevation: 0,
    shadowColor: 'transparent',
    shadowOpacity: 0,
  },
  fdCardGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 16,
    minHeight: 88,
    maxHeight: 104,
    position: 'relative',
    overflow: 'hidden',
    ...(Platform.OS === 'web' && {
      backgroundImage:
        'radial-gradient(ellipse at 100% 100%, rgba(56, 189, 248, 0.35) 0%, rgba(37, 99, 235, 0) 55%), linear-gradient(115deg, #0B1220 0%, #12213F 55%, #0E2E63 100%)',
    }),
  },
  fdIconBox: {
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 6,
  },
  fdCardBody: {
    flex: 1,
  },
  fdCardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.2,
    marginBottom: 6,
  },
  fdCardDescHindi: {
    fontSize: 12.5,
    color: '#F8FAFC',
    fontWeight: '600',
    lineHeight: 17,
  },
  fdCardDescEng: {
    fontSize: 11,
    color: '#7DD3FC',
    fontWeight: '600',
    marginTop: 3,
  },
  khataCardWrapper: {
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 0,
    elevation: 0,
    shadowColor: 'transparent',
    shadowOpacity: 0,
  },
  khataCardGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 16,
    minHeight: 88,
    maxHeight: 104,
    position: 'relative',
    overflow: 'hidden',
    ...(Platform.OS === 'web' && {
      backgroundImage:
        'radial-gradient(ellipse at 100% 100%, rgba(167, 139, 250, 0.35) 0%, rgba(124, 58, 237, 0) 55%), linear-gradient(115deg, #0B1220 0%, #1B1634 55%, #3A1E70 100%)',
    }),
  },
  khataIconBox: {
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
    shadowColor: '#7C3AED',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 6,
  },
  khataCardBody: {
    flex: 1,
  },
  khataCardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.2,
    marginBottom: 6,
  },
  khataCardDescHindi: {
    fontSize: 12.5,
    color: '#F8FAFC',
    fontWeight: '600',
    lineHeight: 17,
  },
  khataCardDescEng: {
    fontSize: 11,
    color: '#C4B5FD',
    fontWeight: '600',
    marginTop: 3,
  },
  goldCardWrapper: {
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 0,
    elevation: 0,
    shadowColor: 'transparent',
    shadowOpacity: 0,
  },
  goldCardGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 16,
    minHeight: 88,
    maxHeight: 104,
    position: 'relative',
    overflow: 'hidden',
    ...(Platform.OS === 'web' && {
      backgroundImage:
        'radial-gradient(ellipse at 100% 100%, rgba(252, 211, 77, 0.35) 0%, rgba(245, 158, 11, 0) 55%), linear-gradient(115deg, #0B1220 0%, #2A1A08 55%, #4A2D06 100%)',
    }),
  },
  goldIconBox: {
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
    shadowColor: '#F59E0B',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 10,
    elevation: 6,
  },
  goldCardBody: {
    flex: 1,
  },
  goldCardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.2,
    marginBottom: 6,
  },
  goldCardDescHindi: {
    fontSize: 12.5,
    color: '#F8FAFC',
    fontWeight: '600',
    lineHeight: 17,
  },
  goldCardDescEng: {
    fontSize: 11,
    color: '#FCD34D',
    fontWeight: '600',
    marginTop: 3,
  },
  calendarCardWrapper: {
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 0,
    elevation: 0,
    shadowColor: 'transparent',
    shadowOpacity: 0,
  },
  calendarCardGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    // 12 instead of 16 so the three one-line rows still fit the bounded
    // 88–104 box: an unbounded height (minHeight only) makes Android stop
    // drawing this card's children. Keep min and max as a pair.
    paddingVertical: 12,
    minHeight: 88,
    maxHeight: 104,
    position: 'relative',
    overflow: 'hidden',
    ...(Platform.OS === 'web' && {
      backgroundImage:
        'radial-gradient(ellipse at 100% 100%, rgba(251, 186, 116, 0.35) 0%, rgba(225, 29, 72, 0) 55%), linear-gradient(115deg, #0B1220 0%, #2B0F14 55%, #6B1A24 100%)',
    }),
  },
  calendarIconBox: {
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
    shadowColor: '#E11D48',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 10,
    elevation: 6,
  },
  calendarCardBody: {
    flex: 1,
  },
  calendarCardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.2,
    marginBottom: 6,
  },
  calendarCardDescHindi: {
    fontSize: 12.5,
    color: '#F8FAFC',
    fontWeight: '600',
    lineHeight: 17,
  },
  calendarCardDescEng: {
    fontSize: 11,
    color: '#FDBA74',
    fontWeight: '600',
    marginTop: 3,
  },
  stockCardWrapper: {
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 0,
    elevation: 0,
    shadowColor: 'transparent',
    shadowOpacity: 0,
  },
  stockCardGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 16,
    minHeight: 88,
    maxHeight: 104,
    position: 'relative',
    overflow: 'hidden',
    ...(Platform.OS === 'web' && {
      backgroundImage:
        'radial-gradient(ellipse at 100% 100%, rgba(16, 185, 129, 0.38) 0%, rgba(6, 182, 212, 0) 55%), linear-gradient(115deg, #0B1220 0%, #0D2626 55%, #063B31 100%)',
    }),
  },
  stockIconBox: {
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 6,
  },
  stockCardBody: {
    flex: 1,
  },
  stockCardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.2,
    marginBottom: 6,
  },
  stockCardDescHindi: {
    fontSize: 12.5,
    color: '#F8FAFC',
    fontWeight: '600',
    lineHeight: 17,
  },
  stockCardDescEng: {
    fontSize: 11,
    color: '#34D399',
    fontWeight: '600',
    marginTop: 3,
  },
  pcStorageCardWrapper: {
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 0,
    elevation: 0,
    shadowColor: 'transparent',
    shadowOpacity: 0,
  },
  pcStorageCardGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 16,
    minHeight: 88,
    maxHeight: 104,
    position: 'relative',
    overflow: 'hidden',
    ...(Platform.OS === 'web' && {
      backgroundImage:
        'radial-gradient(ellipse at 100% 100%, rgba(99, 102, 241, 0.4) 0%, rgba(56, 189, 248, 0) 55%), linear-gradient(115deg, #0B1220 0%, #131B3A 55%, #1B2A6B 100%)',
    }),
  },
  pcStorageIconBox: {
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
    shadowColor: '#6366F1',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 6,
  },
  pcStorageCardBody: {
    flex: 1,
  },
  pcStorageCardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.2,
    marginBottom: 6,
  },
  pcStorageCardDescHindi: {
    fontSize: 12.5,
    color: '#F8FAFC',
    fontWeight: '600',
    lineHeight: 17,
  },
  pcStorageCardDescEng: {
    fontSize: 11,
    color: '#A5B4FC',
    fontWeight: '600',
    marginTop: 3,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.cardBg,
    borderRadius: 18,
    padding: 15,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  featuredCard: {
    backgroundColor: 'rgba(30, 41, 59, 0.7)',
    borderColor: 'rgba(245, 158, 11, 0.4)',
    shadowColor: Colors.orange,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 3,
  },
  cardIconBox: {
    width: 50,
    height: 50,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  cardIconBoxRegular: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(245, 158, 11, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.25)',
  },
  cardBody: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
  },
  activeBadge: {
    backgroundColor: 'rgba(245, 158, 11, 0.18)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.35)',
  },
  activeBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: Colors.amber,
  },
  regularBadge: {
    backgroundColor: 'rgba(51, 65, 85, 0.6)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  regularBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  cardHindiTitle: {
    fontSize: 12,
    color: Colors.amber,
    fontWeight: '600',
    marginBottom: 3,
  },
  cardDesc: {
    fontSize: 11,
    color: Colors.textMuted,
  },
  infoBox: {
    backgroundColor: 'rgba(15, 23, 42, 0.7)',
    borderRadius: 16,
    padding: 16,
    marginTop: 20,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  infoTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  infoTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.amber,
  },
  infoDesc: {
    fontSize: 12,
    color: Colors.textMuted,
    lineHeight: 18,
  },
});
