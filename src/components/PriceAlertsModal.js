import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  AppState,
  KeyboardAvoidingView,
  Modal,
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
import {
  fetchFastLiveQuote,
  LIVE_TICK_INTERVAL_MS,
  searchIndianStocks,
} from '../lib/stockMarketApi';
import {
  ALERT_DELIVERY_MODES,
  ALERT_SOUND_OPTIONS,
  ALERT_VIBRATION_OPTIONS,
  DEFAULT_ALERT_PREFS,
} from '../lib/priceAlertsStorage';

function formatPrice(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return '0.00';
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function getSoundLabel(id) {
  return ALERT_SOUND_OPTIONS.find((o) => o.id === id)?.label || 'Mobile Default';
}

function getModeLabel(id) {
  return ALERT_DELIVERY_MODES.find((o) => o.id === id)?.label || 'Ring + Vibrate';
}

export default function PriceAlertsModal({
  visible,
  initialStock = null,
  alerts = [],
  prefs = DEFAULT_ALERT_PREFS,
  onClose,
  onCreateAlert,
  onDeleteAlert,
  onReactivateAlert,
  onTestFeedback,
}) {
  const insets = useSafeAreaInsets();

  const [stockQuery, setStockQuery] = useState('');
  const [selectedStock, setSelectedStock] = useState(null);
  const [suggestions, setSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [searching, setSearching] = useState(false);

  const [livePrice, setLivePrice] = useState(0);
  const [loadingPrice, setLoadingPrice] = useState(false);

  const [condition, setCondition] = useState('ABOVE');
  const [targetPrice, setTargetPrice] = useState('');
  const [deliveryMode, setDeliveryMode] = useState(prefs.deliveryMode || 'ring_vibrate');
  const [deliveryModeOpen, setDeliveryModeOpen] = useState(false);
  const [deliveryModeLayerActive, setDeliveryModeLayerActive] = useState(false);
  const [deliveryModeAnimation] = useState(() => new Animated.Value(0));
  const [soundOption, setSoundOption] = useState(prefs.soundOption || 'default');
  const [soundOptionOpen, setSoundOptionOpen] = useState(false);
  const [soundOptionLayerActive, setSoundOptionLayerActive] = useState(false);
  const [soundOptionAnimation] = useState(() => new Animated.Value(0));
  const [vibrationPattern, setVibrationPattern] = useState(
    prefs.vibrationPattern || 'default'
  );
  const [repeat, setRepeat] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const [appliedNonce, setAppliedNonce] = useState(0);

  // Sync prefilled stock & saved preferences when modal opens
  if (visible && initialStock?.nonce && initialStock.nonce !== appliedNonce) {
    setAppliedNonce(initialStock.nonce);
    const sym = String(initialStock.symbol || '').trim().toUpperCase();
    setStockQuery(sym);
    setSelectedStock(
      sym
        ? {
            symbol: sym,
            name: initialStock.stockName || sym,
            mcId: initialStock.mcId || '',
            detectedExchange: initialStock.exchange === 'BSE' ? 'BSE' : 'NSE',
          }
        : null
    );
    const cmp = Number(initialStock.marketPrice) || 0;
    setLivePrice(cmp);
    setTargetPrice(cmp > 0 ? String(cmp) : '');
    setCondition('ABOVE');
    setDeliveryMode(prefs.deliveryMode || 'ring_vibrate');
    setSoundOption(prefs.soundOption || 'default');
    setVibrationPattern(prefs.vibrationPattern || 'default');
    setShowSuggestions(false);
    setSuggestions([]);
    setErrors({});
  }

  useEffect(() => {
    if (!visible) return undefined;
    const trimmed = stockQuery.trim();
    if (!trimmed || (selectedStock && trimmed.toUpperCase() === selectedStock.symbol)) {
      return undefined;
    }

    let alive = true;
    const timer = setTimeout(async () => {
      setSearching(true);
      const isBseCode = /^\d{6}$/.test(trimmed);
      const list = await searchIndianStocks(trimmed, isBseCode ? 'BSE' : 'NSE');
      if (!alive) return;
      const enriched = list.slice(0, 6).map((item) => ({
        ...item,
        detectedExchange: isBseCode || item.bseCode === trimmed ? 'BSE' : 'NSE',
      }));
      setSuggestions(enriched);
      setShowSuggestions(true);
      setSearching(false);
    }, 200);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [stockQuery, selectedStock, visible]);

  const handlePickStock = useCallback(async (item) => {
    setSelectedStock(item);
    setStockQuery(item.symbol);
    setShowSuggestions(false);
    setSuggestions([]);
    setErrors((prev) => ({ ...prev, stock: '' }));

    setLoadingPrice(true);
    try {
      const q = await fetchFastLiveQuote(
        item.symbol,
        item.detectedExchange || 'NSE',
        { mcId: item.mcId || '' }
      );
      if (q && !q.error && q.price > 0) {
        setLivePrice(q.price);
        setTargetPrice(String(q.price));
      }
    } catch (_e) {
      // ignore quote error
    }
    setLoadingPrice(false);
  }, []);

  // Sub-second live CMP update while Price Alerts modal is open
  useEffect(() => {
    const activeSym = selectedStock?.symbol;
    if (!visible || !activeSym) return undefined;
    let alive = true;
    let timerId = null;

    const tick = async () => {
      if (!alive) return;
      if (AppState.currentState === 'active') {
        const q = await fetchFastLiveQuote(
          activeSym,
          selectedStock?.detectedExchange || 'NSE',
          { mcId: selectedStock?.mcId || '' }
        );
        if (!alive) return;
        if (q && !q.error && q.price > 0) {
          setLivePrice(q.price);
        }
      }
      if (alive) {
        timerId = setTimeout(tick, LIVE_TICK_INTERVAL_MS);
      }
    };

    timerId = setTimeout(tick, LIVE_TICK_INTERVAL_MS);
    return () => {
      alive = false;
      if (timerId) clearTimeout(timerId);
    };
  }, [visible, selectedStock]);

  const hasRing = deliveryMode === 'ring_vibrate' || deliveryMode === 'ring';
  const hasVibrate = deliveryMode === 'ring_vibrate' || deliveryMode === 'vibrate';

  const handleSaveAlert = useCallback(async () => {
    const rawSym = selectedStock?.symbol || stockQuery.trim().toUpperCase();
    const cleanSym = String(rawSym || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9&-]/g, '');

    const nextErr = {};
    if (!cleanSym) {
      nextErr.stock = 'Select or enter a stock symbol';
    }
    const parsedTarget = Number(targetPrice);
    if (!targetPrice.trim() || !Number.isFinite(parsedTarget) || parsedTarget <= 0) {
      nextErr.targetPrice = 'Enter valid target price';
    }

    if (Object.keys(nextErr).length > 0) {
      setErrors(nextErr);
      return;
    }

    setSaving(true);
    await onCreateAlert?.({
      symbol: cleanSym,
      stockName: selectedStock?.name || cleanSym,
      exchange: selectedStock?.detectedExchange || 'NSE',
      mcId: selectedStock?.mcId || '',
      condition,
      targetPrice: parsedTarget,
      createdPrice: livePrice,
      deliveryMode,
      soundOption,
      vibrationPattern,
      repeat,
    });
    setSaving(false);
    setTargetPrice('');
    setErrors({});
  }, [
    selectedStock,
    stockQuery,
    targetPrice,
    condition,
    livePrice,
    deliveryMode,
    soundOption,
    vibrationPattern,
    repeat,
    onCreateAlert,
  ]);

  const sortedAlerts = useMemo(
    () =>
      [...alerts].sort((a, b) => {
        if (a.status === b.status) return (b.createdAt || 0) - (a.createdAt || 0);
        return a.status === 'active' ? -1 : 1;
      }),
    [alerts]
  );

  const activeCount = useMemo(
    () => alerts.filter((a) => a.status === 'active').length,
    [alerts]
  );

  useEffect(() => {
    const animation = Animated.timing(deliveryModeAnimation, {
      toValue: deliveryModeOpen ? 1 : 0,
      duration: deliveryModeOpen ? 180 : 280,
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished && !deliveryModeOpen) setDeliveryModeLayerActive(false);
    });
    return () => animation.stop();
  }, [deliveryModeAnimation, deliveryModeOpen]);

  useEffect(() => {
    const animation = Animated.timing(soundOptionAnimation, {
      toValue: soundOptionOpen ? 1 : 0,
      duration: soundOptionOpen ? 180 : 280,
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished && !soundOptionOpen) setSoundOptionLayerActive(false);
    });
    return () => animation.stop();
  }, [soundOptionAnimation, soundOptionOpen]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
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
              Price Alerts
            </Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              Ring, Vibrate &amp; Custom Target Notifications
            </Text>
          </View>

          <View style={styles.headerBellWrap}>
            <Ionicons name="notifications-outline" size={22} color="#34D399" />
            <View style={styles.headerBellCount}>
              <Text style={styles.headerBellCountText}>
                {activeCount > 99 ? '99+' : activeCount}
              </Text>
            </View>
          </View>
        </LinearGradient>

        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
          <ScrollView
            style={styles.scroll}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              styles.scrollContent,
              { paddingBottom: Math.max(insets.bottom + 24, 36) },
            ]}
            showsVerticalScrollIndicator={false}
          >
            {/* Create Alert Card */}
            <View style={styles.formCard}>
              <Text style={styles.cardHeading}>Set New Price Alert</Text>

              {/* Stock Field */}
              <Text style={styles.fieldLabel}>Stock</Text>
              <View
                style={[
                  styles.underlineWrap,
                  Boolean(errors.stock) && styles.underlineError,
                ]}
              >
                <View style={styles.rowCenter}>
                  <Ionicons
                    name="search"
                    size={15}
                    color="#94A3B8"
                    style={{ marginRight: 8 }}
                  />
                  <TextInput
                    style={styles.textInput}
                    value={stockQuery}
                    onChangeText={(val) => {
                      setStockQuery(val);
                      setSelectedStock(null);
                      setLivePrice(0);
                      if (errors.stock) setErrors((p) => ({ ...p, stock: '' }));
                      if (!val.trim()) {
                        setShowSuggestions(false);
                        setSuggestions([]);
                      }
                    }}
                    placeholder="Search stock (e.g. RELIANCE, TCS)"
                    placeholderTextColor={Colors.placeholderHint}
                    autoCapitalize="characters"
                  />
                  {searching || loadingPrice ? (
                    <ActivityIndicator size="small" color="#34D399" />
                  ) : stockQuery.length > 0 ? (
                    <TouchableOpacity
                      onPress={() => {
                        setStockQuery('');
                        setSelectedStock(null);
                        setLivePrice(0);
                        setShowSuggestions(false);
                      }}
                      hitSlop={HIT_SLOP}
                    >
                      <Ionicons name="close-circle" size={17} color="#64748B" />
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
              {errors.stock ? <Text style={styles.errText}>{errors.stock}</Text> : null}

              {livePrice > 0 ? (
                <Text style={styles.cmpHint}>
                  Live CMP: <Text style={styles.cmpHintBold}>₹{formatPrice(livePrice)}</Text>
                </Text>
              ) : null}

              {showSuggestions && suggestions.length > 0 ? (
                <View style={styles.suggestionsBox}>
                  {suggestions.map((item, idx) => (
                    <TouchableOpacity
                      key={`${item.symbol}_${idx}`}
                      style={styles.suggestionRow}
                      onPress={() => handlePickStock(item)}
                      activeOpacity={0.8}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.suggSym}>{item.symbol}</Text>
                        <Text style={styles.suggName} numberOfLines={1}>
                          {item.name}
                        </Text>
                      </View>
                      <Text style={styles.suggEx}>{item.detectedExchange || 'NSE'}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}

              {/* Condition + Target Price Grid */}
              <View style={styles.grid2}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Alert When Price Is</Text>
                  <View style={styles.condRow}>
                    <TouchableOpacity
                      style={[
                        styles.condChip,
                        condition === 'ABOVE' && styles.condChipAbove,
                      ]}
                      onPress={() => setCondition('ABOVE')}
                      activeOpacity={0.8}
                    >
                      <Ionicons
                        name="trending-up"
                        size={13}
                        color={condition === 'ABOVE' ? '#34D399' : '#94A3B8'}
                      />
                      <Text
                        style={[
                          styles.condText,
                          condition === 'ABOVE' && { color: '#6EE7B7' },
                        ]}
                      >
                        Above (≥)
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.condChip,
                        condition === 'BELOW' && styles.condChipBelow,
                      ]}
                      onPress={() => setCondition('BELOW')}
                      activeOpacity={0.8}
                    >
                      <Ionicons
                        name="trending-down"
                        size={13}
                        color={condition === 'BELOW' ? '#FB7185' : '#94A3B8'}
                      />
                      <Text
                        style={[
                          styles.condText,
                          condition === 'BELOW' && { color: '#FDA4AF' },
                        ]}
                      >
                        Below (≤)
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                <View style={{ flex: 0.9 }}>
                  <Text style={styles.fieldLabel}>Target Price (₹)</Text>
                  <View
                    style={[
                      styles.underlineWrap,
                      Boolean(errors.targetPrice) && styles.underlineError,
                    ]}
                  >
                    <TextInput
                      style={styles.textInput}
                      keyboardType="numeric"
                      value={targetPrice}
                      onChangeText={(v) => {
                        setTargetPrice(v);
                        if (errors.targetPrice) {
                          setErrors((p) => ({ ...p, targetPrice: '' }));
                        }
                      }}
                      placeholder="0.00"
                      placeholderTextColor={Colors.placeholderHint}
                    />
                  </View>
                  {errors.targetPrice ? (
                    <Text style={styles.errText}>{errors.targetPrice}</Text>
                  ) : null}
                </View>
              </View>

              {/* Notification & Ring / Vibrate Customization */}
              <View
                style={[
                  styles.dropdownRow,
                  deliveryModeLayerActive && styles.dropdownRowOpen,
                ]}
              >
                <Text style={styles.dropdownLabel}>Notification Mode</Text>
                <View
                  style={[
                    styles.dropdownWrap,
                    deliveryModeLayerActive && styles.dropdownWrapOpen,
                  ]}
                >
                  <TouchableOpacity
                    style={styles.dropdownTrigger}
                    onPress={() => {
                      setDeliveryModeLayerActive(true);
                      setDeliveryModeOpen((open) => !open);
                      setSoundOptionOpen(false);
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.dropdownValue} numberOfLines={1}>
                      {getModeLabel(deliveryMode)}
                    </Text>
                    <Ionicons
                      name={deliveryModeOpen ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color="#94A3B8"
                    />
                  </TouchableOpacity>
                  <Animated.View
                    pointerEvents={deliveryModeOpen ? 'auto' : 'none'}
                    style={[
                      styles.dropdownOptions,
                      {
                        opacity: deliveryModeAnimation,
                        zIndex: deliveryModeLayerActive ? 50 : -1,
                        elevation: deliveryModeLayerActive ? 30 : 0,
                        transform: [
                          {
                            translateY: deliveryModeAnimation.interpolate({
                              inputRange: [0, 1],
                              outputRange: [-5, 0],
                            }),
                          },
                        ],
                      },
                    ]}
                  >
                      {ALERT_DELIVERY_MODES.map((mode) => {
                        const active = deliveryMode === mode.id;
                        return (
                          <TouchableOpacity
                            key={mode.id}
                            style={[styles.dropdownOption, active && styles.dropdownOptionActive]}
                            onPress={() => {
                              setDeliveryMode(mode.id);
                              setDeliveryModeOpen(false);
                            }}
                            activeOpacity={0.8}
                          >
                            <Text style={[styles.dropdownOptionText, active && styles.dropdownOptionTextActive]}>
                              {mode.label}
                            </Text>
                            {active ? <Ionicons name="checkmark" size={16} color="#34D399" /> : null}
                          </TouchableOpacity>
                        );
                      })}
                  </Animated.View>
                </View>
              </View>

              {hasRing ? (
                <>
                  <View
                    style={[
                      styles.dropdownRow,
                      soundOptionLayerActive && styles.dropdownRowOpen,
                    ]}
                  >
                    <Text style={styles.dropdownLabel}>Ringtone / Alert Sound</Text>
                    <View
                      style={[
                        styles.dropdownWrap,
                        soundOptionLayerActive && styles.dropdownWrapOpen,
                      ]}
                    >
                      <TouchableOpacity
                        style={styles.dropdownTrigger}
                        onPress={() => {
                          setSoundOptionLayerActive(true);
                          setSoundOptionOpen((open) => !open);
                          setDeliveryModeOpen(false);
                        }}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.dropdownValue} numberOfLines={1}>
                          {getSoundLabel(soundOption)}
                        </Text>
                        <Ionicons
                          name={soundOptionOpen ? 'chevron-up' : 'chevron-down'}
                          size={16}
                          color="#94A3B8"
                        />
                      </TouchableOpacity>
                      <Animated.View
                        pointerEvents={soundOptionOpen ? 'auto' : 'none'}
                        style={[
                          styles.dropdownOptions,
                          {
                            opacity: soundOptionAnimation,
                            zIndex: soundOptionLayerActive ? 50 : -1,
                            elevation: soundOptionLayerActive ? 30 : 0,
                            transform: [
                              {
                                translateY: soundOptionAnimation.interpolate({
                                  inputRange: [0, 1],
                                  outputRange: [-5, 0],
                                }),
                              },
                            ],
                          },
                        ]}
                      >
                          {ALERT_SOUND_OPTIONS.map((sound) => {
                            const active = soundOption === sound.id;
                            return (
                              <TouchableOpacity
                                key={sound.id}
                                style={[styles.dropdownOption, active && styles.dropdownOptionActive]}
                                onPress={() => {
                                  setSoundOption(sound.id);
                                  setSoundOptionOpen(false);
                                }}
                                activeOpacity={0.8}
                              >
                                <Text style={[styles.dropdownOptionText, active && styles.dropdownOptionTextActive]}>
                                  {sound.label}
                                </Text>
                                {active ? <Ionicons name="checkmark" size={16} color="#34D399" /> : null}
                              </TouchableOpacity>
                            );
                          })}
                      </Animated.View>
                    </View>
                  </View>
                </>
              ) : null}

              {hasVibrate ? (
                <>
                  <Text style={[styles.fieldLabel, { marginTop: 12 }]}>
                    Vibration Pattern
                  </Text>
                  <View style={styles.chipsWrap}>
                    {ALERT_VIBRATION_OPTIONS.map((v) => {
                      const active = vibrationPattern === v.id;
                      return (
                        <TouchableOpacity
                          key={v.id}
                          style={[styles.optChip, active && styles.optChipActive]}
                          onPress={() => setVibrationPattern(v.id)}
                          activeOpacity={0.8}
                        >
                          <Text style={[styles.optText, active && styles.optTextActive]}>
                            {v.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              ) : null}

              <View style={styles.prefBottomRow}>
                <TouchableOpacity
                  style={styles.repeatRow}
                  onPress={() => setRepeat((p) => !p)}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name={repeat ? 'checkbox' : 'square-outline'}
                    size={18}
                    color={repeat ? '#34D399' : '#64748B'}
                  />
                  <Text style={styles.repeatText}>Repeat every hit</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.testBtn}
                  onPress={() =>
                    onTestFeedback?.({
                      deliveryMode,
                      soundOption,
                      vibrationPattern,
                    })
                  }
                  activeOpacity={0.8}
                >
                  <Ionicons name="volume-high-outline" size={14} color="#7DD3FC" />
                  <Text style={styles.testBtnText}>Test Alert</Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={[styles.saveBtn, saving && { opacity: 0.65 }]}
                onPress={handleSaveAlert}
                disabled={saving}
                activeOpacity={0.85}
              >
                <Ionicons name="notifications-outline" size={16} color="#052E16" />
                <Text style={styles.saveBtnText}>
                  {saving ? 'SAVING...' : 'SET PRICE ALERT'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Saved Alerts List */}
            <Text style={styles.listSectionTitle}>
              Saved Alerts ({sortedAlerts.length})
            </Text>

            {sortedAlerts.length === 0 ? (
              <View style={styles.emptyCard}>
                <MaterialCommunityIcons
                  name="bell-ring-outline"
                  size={34}
                  color="#64748B"
                />
                <Text style={styles.emptyTitle}>No Price Alerts Yet</Text>
                <Text style={styles.emptySub}>
                  Kisi bhi stock ka target price set karein — price hit hote hi mobile ringtone aur vibration alert milega.
                </Text>
              </View>
            ) : (
              sortedAlerts.map((alt) => {
                const isActive = alt.status === 'active';
                const isAbove = alt.condition !== 'BELOW';
                return (
                  <View
                    key={alt.id}
                    style={[styles.alertCard, isActive && styles.alertCardActive]}
                  >
                    <View style={styles.alertTopRow}>
                      <View style={{ flex: 1 }}>
                        <View style={styles.rowCenter}>
                          <Text style={styles.alertSym}>{alt.symbol}</Text>
                          <Text style={styles.alertEx}> · {alt.exchange}</Text>
                          <View
                            style={[
                              styles.statusPill,
                              isActive ? styles.statusActivePill : styles.statusHitPill,
                            ]}
                          >
                            <Text
                              style={[
                                styles.statusPillText,
                                { color: isActive ? '#34D399' : '#FBBF24' },
                              ]}
                            >
                              {isActive ? 'ACTIVE' : 'TRIGGERED'}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.alertMeta} numberOfLines={1}>
                          {getModeLabel(alt.deliveryMode)} · {getSoundLabel(alt.soundOption)}
                        </Text>
                      </View>

                      <View style={{ alignItems: 'flex-end' }}>
                        <Text
                          style={[
                            styles.alertTarget,
                            { color: isAbove ? '#34D399' : '#FB7185' },
                          ]}
                        >
                          {isAbove ? '≥' : '≤'} ₹{formatPrice(alt.targetPrice)}
                        </Text>
                        {alt.triggeredPrice ? (
                          <Text style={styles.hitPriceText}>
                            Hit @ ₹{formatPrice(alt.triggeredPrice)}
                          </Text>
                        ) : null}
                      </View>
                    </View>

                    <View style={styles.alertActionRow}>
                      {!isActive ? (
                        <TouchableOpacity
                          style={styles.rearmBtn}
                          onPress={() => onReactivateAlert?.(alt.id)}
                          activeOpacity={0.8}
                        >
                          <Ionicons name="refresh" size={13} color="#34D399" />
                          <Text style={styles.rearmBtnText}>Re-arm Alert</Text>
                        </TouchableOpacity>
                      ) : (
                        <Text style={styles.repeatTagText}>
                          {alt.repeat ? 'Repeating alert' : 'One-time alert'}
                        </Text>
                      )}

                      <TouchableOpacity
                        style={styles.delIconBtn}
                        onPress={() => onDeleteAlert?.(alt.id)}
                        hitSlop={HIT_SLOP}
                        activeOpacity={0.8}
                      >
                        <Ionicons name="trash-outline" size={15} color="#FB7185" />
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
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
  headerBellWrap: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 3,
  },
  headerBellCount: {
    position: 'absolute',
    top: -1,
    right: -3,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 3,
    borderRadius: 8,
    backgroundColor: '#34D399',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBellCountText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#052E16',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
    gap: 12,
  },
  formCard: {
    backgroundColor: Colors.bgSecondary,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 15,
  },
  cardHeading: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#FFFFFF',
    marginBottom: 12,
  },
  fieldLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#94A3B8',
    marginBottom: 4,
  },
  underlineWrap: {
    borderBottomWidth: 1.5,
    borderBottomColor: Colors.cardBorder,
    paddingVertical: 7,
  },
  underlineError: {
    borderBottomColor: '#FB7185',
  },
  rowCenter: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  textInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
    paddingVertical: 1,
  },
  errText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#FB7185',
    marginTop: 4,
  },
  cmpHint: {
    fontSize: 11.5,
    color: '#94A3B8',
    marginTop: 6,
  },
  cmpHintBold: {
    color: '#34D399',
    fontWeight: '800',
  },
  suggestionsBox: {
    marginTop: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(2, 6, 23, 0.96)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.28)',
    overflow: 'hidden',
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(148, 163, 184, 0.16)',
  },
  suggSym: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  suggName: {
    fontSize: 11,
    color: '#94A3B8',
  },
  suggEx: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#34D399',
  },
  grid2: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 14,
    alignItems: 'flex-start',
  },
  condRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 3,
  },
  condChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    borderRadius: 9,
    backgroundColor: 'rgba(30, 41, 59, 0.78)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  condChipAbove: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderColor: 'rgba(52, 211, 153, 0.5)',
  },
  condChipBelow: {
    backgroundColor: 'rgba(244, 63, 94, 0.16)',
    borderColor: 'rgba(251, 113, 133, 0.5)',
  },
  condText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#94A3B8',
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    marginTop: 3,
  },
  optChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(30, 41, 59, 0.78)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  optChipActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderColor: 'rgba(52, 211, 153, 0.5)',
  },
  optText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#94A3B8',
  },
  optTextActive: {
    color: '#6EE7B7',
  },
  dropdownWrap: {
    flex: 1,
    position: 'relative',
  },
  dropdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
  },
  dropdownRowOpen: {
    zIndex: 40,
    elevation: 40,
  },
  dropdownWrapOpen: {
    zIndex: 50,
    elevation: 50,
  },
  dropdownLabel: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    color: '#94A3B8',
  },
  dropdownTrigger: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    borderBottomWidth: 1,
    borderBottomColor: Colors.cardBorder,
  },
  dropdownValue: {
    fontSize: 12,
    fontWeight: '700',
    color: '#E2E8F0',
  },
  dropdownOptions: {
    position: 'absolute',
    top: 39,
    left: 0,
    right: 0,
    borderRadius: 9,
    overflow: 'hidden',
    backgroundColor: 'rgba(2, 6, 23, 0.98)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  dropdownOption: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(148, 163, 184, 0.16)',
  },
  dropdownOptionActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
  },
  dropdownOptionText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#CBD5E1',
  },
  dropdownOptionTextActive: {
    color: '#6EE7B7',
    fontWeight: '800',
  },
  prefBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
  },
  repeatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  repeatText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#CBD5E1',
  },
  testBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.32)',
  },
  testBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#7DD3FC',
  },
  saveBtn: {
    marginTop: 15,
    height: 44,
    borderRadius: 11,
    backgroundColor: '#34D399',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  saveBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#052E16',
    letterSpacing: 0.6,
  },
  listSectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#CBD5E1',
    marginTop: 4,
  },
  emptyCard: {
    backgroundColor: Colors.bgSecondary,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 22,
    alignItems: 'center',
    gap: 7,
  },
  emptyTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  emptySub: {
    fontSize: 12,
    color: '#94A3B8',
    textAlign: 'center',
    lineHeight: 17,
  },
  alertCard: {
    backgroundColor: Colors.bgSecondary,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 13,
  },
  alertCardActive: {
    borderColor: 'rgba(52, 211, 153, 0.35)',
  },
  alertTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  alertSym: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  alertEx: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#94A3B8',
  },
  statusPill: {
    marginLeft: 7,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    borderWidth: 1,
  },
  statusActivePill: {
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    borderColor: 'rgba(52, 211, 153, 0.35)',
  },
  statusHitPill: {
    backgroundColor: 'rgba(251, 191, 36, 0.14)',
    borderColor: 'rgba(251, 191, 36, 0.35)',
  },
  statusPillText: {
    fontSize: 9.5,
    fontWeight: '800',
  },
  alertMeta: {
    fontSize: 11.5,
    color: '#94A3B8',
    marginTop: 4,
  },
  alertTarget: {
    fontSize: 14.5,
    fontWeight: '800',
  },
  hitPriceText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#FBBF24',
    marginTop: 2,
  },
  alertActionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.18)',
  },
  repeatTagText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  rearmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 7,
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.35)',
  },
  rearmBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#34D399',
  },
  delIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: 'rgba(244, 63, 94, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
