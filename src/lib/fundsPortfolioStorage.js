import AsyncStorage from '@react-native-async-storage/async-storage';
import { computeHoldingsFromOrders, isOrderSuccessful } from './paperTradingStorage';

const FUNDS_KEY_PREFIX = '@paper_trading_funds_v1_';
const ACTIVE_FUND_KEY_PREFIX = '@paper_active_fund_id_v1_';

export const FUND_TAGS = ['Swing', 'Long Term', 'Intraday', 'Custom'];

function round2(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export async function loadTradingFunds(userScope = 'guest') {
  try {
    const raw = await AsyncStorage.getItem(`${FUNDS_KEY_PREFIX}${userScope}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_e) {
    return [];
  }
}

export async function saveTradingFunds(userScope = 'guest', funds = []) {
  try {
    await AsyncStorage.setItem(
      `${FUNDS_KEY_PREFIX}${userScope}`,
      JSON.stringify(funds)
    );
  } catch (_e) {
    // ignore storage errors
  }
}

export async function loadActiveFundId(userScope = 'guest') {
  try {
    const val = await AsyncStorage.getItem(`${ACTIVE_FUND_KEY_PREFIX}${userScope}`);
    return val ? String(val) : '';
  } catch (_e) {
    return '';
  }
}

export async function saveActiveFundId(userScope = 'guest', fundId = '') {
  try {
    if (!fundId) {
      await AsyncStorage.removeItem(`${ACTIVE_FUND_KEY_PREFIX}${userScope}`);
    } else {
      await AsyncStorage.setItem(`${ACTIVE_FUND_KEY_PREFIX}${userScope}`, String(fundId));
    }
  } catch (_e) {
    // ignore storage errors
  }
}

export async function getActiveFund(userScope = 'guest') {
  const [funds, activeId] = await Promise.all([
    loadTradingFunds(userScope),
    loadActiveFundId(userScope),
  ]);
  if (!activeId) return null;
  return funds.find((f) => f.id === activeId) || null;
}

export async function createTradingFund(
  userScope = 'guest',
  { name, tag = 'Swing', initialCapital = 0, makeActive = true }
) {
  const existing = await loadTradingFunds(userScope);
  const now = Date.now();
  const cleanName = String(name || '').trim();
  const cap = Math.max(0, round2(initialCapital));

  const newFund = {
    id: `FUND_${now}_${Math.floor(Math.random() * 1000)}`,
    name: cleanName || `Fund ${existing.length + 1}`,
    tag: FUND_TAGS.includes(tag) ? tag : 'Custom',
    addedCapital: cap,
    createdAt: now,
    updatedAt: now,
  };

  const next = [newFund, ...existing];
  await saveTradingFunds(userScope, next);
  if (makeActive) {
    await saveActiveFundId(userScope, newFund.id);
  }
  return { funds: next, created: newFund };
}

export async function addCapitalToFund(userScope = 'guest', fundId, amount = 0) {
  const delta = round2(amount);
  const existing = await loadTradingFunds(userScope);
  const next = existing.map((f) =>
    f.id === fundId
      ? {
          ...f,
          addedCapital: Math.max(0, round2((f.addedCapital || 0) + delta)),
          updatedAt: Date.now(),
        }
      : f
  );
  await saveTradingFunds(userScope, next);
  return next;
}

export async function deleteTradingFund(userScope = 'guest', fundId) {
  const existing = await loadTradingFunds(userScope);
  const next = existing.filter((f) => f.id !== fundId);
  await saveTradingFunds(userScope, next);

  const activeId = await loadActiveFundId(userScope);
  if (activeId === fundId) {
    await saveActiveFundId(userScope, '');
  }
  return next;
}

/**
 * Computes realized P&L and win-rate across completed orders using
 * chronological weighted-average cost basis per symbol+exchange.
 */
export function computeTradeStats(orders = []) {
  const chronological = [...orders]
    .filter((o) => isOrderSuccessful(o))
    .sort((a, b) => (a.executedAt || a.createdAt || 0) - (b.executedAt || b.createdAt || 0));

  const posMap = new Map();
  let realizedPnl = 0;
  let buyCount = 0;
  let sellCount = 0;
  let closedTrades = 0;
  let winningClosed = 0;

  for (const ord of chronological) {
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
        0
    );
    const totalVal = ord.totalValue > 0 ? round2(ord.totalValue) : round2(qty * px);

    if (!posMap.has(key)) {
      posMap.set(key, { netQty: 0, avgPrice: 0 });
    }
    const pos = posMap.get(key);

    if (action === 'Buy') {
      buyCount += 1;
      if (pos.netQty < 0) {
        // Covering an open Short position
        const shortQty = Math.abs(pos.netQty);
        const coverQty = Math.min(shortQty, qty);
        const tradePnl = round2(coverQty * (pos.avgPrice - px));
        realizedPnl = round2(realizedPnl + tradePnl);
        closedTrades += 1;
        if (tradePnl > 0) winningClosed += 1;

        const remLong = qty - coverQty;
        if (remLong > 0) {
          pos.netQty = remLong;
          pos.avgPrice = px;
        } else {
          pos.netQty += coverQty;
          if (pos.netQty === 0) pos.avgPrice = 0;
        }
      } else {
        const nextQty = pos.netQty + qty;
        pos.avgPrice = nextQty > 0 ? (pos.netQty * pos.avgPrice + totalVal) / nextQty : 0;
        pos.netQty = nextQty;
      }
    } else {
      sellCount += 1;
      if (pos.netQty > 0) {
        // Closing an open Long position
        const closeQty = Math.min(pos.netQty, qty);
        const tradePnl = round2(closeQty * (px - pos.avgPrice));
        realizedPnl = round2(realizedPnl + tradePnl);
        closedTrades += 1;
        if (tradePnl > 0) winningClosed += 1;

        const remShort = qty - closeQty;
        if (remShort > 0) {
          pos.netQty = -remShort;
          pos.avgPrice = px;
        } else {
          pos.netQty -= closeQty;
          if (pos.netQty === 0) pos.avgPrice = 0;
        }
      } else {
        // Opening or adding to a Short position
        const prevShort = Math.abs(pos.netQty);
        const nextShort = prevShort + qty;
        pos.avgPrice = nextShort > 0 ? (prevShort * pos.avgPrice + totalVal) / nextShort : 0;
        pos.netQty = -nextShort;
      }
    }
  }

  const pendingCount = orders.filter((o) => o?.status === 'Pending').length;
  const winRate = closedTrades > 0 ? round2((winningClosed / closedTrades) * 100) : 0;

  return {
    realizedPnl,
    buyCount,
    sellCount,
    closedCount: closedTrades,
    executedCount: buyCount + sellCount,
    pendingCount,
    winRate,
  };
}

/**
 * Builds complete intermediate-level portfolio metrics for a subset of orders
 * (either a specific fund or all orders combined).
 */
export function buildPortfolioAnalytics(orders = [], addedCapital = 0) {
  const holdings = computeHoldingsFromOrders(orders);
  const stats = computeTradeStats(orders);

  const totalInvested = round2(holdings.reduce((acc, h) => acc + (h.totalInvested || 0), 0));
  const currentValue = round2(holdings.reduce((acc, h) => acc + (h.currentValue || 0), 0));
  const unrealizedPnl = round2(holdings.reduce((acc, h) => acc + (h.pnl || 0), 0));
  const unrealizedPct =
    totalInvested > 0 ? round2((unrealizedPnl / totalInvested) * 100) : 0;
  const todayPnl = round2(holdings.reduce((acc, h) => acc + (h.todayPnl || 0), 0));
  const totalPnl = round2(unrealizedPnl + stats.realizedPnl);

  const hasCapitalAdded = addedCapital > 0;
  const availableCash = hasCapitalAdded
    ? round2(addedCapital + stats.realizedPnl - totalInvested)
    : 0;
  const utilizationPct =
    hasCapitalAdded && addedCapital > 0
      ? Math.min(100, Math.max(0, round2((totalInvested / addedCapital) * 100)))
      : 0;
  const netReturnPct = hasCapitalAdded
    ? round2((totalPnl / addedCapital) * 100)
    : unrealizedPct;

  const sortedByPnlPct = [...holdings].sort((a, b) => (b.pnlPct || 0) - (a.pnlPct || 0));
  const topGainer = sortedByPnlPct.length > 0 && sortedByPnlPct[0].pnl > 0 ? sortedByPnlPct[0] : null;
  const topLoser =
    sortedByPnlPct.length > 0 && sortedByPnlPct[sortedByPnlPct.length - 1].pnl < 0
      ? sortedByPnlPct[sortedByPnlPct.length - 1]
      : null;

  const enrichedHoldings = holdings.map((h) => ({
    ...h,
    weightPct: currentValue > 0 ? round2(((h.currentValue || 0) / currentValue) * 100) : 0,
  }));

  return {
    holdings: enrichedHoldings,
    stats,
    totalInvested,
    currentValue,
    unrealizedPnl,
    unrealizedPct,
    todayPnl,
    totalPnl,
    addedCapital: round2(addedCapital),
    hasCapitalAdded,
    availableCash,
    utilizationPct,
    netReturnPct,
    topGainer,
    topLoser,
  };
}

/**
 * Computes per-fund summaries + combined portfolio view from stored funds & orders.
 */
export function buildAllFundsPortfolio(funds = [], orders = []) {
  const fundIds = new Set(funds.map((f) => f.id));
  const totalAddedCapital = round2(
    funds.reduce((acc, f) => acc + (Number(f.addedCapital) || 0), 0)
  );

  const perFund = funds.map((fund) => {
    const fundOrders = orders.filter((o) => o.fundId === fund.id);
    const analytics = buildPortfolioAnalytics(fundOrders, Number(fund.addedCapital) || 0);
    return {
      fund,
      orders: fundOrders,
      ...analytics,
    };
  });

  const unassignedOrders = orders.filter((o) => !o.fundId || !fundIds.has(o.fundId));
  const combined = buildPortfolioAnalytics(orders, totalAddedCapital);

  return {
    combined,
    perFund,
    unassignedOrders,
    totalFundsCount: funds.length,
    totalAddedCapital,
  };
}
