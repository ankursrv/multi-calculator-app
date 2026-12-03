import AsyncStorage from '@react-native-async-storage/async-storage';

const ORDER_REPORT_KEY_PREFIX = '@paper_order_report_v1_';

function round2(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export async function loadOrderReport(userScope = 'guest') {
  try {
    const raw = await AsyncStorage.getItem(`${ORDER_REPORT_KEY_PREFIX}${userScope}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_e) {
    return [];
  }
}

export async function saveOrderReport(userScope = 'guest', orders = []) {
  try {
    await AsyncStorage.setItem(
      `${ORDER_REPORT_KEY_PREFIX}${userScope}`,
      JSON.stringify(orders)
    );
  } catch (_e) {
    // ignore storage errors
  }
}

export async function appendOrderReport(userScope = 'guest', orderSummary) {
  const existing = await loadOrderReport(userScope);
  const next = [orderSummary, ...existing];
  await saveOrderReport(userScope, next);
  return next;
}

export async function deleteOrderReportEntry(userScope = 'guest', orderId) {
  const existing = await loadOrderReport(userScope);
  const next = existing.filter((o) => o.id !== orderId);
  await saveOrderReport(userScope, next);
  return next;
}

/**
 * Builds a Trade Order summary record from the Trade Order form inputs.
 * No fields are mandatory; incomplete or untriggered limit orders stay 'Pending',
 * while valid market/matched orders become 'Successful'.
 */
export function buildTradeOrderRecord({
  exchange = 'NSE',
  symbol = '',
  stockName = '',
  action = 'Buy',
  quantity = 0,
  marketPrice = 0,
  triggerPrice = 0,
}) {
  const cleanSym = String(symbol || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9&-]/g, '');
  const qty = Math.max(0, Math.floor(Number(quantity) || 0));
  const mPrice = round2(marketPrice);
  const tPrice = round2(triggerPrice);
  const normalizedAction = action === 'Sell' ? 'Sell' : 'Buy';

  const hasValidStock = cleanSym.length > 0;
  const hasValidQty = qty > 0;
  const hasValidPrice = mPrice > 0 || tPrice > 0;

  let status = 'Pending';
  let triggerDirection = 'MARKET';
  let executionPrice = mPrice > 0 ? mPrice : tPrice;

  if (hasValidStock && hasValidQty && hasValidPrice) {
    if (tPrice <= 0 || mPrice <= 0 || Math.abs(tPrice - mPrice) < 0.01) {
      // Market order or trigger matches current price -> immediate execution
      status = 'Successful';
      executionPrice = tPrice > 0 ? tPrice : mPrice;
    } else {
      // Pending until live market price reaches user's Trigger Price
      status = 'Pending';
      triggerDirection = tPrice < mPrice ? 'DOWN' : 'UP';
    }
  }

  const totalValue = round2(qty * (executionPrice || 0));
  const ordPrice = tPrice > 0 ? tPrice : mPrice;
  const now = Date.now();

  return {
    id: `ORD_${cleanSym || 'ORDER'}_${now}`,
    exchange: exchange === 'BSE' ? 'BSE' : 'NSE',
    symbol: cleanSym || 'N/A',
    stockName: String(stockName || cleanSym || 'Unspecified Stock').trim(),
    action: normalizedAction,
    quantity: qty,
    placedPrice: mPrice, // Immutable reference market price entered/shown at placement
    ordPrice, // Order price (Trigger Price if set, else placed Market Price)
    marketPrice: mPrice, // Live updating CMP
    triggerPrice: tPrice,
    executionPrice: status === 'Successful' ? executionPrice : 0,
    totalValue,
    status, // 'Pending' | 'Successful'
    triggerDirection,
    createdAt: now,
    executedAt: status === 'Successful' ? now : null,
  };
}

/**
 * Calculates live P&L diff & percentage against order price entered during Buy/Sell.
 */
export function calcOrderLiveMetrics(ord) {
  const liveCmp = round2(ord?.marketPrice ?? ord?.placedPrice ?? ord?.entryPrice ?? 0);
  const ordPrice = round2(
    ord?.ordPrice ??
      ((ord?.triggerPrice ?? 0) > 0
        ? ord.triggerPrice
        : ord?.placedPrice ?? ord?.entryPrice ?? 0)
  );
  const refBase = round2(
    (ord?.placedPrice ?? 0) > 0 ? ord.placedPrice : ordPrice
  );
  const isSell = (ord?.action || ord?.side) === 'Sell' || ord?.side === 'SELL';

  const comparePrice = ordPrice > 0 ? ordPrice : refBase;
  let diff = 0;
  let diffPct = 0;
  if (liveCmp > 0 && comparePrice > 0) {
    diff = isSell ? comparePrice - liveCmp : liveCmp - comparePrice;
    diffPct = (diff / comparePrice) * 100;
  }

  return {
    liveCmp,
    ordPrice,
    diff: round2(diff),
    diffPct: round2(diffPct),
    isProfit: diff >= 0,
  };
}

/**
 * Fetches latest live CMP for all orders and promotes triggered Pending orders to 'Successful'.
 */
export async function syncPendingOrdersWithMarket(orders = [], fetchQuoteFn) {
  if (!Array.isArray(orders) || orders.length === 0 || typeof fetchQuoteFn !== 'function') {
    return { orders, updatedCount: 0, livePriceChanged: false };
  }

  let updatedCount = 0;
  let livePriceChanged = false;

  // Deduplicate live quote requests by symbol+exchange
  const quoteCache = new Map();
  const getLiveCmp = async (sym, exch) => {
    const key = `${sym}_${exch}`;
    if (quoteCache.has(key)) return quoteCache.get(key);
    try {
      const quote = await fetchQuoteFn(sym, exch, {
        range: '1mo',
        interval: '1d',
        forceRefresh: true,
      });
      const cmp = quote && !quote.error && quote.price > 0 ? round2(quote.price) : 0;
      quoteCache.set(key, cmp);
      return cmp;
    } catch (_e) {
      quoteCache.set(key, 0);
      return 0;
    }
  };

  const nextOrders = await Promise.all(
    orders.map(async (ord) => {
      if (!ord.symbol || ord.symbol === 'N/A') {
        return ord;
      }

      const liveCmp = await getLiveCmp(ord.symbol, ord.exchange || 'NSE');
      if (liveCmp <= 0) return ord;

      if (liveCmp !== ord.marketPrice) {
        livePriceChanged = true;
      }

      const canTrigger =
        ord.status === 'Pending' &&
        (ord.quantity || 0) > 0 &&
        (ord.triggerPrice || 0) > 0;

      if (canTrigger) {
        const hit =
          ord.triggerDirection === 'DOWN'
            ? liveCmp <= ord.triggerPrice
            : ord.triggerDirection === 'UP'
            ? liveCmp >= ord.triggerPrice
            : true;

        if (hit) {
          updatedCount += 1;
          return {
            ...ord,
            status: 'Successful',
            marketPrice: liveCmp,
            executionPrice: liveCmp,
            totalValue: round2(ord.quantity * liveCmp),
            executedAt: Date.now(),
          };
        }
      }

      return { ...ord, marketPrice: liveCmp };
    })
  );

  return { orders: nextOrders, updatedCount, livePriceChanged };
}
