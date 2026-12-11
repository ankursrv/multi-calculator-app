import React, { useCallback, useEffect, useState } from 'react';
import {
  AppState,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../theme/colors';
import { HIT_SLOP } from '../theme/touch';
import { useAuth } from '../context/AuthContext';
import { deleteExecutedCycle, deleteOrderReportEntry } from '../lib/paperTradingStorage';
import { fetchFastLiveQuote, LIVE_TICK_INTERVAL_MS } from '../lib/stockMarketApi';
import DeleteOrderConfirmModal from '../components/DeleteOrderConfirmModal';

export default function OrderDetailsScreen({ order, onBack }) {
  const insets = useSafeAreaInsets();
  const { userScope } = useAuth();
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [liveMarketPrice, setLiveMarketPrice] = useState(
    Number(order?.marketPrice ?? order?.placedPrice ?? 0) || 0
  );

  useEffect(() => {
    const sym = String(order?.symbol || '').trim();
    if (!sym || sym === 'N/A') return undefined;
    let alive = true;
    let timerId = null;

    const tick = async () => {
      if (!alive) return;
      if (AppState.currentState === 'active') {
        const q = await fetchFastLiveQuote(sym, order?.exchange || 'NSE', {
          mcId: order?.mcId || '',
        });
        if (!alive) return;
        if (q && !q.error && q.price > 0) {
          setLiveMarketPrice(q.price);
        }
      }
      if (alive) {
        timerId = setTimeout(tick, LIVE_TICK_INTERVAL_MS);
      }
    };

    tick();
    return () => {
      alive = false;
      if (timerId) clearTimeout(timerId);
    };
  }, [order?.symbol, order?.exchange, order?.mcId]);

  const isFullyExecuted = order?.status === 'Fully Executed' && Array.isArray(order?.sourceMatches);
  const isSuccessful =
    isFullyExecuted ||
    order?.status === 'Successful' ||
    order?.outcome === 'GOAL_ACHIEVED_T1' ||
    order?.outcome === 'GOAL_ACHIEVED_T2' ||
    order?.outcome === 'MANUAL_PROFIT';

  const actionLabel = isFullyExecuted
    ? 'Fully Executed'
    : order.action || (order.side === 'SELL' ? 'Sell' : 'Buy');
  const isSell = !isFullyExecuted && actionLabel === 'Sell';
  const ordQty = order.quantity ?? order.qty ?? 0;
  const exeQty = isSuccessful ? ordQty : 0;
  const ordPrice =
    (liveMarketPrice > 0 ? liveMarketPrice : null) ??
    order.marketPrice ??
    order.placedPrice ??
    order.entryPrice ??
    0;
  const exePrice = isSuccessful
    ? order.executionPrice > 0
      ? order.executionPrice
      : ordPrice
    : 0;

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

  const handleDeleteOrder = useCallback(async () => {
    if (!order?.id) return;
    if (isFullyExecuted) {
      await deleteExecutedCycle(userScope, order);
    } else {
      await deleteOrderReportEntry(userScope, order.id);
    }
    setDeleteConfirmOpen(false);
    onBack();
  }, [userScope, order, isFullyExecuted, onBack]);

  const rows = isFullyExecuted
    ? [
        {
          label: 'Status',
          value: 'Fully Executed',
          color: '#10B981',
        },
        {
          label: 'Trade Cycle',
          value: order.firstAction === 'Sell' ? 'Sell → Buy' : 'Buy → Sell',
          color: '#38BDF8',
        },
        {
          label: 'Exchange',
          value: order.exchange || 'NSE',
        },
        {
          label: 'Stock',
          value: `${order.symbol || 'N/A'} — ${order.stockName || '--'}`,
        },
        {
          label: 'Quantity',
          value: `${exeQty} / ${ordQty}`,
        },
        {
          label: 'Buy Price (₹)',
          value: formatINR(order.buyPrice ?? 0),
          color: '#34D399',
        },
        {
          label: 'Sell Price (₹)',
          value: formatINR(order.sellPrice ?? 0),
          color: '#FB7185',
        },
        {
          label: 'Realized P&L',
          value: `${(order.pnl ?? 0) >= 0 ? '+' : '-'}${formatINR(Math.abs(order.pnl ?? 0))} (${(order.pnlPct ?? 0) >= 0 ? '+' : ''}${(order.pnlPct ?? 0).toFixed(2)}%)`,
          color: order.isProfit ? '#10B981' : '#EF4444',
        },
        {
          label: 'Buy Date & Time',
          value: `${formatDateOnly(order.buyTime)} · ${formatTimeOnly(order.buyTime)}`,
        },
        {
          label: 'Sell Date & Time',
          value: `${formatDateOnly(order.sellTime)} · ${formatTimeOnly(order.sellTime)}`,
        },
      ]
    : [
        {
          label: 'Status',
          value: isSuccessful ? 'Successful' : 'Pending',
          color: isSuccessful ? '#10B981' : '#38BDF8',
        },
        {
          label: 'Exchange',
          value: order.exchange || 'NSE',
        },
        {
          label: 'Stock',
          value: `${order.symbol || 'N/A'} — ${order.stockName || '--'}`,
        },
        {
          label: 'Action',
          value: actionLabel,
          color: isSell ? '#F87171' : '#34D399',
        },
        {
          label: 'Quantity',
          value: `${exeQty} / ${ordQty}`,
        },
        {
          label: 'Price (₹)',
          value: formatINR(ordPrice),
        },
        {
          label: 'Executed Price (₹)',
          value: formatINR(exePrice),
        },
        {
          label: 'Trigger Price',
          value: formatINR(
            (order.triggerPrice ?? 0) > 0
              ? order.triggerPrice
              : (order.executionPrice ?? 0) > 0
              ? order.executionPrice
              : ordPrice
          ),
        },
        {
          label: 'Date',
          value: formatDateOnly(order.createdAt || order.openedAt),
        },
        {
          label: 'Time',
          value: formatTimeOnly(order.createdAt || order.openedAt),
        },
      ];

  return (
    <SafeAreaView style={styles.root} edges={['top', 'left', 'right']}>
      {/* Header */}
      <LinearGradient
        colors={['#0B1220', '#0B1F1A', '#05261B']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0.9 }}
        style={styles.header}
      >
        <TouchableOpacity
          onPress={onBack}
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
            {order?.symbol || 'N/A'} ({order?.exchange || 'NSE'})
          </Text>
        </View>
      </LinearGradient>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.card}>
          {rows.map((row) => (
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

          <View style={styles.divider} />
        </View>
      </ScrollView>

      {/* Sticky Bottom Action Bar — both buttons equal width */}
      <View style={[styles.actionBar, { paddingBottom: Math.max(insets.bottom + 12, 20) }]}>
        <TouchableOpacity
          style={styles.deleteBtn}
          onPress={() => setDeleteConfirmOpen(true)}
          activeOpacity={0.8}
        >
          <Ionicons name="trash-outline" size={16} color="#FCA5A5" />
          <Text style={styles.deleteText}>Delete Order</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.closeBtn}
          onPress={onBack}
          activeOpacity={0.85}
        >
          <Text style={styles.closeText}>Close</Text>
        </TouchableOpacity>
      </View>

      <DeleteOrderConfirmModal
        visible={deleteConfirmOpen}
        order={order}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirmDelete={handleDeleteOrder}
      />
    </SafeAreaView>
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
    paddingTop: 16,
    paddingBottom: 20,
  },
  card: {
    backgroundColor: Colors.bgSecondary,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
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
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(148, 163, 184, 0.22)',
    marginVertical: 10,
  },
  // Sticky bottom action bar — both buttons equal width (flex: 1)
  actionBar: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 10,
    backgroundColor: Colors.bgDark,
    borderTopWidth: 1,
    borderTopColor: Colors.cardBorder,
  },
  deleteBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: 'rgba(30, 41, 59, 0.72)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  deleteText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#94A3B8',
    letterSpacing: 0.6,
  },
  closeBtn: {
    flex: 1,
    backgroundColor: '#10B981',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#030712',
    letterSpacing: 0.6,
  },
});
