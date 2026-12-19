import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Animated,
  Dimensions,
  Platform,
  Easing,
  useWindowDimensions,
  BackHandler,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Colors } from './src/theme/colors';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import DrawerContext from './src/context/DrawerContext';
import { LanguageProvider, useLanguage } from './src/context/LanguageContext';
import { PriceAlertProvider } from './src/context/PriceAlertContext';
import { DEFAULT_CITY, getGrahaRashiChakra, warmPanchangDays } from './src/utils/hinduPanchang';
import SideDrawer from './src/components/SideDrawer';
import './src/lib/pcBackgroundTask';
import PcAutoBackupRunner from './src/components/PcAutoBackupRunner';

// Screens
import HomeScreen from './src/screens/HomeScreen';
import KiranaCalculator from './src/screens/KiranaCalculator';
import StandardCalculator from './src/screens/StandardCalculator';
import SmartKhataScreen from './src/screens/SmartKhataScreen';
import DiscountCalculator from './src/screens/DiscountCalculator';
import UnitConverter from './src/screens/UnitConverter';
import EmiCalculator from './src/screens/EmiCalculator';
import KharchaTrackerScreen from './src/screens/KharchaTrackerScreen';
import FdCalculator from './src/screens/FdCalculator';
import GoldRateScreen from './src/screens/GoldRateScreen';
import TyohaarCalendarScreen from './src/screens/TyohaarCalendarScreen';
import StockMarketScreen from './src/screens/StockMarketScreen';
import OrderDetailsScreen from './src/screens/OrderDetailsScreen';
import PhoneStorageScreen from './src/screens/PhoneStorageScreen';

// Global Web Style to remove focus-visible outlines from all input boxes
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  const styleId = 'rn-no-focus-outline';
  if (!document.getElementById(styleId)) {
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = `
      input, textarea, select, [contenteditable="true"] {
        outline: none !important;
        outline-style: none !important;
        box-shadow: none !important;
        -webkit-tap-highlight-color: transparent !important;
      }
      input:focus, textarea:focus, select:focus,
      input:focus-visible, textarea:focus-visible, select:focus-visible,
      *:focus-visible {
        outline: none !important;
        outline-style: none !important;
        box-shadow: none !important;
      }
      /* Custom sleek scrollbar for web & mobile browsers */
      ::-webkit-scrollbar {
        width: 5px;
        height: 5px;
      }
      ::-webkit-scrollbar-track {
        background: rgba(15, 23, 42, 0.4);
        border-radius: 4px;
      }
      ::-webkit-scrollbar-thumb {
        background: rgba(52, 211, 153, 0.45);
        border-radius: 4px;
      }
      ::-webkit-scrollbar-thumb:hover {
        background: rgba(52, 211, 153, 0.8);
      }
    `;
    document.head.appendChild(style);
  }
}

function MainApp() {
  const insets = useSafeAreaInsets();
  const { expensesStorageKey } = useAuth();
  const { language, setActiveScreen } = useLanguage();

  const [currentScreen, setCurrentScreen] = useState('home');
  const [orderForDetails, setOrderForDetails] = useState(null);
  const [orderReportSourceScreen, setOrderReportSourceScreen] = useState('home');
  const [activeBottomTab, setActiveBottomTab] = useState('home');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const sideDrawerRef = useRef(null);

  // App-wide side drawer controls (ScreenHeader & Intraday Buy/Sell read from this)
  const drawerValue = useMemo(
    () => ({
      openDrawer: () => setDrawerOpen(true),
      closeDrawer: () => setDrawerOpen(false),
      openTradeOrder: (draft) => {
        setDrawerOpen(true);
        sideDrawerRef.current?.openExternalTrade(draft);
      },
    }),
    []
  );

  // Shared Smart Bill / Khata State — khaali shuru, entries user khud add karega
  const [billList, setBillList] = useState([]);

  // Smooth Screen Transition Animation (starts strictly after new screen commits)
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const slideAnim = useRef(new Animated.Value(0)).current;
  const transitionRef = useRef(null);
  const rafRef = useRef(null);
  const hasMountedScreenRef = useRef(false);
  const currentScreenRef = useRef('home');
  const historyRef = useRef(['home']);

  // Warm the panchang cache gently while on Home, one month at a time.
  // Cancelled as soon as the user navigates (e.g. opens the calendar), so it
  // never competes with the screen that needs the calculations.
  useEffect(() => {
    if (currentScreen !== 'home') return undefined;
    let cancelled = false;
    let cancelWarm = null;
    // Let the first paint / navigation settle before warming in the background
    const startTimer = setTimeout(() => {
      if (cancelled) return;
      const now = new Date();
      const y = now.getFullYear();
      const m = now.getMonth() + 1;
      const ny = m === 12 ? y + 1 : y;
      const nm = m === 12 ? 1 : m + 1;
      getGrahaRashiChakra(y, m, now.getDate(), DEFAULT_CITY);
      cancelWarm = warmPanchangDays(y, m, DEFAULT_CITY, language, null, () => {
        if (!cancelled) cancelWarm = warmPanchangDays(ny, nm, DEFAULT_CITY, language);
      });
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(startTimer);
      if (cancelWarm) cancelWarm();
    };
  }, [language, currentScreen]);


    const switchScreen = (screenId) => {
      if (currentScreenRef.current === screenId) return;
      currentScreenRef.current = screenId;

      // Instantly update active tab highlight so the tap feels responsive
      if (['home', 'kharcha', 'standard', 'fd', 'bill'].includes(screenId)) {
        setActiveBottomTab(screenId);
      }

      // Stop any in-flight animation/frame and hide pre-swap frame so old screen never flashes
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (transitionRef.current) transitionRef.current.stop();

      fadeAnim.setValue(0);
      slideAnim.setValue(-Math.min(72, Math.round(screenWidth * 0.16)));

      // Switch screen & update per-screen language scope in the same batch
      setActiveScreen(screenId);
      setCurrentScreen(screenId);
    };

    const navigateTo = (screenId) => {
      // Already on this screen - do nothing (prevents jank on re-tapping active tab)
      if (currentScreenRef.current === screenId) return;

      if (screenId === 'home') {
        historyRef.current = ['home'];
      } else {
        historyRef.current.push(screenId);
        if (historyRef.current.length > 30) {
          historyRef.current.splice(1, 1);
        }
      }

      switchScreen(screenId);
    };

    const goBack = () => {
      // If on home, allow default Android back behavior to minimize/exit app
      if (currentScreenRef.current === 'home') {
        return false;
      }

      if (historyRef.current.length > 1) {
        historyRef.current.pop(); // remove current screen
        const prevScreen = historyRef.current[historyRef.current.length - 1];
        switchScreen(prevScreen);
        return true;
      }

      // Fallback: if on another screen but history <= 1, go back to home
      historyRef.current = ['home'];
      switchScreen('home');
      return true;
    };

    const navigateToOrderDetails = (order) => {
      setOrderReportSourceScreen(currentScreenRef.current);
      setOrderForDetails(order);
      currentScreenRef.current = 'order-details';
      historyRef.current.push('order-details');
      if (historyRef.current.length > 30) {
        historyRef.current.splice(1, 1);
      }
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (transitionRef.current) transitionRef.current.stop();
      fadeAnim.setValue(0);
      slideAnim.setValue(-Math.min(72, Math.round(screenWidth * 0.16)));
      setActiveScreen('order-details');
      setCurrentScreen('order-details');
    };

    useEffect(() => {
      if (!hasMountedScreenRef.current) {
        hasMountedScreenRef.current = true;
        return undefined;
      }

      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        transitionRef.current = Animated.parallel([
          Animated.timing(fadeAnim, {
            toValue: 1,
            duration: 240,
            easing: Easing.out(Easing.cubic),
            isInteraction: false,
            useNativeDriver: true,
          }),
          Animated.timing(slideAnim, {
            toValue: 0,
            duration: 240,
            easing: Easing.out(Easing.cubic),
            isInteraction: false,
            useNativeDriver: true,
          }),
        ]);
        transitionRef.current.start();
      });

      return () => {
        if (rafRef.current) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        if (transitionRef.current) transitionRef.current.stop();
      };
    }, [currentScreen, fadeAnim, slideAnim]);

    useEffect(() => {
      const onBackPress = () => {
        // Drawer open? Pop one step inside SideDrawer modals first before closing drawer
        if (drawerOpen) {
          if (sideDrawerRef.current && sideDrawerRef.current.handleBackPress()) {
            return true;
          }
          setDrawerOpen(false);
          return true;
        }
        return goBack();
      };

      const subscription = BackHandler.addEventListener(
        'hardwareBackPress',
        onBackPress
      );

      return () => {
        if (subscription && typeof subscription.remove === 'function') {
          subscription.remove();
        } else if (BackHandler.removeEventListener) {
          BackHandler.removeEventListener('hardwareBackPress', onBackPress);
        }
      };
    }, [drawerOpen]);

    const handleAddItemToBill = (newItem) => {
      setBillList((prev) => [newItem, ...prev]);
    };

    const handleRemoveBillItem = (index) => {
      setBillList((prev) => prev.filter((_, i) => i !== index));
    };

    const handleClearBill = () => {
      setBillList([]);
    };

    const { width: screenWidth } = useWindowDimensions();

    const leftNavItems = [
      {
        id: 'kharcha',
        label: 'Daily Expenses',
        icon: 'notebook-outline',
        iconActive: 'notebook',
        type: 'mci',
      },
      {
        id: 'standard',
        label: 'Calculator',
        icon: 'calculator-outline',
        iconActive: 'calculator',
        type: 'ion',
      },
    ];

    const rightNavItems = [
      {
        id: 'fd',
        label: 'FD Calculator',
        icon: 'bank',
        iconActive: 'bank',
        type: 'mci',
      },
      {
        id: 'bill',
        label: 'Smart Khata',
        icon: 'book-open-outline',
        iconActive: 'book-open',
        type: 'mci',
      },
    ];

    return (
      <DrawerContext.Provider value={drawerValue}>
        <View style={styles.appRoot}>
          <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
            <StatusBar style="light" backgroundColor={Colors.bgDark} />

        {/* Screen Content with Smooth Animation */}
        <Animated.View
          style={[
            styles.contentContainer,
            {
              opacity: fadeAnim,
              transform: [{ translateX: slideAnim }],
            },
          ]}
        >
          {currentScreen === 'home' && (
            <HomeScreen onSelectScreen={(screenId) => navigateTo(screenId)} />
          )}

          {currentScreen === 'kirana' && (
            <KiranaCalculator onBack={() => goBack()} />
          )}

          {currentScreen === 'standard' && (
          <StandardCalculator onBack={() => goBack()} />
          )}

          {currentScreen === 'bill' && (
            <SmartKhataScreen
              billList={billList}
              onAddItem={handleAddItemToBill}
              onRemoveItem={handleRemoveBillItem}
              onClearBill={handleClearBill}
              onBack={() => goBack()}
            />
          )}

          {currentScreen === 'discount' && <DiscountCalculator onBack={() => goBack()} />}
          {currentScreen === 'unit' && <UnitConverter onBack={() => goBack()} />}
          {currentScreen === 'emi' && <EmiCalculator onBack={() => goBack()} />}
          {currentScreen === 'kharcha' && (
            <KharchaTrackerScreen
              key={expensesStorageKey}
              onBack={() => goBack()}
            />
          )}

          {currentScreen === 'fd' && (
          <FdCalculator onBack={() => goBack()} />
          )}

          {currentScreen === 'gold' && (
          <GoldRateScreen onBack={() => goBack()} />
          )}

          {currentScreen === 'calendar' && (
          <TyohaarCalendarScreen onBack={() => goBack()} />
          )}

          {currentScreen === 'stock' && (
          <StockMarketScreen onBack={() => goBack()} />
          )}

          {currentScreen === 'phonefiles' && (
          <PhoneStorageScreen onBack={() => goBack()} />
          )}

          {currentScreen === 'order-details' && (
            <OrderDetailsScreen
              order={orderForDetails}
              onBack={() => {
                setOrderForDetails(null);
                const sourceScreen = orderReportSourceScreen || 'home';
                setActiveScreen(sourceScreen);
                setCurrentScreen(sourceScreen);
                currentScreenRef.current = sourceScreen;
                setDrawerOpen(true);
                sideDrawerRef.current?.openOrderReport();
              }}
            />
          )}
        </Animated.View>

        {/* Curved Center-Notch Bottom Navigation Bar */}
        {(() => {
          const c = screenWidth / 2;
          const notchWidth = 50;
          const notchDepth = 36;
          const notchPath = `
          M 0 0
          L ${c - notchWidth} 0
          C ${c - 40} 0, ${c - 34} 13, ${c - 30} 20
          C ${c - 26} 27, ${c - 16} ${notchDepth}, ${c} ${notchDepth}
          C ${c + 16} ${notchDepth}, ${c + 26} 27, ${c + 30} 20
          C ${c + 34} 13, ${c + 40} 0, ${c + notchWidth} 0
          L ${screenWidth} 0
          L ${screenWidth} 130
          L 0 130
          Z
        `;
          const notchStroke = `M 0 0 L ${c - notchWidth} 0 C ${c - 40} 0, ${c - 34} 13, ${c - 30} 20 C ${c - 26} 27, ${c - 16} ${notchDepth}, ${c} ${notchDepth} C ${c + 16} ${notchDepth}, ${c + 26} 27, ${c + 30} 20 C ${c + 34} 13, ${c + 40} 0, ${c + notchWidth} 0 L ${screenWidth} 0`;

          const renderTab = (tab) => {
            const isActive = activeBottomTab === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                style={styles.navTab}
                onPress={() => navigateTo(tab.id)}
                activeOpacity={0.7}
              >
                <View style={styles.tabIconWrap}>
                  {tab.type === 'ion' ? (
                    <Ionicons
                      name={isActive ? tab.iconActive : tab.icon}
                      size={21}
                      color={isActive ? Colors.amber : Colors.textDim}
                    />
                  ) : (
                    <MaterialCommunityIcons
                      name={isActive ? tab.iconActive : tab.icon}
                      size={21}
                      color={isActive ? Colors.amber : Colors.textDim}
                    />
                  )}
                </View>

                <Text
                  numberOfLines={1}
                  style={[
                    styles.navTabLabel,
                    isActive && styles.navTabLabelActive,
                  ]}
                >
                  {tab.label}
                </Text>

                {isActive && (
                  <LinearGradient
                    colors={Colors.gradientColors}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={styles.activeIndicator}
                  />
                )}
              </TouchableOpacity>
            );
          };

          return (
            <View
              style={[
                styles.bottomNavContainer,
                { paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 20 : 6) },
              ]}
            >
              {/* SVG Curved Notch Background */}
              <Svg width={screenWidth} height={130} style={StyleSheet.absoluteFill}>
                <Path d={notchPath} fill="#030712" />
                <Path
                  d={notchStroke}
                  stroke="rgba(100, 116, 139, 0.12)"
                  strokeWidth={1}
                  fill="none"
                />
              </Svg>

              <View style={styles.bottomNavRow}>
                {/* Left 2 Tabs */}
                <View style={styles.navSideGroup}>
                  {leftNavItems.map(renderTab)}
                </View>

                {/* Center Notch Spacer */}
                <View style={styles.centerGap} />

                {/* Right 2 Tabs */}
                <View style={styles.navSideGroup}>
                  {rightNavItems.map(renderTab)}
                </View>
              </View>

              {/* Elevated Center Floating Home Button */}
              <TouchableOpacity
                style={[styles.centerFabBtn, { left: c - 20 }]}
                onPress={() => navigateTo('home')}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={activeBottomTab === 'home' ? Colors.gradientColors : ['#241A12', '#15100B']}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={[
                    styles.centerFabGradient,
                    activeBottomTab === 'home' && styles.centerFabActive,
                  ]}
                >
                  <Ionicons
                    name={activeBottomTab === 'home' ? 'home' : 'home-outline'}
                    size={17}
                    color={activeBottomTab === 'home' ? '#FFFFFF' : Colors.amber}
                  />
                </LinearGradient>
              </TouchableOpacity>
            </View>
          );
        })()}
          </SafeAreaView>

          {/* App-wide left-to-right drawer (theme matches Home card + stock tools only on Stock screen) */}
          <SideDrawer
            ref={sideDrawerRef}
            visible={drawerOpen}
            currentScreen={currentScreen}
            isStockScreen={currentScreen === 'stock' || currentScreen === 'order-details'}
            onClose={() => setDrawerOpen(false)}
            onOpenOrderDetails={navigateToOrderDetails}
          />
          <PcAutoBackupRunner />
        </View>
      </DrawerContext.Provider>
    );
  }

  export default function App() {
    return (
      <AppErrorBoundary>
        <SafeAreaProvider>
          <AuthProvider>
            <LanguageProvider>
              <PriceAlertProvider>
                <MainApp />
              </PriceAlertProvider>
            </LanguageProvider>
          </AuthProvider>
        </SafeAreaProvider>
      </AppErrorBoundary>
    );
  }

  class AppErrorBoundary extends React.Component {
    constructor(props) {
      super(props);
      this.state = { error: null };
    }

    static getDerivedStateFromError(error) {
      return { error };
    }

    render() {
      if (this.state.error) {
        return (
          <View style={styles.crashBox}>
            <Text style={styles.crashTitle}>App Error</Text>
            <Text style={styles.crashMsg}>{String(this.state.error?.message || this.state.error)}</Text>
            <TouchableOpacity
              style={styles.crashBtn}
              onPress={() => this.setState({ error: null })}
              activeOpacity={0.85}
            >
              <Text style={styles.crashBtnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        );
      }
      return this.props.children;
    }
  }

  const styles = StyleSheet.create({
    appRoot: {
      flex: 1,
      backgroundColor: Colors.bgDark,
    },
    safeArea: {
      flex: 1,
      backgroundColor: Colors.bgDark,
    },
    contentContainer: {
      flex: 1,
    },
    bottomNavContainer: {
      backgroundColor: '#030712',
      position: 'relative',
    },
    bottomNavRow: {
      flexDirection: 'row',
      alignItems: 'center',
      height: 62,
      paddingHorizontal: 16,
    },
    navSideGroup: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-around',
      height: '100%',
    },
    centerGap: {
      width: 80,
      height: '100%',
    },
    centerFabBtn: {
      position: 'absolute',
      top: -12,
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 10,
      shadowColor: '#F59E0B',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.6,
      shadowRadius: 9,
      elevation: 10,
    },
    centerFabGradient: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: 'rgba(245, 158, 11, 0.45)',
    },
    centerFabActive: {
      borderColor: '#FEF08A',
      borderWidth: 2.5,
      shadowColor: '#F59E0B',
      shadowOpacity: 0.8,
    },
    navTab: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      height: '100%',
      position: 'relative',
      paddingTop: 6,
    },
    tabIconWrap: {
      position: 'relative',
    },
    badgeDot: {
      position: 'absolute',
      top: -4,
      right: -8,
      backgroundColor: Colors.orange,
      minWidth: 16,
      height: 16,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 3,
    },
    badgeDotText: {
      fontSize: 9,
      fontWeight: '800',
      color: '#FFFFFF',
    },
    navTabLabel: {
      fontSize: 10.5,
      fontWeight: '600',
      color: Colors.textDim,
      marginTop: 3,
      maxWidth: '96%',
      textAlign: 'center',
    },
    navTabLabelActive: {
      color: Colors.amber,
      fontWeight: '700',
    },
    activeIndicator: {
      position: 'absolute',
      bottom: 2,
      width: 20,
      height: 3,
      borderRadius: 2,
    },
    crashBox: {
      flex: 1,
      backgroundColor: '#030712',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
      gap: 12,
    },
    crashTitle: {
      color: '#FCA5A5',
      fontSize: 18,
      fontWeight: '800',
    },
    crashMsg: {
      color: '#CBD5E1',
      fontSize: 13,
      textAlign: 'center',
      lineHeight: 20,
    },
    crashBtn: {
      marginTop: 8,
      paddingHorizontal: 20,
      paddingVertical: 10,
      borderRadius: 10,
      backgroundColor: '#38BDF8',
    },
    crashBtnText: {
      color: '#0B1220',
      fontSize: 13,
      fontWeight: '800',
    },
  });
