import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../theme/colors';
import { HIT_SLOP } from '../theme/touch';
import DrawerSlideModal from './DrawerSlideModal';
import PlaceOrderButton from './PlaceOrderButton';
import { useAuth } from '../context/AuthContext';
import { usePriceAlerts } from '../context/PriceAlertContext';
import {
  fetchFastLiveQuote,
  LIVE_TICK_INTERVAL_MS,
  searchIndianStocks,
} from '../lib/stockMarketApi';
import {
  appendOrderReport,
  buildTradeLifecycle,
  buildTradeOrderRecord,
  estimateTradeCharges,
  getAvailableHoldingQty,
  isOrderSuccessful,
  loadOrderReport,
} from '../lib/paperTradingStorage';
import { getActiveFund } from '../lib/fundsPortfolioStorage';

const ACTION_OPTIONS = ['Buy', 'Sell'];

function formatMoneyInr(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '₹0';
  return `₹${n.toLocaleString('en-IN', {
    minimumFractionDigits: n % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function PaperTradingModal({
  visible,
  onClose,
  onOpenOrderReport,
  onOpenHoldings,
  initialDraft = null,
  disableBackHandler = false,
  layerIndex = 0,
  activationKey = 0,
}) {
  const insets = useSafeAreaInsets();
  const { userScope } = useAuth();
  const { openAlertsModal, activeAlertCount, checkPriceAgainstAlerts } = usePriceAlerts();

  // Stock Search + Autocomplete List
  const [stockQuery, setStockQuery] = useState('');
  const [selectedStock, setSelectedStock] = useState(null); // { symbol, name, mcId, detectedExchange }
  const [stockSuggestions, setStockSuggestions] = useState([]);
  const [stockSuggestionQuotes, setStockSuggestionQuotes] = useState({});
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [searchingStocks, setSearchingStocks] = useState(false);

  // Order Form Fields (Stock, Action, Quantity mandatory; Price auto-fills from stock; Trigger Price optional)
  const [action, setAction] = useState('Buy'); // default 'Buy'
  const [actionDropdownOpen, setActionDropdownOpen] = useState(false);
  const [quantity, setQuantity] = useState('');
  const [marketPrice, setMarketPrice] = useState('');
  const [priceManualEdited, setPriceManualEdited] = useState(false);
  const [loadingPrice, setLoadingPrice] = useState(false);
  const [triggerPrice, setTriggerPrice] = useState('');
  const [placingOrder, setPlacingOrder] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [appliedDraftNonce, setAppliedDraftNonce] = useState(0);
  const [existingOrders, setExistingOrders] = useState([]);

  const clearFieldError = useCallback((field) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);

  // Load current orders for held-quantity check when Selling
  useEffect(() => {
    if (!visible) return undefined;
    let alive = true;
    loadOrderReport(userScope).then((list) => {
      if (alive) setExistingOrders(list);
    });
    return () => {
      alive = false;
    };
  }, [visible, userScope, activationKey]);

  const activeSym = useMemo(
    () =>
      String(selectedStock?.symbol || stockQuery.trim() || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9&-]/g, ''),
    [selectedStock, stockQuery]
  );
  const activeExchange = selectedStock?.detectedExchange || 'NSE';

  const availableHeldQty = useMemo(
    () => (activeSym ? getAvailableHoldingQty(existingOrders, activeSym, activeExchange) : 0),
    [existingOrders, activeSym, activeExchange]
  );

  const effectiveEstimatePrice = useMemo(() => {
    const t = Number(triggerPrice);
    const m = Number(marketPrice);
    if (Number.isFinite(t) && t > 0) return t;
    if (Number.isFinite(m) && m > 0) return m;
    return 0;
  }, [triggerPrice, marketPrice]);

  const orderEstimate = useMemo(
    () =>
      estimateTradeCharges({
        quantity,
        price: effectiveEstimatePrice,
      }),
    [quantity, effectiveEstimatePrice]
  );

  // Apply pre-filled Sell draft when opened from Holdings (React render-phase prop sync)
  if (initialDraft && initialDraft.nonce && initialDraft.nonce !== appliedDraftNonce) {
    setAppliedDraftNonce(initialDraft.nonce);
    const hasSym = Boolean(initialDraft.symbol && String(initialDraft.symbol).trim());
    const cleanSym = hasSym ? String(initialDraft.symbol).trim() : '';
    setStockQuery(cleanSym);
    setSelectedStock(
      hasSym
        ? {
            symbol: cleanSym,
            name: initialDraft.stockName || cleanSym,
            detectedExchange: initialDraft.exchange || 'NSE',
          }
        : null
    );
    setAction(initialDraft.action === 'Sell' ? 'Sell' : 'Buy');
    setActionDropdownOpen(false);
    setQuantity(initialDraft.quantity ? String(initialDraft.quantity) : '');
    setMarketPrice(initialDraft.marketPrice ? String(initialDraft.marketPrice) : '');
    setPriceManualEdited(false);
    setTriggerPrice('');
    setFieldErrors({});
    setShowSuggestions(false);
    setStockSuggestions([]);
    setStockSuggestionQuotes({});
  }

  // Live stock list search while typing in "Stock"
  useEffect(() => {
    if (!visible) return undefined;
    const trimmed = stockQuery.trim();
    if (!trimmed || (selectedStock && trimmed.toUpperCase() === selectedStock.symbol)) {
      return undefined;
    }

    let alive = true;
    const timer = setTimeout(async () => {
      setSearchingStocks(true);
      const isBseCode = /^\d{6}$/.test(trimmed);
      const list = await searchIndianStocks(trimmed, isBseCode ? 'BSE' : 'NSE');
      if (!alive) return;
      const enriched = list.slice(0, 8).map((item) => ({
        ...item,
        detectedExchange: isBseCode || item.bseCode === trimmed ? 'BSE' : 'NSE',
      }));
      setStockSuggestions(enriched);
      setStockSuggestionQuotes({});
      setShowSuggestions(true);
      setSearchingStocks(false);

      enriched.forEach(async (item) => {
        const quoteKey = `${item.symbol}_${item.detectedExchange}`;
        let quote = null;
        try {
          const result = await fetchFastLiveQuote(
            item.symbol,
            item.detectedExchange,
            { mcId: item.mcId || '' }
          );
          if (result && !result.error && result.price > 0) quote = result;
        } catch (_error) {
          // Keep the suggestion visible when a live quote is unavailable.
        }
        if (alive) {
          setStockSuggestionQuotes((previous) => ({
            ...previous,
            [quoteKey]: quote,
          }));
        }
      });
    }, 180);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [stockQuery, selectedStock, visible]);

  // Fetch live market price for selected stock
  const loadStockMarketPrice = useCallback(async (stockItem) => {
    if (!stockItem?.symbol) return;
    const targetExch = stockItem.detectedExchange || 'NSE';
    setLoadingPrice(true);
    const quote = await fetchFastLiveQuote(stockItem.symbol, targetExch, {
      mcId: stockItem.mcId || '',
    });
    setLoadingPrice(false);
    if (quote && !quote.error && quote.price > 0) {
      setMarketPrice(String(quote.price));
      clearFieldError('price');
      checkPriceAgainstAlerts(stockItem.symbol, targetExch, quote.price);
    }
  }, [clearFieldError, checkPriceAgainstAlerts]);

  // Sub-second (800ms) live CMP refresh while a stock is selected in Trade Order
  useEffect(() => {
    if (!visible || !selectedStock?.symbol || priceManualEdited) return undefined;
    let alive = true;
    let timerId = null;

    const tick = async () => {
      if (!alive) return;
      if (AppState.currentState === 'active') {
        const q = await fetchFastLiveQuote(
          selectedStock.symbol,
          selectedStock.detectedExchange || 'NSE',
          { mcId: selectedStock.mcId || '' }
        );
        if (!alive) return;
        if (q && !q.error && q.price > 0) {
          setMarketPrice(String(q.price));
          checkPriceAgainstAlerts(
            selectedStock.symbol,
            selectedStock.detectedExchange || 'NSE',
            q.price
          );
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
  }, [visible, selectedStock, priceManualEdited, checkPriceAgainstAlerts]);

  const handleSelectStock = useCallback(
    (item) => {
      setSelectedStock(item);
      setStockQuery(item.symbol);
      setPriceManualEdited(false);
      clearFieldError('stock');
      setShowSuggestions(false);
      setStockSuggestions([]);
      setStockSuggestionQuotes({});
      loadStockMarketPrice(item);
    },
    [loadStockMarketPrice, clearFieldError]
  );

  const handleClearForm = useCallback(() => {
    setStockQuery('');
    setSelectedStock(null);
    setStockSuggestions([]);
    setStockSuggestionQuotes({});
    setShowSuggestions(false);
    setAction('Buy');
    setActionDropdownOpen(false);
    setQuantity('');
    setMarketPrice('');
    setPriceManualEdited(false);
    setTriggerPrice('');
    setFieldErrors({});
  }, []);

  const handlePlaceOrder = useCallback(async () => {
    const rawSym = selectedStock?.symbol || stockQuery.trim().toUpperCase();
    const cleanSym = String(rawSym || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9&-]/g, '');

    const nextErrors = {};
    if (!cleanSym) {
      nextErrors.stock = 'Please select or enter a stock';
    }

    const parsedQty = Math.floor(Number(quantity));
    if (!quantity.trim() || !Number.isFinite(parsedQty) || parsedQty <= 0) {
      nextErrors.quantity = 'Enter valid quantity';
    }

    const parsedPrice = Number(marketPrice);
    const trimmedTrigger = triggerPrice.trim();
    const parsedTrigger = trimmedTrigger.length > 0 ? Number(trimmedTrigger) : 0;

    if (trimmedTrigger.length > 0) {
      if (!Number.isFinite(parsedTrigger) || parsedTrigger <= 0) {
        nextErrors.triggerPrice = 'Enter valid trigger price';
      } else if (
        action === 'Sell' &&
        Number.isFinite(parsedPrice) &&
        parsedPrice > 0 &&
        parsedTrigger < parsedPrice
      ) {
        nextErrors.triggerPrice = 'Must be >= Market Price';
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setPlacingOrder(true);
    const sym = cleanSym;
    const sName = selectedStock?.name || sym;
    const targetExchange = selectedStock?.detectedExchange || 'NSE';
    const hasTrigger = parsedTrigger > 0;

    let livePriceToUse = Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : 0;
    let prevClose = 0;
    let dayChange = 0;
    let dayChangePct = 0;

    // Fetch live price if Trigger Price is blank or Market Price hasn't been populated yet
    if ((!hasTrigger || livePriceToUse <= 0) && sym) {
      try {
        const quote = await fetchFastLiveQuote(sym, targetExchange, {
          mcId: selectedStock?.mcId || '',
        });
        if (quote && !quote.error && quote.price > 0) {
          livePriceToUse = quote.price;
          prevClose = quote.previousClose || 0;
          dayChange = quote.change || 0;
          dayChangePct = quote.changePct || 0;
        }
      } catch (_e) {
        // Fallback to currently displayed marketPrice
      }
    }

    if (action === 'Sell' && hasTrigger && livePriceToUse > 0 && parsedTrigger < livePriceToUse) {
      setPlacingOrder(false);
      setFieldErrors({ triggerPrice: 'Must be >= Market Price' });
      return;
    }

    const activeFund = await getActiveFund(userScope);
    const record = {
      ...buildTradeOrderRecord({
        exchange: targetExchange,
        symbol: sym,
        stockName: sName,
        mcId: selectedStock?.mcId || '',
        action,
        quantity: parsedQty,
        marketPrice: livePriceToUse,
        triggerPrice: hasTrigger ? parsedTrigger : 0,
        previousClose: prevClose,
        dayChange,
        dayChangePct,
      }),
      fundId: activeFund?.id || '',
      fundName: activeFund?.name || '',
    };

    const existingBefore = await loadOrderReport(userScope);
    const beforeExecCount = buildTradeLifecycle(existingBefore).executedReports.length;
    const nextAfter = await appendOrderReport(userScope, record);
    const afterExecCount = buildTradeLifecycle(nextAfter).executedReports.length;
    const completedCycleNow = isOrderSuccessful(record) && afterExecCount > beforeExecCount;

    handleClearForm();
    setPlacingOrder(false);

    if (completedCycleNow) {
      if (typeof onOpenOrderReport === 'function') {
        onOpenOrderReport();
      } else {
        onClose();
      }
    } else if (typeof onOpenHoldings === 'function') {
      onOpenHoldings();
    } else {
      onClose();
    }
  }, [
    selectedStock,
    stockQuery,
    action,
    quantity,
    marketPrice,
    triggerPrice,
    userScope,
    handleClearForm,
    onOpenOrderReport,
    onOpenHoldings,
    onClose,
  ]);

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
              Trade Order
            </Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              NSE &amp; BSE · Buy / Sell Execution
            </Text>
          </View>

          <TouchableOpacity
            onPress={() =>
              openAlertsModal({
                symbol: activeSym,
                stockName: selectedStock?.name || activeSym,
                exchange: activeExchange,
                mcId: selectedStock?.mcId || '',
                marketPrice: Number(marketPrice) || 0,
              })
            }
            style={styles.headerBtn}
            hitSlop={HIT_SLOP}
            activeOpacity={0.75}
          >
            <Ionicons name="notifications-outline" size={19} color="#34D399" />
            {activeAlertCount > 0 && (
              <View style={styles.alertBadge}>
                <Text style={styles.alertBadgeText}>
                  {activeAlertCount > 9 ? '9+' : activeAlertCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        </LinearGradient>

        {/* Full-Screen Body + Sticky Bar with KeyboardAvoidingView for mobile inputs */}
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior="padding"
        >
        <ScrollView
          style={styles.scroll}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.fullBody}>
            {/* Stock Search Field */}
            <View style={styles.fieldBlock}>
              <Text style={styles.fieldLabel}>Stock</Text>
              <View
                style={[
                  styles.underlineInputBox,
                  fieldErrors.stock && styles.underlineBorderError,
                ]}
              >
                <View style={styles.underlineInputRow}>
                  {stockQuery.trim().length === 0 ? (
                    <Ionicons name="search" size={16} color="#94A3B8" style={{ marginRight: 8 }} />
                  ) : null}
                  <TextInput
                    style={styles.underlineTextInput}
                    value={stockQuery}
                    onChangeText={(val) => {
                      setStockQuery(val);
                      setSelectedStock(null);
                      clearFieldError('stock');
                      if (!val.trim()) {
                        setShowSuggestions(false);
                        setStockSuggestions([]);
                        setMarketPrice('');
                      }
                    }}
                    placeholder="Search stock name or symbol"
                    placeholderTextColor={Colors.placeholderHint}
                    autoCapitalize="characters"
                  />
                  {searchingStocks ? (
                    <ActivityIndicator size="small" color="#34D399" />
                  ) : stockQuery.length > 0 ? (
                    <TouchableOpacity onPress={handleClearForm} hitSlop={HIT_SLOP}>
                      <Ionicons name="close-circle" size={17} color="#64748B" />
                    </TouchableOpacity>
                  ) : null}
                </View>

                {selectedStock?.symbol ? (
                  <Text style={styles.selectedStockSub} numberOfLines={1}>
                    {selectedStock.name} · {selectedStock.detectedExchange || 'NSE'}
                  </Text>
                ) : null}
              </View>

              {fieldErrors.stock ? (
                <Text style={styles.fieldErrorText}>{fieldErrors.stock}</Text>
              ) : null}

              {/* Instant Autocomplete Stock List */}
              {showSuggestions && stockSuggestions.length > 0 && (
                <View style={styles.suggestionsBox}>
                  {stockSuggestions.map((item, idx) => (
                    <TouchableOpacity
                      key={`${item.symbol}_${idx}`}
                      style={styles.suggestionRow}
                      onPress={() => handleSelectStock(item)}
                      activeOpacity={0.8}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.suggSym}>{item.symbol}</Text>
                        <View style={styles.suggestionNameRow}>
                          <Text style={styles.suggName} numberOfLines={1}>
                            {item.name}
                          </Text>
                          <Text style={styles.suggestionExchange}>
                            {item.detectedExchange || 'NSE'}
                          </Text>
                        </View>
                      </View>
                      <View style={styles.suggestionQuote}>
                        {stockSuggestionQuotes[`${item.symbol}_${item.detectedExchange}`] === undefined ? (
                          <ActivityIndicator size="small" color="#34D399" />
                        ) : stockSuggestionQuotes[`${item.symbol}_${item.detectedExchange}`] ? (
                          <Text style={styles.suggestionPrice}>
                            {formatMoneyInr(
                              stockSuggestionQuotes[`${item.symbol}_${item.detectedExchange}`].price
                            )}
                          </Text>
                        ) : (
                          <Text style={styles.suggestionPriceUnavailable}>—</Text>
                        )}
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>

            {/* 2-Column Grid: Action & Quantity | Price & Trigger Price */}
            <View style={styles.grid2}>
              {/* Action Dropdown (Default Buy — no dot, semibold font) */}
              <View style={styles.gridCell}>
                <Text style={styles.fieldLabel}>Action</Text>
                <TouchableOpacity
                  style={styles.underlineDropdownTrigger}
                  onPress={() => setActionDropdownOpen((prev) => !prev)}
                  activeOpacity={0.82}
                >
                  <Text
                    style={[
                      styles.dropdownTriggerText,
                      { color: action === 'Sell' ? '#FB7185' : '#34D399' },
                    ]}
                  >
                    {action}
                  </Text>
                  <Ionicons
                    name={actionDropdownOpen ? 'chevron-up' : 'chevron-down'}
                    size={16}
                    color="#94A3B8"
                  />
                </TouchableOpacity>

                {actionDropdownOpen && (
                  <View style={styles.actionDropdownList}>
                    {ACTION_OPTIONS.map((opt) => {
                      const active = action === opt;
                      const isSell = opt === 'Sell';
                      return (
                        <TouchableOpacity
                          key={opt}
                          style={[styles.actionOptionRow, active && styles.actionOptionActive]}
                          onPress={() => {
                            setAction(opt);
                            setActionDropdownOpen(false);
                            clearFieldError('quantity');
                            clearFieldError('triggerPrice');
                          }}
                          activeOpacity={0.8}
                        >
                          <Text
                            style={[
                              styles.actionOptionText,
                              { color: isSell ? '#FB7185' : '#34D399' },
                            ]}
                          >
                            {opt}
                          </Text>
                          {active && <Ionicons name="checkmark" size={15} color="#34D399" />}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </View>

              {/* Quantity (placeholder 0) */}
              <View style={styles.gridCell}>
                <View style={styles.labelWithLoader}>
                  <Text style={styles.fieldLabel}>Quantity</Text>
                  {action === 'Sell' && activeSym ? (
                    <Text style={styles.heldHintText}>
                      {availableHeldQty > 0 ? `Avail: ${availableHeldQty}` : 'Short Sell'}
                    </Text>
                  ) : null}
                </View>
                <View
                  style={[
                    styles.underlineCellWrap,
                    fieldErrors.quantity && styles.underlineBorderError,
                  ]}
                >
                  <TextInput
                    style={styles.underlineCellInput}
                    keyboardType="numeric"
                    value={quantity}
                    onChangeText={(val) => {
                      setQuantity(val);
                      clearFieldError('quantity');
                    }}
                    placeholder="0"
                    placeholderTextColor={Colors.placeholderHint}
                  />
                </View>
                {fieldErrors.quantity ? (
                  <Text style={styles.fieldErrorText}>{fieldErrors.quantity}</Text>
                ) : null}
              </View>

              {/* Price (Market Price — auto-filled from selected stock) */}
              <View style={styles.gridCell}>
                <View style={styles.labelWithLoader}>
                  <Text style={styles.fieldLabel}>Price</Text>
                  {loadingPrice && <ActivityIndicator size="small" color="#34D399" />}
                </View>
                <View style={styles.underlineCellWrap}>
                  <TextInput
                    style={styles.underlineCellInput}
                    keyboardType="numeric"
                    value={marketPrice}
                    onChangeText={(val) => {
                      setPriceManualEdited(val.trim().length > 0);
                      setMarketPrice(val);
                      clearFieldError('triggerPrice');
                    }}
                    placeholder="0.00"
                    placeholderTextColor={Colors.placeholderHint}
                  />
                </View>
              </View>

              {/* Trigger Price (Optional) */}
              <View style={styles.gridCell}>
                <Text style={styles.fieldLabel}>Trigger Price (Optional)</Text>
                <View
                  style={[
                    styles.underlineCellWrap,
                    fieldErrors.triggerPrice && styles.underlineBorderError,
                  ]}
                >
                  <TextInput
                    style={styles.underlineCellInput}
                    keyboardType="numeric"
                    value={triggerPrice}
                    onChangeText={(val) => {
                      setTriggerPrice(val);
                      clearFieldError('triggerPrice');
                    }}
                    placeholder="0.00"
                    placeholderTextColor={Colors.placeholderHint}
                  />
                </View>
                {fieldErrors.triggerPrice ? (
                  <Text style={styles.fieldErrorText}>{fieldErrors.triggerPrice}</Text>
                ) : null}
              </View>
            </View>
          </View>
        </ScrollView>

        {/* Estimated Order Value & Charges Preview */}
        <View style={styles.estimateStrip}>
          <View style={styles.estimateCol}>
            <Text style={styles.estimateLabel}>Est. Order Value</Text>
            <Text style={styles.estimateVal}>{formatMoneyInr(orderEstimate.orderValue)}</Text>
          </View>
          <View style={[styles.estimateCol, { alignItems: 'flex-end' }]}>
            <Text style={styles.estimateLabel}>Est. Charges</Text>
            <Text style={styles.estimateVal}>~{formatMoneyInr(orderEstimate.estCharges)}</Text>
          </View>
        </View>

        {/* Sticky Bottom Action Bar — Horizontal CLEAR & PLACE ORDER */}
        <View style={[styles.actionBar, { paddingBottom: Math.max(insets.bottom + 12, 20) }]}>
          <TouchableOpacity
            style={styles.clearBtn}
            onPress={handleClearForm}
            activeOpacity={0.8}
          >
            <Text style={styles.clearBtnText}>CLEAR</Text>
          </TouchableOpacity>

          <PlaceOrderButton
            side={action}
            onPress={handlePlaceOrder}
            loading={placingOrder}
            label="PLACE ORDER"
            style={{ flex: 1 }}
          />
        </View>
        </KeyboardAvoidingView>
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
  alertBadge: {
    position: 'absolute',
    top: 3,
    right: 3,
    minWidth: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: '#10B981',
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#052E16',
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
    backgroundColor: Colors.bgSecondary,
  },
  scrollContent: {
    flexGrow: 1,
  },
  fullBody: {
    flex: 1,
    paddingHorizontal: 18,
    paddingTop: 20,
    paddingBottom: 24,
    gap: 22,
    backgroundColor: Colors.bgSecondary,
  },
  fieldBlock: {
    width: '100%',
  },
  fieldLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#94A3B8',
    marginBottom: 4,
  },
  underlineBorderError: {
    borderBottomColor: '#FB7185',
  },
  fieldErrorText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#FB7185',
    marginTop: 4,
  },
  labelWithLoader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  underlineInputBox: {
    borderBottomWidth: 1.5,
    borderBottomColor: Colors.cardBorder,
    paddingVertical: 8,
  },
  underlineInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  underlineTextInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
    paddingVertical: 2,
  },
  selectedStockSub: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#FFFFFF',
    marginTop: 4,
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
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(148, 163, 184, 0.16)',
  },
  suggestionQuote: {
    alignItems: 'flex-end',
    marginLeft: 8,
  },
  suggestionPrice: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  suggSym: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  suggName: {
    flexShrink: 1,
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 1,
  },
  suggestionNameRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  suggestionExchange: {
    marginLeft: 5,
    fontSize: 9,
    fontStyle: 'italic',
    color: '#94A3B8',
  },
  suggestionPriceUnavailable: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#64748B',
    marginLeft: 8,
  },
  grid2: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 22,
  },
  gridCell: {
    width: '47%',
  },
  underlineDropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1.5,
    borderBottomColor: Colors.cardBorder,
    paddingVertical: 9,
  },
  dropdownTriggerText: {
    fontSize: 14.5,
    fontWeight: '600',
  },
  actionDropdownList: {
    marginTop: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(2, 6, 23, 0.96)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.28)',
    overflow: 'hidden',
  },
  actionOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(148, 163, 184, 0.14)',
  },
  actionOptionActive: {
    backgroundColor: 'rgba(52, 211, 153, 0.10)',
  },
  actionOptionText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  underlineCellWrap: {
    borderBottomWidth: 1.5,
    borderBottomColor: Colors.cardBorder,
    paddingVertical: 8,
  },
  underlineCellInput: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
    paddingVertical: 0,
  },
  actionBar: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 12,
    backgroundColor: Colors.bgDark,
    borderTopWidth: 1,
    borderTopColor: Colors.cardBorder,
  },
  clearBtn: {
    flex: 1,
    height: 48,
    backgroundColor: 'rgba(30, 41, 59, 0.72)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#94A3B8',
    letterSpacing: 0.8,
  },
  heldHintText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#38BDF8',
  },
  estimateStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 9,
    backgroundColor: 'rgba(2, 6, 23, 0.88)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(51, 65, 85, 0.6)',
  },
  estimateCol: {
    flex: 1,
  },
  estimateLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: '#94A3B8',
  },
  estimateVal: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#F8FAFC',
    marginTop: 1,
  },
});
