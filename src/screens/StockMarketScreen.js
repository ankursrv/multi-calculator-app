import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  AppState,
  useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Colors } from '../theme/colors';
import { HIT_SLOP } from '../theme/touch';
import ScreenHeader from '../components/ScreenHeader';
import StockMiniChart from '../components/StockMiniChart';
import { useAuth } from '../context/AuthContext';
import { useDrawer } from '../context/DrawerContext';
import { useLanguage } from '../context/LanguageContext';
import { usePriceAlerts } from '../context/PriceAlertContext';
import { INDIAN_STOCKS } from '../data/indianStocks';
import {
  fetchFastLiveIndices,
  fetchFastLiveQuote,
  fetchFastQuotesBatch,
  fetchMarketOverview,
  fetchStockQuoteAndHistory,
  getIndianMarketStatus,
  LIVE_TICK_INTERVAL_MS,
  searchIndianStocks,
} from '../lib/stockMarketApi';
import {
  DEFAULT_RISK_CONFIG,
  analyzeIntradayGuide,
  analyzeStockTechnicals,
  calculatePortfolioRisk,
  calculatePositionSize,
  calculateRiskReward,
  calculateStopLossLevel,
  runIntradayPicksScanner,
  runStockScanner,
} from '../lib/technicalAnalysisEngine';

const TABS = [
  { id: 'overview', label: 'Overview', icon: 'view-dashboard-outline' },
  { id: 'search', label: 'Search', icon: 'magnify' },
  { id: 'analysis', label: 'AI Analysis', icon: 'robot-outline' },
  { id: 'intraday', label: 'Intraday', icon: 'flash-outline' },
  { id: 'scanner', label: 'Scanner', icon: 'radar' },
  { id: 'risk', label: 'Risk Lab', icon: 'shield-check-outline' },
];

const SCANNER_FILTERS = [
  { id: 'ALL', label: 'All Ranked' },
  { id: 'BULLISH_TREND', label: 'Bullish Trends' },
  { id: 'BREAKOUT', label: 'Breakouts' },
  { id: 'UNUSUAL_VOLUME', label: 'Unusual Volume' },
  { id: 'MOMENTUM', label: 'Momentum' },
  { id: 'MA_CROSSOVER', label: 'MA Crossovers' },
  { id: 'SR_BREAKOUT', label: 'S/R Breakouts' },
  { id: 'FAVORABLE_RR', label: 'High R:R' },
];

const formatINR = (num) => {
  const n = Number(num);
  if (!Number.isFinite(n)) return '₹--';
  return `₹${n.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

const formatCompactVolume = (v) => {
  const n = Number(v) || 0;
  if (n >= 1e7) return `${(n / 1e7).toFixed(2)} Cr`;
  if (n >= 1e5) return `${(n / 1e5).toFixed(2)} L`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)} K`;
  return String(Math.round(n));
};

const getSignalPalette = (signal) => {
  switch (signal) {
    case 'STRONG BUY':
      return { bg: 'rgba(16, 185, 129, 0.20)', border: '#10B981', text: '#34D399' };
    case 'BUY':
      return { bg: 'rgba(52, 211, 153, 0.14)', border: '#34D399', text: '#6EE7B7' };
    case 'HOLD':
      return { bg: 'rgba(56, 189, 248, 0.14)', border: '#38BDF8', text: '#7DD3FC' };
    case 'SELL':
      return { bg: 'rgba(251, 146, 60, 0.16)', border: '#FB923C', text: '#FDBA74' };
    case 'STRONG SELL':
      return { bg: 'rgba(239, 68, 68, 0.20)', border: '#EF4444', text: '#FCA5A5' };
    case 'WAIT':
    default:
      return { bg: 'rgba(245, 158, 11, 0.16)', border: '#F59E0B', text: '#FCD34D' };
  }
};

// Market status pill palette (tone from getIndianMarketStatus)
// open = emerald (live), pre = amber (about to open), closed = neutral slate (inactive)
const STATUS_TONES = {
  open: {
    pill: {
      backgroundColor: 'rgba(16, 185, 129, 0.14)',
      borderColor: 'rgba(16, 185, 129, 0.45)',
    },
    dot: '#10B981',
    text: '#34D399',
  },
  pre: {
    pill: {
      backgroundColor: 'rgba(245, 158, 11, 0.12)',
      borderColor: 'rgba(245, 158, 11, 0.38)',
    },
    dot: '#F59E0B',
    text: '#FBBF24',
  },
  closed: {
    pill: {
      backgroundColor: 'rgba(148, 163, 184, 0.10)',
      borderColor: 'rgba(148, 163, 184, 0.32)',
    },
    dot: '#94A3B8',
    text: '#CBD5E1',
  },
};

export default function StockMarketScreen({ onBack }) {
  const { userScope } = useAuth();
  const { t } = useLanguage();
  const drawer = useDrawer();
  const { openAlertsModal, activeAlertCount, checkPriceAgainstAlerts } = usePriceAlerts();
  const { width: screenWidth } = useWindowDimensions();

  const watchlistStorageKey = `@stock_watchlist_v1_${userScope}`;
  const riskStorageKey = `@stock_risk_config_v1_${userScope}`;
  const portfolioStorageKey = `@stock_portfolio_pos_v1_${userScope}`;

  const [activeTab, setActiveTab] = useState('overview');
  const [exchange, setExchange] = useState('NSE'); // 'NSE' | 'BSE'
  const [overviewSubTab, setOverviewSubTab] = useState('gainers'); // 'gainers' | 'losers' | 'active'

  // Market overview state
  const [overview, setOverview] = useState(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [marketStatus, setMarketStatus] = useState(() => getIndianMarketStatus());

  // Watchlist & search
  const [watchlist, setWatchlist] = useState(['RELIANCE', 'TCS', 'HDFCBANK', 'INFY']);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState(INDIAN_STOCKS.slice(0, 15));
  const [searchFilter, setSearchFilter] = useState('ALL'); // 'ALL' | 'WATCHLIST'
  const [searching, setSearching] = useState(false);

  // Selected stock detailed AI analysis
  const [selectedSymbol, setSelectedSymbol] = useState('RELIANCE');
  const [selectedQuote, setSelectedQuote] = useState(null);
  const [loadingAnalysis, setLoadingAnalysis] = useState(false);
  const [chartOverlay, setChartOverlay] = useState('EMA'); // 'EMA' | 'VWAP' | 'BB'

  // Scanner filter
  const [scannerFilter, setScannerFilter] = useState('ALL');
  const [intradayDropdownOpen, setIntradayDropdownOpen] = useState(false);
  const [intradayPickFilter, setIntradayPickFilter] = useState('ALL'); // 'ALL' | 'UNDER500'

  // Risk Management configuration + calculators + portfolio positions
  const [riskConfig, setRiskConfig] = useState(DEFAULT_RISK_CONFIG);
  const [portfolioPositions, setPortfolioPositions] = useState([]);

  // Calculator local inputs (Section F)
  const [posEntry, setPosEntry] = useState('');
  const [posSl, setPosSl] = useState('');
  const [slEntry, setSlEntry] = useState('');
  const [slValue, setSlValue] = useState('2.0');
  const [slMethod, setSlMethod] = useState('percent'); // 'percent' | 'atr' | 'amount'
  const [slSide, setSlSide] = useState('BUY');
  const [rrEntry, setRrEntry] = useState('');
  const [rrSl, setRrSl] = useState('');
  const [rrT1, setRrT1] = useState('');
  const [rrT2, setRrT2] = useState('');
  const [rrQty, setRrQty] = useState('10');

  // Load persisted user preferences (watchlist, risk profile, open portfolio positions)
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [wlRaw, riskRaw, posRaw] = await Promise.all([
          AsyncStorage.getItem(watchlistStorageKey),
          AsyncStorage.getItem(riskStorageKey),
          AsyncStorage.getItem(portfolioStorageKey),
        ]);
        if (!alive) return;
        if (wlRaw) {
          const parsedWl = JSON.parse(wlRaw);
          if (Array.isArray(parsedWl)) setWatchlist(parsedWl);
        }
        if (riskRaw) {
          const parsedRisk = JSON.parse(riskRaw);
          if (parsedRisk && typeof parsedRisk === 'object') {
            setRiskConfig({ ...DEFAULT_RISK_CONFIG, ...parsedRisk });
          }
        }
        if (posRaw) {
          const parsedPos = JSON.parse(posRaw);
          if (Array.isArray(parsedPos)) setPortfolioPositions(parsedPos);
        }
      } catch (_e) {
        // default state
      }
    })();
    return () => {
      alive = false;
    };
  }, [watchlistStorageKey, riskStorageKey, portfolioStorageKey]);

  // Refresh IST market status clock every 30s
  useEffect(() => {
    const id = setInterval(() => {
      setMarketStatus(getIndianMarketStatus());
    }, 30000);
    return () => clearInterval(id);
  }, []);

  const loadOverview = useCallback(
    async (forceRefresh = false) => {
      setLoadingOverview(true);
      const data = await fetchMarketOverview(exchange, { forceRefresh });
      setOverview(data);
      setMarketStatus(getIndianMarketStatus());
      setLoadingOverview(false);
    },
    [exchange]
  );

  useEffect(() => {
    let alive = true;
    fetchMarketOverview(exchange, { forceRefresh: false }).then((data) => {
      if (!alive) return;
      setOverview(data);
      setMarketStatus(getIndianMarketStatus());
      setLoadingOverview(false);
    });
    return () => {
      alive = false;
    };
  }, [exchange]);

  // Load selected stock quote & 1y history
  const loadSelectedStock = useCallback(
    async (sym, exch, forceRefresh = false) => {
      if (!sym) return;
      setLoadingAnalysis(true);
      const data = await fetchStockQuoteAndHistory(sym, exch, {
        range: '1y',
        interval: '1d',
        forceRefresh,
      });
      setSelectedQuote(data);
      setLoadingAnalysis(false);
      if (data && !data.error && data.price > 0) {
        checkPriceAgainstAlerts(sym, exch, data.price);
      }
    },
    [checkPriceAgainstAlerts]
  );

  useEffect(() => {
    if (!selectedSymbol) return undefined;
    let alive = true;
    fetchStockQuoteAndHistory(selectedSymbol, exchange, {
      range: '1y',
      interval: '1d',
      forceRefresh: false,
    }).then((data) => {
      if (!alive) return;
      setSelectedQuote(data);
      setLoadingAnalysis(false);
      if (data && !data.error && data.price > 0) {
        checkPriceAgainstAlerts(selectedSymbol, exchange, data.price);
      }
    });
    return () => {
      alive = false;
    };
  }, [selectedSymbol, exchange, checkPriceAgainstAlerts]);

  // Sub-second (800ms) live CMP tick for selected stock + Indices + visible stocks
  useEffect(() => {
    let alive = true;
    let timerId = null;
    let tickCount = 0;

    const tick = async () => {
      if (!alive) return;
      if (AppState.currentState === 'active') {
        tickCount += 1;
        try {
          const [liveSelected, liveIndices] = await Promise.all([
            selectedSymbol
              ? fetchFastLiveQuote(selectedSymbol, exchange)
              : Promise.resolve(null),
            fetchFastLiveIndices(),
          ]);
          if (!alive) return;

          if (liveSelected && !liveSelected.error && liveSelected.price > 0) {
            checkPriceAgainstAlerts(selectedSymbol, exchange, liveSelected.price);
            setSelectedQuote((prev) => {
              if (!prev || prev.symbol !== liveSelected.symbol) return prev;
              const nextBars =
                Array.isArray(prev.bars) && prev.bars.length > 0
                  ? [
                      ...prev.bars.slice(0, -1),
                      {
                        ...prev.bars[prev.bars.length - 1],
                        close: liveSelected.price,
                        high: Math.max(
                          prev.bars[prev.bars.length - 1].high,
                          liveSelected.dayHigh || liveSelected.price,
                          liveSelected.price
                        ),
                        low: Math.min(
                          prev.bars[prev.bars.length - 1].low,
                          liveSelected.dayLow || liveSelected.price,
                          liveSelected.price
                        ),
                      },
                    ]
                  : prev.bars;
              return {
                ...prev,
                price: liveSelected.price,
                previousClose: liveSelected.previousClose || prev.previousClose,
                change: liveSelected.change,
                changePct: liveSelected.changePct,
                dayHigh: liveSelected.dayHigh || prev.dayHigh,
                dayLow: liveSelected.dayLow || prev.dayLow,
                volume: liveSelected.volume || prev.volume,
                fetchedAt: Date.now(),
                bars: nextBars,
              };
            });
          }

          // Every 2nd tick (~1.6s), also refresh visible overview/watchlist stocks cleanly
          let batchMap = null;
          if (tickCount % 2 === 0) {
            const visibleSyms = [...watchlist];
            const ovStocks = (overview?.stocks || []).slice(0, 12).map((s) => s.symbol);
            const batchQuotes = await fetchFastQuotesBatch(
              [...visibleSyms, ...ovStocks],
              exchange
            );
            if (!alive) return;
            if (batchQuotes.length > 0) {
              batchMap = new Map(batchQuotes.map((q) => [q.symbol, q]));
            }
          }

          setOverview((prev) => {
            if (!prev) return prev;
            const nextIndices =
              Array.isArray(liveIndices) && liveIndices.length > 0
                ? liveIndices
                : prev.indices;
            const patchList = (list = []) =>
              list.map((s) => {
                const liveMatch =
                  (liveSelected &&
                    liveSelected.symbol === s.symbol &&
                    !liveSelected.error &&
                    liveSelected.price > 0 &&
                    liveSelected) ||
                  (batchMap && batchMap.get(s.symbol));
                if (!liveMatch) return s;
                return {
                  ...s,
                  price: liveMatch.price,
                  change: liveMatch.change,
                  changePct: liveMatch.changePct,
                  dayHigh: liveMatch.dayHigh || s.dayHigh,
                  dayLow: liveMatch.dayLow || s.dayLow,
                  volume: liveMatch.volume || s.volume,
                };
              });
            return {
              ...prev,
              indices: nextIndices,
              stocks: patchList(prev.stocks),
              topGainers: patchList(prev.topGainers),
              topLosers: patchList(prev.topLosers),
              mostActive: patchList(prev.mostActive),
              fetchedAt: Date.now(),
            };
          });
        } catch (_e) {
          // ignore transient network tick error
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSymbol, exchange, checkPriceAgainstAlerts]);

  // Debounced stock search
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(async () => {
      setSearching(true);
      const matches = await searchIndianStocks(searchQuery, exchange);
      if (alive) {
        setSearchResults(matches);
        setSearching(false);
      }
    }, 220);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [searchQuery, exchange]);

  const toggleWatchlist = useCallback(
    (sym) => {
      setWatchlist((prev) => {
        const exists = prev.includes(sym);
        const next = exists ? prev.filter((s) => s !== sym) : [sym, ...prev];
        AsyncStorage.setItem(watchlistStorageKey, JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    [watchlistStorageKey]
  );

  const updateRiskField = useCallback(
    (key, rawValue) => {
      const cleaned = rawValue.replace(/[^0-9.]/g, '');
      const num = parseFloat(cleaned);
      setRiskConfig((prev) => {
        const next = {
          ...prev,
          [key]: Number.isFinite(num) ? num : 0,
        };
        AsyncStorage.setItem(riskStorageKey, JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    [riskStorageKey]
  );

  const openStockAnalysis = useCallback(
    (symbol) => {
      if (symbol !== selectedSymbol) setLoadingAnalysis(true);
      setSelectedSymbol(symbol);
      setActiveTab('analysis');
    },
    [selectedSymbol]
  );

  // Computed AI Analysis for selected stock
  const analysis = useMemo(
    () => analyzeStockTechnicals(selectedQuote, riskConfig),
    [selectedQuote, riskConfig]
  );

  // Automated Scanner over live stocks fetched in overview
  const scannedOpportunities = useMemo(() => {
    if (!overview?.stocks?.length) return [];
    return runStockScanner(overview.stocks, riskConfig, scannerFilter);
  }, [overview, riskConfig, scannerFilter]);

  // Quote map from overview for instant CMP display in Search & Watchlist
  const quoteBySymbol = useMemo(() => {
    const map = {};
    (overview?.stocks || []).forEach((s) => {
      map[s.symbol] = s;
    });
    return map;
  }, [overview]);

  // Add current analyzed stock to Portfolio Risk Tracker
  const handleAddAnalysisToPortfolio = useCallback(() => {
    if (!analysis || analysis.insufficientData) return;
    const item = {
      id: `${analysis.symbol}_${analysis.exchange}_${Date.now()}`,
      symbol: analysis.symbol,
      exchange: analysis.exchange,
      entryPrice: analysis.tradeSetup.entryPrice,
      stopLoss: analysis.tradeSetup.stopLoss,
      target1: analysis.tradeSetup.target1,
      qty: Math.max(1, analysis.tradeSetup.suggestedQty || 1),
      signal: analysis.signal,
    };
    setPortfolioPositions((prev) => {
      const next = [item, ...prev.filter((p) => p.symbol !== item.symbol)];
      AsyncStorage.setItem(portfolioStorageKey, JSON.stringify(next)).catch(() => {});
      return next;
    });
    setActiveTab('risk');
  }, [analysis, portfolioStorageKey]);

  const handleRemovePortfolioPos = useCallback(
    (id) => {
      setPortfolioPositions((prev) => {
        const next = prev.filter((p) => p.id !== id);
        AsyncStorage.setItem(portfolioStorageKey, JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    [portfolioStorageKey]
  );

  const handleClearRiskAndRefresh = useCallback(() => {
    loadOverview(true);
    if (activeTab === 'analysis') {
      loadSelectedStock(selectedSymbol, exchange, true);
    }
  }, [loadOverview, loadSelectedStock, activeTab, selectedSymbol, exchange]);

  // Calculator live results (Section F)
  const calcPosResult = useMemo(
    () =>
      calculatePositionSize({
        capital: riskConfig.tradingCapital,
        riskPct: riskConfig.riskPerTradePct,
        entryPrice: parseFloat(posEntry) || analysis?.cmp || 0,
        stopLoss: parseFloat(posSl) || analysis?.tradeSetup?.stopLoss || 0,
        maxAllocationPct: riskConfig.maxPositionAllocPct,
      }),
    [riskConfig, posEntry, posSl, analysis]
  );

  const calcSlResult = useMemo(
    () =>
      calculateStopLossLevel({
        entryPrice: parseFloat(slEntry) || analysis?.cmp || 0,
        side: slSide,
        method: slMethod,
        value: parseFloat(slValue) || 0,
        atr: analysis?.indicators?.atr || 0,
        qty: Math.max(1, calcPosResult.qty || 1),
      }),
    [slEntry, slSide, slMethod, slValue, analysis, calcPosResult.qty]
  );

  const calcRrResult = useMemo(
    () =>
      calculateRiskReward({
        entryPrice: parseFloat(rrEntry) || analysis?.tradeSetup?.entryPrice || 0,
        stopLoss: parseFloat(rrSl) || analysis?.tradeSetup?.stopLoss || 0,
        target1: parseFloat(rrT1) || analysis?.tradeSetup?.target1 || 0,
        target2: parseFloat(rrT2) || analysis?.tradeSetup?.target2 || 0,
        qty: parseFloat(rrQty) || 10,
      }),
    [rrEntry, rrSl, rrT1, rrT2, rrQty, analysis]
  );

  const portfolioSummary = useMemo(
    () => calculatePortfolioRisk(portfolioPositions, riskConfig),
    [portfolioPositions, riskConfig]
  );

  const intradayGuide = useMemo(
    () => analyzeIntradayGuide(analysis, selectedQuote),
    [analysis, selectedQuote]
  );

  const intradayPicks = useMemo(() => {
    if (!overview?.stocks?.length) return [];
    return runIntradayPicksScanner(overview.stocks, riskConfig);
  }, [overview, riskConfig]);

  // Displayed list in Search tab
  const displayedSearchList = useMemo(() => {
    if (searchFilter === 'WATCHLIST') {
      const q = searchQuery.trim().toUpperCase();
      return watchlist
        .map((sym) => {
          const found = searchResults.find((r) => r.symbol === sym) ||
            INDIAN_STOCKS.find((s) => s.symbol === sym) || {
              symbol: sym,
              name: sym,
              sector: 'Indian Equity',
            };
          return found;
        })
        .filter((s) => !q || s.symbol.includes(q) || s.name.toUpperCase().includes(q));
    }
    return searchResults;
  }, [searchFilter, searchResults, watchlist, searchQuery]);

  // =========================================================================
  // RENDER HELPERS
  // =========================================================================

  const renderExchangeBar = () => {
    const statusTone = STATUS_TONES[marketStatus.tone] || STATUS_TONES.closed;

    return (
      <View style={styles.topControlBar}>
        {/* NSE / BSE Switch */}
        <View style={styles.exchangeSwitch}>
          {['NSE', 'BSE'].map((ex) => {
            const active = exchange === ex;
            return (
              <TouchableOpacity
                key={ex}
                onPress={() => {
                  if (ex !== exchange) {
                    setLoadingOverview(true);
                    setLoadingAnalysis(true);
                    setExchange(ex);
                  }
                }}
                style={[styles.exchangeBtn, active && styles.exchangeBtnActive]}
                activeOpacity={0.8}
              >
                <Text style={[styles.exchangeBtnText, active && styles.exchangeBtnTextActive]}>
                  {ex}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Market Open / Pre-Open / Closed Status Pill */}
        <View style={[styles.marketStatusPill, statusTone.pill]}>
          <View style={[styles.statusDot, { backgroundColor: statusTone.dot }]} />
          <Text
            style={[styles.marketStatusText, { color: statusTone.text }]}
            numberOfLines={1}
          >
            {marketStatus.label}
          </Text>
        </View>
      </View>
    );
  };

  const renderTabBar = () => (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.tabScroll}
      contentContainerStyle={styles.tabContainer}
    >
      {TABS.map((tab) => {
        const active = activeTab === tab.id;
        return (
          <TouchableOpacity
            key={tab.id}
            style={[styles.tabPill, active && styles.tabPillActive]}
            onPress={() => setActiveTab(tab.id)}
            activeOpacity={0.8}
          >
            <MaterialCommunityIcons
              name={tab.icon}
              size={15}
              color={active ? '#030712' : '#94A3B8'}
            />
            <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );

  const renderOverviewTab = () => {
    const nifty = overview?.indices?.find((i) => i.id === 'NIFTY50');
    const sensex = overview?.indices?.find((i) => i.id === 'SENSEX');
    const breadth = overview?.breadth;

    const activeList =
      overviewSubTab === 'gainers'
        ? overview?.topGainers || []
        : overviewSubTab === 'losers'
        ? overview?.topLosers || []
        : overview?.mostActive || [];

    return (
      <View style={styles.sectionStack}>
        {/* Status & Offline Banner */}
        <View style={styles.sessionSubRow}>
          <Text style={styles.sessionSubText}>{marketStatus.subtext}</Text>
          {overview?.isStale && (
            <Text style={styles.staleBadge}>Cached Snapshot</Text>
          )}
        </View>

        {overview?.error && (
          <View style={styles.errorBox}>
            <Ionicons name="cloud-offline-outline" size={20} color="#F87171" />
            <View style={{ flex: 1 }}>
              <Text style={styles.errorTitle}>Live Market Feed Unreachable</Text>
              <Text style={styles.errorDesc}>
                {overview.errorMessage || 'Check internet connection to load live NSE/BSE prices.'}
              </Text>
            </View>
            <TouchableOpacity style={styles.retryBtn} onPress={() => loadOverview(true)}>
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* NIFTY 50 & SENSEX Cards */}
        <View style={styles.indicesRow}>
          {[
            { label: 'NIFTY 50', ex: 'NSE', data: nifty },
            { label: 'SENSEX', ex: 'BSE', data: sensex },
          ].map(({ label, ex, data }) => {
            const up = (data?.change || 0) >= 0;
            return (
              <LinearGradient
                key={label}
                colors={
                  up
                    ? ['rgba(16, 185, 129, 0.14)', 'rgba(15, 23, 42, 0.92)']
                    : ['rgba(239, 68, 68, 0.14)', 'rgba(15, 23, 42, 0.92)']
                }
                style={styles.indexCard}
              >
                <View style={styles.indexHeader}>
                  <Text style={styles.indexName}>{label}</Text>
                  <View style={styles.miniExTag}>
                    <Text style={styles.miniExText}>{ex}</Text>
                  </View>
                </View>
                <Text style={styles.indexPrice}>
                  {data?.price != null
                    ? data.price.toLocaleString('en-IN', { maximumFractionDigits: 2 })
                    : loadingOverview
                    ? 'Loading...'
                    : '--'}
                </Text>
                {data?.price != null && (
                  <View style={styles.indexChangeRow}>
                    <Ionicons
                      name={up ? 'caret-up' : 'caret-down'}
                      size={13}
                      color={up ? '#34D399' : '#F87171'}
                    />
                    <Text
                      style={[
                        styles.indexChangeText,
                        { color: up ? '#34D399' : '#F87171' },
                      ]}
                    >
                      {up ? '+' : ''}
                      {data.change.toFixed(2)} ({up ? '+' : ''}
                      {data.changePct.toFixed(2)}%)
                    </Text>
                  </View>
                )}
              </LinearGradient>
            );
          })}
        </View>

        {/* Market Trends & Advance/Decline Breadth Card */}
        {breadth && breadth.total > 0 && (
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardTitle}>Market Trends ({exchange})</Text>
              <View style={styles.trendChip}>
                <Text style={styles.trendChipText}>{breadth.marketTrend}</Text>
              </View>
            </View>
            <View style={styles.breadthBar}>
              <View
                style={[
                  styles.breadthAdv,
                  { flex: Math.max(breadth.advances, 0.2) },
                ]}
              />
              <View
                style={[
                  styles.breadthDec,
                  { flex: Math.max(breadth.declines, 0.2) },
                ]}
              />
            </View>
            <View style={styles.breadthLegend}>
              <Text style={styles.advText}>▲ Advances: {breadth.advances}</Text>
              <Text style={styles.flatText}>• Unchanged: {breadth.unchanged}</Text>
              <Text style={styles.decText}>▼ Declines: {breadth.declines}</Text>
            </View>
          </View>
        )}

        {/* Watchlist Quick Access */}
        {watchlist.length > 0 && (
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.cardTitle}>Your Watchlist</Text>
              <TouchableOpacity onPress={() => { setSearchFilter('WATCHLIST'); setActiveTab('search'); }}>
                <Text style={styles.linkText}>Manage</Text>
              </TouchableOpacity>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
              {watchlist.map((sym) => {
                const q = quoteBySymbol[sym];
                const up = (q?.changePct || 0) >= 0;
                return (
                  <TouchableOpacity
                    key={sym}
                    style={styles.watchChip}
                    onPress={() => openStockAnalysis(sym)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.watchChipSym}>{sym}</Text>
                    <Text style={styles.watchChipPrice}>
                      {q?.price ? `₹${q.price.toFixed(1)}` : 'Tap AI'}
                    </Text>
                    {q?.changePct != null && (
                      <Text style={{ fontSize: 10.5, fontWeight: '700', color: up ? '#34D399' : '#F87171' }}>
                        {up ? '+' : ''}{q.changePct.toFixed(2)}%
                      </Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* Top Gainers / Top Losers / Most Active Switch */}
        <View style={styles.card}>
          <View style={styles.segmentRow}>
            {[
              { id: 'gainers', label: 'Top Gainers' },
              { id: 'losers', label: 'Top Losers' },
              { id: 'active', label: 'Most Active' },
            ].map((seg) => {
              const active = overviewSubTab === seg.id;
              return (
                <TouchableOpacity
                  key={seg.id}
                  style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                  onPress={() => setOverviewSubTab(seg.id)}
                >
                  <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                    {seg.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {loadingOverview && activeList.length === 0 ? (
            <View style={styles.loadingBlock}>
              <ActivityIndicator color="#10B981" size="small" />
              <Text style={styles.loadingText}>Fetching live {exchange} market movers...</Text>
            </View>
          ) : activeList.length === 0 ? (
            <Text style={styles.emptyNote}>
              No stocks in this category right now. Pull or tap refresh.
            </Text>
          ) : (
            activeList.map((stock) => {
              const up = stock.change >= 0;
              return (
                <TouchableOpacity
                  key={stock.symbol}
                  style={styles.moverRow}
                  onPress={() => openStockAnalysis(stock.symbol)}
                  activeOpacity={0.8}
                >
                  <View style={{ flex: 1 }}>
                    <View style={styles.moverTitleRow}>
                      <Text style={styles.moverSym}>{stock.symbol}</Text>
                      <Text style={styles.moverEx}>{stock.exchange}</Text>
                    </View>
                    <Text style={styles.moverName} numberOfLines={1}>
                      {stock.name}
                    </Text>
                    <Text style={styles.moverVol}>
                      Vol: {formatCompactVolume(stock.volume)}
                    </Text>
                  </View>

                  <View style={styles.moverRight}>
                    <Text style={styles.moverPrice}>{formatINR(stock.price)}</Text>
                    <View
                      style={[
                        styles.pctBadge,
                        { backgroundColor: up ? 'rgba(16, 185, 129, 0.16)' : 'rgba(239, 68, 68, 0.16)' },
                      ]}
                    >
                      <Text style={[styles.pctBadgeText, { color: up ? '#34D399' : '#F87171' }]}>
                        {up ? '+' : ''}
                        {stock.changePct.toFixed(2)}%
                      </Text>
                    </View>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color="#64748B" style={{ marginLeft: 6 }} />
                </TouchableOpacity>
              );
            })
          )}
        </View>
      </View>
    );
  };

  const renderSearchTab = () => (
    <View style={styles.sectionStack}>
      {/* Search Bar */}
      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color="#94A3B8" style={{ marginRight: 8 }} />
        <TextInput
          style={styles.searchInput}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={`Search ${exchange} stock name or symbol (e.g. RELIANCE, TCS)`}
          placeholderTextColor={Colors.placeholderHint}
          autoCapitalize="characters"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={HIT_SLOP}>
            <Ionicons name="close-circle" size={18} color="#64748B" />
          </TouchableOpacity>
        )}
      </View>

      {/* Filter: All vs Watchlist */}
      <View style={styles.filterRow}>
        {[
          { id: 'ALL', label: `All ${exchange} Stocks` },
          { id: 'WATCHLIST', label: `Watchlist (${watchlist.length})` },
        ].map((f) => {
          const active = searchFilter === f.id;
          return (
            <TouchableOpacity
              key={f.id}
              style={[styles.chipFilter, active && styles.chipFilterActive]}
              onPress={() => setSearchFilter(f.id)}
            >
              <Text style={[styles.chipFilterText, active && styles.chipFilterTextActive]}>
                {f.label}
              </Text>
            </TouchableOpacity>
          );
        })}
        {searching && <ActivityIndicator size="small" color="#10B981" style={{ marginLeft: 'auto' }} />}
      </View>

      {displayedSearchList.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.emptyNote}>No matching NSE/BSE stocks found.</Text>
        </View>
      ) : (
        displayedSearchList.map((item) => {
          const isStarred = watchlist.includes(item.symbol);
          const q = quoteBySymbol[item.symbol];
          const up = (q?.changePct || 0) >= 0;

          return (
            <TouchableOpacity
              key={item.symbol}
              style={styles.searchCard}
              onPress={() => openStockAnalysis(item.symbol)}
              activeOpacity={0.85}
            >
              <View style={{ flex: 1 }}>
                <View style={styles.moverTitleRow}>
                  <Text style={styles.moverSym}>{item.symbol}</Text>
                  <Text style={styles.moverEx}>{exchange}</Text>
                  {item.bseCode ? <Text style={styles.bseCodeTag}>BSE:{item.bseCode}</Text> : null}
                </View>
                <Text style={styles.moverName} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.sectorLabel}>{item.sector}</Text>
              </View>

              <View style={styles.searchCardRight}>
                {q ? (
                  <View style={{ alignItems: 'flex-end', marginRight: 10 }}>
                    <Text style={styles.moverPrice}>{formatINR(q.price)}</Text>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: up ? '#34D399' : '#F87171' }}>
                      {up ? '+' : ''}
                      {q.changePct.toFixed(2)}%
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.tapAnalyzeHint}>Analyze →</Text>
                )}

                <TouchableOpacity
                  onPress={() => toggleWatchlist(item.symbol)}
                  hitSlop={HIT_SLOP}
                  style={styles.starBtn}
                >
                  <Ionicons
                    name={isStarred ? 'star' : 'star-outline'}
                    size={20}
                    color={isStarred ? '#FBBF24' : '#64748B'}
                  />
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          );
        })
      )}
    </View>
  );

  const renderAnalysisTab = () => {
    const isStarred = watchlist.includes(selectedSymbol);
    const sigPalette = getSignalPalette(analysis.signal);
    const up = (analysis.change || 0) >= 0;
    const isActionable = analysis.signal !== 'WAIT';

    return (
      <View style={styles.sectionStack}>
        {/* Quick Stock Switcher Strip */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {Array.from(new Set([selectedSymbol, ...watchlist, 'RELIANCE', 'TCS', 'HDFCBANK', 'SBIN', 'INFY']))
            .slice(0, 10)
            .map((sym) => {
              const active = sym === selectedSymbol;
              return (
                <TouchableOpacity
                  key={sym}
                  style={[styles.quickSymChip, active && styles.quickSymChipActive]}
                  onPress={() => {
                    if (sym !== selectedSymbol) {
                      setLoadingAnalysis(true);
                      setSelectedSymbol(sym);
                    }
                  }}
                >
                  <Text style={[styles.quickSymText, active && styles.quickSymTextActive]}>
                    {sym}
                  </Text>
                </TouchableOpacity>
              );
            })}
        </ScrollView>

        {loadingAnalysis ? (
          <View style={[styles.card, styles.loadingBlock]}>
            <ActivityIndicator size="large" color="#10B981" />
            <Text style={styles.loadingText}>
              Analyzing {selectedSymbol} ({exchange}) OHLCV, RSI, MACD, EMA, VWAP & Price Action...
            </Text>
          </View>
        ) : analysis.insufficientData ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={22} color="#F59E0B" />
            <View style={{ flex: 1 }}>
              <Text style={styles.errorTitle}>
                {selectedQuote?.error ? 'Market Feed Error' : 'Insufficient Historical Data'}
              </Text>
              <Text style={styles.errorDesc}>
                {selectedQuote?.errorMessage || analysis.explanations?.[0]}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => loadSelectedStock(selectedSymbol, exchange, true)}
            >
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {/* Main Stock Quote + Signal Card */}
            <LinearGradient
              colors={['#0F172A', '#111C2E', '#0B1324']}
              style={styles.analysisHeroCard}
            >
              <View style={styles.analysisHeader}>
                <View style={{ flex: 1 }}>
                  <View style={styles.moverTitleRow}>
                    <Text style={styles.heroSymbol}>{analysis.symbol}</Text>
                    <View style={styles.miniExTag}>
                      <Text style={styles.miniExText}>{analysis.exchange}</Text>
                    </View>
                    {analysis.isStale && <Text style={styles.staleBadge}>Cached</Text>}
                  </View>
                  <Text style={styles.heroCompany} numberOfLines={2}>
                    {analysis.name}
                  </Text>
                  <Text style={styles.sectorLabel}>{analysis.sector} · {analysis.trendLabel}</Text>
                </View>

                <TouchableOpacity
                  onPress={() => toggleWatchlist(analysis.symbol)}
                  style={styles.starBtnLarge}
                  hitSlop={HIT_SLOP}
                >
                  <Ionicons
                    name={isStarred ? 'star' : 'star-outline'}
                    size={22}
                    color={isStarred ? '#FBBF24' : '#94A3B8'}
                  />
                </TouchableOpacity>
              </View>

              <View style={styles.priceHeroRow}>
                <View style={styles.priceHeroLeft}>
                  <Text style={styles.cmpBig}>{formatINR(analysis.cmp)}</Text>
                  <Text style={[styles.cmpChange, { color: up ? '#34D399' : '#F87171' }]}>
                    {up ? '▲ +' : '▼ '}
                    {analysis.change.toFixed(2)} ({up ? '+' : ''}
                    {analysis.changePct.toFixed(2)}%) · Day H/L: ₹{analysis.dayHigh} / ₹{analysis.dayLow}
                  </Text>
                </View>

                <View
                  style={[
                    styles.signalBadgeBig,
                    { backgroundColor: sigPalette.bg, borderColor: sigPalette.border },
                  ]}
                >
                  <Text style={[styles.signalBadgeText, { color: sigPalette.text }]}>
                    {analysis.signal}
                  </Text>
                  <Text style={styles.confidenceSub}>
                    Confidence: {analysis.confidence}%
                  </Text>
                </View>
              </View>
            </LinearGradient>

            {/* Price Chart + Indicator Overlay */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.cardTitle}>Price Action Chart (60 Days)</Text>
                <View style={styles.overlayTabs}>
                  {['EMA', 'VWAP', 'BB'].map((ov) => (
                    <TouchableOpacity
                      key={ov}
                      style={[styles.ovBtn, chartOverlay === ov && styles.ovBtnActive]}
                      onPress={() => setChartOverlay(ov)}
                    >
                      <Text style={[styles.ovText, chartOverlay === ov && styles.ovTextActive]}>
                        {ov}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
              <StockMiniChart
                series={analysis.series}
                tradeSetup={analysis.tradeSetup}
                signal={analysis.signal}
                overlay={chartOverlay}
                width={Math.min(screenWidth - 56, 460)}
                height={180}
              />
            </View>

            {/* Section D: Smart Buy / Sell / Wait Recommendation Card */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.cardTitle}>Smart Trade Plan & Sizing</Text>
                <Text style={styles.rrBadge}>
                  R:R 1 : {analysis.tradeSetup.riskRewardRatio}
                </Text>
              </View>

              {analysis.signal === 'WAIT' ? (
                <View style={styles.waitNotice}>
                  <Ionicons name="hourglass-outline" size={18} color="#FBBF24" />
                  <Text style={styles.waitNoticeText}>
                    Signal is WAIT — Current indicators or Risk/Reward do not justify a forced trade. Key reference levels are shown below for watchlist planning only.
                  </Text>
                </View>
              ) : null}

              <View style={styles.setupGrid}>
                <View style={styles.setupCell}>
                  <Text style={styles.setupLabel}>
                    {isActionable ? 'Entry Range' : 'Trigger Zone'}
                  </Text>
                  <Text style={styles.setupVal}>
                    ₹{analysis.tradeSetup.entryLow} – ₹{analysis.tradeSetup.entryHigh}
                  </Text>
                </View>
                <View style={styles.setupCell}>
                  <Text style={styles.setupLabel}>Stop Loss</Text>
                  <Text style={[styles.setupVal, { color: '#F87171' }]}>
                    {formatINR(analysis.tradeSetup.stopLoss)}
                  </Text>
                </View>
                <View style={styles.setupCell}>
                  <Text style={styles.setupLabel}>Target 1</Text>
                  <Text style={[styles.setupVal, { color: '#34D399' }]}>
                    {formatINR(analysis.tradeSetup.target1)}
                  </Text>
                </View>
                <View style={styles.setupCell}>
                  <Text style={styles.setupLabel}>Target 2</Text>
                  <Text style={[styles.setupVal, { color: '#10B981' }]}>
                    {formatINR(analysis.tradeSetup.target2)}
                  </Text>
                </View>
              </View>

              {/* Position Size & Profit/Loss Projections */}
              <View style={styles.riskSyncBox}>
                <View style={styles.riskSyncRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.setupLabel}>Suggested Qty ({riskConfig.riskPerTradePct}% Risk)</Text>
                    <Text style={styles.qtyHighlight}>
                      {analysis.tradeSetup.suggestedQty} Shares
                    </Text>
                    <Text style={styles.capReqText}>
                      Capital Needed: {formatINR(analysis.tradeSetup.capitalRequired)} ({analysis.tradeSetup.allocationPct}%)
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.profitLabel}>
                      Potential Profit (T1): +{formatINR(analysis.tradeSetup.potentialProfit1)}
                    </Text>
                    <Text style={styles.profitLabel}>
                      Potential Profit (T2): +{formatINR(analysis.tradeSetup.potentialProfit2)}
                    </Text>
                    <Text style={styles.lossLabel}>
                      Potential Loss (SL): -{formatINR(analysis.tradeSetup.potentialLoss)}
                    </Text>
                  </View>
                </View>

                <Text style={styles.validityText}>
                  <Text style={{ fontWeight: '800', color: '#E2E8F0' }}>Validity: </Text>
                  {analysis.validity}
                </Text>

                <TouchableOpacity
                  style={styles.trackPosBtn}
                  onPress={handleAddAnalysisToPortfolio}
                  activeOpacity={0.85}
                >
                  <Ionicons name="shield-checkmark-outline" size={16} color="#030712" />
                  <Text style={styles.trackPosBtnText}>Add to Risk Lab Portfolio</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Section C: AI Indicators Matrix */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Technical Indicator Matrix</Text>
              <View style={styles.indGrid}>
                {[
                  {
                    k: 'RSI (14)',
                    v: `${analysis.indicators.rsi}`,
                    sub:
                      analysis.indicators.rsi > 70
                        ? 'Overbought'
                        : analysis.indicators.rsi < 30
                        ? 'Oversold'
                        : 'Normal / Momentum',
                  },
                  {
                    k: 'MACD (12,26,9)',
                    v: `${analysis.indicators.macd}`,
                    sub: `Sig ${analysis.indicators.macdSignal} · Hist ${analysis.indicators.macdHist}`,
                  },
                  {
                    k: 'VWAP (20D)',
                    v: formatINR(analysis.indicators.vwap),
                    sub: analysis.cmp >= analysis.indicators.vwap ? 'Price Above VWAP' : 'Price Below VWAP',
                  },
                  {
                    k: 'ATR (14)',
                    v: formatINR(analysis.indicators.atr),
                    sub: `${analysis.indicators.atrPct}% daily volatility`,
                  },
                  {
                    k: 'EMA 20 / 50',
                    v: `₹${Math.round(analysis.indicators.ema20)} / ₹${Math.round(analysis.indicators.ema50)}`,
                    sub: `EMA9: ₹${Math.round(analysis.indicators.ema9)} · EMA200: ₹${Math.round(analysis.indicators.ema200)}`,
                  },
                  {
                    k: 'SMA 20 / 50 / 200',
                    v: `₹${Math.round(analysis.indicators.sma20)} / ₹${Math.round(analysis.indicators.sma50)}`,
                    sub: `SMA200: ₹${Math.round(analysis.indicators.sma200)}`,
                  },
                  {
                    k: 'Bollinger (20,2)',
                    v: `₹${Math.round(analysis.indicators.bbLower)} – ₹${Math.round(analysis.indicators.bbUpper)}`,
                    sub: `Width: ${analysis.indicators.bbBandwidth}%`,
                  },
                  {
                    k: 'Volume Activity',
                    v: `${analysis.volumeRatio}x Avg`,
                    sub: `${formatCompactVolume(analysis.volume)} vs ${formatCompactVolume(analysis.avgVolume20)}`,
                  },
                  {
                    k: 'Support (S1 / S2)',
                    v: `₹${analysis.supportResistance.s1} / ₹${analysis.supportResistance.s2}`,
                    sub: `Pivot: ₹${analysis.supportResistance.pivot}`,
                  },
                  {
                    k: 'Resistance (R1 / R2)',
                    v: `₹${analysis.supportResistance.r1} / ₹${analysis.supportResistance.r2}`,
                    sub: `20D H/L: ₹${analysis.supportResistance.high20}/₹${analysis.supportResistance.low20}`,
                  },
                ].map((ind) => (
                  <View key={ind.k} style={styles.indCell}>
                    <Text style={styles.indKey}>{ind.k}</Text>
                    <Text style={styles.indVal} numberOfLines={1}>{ind.v}</Text>
                    <Text style={styles.indSub} numberOfLines={1}>{ind.sub}</Text>
                  </View>
                ))}
              </View>

              {/* Price Action + Explanations */}
              <View style={styles.explainWrap}>
                <Text style={styles.explainTitle}>
                  Price Action: {analysis.priceAction.pattern} ({analysis.priceAction.bias})
                </Text>
                {analysis.explanations.map((line, i) => (
                  <View key={i} style={styles.explainRow}>
                    <Text style={styles.explainBullet}>•</Text>
                    <Text style={styles.explainText}>{line}</Text>
                  </View>
                ))}
              </View>
            </View>

            {/* Mandatory Disclaimer */}
            <View style={styles.disclaimerBox}>
              <Ionicons name="information-circle-outline" size={16} color="#94A3B8" />
              <Text style={styles.disclaimerText}>
                Quantitative technical analysis based on historical NSE/BSE market data. Stocks involve market risk; no returns or profits are guaranteed. Always verify with your risk tolerance.
              </Text>
            </View>
          </>
        )}
      </View>
    );
  };

  const renderScannerTab = () => (
    <View style={styles.sectionStack}>
      {/* Horizontal Scanner Filter Chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
      >
        {SCANNER_FILTERS.map((f) => {
          const active = scannerFilter === f.id;
          return (
            <TouchableOpacity
              key={f.id}
              style={[styles.chipFilter, active && styles.chipFilterActive]}
              onPress={() => setScannerFilter(f.id)}
            >
              <Text style={[styles.chipFilterText, active && styles.chipFilterTextActive]}>
                {f.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {loadingOverview && scannedOpportunities.length === 0 ? (
        <View style={[styles.card, styles.loadingBlock]}>
          <ActivityIndicator size="small" color="#10B981" />
          <Text style={styles.loadingText}>Running multi-factor NSE/BSE technical scan...</Text>
        </View>
      ) : scannedOpportunities.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.emptyNote}>
            No {exchange} stocks currently pass this strict scanner criterion. Switch filter or refresh market data.
          </Text>
        </View>
      ) : (
        scannedOpportunities.map((item, idx) => {
          const sigPal = getSignalPalette(item.signal);
          const up = item.changePct >= 0;
          const tags = [];
          if (item.scannerFlags.bullishTrend) tags.push('Bullish Trend');
          if (item.scannerFlags.breakoutOpportunity) tags.push('Breakout');
          if (item.scannerFlags.unusualVolume) tags.push(`${item.volumeRatio}x Vol`);
          if (item.scannerFlags.maCrossover) tags.push('MA Cross');
          if (item.scannerFlags.favorableRR) tags.push(`R:R ${item.tradeSetup.riskRewardRatio}`);

          return (
            <TouchableOpacity
              key={item.symbol}
              style={styles.scannerCard}
              onPress={() => openStockAnalysis(item.symbol)}
              activeOpacity={0.85}
            >
              <View style={styles.scannerTopRow}>
                <View style={styles.rankBadge}>
                  <Text style={styles.rankText}>#{idx + 1}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.moverSym}>{item.symbol} · {item.exchange}</Text>
                  <Text style={styles.moverName} numberOfLines={1}>{item.name}</Text>
                </View>
                <View
                  style={[
                    styles.smallSigBadge,
                    { backgroundColor: sigPal.bg, borderColor: sigPal.border },
                  ]}
                >
                  <Text style={[styles.smallSigText, { color: sigPal.text }]}>
                    {item.signal} ({item.confidence}%)
                  </Text>
                </View>
              </View>

              <View style={styles.scannerMidRow}>
                <Text style={styles.scannerStat}>
                  CMP: <Text style={styles.scannerBold}>{formatINR(item.cmp)}</Text>{' '}
                  <Text style={{ color: up ? '#34D399' : '#F87171', fontWeight: '700' }}>
                    ({up ? '+' : ''}{item.changePct.toFixed(2)}%)
                  </Text>
                </Text>
                <Text style={styles.scannerStat}>
                  RSI: <Text style={styles.scannerBold}>{item.indicators.rsi}</Text>
                </Text>
                <Text style={styles.scannerStat}>
                  T1: <Text style={{ color: '#34D399', fontWeight: '800' }}>₹{item.tradeSetup.target1}</Text>
                </Text>
                <Text style={styles.scannerStat}>
                  SL: <Text style={{ color: '#F87171', fontWeight: '800' }}>₹{item.tradeSetup.stopLoss}</Text>
                </Text>
              </View>

              {tags.length > 0 && (
                <View style={styles.tagWrap}>
                  {tags.slice(0, 4).map((tg) => (
                    <View key={tg} style={styles.scanTag}>
                      <Text style={styles.scanTagText}>{tg}</Text>
                    </View>
                  ))}
                </View>
              )}
            </TouchableOpacity>
          );
        })
      )}
    </View>
  );

  const renderRiskTab = () => (
    <View style={styles.sectionStack}>
      {/* Capital & Risk Configuration Card */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Capital & Risk Parameters</Text>
        <View style={styles.riskInputGrid}>
          <View style={styles.riskField}>
            <Text style={styles.inputLabel}>Trading Capital (₹)</Text>
            <TextInput
              style={styles.numInput}
              keyboardType="numeric"
              value={String(riskConfig.tradingCapital || '')}
              onChangeText={(v) => updateRiskField('tradingCapital', v)}
              placeholder="100000"
              placeholderTextColor={Colors.placeholderHint}
            />
          </View>
          <View style={styles.riskField}>
            <Text style={styles.inputLabel}>Risk / Trade (%)</Text>
            <TextInput
              style={styles.numInput}
              keyboardType="numeric"
              value={String(riskConfig.riskPerTradePct || '')}
              onChangeText={(v) => updateRiskField('riskPerTradePct', v)}
              placeholder="1.0"
              placeholderTextColor={Colors.placeholderHint}
            />
          </View>
          <View style={styles.riskField}>
            <Text style={styles.inputLabel}>Max Daily Loss (%)</Text>
            <TextInput
              style={styles.numInput}
              keyboardType="numeric"
              value={String(riskConfig.maxDailyLossPct || '')}
              onChangeText={(v) => updateRiskField('maxDailyLossPct', v)}
              placeholder="3.0"
              placeholderTextColor={Colors.placeholderHint}
            />
          </View>
          <View style={styles.riskField}>
            <Text style={styles.inputLabel}>Max Portfolio Risk (%)</Text>
            <TextInput
              style={styles.numInput}
              keyboardType="numeric"
              value={String(riskConfig.maxPortfolioRiskPct || '')}
              onChangeText={(v) => updateRiskField('maxPortfolioRiskPct', v)}
              placeholder="6.0"
              placeholderTextColor={Colors.placeholderHint}
            />
          </View>
        </View>

        {/* Maximum Daily Loss Guard Summary */}
        <View style={styles.dailyGuardBox}>
          <View style={styles.guardStat}>
            <Text style={styles.guardLabel}>Max Risk / Trade</Text>
            <Text style={styles.guardVal}>{formatINR(portfolioSummary.riskPerTradeAmt)}</Text>
          </View>
          <View style={styles.guardStat}>
            <Text style={styles.guardLabel}>Max Daily Loss Limit</Text>
            <Text style={[styles.guardVal, { color: '#F87171' }]}>
              {formatINR(portfolioSummary.maxDailyLossAmt)}
            </Text>
          </View>
          <View style={styles.guardStat}>
            <Text style={styles.guardLabel}>Stop-Out Trades / Day</Text>
            <Text style={styles.guardVal}>{portfolioSummary.maxDailyLossTrades} Losses</Text>
          </View>
        </View>
      </View>

      {/* 1. Position Size Calculator */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Position Size Calculator</Text>
        <View style={styles.riskInputGrid}>
          <View style={styles.riskField}>
            <Text style={styles.inputLabel}>Entry Price (₹)</Text>
            <TextInput
              style={styles.numInput}
              keyboardType="numeric"
              value={posEntry}
              onChangeText={setPosEntry}
              placeholder={analysis?.cmp ? String(analysis.cmp) : '1500'}
              placeholderTextColor={Colors.placeholderHint}
            />
          </View>
          <View style={styles.riskField}>
            <Text style={styles.inputLabel}>Stop Loss (₹)</Text>
            <TextInput
              style={styles.numInput}
              keyboardType="numeric"
              value={posSl}
              onChangeText={setPosSl}
              placeholder={analysis?.tradeSetup?.stopLoss ? String(analysis.tradeSetup.stopLoss) : '1450'}
              placeholderTextColor={Colors.placeholderHint}
            />
          </View>
        </View>
        <View style={styles.calcOutputRow}>
          <View style={styles.calcOutItem}>
            <Text style={styles.calcOutLabel}>Optimal Qty</Text>
            <Text style={styles.calcOutVal}>{calcPosResult.qty} Shares</Text>
          </View>
          <View style={styles.calcOutItem}>
            <Text style={styles.calcOutLabel}>Capital Used</Text>
            <Text style={styles.calcOutVal}>
              {formatINR(calcPosResult.capitalAllocated)} ({calcPosResult.allocationPct}%)
            </Text>
          </View>
          <View style={styles.calcOutItem}>
            <Text style={styles.calcOutLabel}>Risk Amount</Text>
            <Text style={[styles.calcOutVal, { color: '#F87171' }]}>
              {formatINR(calcPosResult.maxLossAmount)}
            </Text>
          </View>
        </View>
      </View>

      {/* 2. Stop Loss Calculator */}
      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <Text style={styles.cardTitle}>Stop Loss Calculator</Text>
          <View style={styles.miniToggle}>
            {['BUY', 'SELL'].map((sd) => (
              <TouchableOpacity
                key={sd}
                style={[styles.ovBtn, slSide === sd && styles.ovBtnActive]}
                onPress={() => setSlSide(sd)}
              >
                <Text style={[styles.ovText, slSide === sd && styles.ovTextActive]}>{sd}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.segmentRow}>
          {[
            { id: 'percent', label: '% Risk' },
            { id: 'atr', label: 'ATR Multi' },
            { id: 'amount', label: 'Max ₹ Loss' },
          ].map((m) => (
            <TouchableOpacity
              key={m.id}
              style={[styles.segmentBtn, slMethod === m.id && styles.segmentBtnActive]}
              onPress={() => setSlMethod(m.id)}
            >
              <Text style={[styles.segmentText, slMethod === m.id && styles.segmentTextActive]}>
                {m.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.riskInputGrid}>
          <View style={styles.riskField}>
            <Text style={styles.inputLabel}>Entry Price (₹)</Text>
            <TextInput
              style={styles.numInput}
              keyboardType="numeric"
              value={slEntry}
              onChangeText={setSlEntry}
              placeholder={analysis?.cmp ? String(analysis.cmp) : '1500'}
              placeholderTextColor={Colors.placeholderHint}
            />
          </View>
          <View style={styles.riskField}>
            <Text style={styles.inputLabel}>
              {slMethod === 'percent' ? 'Risk (%)' : slMethod === 'atr' ? 'ATR Multiplier' : 'Max Loss (₹)'}
            </Text>
            <TextInput
              style={styles.numInput}
              keyboardType="numeric"
              value={slValue}
              onChangeText={setSlValue}
              placeholder="2.0"
              placeholderTextColor={Colors.placeholderHint}
            />
          </View>
        </View>

        <View style={styles.calcOutputRow}>
          <View style={styles.calcOutItem}>
            <Text style={styles.calcOutLabel}>Calculated Stop Loss</Text>
            <Text style={[styles.calcOutVal, { color: '#F87171' }]}>
              {formatINR(calcSlResult.stopLoss)}
            </Text>
          </View>
          <View style={styles.calcOutItem}>
            <Text style={styles.calcOutLabel}>Distance</Text>
            <Text style={styles.calcOutVal}>
              {formatINR(calcSlResult.distance)} ({calcSlResult.distancePct}%)
            </Text>
          </View>
        </View>
      </View>

      {/* 3. Risk / Reward Calculator */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Risk / Reward Calculator</Text>
        <View style={styles.riskInputGrid}>
          <View style={styles.riskField}>
            <Text style={styles.inputLabel}>Entry (₹)</Text>
            <TextInput
              style={styles.numInput}
              keyboardType="numeric"
              value={rrEntry}
              onChangeText={setRrEntry}
              placeholder={analysis?.tradeSetup?.entryPrice ? String(analysis.tradeSetup.entryPrice) : '1500'}
              placeholderTextColor={Colors.placeholderHint}
            />
          </View>
          <View style={styles.riskField}>
            <Text style={styles.inputLabel}>Stop Loss (₹)</Text>
            <TextInput
              style={styles.numInput}
              keyboardType="numeric"
              value={rrSl}
              onChangeText={setRrSl}
              placeholder={analysis?.tradeSetup?.stopLoss ? String(analysis.tradeSetup.stopLoss) : '1450'}
              placeholderTextColor={Colors.placeholderHint}
            />
          </View>
          <View style={styles.riskField}>
            <Text style={styles.inputLabel}>Target 1 (₹)</Text>
            <TextInput
              style={styles.numInput}
              keyboardType="numeric"
              value={rrT1}
              onChangeText={setRrT1}
              placeholder={analysis?.tradeSetup?.target1 ? String(analysis.tradeSetup.target1) : '1600'}
              placeholderTextColor={Colors.placeholderHint}
            />
          </View>
          <View style={styles.riskField}>
            <Text style={styles.inputLabel}>Target 2 (₹)</Text>
            <TextInput
              style={styles.numInput}
              keyboardType="numeric"
              value={rrT2}
              onChangeText={setRrT2}
              placeholder={analysis?.tradeSetup?.target2 ? String(analysis.tradeSetup.target2) : '1680'}
              placeholderTextColor={Colors.placeholderHint}
            />
          </View>
          <View style={styles.riskField}>
            <Text style={styles.inputLabel}>Quantity (Shares)</Text>
            <TextInput
              style={styles.numInput}
              keyboardType="numeric"
              value={rrQty}
              onChangeText={setRrQty}
              placeholder="10"
              placeholderTextColor={Colors.placeholderHint}
            />
          </View>
        </View>

        <View style={styles.calcOutputRow}>
          <View style={styles.calcOutItem}>
            <Text style={styles.calcOutLabel}>R:R (T1 / T2)</Text>
            <Text style={[styles.calcOutVal, { color: calcRrResult.rr1 >= 1.5 ? '#34D399' : '#FBBF24' }]}>
              1:{calcRrResult.rr1} / 1:{calcRrResult.rr2}
            </Text>
          </View>
          <View style={styles.calcOutItem}>
            <Text style={styles.calcOutLabel}>Est. Profit / Loss</Text>
            <Text style={styles.calcOutVal}>
              <Text style={{ color: '#34D399' }}>+{formatINR(calcRrResult.potentialProfit1)}</Text> /{' '}
              <Text style={{ color: '#F87171' }}>-{formatINR(calcRrResult.potentialLoss)}</Text>
            </Text>
          </View>
          <View style={styles.calcOutItem}>
            <Text style={styles.calcOutLabel}>Breakeven Win%</Text>
            <Text style={styles.calcOutVal}>{calcRrResult.breakevenWinRate}%</Text>
          </View>
        </View>
      </View>

      {/* 4. Portfolio Risk & Exposure Monitor */}
      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <Text style={styles.cardTitle}>Portfolio Risk & Exposure</Text>
          <Text
            style={[
              styles.heatBadge,
              { color: portfolioSummary.isOverheated ? '#F87171' : '#34D399' },
            ]}
          >
            Heat: {portfolioSummary.heatPct}% / {riskConfig.maxPortfolioRiskPct}%
          </Text>
        </View>

        <View style={styles.dailyGuardBox}>
          <View style={styles.guardStat}>
            <Text style={styles.guardLabel}>Total Exposure</Text>
            <Text style={styles.guardVal}>
              {formatINR(portfolioSummary.totalExposure)} ({portfolioSummary.exposurePct}%)
            </Text>
          </View>
          <View style={styles.guardStat}>
            <Text style={styles.guardLabel}>Open Capital at Risk</Text>
            <Text style={[styles.guardVal, { color: '#FBBF24' }]}>
              {formatINR(portfolioSummary.totalRiskAmount)}
            </Text>
          </View>
          <View style={styles.guardStat}>
            <Text style={styles.guardLabel}>Remaining Risk Cap</Text>
            <Text style={[styles.guardVal, { color: '#34D399' }]}>
              {formatINR(portfolioSummary.remainingRiskAmt)}
            </Text>
          </View>
        </View>

        {portfolioPositions.length === 0 ? (
          <Text style={styles.emptyNote}>
            No active tracked setups yet. Open any stock in AI Analysis and tap &quot;Add to Risk Lab Portfolio&quot; to monitor total portfolio risk.
          </Text>
        ) : (
          portfolioPositions.map((pos) => (
            <View key={pos.id} style={styles.portfolioPosRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.moverSym}>
                  {pos.symbol} ({pos.exchange}) · {pos.qty} Qty
                </Text>
                <Text style={styles.moverName}>
                  Entry: ₹{pos.entryPrice} · SL: ₹{pos.stopLoss} · T1: ₹{pos.target1}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => handleRemovePortfolioPos(pos.id)}
                hitSlop={HIT_SLOP}
              >
                <Ionicons name="trash-outline" size={18} color="#F87171" />
              </TouchableOpacity>
            </View>
          ))
        )}
      </View>
    </View>
  );

  const renderIntradayTab = () => {
    const up = (analysis.change || 0) >= 0;

    return (
      <View style={styles.sectionStack}>
        {loadingAnalysis ? (
          <View style={[styles.card, styles.loadingBlock]}>
            <ActivityIndicator size="large" color="#10B981" />
            <Text style={styles.loadingText}>
              Loading intraday levels for {selectedSymbol} ({exchange})...
            </Text>
          </View>
        ) : analysis.insufficientData || !intradayGuide ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle-outline" size={22} color="#F59E0B" />
            <View style={{ flex: 1 }}>
              <Text style={styles.errorTitle}>
                {selectedQuote?.error ? 'Market Feed Error' : 'Insufficient Data'}
              </Text>
              <Text style={styles.errorDesc}>
                {selectedQuote?.errorMessage || analysis.explanations?.[0]}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => loadSelectedStock(selectedSymbol, exchange, true)}
            >
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {/* Compact Live Stock Strip + OHLC / 52W Grid (Borderless) */}
            <LinearGradient
              colors={['#0F172A', '#111C2E', '#0B1324']}
              style={styles.analysisHeroCard}
            >
              <View style={styles.priceHeroRow}>
                <View style={styles.priceHeroLeft}>
                  <View style={styles.moverTitleRow}>
                    <Text style={styles.heroSymbol}>{analysis.symbol}</Text>
                    <View style={styles.miniExTag}>
                      <Text style={styles.miniExText}>{analysis.exchange}</Text>
                    </View>
                  </View>
                  <Text style={styles.heroCompany} numberOfLines={1}>
                    {analysis.name}
                  </Text>
                </View>

                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={styles.cmpBig}>{formatINR(analysis.cmp)}</Text>
                  <Text style={[styles.cmpChange, { color: up ? '#34D399' : '#F87171' }]}>
                    {up ? '▲ +' : '▼ '}
                    {analysis.change.toFixed(2)} ({up ? '+' : ''}
                    {analysis.changePct.toFixed(2)}%)
                  </Text>
                </View>
              </View>

              {/* Divider border between stock price header and OHLC grid */}
              <View style={styles.intradaySectionDivider} />

              {/* 2-Column Borderless Parallel Grid inside Top Card */}
              <View style={styles.intradayOhlcGrid}>
                <View style={styles.intradayOhlcCol}>
                  <View style={styles.intradayParallelRow}>
                    <Text style={styles.intradayRowLabel} numberOfLines={1}>
                      Open
                    </Text>
                    <Text style={styles.intradayRowVal} numberOfLines={1}>
                      {formatINR(intradayGuide.dayOpen)}
                    </Text>
                  </View>
                  <View style={styles.intradayParallelRow}>
                    <Text style={styles.intradayRowLabel} numberOfLines={1}>
                      High
                    </Text>
                    <Text style={styles.intradayRowVal} numberOfLines={1}>
                      {formatINR(intradayGuide.dayHigh)}
                    </Text>
                  </View>
                  <View style={styles.intradayParallelRow}>
                    <Text style={styles.intradayRowLabel} numberOfLines={1}>
                      52 Week High
                    </Text>
                    <Text style={styles.intradayRowVal} numberOfLines={1}>
                      {intradayGuide.week52High ? formatINR(intradayGuide.week52High) : '--'}
                    </Text>
                  </View>
                </View>

                <View style={styles.intradayOhlcCol}>
                  <View style={styles.intradayParallelRow}>
                    <Text style={styles.intradayRowLabel} numberOfLines={1}>
                      Prev. Close
                    </Text>
                    <Text style={styles.intradayRowVal} numberOfLines={1}>
                      {formatINR(intradayGuide.prevClose)}
                    </Text>
                  </View>
                  <View style={styles.intradayParallelRow}>
                    <Text style={styles.intradayRowLabel} numberOfLines={1}>
                      Low
                    </Text>
                    <Text style={styles.intradayRowVal} numberOfLines={1}>
                      {formatINR(intradayGuide.dayLow)}
                    </Text>
                  </View>
                  <View style={styles.intradayParallelRow}>
                    <Text style={styles.intradayRowLabel} numberOfLines={1}>
                      52 Week Low
                    </Text>
                    <Text style={styles.intradayRowVal} numberOfLines={1}>
                      {intradayGuide.week52Low ? formatINR(intradayGuide.week52Low) : '--'}
                    </Text>
                  </View>
                </View>
              </View>
            </LinearGradient>

            {/* Pro Intraday Levels Card */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <View style={styles.intradayTitleGroup}>
                  <Text style={styles.cardTitle}>Intraday</Text>
                  {intradayGuide.verdict === 'BUY' || intradayGuide.verdict === 'SELL' ? (
                    <Ionicons
                      name={intradayGuide.verdict === 'BUY' ? 'caret-up' : 'caret-down'}
                      size={16}
                      color={intradayGuide.verdict === 'BUY' ? '#10B981' : '#F43F5E'}
                    />
                  ) : (
                    <Text style={styles.intradayWaitTag}>WAIT</Text>
                  )}
                </View>
                <View style={styles.intradayHeaderActions}>
                  <TouchableOpacity
                    style={[styles.intradayHeaderBtn, styles.intradayPillBuy]}
                    activeOpacity={0.82}
                    onPress={() =>
                      drawer?.openTradeOrder?.({
                        symbol: analysis.symbol,
                        stockName: analysis.name,
                        exchange: analysis.exchange,
                        action: 'Buy',
                        marketPrice: analysis.cmp,
                      })
                    }
                  >
                    <Text style={[styles.intradayHeaderBtnText, { color: '#34D399' }]}>
                      BUY
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.intradayHeaderBtn, styles.intradayPillSell]}
                    activeOpacity={0.82}
                    onPress={() =>
                      drawer?.openTradeOrder?.({
                        symbol: analysis.symbol,
                        stockName: analysis.name,
                        exchange: analysis.exchange,
                        action: 'Sell',
                        marketPrice: analysis.cmp,
                      })
                    }
                  >
                    <Text style={[styles.intradayHeaderBtnText, { color: '#FB7185' }]}>
                      SELL
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Divider border between Intraday header and levels grid */}
              <View style={[styles.intradaySectionDivider, { marginTop: 0 }]} />

              {/* Parallel Expected Levels & Target / Stop Loss */}
              <View style={styles.intradayOhlcGrid}>
                <View style={styles.intradayOhlcCol}>
                  <View style={styles.intradayParallelRow}>
                    <Text style={styles.intradayRowLabel} numberOfLines={1}>
                      Expected High
                    </Text>
                    <Text style={[styles.intradayRowVal, { color: '#34D399' }]} numberOfLines={1}>
                      {formatINR(intradayGuide.expectedUpLevel)}
                    </Text>
                  </View>
                  {intradayGuide.verdict !== 'AVOID' ? (
                    <View style={styles.intradayParallelRow}>
                      <Text style={styles.intradayRowLabel} numberOfLines={1}>
                        Target
                      </Text>
                      <Text style={[styles.intradayRowVal, { color: '#34D399' }]} numberOfLines={1}>
                        {formatINR(intradayGuide.targetPrice)}
                      </Text>
                    </View>
                  ) : null}
                </View>

                <View style={styles.intradayOhlcCol}>
                  <View style={styles.intradayParallelRow}>
                    <Text style={styles.intradayRowLabel} numberOfLines={1}>
                      Expected Low
                    </Text>
                    <Text style={[styles.intradayRowVal, { color: '#FB7185' }]} numberOfLines={1}>
                      {formatINR(intradayGuide.expectedDownLevel)}
                    </Text>
                  </View>
                  {intradayGuide.verdict !== 'AVOID' ? (
                    <View style={styles.intradayParallelRow}>
                      <Text style={styles.intradayRowLabel} numberOfLines={1}>
                        Stop Loss
                      </Text>
                      <Text style={[styles.intradayRowVal, { color: '#F87171' }]} numberOfLines={1}>
                        {formatINR(intradayGuide.stopLoss)}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
              {intradayGuide.verdict === 'AVOID' ? (
                <Text style={styles.intradaySidewaysText}>
                  Sideways range — clear breakout ka wait karein
                </Text>
              ) : null}
            </View>
          </>
        )}

        {/* Daily Researched Intraday Picks Dropdown */}
        <View style={styles.intradayDropdownBox}>
          <TouchableOpacity
            style={styles.intradayDropdownTrigger}
            onPress={() => setIntradayDropdownOpen((prev) => !prev)}
            activeOpacity={0.82}
          >
            <View style={styles.intradayDropdownLeft}>
              <Ionicons name="flash" size={15} color="#34D399" />
              <Text style={styles.intradayDropdownTitle}>Daily Intraday Picks</Text>
              <View style={styles.intradayCountBadge}>
                <Text style={styles.intradayCountText}>{intradayPicks.length}</Text>
              </View>
            </View>
            <Ionicons
              name={intradayDropdownOpen ? 'chevron-up' : 'chevron-down'}
              size={17}
              color="#94A3B8"
            />
          </TouchableOpacity>

          {intradayDropdownOpen ? (
            <View style={styles.intradayDropdownList}>
              {intradayPicks.length > 0 ? (
                <View style={styles.intradayFilterRow}>
                  {[
                    { id: 'ALL', label: `All (${intradayPicks.length})` },
                    {
                      id: 'UNDER500',
                      label: `Under ₹500 (${intradayPicks.filter((p) => p.under500 || p.cmp <= 500).length})`,
                    },
                  ].map((f) => {
                    const active = intradayPickFilter === f.id;
                    return (
                      <TouchableOpacity
                        key={f.id}
                        style={[
                          styles.intradayFilterPill,
                          active && styles.intradayFilterPillActive,
                        ]}
                        onPress={() => setIntradayPickFilter(f.id)}
                        activeOpacity={0.8}
                      >
                        <Text
                          style={[
                            styles.intradayFilterText,
                            active && styles.intradayFilterTextActive,
                          ]}
                        >
                          {f.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}

              {(() => {
                const visiblePicks =
                  intradayPickFilter === 'UNDER500'
                    ? intradayPicks.filter((p) => p.under500 || p.cmp <= 500)
                    : intradayPicks;

                if (loadingOverview && intradayPicks.length === 0) {
                  return (
                    <View style={styles.intradayDropdownEmpty}>
                      <ActivityIndicator size="small" color="#34D399" />
                      <Text style={styles.intradayEmptyText}>
                        Scanning live stocks for intraday setups...
                      </Text>
                    </View>
                  );
                }

                if (visiblePicks.length === 0) {
                  return (
                    <View style={styles.intradayDropdownEmpty}>
                      <Text style={styles.intradayEmptyText}>
                        {intradayPickFilter === 'UNDER500'
                          ? 'Abhi ₹500 ke andar koi clear BUY/SELL setup nahi hai.'
                          : 'Abhi koi clear BUY/SELL intraday setup nahi hai.'}
                      </Text>
                    </View>
                  );
                }

                return visiblePicks.map((pick, idx) => {
                  const isBuy = pick.verdict === 'BUY';
                  const isSelected = pick.symbol === selectedSymbol;
                  return (
                    <TouchableOpacity
                      key={pick.symbol}
                      style={[
                        styles.intradayPickRow,
                        isSelected && styles.intradayPickRowActive,
                        idx === visiblePicks.length - 1 && styles.intradayPickRowLast,
                      ]}
                      activeOpacity={0.8}
                      onPress={() => {
                        if (pick.symbol !== selectedSymbol) {
                          setLoadingAnalysis(true);
                          setSelectedSymbol(pick.symbol);
                        }
                        setIntradayDropdownOpen(false);
                      }}
                    >
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={styles.intradayTitleGroup}>
                          <Text style={styles.intradayPickSym}>{pick.symbol}</Text>
                          <Ionicons
                            name={isBuy ? 'caret-up' : 'caret-down'}
                            size={14}
                            color={isBuy ? '#10B981' : '#F43F5E'}
                          />
                        </View>
                        <Text style={styles.intradayPickName} numberOfLines={1}>
                          {pick.name}
                        </Text>
                      </View>

                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.intradayPickPrice}>{formatINR(pick.cmp)}</Text>
                        <Text
                          style={[
                            styles.intradayPickMeta,
                            { color: isBuy ? '#34D399' : '#FB7185' },
                          ]}
                        >
                          T: ₹{pick.targetPrice} · SL: ₹{pick.stopLoss}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                });
              })()}
            </View>
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <ScreenHeader
        title={t('Stock Market')}
        subtitle={t('NSE & BSE · AI Analysis & Risk Planner')}
        icon="chart-line"
        theme="emerald"
        onBack={onBack}
        onReset={handleClearRiskAndRefresh}
        onAlerts={() =>
          openAlertsModal({
            symbol: selectedSymbol,
            stockName: selectedQuote?.name || selectedSymbol,
            exchange,
            marketPrice: selectedQuote?.price || 0,
          })
        }
        alertBadgeCount={activeAlertCount}
      />

      {renderExchangeBar()}
      {renderTabBar()}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {activeTab === 'overview' && renderOverviewTab()}
        {activeTab === 'search' && renderSearchTab()}
        {activeTab === 'analysis' && renderAnalysisTab()}
        {activeTab === 'intraday' && renderIntradayTab()}
        {activeTab === 'scanner' && renderScannerTab()}
        {activeTab === 'risk' && renderRiskTab()}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.bgDark,
  },
  topControlBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 6,
  },
  exchangeSwitch: {
    flexDirection: 'row',
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    padding: 2,
  },
  exchangeBtn: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 8,
  },
  exchangeBtnActive: {
    backgroundColor: '#10B981',
  },
  exchangeBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#94A3B8',
  },
  exchangeBtnTextActive: {
    color: '#030712',
  },
  marketStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    gap: 6,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  marketStatusText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  tabScroll: {
    maxHeight: 46,
    marginBottom: 4,
  },
  tabContainer: {
    paddingHorizontal: 14,
    gap: 8,
    alignItems: 'center',
    paddingVertical: 4,
  },
  tabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: 'rgba(30, 41, 59, 0.72)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  tabPillActive: {
    backgroundColor: '#34D399',
    borderColor: '#34D399',
  },
  tabLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#94A3B8',
  },
  tabLabelActive: {
    color: '#030712',
    fontWeight: '800',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 48,
  },
  sectionStack: {
    gap: 12,
  },
  sessionSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  sessionSubText: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '600',
  },
  staleBadge: {
    fontSize: 10,
    fontWeight: '700',
    color: '#FBBF24',
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderColor: 'rgba(239, 68, 68, 0.35)',
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  errorTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FCA5A5',
  },
  errorDesc: {
    fontSize: 11.5,
    color: '#CBD5E1',
    marginTop: 2,
  },
  retryBtn: {
    backgroundColor: '#EF4444',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  retryBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  indicesRow: {
    flexDirection: 'row',
    gap: 10,
  },
  indexCard: {
    flex: 1,
    borderRadius: 16,
    padding: 13,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  indexHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  indexName: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#E2E8F0',
  },
  miniExTag: {
    backgroundColor: 'rgba(148, 163, 184, 0.16)',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 5,
  },
  miniExText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#CBD5E1',
  },
  indexPrice: {
    fontSize: 19,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  indexChangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: 4,
  },
  indexChangeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  card: {
    backgroundColor: Colors.bgSecondary,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#F8FAFC',
    marginBottom: 6,
  },
  linkText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#34D399',
  },
  trendChip: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 8,
  },
  trendChipText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#34D399',
  },
  breadthBar: {
    flexDirection: 'row',
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    gap: 2,
    marginBottom: 8,
  },
  breadthAdv: {
    backgroundColor: '#10B981',
  },
  breadthDec: {
    backgroundColor: '#EF4444',
  },
  breadthLegend: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  advText: { fontSize: 11, fontWeight: '700', color: '#34D399' },
  flatText: { fontSize: 11, fontWeight: '600', color: '#94A3B8' },
  decText: { fontSize: 11, fontWeight: '700', color: '#F87171' },
  watchChip: {
    backgroundColor: 'rgba(30, 41, 59, 0.85)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minWidth: 92,
  },
  watchChipSym: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  watchChipPrice: {
    fontSize: 12,
    fontWeight: '700',
    color: '#CBD5E1',
    marginTop: 2,
  },
  segmentRow: {
    flexDirection: 'row',
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    borderRadius: 10,
    padding: 3,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 7,
    alignItems: 'center',
    borderRadius: 8,
  },
  segmentBtnActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.22)',
  },
  segmentText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#94A3B8',
  },
  segmentTextActive: {
    color: '#34D399',
    fontWeight: '800',
  },
  loadingBlock: {
    paddingVertical: 26,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 12,
    color: '#94A3B8',
    fontWeight: '600',
    textAlign: 'center',
  },
  emptyNote: {
    fontSize: 12,
    color: '#94A3B8',
    textAlign: 'center',
    paddingVertical: 12,
  },
  moverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.16)',
  },
  moverTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  moverSym: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  moverEx: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#34D399',
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  bseCodeTag: {
    fontSize: 9.5,
    fontWeight: '700',
    color: '#94A3B8',
  },
  moverName: {
    fontSize: 11.5,
    color: '#CBD5E1',
    marginTop: 2,
  },
  moverVol: {
    fontSize: 10,
    color: '#64748B',
    marginTop: 1,
  },
  moverRight: {
    alignItems: 'flex-end',
  },
  moverPrice: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  pctBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    marginTop: 3,
  },
  pctBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.bgSecondary,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  searchInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '600',
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  chipFilter: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: Colors.bgSecondary,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  chipFilterActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.20)',
    borderColor: '#10B981',
  },
  chipFilterText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#94A3B8',
  },
  chipFilterTextActive: {
    color: '#34D399',
  },
  searchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.bgSecondary,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  sectorLabel: {
    fontSize: 10.5,
    color: '#94A3B8',
    marginTop: 2,
  },
  searchCardRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  tapAnalyzeHint: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#34D399',
    marginRight: 10,
  },
  starBtn: {
    padding: 4,
  },
  quickSymChip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 9,
    backgroundColor: Colors.bgSecondary,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  quickSymChipActive: {
    backgroundColor: '#10B981',
    borderColor: '#10B981',
  },
  quickSymText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#CBD5E1',
  },
  quickSymTextActive: {
    color: '#030712',
  },
  analysisHeroCard: {
    borderRadius: 18,
    padding: 15,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  analysisHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  heroSymbol: {
    fontSize: 18,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  heroCompany: {
    fontSize: 13,
    fontWeight: '600',
    color: '#E2E8F0',
    marginTop: 2,
  },
  starBtnLarge: {
    padding: 6,
    backgroundColor: 'rgba(30, 41, 59, 0.7)',
    borderRadius: 10,
  },
  priceHeroRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
  },
  priceHeroLeft: {
    flex: 1,
    minWidth: 0,
  },
  cmpBig: {
    fontSize: 24,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  cmpChange: {
    fontSize: 11.5,
    fontWeight: '700',
    marginTop: 2,
  },
  signalBadgeBig: {
    flexShrink: 0,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
  },
  signalBadgeText: {
    fontSize: 13.5,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  confidenceSub: {
    fontSize: 10,
    fontWeight: '700',
    color: '#E2E8F0',
    marginTop: 2,
  },
  overlayTabs: {
    flexDirection: 'row',
    gap: 5,
  },
  ovBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 7,
    backgroundColor: 'rgba(30, 41, 59, 0.8)',
  },
  ovBtnActive: {
    backgroundColor: '#10B981',
  },
  ovText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#94A3B8',
  },
  ovTextActive: {
    color: '#030712',
    fontWeight: '800',
  },
  rrBadge: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#34D399',
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
  },
  waitNotice: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderColor: 'rgba(245, 158, 11, 0.35)',
    borderWidth: 1,
    borderRadius: 10,
    padding: 9,
    marginBottom: 10,
  },
  waitNoticeText: {
    flex: 1,
    fontSize: 11,
    color: '#FDE68A',
    lineHeight: 15,
  },
  setupGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  setupCell: {
    width: '48%',
    backgroundColor: 'rgba(30, 41, 59, 0.55)',
    borderRadius: 11,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.14)',
  },
  setupLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#94A3B8',
  },
  setupVal: {
    fontSize: 14,
    fontWeight: '900',
    color: '#FFFFFF',
    marginTop: 2,
  },
  riskSyncBox: {
    marginTop: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    borderRadius: 12,
    padding: 11,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  riskSyncRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
  },
  qtyHighlight: {
    fontSize: 17,
    fontWeight: '900',
    color: '#38BDF8',
    marginTop: 2,
  },
  capReqText: {
    fontSize: 10.5,
    color: '#94A3B8',
    marginTop: 2,
  },
  profitLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#34D399',
    marginBottom: 2,
  },
  lossLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#F87171',
  },
  validityText: {
    fontSize: 11,
    color: '#CBD5E1',
    marginTop: 8,
    lineHeight: 16,
  },
  trackPosBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#34D399',
    borderRadius: 10,
    paddingVertical: 9,
    marginTop: 10,
  },
  trackPosBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#030712',
  },
  indGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  indCell: {
    width: '48%',
    backgroundColor: 'rgba(30, 41, 59, 0.45)',
    borderRadius: 10,
    padding: 9,
  },
  indKey: {
    fontSize: 10,
    fontWeight: '700',
    color: '#94A3B8',
  },
  indVal: {
    fontSize: 13,
    fontWeight: '800',
    color: '#F8FAFC',
    marginTop: 2,
  },
  indSub: {
    fontSize: 10,
    color: '#CBD5E1',
    marginTop: 1,
  },
  explainWrap: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.cardBorder,
  },
  explainTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#38BDF8',
    marginBottom: 6,
  },
  explainRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 4,
  },
  explainBullet: {
    color: '#34D399',
    fontWeight: '900',
  },
  explainText: {
    flex: 1,
    fontSize: 11.5,
    color: '#CBD5E1',
    lineHeight: 16,
  },
  disclaimerBox: {
    flexDirection: 'row',
    gap: 8,
    padding: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(30, 41, 59, 0.5)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
  },
  disclaimerText: {
    flex: 1,
    fontSize: 10.5,
    color: '#94A3B8',
    lineHeight: 14,
  },
  scannerCard: {
    backgroundColor: Colors.bgSecondary,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    gap: 8,
  },
  scannerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rankBadge: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankText: {
    fontSize: 11,
    fontWeight: '900',
    color: '#34D399',
  },
  smallSigBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  smallSigText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  scannerMidRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 6,
  },
  scannerStat: {
    fontSize: 11,
    color: '#94A3B8',
  },
  scannerBold: {
    fontWeight: '800',
    color: '#F8FAFC',
  },
  tagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  scanTag: {
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 6,
  },
  scanTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#7DD3FC',
  },
  riskInputGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  riskField: {
    width: '48%',
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#94A3B8',
    marginBottom: 4,
  },
  numInput: {
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  dailyGuardBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.cardBorder,
    gap: 6,
  },
  guardStat: {
    flex: 1,
  },
  guardLabel: {
    fontSize: 10,
    color: '#94A3B8',
    fontWeight: '600',
  },
  guardVal: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: 2,
  },
  calcOutputRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.cardBorder,
  },
  calcOutItem: {
    flex: 1,
    minWidth: '30%',
  },
  calcOutLabel: {
    fontSize: 10,
    color: '#94A3B8',
    fontWeight: '600',
  },
  calcOutVal: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: 2,
  },
  miniToggle: {
    flexDirection: 'row',
    gap: 5,
  },
  heatBadge: {
    fontSize: 12,
    fontWeight: '800',
  },
  portfolioPosRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(148, 163, 184, 0.16)',
  },
  intradayTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  intradayWaitTag: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FBBF24',
  },
  intradaySidewaysText: {
    marginTop: 6,
    fontSize: 11,
    fontWeight: '600',
    color: '#FBBF24',
  },
  intradayHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  intradayHeaderBtn: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
  },
  intradayPillBuy: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderColor: '#10B981',
  },
  intradayPillSell: {
    backgroundColor: 'rgba(244, 63, 94, 0.16)',
    borderColor: '#F43F5E',
  },
  intradayHeaderBtnText: {
    fontSize: 11.5,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  intradayDropdownBox: {
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.cardBorder,
    overflow: 'hidden',
  },
  intradayDropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  intradayDropdownLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  intradayDropdownTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  intradayCountBadge: {
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.35)',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  intradayCountText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#34D399',
  },
  intradayDropdownList: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.cardBorder,
  },
  intradayFilterRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(148, 163, 184, 0.14)',
  },
  intradayFilterPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 7,
    backgroundColor: 'rgba(30, 41, 59, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
  },
  intradayFilterPillActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.18)',
    borderColor: '#34D399',
  },
  intradayFilterText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#94A3B8',
  },
  intradayFilterTextActive: {
    color: '#34D399',
    fontWeight: '800',
  },
  intradayDropdownEmpty: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 12,
  },
  intradayEmptyText: {
    fontSize: 11.5,
    color: '#94A3B8',
    fontWeight: '600',
  },
  intradayPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(148, 163, 184, 0.14)',
  },
  intradayPickRowActive: {
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
  },
  intradayPickRowLast: {
    borderBottomWidth: 0,
  },
  intradayPickSym: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  intradayPickName: {
    fontSize: 10.5,
    color: '#94A3B8',
    marginTop: 1,
  },
  intradayPickPrice: {
    fontSize: 12,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  intradayPickMeta: {
    fontSize: 10.5,
    fontWeight: '700',
    marginTop: 1,
  },
  intradaySectionDivider: {
    height: 1,
    backgroundColor: 'rgba(148, 163, 184, 0.22)',
    marginTop: 12,
    marginBottom: 8,
  },
  intradayOhlcGrid: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 14,
  },
  intradayOhlcCol: {
    flex: 1,
    minWidth: 0,
  },
  intradayParallelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingVertical: 5,
  },
  intradayRowLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    color: '#94A3B8',
    flexShrink: 1,
  },
  intradayRowVal: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#F8FAFC',
    flexShrink: 0,
  },
});
