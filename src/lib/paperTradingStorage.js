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

export async function updatePendingOrderTrigger(
  userScope = 'guest',
  orderId,
  updateOrTriggerPrice
) {
  const existing = await loadOrderReport(userScope);
  const isObj =
    updateOrTriggerPrice !== null && typeof updateOrTriggerPrice === 'object';
  const rawTrigger = isObj
    ? updateOrTriggerPrice.triggerPrice
    : updateOrTriggerPrice;
  const rawQty = isObj ? updateOrTriggerPrice.quantity : undefined;

  const parsedTrigger = round2(rawTrigger);
  const next = existing.map((ord) => {
    if (ord.id !== orderId || ord.status !== 'Pending') return ord;

    const nextQty =
      rawQty !== undefined && Number.isFinite(Number(rawQty)) && Math.floor(Number(rawQty)) > 0
        ? Math.floor(Number(rawQty))
        : Math.max(1, Math.floor(Number(ord.quantity ?? ord.qty) || 1));

    const liveCmp = round2(ord.marketPrice ?? ord.placedPrice ?? 0);
    const hasValidStock = String(ord.symbol || '').trim() && ord.symbol !== 'N/A';
    const hasValidQty = nextQty > 0;
    const immediateMatch =
      hasValidStock &&
      hasValidQty &&
      parsedTrigger > 0 &&
      (liveCmp <= 0 || Math.abs(parsedTrigger - liveCmp) < 0.01);

    if (immediateMatch) {
      const execPx = liveCmp > 0 ? liveCmp : parsedTrigger;
      return {
        ...ord,
        quantity: nextQty,
        triggerPrice: parsedTrigger,
        ordPrice: parsedTrigger,
        status: 'Successful',
        triggerDirection: 'MARKET',
        executionPrice: execPx,
        totalValue: round2(nextQty * execPx),
        executedAt: Date.now(),
      };
    }

    const triggerDirection =
      parsedTrigger > 0 && liveCmp > 0
        ? parsedTrigger < liveCmp
          ? 'DOWN'
          : 'UP'
        : 'MARKET';

    return {
      ...ord,
      quantity: nextQty,
      triggerPrice: parsedTrigger,
      ordPrice: parsedTrigger > 0 ? parsedTrigger : round2(ord.placedPrice ?? 0),
      totalValue: round2(nextQty * (parsedTrigger > 0 ? parsedTrigger : liveCmp || 0)),
      triggerDirection,
    };
  });

  await saveOrderReport(userScope, next);
  return next;
}

export function estimateTradeCharges({ quantity = 0, price = 0 }) {
  const qty = Math.max(0, Math.floor(Number(quantity) || 0));
  const px = Math.max(0, Number(price) || 0);
  const orderValue = round2(qty * px);

  if (orderValue <= 0) {
    return { orderValue: 0, estCharges: 0 };
  }

  // Approximate equity charges: STT (~0.1%) + exchange txn (~0.00345%) + GST (18% on txn)
  const stt = orderValue * 0.001;
  const exchangeTxn = orderValue * 0.0000345;
  const gst = exchangeTxn * 0.18;
  const estCharges = round2(stt + exchangeTxn + gst);

  return {
    orderValue,
    estCharges,
  };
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
  mcId = '',
  action = 'Buy',
  quantity = 0,
  marketPrice = 0,
  triggerPrice = 0,
  previousClose = 0,
  dayChange = 0,
  dayChangePct = 0,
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
    mcId: String(mcId || '').trim(),
    action: normalizedAction,
    quantity: qty,
    placedPrice: mPrice, // Immutable reference market price entered/shown at placement
    ordPrice, // Order price (Trigger Price if set, else placed Market Price)
    marketPrice: mPrice, // Live updating CMP
    previousClose: round2(previousClose),
    dayChange: round2(dayChange),
    dayChangePct: round2(dayChangePct),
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

export function isOrderSuccessful(ord) {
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

/**
 * Computes active Holdings from completed ('Successful') Buy and Sell orders
 * sorted chronologically (oldest -> newest) so weighted average buy price and
 * remaining net held shares are accurate.
 */
export function computeHoldingsFromOrders(orders = []) {
  if (!Array.isArray(orders) || orders.length === 0) return [];

  const chronological = [...orders].sort(
    (a, b) => (a.createdAt || a.openedAt || 0) - (b.createdAt || b.openedAt || 0)
  );

  const map = new Map();

  for (const ord of chronological) {
    if (!isOrderSuccessful(ord)) continue;

    const sym = String(ord.symbol || '').trim().toUpperCase();
    if (!sym || sym === 'N/A') continue;

    const qty = Math.max(0, Math.floor(Number(ord.quantity ?? ord.qty) || 0));
    if (qty <= 0) continue;

    const exch = ord.exchange === 'BSE' ? 'BSE' : 'NSE';
    const key = `${sym}_${exch}`;
    const action = (ord.action || (ord.side === 'SELL' ? 'Sell' : 'Buy')) === 'Sell' ? 'Sell' : 'Buy';
    const px = round2(
      (ord.executionPrice > 0 ? ord.executionPrice : null) ??
        (ord.ordPrice > 0 ? ord.ordPrice : null) ??
        (ord.marketPrice > 0 ? ord.marketPrice : null) ??
        (ord.placedPrice > 0 ? ord.placedPrice : null) ??
        (ord.entryPrice > 0 ? ord.entryPrice : null) ??
        0
    );
    const txTotal =
      ord.totalValue > 0 ? round2(ord.totalValue) : round2(qty * px);
    const liveCmp = round2(ord.marketPrice ?? px);
    const prevClose = round2(ord.previousClose ?? 0);
    const ordDayChange = round2(ord.dayChange ?? 0);
    const ordDayChangePct = round2(ord.dayChangePct ?? 0);
    const txTime = Number(ord.executedAt || ord.createdAt || ord.openedAt || 0);

    if (!map.has(key)) {
      map.set(key, {
        key,
        symbol: sym,
        exchange: exch,
        stockName: ord.stockName || sym,
        netQty: 0,
        qty: 0,
        avgBuyPrice: 0,
        totalInvested: 0,
        livePrice: liveCmp,
        previousClose: prevClose,
        dayChange: ordDayChange,
        dayChangePct: ordDayChangePct,
        lastBuyAt: 0,
      });
    }

    const pos = map.get(key);
    if (liveCmp > 0) pos.livePrice = liveCmp;
    if (prevClose > 0) pos.previousClose = prevClose;
    if (ord.dayChange !== undefined && ord.dayChange !== null) {
      pos.dayChange = ordDayChange;
      pos.dayChangePct = ordDayChangePct;
    }
    if (ord.stockName && ord.stockName !== sym) pos.stockName = ord.stockName;
    if (txTime > pos.lastBuyAt) pos.lastBuyAt = txTime;

    if (action === 'Buy') {
      if (pos.netQty >= 0) {
        const nextQty = pos.netQty + qty;
        const nextCost = pos.totalInvested + txTotal;
        pos.netQty = nextQty;
        pos.qty = nextQty;
        pos.totalInvested = round2(nextCost);
        pos.avgBuyPrice = nextQty > 0 ? round2(nextCost / nextQty) : 0;
      } else {
        const shortQty = Math.abs(pos.netQty);
        const coverQty = Math.min(shortQty, qty);
        const remainingShort = shortQty - coverQty;
        const leftoverLong = qty - coverQty;

        if (leftoverLong > 0) {
          pos.netQty = leftoverLong;
          pos.qty = leftoverLong;
          pos.avgBuyPrice = px;
          pos.totalInvested = round2(leftoverLong * px);
        } else {
          pos.netQty = -remainingShort;
          pos.qty = remainingShort;
          pos.totalInvested =
            remainingShort > 0 ? round2(remainingShort * pos.avgBuyPrice) : 0;
          pos.avgBuyPrice = remainingShort > 0 ? pos.avgBuyPrice : 0;
        }
      }
    } else if (pos.netQty > 0) {
      const closeQty = Math.min(pos.netQty, qty);
      const remainingLong = pos.netQty - closeQty;
      const extraShort = qty - closeQty;

      if (extraShort > 0) {
        pos.netQty = -extraShort;
        pos.qty = extraShort;
        pos.avgBuyPrice = px;
        pos.totalInvested = round2(extraShort * px);
      } else {
        pos.netQty = remainingLong;
        pos.qty = remainingLong;
        pos.totalInvested =
          remainingLong > 0 ? round2(remainingLong * pos.avgBuyPrice) : 0;
        pos.avgBuyPrice = remainingLong > 0 ? pos.avgBuyPrice : 0;
      }
    } else {
      const prevShort = Math.abs(pos.netQty);
      const nextShort = prevShort + qty;
      const nextCost = pos.totalInvested + txTotal;
      pos.netQty = -nextShort;
      pos.qty = nextShort;
      pos.totalInvested = round2(nextCost);
      pos.avgBuyPrice = nextShort > 0 ? round2(nextCost / nextShort) : 0;
    }
  }

  return Array.from(map.values())
    .filter((h) => h.netQty !== 0)
    .sort((a, b) => (b.lastBuyAt || 0) - (a.lastBuyAt || 0))
    .map((h) => {
      const isShort = h.netQty < 0;
      const absQty = Math.abs(h.netQty);
      const livePx = h.livePrice || h.avgBuyPrice;
      const currentVal = round2(absQty * livePx);
      const pnl = isShort
        ? round2(h.totalInvested - currentVal)
        : round2(currentVal - h.totalInvested);
      const pnlPct = h.totalInvested > 0 ? round2((pnl / h.totalInvested) * 100) : 0;
      const prevClose = round2(h.previousClose || 0);
      const hasPrevClose = prevClose > 0 && h.livePrice > 0;
      const rawDayDiff = hasPrevClose
        ? h.livePrice - prevClose
        : round2(h.dayChange || 0);
      const dayDiffPerShare = isShort ? -rawDayDiff : rawDayDiff;
      const todayPnl = round2(absQty * dayDiffPerShare);
      const todayPnlPct = hasPrevClose
        ? round2((dayDiffPerShare / prevClose) * 100)
        : round2(isShort ? -(h.dayChangePct || 0) : h.dayChangePct || 0);
      return {
        ...h,
        qty: absQty,
        isShort,
        positionType: isShort ? 'SHORT' : 'LONG',
        currentValue: currentVal,
        pnl,
        pnlPct,
        isProfit: pnl >= 0,
        todayPnl,
        todayPnlPct,
        isTodayProfit: todayPnl >= 0,
      };
    });
}

export function getAvailableHoldingQty(orders = [], symbol = '', exchange = 'NSE') {
  const cleanSym = String(symbol || '').trim().toUpperCase();
  if (!cleanSym) return 0;
  const targetExch = exchange === 'BSE' ? 'BSE' : 'NSE';
  const holdings = computeHoldingsFromOrders(orders);
  const match = holdings.find(
    (h) => h.symbol === cleanSym && h.exchange === targetExch
  );
  return match && match.netQty > 0 ? match.netQty : 0;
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
  const getLiveQuote = async (sym, exch, mcId = '') => {
    const key = `${sym}_${exch}`;
    if (quoteCache.has(key)) return quoteCache.get(key);
    try {
      const quote = await fetchQuoteFn(sym, exch, {
        range: '1mo',
        interval: '1d',
        forceRefresh: true,
        mcId,
      });
      const cmp = quote && !quote.error && quote.price > 0 ? round2(quote.price) : 0;
      const previousClose =
        quote && !quote.error && quote.previousClose > 0 ? round2(quote.previousClose) : 0;
      const dayChange =
        quote && !quote.error && Number.isFinite(Number(quote.change))
          ? round2(quote.change)
          : previousClose > 0 && cmp > 0
          ? round2(cmp - previousClose)
          : 0;
      const dayChangePct =
        quote && !quote.error && Number.isFinite(Number(quote.changePct))
          ? round2(quote.changePct)
          : previousClose > 0 && cmp > 0
          ? round2(((cmp - previousClose) / previousClose) * 100)
          : 0;
      const info = { cmp, previousClose, dayChange, dayChangePct };
      quoteCache.set(key, info);
      return info;
    } catch (_e) {
      const info = { cmp: 0, previousClose: 0, dayChange: 0, dayChangePct: 0 };
      quoteCache.set(key, info);
      return info;
    }
  };

  const nextOrders = await Promise.all(
    orders.map(async (ord) => {
      if (!ord.symbol || ord.symbol === 'N/A') {
        return ord;
      }

      const {
        cmp: liveCmp,
        previousClose,
        dayChange,
        dayChangePct,
      } = await getLiveQuote(ord.symbol, ord.exchange || 'NSE', ord.mcId || '');
      if (liveCmp <= 0) return ord;

      const nextPrevClose = previousClose > 0 ? previousClose : round2(ord.previousClose || 0);
      if (
        liveCmp !== ord.marketPrice ||
        nextPrevClose !== round2(ord.previousClose || 0) ||
        dayChange !== round2(ord.dayChange || 0)
      ) {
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
            previousClose: nextPrevClose,
            dayChange,
            dayChangePct,
            executionPrice: liveCmp,
            totalValue: round2(ord.quantity * liveCmp),
            executedAt: Date.now(),
          };
        }
      }

      return {
        ...ord,
        marketPrice: liveCmp,
        previousClose: nextPrevClose,
        dayChange,
        dayChangePct,
      };
    })
  );

  return { orders: nextOrders, updatedCount, livePriceChanged };
}

/**
 * Matches completed Buy & Sell legs chronologically (FIFO per symbol+exchange).
 * - Unclosed open positions stay in `openHoldings` (for Holdings page).
 * - Completed Buy+Sell (or Short Sell+Buy) round-trips go into `executedReports`
 *   with status 'Fully Executed' (for Order Report & Order Details).
 */
export function buildTradeLifecycle(orders = []) {
  if (!Array.isArray(orders) || orders.length === 0) {
    return {
      pendingOrRejectedOrders: [],
      openHoldings: [],
      executedReports: [],
    };
  }

  const pendingOrRejectedOrders = orders.filter((ord) => !isOrderSuccessful(ord));
  const completedOrders = orders
    .filter((ord) => isOrderSuccessful(ord))
    .sort(
      (a, b) =>
        (a.executedAt || a.createdAt || a.openedAt || 0) -
        (b.executedAt || b.createdAt || b.openedAt || 0)
    );

  const queues = new Map();
  const executedReports = [];
  let sliceIdx = 0;

  for (const ord of completedOrders) {
    const sym = String(ord.symbol || '').trim().toUpperCase();
    const qty = Math.max(0, Math.floor(Number(ord.quantity ?? ord.qty) || 0));
    if (!sym || sym === 'N/A' || qty <= 0) continue;

    const exch = ord.exchange === 'BSE' ? 'BSE' : 'NSE';
    const key = `${sym}_${exch}`;
    const action = (ord.action || (ord.side === 'SELL' ? 'Sell' : 'Buy')) === 'Sell' ? 'Sell' : 'Buy';
    const px = round2(
      (ord.executionPrice > 0 ? ord.executionPrice : null) ??
        (ord.ordPrice > 0 ? ord.ordPrice : null) ??
        (ord.marketPrice > 0 ? ord.marketPrice : null) ??
        (ord.placedPrice > 0 ? ord.placedPrice : null) ??
        (ord.entryPrice > 0 ? ord.entryPrice : null) ??
        0
    );
    const liveCmp = round2(ord.marketPrice ?? px);
    const txTime = Number(ord.executedAt || ord.createdAt || ord.openedAt || 0);
    const trig = round2(ord.triggerPrice ?? 0);

    if (!queues.has(key)) {
      queues.set(key, { longLots: [], shortLots: [] });
    }
    const q = queues.get(key);
    let remaining = qty;

    if (action === 'Sell') {
      // Match against open Long lots first
      while (remaining > 0 && q.longLots.length > 0) {
        const entry = q.longLots[0];
        const matchedQty = Math.min(entry.remainingQty, remaining);
        sliceIdx += 1;

        const buyPx = entry.price;
        const sellPx = px;
        const pnl = round2(matchedQty * (sellPx - buyPx));
        const pnlPct = buyPx > 0 ? round2(((sellPx - buyPx) / buyPx) * 100) : 0;

        executedReports.push({
          id: `EXEC_${entry.order.id}_${ord.id}_${sliceIdx}`,
          sourceMatches: [
            { orderId: entry.order.id, matchedQty },
            { orderId: ord.id, matchedQty },
          ],
          symbol: sym,
          exchange: exch,
          stockName: ord.stockName || entry.order.stockName || sym,
          mcId: ord.mcId || entry.order.mcId || '',
          firstAction: 'Buy',
          status: 'Fully Executed',
          quantity: matchedQty,
          buyPrice: buyPx,
          sellPrice: sellPx,
          buyTriggerPrice: entry.triggerPrice,
          sellTriggerPrice: trig,
          buyTime: entry.time,
          sellTime: txTime,
          createdAt: Math.min(entry.time || txTime, txTime),
          executedAt: Math.max(entry.time || 0, txTime),
          marketPrice: liveCmp > 0 ? liveCmp : sellPx,
          pnl,
          pnlPct,
          isProfit: pnl >= 0,
          fundName: ord.fundName || entry.order.fundName || '',
        });

        entry.remainingQty -= matchedQty;
        remaining -= matchedQty;
        if (entry.remainingQty <= 0) q.longLots.shift();
      }

      if (remaining > 0) {
        q.shortLots.push({
          order: ord,
          remainingQty: remaining,
          price: px,
          triggerPrice: trig,
          time: txTime,
        });
      }
    } else {
      // Buy: match against open Short lots first
      while (remaining > 0 && q.shortLots.length > 0) {
        const entry = q.shortLots[0];
        const matchedQty = Math.min(entry.remainingQty, remaining);
        sliceIdx += 1;

        const buyPx = px;
        const sellPx = entry.price;
        const pnl = round2(matchedQty * (sellPx - buyPx));
        const pnlPct = sellPx > 0 ? round2(((sellPx - buyPx) / sellPx) * 100) : 0;

        executedReports.push({
          id: `EXEC_${entry.order.id}_${ord.id}_${sliceIdx}`,
          sourceMatches: [
            { orderId: entry.order.id, matchedQty },
            { orderId: ord.id, matchedQty },
          ],
          symbol: sym,
          exchange: exch,
          stockName: ord.stockName || entry.order.stockName || sym,
          mcId: ord.mcId || entry.order.mcId || '',
          firstAction: 'Sell',
          status: 'Fully Executed',
          quantity: matchedQty,
          buyPrice: buyPx,
          sellPrice: sellPx,
          buyTriggerPrice: trig,
          sellTriggerPrice: entry.triggerPrice,
          buyTime: txTime,
          sellTime: entry.time,
          createdAt: Math.min(entry.time || txTime, txTime),
          executedAt: Math.max(entry.time || 0, txTime),
          marketPrice: liveCmp > 0 ? liveCmp : buyPx,
          pnl,
          pnlPct,
          isProfit: pnl >= 0,
          fundName: ord.fundName || entry.order.fundName || '',
        });

        entry.remainingQty -= matchedQty;
        remaining -= matchedQty;
        if (entry.remainingQty <= 0) q.shortLots.shift();
      }

      if (remaining > 0) {
        q.longLots.push({
          order: ord,
          remainingQty: remaining,
          price: px,
          triggerPrice: trig,
          time: txTime,
        });
      }
    }
  }

  executedReports.sort((a, b) => (b.executedAt || 0) - (a.executedAt || 0));

  return {
    pendingOrRejectedOrders,
    openHoldings: computeHoldingsFromOrders(orders),
    executedReports,
  };
}

export async function deleteExecutedCycle(userScope = 'guest', cycle) {
  const existing = await loadOrderReport(userScope);
  if (!cycle || !Array.isArray(cycle.sourceMatches)) {
    return existing;
  }

  const deductMap = new Map();
  for (const m of cycle.sourceMatches) {
    if (!m?.orderId) continue;
    deductMap.set(m.orderId, (deductMap.get(m.orderId) || 0) + (m.matchedQty || 0));
  }

  const next = [];
  for (const ord of existing) {
    const deduct = deductMap.get(ord.id) || 0;
    if (deduct <= 0) {
      next.push(ord);
      continue;
    }
    const ordQty = Math.max(0, Math.floor(Number(ord.quantity ?? ord.qty) || 0));
    const rem = ordQty - deduct;
    if (rem > 0) {
      const unitPx =
        ord.executionPrice > 0
          ? ord.executionPrice
          : ord.ordPrice > 0
          ? ord.ordPrice
          : ord.marketPrice || 0;
      next.push({
        ...ord,
        quantity: rem,
        totalValue: round2(rem * unitPx),
      });
    }
  }

  await saveOrderReport(userScope, next);
  return next;
}
