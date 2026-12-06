import React, { useCallback, useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../theme/colors';

const SHEET_HIDDEN_OFFSET = 420;

/**
 * Bottom-sheet confirmation popup for deleting a stock order from Order Details.
 * Slides up from bottom on open and slides down smoothly before closing.
 */
export default function DeleteOrderConfirmModal({
  visible,
  order,
  title = 'Delete Order?',
  confirmLabel = 'Delete Order',
  infoPrefix = 'If you delete this order,',
  infoSuffix = 'will be permanently removed from your',
  infoHighlight = 'Order Report',
  infoTail = 'page and cannot be recovered.',
  onCancel,
  onConfirmDelete,
}) {
  const insets = useSafeAreaInsets();
  const [rendered, setRendered] = useState(visible);
  const [deleting, setDeleting] = useState(false);
  const [backdropOpacity] = useState(() => new Animated.Value(visible ? 1 : 0));
  const [sheetTranslateY] = useState(
    () => new Animated.Value(visible ? 0 : SHEET_HIDDEN_OFFSET)
  );

  if (visible && !rendered) {
    setRendered(true);
  }

  useEffect(() => {
    let active = true;

    if (visible) {
      backdropOpacity.setValue(0);
      sheetTranslateY.setValue(SHEET_HIDDEN_OFFSET);
      Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: 220,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(sheetTranslateY, {
          toValue: 0,
          duration: 280,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
    } else if (rendered) {
      Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 0,
          duration: 190,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(sheetTranslateY, {
          toValue: SHEET_HIDDEN_OFFSET,
          duration: 220,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start(() => {
        if (active) {
          setRendered(false);
          setDeleting(false);
        }
      });
    }

    return () => {
      active = false;
    };
  }, [visible, rendered, backdropOpacity, sheetTranslateY]);

  const handleClose = useCallback(() => {
    if (deleting) return;
    if (typeof onCancel === 'function') onCancel();
  }, [deleting, onCancel]);

  const handleConfirm = useCallback(() => {
    if (deleting) return;
    setDeleting(true);
    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(sheetTranslateY, {
        toValue: SHEET_HIDDEN_OFFSET,
        duration: 210,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start(async () => {
      setRendered(false);
      if (typeof onConfirmDelete === 'function') {
        await onConfirmDelete();
      }
      setDeleting(false);
    });
  }, [deleting, backdropOpacity, sheetTranslateY, onConfirmDelete]);

  if (!rendered) return null;

  const symbol = order?.symbol || 'this stock';
  const exchange = order?.exchange || 'NSE';
  const actionLabel = order?.action || (order?.side === 'SELL' ? 'Sell' : 'Buy');
  const qty = order?.quantity ?? order?.qty ?? 0;

  return (
    <Modal
      visible={rendered}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <View style={styles.root}>
        <Animated.View style={[styles.backdrop, { opacity: backdropOpacity }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={handleClose} />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheet,
            {
              paddingBottom: Math.max(insets.bottom + 14, 22),
              transform: [{ translateY: sheetTranslateY }],
            },
          ]}
        >
          <View style={styles.dragHandle} />

          <View style={styles.iconCircle}>
            <Ionicons name="trash-outline" size={24} color="#FB7185" />
          </View>

          <Text style={styles.title}>{title}</Text>

          <View style={styles.stockPill}>
            <Text style={styles.stockPillText} numberOfLines={1}>
              {symbol} · {exchange} · {actionLabel} · Qty {qty}
            </Text>
          </View>

          <Text style={styles.infoText}>
            {infoPrefix} <Text style={styles.infoBold}>{symbol}</Text> {infoSuffix}{' '}
            <Text style={styles.infoBold}>{infoHighlight}</Text> {infoTail}
          </Text>

          <View style={styles.btnRow}>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={handleClose}
              disabled={deleting}
              activeOpacity={0.8}
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.confirmBtn, deleting && styles.confirmBtnDisabled]}
              onPress={handleConfirm}
              disabled={deleting}
              activeOpacity={0.85}
            >
              <Ionicons name="trash-outline" size={16} color="#FFFFFF" />
              <Text style={styles.confirmText}>
                {deleting ? 'Deleting...' : confirmLabel}
              </Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(3, 7, 18, 0.72)',
  },
  sheet: {
    backgroundColor: Colors.bgSecondary,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.32)',
    paddingHorizontal: 20,
    paddingTop: 10,
    alignItems: 'center',
  },
  dragHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(148, 163, 184, 0.35)',
    marginBottom: 16,
  },
  iconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: 'rgba(244, 63, 94, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: '#F8FAFC',
    textAlign: 'center',
    marginBottom: 8,
  },
  stockPill: {
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
    marginBottom: 12,
    maxWidth: '100%',
  },
  stockPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#6EE7B7',
  },
  infoText: {
    fontSize: 13,
    lineHeight: 19,
    color: '#94A3B8',
    textAlign: 'center',
    marginBottom: 20,
  },
  infoBold: {
    color: '#F8FAFC',
    fontWeight: '800',
  },
  btnRow: {
    flexDirection: 'row',
    gap: 10,
    alignSelf: 'stretch',
  },
  cancelBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    backgroundColor: 'rgba(30, 41, 59, 0.8)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#CBD5E1',
  },
  confirmBtn: {
    flex: 1.25,
    height: 46,
    borderRadius: 12,
    backgroundColor: '#E11D48',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  confirmBtnDisabled: {
    opacity: 0.65,
  },
  confirmText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
