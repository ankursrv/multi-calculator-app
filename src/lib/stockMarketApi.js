import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  INDIAN_INDICES,
  INDIAN_STOCKS,
  MARKET_SCAN_SYMBOLS,
  findStockMeta,
  stripExchangeSuffix,
  toExchangeSymbol,
} from '../data/indianStocks';

const OVERVIEW_CACHE_KEY = '@stock_market_overview_v2';
const CHART_CACHE_PREFIX = '@stock_chart_cache_v2_';
const OVERVIEW_TTL_MS = 15 * 1000; // 15s cache for full overview scan
const CHART_TTL_MS = 15 * 1000; // 15s cache for 1Y chart bars
const REQUEST_TIMEOUT_MS = 10000;
const FAST_QUOTE_TIMEOUT_MS = 4000;
export const LIVE_TICK_INTERVAL_MS = 800; // Sub-second (800ms) live refresh

const memoryChartCache = new Map();
const resolvedMcIdCache = new Map();

function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  return fetch(url, {
    cache: 'no-store',
    ...options,
    signal: controller ? controller.signal : undefined,
    headers: {
      Accept: 'application/json',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
      ...(options.headers || {}),
    },
  }).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function toNum(v, fallback = 0) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : fallback;
  const parsed = parseFloat(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Exact Indian Standard Time (IST = UTC + 5:30) market status.
 * NSE & BSE equity regular trading: Mon-Fri, 09:15 AM - 03:30 PM IST.
 * Pre-open: 09:00 AM - 09:08 AM IST.
 */
export function getIndianMarketStatus(nowDate = new Date()) {
  const utcMs = nowDate.getTime() + nowDate.getTimezoneOffset() * 60000;
  const ist = new Date(utcMs + 5.5 * 3600000);
  const day = ist.getDay(); // 0 = Sun, 6 = Sat
  const minutes = ist.getHours() * 60 + ist.getMinutes();

  const hh = String(ist.getHours()).padStart(2, '0');
  const mm = String(ist.getMinutes()).padStart(2, '0');
  const istClock = `${hh}:${mm} IST`;

  if (day === 0 || day === 6) {
    return {
      isOpen: false,
      state: 'WEEKEND',
      label: 'CLOSED · WEEKEND',
      labelHi: 'बंद · सप्ताहांत',
      subtext: `NSE & BSE closed (${istClock})`,
      tone: 'closed',
      istClock,
    };
  }

  if (minutes >= 540 && minutes < 555) {
    return {
      isOpen: false,
      state: 'PRE_OPEN',
      label: 'PRE-OPEN SESSION',
      labelHi: 'प्री-ओपन सत्र',
      subtext: `Normal trading opens at 09:15 IST (${istClock})`,
      tone: 'pre',
      istClock,
    };
  }

  if (minutes >= 555 && minutes <= 930) {
    return {
      isOpen: true,
      state: 'OPEN',
      label: 'MARKET OPEN',
      labelHi: 'बाज़ार खुला है',
      subtext: `Live NSE & BSE session (${istClock})`,
      tone: 'open',
      istClock,
    };
  }

  return {
    isOpen: false,
    state: 'CLOSED',
    label: 'MARKET CLOSED',
    labelHi: 'बाज़ार बंद',
    subtext: `Last close session · ${istClock}`,
    tone: 'closed',
    istClock,
  };
}

/**
 * Resolves Moneycontrol `sc_id` (e.g. RI for RELIANCE) dynamically if not in catalog.
 */
async function resolveMoneycontrolId(symbolOrQuery, providedMcId = '') {
  if (providedMcId) return providedMcId;
  const clean = stripExchangeSuffix(symbolOrQuery);
  const known = findStockMeta(clean);
  if (known.mcId) return known.mcId;
  if (resolvedMcIdCache.has(clean)) return resolvedMcIdCache.get(clean);

  try {
    const url = `https://www.moneycontrol.com/mccode/common/autosuggestion_solr.php?classic=true&query=${encodeURIComponent(
      clean
    )}&type=1&format=json`;
    const res = await fetchWithTimeout(url, {}, 5000);
    if (!res.ok) return '';
    const arr = await res.json();
    if (!Array.isArray(arr) || arr.length === 0) return '';
    const exact =
      arr.find(
        (a) =>
          a?.pdt_dis_nm &&
          (a.pdt_dis_nm.toUpperCase().includes(`${clean},`) ||
            a.pdt_dis_nm.toUpperCase().includes(`${clean}<`))
      ) || arr[0];
    const scId = exact?.sc_id || '';
    if (scId) resolvedMcIdCache.set(clean, scId);
    return scId;
  } catch (_e) {
    return '';
  }
}

/**
 * Fetches CORS-safe live Index quote (NIFTY 50 or SENSEX) from Moneycontrol pricefeed.
 */
async function fetchMoneycontrolIndex(indexMeta) {
  const url = `https://priceapi.moneycontrol.com/pricefeed/notapplicable/inidicesindia/${indexMeta.mcIndexId}?t=${Date.now()}`;
  const res = await fetchWithTimeout(url, {}, FAST_QUOTE_TIMEOUT_MS);
  if (!res.ok) throw new Error(`Index HTTP ${res.status}`);
  const json = await res.json();
  const d = json?.data;
  if (!d) throw new Error('Invalid index payload');

  const price = toNum(d.pricecurrent, 0);
  if (price <= 0) throw new Error('Zero index price');
  const prev = toNum(d.priceprevclose, price);
  const change = toNum(d.pricechange, price - prev);
  const changePct = toNum(d.pricepercentchange, prev > 0 ? (change / prev) * 100 : 0);

  return {
    ...indexMeta,
    price,
    previousClose: prev,
    change,
    changePct,
    dayHigh: toNum(d.HIGH, price),
    dayLow: toNum(d.LOW, price),
    advances: toNum(d.adv, 0),
    declines: toNum(d.decl, 0),
    bars: [],
    error: false,
    isStale: false,
  };
}

/**
 * Fetches live NSE or BSE quote + 1-year daily OHLCV bars from Moneycontrol
 * (Access-Control-Allow-Origin: * — works reliably on BOTH Web & Mobile).
 */
async function fetchMoneycontrolStockAndHistory(cleanSymbol, exchange = 'NSE', mcIdOverride = '') {
  const mcId = await resolveMoneycontrolId(cleanSymbol, mcIdOverride);
  if (!mcId) return null;

  const exPath = exchange === 'BSE' ? 'bse' : 'nse';
  const exChart = exchange === 'BSE' ? 'B' : 'N';
  const quoteUrl = `https://priceapi.moneycontrol.com/pricefeed/${exPath}/equitycash/${encodeURIComponent(
    mcId
  )}?t=${Date.now()}`;
  const chartUrl = `https://www.moneycontrol.com/mc/widget/basicchart/get_chart_value?classic=true&sc_did=${encodeURIComponent(
    mcId
  )}&dur=1yr&ex=${exChart}`;

  const [quoteRes, chartRes] = await Promise.allSettled([
    fetchWithTimeout(quoteUrl),
    fetchWithTimeout(chartUrl),
  ]);

  let qData = null;
  if (quoteRes.status === 'fulfilled' && quoteRes.value.ok) {
    const qJson = await quoteRes.value.json();
    qData = qJson?.data || null;
  }

  let bars = [];
  if (chartRes.status === 'fulfilled' && chartRes.value.ok) {
    const cJson = await chartRes.value.json();
    const list = Array.isArray(cJson?.g1) ? cJson.g1 : [];
    bars = list
      .map((row) => {
        const close = toNum(row.close, 0);
        if (close <= 0) return null;
        const open = toNum(row.open, close);
        const high = Math.max(toNum(row.high, close), close, open);
        const low = Math.min(toNum(row.low, close), close, open);
        const ts = row.date ? Date.parse(`${row.date}T09:15:00+05:30`) : Date.now();
        return {
          timestamp: Number.isFinite(ts) ? ts : Date.now(),
          open,
          high,
          low,
          close,
          volume: Math.max(0, Math.round(toNum(row.volume, 0))),
        };
      })
      .filter(Boolean);
  }

  if (!qData && bars.length === 0) return null;

  const lastBar = bars[bars.length - 1] || null;
  const prevBar = bars[bars.length - 2] || null;

  const currentPrice = toNum(qData?.pricecurrent, lastBar?.close || 0);
  if (currentPrice <= 0) return null;

  // Keep latest OHLCV bar synchronized with live CMP if same day
  if (lastBar && qData) {
    const dayHigh = Math.max(toNum(qData.HP, currentPrice), lastBar.high, currentPrice);
    const dayLow = Math.min(toNum(qData.LP, currentPrice), lastBar.low, currentPrice);
    const liveVol = Math.round(toNum(qData.VOL, lastBar.volume));
    bars[bars.length - 1] = {
      ...lastBar,
      high: dayHigh,
      low: dayLow,
      close: currentPrice,
      volume: liveVol > 0 ? liveVol : lastBar.volume,
    };
  }

  const previousClose = toNum(qData?.priceprevclose, prevBar?.close || currentPrice);
  const change = toNum(qData?.pricechange, currentPrice - previousClose);
  const changePct = toNum(
    qData?.pricepercentchange,
    previousClose > 0 ? (change / previousClose) * 100 : 0
  );

  const stockMeta = findStockMeta(cleanSymbol);
  const displayName = qData?.SC_FULLNM || stockMeta.name || cleanSymbol;
  const resolvedSym =
    cleanSymbol || stripExchangeSuffix(qData?.NSEID || qData?.BSEID || mcId);

  return {
    symbol: resolvedSym,
    mcId,
    yahooSymbol: toExchangeSymbol(resolvedSym, exchange),
    exchange,
    name: displayName,
    sector: stockMeta.sector || qData?.newSubsector || 'Indian Equity',
    currency: 'INR',
    price: currentPrice,
    open: toNum(qData?.OPN, lastBar?.open || currentPrice),
    previousClose,
    change,
    changePct,
    dayHigh: toNum(qData?.HP, lastBar?.high || currentPrice),
    dayLow: toNum(qData?.LP, lastBar?.low || currentPrice),
    week52High: toNum(qData?.['52H'], 0) || null,
    week52Low: toNum(qData?.['52L'], 0) || null,
    volume: Math.round(toNum(qData?.VOL, lastBar?.volume || 0)),
    marketTime: Date.now(),
    fetchedAt: Date.now(),
    bars,
  };
}

/**
 * Parse Yahoo Finance /v8/finance/chart/{symbol} JSON (used on Native mobile as fallback).
 */
function parseYahooChartResponse(json, cleanSymbol, exchange) {
  const result = json?.chart?.result?.[0];
  if (!result || !result.meta) return null;

  const meta = result.meta;
  const timestampsRaw = result.timestamp || [];
  const quote = result.indicators?.quote?.[0] || {};
  const opens = quote.open || [];
  const highs = quote.high || [];
  const lows = quote.low || [];
  const closes = quote.close || [];
  const volumes = quote.volume || [];

  const bars = [];
  for (let i = 0; i < timestampsRaw.length; i += 1) {
    const c = closes[i];
    const o = opens[i];
    const h = highs[i];
    const l = lows[i];
    const v = volumes[i];
    if (
      typeof c === 'number' &&
      Number.isFinite(c) &&
      c > 0 &&
      typeof h === 'number' &&
      Number.isFinite(h) &&
      typeof l === 'number' &&
      Number.isFinite(l)
    ) {
      bars.push({
        timestamp: timestampsRaw[i] * 1000,
        open: typeof o === 'number' && Number.isFinite(o) ? o : c,
        high: Math.max(h, c, typeof o === 'number' ? o : c),
        low: Math.min(l, c, typeof o === 'number' ? o : c),
        close: c,
        volume: typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0,
      });
    }
  }

  const lastBar = bars[bars.length - 1] || null;
  const prevBar = bars[bars.length - 2] || null;
  const currentPrice =
    typeof meta.regularMarketPrice === 'number' && meta.regularMarketPrice > 0
      ? meta.regularMarketPrice
      : lastBar?.close || 0;
  const previousClose =
    typeof meta.previousClose === 'number' && meta.previousClose > 0
      ? meta.previousClose
      : prevBar?.close || meta.chartPreviousClose || currentPrice;
  const change = currentPrice - previousClose;
  const changePct = previousClose > 0 ? (change / previousClose) * 100 : 0;
  const stockMeta = findStockMeta(cleanSymbol);

  return {
    symbol: cleanSymbol,
    yahooSymbol: meta.symbol || toExchangeSymbol(cleanSymbol, exchange),
    exchange: meta.symbol?.endsWith('.BO') ? 'BSE' : exchange,
    name: meta.longName || meta.shortName || stockMeta.name || cleanSymbol,
    sector: stockMeta.sector || 'Indian Equity',
    currency: meta.currency || 'INR',
    price: currentPrice,
    open:
      typeof meta.regularMarketOpen === 'number' && meta.regularMarketOpen > 0
        ? meta.regularMarketOpen
        : lastBar?.open || currentPrice,
    previousClose,
    change,
    changePct,
    dayHigh: meta.regularMarketDayHigh || lastBar?.high || currentPrice,
    dayLow: meta.regularMarketDayLow || lastBar?.low || currentPrice,
    week52High: meta.fiftyTwoWeekHigh || null,
    week52Low: meta.fiftyTwoWeekLow || null,
    volume: meta.regularMarketVolume || lastBar?.volume || 0,
    marketTime: meta.regularMarketTime ? meta.regularMarketTime * 1000 : Date.now(),
    fetchedAt: Date.now(),
    bars,
  };
}

async function fetchYahooNativeFallback(rawSymbol, exchange, range = '1y', interval = '1d') {
  // Yahoo blocks browser CORS (`Access-Control-Allow-Origin` missing), so skip on Web.
  if (Platform.OS === 'web') return null;

  const clean = stripExchangeSuffix(rawSymbol);
  const yahooSym = rawSymbol.startsWith('^')
    ? rawSymbol
    : toExchangeSymbol(clean, exchange);

  for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
    const url = `https://${host}/v8/finance/chart/${encodeURIComponent(
      yahooSym
    )}?range=${range}&interval=${interval}&includePrePost=false&_=${Date.now()}`;
    try {
      const res = await fetchWithTimeout(url, {}, FAST_QUOTE_TIMEOUT_MS);
      if (!res.ok) continue;
      const json = await res.json();
      const parsed = parseYahooChartResponse(json, clean, exchange);
      if (parsed && parsed.price > 0) return parsed;
    } catch (_e) {
      // try next host
    }
  }
  return null;
}

/**
 * Fetches lightweight real-time quote (no 1Y bars) for sub-second polling.
 * On Native (Android/iOS): runs Yahoo (NSE/BSE exchange feed matching Google Finance)
 * and cache-busted Moneycontrol feed in parallel, picking Yahoo when fresh.
 * On Web: uses cache-busted CORS-safe Moneycontrol pricefeed.
 */
export async function fetchFastLiveQuote(
  rawSymbol,
  exchange = 'NSE',
  { mcId = '' } = {}
) {
  const clean = stripExchangeSuffix(rawSymbol);
  if (!clean) {
    return { symbol: '', exchange, error: true, price: 0 };
  }

  const exPath = exchange === 'BSE' ? 'bse' : 'nse';
  const resolvedId = await resolveMoneycontrolId(clean, mcId);

  const mcPromise = resolvedId
    ? (async () => {
        try {
          const url = `https://priceapi.moneycontrol.com/pricefeed/${exPath}/equitycash/${encodeURIComponent(
            resolvedId
          )}?t=${Date.now()}`;
          const res = await fetchWithTimeout(url, {}, FAST_QUOTE_TIMEOUT_MS);
          if (!res.ok) return null;
          const json = await res.json();
          const q = json?.data;
          const price = toNum(q?.pricecurrent, 0);
          if (price <= 0) return null;
          const previousClose = toNum(q?.priceprevclose, price);
          const change = toNum(q?.pricechange, price - previousClose);
          const changePct = toNum(
            q?.pricepercentchange,
            previousClose > 0 ? (change / previousClose) * 100 : 0
          );
          return {
            symbol: clean,
            mcId: resolvedId,
            exchange,
            name: q?.SC_FULLNM || findStockMeta(clean).name || clean,
            price,
            open: toNum(q?.OPN, price),
            previousClose,
            change,
            changePct,
            dayHigh: toNum(q?.HP, price),
            dayLow: toNum(q?.LP, price),
            volume: Math.round(toNum(q?.VOL, 0)),
            marketTime: Date.now(),
            fetchedAt: Date.now(),
            error: false,
          };
        } catch (_e) {
          return null;
        }
      })()
    : Promise.resolve(null);

  const yahooPromise =
    Platform.OS !== 'web'
      ? fetchYahooNativeFallback(clean, exchange, '1d', '1m').catch(() => null)
      : Promise.resolve(null);

  const [yahooRes, mcRes] = await Promise.all([yahooPromise, mcPromise]);
  // Yahoo NSE/BSE feed matches Google Finance directly on Native; fallback cleanly to Moneycontrol
  const chosen =
    yahooRes && yahooRes.price > 0
      ? {
          ...yahooRes,
          mcId: resolvedId || '',
        }
      : mcRes;

  if (chosen && chosen.price > 0) {
    // Sync price updates into any in-memory chart cache for this symbol+exchange
    for (const [key, cached] of memoryChartCache.entries()) {
      if (key.startsWith(`${clean}_${exchange}_`) && cached) {
        const nextBars = Array.isArray(cached.bars) && cached.bars.length > 0
          ? [
              ...cached.bars.slice(0, -1),
              {
                ...cached.bars[cached.bars.length - 1],
                close: chosen.price,
                high: Math.max(cached.bars[cached.bars.length - 1].high, chosen.dayHigh || chosen.price, chosen.price),
                low: Math.min(cached.bars[cached.bars.length - 1].low, chosen.dayLow || chosen.price, chosen.price),
                volume: chosen.volume > 0 ? chosen.volume : cached.bars[cached.bars.length - 1].volume,
              },
            ]
          : cached.bars;
        memoryChartCache.set(key, {
          ...cached,
          price: chosen.price,
          previousClose: chosen.previousClose || cached.previousClose,
          change: chosen.change,
          changePct: chosen.changePct,
          dayHigh: chosen.dayHigh || cached.dayHigh,
          dayLow: chosen.dayLow || cached.dayLow,
          volume: chosen.volume || cached.volume,
          fetchedAt: Date.now(),
          bars: nextBars,
        });
      }
    }
    return chosen;
  }

  return { symbol: clean, exchange, error: true, price: 0 };
}

/**
 * Fetches live NIFTY 50 & SENSEX index quotes only (for sub-second index ticks).
 */
export async function fetchFastLiveIndices() {
  return Promise.all(
    INDIAN_INDICES.map(async (meta) => {
      const yahooPromise =
        Platform.OS !== 'web'
          ? fetchYahooNativeFallback(meta.yahooSymbol, meta.exchange, '1d', '1m').catch(() => null)
          : Promise.resolve(null);
      const mcPromise = fetchMoneycontrolIndex(meta).catch(() => null);
      const [yIdx, mcIdx] = await Promise.all([yahooPromise, mcPromise]);
      if (yIdx && yIdx.price > 0) {
        return {
          ...meta,
          ...yIdx,
          advances: mcIdx?.advances || 0,
          declines: mcIdx?.declines || 0,
          error: false,
          isStale: false,
        };
      }
      if (mcIdx && mcIdx.price > 0) return mcIdx;
      return { ...meta, price: null, change: 0, changePct: 0, error: true };
    })
  );
}

/**
 * Fetches live quote + 1Y daily OHLCV candles.
 * Primary: Moneycontrol CORS-enabled NSE/BSE endpoints (works on Web, Android, iOS).
 * Fallback (Native only): Yahoo Finance chart endpoints.
 * Fallback (Offline): Persisted AsyncStorage snapshot flagged `isStale: true`.
 */
export async function fetchStockQuoteAndHistory(
  rawSymbol,
  exchange = 'NSE',
  { range = '1y', interval = '1d', forceRefresh = false, mcId = '' } = {}
) {
  const clean = stripExchangeSuffix(rawSymbol);
  const cacheKey = `${clean}_${exchange}_${range}_${interval}`;

  if (!forceRefresh) {
    const mem = memoryChartCache.get(cacheKey);
    if (mem && Date.now() - mem.fetchedAt < CHART_TTL_MS) {
      return { ...mem, fromCache: true };
    }
  }

  let liveData = null;
  let lastError = null;

  try {
    if (!rawSymbol.startsWith('^')) {
      const [mcData, yahooLive] = await Promise.all([
        fetchMoneycontrolStockAndHistory(clean, exchange, mcId),
        Platform.OS !== 'web'
          ? fetchYahooNativeFallback(rawSymbol, exchange, range, interval).catch(() => null)
          : Promise.resolve(null),
      ]);
      liveData = mcData;
      if (yahooLive && yahooLive.price > 0) {
        if (!liveData || liveData.bars.length < 30) {
          liveData = yahooLive;
        } else {
          // Overlay exact Yahoo regularMarketPrice (Google Finance matched) on Moneycontrol bars
          const lastBar = liveData.bars[liveData.bars.length - 1];
          liveData = {
            ...liveData,
            price: yahooLive.price,
            previousClose: yahooLive.previousClose || liveData.previousClose,
            change: yahooLive.change,
            changePct: yahooLive.changePct,
            dayHigh: Math.max(yahooLive.dayHigh || yahooLive.price, liveData.dayHigh || yahooLive.price),
            dayLow: Math.min(yahooLive.dayLow || yahooLive.price, liveData.dayLow || yahooLive.price),
            volume: yahooLive.volume || liveData.volume,
            bars: [
              ...liveData.bars.slice(0, -1),
              {
                ...lastBar,
                close: yahooLive.price,
                high: Math.max(lastBar.high, yahooLive.price),
                low: Math.min(lastBar.low, yahooLive.price),
              },
            ],
          };
        }
      }
    }
  } catch (err) {
    lastError = err;
  }

  // Secondary fallback via Yahoo Finance on Native (iOS / Android)
  if (!liveData || liveData.bars.length < 30) {
    const yahooData = await fetchYahooNativeFallback(rawSymbol, exchange, range, interval);
    if (yahooData && yahooData.price > 0) {
      liveData = yahooData;
    }
  }

  if (liveData && liveData.price > 0) {
    memoryChartCache.set(cacheKey, liveData);
    AsyncStorage.setItem(
      `${CHART_CACHE_PREFIX}${cacheKey}`,
      JSON.stringify(liveData)
    ).catch(() => {});
    return { ...liveData, fromCache: false };
  }

  // Stale cache fallback when offline
  try {
    const cachedRaw = await AsyncStorage.getItem(`${CHART_CACHE_PREFIX}${cacheKey}`);
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw);
      if (cached && cached.price > 0) {
        return {
          ...cached,
          fromCache: true,
          isStale: true,
          offlineError: lastError?.message || 'Network unavailable',
        };
      }
    }
  } catch (_e) {
    // ignore
  }

  return {
    symbol: clean,
    yahooSymbol: toExchangeSymbol(clean, exchange),
    exchange,
    error: true,
    errorMessage:
      lastError?.message ||
      'Unable to fetch live NSE/BSE feed right now. Please check your internet connection.',
    bars: [],
  };
}

/**
 * Concurrency-limited async mapper.
 */
async function mapWithConcurrency(items, concurrency, fn) {
  const results = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await fn(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

export async function fetchFastQuotesBatch(symbols = [], exchange = 'NSE') {
  const unique = Array.from(
    new Set(
      (symbols || [])
        .map((s) => stripExchangeSuffix(s))
        .filter(Boolean)
    )
  );
  if (unique.length === 0) return [];
  const results = await mapWithConcurrency(unique, 6, (sym) => {
    const meta = findStockMeta(sym);
    return fetchFastLiveQuote(sym, exchange, { mcId: meta.mcId });
  });
  return results.filter((q) => q && !q.error && q.price > 0);
}

/**
 * Fetches Market Overview (NIFTY 50, SENSEX, Top Gainers, Top Losers, Most Active,
 * and full OHLCV-backed snapshots for the automated Stock Scanner).
 */
export async function fetchMarketOverview(
  exchange = 'NSE',
  { forceRefresh = false } = {}
) {
  const cacheKey = `${OVERVIEW_CACHE_KEY}_${exchange}`;

  if (!forceRefresh) {
    try {
      const cachedRaw = await AsyncStorage.getItem(cacheKey);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (cached && Date.now() - cached.fetchedAt < OVERVIEW_TTL_MS && cached.stocks?.length > 0) {
          return { ...cached, fromCache: true };
        }
      }
    } catch (_e) {
      // proceed to live fetch
    }
  }

  try {
    // 1. Live NIFTY 50 & SENSEX (Yahoo NSE/BSE matched on Native + cache-busted Moneycontrol)
    const indexResults = await fetchFastLiveIndices();

    // 2. Live universe stocks with 1Y OHLCV bars for Movers + Automated Scanner
    const rawQuotes = await mapWithConcurrency(
      MARKET_SCAN_SYMBOLS,
      5,
      (sym) => {
        const meta = findStockMeta(sym);
        return fetchStockQuoteAndHistory(sym, exchange, {
          range: '1y',
          interval: '1d',
          forceRefresh,
          mcId: meta.mcId,
        });
      }
    );

    const stocks = rawQuotes.filter((q) => q && !q.error && q.price > 0);

    if (stocks.length === 0 && indexResults.every((idx) => idx.error)) {
      throw new Error('Unable to connect to live NSE/BSE market feed');
    }

    const sortedByPct = [...stocks].sort((a, b) => b.changePct - a.changePct);
    const topGainers = sortedByPct.filter((s) => s.changePct >= 0).slice(0, 6);
    const topLosers = [...sortedByPct]
      .reverse()
      .filter((s) => s.changePct < 0)
      .slice(0, 6);
    const mostActive = [...stocks]
      .sort((a, b) => (b.volume || 0) * b.price - (a.volume || 0) * a.price)
      .slice(0, 6);

    // Use NIFTY 50 official adv/decl if available, else compute from scanned stocks
    const niftyIdx = indexResults.find((i) => i.id === 'NIFTY50');
    const stockAdvances = stocks.filter((s) => s.changePct > 0).length;
    const stockDeclines = stocks.filter((s) => s.changePct < 0).length;
    const advances =
      niftyIdx && (niftyIdx.advances > 0 || niftyIdx.declines > 0)
        ? niftyIdx.advances
        : stockAdvances;
    const declines =
      niftyIdx && (niftyIdx.advances > 0 || niftyIdx.declines > 0)
        ? niftyIdx.declines
        : stockDeclines;
    const totalBreadth = Math.max(advances + declines, stocks.length);
    const unchanged = Math.max(0, totalBreadth - advances - declines);
    const avgChangePct =
      stocks.length > 0
        ? stocks.reduce((acc, s) => acc + s.changePct, 0) / stocks.length
        : niftyIdx?.changePct || 0;

    let marketTrend = 'Sideways / Mixed';
    if (advances > declines * 1.4 && avgChangePct > 0.25) {
      marketTrend = 'Bullish Breadth';
    } else if (declines > advances * 1.4 && avgChangePct < -0.25) {
      marketTrend = 'Bearish Pressure';
    } else if (advances > declines) {
      marketTrend = 'Mildly Positive';
    } else if (declines > advances) {
      marketTrend = 'Mildly Cautious';
    }

    const payload = {
      exchange,
      indices: indexResults,
      stocks,
      topGainers,
      topLosers,
      mostActive,
      breadth: {
        advances,
        declines,
        unchanged,
        total: totalBreadth,
        avgChangePct,
        marketTrend,
      },
      fetchedAt: Date.now(),
      isStale: stocks.some((s) => s.isStale),
      fromCache: false,
      error: false,
    };

    AsyncStorage.setItem(cacheKey, JSON.stringify(payload)).catch(() => {});
    return payload;
  } catch (err) {
    try {
      const cachedRaw = await AsyncStorage.getItem(cacheKey);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (cached && cached.stocks?.length > 0) {
          return {
            ...cached,
            fromCache: true,
            isStale: true,
            error: false,
            offlineMessage: err?.message || 'Offline cached snapshot',
          };
        }
      }
    } catch (_e) {
      // ignore
    }

    return {
      exchange,
      indices: INDIAN_INDICES.map((m) => ({ ...m, price: null, error: true })),
      stocks: [],
      topGainers: [],
      topLosers: [],
      mostActive: [],
      breadth: {
        advances: 0,
        declines: 0,
        unchanged: 0,
        total: 0,
        avgChangePct: 0,
        marketTrend: 'Unavailable',
      },
      fetchedAt: Date.now(),
      error: true,
      errorMessage:
        err?.message ||
        'Live market feed unavailable. Please check your internet connection.',
    };
  }
}

/**
 * Search Indian stocks locally + live via Moneycontrol CORS-enabled autosuggestion API.
 */
export async function searchIndianStocks(query, exchange = 'NSE') {
  const q = String(query || '').trim();
  if (!q) return INDIAN_STOCKS.slice(0, 15);

  const upper = q.toUpperCase();
  const localMatches = INDIAN_STOCKS.filter(
    (s) =>
      s.symbol.includes(upper) ||
      s.name.toUpperCase().includes(upper) ||
      s.sector.toUpperCase().includes(upper) ||
      s.bseCode === upper
  );

  if (q.length >= 2) {
    try {
      const url = `https://www.moneycontrol.com/mccode/common/autosuggestion_solr.php?classic=true&query=${encodeURIComponent(
        q
      )}&type=1&format=json`;
      const res = await fetchWithTimeout(url, {}, 4500);
      if (res.ok) {
        const arr = await res.json();
        if (Array.isArray(arr)) {
          const remote = arr
            .filter((item) => item && item.sc_id && item.stock_name)
            .slice(0, 10)
            .map((item) => {
              // Parse "Tata Consultancy Services<span>INE467B01029, TCS, 532540</span>"
              const spanMatch = String(item.pdt_dis_nm || '').match(/<span[^>]*>(.*?)<\/span>/i);
              const tokens = spanMatch
                ? spanMatch[1].split(',').map((t) => t.trim())
                : [];
              const nseTicker =
                tokens.find((t) => /^[A-Z0-9&-]{2,15}$/.test(t) && !/^INE/.test(t) && !/^\d{6}$/.test(t)) ||
                item.sc_id;
              const bseCode = tokens.find((t) => /^\d{6}$/.test(t)) || '';
              if (nseTicker && item.sc_id) {
                resolvedMcIdCache.set(nseTicker.toUpperCase(), item.sc_id);
              }
              const known = findStockMeta(nseTicker);
              return {
                symbol: nseTicker.toUpperCase(),
                name: item.stock_name || known.name || nseTicker,
                sector: item.sc_sector || known.sector || 'Indian Equity',
                bseCode: bseCode || known.bseCode || '',
                mcId: item.sc_id,
              };
            });

          const seen = new Set(localMatches.map((m) => m.symbol));
          const combined = [...localMatches];
          remote.forEach((r) => {
            if (r.symbol && !seen.has(r.symbol)) {
              seen.add(r.symbol);
              combined.push(r);
            }
          });
          if (combined.length > 0) return combined;
        }
      }
    } catch (_e) {
      // fall through to local / custom lookup
    }
  }

  const cleanTicker = upper.replace(/[^A-Z0-9&-]/g, '');
  if (
    cleanTicker.length >= 2 &&
    cleanTicker.length <= 15 &&
    !localMatches.some((m) => m.symbol === cleanTicker)
  ) {
    return [
      ...localMatches,
      {
        symbol: cleanTicker,
        name: `${cleanTicker} (${exchange} Lookup)`,
        sector: 'Custom Ticker',
        bseCode: '',
        mcId: '',
      },
    ];
  }

  return localMatches;
}
