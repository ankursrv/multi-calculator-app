import React, { useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HIT_SLOP } from '../theme/touch';
import { useLanguage } from '../context/LanguageContext';
import StockMarketGuideModal from './StockMarketGuideModal';
import PaperTradingModal from './PaperTradingModal';
import OrderReportModal from './OrderReportModal';

const LANGUAGE_OPTIONS = [
  { code: 'en', label: 'English', labelHi: 'English' },
  { code: 'hi', label: 'Hindi', labelHi: 'हिंदी' },
];

export default function SideDrawer({ visible, onClose }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { language, setLanguage } = useLanguage();

  const drawerWidth = Math.round(width * 0.78);
  // Animated.Value kept in state: stable across renders, safe to read while rendering
  const [progress] = useState(() => new Animated.Value(visible ? 1 : 0));
  const [expandAnim] = useState(() => new Animated.Value(0));
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [paperTradingOpen, setPaperTradingOpen] = useState(false);
  const [orderReportOpen, setOrderReportOpen] = useState(false);

  useEffect(() => {
    Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: visible ? 300 : 240,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [visible, progress]);

  useEffect(() => {
    Animated.timing(expandAnim, {
      toValue: dropdownOpen ? 1 : 0,
      duration: 240,
      easing: dropdownOpen ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [dropdownOpen, expandAnim]);

  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-drawerWidth - 12, 0],
  });

  const expandHeight = expandAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 108],
  });

  const chevronRotate = expandAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '90deg'],
  });

  const selectedOption =
    LANGUAGE_OPTIONS.find((option) => option.code === language) || LANGUAGE_OPTIONS[0];
  const optionLabel = (option) => (language === 'hi' ? option.labelHi : option.label);

  const handleClose = () => {
    setDropdownOpen(false);
    onClose();
  };

  const toggleDropdown = () => {
    setDropdownOpen((prev) => !prev);
  };

  const handleSelect = (code) => {
    setLanguage(code);
    setDropdownOpen(false);
  };

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Blurred backdrop */}
      <Animated.View
        style={[StyleSheet.absoluteFill, { opacity: progress }]}
        pointerEvents={visible ? 'auto' : 'none'}
      >
        {visible && (
          <BlurView
            intensity={30}
            tint="dark"
            experimentalBlurMethod="dimezisBlurView"
            style={StyleSheet.absoluteFill}
          />
        )}
        <Pressable style={[StyleSheet.absoluteFill, styles.backdropTint]} onPress={handleClose} />
      </Animated.View>

      {/* Sliding panel */}
      <Animated.View
        pointerEvents={visible ? 'auto' : 'none'}
        style={[
          styles.drawer,
          {
            width: drawerWidth,
            paddingBottom: insets.bottom + 14,
            transform: [{ translateX }],
          },
        ]}
      >
        <LinearGradient
          colors={['#0B1220', '#101A2C', '#0A111F']}
          locations={[0, 0.45, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={styles.edgeGlow} pointerEvents="none" />

        {/* Drawer Header Bar */}
        <LinearGradient
          colors={['#0B1220', '#0B1F1A', '#06281E']}
          locations={[0, 0.55, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0.9 }}
          style={[styles.drawerHeader, { paddingTop: insets.top + 10 }]}
        >
          <View style={styles.drawerHeaderLeft}>
            <MaterialCommunityIcons name="calculator-variant" size={21} color="#34D399" />
            <View>
              <Text style={styles.drawerHeaderTitle}>Menu</Text>
              <Text style={styles.drawerHeaderSub}>Preferences &amp; Guide</Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.closeBtn}
            onPress={handleClose}
            hitSlop={HIT_SLOP}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Close menu"
          >
            <Ionicons name="close" size={20} color="#CBD5E1" />
          </TouchableOpacity>
        </LinearGradient>
        <LinearGradient
          colors={['rgba(16, 185, 129, 0.16)', 'rgba(16, 185, 129, 0)']}
          style={styles.headerShadowFade}
          pointerEvents="none"
        />

        <ScrollView
          style={styles.drawerScroll}
          contentContainerStyle={styles.drawerScrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Language selector: single expandable card with smooth open/close animation */}
          <View style={[styles.menuCard, styles.languageWrap]}>
            <LinearGradient
              colors={['rgba(16, 185, 129, 0.16)', 'rgba(15, 23, 42, 0.85)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.languageCardGrad}
            >
              <TouchableOpacity
                style={styles.languageRowHeader}
                onPress={toggleDropdown}
                activeOpacity={0.8}
              >
                <View style={styles.languageTitleLeft}>
                  <Ionicons name="language-outline" size={18} color="#34D399" />
                  <Text style={styles.menuTitle}>Language</Text>
                </View>

                <View style={styles.trigger}>
                  <Text style={styles.triggerText}>{optionLabel(selectedOption)}</Text>
                  <Animated.View style={{ transform: [{ rotate: chevronRotate }] }}>
                    <Ionicons name="chevron-forward" size={18} color="#34D399" />
                  </Animated.View>
                </View>
              </TouchableOpacity>

              <Animated.View
                pointerEvents={dropdownOpen ? 'auto' : 'none'}
                style={[
                  styles.inlineOptionsWrap,
                  { maxHeight: expandHeight, opacity: expandAnim },
                ]}
              >
                <View style={styles.inlineDivider} />
                {LANGUAGE_OPTIONS.map((option) => {
                  const selected = option.code === language;
                  return (
                    <TouchableOpacity
                      key={option.code}
                      style={[styles.dropdownItem, selected && styles.dropdownItemActive]}
                      onPress={() => handleSelect(option.code)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[styles.dropdownItemText, selected && styles.dropdownItemTextActive]}
                      >
                        {optionLabel(option)}
                      </Text>
                      {selected && <Ionicons name="checkmark" size={16} color="#34D399" />}
                    </TouchableOpacity>
                  );
                })}
              </Animated.View>
            </LinearGradient>
          </View>

          {/* Paper Trading (Manual Entry based on AI Stock Analysis) */}
          <TouchableOpacity
            style={[styles.menuCard, styles.guideCardMargin]}
            onPress={() => {
              setDropdownOpen(false);
              setPaperTradingOpen(true);
            }}
            activeOpacity={0.82}
          >
            <LinearGradient
              colors={['rgba(16, 185, 129, 0.16)', 'rgba(15, 23, 42, 0.85)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.menuCardGrad}
            >
              <MaterialCommunityIcons name="swap-horizontal-circle-outline" size={20} color="#34D399" />
              <View style={{ flex: 1 }}>
                <Text style={styles.menuTitle}>Trade Order</Text>
                <Text style={styles.menuSub} numberOfLines={2}>
                  NSE &amp; BSE stock Buy / Sell order place karein
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#34D399" />
            </LinearGradient>
          </TouchableOpacity>

          {/* Order Report (All Saved Trade Summaries & Delete Icon) */}
          <TouchableOpacity
            style={[styles.menuCard, styles.guideCardMargin]}
            onPress={() => {
              setDropdownOpen(false);
              setOrderReportOpen(true);
            }}
            activeOpacity={0.82}
          >
            <LinearGradient
              colors={['rgba(16, 185, 129, 0.16)', 'rgba(15, 23, 42, 0.85)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.menuCardGrad}
            >
              <MaterialCommunityIcons name="clipboard-list-outline" size={20} color="#34D399" />
              <View style={{ flex: 1 }}>
                <Text style={styles.menuTitle}>Order Report</Text>
                <Text style={styles.menuSub} numberOfLines={2}>
                  Har Buy / Sell order ki Pending ya Successful summary
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#34D399" />
            </LinearGradient>
          </TouchableOpacity>

          {/* Stock Market AI User Guide Entry — plain icon only (no box styling) */}
          <TouchableOpacity
            style={[styles.menuCard, styles.guideCardMargin]}
            onPress={() => {
              setDropdownOpen(false);
              setGuideOpen(true);
            }}
            activeOpacity={0.82}
          >
            <LinearGradient
              colors={['rgba(16, 185, 129, 0.16)', 'rgba(15, 23, 42, 0.85)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.menuCardGrad}
            >
              <MaterialCommunityIcons name="book-open-page-variant" size={20} color="#34D399" />
              <View style={{ flex: 1 }}>
                <Text style={styles.menuTitle}>Stock Market User Guide</Text>
                <Text style={styles.menuSub} numberOfLines={2}>
                  Screen-by-screen details aur step-by-step kaise use karein
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#34D399" />
            </LinearGradient>
          </TouchableOpacity>
        </ScrollView>
      </Animated.View>

      <StockMarketGuideModal visible={guideOpen} onClose={() => setGuideOpen(false)} />
      <PaperTradingModal
        visible={paperTradingOpen}
        onClose={() => setPaperTradingOpen(false)}
        onOpenOrderReport={() => {
          setPaperTradingOpen(false);
          setOrderReportOpen(true);
        }}
      />
      <OrderReportModal
        visible={orderReportOpen}
        onClose={() => setOrderReportOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  backdropTint: {
    backgroundColor: 'rgba(3, 7, 18, 0.45)',
  },
  drawer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderTopRightRadius: 22,
    borderBottomRightRadius: 22,
    overflow: 'hidden',
    borderRightWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.22)',
    shadowColor: '#000000',
    shadowOffset: { width: 8, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 18,
    elevation: 24,
  },
  edgeGlow: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: 2,
    backgroundColor: 'rgba(245, 158, 11, 0.28)',
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(52, 211, 153, 0.16)',
  },
  drawerHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  drawerHeaderTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  drawerHeaderSub: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#6EE7B7',
    marginTop: 1,
  },
  headerShadowFade: {
    height: 10,
    marginBottom: 4,
  },
  drawerScroll: {
    flex: 1,
  },
  drawerScrollContent: {
    paddingBottom: 16,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(30, 41, 59, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  languageWrap: {
    marginHorizontal: 14,
    marginTop: 4,
  },
  languageCardGrad: {
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  languageRowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  languageTitleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 2,
    paddingVertical: 2,
  },
  triggerText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#F1F5F9',
  },
  inlineOptionsWrap: {
    overflow: 'hidden',
  },
  inlineDivider: {
    height: 1,
    backgroundColor: 'rgba(52, 211, 153, 0.2)',
    marginTop: 10,
    marginBottom: 6,
  },
  guideCardMargin: {
    marginHorizontal: 14,
    marginTop: 12,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 9,
  },
  dropdownItemActive: {
    backgroundColor: 'rgba(52, 211, 153, 0.12)',
  },
  dropdownItemText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#CBD5E1',
  },
  dropdownItemTextActive: {
    color: '#6EE7B7',
    fontWeight: '800',
  },
  menuCard: {
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.32)',
  },
  menuCardGrad: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  menuTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  menuSub: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 2,
    lineHeight: 15,
  },
});
