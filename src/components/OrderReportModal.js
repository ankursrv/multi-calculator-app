import React, { useEffect, useState, useCallback } from 'react';
import {
  ActivityIndicator,
  Modal,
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

export default function OrderReportModal({ visible, onClose }) {
  const insets = useSafeAreaInsets();
  const { userScope } = useAuth();

  const [orders, setOrders] = useState([]);
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [syncing, setSyncing] = useState(false);

  const selectedOrder = orders.find((o) => o.id === selectedOrderId) || null;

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

  // Fresh live CMP fetch whenever an Order Details popup opens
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
    // Only re-trigger when user opens a different orderId
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, selectedOrderId, userScope]);

  const handleDeleteOrder = useCallback(
    async (orderId) => {
      const next = await deleteOrderReportEntry(userScope, orderId);
      setOrders(next);
      setSelectedOrderId(null);
    },
    [userScope]
  );

  return (
    <DrawerSlideModal visible={visible} onClose={onClose}>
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
            { paddingBottom: Math.max(insets.bottom + 24, 36) },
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

        {/* Order Details Modal — Live Price without "● LIVE", Separate Date & Time rows */}
        <Modal
          visible={!!selectedOrder}
          animationType="fade"
          transparent
          onRequestClose={() => setSelectedOrderId(null)}
        >
          <View style={styles.detailOverlay}>
            <View style={styles.detailCard}>
              <View style={styles.detailHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.detailTitle}>Order Details</Text>
                  <Text style={styles.detailSub}>
                    {selectedOrder?.symbol || 'N/A'} ({selectedOrder?.exchange || 'NSE'})
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setSelectedOrderId(null)}
                  style={styles.headerBtn}
                  hitSlop={HIT_SLOP}
                >
                  <Ionicons name="close" size={19} color="#CBD5E1" />
                </TouchableOpacity>
              </View>

              {selectedOrder && (
                <View style={styles.detailBody}>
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
                          ? '#F87171'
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
                      value:
                        (selectedOrder.triggerPrice ?? 0) > 0
                          ? formatINR(selectedOrder.triggerPrice)
                          : 'Not Set (Market)',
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

                  <View style={styles.detailActions}>
                    <TouchableOpacity
                      style={styles.detailDeleteBtn}
                      onPress={() => handleDeleteOrder(selectedOrder.id)}
                      activeOpacity={0.82}
                    >
                      <Ionicons name="trash-outline" size={16} color="#FCA5A5" />
                      <Text style={styles.detailDeleteText}>Delete Order</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.detailDoneBtn}
                      onPress={() => setSelectedOrderId(null)}
                      activeOpacity={0.82}
                    >
                      <Text style={styles.detailDoneText}>Close</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          </View>
        </Modal>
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
  detailOverlay: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.78)',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  detailCard: {
    backgroundColor: Colors.bgSecondary,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.35)',
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.cardBorder,
  },
  detailTitle: {
    fontSize: 16.5,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  detailSub: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#34D399',
    marginTop: 1,
  },
  detailBody: {
    gap: 10,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  detailLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#94A3B8',
  },
  detailValue: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#F8FAFC',
    textAlign: 'right',
    flexShrink: 1,
  },
  detailActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.cardBorder,
  },
  detailDeleteBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
  },
  detailDeleteText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#FCA5A5',
  },
  detailDoneBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#34D399',
  },
  detailDoneText: {
    fontSize: 12.5,
    fontWeight: '900',
    color: '#030712',
  },
});
