import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../theme/colors';
import { HIT_SLOP } from '../theme/touch';
import DrawerSlideModal from './DrawerSlideModal';
import DeleteOrderConfirmModal from './DeleteOrderConfirmModal';
import { useAuth } from '../context/AuthContext';
import { fetchFastLiveQuote, LIVE_TICK_INTERVAL_MS } from '../lib/stockMarketApi';
import {
  isOrderSuccessful,
  loadOrderReport,
  saveOrderReport,
  syncPendingOrdersWithMarket,
} from '../lib/paperTradingStorage';
import {
  FUND_TAGS,
  addCapitalToFund,
  buildAllFundsPortfolio,
  createTradingFund,
  deleteTradingFund,
  loadActiveFundId,
  loadTradingFunds,
  saveActiveFundId,
} from '../lib/fundsPortfolioStorage';

const SUB_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'holdings', label: 'Holdings' },
  { id: 'funds', label: 'Funds' },
  { id: 'trades', label: 'Trades' },
];

const ALLOC_COLORS = [
  '#34D399',
  '#38BDF8',
  '#FBBF24',
  '#A78BFA',
  '#FB7185',
  '#2DD4BF',
];

function formatInr(val, showSign = false) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '₹0';
  const absStr = Math.abs(n).toLocaleString('en-IN', {
    minimumFractionDigits: Math.abs(n) % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  if (n < 0) return `-₹${absStr}`;
  if (showSign && n > 0) return `+₹${absStr}`;
  return `₹${absStr}`;
}

function formatPct(val, showSign = true) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0.00%';
  const prefix = showSign && n > 0 ? '+' : '';
  return `${prefix}${n.toFixed(2)}%`;
}

export default function PortfolioModal({
  visible,
  onClose,
  onTradeWithFund,
  onSelectSell,
  disableBackHandler = false,
  layerIndex = 0,
  activationKey = 0,
}) {
  const insets = useSafeAreaInsets();
  const { userScope } = useAuth();

  const [funds, setFunds] = useState([]);
  const [activeFundId, setActiveFundId] = useState('');
  const [orders, setOrders] = useState([]);
  const [syncing, setSyncing] = useState(false);

  const [selectedScope, setSelectedScope] = useState('ALL'); // 'ALL' | fund.id
  const [fundPickerOpen, setFundPickerOpen] = useState(false);
  const [expandAnim] = useState(() => new Animated.Value(0));
  const [subTab, setSubTab] = useState('overview');

  // Create Fund Modal State
  const [createOpen, setCreateOpen] = useState(false);
  const [fundNameInput, setFundNameInput] = useState('');
  const [fundTagInput, setFundTagInput] = useState('Swing');
  const [fundCapInput, setFundCapInput] = useState('');
  const [fundMakeActive, setFundMakeActive] = useState(true);
  const [createErrors, setCreateErrors] = useState({});
  const [creatingFund, setCreatingFund] = useState(false);

  // Top-Up Fund Modal State
  const [topUpFund, setTopUpFund] = useState(null);
  const [topUpAmount, setTopUpAmount] = useState('');
  const [topUpError, setTopUpError] = useState('');
  const [savingTopUp, setSavingTopUp] = useState(false);

  // Delete Fund Confirmation State
  const [deleteFundTarget, setDeleteFundTarget] = useState(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const loadPortfolioData = useCallback(
    async (withLiveSync = true) => {
      const [loadedFunds, loadedActiveId, loadedOrders] = await Promise.all([
        loadTradingFunds(userScope),
        loadActiveFundId(userScope),
        loadOrderReport(userScope),
      ]);
      setFunds(loadedFunds);
      setActiveFundId(loadedActiveId);
      setOrders(loadedOrders);

      if (withLiveSync && loadedOrders.length > 0) {
        const { orders: synced, updatedCount, livePriceChanged } =
          await syncPendingOrdersWithMarket(loadedOrders, fetchFastLiveQuote);
        if (updatedCount > 0 || livePriceChanged) {
          await saveOrderReport(userScope, synced);
        }
        setOrders(synced);
      }
    },
    [userScope]
  );

  useEffect(() => {
    if (!visible) return undefined;
    let alive = true;
    let timerId = null;

    const tick = async () => {
      if (!alive) return;
      if (AppState.currentState === 'active') {
        const [loadedFunds, loadedActiveId, loadedOrders] = await Promise.all([
          loadTradingFunds(userScope),
          loadActiveFundId(userScope),
          loadOrderReport(userScope),
        ]);
        if (!alive) return;
        setFunds(loadedFunds);
        setActiveFundId(loadedActiveId);
        if (loadedOrders.length > 0) {
          const { orders: synced, updatedCount, livePriceChanged } =
            await syncPendingOrdersWithMarket(loadedOrders, fetchFastLiveQuote);
          if (!alive) return;
          if (updatedCount > 0 || livePriceChanged) {
            await saveOrderReport(userScope, synced);
          }
          setOrders(synced);
        } else {
          setOrders(loadedOrders);
        }
      }
      if (alive) {
        timerId = setTimeout(tick, LIVE_TICK_INTERVAL_MS);
      }
    };

    Promise.all([
      loadTradingFunds(userScope),
      loadActiveFundId(userScope),
      loadOrderReport(userScope),
    ]).then(([loadedFunds, loadedActiveId, loadedOrders]) => {
      if (!alive) return;
      setFunds(loadedFunds);
      setActiveFundId(loadedActiveId);
      setOrders(loadedOrders);
      tick();
    });

    return () => {
      alive = false;
      if (timerId) clearTimeout(timerId);
    };
  }, [visible, disableBackHandler, activationKey, userScope]);

  useEffect(() => {
    Animated.timing(expandAnim, {
      toValue: fundPickerOpen ? 1 : 0,
      duration: 220,
      easing: fundPickerOpen ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [fundPickerOpen, expandAnim]);

  const handleManualRefresh = useCallback(async () => {
    setSyncing(true);
    await loadPortfolioData(true);
    setSyncing(false);
  }, [loadPortfolioData]);

  const portfolioSnapshot = useMemo(
    () => buildAllFundsPortfolio(funds, orders),
    [funds, orders]
  );

  const effectiveScope = useMemo(() => {
    if (selectedScope === 'ALL') return 'ALL';
    return funds.some((f) => f.id === selectedScope) ? selectedScope : 'ALL';
  }, [selectedScope, funds]);

  const selectedEntry = useMemo(() => {
    if (effectiveScope === 'ALL') {
      return {
        fund: null,
        orders,
        ...portfolioSnapshot.combined,
      };
    }
    return (
      portfolioSnapshot.perFund.find((item) => item.fund.id === effectiveScope) || {
        fund: null,
        orders,
        ...portfolioSnapshot.combined,
      }
    );
  }, [effectiveScope, orders, portfolioSnapshot]);

  const activeFundObj = useMemo(
    () => funds.find((f) => f.id === activeFundId) || null,
    [funds, activeFundId]
  );

  const handleToggleActiveFund = useCallback(
    async (fundId) => {
      const nextId = activeFundId === fundId ? '' : fundId;
      setActiveFundId(nextId);
      await saveActiveFundId(userScope, nextId);
    },
    [activeFundId, userScope]
  );

  const openCreateFundModal = useCallback(() => {
    setFundPickerOpen(false);
    setFundNameInput('');
    setFundTagInput('Swing');
    setFundCapInput('');
    setFundMakeActive(true);
    setCreateErrors({});
    setCreateOpen(true);
  }, []);

  const handleCreateFund = useCallback(async () => {
    const trimmedName = fundNameInput.trim();
    const trimmedCap = fundCapInput.trim();
    const nextErr = {};

    if (!trimmedName) {
      nextErr.name = 'Enter a fund name';
    }
    let parsedCap = 0;
    if (trimmedCap.length > 0) {
      parsedCap = Number(trimmedCap);
      if (!Number.isFinite(parsedCap) || parsedCap < 0) {
        nextErr.capital = 'Enter valid amount or leave blank';
      }
    }

    if (Object.keys(nextErr).length > 0) {
      setCreateErrors(nextErr);
      return;
    }

    setCreatingFund(true);
    const { funds: updatedFunds, created } = await createTradingFund(userScope, {
      name: trimmedName,
      tag: fundTagInput,
      initialCapital: parsedCap,
      makeActive: fundMakeActive,
    });
    setFunds(updatedFunds);
    if (fundMakeActive) {
      setActiveFundId(created.id);
    }
    setSelectedScope(created.id);
    setCreatingFund(false);
    setCreateOpen(false);
  }, [fundNameInput, fundTagInput, fundCapInput, fundMakeActive, userScope]);

  const handleSaveTopUp = useCallback(async () => {
    if (!topUpFund) return;
    const trimmed = topUpAmount.trim();
    const parsed = Number(trimmed);
    if (!trimmed || !Number.isFinite(parsed) || parsed <= 0) {
      setTopUpError('Enter valid amount');
      return;
    }

    setSavingTopUp(true);
    const updatedFunds = await addCapitalToFund(userScope, topUpFund.id, parsed);
    setFunds(updatedFunds);
    setSavingTopUp(false);
    setTopUpFund(null);
    setTopUpAmount('');
    setTopUpError('');
  }, [topUpFund, topUpAmount, userScope]);

  const handleConfirmDeleteFund = useCallback(async () => {
    if (!deleteFundTarget) return;
    const targetId = deleteFundTarget.id;
    const updatedFunds = await deleteTradingFund(userScope, targetId);
    setFunds(updatedFunds);
    if (activeFundId === targetId) setActiveFundId('');
    if (selectedScope === targetId) setSelectedScope('ALL');
    setDeleteConfirmOpen(false);
    setDeleteFundTarget(null);
  }, [deleteFundTarget, userScope, activeFundId, selectedScope]);

  const handleAssignUnassignedToActive = useCallback(async () => {
    if (!activeFundObj) return;
    const fundIds = new Set(funds.map((f) => f.id));
    const nextOrders = orders.map((ord) =>
      !ord.fundId || !fundIds.has(ord.fundId)
        ? { ...ord, fundId: activeFundObj.id, fundName: activeFundObj.name }
        : ord
    );
    await saveOrderReport(userScope, nextOrders);
    setOrders(nextOrders);
  }, [activeFundObj, funds, orders, userScope]);

  const selectedFund = selectedEntry.fund;
  const totalReturnPos = selectedEntry.totalPnl >= 0;
  const unrealPos = selectedEntry.unrealizedPnl >= 0;
  const realPos = selectedEntry.stats.realizedPnl >= 0;
  const dayPos = selectedEntry.todayPnl >= 0;

  return (
    <DrawerSlideModal
      visible={visible}
      onClose={onClose}
      disableBackHandler={disableBackHandler}
      layerIndex={layerIndex}
      activationKey={activationKey}
    >
      <View style={[styles.root, { paddingTop: insets.top }]}>
        {/* Header */}
        <LinearGradient
          colors={['#0B1220', '#0B1F1A', '#05261B']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0.9 }}
          style={styles.header}
        >
          <TouchableOpacity
            onPress={onClose}
            style={styles.headerBtn}
            hitSlop={HIT_SLOP}
            activeOpacity={0.75}
          >
            <Ionicons name="arrow-back" size={20} color="#34D399" />
          </TouchableOpacity>

          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              Portfolio
            </Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              {activeFundObj
                ? `Active Fund: ${activeFundObj.name}`
                : 'Multi-Fund Tracking & Analytics'}
            </Text>
          </View>

          <TouchableOpacity
            onPress={handleManualRefresh}
            style={styles.headerBtn}
            hitSlop={HIT_SLOP}
            activeOpacity={0.75}
            disabled={syncing}
          >
            {syncing ? (
              <ActivityIndicator size="small" color="#34D399" />
            ) : (
              <Ionicons name="refresh" size={18} color="#34D399" />
            )}
          </TouchableOpacity>
        </LinearGradient>

        {/* Pinned Unified Expandable Fund Selector + New Fund Bar */}
        <View style={styles.switcherBar}>
          <View style={styles.switcherControlRow}>
            <View
              style={[
                styles.selectorCard,
                fundPickerOpen && styles.selectorCardOpen,
              ]}
            >
              <TouchableOpacity
                style={styles.selectorTrigger}
                onPress={() => setFundPickerOpen((prev) => !prev)}
                activeOpacity={0.82}
              >
                {selectedFund && activeFundId === selectedFund.id ? (
                  <View style={styles.activeDot} />
                ) : (
                  <Ionicons name="layers-outline" size={15} color="#34D399" />
                )}
                <Text style={styles.selectorLabel} numberOfLines={1}>
                  {selectedFund ? selectedFund.name : `All Funds (${funds.length})`}
                </Text>
                {selectedFund ? (
                  <View style={styles.selectorTagPill}>
                    <Text style={styles.selectorTagText}>{selectedFund.tag}</Text>
                  </View>
                ) : null}
                <Animated.View
                  style={{
                    transform: [
                      {
                        rotate: expandAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: ['0deg', '90deg'],
                        }),
                      },
                    ],
                  }}
                >
                  <Ionicons name="chevron-forward" size={16} color="#34D399" />
                </Animated.View>
              </TouchableOpacity>

              <Animated.View
                pointerEvents={fundPickerOpen ? 'auto' : 'none'}
                style={[
                  styles.inlineExpandWrap,
                  {
                    maxHeight: expandAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, 226],
                    }),
                    opacity: expandAnim,
                  },
                ]}
              >
                <View style={styles.inlineDivider} />
                <ScrollView
                  style={styles.inlineOptionsScroll}
                  nestedScrollEnabled
                  showsVerticalScrollIndicator={false}
                >
                  <TouchableOpacity
                    style={[
                      styles.dropdownOptionRow,
                      effectiveScope === 'ALL' && styles.dropdownOptionActive,
                    ]}
                    onPress={() => {
                      setSelectedScope('ALL');
                      setFundPickerOpen(false);
                    }}
                    activeOpacity={0.8}
                  >
                    <View style={styles.dropdownOptionLeft}>
                      <Ionicons name="layers-outline" size={14} color="#34D399" />
                      <Text
                        style={[
                          styles.dropdownOptionText,
                          effectiveScope === 'ALL' && styles.dropdownOptionTextActive,
                        ]}
                      >
                        All Funds ({funds.length})
                      </Text>
                    </View>
                    <View style={styles.dropdownOptionRight}>
                      <Text style={styles.dropdownMetaText}>Combined</Text>
                      {effectiveScope === 'ALL' ? (
                        <Ionicons name="checkmark" size={15} color="#34D399" />
                      ) : null}
                    </View>
                  </TouchableOpacity>

                  {funds.map((fund) => {
                    const selected = effectiveScope === fund.id;
                    const isDefaultActive = activeFundId === fund.id;
                    const hasCap = Number(fund.addedCapital || 0) > 0;
                    return (
                      <TouchableOpacity
                        key={fund.id}
                        style={[
                          styles.dropdownOptionRow,
                          styles.dropdownOptionBorder,
                          selected && styles.dropdownOptionActive,
                        ]}
                        onPress={() => {
                          setSelectedScope(fund.id);
                          setFundPickerOpen(false);
                        }}
                        activeOpacity={0.8}
                      >
                        <View style={styles.dropdownOptionLeft}>
                          <View
                            style={[
                              styles.dropdownDot,
                              isDefaultActive ? styles.activeDot : styles.inactiveDot,
                            ]}
                          />
                          <Text
                            style={[
                              styles.dropdownOptionText,
                              selected && styles.dropdownOptionTextActive,
                            ]}
                            numberOfLines={1}
                          >
                            {fund.name}
                          </Text>
                          <View style={styles.selectorTagPill}>
                            <Text style={styles.selectorTagText}>{fund.tag}</Text>
                          </View>
                        </View>
                        <View style={styles.dropdownOptionRight}>
                          <Text style={styles.dropdownMetaText}>
                            {hasCap ? formatInr(fund.addedCapital) : 'Optional'}
                          </Text>
                          {selected ? (
                            <Ionicons name="checkmark" size={15} color="#34D399" />
                          ) : null}
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </Animated.View>
            </View>

            <TouchableOpacity
              style={styles.newFundActionBtn}
              onPress={openCreateFundModal}
              activeOpacity={0.82}
            >
              <Ionicons name="add-circle" size={15} color="#34D399" />
              <Text style={styles.newFundActionText}>New Fund</Text>
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom + 24, 36) },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {/* Hero Portfolio Card */}
          <LinearGradient
            colors={['#0F2922', '#0B1D24', '#0B1220']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.heroCard}
          >
            <View style={styles.heroTopRow}>
              <View style={{ flex: 1 }}>
                <View style={styles.heroTitleRow}>
                  <Text style={styles.heroScopeTitle} numberOfLines={1}>
                    {selectedFund ? selectedFund.name : 'Combined Portfolio'}
                  </Text>
                  {selectedFund ? (
                    <View style={styles.tagPill}>
                      <Text style={styles.tagPillText}>{selectedFund.tag}</Text>
                    </View>
                  ) : null}
                  {selectedFund && activeFundId === selectedFund.id ? (
                    <View style={styles.activePill}>
                      <Text style={styles.activePillText}>ACTIVE</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.heroLabel}>Current Portfolio Value</Text>
              </View>

              <View
                style={[
                  styles.returnBadge,
                  totalReturnPos ? styles.returnBadgeGreen : styles.returnBadgeRed,
                ]}
              >
                <Text
                  style={[
                    styles.returnBadgeText,
                    { color: totalReturnPos ? '#34D399' : '#FB7185' },
                  ]}
                >
                  {formatInr(selectedEntry.totalPnl, true)} ({formatPct(selectedEntry.netReturnPct)})
                </Text>
              </View>
            </View>

            <Text style={styles.heroValue}>{formatInr(selectedEntry.currentValue)}</Text>

            {/* 2x2 Key Portfolio Metrics */}
            <View style={styles.heroGrid}>
              <View style={styles.heroMetricBox}>
                <Text style={styles.heroMetricLabel}>Invested</Text>
                <Text style={styles.heroMetricVal}>
                  {formatInr(selectedEntry.totalInvested)}
                </Text>
              </View>
              <View style={styles.heroMetricBox}>
                <Text style={styles.heroMetricLabel}>Unrealized P&amp;L</Text>
                <Text
                  style={[
                    styles.heroMetricVal,
                    { color: unrealPos ? '#34D399' : '#FB7185' },
                  ]}
                >
                  {formatInr(selectedEntry.unrealizedPnl, true)}
                </Text>
              </View>
              <View style={styles.heroMetricBox}>
                <Text style={styles.heroMetricLabel}>Realized P&amp;L</Text>
                <Text
                  style={[
                    styles.heroMetricVal,
                    { color: realPos ? '#34D399' : '#FB7185' },
                  ]}
                >
                  {formatInr(selectedEntry.stats.realizedPnl, true)}
                </Text>
              </View>
              <View style={styles.heroMetricBox}>
                <Text style={styles.heroMetricLabel}>Day&apos;s P&amp;L</Text>
                <Text
                  style={[
                    styles.heroMetricVal,
                    { color: dayPos ? '#34D399' : '#FB7185' },
                  ]}
                >
                  {formatInr(selectedEntry.todayPnl, true)}
                </Text>
              </View>
            </View>

            {/* Capital Bar */}
            <View style={styles.capitalSection}>
              {selectedEntry.hasCapitalAdded ? (
                <>
                  <View style={styles.capitalRow}>
                    <Text style={styles.capitalLabel}>
                      Added Capital:{' '}
                      <Text style={styles.capitalBold}>
                        {formatInr(selectedEntry.addedCapital)}
                      </Text>
                    </Text>
                    <Text style={styles.capitalLabel}>
                      Cash Left:{' '}
                      <Text
                        style={[
                          styles.capitalBold,
                          {
                            color:
                              selectedEntry.availableCash >= 0 ? '#34D399' : '#FB7185',
                          },
                        ]}
                      >
                        {formatInr(selectedEntry.availableCash)}
                      </Text>
                    </Text>
                  </View>
                  <View style={styles.utilTrack}>
                    <View
                      style={[
                        styles.utilFill,
                        {
                          width: `${selectedEntry.utilizationPct}%`,
                          backgroundColor:
                            selectedEntry.availableCash < 0 ? '#FB7185' : '#34D399',
                        },
                      ]}
                    />
                  </View>
                </>
              ) : (
                <Text style={styles.uncappedHint}>
                  Capital: Optional (Not Added) · Holdings &amp; P&amp;L tracked without deposit limit
                </Text>
              )}
            </View>

            {/* Quick Fund Actions when a specific Fund is selected */}
            {selectedFund ? (
              <View style={styles.heroFundActions}>
                <TouchableOpacity
                  style={[
                    styles.heroActionBtn,
                    activeFundId === selectedFund.id && styles.heroActionBtnActive,
                  ]}
                  onPress={() => handleToggleActiveFund(selectedFund.id)}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name={
                      activeFundId === selectedFund.id
                        ? 'checkmark-circle'
                        : 'radio-button-off'
                    }
                    size={14}
                    color={activeFundId === selectedFund.id ? '#34D399' : '#CBD5E1'}
                  />
                  <Text
                    style={[
                      styles.heroActionText,
                      activeFundId === selectedFund.id && { color: '#6EE7B7' },
                    ]}
                  >
                    {activeFundId === selectedFund.id ? 'Active' : 'Set Active'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.heroActionBtn}
                  onPress={() => {
                    setTopUpFund(selectedFund);
                    setTopUpAmount('');
                    setTopUpError('');
                  }}
                  activeOpacity={0.8}
                >
                  <Ionicons name="add-circle-outline" size={14} color="#38BDF8" />
                  <Text style={[styles.heroActionText, { color: '#7DD3FC' }]}>
                    Add Cash
                  </Text>
                </TouchableOpacity>

                {onTradeWithFund ? (
                  <TouchableOpacity
                    style={[styles.heroActionBtn, styles.heroTradeBtn]}
                    onPress={async () => {
                      setActiveFundId(selectedFund.id);
                      await saveActiveFundId(userScope, selectedFund.id);
                      onTradeWithFund(selectedFund);
                    }}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="swap-horizontal" size={14} color="#052E16" />
                    <Text style={styles.heroTradeBtnText}>Trade</Text>
                  </TouchableOpacity>
                ) : null}

                <TouchableOpacity
                  style={styles.heroDeleteIconBtn}
                  onPress={() => {
                    setDeleteFundTarget(selectedFund);
                    setDeleteConfirmOpen(true);
                  }}
                  hitSlop={HIT_SLOP}
                  activeOpacity={0.8}
                >
                  <Ionicons name="trash-outline" size={16} color="#FB7185" />
                </TouchableOpacity>
              </View>
            ) : null}
          </LinearGradient>

          {/* Segmented Sub-Tabs */}
          <View style={styles.subTabsRow}>
            {SUB_TABS.map((t) => {
              const active = subTab === t.id;
              return (
                <TouchableOpacity
                  key={t.id}
                  style={[styles.subTabBtn, active && styles.subTabBtnActive]}
                  onPress={() => setSubTab(t.id)}
                  activeOpacity={0.82}
                >
                  <Text
                    style={[
                      styles.subTabText,
                      active && styles.subTabTextActive,
                    ]}
                  >
                    {t.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Tab Content */}
          {subTab === 'overview' ? (
            <View style={{ gap: 12 }}>
              {funds.length === 0 ? (
                <View style={styles.bannerCard}>
                  <View style={styles.bannerIconWrap}>
                    <MaterialCommunityIcons
                      name="wallet-plus-outline"
                      size={22}
                      color="#34D399"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.bannerTitle}>Create Multiple Trading Funds</Text>
                    <Text style={styles.bannerSub}>
                      Alag-alag strategies (Swing, Long Term) ke funds banayein — capital add karein ya bina capital ke bhi portfolio track karein.
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.bannerBtn}
                    onPress={openCreateFundModal}
                    activeOpacity={0.82}
                  >
                    <Text style={styles.bannerBtnText}>Create</Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              {/* Analytics Stats Card */}
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Performance Analytics</Text>
                <View style={styles.statsGrid}>
                  <View style={styles.statCell}>
                    <Text style={styles.statLabel}>Executed Orders</Text>
                    <Text style={styles.statVal}>{selectedEntry.stats.executedCount}</Text>
                    <Text style={styles.statHint}>
                      {selectedEntry.stats.buyCount} Buy · {selectedEntry.stats.sellCount} Sell
                    </Text>
                  </View>
                  <View style={styles.statCell}>
                    <Text style={styles.statLabel}>Pending Orders</Text>
                    <Text style={[styles.statVal, { color: '#FBBF24' }]}>
                      {selectedEntry.stats.pendingCount}
                    </Text>
                    <Text style={styles.statHint}>Waiting trigger</Text>
                  </View>
                  <View style={styles.statCell}>
                    <Text style={styles.statLabel}>Win Rate</Text>
                    <Text style={[styles.statVal, { color: '#38BDF8' }]}>
                      {selectedEntry.stats.closedCount > 0
                        ? `${selectedEntry.stats.winRate.toFixed(1)}%`
                        : '--'}
                    </Text>
                    <Text style={styles.statHint}>Closed trades</Text>
                  </View>
                  <View style={styles.statCell}>
                    <Text style={styles.statLabel}>Active Stocks</Text>
                    <Text style={styles.statVal}>{selectedEntry.holdings.length}</Text>
                    <Text style={styles.statHint}>Open positions</Text>
                  </View>
                </View>

                {selectedEntry.topGainer || selectedEntry.topLoser ? (
                  <View style={styles.moverRow}>
                    {selectedEntry.topGainer ? (
                      <View style={[styles.moverPill, styles.moverGreen]}>
                        <Text style={styles.moverLabel}>Top Gainer</Text>
                        <Text style={[styles.moverVal, { color: '#34D399' }]} numberOfLines={1}>
                          {selectedEntry.topGainer.symbol} ({formatPct(selectedEntry.topGainer.pnlPct)})
                        </Text>
                      </View>
                    ) : null}
                    {selectedEntry.topLoser ? (
                      <View style={[styles.moverPill, styles.moverRed]}>
                        <Text style={styles.moverLabel}>Top Loser</Text>
                        <Text style={[styles.moverVal, { color: '#FB7185' }]} numberOfLines={1}>
                          {selectedEntry.topLoser.symbol} ({formatPct(selectedEntry.topLoser.pnlPct)})
                        </Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>

              {/* Asset Allocation Breakdown */}
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Stock Allocation Breakdown</Text>
                {selectedEntry.holdings.length === 0 ? (
                  <Text style={styles.emptySectionText}>
                    No open holdings in this view yet. Executed Buy orders appear here with weightage bars.
                  </Text>
                ) : (
                  <View style={{ gap: 11, marginTop: 6 }}>
                    {selectedEntry.holdings.map((h, idx) => {
                      const barColor = ALLOC_COLORS[idx % ALLOC_COLORS.length];
                      const barW = Math.min(100, Math.max(4, h.weightPct || 0));
                      return (
                        <View key={h.key} style={{ gap: 5 }}>
                          <View style={styles.allocHeader}>
                            <Text style={styles.allocSym}>
                              {h.symbol}{' '}
                              <Text style={styles.allocQty}>({h.qty} qty)</Text>
                            </Text>
                            <Text style={styles.allocRight}>
                              {h.weightPct.toFixed(1)}% ·{' '}
                              <Text style={{ color: h.isProfit ? '#34D399' : '#FB7185' }}>
                                {formatPct(h.pnlPct)}
                              </Text>
                            </Text>
                          </View>
                          <View style={styles.allocTrack}>
                            <View
                              style={[
                                styles.allocFill,
                                { width: `${barW}%`, backgroundColor: barColor },
                              ]}
                            />
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            </View>
          ) : null}

          {subTab === 'holdings' ? (
            <View style={{ gap: 10 }}>
              {selectedEntry.holdings.length === 0 ? (
                <View style={styles.emptyCard}>
                  <MaterialCommunityIcons
                    name="chart-box-outline"
                    size={36}
                    color="#64748B"
                  />
                  <Text style={styles.emptyTitle}>No Open Holdings</Text>
                  <Text style={styles.emptySub}>
                    Executed Buy orders for this fund filter will appear here with average price and live P&amp;L.
                  </Text>
                </View>
              ) : (
                selectedEntry.holdings.map((h) => (
                  <View key={h.key} style={styles.itemCard}>
                    <View style={styles.itemTopRow}>
                      <View style={{ flex: 1 }}>
                        <View style={styles.heroTitleRow}>
                          <Text style={styles.itemTitle}>
                            {h.symbol} <Text style={styles.itemSub}>· {h.exchange}</Text>
                          </Text>
                          {h.isShort ? (
                            <View style={styles.shortBadge}>
                              <Text style={styles.shortBadgeText}>SHORT</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.itemName} numberOfLines={1}>
                          Qty {h.qty} · {h.isShort ? 'Short' : 'Avg'} ₹{h.avgBuyPrice.toFixed(2)}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.itemVal}>{formatInr(h.currentValue)}</Text>
                        <Text
                          style={[
                            styles.itemDelta,
                            { color: h.isProfit ? '#34D399' : '#FB7185' },
                          ]}
                        >
                          {formatInr(h.pnl, true)} ({formatPct(h.pnlPct)})
                        </Text>
                      </View>
                    </View>

                    <View style={styles.itemBottomRow}>
                      <Text style={styles.itemMeta}>
                        CMP ₹{h.livePrice.toFixed(2)} · Weight {h.weightPct.toFixed(1)}%
                      </Text>
                      {onSelectSell ? (
                        <TouchableOpacity
                          style={[styles.sellMiniBtn, h.isShort && styles.coverMiniBtn]}
                          onPress={() => onSelectSell(h)}
                          activeOpacity={0.8}
                        >
                          <Text style={[styles.sellMiniText, h.isShort && styles.coverMiniText]}>
                            {h.isShort ? 'Cover (Buy)' : 'Sell'}
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                ))
              )}
            </View>
          ) : null}

          {subTab === 'funds' ? (
            <View style={{ gap: 10 }}>
              {funds.length === 0 ? (
                <View style={styles.emptyCard}>
                  <MaterialCommunityIcons
                    name="wallet-outline"
                    size={36}
                    color="#64748B"
                  />
                  <Text style={styles.emptyTitle}>No Funds Created Yet</Text>
                  <Text style={styles.emptySub}>
                    Tap &ldquo;+ New Fund&rdquo; above to add a trading fund. Adding money is optional — you can track with or without deposit.
                  </Text>
                </View>
              ) : (
                portfolioSnapshot.perFund.map((entry) => {
                  const f = entry.fund;
                  const isAct = activeFundId === f.id;
                  const pnlPos = entry.totalPnl >= 0;
                  return (
                    <View
                      key={f.id}
                      style={[styles.itemCard, isAct && styles.fundCardActiveBorder]}
                    >
                      <View style={styles.itemTopRow}>
                        <View style={{ flex: 1 }}>
                          <View style={styles.heroTitleRow}>
                            <Text style={styles.itemTitle} numberOfLines={1}>
                              {f.name}
                            </Text>
                            <View style={styles.tagPill}>
                              <Text style={styles.tagPillText}>{f.tag}</Text>
                            </View>
                            {isAct ? (
                              <View style={styles.activePill}>
                                <Text style={styles.activePillText}>ACTIVE</Text>
                              </View>
                            ) : null}
                          </View>
                          <Text style={styles.itemName}>
                            {entry.hasCapitalAdded
                              ? `Added: ${formatInr(entry.addedCapital)} · Left: ${formatInr(entry.availableCash)}`
                              : 'Capital: Optional (No Cash Added)'}
                          </Text>
                        </View>

                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={styles.itemVal}>
                            {formatInr(entry.currentValue)}
                          </Text>
                          <Text
                            style={[
                              styles.itemDelta,
                              { color: pnlPos ? '#34D399' : '#FB7185' },
                            ]}
                          >
                            {formatInr(entry.totalPnl, true)} ({formatPct(entry.netReturnPct)})
                          </Text>
                        </View>
                      </View>

                      <View style={styles.fundRowActions}>
                        <TouchableOpacity
                          style={[styles.fundMiniBtn, isAct && styles.fundMiniBtnActive]}
                          onPress={() => handleToggleActiveFund(f.id)}
                          activeOpacity={0.8}
                        >
                          <Text
                            style={[
                              styles.fundMiniText,
                              isAct && { color: '#34D399' },
                            ]}
                          >
                            {isAct ? 'Active ✓' : 'Set Active'}
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.fundMiniBtn}
                          onPress={() => {
                            setTopUpFund(f);
                            setTopUpAmount('');
                            setTopUpError('');
                          }}
                          activeOpacity={0.8}
                        >
                          <Text style={[styles.fundMiniText, { color: '#7DD3FC' }]}>
                            + Add Cash
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.fundMiniBtn}
                          onPress={() => {
                            setSelectedScope(f.id);
                            setSubTab('overview');
                          }}
                          activeOpacity={0.8}
                        >
                          <Text style={styles.fundMiniText}>Inspect</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.fundMiniDelBtn}
                          onPress={() => {
                            setDeleteFundTarget(f);
                            setDeleteConfirmOpen(true);
                          }}
                          hitSlop={HIT_SLOP}
                          activeOpacity={0.8}
                        >
                          <Ionicons name="trash-outline" size={14} color="#FB7185" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })
              )}

              {portfolioSnapshot.unassignedOrders.length > 0 && activeFundObj ? (
                <View style={styles.unassignedCard}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.unassignedTitle}>
                      {portfolioSnapshot.unassignedOrders.length} Unassigned Order(s)
                    </Text>
                    <Text style={styles.unassignedSub}>
                      Link past ungrouped trades to active fund &ldquo;{activeFundObj.name}&rdquo;?
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.assignBtn}
                    onPress={handleAssignUnassignedToActive}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.assignBtnText}>Assign</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          ) : null}

          {subTab === 'trades' ? (
            <View style={{ gap: 10 }}>
              {selectedEntry.orders.length === 0 ? (
                <View style={styles.emptyCard}>
                  <MaterialCommunityIcons
                    name="clipboard-text-outline"
                    size={36}
                    color="#64748B"
                  />
                  <Text style={styles.emptyTitle}>No Trades in This View</Text>
                  <Text style={styles.emptySub}>
                    Activate a fund and place a Buy or Sell order to see its trade ledger here.
                  </Text>
                </View>
              ) : (
                selectedEntry.orders.map((ord) => {
                  const success = isOrderSuccessful(ord);
                  const actionLabel =
                    ord.action || (ord.side === 'SELL' ? 'Sell' : 'Buy');
                  const isSell = actionLabel === 'Sell';
                  const qty = ord.quantity ?? ord.qty ?? 0;
                  const px =
                    ord.executionPrice > 0
                      ? ord.executionPrice
                      : ord.ordPrice || ord.marketPrice || 0;
                  return (
                    <View key={ord.id} style={styles.itemCard}>
                      <View style={styles.itemTopRow}>
                        <View style={{ flex: 1 }}>
                          <View style={styles.heroTitleRow}>
                            <Text style={styles.itemTitle}>{ord.symbol || 'N/A'}</Text>
                            <Text
                              style={[
                                styles.sideTag,
                                { color: isSell ? '#FB7185' : '#34D399' },
                              ]}
                            >
                              {actionLabel.toUpperCase()}
                            </Text>
                            {ord.fundName ? (
                              <View style={styles.tagPill}>
                                <Text style={styles.tagPillText}>{ord.fundName}</Text>
                              </View>
                            ) : null}
                          </View>
                          <Text style={styles.itemName}>
                            Qty {qty} @ ₹{Number(px || 0).toFixed(2)} · {ord.exchange || 'NSE'}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={styles.itemVal}>
                            {formatInr(ord.totalValue || qty * px)}
                          </Text>
                          <Text
                            style={[
                              styles.itemDelta,
                              { color: success ? '#34D399' : '#FBBF24' },
                            ]}
                          >
                            {success ? 'Successful' : ord.status || 'Pending'}
                          </Text>
                        </View>
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          ) : null}
        </ScrollView>
      </View>

      {/* Create Fund Modal */}
      <Modal
        visible={createOpen}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => !creatingFund && setCreateOpen(false)}
      >
        <KeyboardAvoidingView style={styles.modalOverlay} behavior="padding">
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => !creatingFund && setCreateOpen(false)}
          />
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Create Trading Fund</Text>
                <Text style={styles.modalSub}>
                  Maintain separate strategy funds &amp; portfolio
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => !creatingFund && setCreateOpen(false)}
                hitSlop={HIT_SLOP}
              >
                <Ionicons name="close" size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <Text style={styles.inputLabel}>Fund Name</Text>
            <View
              style={[
                styles.underlineWrap,
                Boolean(createErrors.name) && styles.underlineError,
              ]}
            >
              <TextInput
                style={styles.textInput}
                value={fundNameInput}
                onChangeText={(v) => {
                  setFundNameInput(v);
                  if (createErrors.name) {
                    setCreateErrors((prev) => ({ ...prev, name: '' }));
                  }
                }}
                placeholder="e.g. Swing Fund, Bluechip"
                placeholderTextColor={Colors.placeholderHint}
                autoFocus
              />
            </View>
            {createErrors.name ? (
              <Text style={styles.errorText}>{createErrors.name}</Text>
            ) : null}

            <Text style={[styles.inputLabel, { marginTop: 14 }]}>Strategy Tag</Text>
            <View style={styles.tagsWrap}>
              {FUND_TAGS.map((tg) => {
                const active = fundTagInput === tg;
                return (
                  <TouchableOpacity
                    key={tg}
                    style={[styles.tagChoice, active && styles.tagChoiceActive]}
                    onPress={() => setFundTagInput(tg)}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.tagChoiceText,
                        active && styles.tagChoiceTextActive,
                      ]}
                    >
                      {tg}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={[styles.inputLabel, { marginTop: 14 }]}>
              Initial Capital (₹) · Optional
            </Text>
            <View
              style={[
                styles.underlineWrap,
                Boolean(createErrors.capital) && styles.underlineError,
              ]}
            >
              <TextInput
                style={styles.textInput}
                keyboardType="numeric"
                value={fundCapInput}
                onChangeText={(v) => {
                  setFundCapInput(v);
                  if (createErrors.capital) {
                    setCreateErrors((prev) => ({ ...prev, capital: '' }));
                  }
                }}
                placeholder="0 (Leave blank for flexible tracking)"
                placeholderTextColor={Colors.placeholderHint}
              />
            </View>
            {createErrors.capital ? (
              <Text style={styles.errorText}>{createErrors.capital}</Text>
            ) : (
              <Text style={styles.hintText}>
                Add capital now, add later, or keep 0 to trade without deposit cap.
              </Text>
            )}

            <TouchableOpacity
              style={styles.activeCheckRow}
              onPress={() => setFundMakeActive((p) => !p)}
              activeOpacity={0.8}
            >
              <Ionicons
                name={fundMakeActive ? 'checkbox' : 'square-outline'}
                size={18}
                color={fundMakeActive ? '#34D399' : '#64748B'}
              />
              <Text style={styles.activeCheckText}>Set as Active Trading Fund</Text>
            </TouchableOpacity>

            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={() => setCreateOpen(false)}
                disabled={creatingFund}
                activeOpacity={0.8}
              >
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtn, creatingFund && { opacity: 0.6 }]}
                onPress={handleCreateFund}
                disabled={creatingFund}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryBtnText}>
                  {creatingFund ? 'Creating...' : 'Create Fund'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Top-Up Capital Modal */}
      <Modal
        visible={Boolean(topUpFund)}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => !savingTopUp && setTopUpFund(null)}
      >
        <KeyboardAvoidingView style={styles.modalOverlay} behavior="padding">
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => !savingTopUp && setTopUpFund(null)}
          />
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Add Capital</Text>
                <Text style={styles.modalSub} numberOfLines={1}>
                  {topUpFund?.name} · Current: {formatInr(topUpFund?.addedCapital || 0)}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => !savingTopUp && setTopUpFund(null)}
                hitSlop={HIT_SLOP}
              >
                <Ionicons name="close" size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <Text style={styles.inputLabel}>Amount to Add (₹)</Text>
            <View
              style={[
                styles.underlineWrap,
                Boolean(topUpError) && styles.underlineError,
              ]}
            >
              <TextInput
                style={styles.textInput}
                keyboardType="numeric"
                value={topUpAmount}
                onChangeText={(v) => {
                  setTopUpAmount(v);
                  if (topUpError) setTopUpError('');
                }}
                placeholder="e.g. 50000"
                placeholderTextColor={Colors.placeholderHint}
                autoFocus
              />
            </View>
            {topUpError ? <Text style={styles.errorText}>{topUpError}</Text> : null}

            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={() => setTopUpFund(null)}
                disabled={savingTopUp}
                activeOpacity={0.8}
              >
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryBtn, savingTopUp && { opacity: 0.6 }]}
                onPress={handleSaveTopUp}
                disabled={savingTopUp}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryBtnText}>
                  {savingTopUp ? 'Adding...' : 'Add Cash'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <DeleteOrderConfirmModal
        visible={deleteConfirmOpen}
        order={
          deleteFundTarget
            ? {
                symbol: deleteFundTarget.name,
                exchange: deleteFundTarget.tag,
                action: 'Fund',
                quantity: formatInr(deleteFundTarget.addedCapital || 0),
              }
            : null
        }
        title="Delete Trading Fund?"
        confirmLabel="Delete Fund"
        infoPrefix="If you delete"
        infoSuffix="its fund profile will be removed from"
        infoHighlight="Portfolio"
        infoTail="(existing order records stay in Order Report)."
        onCancel={() => {
          setDeleteConfirmOpen(false);
          setDeleteFundTarget(null);
        }}
        onConfirmDelete={handleConfirmDeleteFund}
      />
    </DrawerSlideModal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.bgDark,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.cardBorder,
  },
  headerBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(30, 41, 59, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  headerSub: {
    fontSize: 11,
    fontWeight: '600',
    color: '#6EE7B7',
    marginTop: 1,
  },
  switcherBar: {
    backgroundColor: Colors.bgDark,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(51, 65, 85, 0.55)',
  },
  switcherControlRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  selectorCard: {
    flex: 1,
    borderRadius: 11,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    overflow: 'hidden',
  },
  selectorCardOpen: {
    borderColor: 'rgba(52, 211, 153, 0.45)',
  },
  selectorTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    height: 38,
  },
  selectorLabel: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: '#F8FAFC',
  },
  selectorTagPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
  },
  selectorTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#7DD3FC',
  },
  newFundActionBtn: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: 40,
    borderRadius: 11,
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.42)',
  },
  newFundActionText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#6EE7B7',
  },
  inlineExpandWrap: {
    overflow: 'hidden',
  },
  inlineDivider: {
    height: 1,
    backgroundColor: 'rgba(52, 211, 153, 0.2)',
    marginHorizontal: 10,
  },
  inlineOptionsScroll: {
    maxHeight: 220,
  },
  dropdownOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  dropdownOptionBorder: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.16)',
  },
  dropdownOptionActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
  },
  dropdownOptionLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dropdownOptionRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dropdownDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  inactiveDot: {
    backgroundColor: 'rgba(148, 163, 184, 0.45)',
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#34D399',
  },
  dropdownOptionText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#CBD5E1',
    flexShrink: 1,
  },
  dropdownOptionTextActive: {
    color: '#6EE7B7',
    fontWeight: '800',
  },
  dropdownMetaText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
    gap: 12,
  },
  heroCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.28)',
    padding: 15,
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  heroTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  heroScopeTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  tagPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.28)',
  },
  tagPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#7DD3FC',
  },
  activePill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(16, 185, 129, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.4)',
  },
  activePillText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#34D399',
    letterSpacing: 0.4,
  },
  heroLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#94A3B8',
    marginTop: 4,
  },
  returnBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  returnBadgeGreen: {
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderColor: 'rgba(52, 211, 153, 0.3)',
  },
  returnBadgeRed: {
    backgroundColor: 'rgba(244, 63, 94, 0.12)',
    borderColor: 'rgba(251, 113, 133, 0.3)',
  },
  returnBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  heroValue: {
    fontSize: 25,
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: 4,
  },
  heroGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  heroMetricBox: {
    width: '48.5%',
    backgroundColor: 'rgba(2, 6, 23, 0.55)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.14)',
  },
  heroMetricLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#94A3B8',
  },
  heroMetricVal: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#F8FAFC',
    marginTop: 2,
  },
  capitalSection: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.22)',
  },
  capitalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  capitalLabel: {
    fontSize: 11.5,
    color: '#94A3B8',
    fontWeight: '600',
  },
  capitalBold: {
    color: '#F8FAFC',
    fontWeight: '800',
  },
  utilTrack: {
    height: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(148, 163, 184, 0.2)',
    overflow: 'hidden',
  },
  utilFill: {
    height: '100%',
    borderRadius: 999,
  },
  uncappedHint: {
    fontSize: 11,
    fontWeight: '600',
    color: '#94A3B8',
  },
  heroFundActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
  },
  heroActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: 9,
    backgroundColor: 'rgba(30, 41, 59, 0.85)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  heroActionBtnActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderColor: 'rgba(52, 211, 153, 0.45)',
  },
  heroActionText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#E2E8F0',
  },
  heroTradeBtn: {
    backgroundColor: '#34D399',
    borderColor: '#34D399',
  },
  heroTradeBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#052E16',
  },
  heroDeleteIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    backgroundColor: 'rgba(244, 63, 94, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subTabsRow: {
    flexDirection: 'row',
    backgroundColor: Colors.bgSecondary,
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    gap: 4,
  },
  subTabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 9,
    alignItems: 'center',
  },
  subTabBtnActive: {
    backgroundColor: 'rgba(52, 211, 153, 0.16)',
  },
  subTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#94A3B8',
  },
  subTabTextActive: {
    color: '#6EE7B7',
    fontWeight: '800',
  },
  bannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(16, 185, 129, 0.10)',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.28)',
    padding: 12,
  },
  bannerIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  bannerSub: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 2,
    lineHeight: 15,
  },
  bannerBtn: {
    backgroundColor: '#34D399',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
  },
  bannerBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#052E16',
  },
  sectionCard: {
    backgroundColor: Colors.bgSecondary,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 14,
  },
  sectionTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#F8FAFC',
    marginBottom: 8,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  statCell: {
    width: '48.5%',
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.14)',
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#94A3B8',
  },
  statVal: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: 2,
  },
  statHint: {
    fontSize: 10.5,
    color: '#64748B',
    marginTop: 2,
  },
  moverRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  moverPill: {
    flex: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
  },
  moverGreen: {
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
    borderColor: 'rgba(52, 211, 153, 0.25)',
  },
  moverRed: {
    backgroundColor: 'rgba(244, 63, 94, 0.08)',
    borderColor: 'rgba(251, 113, 133, 0.25)',
  },
  moverLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: '#94A3B8',
  },
  moverVal: {
    fontSize: 12,
    fontWeight: '800',
    marginTop: 2,
  },
  emptySectionText: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 17,
  },
  allocHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  allocSym: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  allocQty: {
    fontSize: 11,
    fontWeight: '600',
    color: '#94A3B8',
  },
  allocRight: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#CBD5E1',
  },
  allocTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(148, 163, 184, 0.16)',
    overflow: 'hidden',
  },
  allocFill: {
    height: '100%',
    borderRadius: 999,
  },
  emptyCard: {
    backgroundColor: Colors.bgSecondary,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  emptySub: {
    fontSize: 12,
    color: '#94A3B8',
    textAlign: 'center',
    lineHeight: 17,
  },
  itemCard: {
    backgroundColor: Colors.bgSecondary,
    borderRadius: 14,
    padding: 13,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  fundCardActiveBorder: {
    borderColor: 'rgba(52, 211, 153, 0.5)',
  },
  itemTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  itemTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  itemSub: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#94A3B8',
  },
  itemName: {
    fontSize: 11.5,
    color: '#94A3B8',
    marginTop: 3,
  },
  itemVal: {
    fontSize: 14,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  itemDelta: {
    fontSize: 11.5,
    fontWeight: '700',
    marginTop: 2,
  },
  itemBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.2)',
  },
  itemMeta: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#94A3B8',
  },
  sellMiniBtn: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 7,
    backgroundColor: 'rgba(244, 63, 94, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.35)',
  },
  sellMiniText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#FB7185',
  },
  coverMiniBtn: {
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    borderColor: 'rgba(52, 211, 153, 0.4)',
  },
  coverMiniText: {
    color: '#34D399',
  },
  shortBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: 'rgba(244, 63, 94, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.35)',
  },
  shortBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#FB7185',
    letterSpacing: 0.4,
  },
  fundRowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 10,
    paddingTop: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.2)',
  },
  fundMiniBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: 'rgba(30, 41, 59, 0.8)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    alignItems: 'center',
  },
  fundMiniBtnActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    borderColor: 'rgba(52, 211, 153, 0.4)',
  },
  fundMiniText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#CBD5E1',
  },
  fundMiniDelBtn: {
    width: 32,
    height: 31,
    borderRadius: 8,
    backgroundColor: 'rgba(244, 63, 94, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unassignedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(56, 189, 248, 0.08)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
    padding: 12,
  },
  unassignedTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#E0F2FE',
  },
  unassignedSub: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 2,
  },
  assignBtn: {
    backgroundColor: '#38BDF8',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  assignBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#082F49',
  },
  sideTag: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.78)',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  modalCard: {
    backgroundColor: Colors.bgSecondary,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 18,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  modalSub: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#94A3B8',
    marginTop: 2,
  },
  inputLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#94A3B8',
    marginBottom: 4,
  },
  underlineWrap: {
    borderBottomWidth: 1.5,
    borderBottomColor: Colors.cardBorder,
    paddingVertical: 6,
  },
  underlineError: {
    borderBottomColor: '#FB7185',
  },
  textInput: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
    paddingVertical: 2,
  },
  errorText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#FB7185',
    marginTop: 4,
  },
  hintText: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 5,
    lineHeight: 15,
  },
  tagsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  tagChoice: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(30, 41, 59, 0.75)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  tagChoiceActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderColor: 'rgba(52, 211, 153, 0.5)',
  },
  tagChoiceText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#94A3B8',
  },
  tagChoiceTextActive: {
    color: '#6EE7B7',
  },
  activeCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
  },
  activeCheckText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#E2E8F0',
  },
  modalBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  secondaryBtn: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    backgroundColor: 'rgba(30, 41, 59, 0.72)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#94A3B8',
  },
  primaryBtn: {
    flex: 1.3,
    height: 42,
    borderRadius: 10,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#052E16',
  },
});
