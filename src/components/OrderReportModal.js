import React, { useEffect, useState, useCallback } from 'react';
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
import { useAuth } from '../context/AuthContext';
import DrawerSlideModal from './DrawerSlideModal';
import PlaceOrderButton from './PlaceOrderButton';
import TradingBottomNav from './TradingBottomNav';
import DeleteOrderConfirmModal from './DeleteOrderConfirmModal';
import { fetchStockQuoteAndHistory } from '../lib/stockMarketApi';
import {
  calcOrderLiveMetrics,
  deleteOrderReportEntry,
  loadOrderReport,
  saveOrderReport,
  syncPendingOrdersWithMarket,
} from '../lib/paperTradingStorage';

const formatPricePlain = (num) => {
  const n = Number(num);
  if (!Number.isFinite(n)) return '0.00';
  return n.toFixed(2);
};

const formatINR = (num) => {
  const n = Number(num);
  if (!Number.isFinite(n) || n <= 0) return '₹0.00';
  return `₹${n.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

const formatDateOnly = (ts) => {
  if (!ts) return '--';
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = d.getFullYear();
  return `${dd}/${mm}/${yy}`;
};

const formatTimeOnly = (ts) => {
  if (!ts) return '--';
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${min}`;
};

function isOrderSuccessful(ord) {
  if (ord?.status === 'Successful') return true;
  if (
    ord?.outcome === 'GOAL_ACHIEVED_T1' ||
    ord?.outcome === 'GOAL_ACHIEVED_T2' ||
    ord?.outcome === 'MANUAL_PROFIT'
  ) {
    return true;
  }
  return false;
}

export default function OrderReportModal({
  visible,
  onClose,
  onSelectTab,
  onDetailsBackRef,
  disableBackHandler = false,
  layerIndex = 0,
  activationKey = 0,
}) {
  const insets = useSafeAreaInsets();
  const { userScope } = useAuth();

  const [orders, setOrders] = useState([]);
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const selectedOrder = orders.find((o) => o.id === selectedOrderId) || null;

  const closeDetailsToReport = useCallback(() => {
    setDeleteConfirmOpen(false);
    setSelectedOrderId(null);
  }, []);

  if (!visible && (selectedOrderId !== null || deleteConfirmOpen)) {
    if (deleteConfirmOpen) setDeleteConfirmOpen(false);
    if (selectedOrderId !== null) setSelectedOrderId(null);
  }

  useEffect(() => {
    if (!onDetailsBackRef) return undefined;
    if (visible && selectedOrder) {
      onDetailsBackRef.current = deleteConfirmOpen
        ? () => setDeleteConfirmOpen(false)
        : closeDetailsToReport;
    } else {
      onDetailsBackRef.current = null;
    }
    return () => {
      onDetailsBackRef.current = null;
    };
  }, [onDetailsBackRef, visible, selectedOrder, deleteConfirmOpen, closeDetailsToReport]);

  const refreshLivePrices = useCallback(
    async (baseList = null) => {
      const current = baseList || (await loadOrderReport(userScope));
      const { orders: synced, updatedCount, livePriceChanged } =
        await syncPendingOrdersWithMarket(current, fetchStockQuoteAndHistory);

      if (updatedCount > 0 || livePriceChanged) {
        await saveOrderReport(userScope, synced);
      }
      setOrders(synced);
    },
    [userScope]
  );

  const handleManualRefresh = useCallback(async () => {
    setSyncing(true);
    await refreshLivePrices();
    setSyncing(false);
  }, [refreshLivePrices]);

  // Initial load + periodic 10s live CMP polling while Order Report is open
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
      refreshLivePrices();
    }, 10000);

    return () => {
      alive = false;
      clearInterval(intervalId);
    };
  }, [visible, userScope, refreshLivePrices]);

  // Fresh live CMP fetch whenever an Order Details view opens
  useEffect(() => {
    if (!visible || !selectedOrderId) return undefined;
    let alive = true;
    const target = orders.find((o) => o.id === selectedOrderId);
    if (!target || !target.symbol || target.symbol === 'N/A') return undefined;

    fetchStockQuoteAndHistory(target.symbol, target.exchange || 'NSE', {
      range: '1mo',
      interval: '1d',
      forceRefresh: true,
    }).then((quote) => {
      if (!alive || !quote || quote.error || !(quote.price > 0)) return;
      setOrders((prev) => {
        const next = prev.map((o) =>
          o.id === selectedOrderId ? { ...o, marketPrice: quote.price } : o
        );
        saveOrderReport(userScope, next).catch(() => {});
        return next;
      });
    });

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, selectedOrderId, userScope]);

  const handleDeleteOrder = useCallback(
    async (orderId) => {
      const next = await deleteOrderReportEntry(userScope, orderId);
      setOrders(next);
      setDeleteConfirmOpen(false);
      setSelectedOrderId(null);
    },
    [userScope]
  );

  return (
    <>
      <DrawerSlideModal
        visible={visible}
        onClose={onClose}
        disableBackHandler={disableBackHandler || !!selectedOrder}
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
                Order Report
              </Text>
              <Text style={styles.headerSub} numberOfLines={1}>
                Tap any order for full details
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
            {orders.length === 0 ? (
              <View style={styles.emptyCard}>
                <MaterialCommunityIcons
                  name="clipboard-text-outline"
                  size={38}
                  color="#64748B"
                />
                <Text style={styles.emptyTitle}>No Orders Found</Text>
                <Text style={styles.emptySub}>
                  Hamburger menu → Trade Order me jaakar Buy ya Sell order place karein. Har order yahan alag box me show hoga.
                </Text>
              </View>
            ) : (
              orders.map((ord) => {
                const success = isOrderSuccessful(ord);
                const actionLabel = ord.action || (ord.side === 'SELL' ? 'Sell' : 'Buy');
                const isSell = actionLabel === 'Sell';
                const ordQty = ord.quantity ?? ord.qty ?? 0;
                const exeQty = success ? ordQty : 0;
                const { liveCmp, ordPrice, diff, diffPct, isProfit } = calcOrderLiveMetrics(ord);
                const exePrice = success
                  ? ord.executionPrice > 0
                    ? ord.executionPrice
                    : liveCmp
                  : 0;

                const diffPrefix = diff >= 0 ? '+' : '';
                const pctPrefix = diffPct >= 0 ? '+' : '';

                return (
                  <TouchableOpacity
                    key={ord.id}
                    style={styles.orderBox}
                    onPress={() => setSelectedOrderId(ord.id)}
                    activeOpacity={0.82}
                  >
                    {/* Top Section: Left (Stock Name + NSE/BSE) | Right (Buy/Sell + Live Price & P/L%) */}
                    <View style={styles.topSection}>
                      <View style={styles.topLeft}>
                        <Text style={styles.stockTitle} numberOfLines={1}>
                          {ord.symbol || 'N/A'}
                        </Text>
                        <Text style={styles.exchangeLabel}>{ord.exchange || 'NSE'}</Text>
                      </View>

                      <View style={styles.topRight}>
                        <Text
                          style={[
                            styles.actionLabel,
                            { color: isSell ? '#EF4444' : '#10B981' },
                          ]}
                        >
                          {actionLabel}
                        </Text>
                        <View style={styles.priceDeltaRow}>
                          <Text style={styles.liveCmpText}>
                            {formatPricePlain(liveCmp)}
                          </Text>
                          <Text
                            style={[
                              styles.deltaText,
                              { color: isProfit ? '#10B981' : '#EF4444' },
                            ]}
                          >
                            {' '}
                            {diffPrefix}
                            {diff.toFixed(2)} ({pctPrefix}
                            {diffPct.toFixed(2)}%)
                          </Text>
                        </View>
                      </View>
                    </View>

                    {/* Divider */}
                    <View style={styles.divider} />

                    {/* Bottom Section: Status | Exe Qty / Ord Qty | Exe Price / Ord Price */}
                    <View style={styles.bottomRows}>
                      <View style={styles.metricRow}>
                        <Text style={styles.metricLabel}>Status</Text>
                        <Text
                          style={[
                            styles.metricStatusVal,
                            success ? styles.statusSuccessText : styles.statusPendingText,
                          ]}
                        >
                          {success ? 'Successful' : 'Pending'}
                        </Text>
                      </View>

                      <View style={styles.metricRow}>
                        <Text style={styles.metricLabel}>Exe Qty / Ord Qty</Text>
                        <Text style={styles.metricVal}>
                          {exeQty} / {ordQty}
                        </Text>
                      </View>

                      <View style={styles.metricRow}>
                        <Text style={styles.metricLabel}>Exe Price (₹) / Ord Price (₹)</Text>
                        <Text style={styles.metricVal}>
                          {formatPricePlain(exePrice)} / {formatPricePlain(ordPrice)}
                        </Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>

          {onSelectTab ? (
            <TradingBottomNav activeTab="report" onSelectTab={onSelectTab} />
          ) : null}
        </View>
      </DrawerSlideModal>

      {/* Full-Screen Order Details Page (Back returns cleanly to Order Report!) */}
      <DrawerSlideModal
        visible={visible && !!selectedOrder}
        onClose={closeDetailsToReport}
        disableBackHandler={disableBackHandler || deleteConfirmOpen}
        layerIndex={Math.max(layerIndex, 1) + 1}
      >
        <View style={[styles.root, { paddingTop: insets.top }]}>
          <LinearGradient
            colors={['#0B1220', '#0B1F1A', '#05261B']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0.9 }}
            style={styles.header}
          >
            <TouchableOpacity
              onPress={closeDetailsToReport}
              style={styles.headerBtn}
              hitSlop={HIT_SLOP}
              activeOpacity={0.75}
            >
              <Ionicons name="arrow-back" size={20} color="#34D399" />
            </TouchableOpacity>

            <View style={{ flex: 1 }}>
              <Text style={styles.headerTitle} numberOfLines={1}>
                Order Details
              </Text>
              <Text style={styles.headerSub} numberOfLines={1}>
                {selectedOrder?.symbol || 'N/A'} · {selectedOrder?.exchange || 'NSE'}
              </Text>
            </View>

            <TouchableOpacity
              onPress={closeDetailsToReport}
              style={styles.headerBtn}
              hitSlop={HIT_SLOP}
              activeOpacity={0.75}
            >
              <Ionicons name="close" size={20} color="#94A3B8" />
            </TouchableOpacity>
          </LinearGradient>

          <ScrollView
            style={styles.detailScroll}
            contentContainerStyle={styles.detailScrollContent}
            showsVerticalScrollIndicator={false}
          >
            {selectedOrder && (
              <View style={styles.detailFullBody}>
                {[
                  {
                    label: 'Status',
                    value: isOrderSuccessful(selectedOrder) ? 'Successful' : 'Pending',
                    color: isOrderSuccessful(selectedOrder) ? '#10B981' : '#FBBF24',
                  },
                  { label: 'Exchange', value: selectedOrder.exchange || 'NSE' },
                  {
                    label: 'Stock',
                    value: `${selectedOrder.symbol || 'N/A'} — ${selectedOrder.stockName || '--'}`,
                  },
                  {
                    label: 'Action',
                    value:
                      selectedOrder.action ||
                      (selectedOrder.side === 'SELL' ? 'Sell' : 'Buy'),
                    color:
                      (selectedOrder.action || selectedOrder.side) === 'Sell' ||
                      selectedOrder.side === 'SELL'
                        ? '#FB7185'
                        : '#34D399',
                  },
                  {
                    label: 'Quantity',
                    value: String(selectedOrder.quantity ?? selectedOrder.qty ?? 0),
                  },
                  {
                    label: 'Price (Market Price)',
                    value: formatINR(
                      selectedOrder.marketPrice ??
                        selectedOrder.placedPrice ??
                        selectedOrder.entryPrice ??
                        0
                    ),
                  },
                  {
                    label: 'Trigger Price',
                    value: formatINR(
                      (selectedOrder.triggerPrice ?? 0) > 0
                        ? selectedOrder.triggerPrice
                        : (selectedOrder.executionPrice ?? 0) > 0
                        ? selectedOrder.executionPrice
                        : (selectedOrder.ordPrice ?? 0) > 0
                        ? selectedOrder.ordPrice
                        : selectedOrder.placedPrice ?? 0
                    ),
                  },
                  {
                    label: 'Date',
                    value: formatDateOnly(selectedOrder.createdAt || selectedOrder.openedAt),
                  },
                  {
                    label: 'Time',
                    value: formatTimeOnly(selectedOrder.createdAt || selectedOrder.openedAt),
                  },
                ].map((row) => (
                  <View key={row.label} style={styles.detailRow}>
                    <Text style={styles.detailLabel}>{row.label}</Text>
                    <Text
                      style={[
                        styles.detailValue,
                        row.color ? { color: row.color } : null,
                      ]}
                      numberOfLines={2}
                    >
                      {row.value}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </ScrollView>

          {/* Sticky Bottom Action Bar: DELETE ORDER + CLOSE (styled like PLACE ORDER) */}
          {selectedOrder && (
            <View style={[styles.detailActionBar, { paddingBottom: Math.max(insets.bottom + 12, 20) }]}>
              <TouchableOpacity
                style={styles.detailDeleteBtn}
                onPress={() => setDeleteConfirmOpen(true)}
                activeOpacity={0.82}
              >
                <Ionicons name="trash-outline" size={16} color="#FCA5A5" />
                <Text style={styles.detailDeleteText}>DELETE</Text>
              </TouchableOpacity>

              <PlaceOrderButton
                side="Buy"
                onPress={closeDetailsToReport}
                label="CLOSE"
                style={{ flex: 1 }}
              />
            </View>
          )}
        </View>
      </DrawerSlideModal>

      <DeleteOrderConfirmModal
        visible={visible && !!selectedOrder && deleteConfirmOpen}
        order={selectedOrder}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirmDelete={() => {
          if (selectedOrder?.id) {
            return handleDeleteOrder(selectedOrder.id);
          }
          return undefined;
        }}
      />
    </>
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
  orderBox: {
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
  topLeft: {
    flex: 1,
  },
  stockTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  exchangeLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#94A3B8',
    marginTop: 2,
  },
  topRight: {
    alignItems: 'flex-end',
  },
  actionLabel: {
    fontSize: 14.5,
    fontWeight: '800',
  },
  priceDeltaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  liveCmpText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  deltaText: {
    fontSize: 12,
    fontWeight: '700',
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
  metricStatusVal: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  statusSuccessText: {
    color: '#10B981',
  },
  statusPendingText: {
    color: '#FBBF24',
  },
  detailScroll: {
    flex: 1,
    backgroundColor: Colors.bgSecondary,
  },
  detailScrollContent: {
    flexGrow: 1,
  },
  detailFullBody: {
    flex: 1,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 24,
    backgroundColor: Colors.bgSecondary,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.14)',
  },
  detailLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    color: '#94A3B8',
  },
  detailValue: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#F8FAFC',
    textAlign: 'right',
    flexShrink: 1,
  },
  detailActionBar: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 12,
    backgroundColor: Colors.bgDark,
    borderTopWidth: 1,
    borderTopColor: Colors.cardBorder,
  },
  detailDeleteBtn: {
    flex: 1,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 12,
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
  },
  detailDeleteText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#FCA5A5',
    letterSpacing: 0.8,
  },
});
