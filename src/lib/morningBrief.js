// Morning Brief — a daily pre-market report built from the same analysis engine
// the Stock Market screen already uses.
//
// Design rules:
//  - This file is pure logic. It never fetches. The caller passes the quotes in
//    (see buildMorningBrief), so the report can be tested without a network.
//  - It never places an order. It only writes a report.
//  - Every number here comes from analyzeStockTechnicals / runIntradayPicksScanner,
//    so the report can never disagree with the screens.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_RISK_CONFIG,
  analyzeStockTechnicals,
  runIntradayPicksScanner,
} from './technicalAnalysisEngine';

const BRIEF_PREFIX = '@morning_brief_v1_';
const BRIEF_INDEX_KEY = '@morning_brief_index_v1';
const MAX_HISTORY = 30;

const DISCLAIMER =
  'Ye report sirf technical indicators (RSI, MACD, EMA, ATR, volume) par bani hai. ' +
  'Ye investment advice nahi hai. Market risk hai. Pehle paper trade karo.';

// ── IST helpers ────────────────────────────────────────────────────────────
// The market runs on IST, so "today" means IST today, not device local today.
export function istDate(now = new Date()) {
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
  return new Date(utcMs + 5.5 * 3600000);
}

export function istDateKey(now = new Date()) {
  const d = istDate(now);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function istClockLabel(now = new Date()) {
  const d = istDate(now);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} IST`;
}

// ── Small helpers ──────────────────────────────────────────────────────────
function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function fmtPct(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0.00';
  return n.toFixed(2);
}

function pct(part, whole) {
  if (!whole) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

function pickReasons(analysis, limit = 3) {
  const list = Array.isArray(analysis?.explanations) ? analysis.explanations : [];
  return list.slice(0, limit);
}

function toBuyPick(analysis) {
  const t = analysis.tradeSetup || {};
  return {
    symbol: analysis.symbol,
    name: analysis.name,
    exchange: analysis.exchange,
    signal: analysis.signal,
    confidence: analysis.confidence,
    cmp: analysis.cmp,
    changePct: analysis.changePct,
    trend: analysis.trendLabel,
    rsi: analysis.indicators?.rsi ?? 0,
    atrPct: analysis.indicators?.atrPct ?? 0,
    volumeRatio: analysis.volumeRatio ?? 0,
    entryLow: t.entryLow ?? analysis.cmp,
    entryHigh: t.entryHigh ?? analysis.cmp,
    entryPrice: t.entryPrice ?? analysis.cmp,
    stopLoss: t.stopLoss ?? 0,
    target1: t.target1 ?? 0,
    target2: t.target2 ?? 0,
    riskReward: t.riskRewardRatio ?? 0,
    qty: t.suggestedQty ?? 0,
    capitalRequired: t.capitalRequired ?? 0,
    potentialLoss: t.potentialLoss ?? 0,
    potentialProfit1: t.potentialProfit1 ?? 0,
    potentialProfit2: t.potentialProfit2 ?? 0,
    validity: analysis.validity || '',
    reasons: pickReasons(analysis),
  };
}

function toSellPick(analysis) {
  return { ...toBuyPick(analysis), side: 'SELL' };
}

// ── Report builder (pure) ──────────────────────────────────────────────────
/**
 * @param {object} input
 * @param {Array}  input.stocks   quotes with 1y bars (see fetchStockQuoteAndHistory)
 * @param {Array}  input.indices  NIFTY 50 / SENSEX quotes
 * @param {object} input.breadth  { advances, declines, unchanged, avgChangePct, marketTrend }
 * @param {object} input.riskConfig
 * @param {Date}   input.now
 */
export function buildMorningBrief({
  stocks = [],
  indices = [],
  breadth = null,
  riskConfig = DEFAULT_RISK_CONFIG,
  now = new Date(),
} = {}) {
  const list = Array.isArray(stocks) ? stocks.filter((q) => q && !q.error) : [];
  const analyzed = list
    .map((q) => analyzeStockTechnicals(q, riskConfig))
    .filter((a) => a && !a.insufficientData);

  const byScoreDesc = (a, b) => b.score - a.score;
  const byScoreAsc = (a, b) => a.score - b.score;

  const buys = analyzed
    .filter((a) => a.signal === 'BUY' || a.signal === 'STRONG BUY')
    .sort(byScoreDesc)
    .slice(0, 6)
    .map(toBuyPick);

  const sells = analyzed
    .filter((a) => a.signal === 'SELL' || a.signal === 'STRONG SELL')
    .sort(byScoreAsc)
    .slice(0, 4)
    .map(toSellPick);

  // Stocks to keep away from today: overextended, choppy, or too volatile.
  const avoid = analyzed
    .filter(
      (a) =>
        a.signal === 'WAIT' &&
        (a.indicators?.rsi > 74 ||
          a.indicators?.atrPct > 5 ||
          (a.scannerFlags?.unusualVolume && a.changePct < 0))
    )
    .sort((a, b) => Math.abs(b.score) - Math.abs(a.score))
    .slice(0, 4)
    .map((a) => ({
      symbol: a.symbol,
      changePct: a.changePct,
      rsi: a.indicators?.rsi ?? 0,
      atrPct: a.indicators?.atrPct ?? 0,
      reason:
        a.indicators?.rsi > 74
          ? `RSI ${a.indicators.rsi} — overbought, pullback risk`
          : a.indicators?.atrPct > 5
          ? `ATR ${a.indicators.atrPct}% — bahut zyada volatility`
          : 'Volume ke saath selling — direction clear nahi',
    }));

  const intradayPicks = runIntradayPicksScanner(list, riskConfig)
    .slice(0, 6)
    .map((p) => ({
      symbol: p.symbol,
      verdict: p.verdict,
      cmp: p.cmp,
      changePct: p.changePct,
      targetPrice: p.targetPrice,
      stopLoss: p.stopLoss,
      targetMovePct: p.targetMovePct,
      score: p.intradayScore,
    }));

  const marketBias = buildMarketBias({ indices, breadth, analyzed });

  return {
    version: 1,
    dateKey: istDateKey(now),
    generatedAt: Date.now(),
    generatedClock: istClockLabel(now),
    scannedCount: analyzed.length,
    marketBias,
    buys,
    sells,
    avoid,
    intradayPicks,
    rules: buildRules(marketBias, riskConfig),
    disclaimer: DISCLAIMER,
  };
}

function buildMarketBias({ indices = [], breadth = null, analyzed = [] }) {
  const reasons = [];
  let points = 0;

  const nifty = (indices || []).find((i) => i && (i.id === 'NIFTY50' || /NIFTY/i.test(i.name || '')));
  if (nifty && num(nifty.changePct) !== 0) {
    if (nifty.changePct > 0.35) {
      points += 2;
      reasons.push(`NIFTY 50 ${fmtPct(nifty.changePct)}% upar`);
    } else if (nifty.changePct < -0.35) {
      points -= 2;
      reasons.push(`NIFTY 50 ${fmtPct(Math.abs(nifty.changePct))}% neeche`);
    } else {
      reasons.push(`NIFTY 50 flat (${fmtPct(nifty.changePct)}%)`);
    }
  } else {
    reasons.push('Index data available nahi');
  }

  if (breadth) {
    const adv = num(breadth.advances);
    const dec = num(breadth.declines);
    if (adv > dec * 1.3) {
      points += 2;
      reasons.push(`Breadth positive — ${adv} upar vs ${dec} neeche`);
    } else if (dec > adv * 1.3) {
      points -= 2;
      reasons.push(`Breadth negative — ${dec} neeche vs ${adv} upar`);
    } else {
      reasons.push(`Breadth mixed — ${adv} upar vs ${dec} neeche`);
    }
  }

  if (analyzed.length > 0) {
    const bullish = analyzed.filter((a) => a.signal === 'BUY' || a.signal === 'STRONG BUY').length;
    const bearish = analyzed.filter((a) => a.signal === 'SELL' || a.signal === 'STRONG SELL').length;
    const bullPct = pct(bullish, analyzed.length);
    const bearPct = pct(bearish, analyzed.length);
    if (bullPct >= bearPct * 2 && bullish >= 2) {
      points += 1;
      reasons.push(`${bullish} stock me buy setup, ${bearish} me sell`);
    } else if (bearPct >= bullPct * 2 && bearish >= 2) {
      points -= 1;
      reasons.push(`${bearish} stock me sell setup, ${bullish} me buy`);
    } else {
      reasons.push(`${bullish} buy setup, ${bearish} sell setup — clear side nahi`);
    }
  }

  let label = 'Mixed';
  let tone = 'flat';
  if (points >= 3) {
    label = 'Bullish';
    tone = 'up';
  } else if (points >= 1) {
    label = 'Mildly Positive';
    tone = 'up';
  } else if (points <= -3) {
    label = 'Weak';
    tone = 'down';
  } else if (points <= -1) {
    label = 'Mildly Weak';
    tone = 'down';
  }

  return { label, tone, points, reasons };
}

function buildRules(marketBias, riskConfig) {
  const cfg = riskConfig || DEFAULT_RISK_CONFIG;
  const rules = [];
  if (marketBias.tone === 'flat') {
    rules.push('Market mixed hai. Aaj sirf 1–2 trade lo, ya wait karo.');
  }
  if (marketBias.tone === 'down') {
    rules.push('Bias weak hai. Buy se pehle 9:20 ka confirmation dekho.');
  }
  rules.push(
    `Risk per trade ${cfg.riskPerTradePct}% (max ₹${Math.round(
      ((cfg.tradingCapital || 0) * (cfg.riskPerTradePct || 0)) / 100
    )}).`
  );
  if (cfg.maxDailyLossPct) {
    rules.push(
      `Daily loss limit ₹${Math.round(((cfg.tradingCapital || 0) * cfg.maxDailyLossPct) / 100)}. ` +
        'Limit hit hone par aaj aur trade nahi.'
    );
  }
  rules.push('Entry tab lo jab price trigger ke upar 5 minute tik jaaye. Gap-up me chase mat karo.');
  return rules;
}

// ── Yesterday's result (accuracy log) ──────────────────────────────────────
// Compares the saved picks with what the market actually did.
export function evaluateBriefPicks(brief, stocks = []) {
  if (!brief || !Array.isArray(stocks) || stocks.length === 0) {
    return { rows: [], summary: null };
  }
  const quoteBySymbol = {};
  stocks.forEach((q) => {
    if (q && q.symbol) quoteBySymbol[String(q.symbol).toUpperCase()] = q;
  });

  const rows = [];
  const check = (pick, side) => {
    const q = quoteBySymbol[String(pick.symbol || '').toUpperCase()];
    const bar = q && Array.isArray(q.bars) && q.bars.length > 0 ? q.bars[q.bars.length - 1] : null;
    const high = num(bar?.high, num(q?.dayHigh));
    const low = num(bar?.low, num(q?.dayLow));
    if (!bar || high <= 0 || low <= 0) {
      rows.push({ symbol: pick.symbol, side, target1: pick.target1, stopLoss: pick.stopLoss, result: 'NO DATA' });
      return;
    }
    const t1 = num(pick.target1);
    const sl = num(pick.stopLoss);
    let result = 'OPEN';
    if (side === 'BUY') {
      if (t1 > 0 && high >= t1) result = 'TARGET';
      else if (sl > 0 && low <= sl) result = 'STOP';
    } else {
      if (t1 > 0 && low <= t1) result = 'TARGET';
      else if (sl > 0 && high >= sl) result = 'STOP';
    }
    rows.push({ symbol: pick.symbol, side, target1: t1, stopLoss: sl, high, low, result });
  };

  (brief.buys || []).forEach((p) => check(p, 'BUY'));
  (brief.sells || []).forEach((p) => check(p, 'SELL'));

  const target = rows.filter((r) => r.result === 'TARGET').length;
  const stop = rows.filter((r) => r.result === 'STOP').length;
  const closed = target + stop;
  return {
    rows,
    summary: {
      dateKey: brief.dateKey,
      total: rows.length,
      target,
      stop,
      open: rows.filter((r) => r.result === 'OPEN').length,
      noData: rows.filter((r) => r.result === 'NO DATA').length,
      hitRate: closed > 0 ? Math.round((target / closed) * 100) : null,
    },
  };
}

// ── Storage ────────────────────────────────────────────────────────────────
export async function saveBrief(brief) {
  if (!brief || !brief.dateKey) return false;
  try {
    await AsyncStorage.setItem(`${BRIEF_PREFIX}${brief.dateKey}`, JSON.stringify(brief));
    const raw = await AsyncStorage.getItem(BRIEF_INDEX_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const next = [brief.dateKey, ...list.filter((d) => d !== brief.dateKey)].slice(0, MAX_HISTORY);
    await AsyncStorage.setItem(BRIEF_INDEX_KEY, JSON.stringify(next));
    return true;
  } catch (_e) {
    return false;
  }
}

export async function loadBrief(dateKey) {
  try {
    const raw = await AsyncStorage.getItem(`${BRIEF_PREFIX}${dateKey}`);
    return raw ? JSON.parse(raw) : null;
  } catch (_e) {
    return null;
  }
}

export async function loadLatestBrief() {
  try {
    const raw = await AsyncStorage.getItem(BRIEF_INDEX_KEY);
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list) || list.length === 0) return null;
    return await loadBrief(list[0]);
  } catch (_e) {
    return null;
  }
}

// The newest report saved before today — used to score yesterday's picks.
export async function loadPreviousBrief(todayKey = istDateKey()) {
  try {
    const raw = await AsyncStorage.getItem(BRIEF_INDEX_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const key = (list || []).find((d) => d !== todayKey);
    return key ? await loadBrief(key) : null;
  } catch (_e) {
    return null;
  }
}

export async function clearBriefHistory() {
  try {
    const raw = await AsyncStorage.getItem(BRIEF_INDEX_KEY);
    const list = raw ? JSON.parse(raw) : [];
    await Promise.all(
      (list || []).map((d) => AsyncStorage.removeItem(`${BRIEF_PREFIX}${d}`).catch(() => {}))
    );
    await AsyncStorage.removeItem(BRIEF_INDEX_KEY);
    return true;
  } catch (_e) {
    return false;
  }
}

// ── Printable HTML ─────────────────────────────────────────────────────────
export function briefToHtml(brief) {
  if (!brief) return '<html><body><p>No report.</p></body></html>';
  const esc = (s) =>
    String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const row = (p) => `
    <tr>
      <td><b>${esc(p.symbol)}</b><br/><span class="sub">${esc(p.name || '')}</span></td>
      <td>${esc(p.signal)}${p.confidence ? `<br/><span class="sub">${p.confidence}%</span>` : ''}</td>
      <td>₹${esc(p.entryLow)}–₹${esc(p.entryHigh)}</td>
      <td>₹${esc(p.stopLoss)}</td>
      <td>₹${esc(p.target1)} / ₹${esc(p.target2)}</td>
      <td>1:${esc(p.riskReward)}</td>
      <td>${esc(p.qty)}</td>
    </tr>`;

  const buys = (brief.buys || []).map(row).join('');
  const sells = (brief.sells || []).map(row).join('');
  const avoidRows = (brief.avoid || [])
    .map((a) => `<tr><td><b>${esc(a.symbol)}</b></td><td>${esc(a.reason)}</td></tr>`)
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8" />
  <style>
    body { font-family: -apple-system, Roboto, Arial, sans-serif; color: #111; padding: 20px; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    h2 { font-size: 14px; margin: 20px 0 6px; text-transform: uppercase; letter-spacing: .04em; }
    .sub { color: #555; font-size: 10px; }
    .meta { color: #555; font-size: 11px; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th, td { border: 1px solid #ccc; padding: 5px; text-align: left; vertical-align: top; }
    th { background: #f1f5f9; }
    .note { margin-top: 18px; font-size: 10px; color: #555; border-top: 1px solid #ddd; padding-top: 8px; }
  </style></head><body>
    <h1>Morning Brief — ${esc(brief.dateKey)}</h1>
    <p class="meta">Bana: ${esc(brief.generatedClock)} · ${esc(brief.scannedCount)} stocks scan kiye · Bias: <b>${esc(brief.marketBias?.label)}</b></p>
    <ul class="meta">${(brief.marketBias?.reasons || []).map((r) => `<li>${esc(r)}</li>`).join('')}</ul>

    ${buys ? `<h2>Buy setups</h2><table><tr><th>Stock</th><th>Signal</th><th>Entry</th><th>SL</th><th>T1 / T2</th><th>R:R</th><th>Qty</th></tr>${buys}</table>` : ''}
    ${sells ? `<h2>Sell setups</h2><table><tr><th>Stock</th><th>Signal</th><th>Entry</th><th>SL</th><th>T1 / T2</th><th>R:R</th><th>Qty</th></tr>${sells}</table>` : ''}
    ${avoidRows ? `<h2>Aaj door raho</h2><table><tr><th>Stock</th><th>Kaaran</th></tr>${avoidRows}</table>` : ''}

    ${(brief.rules || []).length ? `<h2>Aaj ke rules</h2><ul class="meta">${brief.rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
    <p class="note">${esc(brief.disclaimer)}</p>
  </body></html>`;
}
