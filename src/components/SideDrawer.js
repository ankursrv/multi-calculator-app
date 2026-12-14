import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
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
import MorningBriefModal from './MorningBriefModal';
import PaperTradingModal from './PaperTradingModal';
import OrderReportModal from './OrderReportModal';
import HoldingsModal from './HoldingsModal';
import PortfolioModal from './PortfolioModal';

const LANGUAGE_OPTIONS = [
  { code: 'en', label: 'English', labelHi: 'English' },
  { code: 'hi', label: 'Hindi', labelHi: 'हिंदी' },
];

// Matches each Home screen card's color theme
const DRAWER_THEMES = {
  amber: {
    bodyGradient: ['#0B1220', '#181110', '#140C08'],
    headerGradient: ['#0B1220', '#1F1510', '#381B0C'],
    headerBorder: 'rgba(245, 158, 11, 0.22)',
    logoGradient: ['#FFAA00', '#FF7700', '#F54A00'],
    subtitle: '#FCD34D',
    shadowFade: ['rgba(245, 158, 11, 0.16)', 'rgba(245, 158, 11, 0)'],
    cardGradient: ['rgba(245, 158, 11, 0.16)', 'rgba(15, 23, 42, 0.85)'],
    cardBorder: 'rgba(245, 158, 11, 0.34)',
    divider: 'rgba(245, 158, 11, 0.22)',
    activeItemBg: 'rgba(245, 158, 11, 0.14)',
    accent: '#F59E0B',
    accentLight: '#FCD34D',
  },
  kharcha: {
    bodyGradient: ['#0B1220', '#0E1C20', '#091714'],
    headerGradient: ['#0B1220', '#12252C', '#0E3A2C'],
    headerBorder: 'rgba(52, 211, 153, 0.18)',
    logoGradient: ['#34D399', '#059669'],
    subtitle: '#6EE7B7',
    shadowFade: ['rgba(16, 185, 129, 0.16)', 'rgba(16, 185, 129, 0)'],
    cardGradient: ['rgba(16, 185, 129, 0.16)', 'rgba(15, 23, 42, 0.85)'],
    cardBorder: 'rgba(52, 211, 153, 0.32)',
    divider: 'rgba(52, 211, 153, 0.2)',
    activeItemBg: 'rgba(52, 211, 153, 0.12)',
    accent: '#34D399',
    accentLight: '#6EE7B7',
  },
  fd: {
    bodyGradient: ['#0B1220', '#0E182D', '#0A1324'],
    headerGradient: ['#0B1220', '#12213F', '#0E2E63'],
    headerBorder: 'rgba(56, 189, 248, 0.2)',
    logoGradient: ['#38BDF8', '#2563EB'],
    subtitle: '#7DD3FC',
    shadowFade: ['rgba(56, 189, 248, 0.16)', 'rgba(56, 189, 248, 0)'],
    cardGradient: ['rgba(56, 189, 248, 0.16)', 'rgba(15, 23, 42, 0.85)'],
    cardBorder: 'rgba(56, 189, 248, 0.34)',
    divider: 'rgba(56, 189, 248, 0.22)',
    activeItemBg: 'rgba(56, 189, 248, 0.14)',
    accent: '#38BDF8',
    accentLight: '#7DD3FC',
  },
  bill: {
    bodyGradient: ['#0B1220', '#141126', '#100D1E'],
    headerGradient: ['#0B1220', '#1B1634', '#3A1E70'],
    headerBorder: 'rgba(167, 139, 250, 0.22)',
    logoGradient: ['#A78BFA', '#7C3AED'],
    subtitle: '#C4B5FD',
    shadowFade: ['rgba(167, 139, 250, 0.16)', 'rgba(167, 139, 250, 0)'],
    cardGradient: ['rgba(167, 139, 250, 0.16)', 'rgba(15, 23, 42, 0.85)'],
    cardBorder: 'rgba(167, 139, 250, 0.34)',
    divider: 'rgba(167, 139, 250, 0.22)',
    activeItemBg: 'rgba(167, 139, 250, 0.14)',
    accent: '#A78BFA',
    accentLight: '#C4B5FD',
  },
  gold: {
    bodyGradient: ['#0B1220', '#1A1309', '#120C05'],
    headerGradient: ['#0B1220', '#2A1A08', '#4A2D06'],
    headerBorder: 'rgba(252, 211, 77, 0.22)',
    logoGradient: ['#FDE68A', '#F59E0B'],
    subtitle: '#FDE68A',
    shadowFade: ['rgba(245, 158, 11, 0.16)', 'rgba(245, 158, 11, 0)'],
    cardGradient: ['rgba(245, 158, 11, 0.16)', 'rgba(15, 23, 42, 0.85)'],
    cardBorder: 'rgba(252, 211, 77, 0.34)',
    divider: 'rgba(252, 211, 77, 0.22)',
    activeItemBg: 'rgba(252, 211, 77, 0.14)',
    accent: '#FCD34D',
    accentLight: '#FDE68A',
  },
  calendar: {
    bodyGradient: ['#0B1220', '#1A0D12', '#13080D'],
    headerGradient: ['#0B1220', '#2B0F14', '#6B1A24'],
    headerBorder: 'rgba(253, 186, 116, 0.22)',
    logoGradient: ['#FDBA74', '#E11D48'],
    subtitle: '#FDBA74',
    shadowFade: ['rgba(225, 29, 72, 0.18)', 'rgba(225, 29, 72, 0)'],
    cardGradient: ['rgba(225, 29, 72, 0.16)', 'rgba(15, 23, 42, 0.85)'],
    cardBorder: 'rgba(253, 186, 116, 0.34)',
    divider: 'rgba(253, 186, 116, 0.22)',
    activeItemBg: 'rgba(253, 186, 116, 0.14)',
    accent: '#FDBA74',
    accentLight: '#FDBA74',
  },
  stock: {
    bodyGradient: ['#0B1220', '#0D1D1E', '#081414'],
    headerGradient: ['#0B1220', '#0D2626', '#063B31'],
    headerBorder: 'rgba(52, 211, 153, 0.18)',
    logoGradient: ['#34D399', '#0D9488'],
    subtitle: '#6EE7B7',
    shadowFade: ['rgba(16, 185, 129, 0.16)', 'rgba(16, 185, 129, 0)'],
    cardGradient: ['rgba(16, 185, 129, 0.16)', 'rgba(15, 23, 42, 0.85)'],
    cardBorder: 'rgba(52, 211, 153, 0.32)',
    divider: 'rgba(52, 211, 153, 0.2)',
    activeItemBg: 'rgba(52, 211, 153, 0.12)',
    accent: '#34D399',
    accentLight: '#6EE7B7',
  },
};

const SCREEN_THEME_MAP = {
  kharcha: 'kharcha',
  fd: 'fd',
  bill: 'bill',
  gold: 'gold',
  calendar: 'calendar',
  stock: 'stock',
  'order-details': 'stock',
};

const SideDrawer = forwardRef(function SideDrawer(
  { visible, onClose, isStockScreen = false, currentScreen = 'home' },
  ref
) {
  const theme = DRAWER_THEMES[SCREEN_THEME_MAP[currentScreen]] || DRAWER_THEMES.amber;
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { language, setLanguage } = useLanguage();

  const drawerWidth = Math.round(width * 0.78);
  // Animated.Value kept in state: stable across renders, safe to read while rendering
  const [progress] = useState(() => new Animated.Value(visible ? 1 : 0));
  const [expandAnim] = useState(() => new Animated.Value(0));
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [modalStack, setModalStack] = useState([]); // chronological history of 'trade' | 'holdings' | 'report' | 'portfolio' | 'guide'
  const [tabTicks, setTabTicks] = useState({
    trade: 0,
    holdings: 0,
    report: 0,
    portfolio: 0,
    guide: 0,
    brief: 0,
  });
  const [tradeDraft, setTradeDraft] = useState(null);
  const [externalOnly, setExternalOnly] = useState(false);
  const orderDetailsBackRef = useRef(null);

  const activeModal = modalStack.length > 0 ? modalStack[modalStack.length - 1] : null;
  const stackLayerOf = (id) => {
    const idx = modalStack.lastIndexOf(id);
    return idx >= 0 ? idx + 1 : 0;
  };

  if (!visible && (modalStack.length > 0 || externalOnly)) {
    setModalStack([]);
    setExternalOnly(false);
  }

  const openRootModal = useCallback((id) => {
    setDropdownOpen(false);
    setExternalOnly(false);
    setModalStack([id]);
    setTabTicks((prev) => ({ ...prev, [id]: prev[id] + 1 }));
  }, []);

  const handleSelectTradingTab = useCallback(
    (tabId) => {
      if (activeModal === tabId) return;
      if (tabId === 'trade' && !modalStack.includes('trade')) {
        setTradeDraft({
          nonce: Date.now(),
          symbol: '',
          stockName: '',
          exchange: 'NSE',
          action: 'Buy',
          quantity: '',
          marketPrice: '',
        });
      }
      setModalStack((prev) => {
        if (prev[prev.length - 1] === tabId) return prev;
        const next = [...prev, tabId];
        return next.length > 12 ? next.slice(next.length - 12) : next;
      });
      setTabTicks((prev) => ({ ...prev, [tabId]: prev[tabId] + 1 }));
    },
    [activeModal, modalStack]
  );

  const popTopModal = useCallback(() => {
    if (modalStack.length <= 1 && externalOnly) {
      setModalStack([]);
      setExternalOnly(false);
      onClose();
      return;
    }
    setModalStack((prev) => prev.slice(0, -1));
  }, [modalStack.length, externalOnly, onClose]);

  useImperativeHandle(
    ref,
    () => ({
      openExternalTrade: (draft) => {
        setDropdownOpen(false);
        setExternalOnly(true);
        setTradeDraft({
          nonce: Date.now(),
          symbol: draft?.symbol || '',
          stockName: draft?.stockName || draft?.symbol || '',
          exchange: draft?.exchange === 'BSE' ? 'BSE' : 'NSE',
          action: draft?.action === 'Sell' ? 'Sell' : 'Buy',
          quantity: draft?.quantity ? String(draft.quantity) : '',
          marketPrice: draft?.marketPrice ? String(draft.marketPrice) : '',
        });
        setModalStack(['trade']);
        setTabTicks((prev) => ({ ...prev, trade: prev.trade + 1 }));
      },
      openOrderReport: () => {
        handleSelectTradingTab('report');
      },
      handleBackPress: () => {
        if (orderDetailsBackRef.current) {
          orderDetailsBackRef.current();
          return true;
        }
        if (modalStack.length > 0) {
          popTopModal();
          return true;
        }
        return false;
      },
    }),
    [handleSelectTradingTab, modalStack.length, popTopModal]
  );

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
        style={[StyleSheet.absoluteFill, { opacity: externalOnly ? 0 : progress }]}
        pointerEvents={visible && !externalOnly ? 'auto' : 'none'}
      >
        {visible && !externalOnly && (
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
        pointerEvents={visible && !externalOnly ? 'auto' : 'none'}
        style={[
          styles.drawer,
          {
            width: drawerWidth,
            paddingBottom: insets.bottom + 14,
            opacity: externalOnly ? 0 : 1,
            transform: [{ translateX }],
          },
        ]}
      >
        <LinearGradient
          colors={theme.bodyGradient}
          locations={[0, 0.45, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />

        {/* Status Bar Spacer matching app top bar */}
        <View style={{ height: insets.top, backgroundColor: '#030712' }} />

        {/* Drawer Header Bar */}
        <LinearGradient
          colors={theme.headerGradient}
          locations={[0, 0.55, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0.9 }}
          style={[styles.drawerHeader, { borderBottomColor: theme.headerBorder }]}
        >
          <View style={styles.drawerHeaderLeft}>
            <LinearGradient
              colors={theme.logoGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.drawerHeaderLogo}
            >
              <MaterialCommunityIcons name="calculator-variant" size={20} color="#FFFFFF" />
            </LinearGradient>
            <View style={styles.drawerHeaderTextWrap}>
              <Text style={styles.drawerHeaderTitle}>Menu</Text>
              <View style={styles.drawerHeaderSubRow}>
                <Ionicons name="sparkles" size={10} color={theme.accent} style={{ marginRight: 4 }} />
                <Text style={[styles.drawerHeaderSub, { color: theme.subtitle }]} numberOfLines={1}>
                  {isStockScreen ? 'Preferences & Guide' : 'Preferences'}
                </Text>
              </View>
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
          colors={theme.shadowFade}
          style={styles.headerShadowFade}
          pointerEvents="none"
        />

        <ScrollView
          style={styles.drawerScroll}
          contentContainerStyle={styles.drawerScrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Language selector: single expandable card with smooth open/close animation */}
          <View style={[styles.menuCard, styles.languageWrap, { borderColor: theme.cardBorder }]}>
            <LinearGradient
              colors={theme.cardGradient}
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
                  <Ionicons name="language-outline" size={18} color={theme.accent} />
                  <Text style={styles.menuTitle}>Language</Text>
                </View>

                <View style={styles.trigger}>
                  <Text style={styles.triggerText}>{optionLabel(selectedOption)}</Text>
                  <Animated.View style={{ transform: [{ rotate: chevronRotate }] }}>
                    <Ionicons name="chevron-forward" size={18} color={theme.accent} />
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
                <View style={[styles.inlineDivider, { backgroundColor: theme.divider }]} />
                {LANGUAGE_OPTIONS.map((option) => {
                  const selected = option.code === language;
                  return (
                    <TouchableOpacity
                      key={option.code}
                      style={[
                        styles.dropdownItem,
                        selected && { backgroundColor: theme.activeItemBg },
                      ]}
                      onPress={() => handleSelect(option.code)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.dropdownItemText,
                          selected && [styles.dropdownItemTextActive, { color: theme.accentLight }],
                        ]}
                      >
                        {optionLabel(option)}
                      </Text>
                      {selected && <Ionicons name="checkmark" size={16} color={theme.accent} />}
                    </TouchableOpacity>
                  );
                })}
              </Animated.View>
            </LinearGradient>
          </View>

          {isStockScreen && (
            <>
              {/* Paper Trading (Manual Entry based on AI Stock Analysis) */}
              <TouchableOpacity
                style={[styles.menuCard, styles.guideCardMargin, { borderColor: theme.cardBorder }]}
                onPress={() => {
                  setTradeDraft({
                    nonce: Date.now(),
                    symbol: '',
                    stockName: '',
                    exchange: 'NSE',
                    action: 'Buy',
                    quantity: '',
                    marketPrice: '',
                  });
                  openRootModal('trade');
                }}
                activeOpacity={0.82}
              >
                <LinearGradient
                  colors={theme.cardGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.menuCardGrad}
                >
                  <MaterialCommunityIcons name="swap-horizontal-circle-outline" size={20} color={theme.accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.menuTitle}>Trade Order</Text>
                    <Text style={styles.menuSub} numberOfLines={2}>
                      NSE &amp; BSE stock Buy / Sell order place karein
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={theme.accent} />
                </LinearGradient>
              </TouchableOpacity>

              {/* Order Report (All Saved Trade Summaries & Delete Icon) */}
              <TouchableOpacity
                style={[styles.menuCard, styles.guideCardMargin, { borderColor: theme.cardBorder }]}
                onPress={() => openRootModal('report')}
                activeOpacity={0.82}
              >
                <LinearGradient
                  colors={theme.cardGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.menuCardGrad}
                >
                  <MaterialCommunityIcons name="clipboard-list-outline" size={20} color={theme.accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.menuTitle}>Order Report</Text>
                    <Text style={styles.menuSub} numberOfLines={2}>
                      Har Buy / Sell order ki Pending ya Successful summary
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={theme.accent} />
                </LinearGradient>
              </TouchableOpacity>

              {/* Holdings (Bought Stocks Ready to Sell) */}
              <TouchableOpacity
                style={[styles.menuCard, styles.guideCardMargin, { borderColor: theme.cardBorder }]}
                onPress={() => openRootModal('holdings')}
                activeOpacity={0.82}
              >
                <LinearGradient
                  colors={theme.cardGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.menuCardGrad}
                >
                  <MaterialCommunityIcons name="briefcase-outline" size={20} color={theme.accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.menuTitle}>Holdings</Text>
                    <Text style={styles.menuSub} numberOfLines={2}>
                      Buy kiye gaye stocks dekhein aur seedhe Sell karein
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={theme.accent} />
                </LinearGradient>
              </TouchableOpacity>

              {/* Portfolio & Funds (Multi-Fund Tracking & Analytics) */}
              <TouchableOpacity
                style={[styles.menuCard, styles.guideCardMargin, { borderColor: theme.cardBorder }]}
                onPress={() => openRootModal('portfolio')}
                activeOpacity={0.82}
              >
                <LinearGradient
                  colors={theme.cardGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.menuCardGrad}
                >
                  <MaterialCommunityIcons name="chart-pie" size={20} color={theme.accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.menuTitle}>Portfolio &amp; Funds</Text>
                    <Text style={styles.menuSub} numberOfLines={2}>
                      Multiple trading funds banayein aur live portfolio P&amp;L dekhein
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={theme.accent} />
                </LinearGradient>
              </TouchableOpacity>

              {/* Morning Brief (Daily pre-market report) */}
              <TouchableOpacity
                style={[styles.menuCard, styles.guideCardMargin, { borderColor: theme.cardBorder }]}
                onPress={() => openRootModal('brief')}
                activeOpacity={0.82}
              >
                <LinearGradient
                  colors={theme.cardGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.menuCardGrad}
                >
                  <MaterialCommunityIcons name="weather-sunset-up" size={20} color={theme.accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.menuTitle}>Morning Brief</Text>
                    <Text style={styles.menuSub} numberOfLines={2}>
                      9:15 se pehle ka buy / sell plan, SL aur targets
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={theme.accent} />
                </LinearGradient>
              </TouchableOpacity>

              {/* Stock Market AI User Guide Entry — plain icon only (no box styling) */}
              <TouchableOpacity
                style={[styles.menuCard, styles.guideCardMargin, { borderColor: theme.cardBorder }]}
                onPress={() => openRootModal('guide')}
                activeOpacity={0.82}
              >
                <LinearGradient
                  colors={theme.cardGradient}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.menuCardGrad}
                >
                  <MaterialCommunityIcons name="book-open-page-variant" size={20} color={theme.accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.menuTitle}>Stock Market User Guide</Text>
                    <Text style={styles.menuSub} numberOfLines={2}>
                      Screen-by-screen details aur step-by-step kaise use karein
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={theme.accent} />
                </LinearGradient>
              </TouchableOpacity>
            </>
          )}
        </ScrollView>
      </Animated.View>

      <StockMarketGuideModal
        visible={modalStack.includes('guide')}
        onClose={popTopModal}
        disableBackHandler={activeModal !== 'guide'}
        layerIndex={stackLayerOf('guide')}
        activationKey={tabTicks.guide}
      />
      <MorningBriefModal
        visible={modalStack.includes('brief')}
        onClose={popTopModal}
        disableBackHandler={activeModal !== 'brief'}
        layerIndex={stackLayerOf('brief')}
        activationKey={tabTicks.brief}
      />
      <PaperTradingModal
        visible={modalStack.includes('trade')}
        onClose={popTopModal}
        onOpenOrderReport={() => handleSelectTradingTab('report')}
        onOpenHoldings={() => handleSelectTradingTab('holdings')}
        initialDraft={tradeDraft}
        disableBackHandler={activeModal !== 'trade'}
        layerIndex={stackLayerOf('trade')}
        activationKey={tabTicks.trade}
      />
      <OrderReportModal
        visible={modalStack.includes('report')}
        onClose={popTopModal}
        onSelectTab={handleSelectTradingTab}
        onDetailsBackRef={orderDetailsBackRef}
        disableBackHandler={activeModal !== 'report'}
        layerIndex={stackLayerOf('report')}
        activationKey={tabTicks.report}
      />
      <HoldingsModal
        visible={modalStack.includes('holdings')}
        onClose={popTopModal}
        onSelectTab={handleSelectTradingTab}
        disableBackHandler={activeModal !== 'holdings'}
        layerIndex={stackLayerOf('holdings')}
        activationKey={tabTicks.holdings}
        onSelectSell={(holding) => {
          setTradeDraft({
            nonce: Date.now(),
            symbol: holding.symbol,
            stockName: holding.stockName,
            exchange: holding.exchange || 'NSE',
            action: holding.nextAction || (holding.isShort ? 'Buy' : 'Sell'),
            quantity: holding.qty,
            marketPrice: holding.livePrice > 0 ? holding.livePrice : holding.avgBuyPrice,
          });
          setModalStack((prev) => {
            if (prev[prev.length - 1] === 'trade') return prev;
            const next = [...prev, 'trade'];
            return next.length > 12 ? next.slice(next.length - 12) : next;
          });
          setTabTicks((prev) => ({ ...prev, trade: prev.trade + 1 }));
        }}
      />
      <PortfolioModal
        visible={modalStack.includes('portfolio')}
        onClose={popTopModal}
        disableBackHandler={activeModal !== 'portfolio'}
        layerIndex={stackLayerOf('portfolio')}
        activationKey={tabTicks.portfolio}
        onTradeWithFund={() => {
          setTradeDraft({
            nonce: Date.now(),
            symbol: '',
            stockName: '',
            exchange: 'NSE',
            action: 'Buy',
            quantity: '',
            marketPrice: '',
          });
          handleSelectTradingTab('trade');
        }}
        onSelectSell={(holding) => {
          setTradeDraft({
            nonce: Date.now(),
            symbol: holding.symbol,
            stockName: holding.stockName,
            exchange: holding.exchange || 'NSE',
            action: holding.nextAction || (holding.isShort ? 'Buy' : 'Sell'),
            quantity: holding.qty,
            marketPrice: holding.livePrice > 0 ? holding.livePrice : holding.avgBuyPrice,
          });
          setModalStack((prev) => {
            if (prev[prev.length - 1] === 'trade') return prev;
            const next = [...prev, 'trade'];
            return next.length > 12 ? next.slice(next.length - 12) : next;
          });
          setTabTicks((prev) => ({ ...prev, trade: prev.trade + 1 }));
        }}
      />
    </View>
  );
});

export default SideDrawer;

const styles = StyleSheet.create({
  backdropTint: {
    backgroundColor: 'rgba(3, 7, 18, 0.45)',
  },
  drawer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: 0,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOffset: { width: 8, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 18,
    elevation: 24,
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 72,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(52, 211, 153, 0.16)',
  },
  drawerHeaderLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    marginRight: 8,
  },
  drawerHeaderLogo: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  drawerHeaderTextWrap: {
    flex: 1,
  },
  drawerHeaderTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  drawerHeaderSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  drawerHeaderSub: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6EE7B7',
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
