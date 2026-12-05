import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../theme/colors';
import { HIT_SLOP } from '../theme/touch';
import DrawerSlideModal from './DrawerSlideModal';
import TradingBottomNav from './TradingBottomNav';
import { useAuth } from '../context/AuthContext';
import { fetchStockQuoteAndHistory } from '../lib/stockMarketApi';
import {
  computeHoldingsFromOrders,
  loadOrderReport,
  saveOrderReport,
  syncPendingOrdersWithMarket,
} from '../lib/paperTradingStorage';

const formatPricePlain = (num) => {
  const n = Number(num);
  if (!Number.isFinite(n)) return '0.00';
  return n.toFixed(2);
};

export default function HoldingsModal({
  visible,
  onClose,
  onSelectSell,
  onSelectTab,
  disableBackHandler = false,
  layerIndex = 0,
  activationKey = 0,
}) {
  const insets = useSafeAreaInsets();
  const { userScope } = useAuth();

  const [orders, setOrders] = useState([]);
  const [syncing, setSyncing] = useState(false);

  const refreshLiveHoldings = useCallback(async () => {
    const current = await loadOrderReport(userScope);
    const { orders: synced, updatedCount, livePriceChanged } =
      await syncPendingOrdersWithMarket(current, fetchStockQuoteAndHistory);

    if (updatedCount > 0 || livePriceChanged) {
      await saveOrderReport(userScope, synced);
    }
    setOrders(synced);
  }, [userScope]);

  const handleManualRefresh = useCallback(async () => {
    setSyncing(true);
    await refreshLiveHoldings();
    setSyncing(false);
  }, [refreshLiveHoldings]);

  useEffect(() => {
    if (!visible) return undefined;
    let alive = true;

    loadOrderReport(userScope).then(async (data) => {
      if (!alive) return;
      setOrders(data);
      const { orders: synced, updatedCount, livePriceChanged } =
        await syncPendingOrdersWithMarket(data, fetchStockQuoteAndHistory);
      if (!alive) return;
      if (updatedCount > 0 || livePriceChanged) {
        await saveOrderReport(userScope, synced);
      }
      setOrders(synced);
    });

    const intervalId = setInterval(() => {
      if (!alive) return;
      refreshLiveHoldings();
    }, 10000);

    return () => {
      alive = false;
      clearInterval(intervalId);
    };
  }, [visible, userScope, refreshLiveHoldings]);

  const holdings = useMemo(() => computeHoldingsFromOrders(orders), [orders]);

  return (
    <DrawerSlideModal
      visible={visible}
      onClose={onClose}
      disableBackHandler={disableBackHandler}
      layerIndex={layerIndex}
      activationKey={activationKey}
    >
      <View style={[styles.root, { paddingTop: insets.top }]}>
        {/* Header matching Trade Order & Order Report */}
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
              Holdings
            </Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              Bought Stocks · Tap any stock to Sell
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

          <TouchableOpacity
            onPress={onClose}
            style={styles.headerBtn}
            hitSlop={HIT_SLOP}
            activeOpacity={0.75}
          >
            <Ionicons name="close" size={20} color="#94A3B8" />
          </TouchableOpacity>
        </LinearGradient>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: onSelectTab ? 20 : Math.max(insets.bottom + 24, 36) },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {holdings.length === 0 ? (
            <View style={styles.emptyCard}>
              <MaterialCommunityIcons
                name="briefcase-outline"
                size={38}
                color="#64748B"
              />
              <Text style={styles.emptyTitle}>No Holdings Found</Text>
              <Text style={styles.emptySub}>
                Jab aap Trade Order se koi stock Buy karenge aur wo Successful hoga, to wo yahan Holdings me show hoga. Yahan se aap use Sell kar sakte hain.
              </Text>
            </View>
          ) : (
            holdings.map((h) => {
              const pnlPrefix = h.pnl >= 0 ? '+' : '';
              const pctPrefix = h.pnlPct >= 0 ? '+' : '';
              const todayPrefix = (h.todayPnl || 0) >= 0 ? '+' : '';
              const todayPctPrefix = (h.todayPnlPct || 0) >= 0 ? '+' : '';

              return (
                <TouchableOpacity
                  key={h.key}
                  style={styles.holdingBox}
                  onPress={() => onSelectSell?.(h)}
                  activeOpacity={0.82}
                >
                  {/* Top Row: Stock + Exchange | Live Price + P&L */}
                  <View style={styles.topSection}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.stockTitle} numberOfLines={1}>
                        {h.symbol}
                      </Text>
                      <Text style={styles.exchangeLabel}>
                        {h.exchange} · {h.stockName}
                      </Text>
                    </View>

                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={styles.liveCmpText}>
                        {formatPricePlain(h.livePrice)}
                      </Text>
                      <Text
                        style={[
                          styles.deltaText,
                          { color: h.isProfit ? '#10B981' : '#EF4444' },
                        ]}
                      >
                        {pnlPrefix}
                        {h.pnl.toFixed(2)} ({pctPrefix}
                        {h.pnlPct.toFixed(2)}%)
                      </Text>
                    </View>
                  </View>

                  <View style={styles.divider} />

                  {/* Bottom Details Row */}
                  <View style={styles.bottomRows}>
                    <View style={styles.metricRow}>
                      <Text style={styles.metricLabel}>Available Qty</Text>
                      <Text style={styles.metricVal}>{h.qty}</Text>
                    </View>
                    <View style={styles.metricRow}>
                      <Text style={styles.metricLabel}>Buy Price</Text>
                      <Text style={styles.metricVal}>{formatPricePlain(h.avgBuyPrice)}</Text>
                    </View>
                    <View style={styles.metricRow}>
                      <Text style={styles.metricLabel}>Market Value(₹)</Text>
                      <Text style={styles.metricVal}>{formatPricePlain(h.currentValue)}</Text>
                    </View>
                    <View style={styles.metricRow}>
                      <Text style={styles.metricLabel}>P&amp;L(₹)</Text>
                      <Text
                        style={[
                          styles.metricVal,
                          { color: h.isProfit ? '#10B981' : '#EF4444' },
                        ]}
                      >
                        {pnlPrefix}
                        {formatPricePlain(h.pnl)} ({pctPrefix}
                        {h.pnlPct.toFixed(2)}%)
                      </Text>
                    </View>
                    <View style={styles.metricRow}>
                      <Text style={styles.metricLabel}>Today&apos;s P&amp;L(₹)</Text>
                      <Text
                        style={[
                          styles.metricVal,
                          { color: (h.todayPnl || 0) >= 0 ? '#10B981' : '#EF4444' },
                        ]}
                      >
                        {todayPrefix}
                        {formatPricePlain(h.todayPnl || 0)} ({todayPctPrefix}
                        {(h.todayPnlPct || 0).toFixed(2)}%)
                      </Text>
                    </View>
                    <View style={styles.metricRow}>
                      <Text style={styles.metricLabel}>Action</Text>
                      <Text style={styles.sellActionText}>TAP TO SELL</Text>
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>

        {onSelectTab ? (
          <TradingBottomNav activeTab="holdings" onSelectTab={onSelectTab} />
        ) : null}
      </View>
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
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
    gap: 12,
  },
  emptyCard: {
    backgroundColor: Colors.bgSecondary,
    borderRadius: 16,
    padding: 26,
    alignItems: 'center',
    gap: 8,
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
    lineHeight: 18,
  },
  holdingBox: {
    backgroundColor: Colors.bgSecondary,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  topSection: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  stockTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  exchangeLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#94A3B8',
    marginTop: 2,
  },
  liveCmpText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  deltaText: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(148, 163, 184, 0.22)',
    marginVertical: 10,
  },
  bottomRows: {
    gap: 6,
  },
  metricRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  metricLabel: {
    fontSize: 12.5,
    fontWeight: '500',
    color: '#94A3B8',
  },
  metricVal: {
    fontSize: 13,
    fontWeight: '700',
    color: '#F8FAFC',
  },
  sellActionText: {
    fontSize: 12,
    fontWeight: '900',
    color: '#FB7185',
    letterSpacing: 0.5,
  },
});
