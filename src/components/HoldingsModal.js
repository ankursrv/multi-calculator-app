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
  calcOrderLiveMetrics,
  isOrderSuccessful,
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

  const pendingOrRejectedOrders = useMemo(
    () => orders.filter((ord) => !isOrderSuccessful(ord)),
    [orders]
  );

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
              Pending &amp; Rejected Orders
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
          {pendingOrRejectedOrders.length === 0 ? (
            <View style={styles.emptyCard}>
              <MaterialCommunityIcons
                name="briefcase-outline"
                size={38}
                color="#64748B"
              />
              <Text style={styles.emptyTitle}>No Pending / Rejected Orders</Text>
              <Text style={styles.emptySub}>
                Yahan sirf Pending ya Rejected orders show hote hain. Abhi koi Pending ya Rejected order nahi hai.
              </Text>
            </View>
          ) : (
            pendingOrRejectedOrders.map((ord) => {
              const isRejected = String(ord?.status || '').toLowerCase() === 'rejected';
              const actionLabel = ord.action || (ord.side === 'SELL' ? 'Sell' : 'Buy');
              const isSell = actionLabel === 'Sell';
              const ordQty = ord.quantity ?? ord.qty ?? 0;
              const { liveCmp, ordPrice, diff, diffPct, isProfit } = calcOrderLiveMetrics(ord);
              const diffPrefix = diff >= 0 ? '+' : '';
              const pctPrefix = diffPct >= 0 ? '+' : '';

              return (
                <View key={ord.id} style={styles.holdingBox}>
                  {/* Top Row: Stock + Exchange | Live Price + P&L */}
                  <View style={styles.topSection}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.stockTitle} numberOfLines={1}>
                        {ord.symbol || 'N/A'}
                      </Text>
                      <Text style={styles.exchangeLabel} numberOfLines={1}>
                        {ord.exchange || 'NSE'} · {ord.stockName || '--'}
                      </Text>
                    </View>

                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={styles.liveCmpText}>
                        {formatPricePlain(liveCmp > 0 ? liveCmp : ordPrice)}
                      </Text>
                      <Text
                        style={[
                          styles.deltaText,
                          { color: isProfit ? '#10B981' : '#EF4444' },
                        ]}
                      >
                        {diffPrefix}
                        {diff.toFixed(2)} ({pctPrefix}
                        {diffPct.toFixed(2)}%)
                      </Text>
                    </View>
                  </View>

                  <View style={styles.divider} />

                  {/* Bottom Details Row */}
                  <View style={styles.bottomRows}>
                    <View style={styles.metricRow}>
                      <Text style={styles.metricLabel}>Status</Text>
                      <Text
                        style={[
                          styles.metricVal,
                          { color: isRejected ? '#FB7185' : '#FBBF24' },
                        ]}
                      >
                        {isRejected ? 'Rejected' : 'Pending'}
                      </Text>
                    </View>
                    <View style={styles.metricRow}>
                      <Text style={styles.metricLabel}>Action</Text>
                      <Text
                        style={[
                          styles.metricVal,
                          { color: isSell ? '#FB7185' : '#34D399' },
                        ]}
                      >
                        {actionLabel}
                      </Text>
                    </View>
                    <View style={styles.metricRow}>
                      <Text style={styles.metricLabel}>Quantity</Text>
                      <Text style={styles.metricVal}>{ordQty}</Text>
                    </View>
                    <View style={styles.metricRow}>
                      <Text style={styles.metricLabel}>Order Price (₹)</Text>
                      <Text style={styles.metricVal}>{formatPricePlain(ordPrice)}</Text>
                    </View>
                    <View style={styles.metricRow}>
                      <Text style={styles.metricLabel}>Trigger Price (₹)</Text>
                      <Text style={styles.metricVal}>
                        {(ord.triggerPrice ?? 0) > 0
                          ? formatPricePlain(ord.triggerPrice)
                          : '--'}
                      </Text>
                    </View>
                  </View>
                </View>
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
