import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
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
import TradingBottomNav from './TradingBottomNav';
import { useAuth } from '../context/AuthContext';
import { fetchStockQuoteAndHistory } from '../lib/stockMarketApi';
import {
  calcOrderLiveMetrics,
  deleteOrderReportEntry,
  getAvailableHoldingQty,
  isOrderSuccessful,
  loadOrderReport,
  saveOrderReport,
  syncPendingOrdersWithMarket,
  updatePendingOrderTrigger,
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
  const [modifyOrder, setModifyOrder] = useState(null);
  const [modifyQtyVal, setModifyQtyVal] = useState('');
  const [modifyTriggerVal, setModifyTriggerVal] = useState('');
  const [modifyErrors, setModifyErrors] = useState({});
  const [savingTrigger, setSavingTrigger] = useState(false);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);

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

  const openModifyTrigger = useCallback((ord) => {
    setModifyOrder(ord);
    setModifyQtyVal(String(ord?.quantity ?? ord?.qty ?? ''));
    setModifyTriggerVal(
      (ord?.triggerPrice ?? 0) > 0
        ? String(ord.triggerPrice)
        : (ord?.marketPrice ?? ord?.placedPrice ?? 0) > 0
        ? String(ord.marketPrice ?? ord.placedPrice)
        : ''
    );
    setModifyErrors({});
  }, []);

  const closeModifyTrigger = useCallback(() => {
    if (savingTrigger) return;
    setModifyOrder(null);
    setModifyQtyVal('');
    setModifyTriggerVal('');
    setModifyErrors({});
  }, [savingTrigger]);

  const handleSaveModifyTrigger = useCallback(async () => {
    if (!modifyOrder) return;
    const nextErrors = {};

    const trimmedQty = modifyQtyVal.trim();
    const parsedQty = Math.floor(Number(trimmedQty));
    const isSellOrder =
      (modifyOrder.action || (modifyOrder.side === 'SELL' ? 'Sell' : 'Buy')) === 'Sell';

    if (!trimmedQty || !Number.isFinite(parsedQty) || parsedQty <= 0) {
      nextErrors.quantity = 'Enter valid quantity';
    } else if (isSellOrder) {
      const held = getAvailableHoldingQty(
        orders,
        modifyOrder.symbol,
        modifyOrder.exchange || 'NSE'
      );
      if (held <= 0) {
        nextErrors.quantity = 'No held shares to sell';
      } else if (parsedQty > held) {
        nextErrors.quantity = `Only ${held} shares held`;
      }
    }

    const trimmedTrigger = modifyTriggerVal.trim();
    const parsedTrigger = Number(trimmedTrigger);
    const liveCmp = Number(modifyOrder.marketPrice ?? modifyOrder.placedPrice ?? 0);

    if (!trimmedTrigger || !Number.isFinite(parsedTrigger) || parsedTrigger <= 0) {
      nextErrors.triggerPrice = 'Enter valid trigger price';
    } else if (
      isSellOrder &&
      Number.isFinite(liveCmp) &&
      liveCmp > 0 &&
      parsedTrigger < liveCmp
    ) {
      nextErrors.triggerPrice = 'Must be >= Market Price';
    }

    if (Object.keys(nextErrors).length > 0) {
      setModifyErrors(nextErrors);
      return;
    }

    setSavingTrigger(true);
    const updated = await updatePendingOrderTrigger(userScope, modifyOrder.id, {
      quantity: parsedQty,
      triggerPrice: parsedTrigger,
    });
    setOrders(updated);
    setSavingTrigger(false);
    setModifyOrder(null);
    setModifyQtyVal('');
    setModifyTriggerVal('');
    setModifyErrors({});
  }, [modifyOrder, modifyQtyVal, modifyTriggerVal, orders, userScope]);

  const requestCancelPendingOrder = useCallback((ord) => {
    setCancelTarget(ord);
    setCancelConfirmOpen(true);
  }, []);

  const handleConfirmCancelOrder = useCallback(async () => {
    if (!cancelTarget) return;
    const next = await deleteOrderReportEntry(userScope, cancelTarget.id);
    setOrders(next);
    setCancelConfirmOpen(false);
    setCancelTarget(null);
  }, [cancelTarget, userScope]);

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

                  {!isRejected ? (
                    <View style={styles.cardActionRow}>
                      <TouchableOpacity
                        style={styles.modifyBtn}
                        onPress={() => openModifyTrigger(ord)}
                        activeOpacity={0.8}
                      >
                        <Ionicons name="create-outline" size={14} color="#38BDF8" />
                        <Text style={styles.modifyBtnText}>Modify Order</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={styles.cancelOrderBtn}
                        onPress={() => requestCancelPendingOrder(ord)}
                        activeOpacity={0.8}
                      >
                        <Ionicons name="close-circle-outline" size={14} color="#FB7185" />
                        <Text style={styles.cancelOrderBtnText}>Cancel Order</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </View>
              );
            })
          )}
        </ScrollView>

        {onSelectTab ? (
          <TradingBottomNav activeTab="holdings" onSelectTab={onSelectTab} />
        ) : null}
      </View>

      {/* Modify Pending Qty & Trigger Price Modal (2-Column Grid) */}
      <Modal
        visible={Boolean(modifyOrder)}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={closeModifyTrigger}
      >
        <KeyboardAvoidingView style={styles.modifyOverlay} behavior="padding">
          <Pressable style={StyleSheet.absoluteFill} onPress={closeModifyTrigger} />
          <View style={styles.modifyCard}>
            <View style={styles.modifyHeaderRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modifyTitle}>Modify Order</Text>
                <Text style={styles.modifySub} numberOfLines={1}>
                  {modifyOrder?.symbol} · {modifyOrder?.action || 'Buy'} · CMP ₹{formatPricePlain(modifyOrder?.marketPrice ?? modifyOrder?.placedPrice ?? 0)}
                </Text>
              </View>
              <TouchableOpacity onPress={closeModifyTrigger} hitSlop={HIT_SLOP}>
                <Ionicons name="close" size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <View style={styles.modifyGrid}>
              <View style={styles.modifyGridCell}>
                <Text style={styles.modifyInputLabel}>Quantity</Text>
                <View
                  style={[
                    styles.modifyUnderlineWrap,
                    Boolean(modifyErrors.quantity) && styles.modifyUnderlineError,
                  ]}
                >
                  <TextInput
                    style={styles.modifyInput}
                    keyboardType="numeric"
                    value={modifyQtyVal}
                    onChangeText={(val) => {
                      setModifyQtyVal(val);
                      if (modifyErrors.quantity) {
                        setModifyErrors((prev) => ({ ...prev, quantity: '' }));
                      }
                    }}
                    placeholder="0"
                    placeholderTextColor={Colors.placeholderHint}
                  />
                </View>
                {modifyErrors.quantity ? (
                  <Text style={styles.modifyErrorText}>{modifyErrors.quantity}</Text>
                ) : null}
              </View>

              <View style={styles.modifyGridCell}>
                <Text style={styles.modifyInputLabel}>Trigger Price (₹)</Text>
                <View
                  style={[
                    styles.modifyUnderlineWrap,
                    Boolean(modifyErrors.triggerPrice) && styles.modifyUnderlineError,
                  ]}
                >
                  <TextInput
                    style={styles.modifyInput}
                    keyboardType="numeric"
                    value={modifyTriggerVal}
                    onChangeText={(val) => {
                      setModifyTriggerVal(val);
                      if (modifyErrors.triggerPrice) {
                        setModifyErrors((prev) => ({ ...prev, triggerPrice: '' }));
                      }
                    }}
                    placeholder="0.00"
                    placeholderTextColor={Colors.placeholderHint}
                    autoFocus
                  />
                </View>
                {modifyErrors.triggerPrice ? (
                  <Text style={styles.modifyErrorText}>{modifyErrors.triggerPrice}</Text>
                ) : null}
              </View>
            </View>

            <Text style={styles.modifyHintText}>
              {(modifyOrder?.action || (modifyOrder?.side === 'SELL' ? 'Sell' : 'Buy')) === 'Sell'
                ? 'Set Trigger equal to Market Price to execute immediately, or higher to stay pending.'
                : 'Set Trigger equal to Market Price to execute immediately, or lower/higher to stay pending.'}
            </Text>

            <View style={styles.modifyBtnRow}>
              <TouchableOpacity
                style={styles.modifySecondaryBtn}
                onPress={closeModifyTrigger}
                disabled={savingTrigger}
                activeOpacity={0.8}
              >
                <Text style={styles.modifySecondaryText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modifyPrimaryBtn, savingTrigger && { opacity: 0.6 }]}
                onPress={handleSaveModifyTrigger}
                disabled={savingTrigger}
                activeOpacity={0.85}
              >
                <Text style={styles.modifyPrimaryText}>
                  {savingTrigger ? 'Updating...' : 'Update Order'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <DeleteOrderConfirmModal
        visible={cancelConfirmOpen}
        order={cancelTarget}
        title="Cancel Pending Order?"
        confirmLabel="Cancel Order"
        infoPrefix="If you cancel this pending order,"
        infoSuffix="will be removed from"
        infoHighlight="Holdings"
        infoTail="and will not be executed."
        onCancel={() => {
          setCancelConfirmOpen(false);
          setCancelTarget(null);
        }}
        onConfirmDelete={handleConfirmCancelOrder}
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
  cardActionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.2)',
  },
  modifyBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 9,
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.3)',
  },
  modifyBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#38BDF8',
  },
  cancelOrderBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 9,
    backgroundColor: 'rgba(244, 63, 94, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.3)',
  },
  cancelOrderBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FB7185',
  },
  modifyOverlay: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.76)',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  modifyCard: {
    backgroundColor: Colors.bgSecondary,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 18,
  },
  modifyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 16,
  },
  modifyGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 14,
  },
  modifyGridCell: {
    flex: 1,
  },
  modifyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  modifySub: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#94A3B8',
    marginTop: 2,
  },
  modifyInputLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#94A3B8',
    marginBottom: 4,
  },
  modifyUnderlineWrap: {
    borderBottomWidth: 1.5,
    borderBottomColor: Colors.cardBorder,
    paddingVertical: 6,
  },
  modifyUnderlineError: {
    borderBottomColor: '#FB7185',
  },
  modifyInput: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    paddingVertical: 2,
  },
  modifyErrorText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#FB7185',
    marginTop: 5,
  },
  modifyHintText: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 6,
    lineHeight: 16,
  },
  modifyBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  modifySecondaryBtn: {
    flex: 1,
    height: 42,
    borderRadius: 10,
    backgroundColor: 'rgba(30, 41, 59, 0.72)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modifySecondaryText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#94A3B8',
  },
  modifyPrimaryBtn: {
    flex: 1.3,
    height: 42,
    borderRadius: 10,
    backgroundColor: '#0EA5E9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modifyPrimaryText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
