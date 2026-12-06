import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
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
import {
  fetchStockQuoteAndHistory,
  searchIndianStocks,
} from '../lib/stockMarketApi';
import {
  appendOrderReport,
  buildTradeOrderRecord,
} from '../lib/paperTradingStorage';

const ACTION_OPTIONS = ['Buy', 'Sell'];

export default function PaperTradingModal({
  visible,
  onClose,
  onOpenOrderReport,
  initialDraft = null,
  disableBackHandler = false,
  layerIndex = 0,
  activationKey = 0,
}) {
  const insets = useSafeAreaInsets();
  const { userScope } = useAuth();

  // Stock Search + Autocomplete List
  const [stockQuery, setStockQuery] = useState('');
  const [selectedStock, setSelectedStock] = useState(null); // { symbol, name, mcId, detectedExchange }
  const [stockSuggestions, setStockSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [searchingStocks, setSearchingStocks] = useState(false);

  // Order Form Fields (Stock, Action, Quantity, Price mandatory; Trigger Price optional)
  const [action, setAction] = useState('Buy'); // default 'Buy'
  const [actionDropdownOpen, setActionDropdownOpen] = useState(false);
  const [quantity, setQuantity] = useState('');
  const [marketPrice, setMarketPrice] = useState('');
  const [loadingPrice, setLoadingPrice] = useState(false);
  const [triggerPrice, setTriggerPrice] = useState('');
  const [placingOrder, setPlacingOrder] = useState(false);
  const [formError, setFormError] = useState('');
  const [appliedDraftNonce, setAppliedDraftNonce] = useState(0);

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
    setTriggerPrice('');
    setFormError('');
    setShowSuggestions(false);
    setStockSuggestions([]);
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
      setShowSuggestions(true);
      setSearchingStocks(false);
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
    const quote = await fetchStockQuoteAndHistory(stockItem.symbol, targetExch, {
      range: '1mo',
      interval: '1d',
      forceRefresh: true,
      mcId: stockItem.mcId || '',
    });
    setLoadingPrice(false);
    if (quote && !quote.error && quote.price > 0) {
      setMarketPrice(String(quote.price));
      setFormError('');
    }
  }, []);

  const handleSelectStock = useCallback(
    (item) => {
      setSelectedStock(item);
      setStockQuery(item.symbol);
      setFormError('');
      setShowSuggestions(false);
      setStockSuggestions([]);
      loadStockMarketPrice(item);
    },
    [loadStockMarketPrice]
  );

  const handleClearForm = useCallback(() => {
    setStockQuery('');
    setSelectedStock(null);
    setStockSuggestions([]);
    setShowSuggestions(false);
    setAction('Buy');
    setActionDropdownOpen(false);
    setQuantity('');
    setMarketPrice('');
    setTriggerPrice('');
    setFormError('');
  }, []);

  const handlePlaceOrder = useCallback(async () => {
    const rawSym = selectedStock?.symbol || stockQuery.trim().toUpperCase();
    const cleanSym = String(rawSym || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9&-]/g, '');

    if (!cleanSym) {
      setFormError('Please select or enter a Stock name / symbol.');
      return;
    }

    if (action !== 'Buy' && action !== 'Sell') {
      setFormError('Please choose Buy or Sell action.');
      return;
    }

    const parsedQty = Math.floor(Number(quantity));
    if (!quantity.trim() || !Number.isFinite(parsedQty) || parsedQty <= 0) {
      setFormError('Please enter a valid Quantity (minimum 1).');
      return;
    }

    const parsedPrice = Number(marketPrice);
    if (!marketPrice.trim() || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setFormError('Please enter a valid Price greater than 0.');
      return;
    }

    const trimmedTrigger = triggerPrice.trim();
    if (trimmedTrigger.length > 0) {
      const parsedTrigger = Number(trimmedTrigger);
      if (!Number.isFinite(parsedTrigger) || parsedTrigger <= 0) {
        setFormError('Trigger Price must be greater than 0 or left blank.');
        return;
      }
    }

    setFormError('');
    setPlacingOrder(true);
    const sym = cleanSym;
    const sName = selectedStock?.name || sym;
    const targetExchange = selectedStock?.detectedExchange || 'NSE';
    const hasTrigger = Number(trimmedTrigger) > 0;

    let livePriceToUse = parsedPrice;
    let prevClose = 0;
    let dayChange = 0;
    let dayChangePct = 0;

    // If user leaves Trigger Price blank, execute immediately at latest live market price
    if (!hasTrigger && sym) {
      try {
        const quote = await fetchStockQuoteAndHistory(sym, targetExchange, {
          range: '1mo',
          interval: '1d',
          forceRefresh: true,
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

    const record = buildTradeOrderRecord({
      exchange: targetExchange,
      symbol: sym,
      stockName: sName,
      mcId: selectedStock?.mcId || '',
      action,
      quantity: parsedQty,
      marketPrice: livePriceToUse,
      triggerPrice: trimmedTrigger ? Number(trimmedTrigger) : 0,
      previousClose: prevClose,
      dayChange,
      dayChangePct,
    });

    await appendOrderReport(userScope, record);

    handleClearForm();
    setPlacingOrder(false);

    if (typeof onOpenOrderReport === 'function') {
      onOpenOrderReport();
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
            onPress={onClose}
            style={styles.headerBtn}
            hitSlop={HIT_SLOP}
            activeOpacity={0.75}
          >
            <Ionicons name="close" size={20} color="#94A3B8" />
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
              <Text style={styles.fieldLabel}>
                Stock <Text style={styles.reqStar}>*</Text>
              </Text>
              <View style={styles.underlineInputBox}>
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
                      setFormError('');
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
                        <Text style={styles.suggName} numberOfLines={1}>
                          {item.name}
                        </Text>
                      </View>
                      <Text style={styles.suggEx}>{item.detectedExchange || 'NSE'}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>

            {/* 2-Column Grid: Action & Quantity | Price & Trigger Price */}
            <View style={styles.grid2}>
              {/* Action Dropdown (Default Buy — no dot, semibold font) */}
              <View style={styles.gridCell}>
                <Text style={styles.fieldLabel}>
                  Action <Text style={styles.reqStar}>*</Text>
                </Text>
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
                            setFormError('');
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
                <Text style={styles.fieldLabel}>
                  Quantity <Text style={styles.reqStar}>*</Text>
                </Text>
                <TextInput
                  style={styles.underlineInput}
                  keyboardType="numeric"
                  value={quantity}
                  onChangeText={(val) => {
                    setQuantity(val);
                    setFormError('');
                  }}
                  placeholder="0"
                  placeholderTextColor={Colors.placeholderHint}
                />
              </View>

              {/* Price (Market Price) */}
              <View style={styles.gridCell}>
                <View style={styles.labelWithLoader}>
                  <Text style={styles.fieldLabel}>
                    Price <Text style={styles.reqStar}>*</Text>
                  </Text>
                  {loadingPrice && <ActivityIndicator size="small" color="#34D399" />}
                </View>
                <TextInput
                  style={styles.underlineInput}
                  keyboardType="numeric"
                  value={marketPrice}
                  onChangeText={(val) => {
                    setMarketPrice(val);
                    setFormError('');
                  }}
                  placeholder="0.00"
                  placeholderTextColor={Colors.placeholderHint}
                />
              </View>

              {/* Trigger Price (Optional) */}
              <View style={styles.gridCell}>
                <Text style={styles.fieldLabel}>Trigger Price (Optional)</Text>
                <TextInput
                  style={styles.underlineInput}
                  keyboardType="numeric"
                  value={triggerPrice}
                  onChangeText={(val) => {
                    setTriggerPrice(val);
                    setFormError('');
                  }}
                  placeholder="0.00"
                  placeholderTextColor={Colors.placeholderHint}
                />
              </View>
            </View>

            {formError ? (
              <View style={styles.formErrorBox}>
                <Ionicons name="alert-circle" size={15} color="#FB7185" />
                <Text style={styles.formErrorText}>{formError}</Text>
              </View>
            ) : null}
          </View>
        </ScrollView>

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
  reqStar: {
    color: '#FB7185',
    fontWeight: '800',
  },
  formErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(244, 63, 94, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.35)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  formErrorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#FDA4AF',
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
  suggSym: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  suggName: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 1,
  },
  suggEx: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#34D399',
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
  underlineInput: {
    borderBottomWidth: 1.5,
    borderBottomColor: Colors.cardBorder,
    paddingVertical: 8,
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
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
});
