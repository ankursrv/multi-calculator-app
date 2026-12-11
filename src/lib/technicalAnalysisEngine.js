/**
 * AI Stock Technical Analysis & Risk Management Engine (NSE / BSE)
 *
 * Implements validated quantitative rules over real OHLCV candles:
 * - RSI (14, Wilder smoothing)
 * - MACD (12, 26, 9)
 * - EMA (9, 20, 50, 200) & SMA (20, 50, 200)
 * - VWAP (20-day rolling volume-weighted average price & session typical price)
 * - Bollinger Bands (20, 2.0)
 * - ATR (14, Wilder smoothing)
 * - Volume Analysis (20-day average comparison & pressure)
 * - Support & Resistance (Swing fractals + Pivot cluster)
 * - Trend & Price Action Analysis (Candlestick & market structure)
 *
 * Strictly enforces Risk/Reward validation and NEVER forces BUY/SELL signals:
 * conflicting, choppy, or low R:R setups return HOLD or WAIT.
 */

export const DEFAULT_RISK_CONFIG = {
  tradingCapital: 100000, // ₹1,00,000
  riskPerTradePct: 1.0, // 1% per trade
  maxDailyLossPct: 3.0, // 3% daily stop
  maxPortfolioRiskPct: 6.0, // 6% total open heat
  maxPositionAllocPct: 25.0, // max 25% of capital in one stock
};

function roundPrice(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 100) / 100;
}

export function calcSMAArray(values, period) {
  const out = new Array(values.length).fill(null);
  if (values.length < period || period <= 0) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function calcEMAArray(values, period) {
  const out = new Array(values.length).fill(null);
  if (values.length < period || period <= 0) return out;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i += 1) sum += values[i];
  let ema = sum / period;
  out[period - 1] = ema;
  for (let i = period; i < values.length; i += 1) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

export function calcRSIArray(closes, period = 14) {
  const out = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export function calcMACD(closes) {
  const ema12 = calcEMAArray(closes, 12);
  const ema26 = calcEMAArray(closes, 26);
  const macdLine = closes.map((_, i) =>
    ema12[i] != null && ema26[i] != null ? ema12[i] - ema26[i] : null
  );

  const validStart = macdLine.findIndex((v) => v != null);
  if (validStart === -1) {
    return {
      macdLine,
      signalLine: new Array(closes.length).fill(null),
      histogram: new Array(closes.length).fill(null),
    };
  }

  const validMacd = macdLine.slice(validStart);
  const validSignal = calcEMAArray(validMacd, 9);
  const signalLine = new Array(closes.length).fill(null);
  const histogram = new Array(closes.length).fill(null);

  for (let i = 0; i < validSignal.length; i += 1) {
    if (validSignal[i] != null) {
      const idx = validStart + i;
      signalLine[idx] = validSignal[i];
      histogram[idx] = macdLine[idx] - validSignal[i];
    }
  }

  return { macdLine, signalLine, histogram };
}

export function calcBollingerBands(closes, period = 20, mult = 2) {
  const sma = calcSMAArray(closes, period);
  const upper = new Array(closes.length).fill(null);
  const lower = new Array(closes.length).fill(null);
  const bandwidthPct = new Array(closes.length).fill(null);
  const percentB = new Array(closes.length).fill(null);

  for (let i = period - 1; i < closes.length; i += 1) {
    const mean = sma[i];
    let variance = 0;
    for (let j = i - period + 1; j <= i; j += 1) {
      const d = closes[j] - mean;
      variance += d * d;
    }
    const sd = Math.sqrt(variance / period);
    upper[i] = mean + mult * sd;
    lower[i] = mean - mult * sd;
    bandwidthPct[i] = mean > 0 ? ((upper[i] - lower[i]) / mean) * 100 : 0;
    const span = upper[i] - lower[i];
    percentB[i] = span > 0 ? (closes[i] - lower[i]) / span : 0.5;
  }

  return { middle: sma, upper, lower, bandwidthPct, percentB };
}

export function calcATRArray(bars, period = 14) {
  const out = new Array(bars.length).fill(null);
  if (bars.length <= period) return out;

  const tr = new Array(bars.length).fill(0);
  tr[0] = bars[0].high - bars[0].low;
  for (let i = 1; i < bars.length; i += 1) {
    const h = bars[i].high;
    const l = bars[i].low;
    const pc = bars[i - 1].close;
    tr[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
  }

  let atr = 0;
  for (let i = 1; i <= period; i += 1) atr += tr[i];
  atr /= period;
  out[period] = atr;

  for (let i = period + 1; i < bars.length; i += 1) {
    atr = (atr * (period - 1) + tr[i]) / period;
    out[i] = atr;
  }
  return out;
}

export function calcRollingVWAP(bars, lookback = 20) {
  const out = new Array(bars.length).fill(null);
  if (bars.length === 0) return out;
  for (let i = 0; i < bars.length; i += 1) {
    const start = Math.max(0, i - lookback + 1);
    let pv = 0;
    let volSum = 0;
    let tpSum = 0;
    let count = 0;
    for (let j = start; j <= i; j += 1) {
      const tp = (bars[j].high + bars[j].low + bars[j].close) / 3;
      const v = bars[j].volume > 0 ? bars[j].volume : 1;
      pv += tp * v;
      volSum += v;
      tpSum += tp;
      count += 1;
    }
    out[i] = volSum > 0 ? pv / volSum : count > 0 ? tpSum / count : bars[i].close;
  }
  return out;
}

function detectSupportResistance(bars, currentPrice) {
  const recent = bars.slice(-60);
  const swingHighs = [];
  const swingLows = [];

  for (let i = 2; i < recent.length - 2; i += 1) {
    const h = recent[i].high;
    const l = recent[i].low;
    if (
      h >= recent[i - 1].high &&
      h >= recent[i - 2].high &&
      h >= recent[i + 1].high &&
      h >= recent[i + 2].high
    ) {
      swingHighs.push(h);
    }
    if (
      l <= recent[i - 1].low &&
      l <= recent[i - 2].low &&
      l <= recent[i + 1].low &&
      l <= recent[i + 2].low
    ) {
      swingLows.push(l);
    }
  }

  const last = bars[bars.length - 1];
  const pivot = (last.high + last.low + last.close) / 3;
  const pivotR1 = 2 * pivot - last.low;
  const pivotS1 = 2 * pivot - last.high;
  const pivotR2 = pivot + (last.high - last.low);
  const pivotS2 = pivot - (last.high - last.low);

  const high20 = Math.max(...bars.slice(-20).map((b) => b.high));
  const low20 = Math.min(...bars.slice(-20).map((b) => b.low));

  const supportsBelow = [...swingLows, pivotS1, pivotS2, low20]
    .filter((lvl) => Number.isFinite(lvl) && lvl < currentPrice * 0.996)
    .sort((a, b) => b - a); // descending (nearest first)

  const resistancesAbove = [...swingHighs, pivotR1, pivotR2, high20]
    .filter((lvl) => Number.isFinite(lvl) && lvl > currentPrice * 1.004)
    .sort((a, b) => a - b); // ascending (nearest first)

  // Deduplicate close levels (within 0.9%)
  const dedupe = (levels) => {
    const out = [];
    for (const lv of levels) {
      if (!out.some((x) => Math.abs(x - lv) / lv < 0.009)) {
        out.push(roundPrice(lv));
      }
      if (out.length >= 2) break;
    }
    return out;
  };

  const sLevels = dedupe(supportsBelow);
  const rLevels = dedupe(resistancesAbove);

  return {
    s1: sLevels[0] ?? roundPrice(low20),
    s2: sLevels[1] ?? roundPrice(low20 * 0.96),
    r1: rLevels[0] ?? roundPrice(high20),
    r2: rLevels[1] ?? roundPrice(high20 * 1.04),
    high20: roundPrice(high20),
    low20: roundPrice(low20),
    pivot: roundPrice(pivot),
  };
}

function analyzePriceAction(bars) {
  if (bars.length < 3) {
    return { pattern: 'Insufficient Data', bias: 'NEUTRAL', breakout20: false, breakdown20: false };
  }
  const curr = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  const prior20 = bars.slice(-21, -1);
  const priorHigh20 = prior20.length > 0 ? Math.max(...prior20.map((b) => b.high)) : curr.high;
  const priorLow20 = prior20.length > 0 ? Math.min(...prior20.map((b) => b.low)) : curr.low;

  const range = Math.max(curr.high - curr.low, 0.0001);
  const body = Math.abs(curr.close - curr.open);
  const upperWick = curr.high - Math.max(curr.open, curr.close);
  const lowerWick = Math.min(curr.open, curr.close) - curr.low;
  const isBull = curr.close > curr.open;
  const prevBear = prev.close < prev.open;
  const prevBull = prev.close > prev.open;

  const breakout20 = curr.close > priorHigh20;
  const breakdown20 = curr.close < priorLow20;

  let pattern = isBull ? 'Bullish Close' : 'Bearish Close';
  let bias = isBull ? 'BULLISH' : 'BEARISH';

  if (breakout20) {
    pattern = '20-Day Range Breakout';
    bias = 'BULLISH';
  } else if (breakdown20) {
    pattern = '20-Day Range Breakdown';
    bias = 'BEARISH';
  } else if (isBull && prevBear && curr.close >= prev.open && curr.open <= prev.close) {
    pattern = 'Bullish Engulfing';
    bias = 'BULLISH';
  } else if (!isBull && prevBull && curr.open >= prev.close && curr.close <= prev.open) {
    pattern = 'Bearish Engulfing';
    bias = 'BEARISH';
  } else if (lowerWick > body * 2.1 && upperWick < body * 0.8) {
    pattern = 'Hammer / Demand Tail';
    bias = 'BULLISH';
  } else if (upperWick > body * 2.1 && lowerWick < body * 0.8) {
    pattern = 'Shooting Star / Rejection';
    bias = 'BEARISH';
  } else if (body / range < 0.18) {
    pattern = 'Doji Indecision';
    bias = 'NEUTRAL';
  } else if (curr.high <= prev.high && curr.low >= prev.low) {
    pattern = 'Inside Bar Consolidation';
    bias = 'NEUTRAL';
  }

  return { pattern, bias, breakout20, breakdown20 };
}

/**
 * Risk Management Calculators (Section F)
 */
export function calculatePositionSize({
  capital = DEFAULT_RISK_CONFIG.tradingCapital,
  riskPct = DEFAULT_RISK_CONFIG.riskPerTradePct,
  entryPrice = 0,
  stopLoss = 0,
  maxAllocationPct = DEFAULT_RISK_CONFIG.maxPositionAllocPct,
}) {
  const cap = Math.max(0, Number(capital) || 0);
  const rPct = Math.max(0.1, Math.min(20, Number(riskPct) || 1));
  const entry = Number(entryPrice) || 0;
  const sl = Number(stopLoss) || 0;
  const riskPerShare = Math.abs(entry - sl);

  if (cap <= 0 || entry <= 0 || riskPerShare <= 0) {
    return {
      qty: 0,
      capitalAllocated: 0,
      allocationPct: 0,
      maxLossAmount: 0,
      riskPerShare: roundPrice(riskPerShare),
      cappedByAllocation: false,
    };
  }

  const riskBudget = (cap * rPct) / 100;
  let qty = Math.floor(riskBudget / riskPerShare);
  const maxAllocCapital = (cap * maxAllocationPct) / 100;
  const maxQtyByCapital = Math.floor(maxAllocCapital / entry);
  let cappedByAllocation = false;

  if (qty > maxQtyByCapital) {
    qty = maxQtyByCapital;
    cappedByAllocation = true;
  }

  qty = Math.max(0, qty);
  const capitalAllocated = roundPrice(qty * entry);
  const allocationPct = cap > 0 ? roundPrice((capitalAllocated / cap) * 100) : 0;
  const maxLossAmount = roundPrice(qty * riskPerShare);

  return {
    qty,
    capitalAllocated,
    allocationPct,
    maxLossAmount,
    riskPerShare: roundPrice(riskPerShare),
    riskBudget: roundPrice(riskBudget),
    cappedByAllocation,
  };
}

export function calculateRiskReward({
  entryPrice = 0,
  stopLoss = 0,
  target1 = 0,
  target2 = 0,
  qty = 1,
}) {
  const entry = Number(entryPrice) || 0;
  const sl = Number(stopLoss) || 0;
  const t1 = Number(target1) || 0;
  const t2 = Number(target2) || 0;
  const shares = Math.max(0, Math.floor(Number(qty) || 0));

  const risk = Math.abs(entry - sl);
  const reward1 = Math.abs(t1 - entry);
  const reward2 = Math.abs(t2 - entry);

  const rr1 = risk > 0 ? roundPrice(reward1 / risk) : 0;
  const rr2 = risk > 0 ? roundPrice(reward2 / risk) : 0;
  const breakevenWinRate = rr1 > 0 ? roundPrice((1 / (1 + rr1)) * 100) : 100;

  return {
    riskPerShare: roundPrice(risk),
    rewardPerShare1: roundPrice(reward1),
    rewardPerShare2: roundPrice(reward2),
    rr1,
    rr2,
    breakevenWinRate,
    potentialLoss: roundPrice(risk * shares),
    potentialProfit1: roundPrice(reward1 * shares),
    potentialProfit2: roundPrice(reward2 * shares),
  };
}

export function calculateStopLossLevel({
  entryPrice = 0,
  side = 'BUY',
  method = 'percent', // 'percent' | 'atr' | 'amount'
  value = 2,
  atr = 0,
  qty = 1,
}) {
  const entry = Number(entryPrice) || 0;
  const val = Number(value) || 0;
  const shares = Math.max(1, Number(qty) || 1);
  if (entry <= 0) return { stopLoss: 0, distance: 0, distancePct: 0 };

  let dist = 0;
  if (method === 'atr' && atr > 0) {
    dist = atr * val;
  } else if (method === 'amount') {
    dist = val / shares;
  } else {
    dist = (entry * val) / 100;
  }

  const sl = side === 'SELL' ? entry + dist : Math.max(0.05, entry - dist);
  return {
    stopLoss: roundPrice(sl),
    distance: roundPrice(dist),
    distancePct: roundPrice((dist / entry) * 100),
  };
}

export function calculatePortfolioRisk(positions = [], riskConfig = DEFAULT_RISK_CONFIG) {
  const cap = Math.max(1, Number(riskConfig.tradingCapital) || DEFAULT_RISK_CONFIG.tradingCapital);
  let totalExposure = 0;
  let totalRiskAmount = 0;

  positions.forEach((p) => {
    const qty = Math.max(0, Number(p.qty) || 0);
    const entry = Math.max(0, Number(p.entryPrice) || 0);
    const sl = Math.max(0, Number(p.stopLoss) || 0);
    totalExposure += qty * entry;
    totalRiskAmount += qty * Math.abs(entry - sl);
  });

  const exposurePct = roundPrice((totalExposure / cap) * 100);
  const heatPct = roundPrice((totalRiskAmount / cap) * 100);
  const maxPortfolioRiskAmt = roundPrice((cap * (riskConfig.maxPortfolioRiskPct || 6)) / 100);
  const remainingRiskAmt = roundPrice(Math.max(0, maxPortfolioRiskAmt - totalRiskAmount));
  const maxDailyLossAmt = roundPrice((cap * (riskConfig.maxDailyLossPct || 3)) / 100);
  const riskPerTradeAmt = roundPrice((cap * (riskConfig.riskPerTradePct || 1)) / 100);
  const maxDailyLossTrades =
    riskPerTradeAmt > 0 ? Math.floor(maxDailyLossAmt / riskPerTradeAmt) : 0;

  return {
    totalExposure: roundPrice(totalExposure),
    exposurePct,
    totalRiskAmount: roundPrice(totalRiskAmount),
    heatPct,
    maxPortfolioRiskAmt,
    remainingRiskAmt,
    maxDailyLossAmt,
    riskPerTradeAmt,
    maxDailyLossTrades,
    isOverheated: heatPct > (riskConfig.maxPortfolioRiskPct || 6),
  };
}

/**
 * Full AI Technical Analysis for a stock given real quote + historical OHLCV bars.
 */
export function analyzeStockTechnicals(quoteData, riskConfig = DEFAULT_RISK_CONFIG) {
  if (!quoteData || quoteData.error || !Array.isArray(quoteData.bars) || quoteData.bars.length < 30) {
    return {
      symbol: quoteData?.symbol || '',
      name: quoteData?.name || '',
      exchange: quoteData?.exchange || 'NSE',
      insufficientData: true,
      signal: 'WAIT',
      confidence: 0,
      explanations: [
        'Insufficient live OHLCV history (minimum 30 daily candles required for validated RSI/MACD/EMA analysis).',
      ],
      validity: 'Pending live data sync',
    };
  }

  const bars = quoteData.bars;
  const closes = bars.map((b) => b.close);
  const lastIdx = bars.length - 1;
  const cmp = quoteData.price > 0 ? quoteData.price : closes[lastIdx];

  // Indicators
  const rsiArr = calcRSIArray(closes, 14);
  const rsi = rsiArr[lastIdx] ?? 50;
  const prevRsi = rsiArr[lastIdx - 1] ?? rsi;

  const macdData = calcMACD(closes);
  const macd = macdData.macdLine[lastIdx] ?? 0;
  const macdSignal = macdData.signalLine[lastIdx] ?? 0;
  const macdHist = macdData.histogram[lastIdx] ?? 0;
  const prevHist = macdData.histogram[lastIdx - 1] ?? macdHist;

  const ema9Arr = calcEMAArray(closes, 9);
  const ema20Arr = calcEMAArray(closes, 20);
  const ema50Arr = calcEMAArray(closes, 50);
  const ema200Arr = calcEMAArray(closes, 200);
  const sma20Arr = calcSMAArray(closes, 20);
  const sma50Arr = calcSMAArray(closes, 50);
  const sma200Arr = calcSMAArray(closes, 200);

  const ema9 = ema9Arr[lastIdx] ?? cmp;
  const ema20 = ema20Arr[lastIdx] ?? cmp;
  const ema50 = ema50Arr[lastIdx] ?? ema20;
  const ema200 = ema200Arr[lastIdx] ?? ema50;
  const sma20 = sma20Arr[lastIdx] ?? cmp;
  const sma50 = sma50Arr[lastIdx] ?? sma20;
  const sma200 = sma200Arr[lastIdx] ?? sma50;

  const prevEma9 = ema9Arr[lastIdx - 1] ?? ema9;
  const prevEma20 = ema20Arr[lastIdx - 1] ?? ema20;
  const prevEma50 = ema50Arr[lastIdx - 1] ?? ema50;

  const bb = calcBollingerBands(closes, 20, 2);
  const bbUpper = bb.upper[lastIdx] ?? cmp * 1.04;
  const bbMiddle = bb.middle[lastIdx] ?? cmp;
  const bbLower = bb.lower[lastIdx] ?? cmp * 0.96;
  const bbBandwidth = bb.bandwidthPct[lastIdx] ?? 4;
  const bbPctB = bb.percentB[lastIdx] ?? 0.5;

  const atrArr = calcATRArray(bars, 14);
  const atr = atrArr[lastIdx] ?? cmp * 0.018;
  const atrPct = cmp > 0 ? (atr / cmp) * 100 : 1.8;

  const vwapArr = calcRollingVWAP(bars, 20);
  const vwap = vwapArr[lastIdx] ?? cmp;

  // Volume Analysis
  const volWindow = bars.slice(-21, -1).map((b) => b.volume || 0);
  const avgVol20 =
    volWindow.length > 0
      ? volWindow.reduce((sum, v) => sum + v, 0) / volWindow.length
      : bars[lastIdx].volume || 1;
  const currentVol = quoteData.volume || bars[lastIdx].volume || 0;
  const volumeRatio = avgVol20 > 0 ? currentVol / avgVol20 : 1;

  // Support & Resistance + Price Action
  const sr = detectSupportResistance(bars, cmp);
  const priceAction = analyzePriceAction(bars);

  // Market Structure & Trend
  const maBullishCross =
    (prevEma9 <= prevEma20 && ema9 > ema20) || (prevEma20 <= prevEma50 && ema20 > ema50);
  const maBearishCross =
    (prevEma9 >= prevEma20 && ema9 < ema20) || (prevEma20 >= prevEma50 && ema20 < ema50);
  const macdBullishCross = prevHist <= 0 && macdHist > 0;
  const macdBearishCross = prevHist >= 0 && macdHist < 0;

  // Multi-factor Quantitative Scoring (-100 to +100)
  let score = 0;
  const bullFactors = [];
  const bearFactors = [];
  const cautionFactors = [];

  // 1. Trend & MA Structure (±30)
  if (cmp > ema20 && ema20 > ema50) {
    score += 18;
    bullFactors.push(`Price ₹${roundPrice(cmp)} holds above 20-EMA (₹${roundPrice(ema20)}) & 50-EMA (₹${roundPrice(ema50)})`);
  } else if (cmp < ema20 && ema20 < ema50) {
    score -= 18;
    bearFactors.push(`Price ₹${roundPrice(cmp)} trades below 20-EMA (₹${roundPrice(ema20)}) & 50-EMA (₹${roundPrice(ema50)})`);
  } else {
    cautionFactors.push('Short/medium EMAs are intertwined (mixed trend alignment)');
  }

  if (cmp > ema200 && ema50 > ema200) {
    score += 12;
    bullFactors.push(`Long-term Golden structure intact above 200-EMA (₹${roundPrice(ema200)})`);
  } else if (cmp < ema200 && ema50 < ema200) {
    score -= 12;
    bearFactors.push(`Long-term trend remains weak below 200-EMA (₹${roundPrice(ema200)})`);
  }

  if (maBullishCross) {
    score += 8;
    bullFactors.push('Fresh bullish EMA crossover detected');
  } else if (maBearishCross) {
    score -= 8;
    bearFactors.push('Fresh bearish EMA crossover detected');
  }

  // 2. RSI(14) Momentum (±20)
  if (rsi >= 52 && rsi <= 68) {
    score += 15;
    bullFactors.push(`RSI(14) at ${roundPrice(rsi)} indicates healthy bullish momentum${rsi > prevRsi ? ' (rising)' : ''}`);
  } else if (rsi > 68 && rsi <= 76) {
    score += 6;
    cautionFactors.push(`RSI(14) at ${roundPrice(rsi)} is approaching overbought territory (>70)`);
  } else if (rsi > 76) {
    score -= 6;
    cautionFactors.push(`RSI(14) overheated at ${roundPrice(rsi)} — high pullback risk, avoid chasing`);
  } else if (rsi <= 32 && priceAction.bias === 'BULLISH') {
    score += 10;
    bullFactors.push(`RSI(14) deeply oversold (${roundPrice(rsi)}) with reversal price action`);
  } else if (rsi < 45 && rsi >= 30) {
    score -= 14;
    bearFactors.push(`RSI(14) at ${roundPrice(rsi)} confirms weak/bearish momentum`);
  } else if (rsi < 30) {
    score -= 10;
    bearFactors.push(`RSI(14) deeply weak (${roundPrice(rsi)}) in persistent selling pressure`);
  } else {
    cautionFactors.push(`RSI(14) neutral around ${roundPrice(rsi)}`);
  }

  // 3. MACD(12,26,9) (±20)
  if (macd > macdSignal && macdHist > 0) {
    score += macdBullishCross ? 20 : 14;
    bullFactors.push(
      macdBullishCross
        ? 'MACD gave a fresh bullish crossover above Signal line'
        : `MACD (${roundPrice(macd)}) above Signal (${roundPrice(macdSignal)}) with positive histogram`
    );
  } else if (macd < macdSignal && macdHist < 0) {
    score -= macdBearishCross ? 20 : 14;
    bearFactors.push(
      macdBearishCross
        ? 'MACD gave a fresh bearish crossover below Signal line'
        : `MACD (${roundPrice(macd)}) remains below Signal (${roundPrice(macdSignal)})`
    );
  }

  // 4. VWAP & Bollinger Position (±15)
  if (cmp > vwap * 1.003) {
    score += 10;
    bullFactors.push(`Trading above 20D VWAP (₹${roundPrice(vwap)}), showing buyer control`);
  } else if (cmp < vwap * 0.997) {
    score -= 10;
    bearFactors.push(`Trading below 20D VWAP (₹${roundPrice(vwap)}), showing distribution`);
  }

  if (bbPctB > 1.02) {
    cautionFactors.push(`Extended above Upper Bollinger Band (₹${roundPrice(bbUpper)})`);
  } else if (bbPctB < 0) {
    cautionFactors.push(`Extended below Lower Bollinger Band (₹${roundPrice(bbLower)})`);
  }

  // 5. Volume & Price Action Confirmation (±15)
  if (volumeRatio >= 1.35) {
    if (priceAction.bias === 'BULLISH' || quoteData.changePct > 0) {
      score += 12;
      bullFactors.push(`Strong volume surge (${roundPrice(volumeRatio)}x 20-day avg) confirms buyer demand`);
    } else if (priceAction.bias === 'BEARISH' || quoteData.changePct < 0) {
      score -= 12;
      bearFactors.push(`Elevated selling volume (${roundPrice(volumeRatio)}x 20-day avg) confirms supply`);
    }
  } else if (volumeRatio < 0.7) {
    cautionFactors.push(`Subdued participation (${roundPrice(volumeRatio)}x 20D avg volume)`);
  }

  if (priceAction.breakout20 && volumeRatio >= 1.2) {
    score += 10;
    bullFactors.push('20-day high breakout backed by volume expansion');
  } else if (priceAction.breakdown20 && volumeRatio >= 1.2) {
    score -= 10;
    bearFactors.push('20-day support breakdown backed by volume');
  }

  // Determine Trend Classification
  let trendLabel = 'Sideways / Consolidation';
  if (cmp > ema20 && ema20 > ema50 && ema50 > ema200) trendLabel = 'Strong Uptrend';
  else if (cmp > ema20 && ema20 > ema50) trendLabel = 'Bullish Uptrend';
  else if (cmp < ema20 && ema20 < ema50 && ema50 < ema200) trendLabel = 'Strong Downtrend';
  else if (cmp < ema20 && ema20 < ema50) trendLabel = 'Bearish Downtrend';
  else if (cmp > ema200) trendLabel = 'Range-Bound (Bullish Bias)';

  // Build Entry, Stop Loss & Targets symmetrically BEFORE finalizing BUY/SELL vs WAIT
  const isBullBias = score > 0;
  let entryPrice = cmp;
  let entryLow = cmp;
  let entryHigh = cmp;
  let stopLoss = cmp;
  let target1 = cmp;
  let target2 = cmp;

  if (isBullBias) {
    // Entry near CMP or mild pullback toward EMA9/VWAP
    entryLow = roundPrice(Math.max(sr.s1 * 1.004, Math.min(cmp, (cmp + Math.max(ema9, vwap)) / 2)));
    entryHigh = roundPrice(cmp * 1.004);
    entryPrice = roundPrice(cmp);

    // Structural Stop Loss below Support1 or 1.6*ATR
    stopLoss = roundPrice(Math.min(sr.s1 * 0.992, cmp - atr * 1.55));
    if (cmp - stopLoss < atr * 0.9) stopLoss = roundPrice(cmp - atr * 1.35);

    const riskPerShare = Math.max(entryPrice - stopLoss, atr * 0.8);
    // Use structural resistance if it meets >= 1.5x R:R, otherwise ATR projection clamped reasonably
    const minT1 = entryPrice + riskPerShare * 1.6;
    target1 = roundPrice(sr.r1 > minT1 ? sr.r1 : entryPrice + riskPerShare * 1.75);
    const minT2 = target1 + riskPerShare * 1.0;
    target2 = roundPrice(sr.r2 > minT2 ? sr.r2 : entryPrice + riskPerShare * 2.8);
  } else {
    entryLow = roundPrice(cmp * 0.996);
    entryHigh = roundPrice(Math.min(sr.r1 * 0.996, Math.max(cmp, (cmp + Math.min(ema9, vwap)) / 2)));
    entryPrice = roundPrice(cmp);

    stopLoss = roundPrice(Math.max(sr.r1 * 1.008, cmp + atr * 1.55));
    if (stopLoss - cmp < atr * 0.9) stopLoss = roundPrice(cmp + atr * 1.35);

    const riskPerShare = Math.max(stopLoss - entryPrice, atr * 0.8);
    const maxT1 = entryPrice - riskPerShare * 1.6;
    target1 = roundPrice(sr.s1 < maxT1 ? sr.s1 : Math.max(0.5, entryPrice - riskPerShare * 1.75));
    const maxT2 = target1 - riskPerShare * 1.0;
    target2 = roundPrice(sr.s2 < maxT2 ? sr.s2 : Math.max(0.5, entryPrice - riskPerShare * 2.8));
  }

  // Risk/Reward check
  const riskDist = Math.abs(entryPrice - stopLoss);
  const rewardDist1 = Math.abs(target1 - entryPrice);
  const rrRatio = riskDist > 0 ? roundPrice(rewardDist1 / riskDist) : 0;

  // Signal Classification with Strict Non-Forced Rules
  let signal = 'WAIT';
  const absScore = Math.abs(score);

  // Conflict & chop detection: avoid forced directional bets in whipsaw markets
  let emaCrossCount = 0;
  const chopStart = Math.max(1, lastIdx - 12);
  for (let i = chopStart + 1; i <= lastIdx; i += 1) {
    if (ema20Arr[i] != null && ema20Arr[i - 1] != null) {
      const prevAbove = closes[i - 1] >= ema20Arr[i - 1];
      const curAbove = closes[i] >= ema20Arr[i];
      if (prevAbove !== curAbove) emaCrossCount += 1;
    }
  }
  const netMove12 = Math.abs(closes[lastIdx] - closes[chopStart]);
  const isChoppy = emaCrossCount >= 4 && netMove12 < atr * 1.4;

  const hasStrongConflict = bullFactors.length >= 2 && bearFactors.length >= 2;
  const isOverextended = (score > 0 && rsi > 76) || (score < 0 && rsi < 24);

  if (hasStrongConflict || isOverextended || atrPct > 6.5 || isChoppy) {
    signal = 'WAIT';
    if (isChoppy) {
      cautionFactors.push('Sideways whipsaw chop around 20-EMA — waiting for directional breakout');
    }
    if (isOverextended) {
      cautionFactors.push('Extreme RSI reading — waiting for healthy pullback before fresh entry');
    }
    if (hasStrongConflict) {
      cautionFactors.push('Conflicting trend and momentum signals — high whipsaw risk');
    }
    if (atrPct > 6.5) {
      cautionFactors.push(`Elevated volatility (ATR ${roundPrice(atrPct)}%) — waiting for price stabilization`);
    }
  } else if (score >= 48 && rrRatio >= 1.6 && volumeRatio >= 0.85) {
    signal = 'STRONG BUY';
  } else if (score >= 24 && rrRatio >= 1.5) {
    signal = 'BUY';
  } else if (score <= -48 && rrRatio >= 1.6) {
    signal = 'STRONG SELL';
  } else if (score <= -24 && rrRatio >= 1.5) {
    signal = 'SELL';
  } else if (score >= 10 && score < 24 && cmp >= ema50) {
    signal = 'HOLD';
  } else {
    signal = 'WAIT';
  }

  // Confidence calibration (honest quantitative range 38% to 88%, never 100%)
  const volumeBonus = volumeRatio >= 1.3 ? 6 : volumeRatio < 0.75 ? -5 : 0;
  const rawConfidence = Math.round(
    Math.min(88, Math.max(38, 42 + absScore * 0.55 + volumeBonus - cautionFactors.length * 4))
  );

  // Suggested Quantity & Potential P/L using User Risk Profile
  const sizing = calculatePositionSize({
    capital: riskConfig.tradingCapital,
    riskPct: riskConfig.riskPerTradePct,
    entryPrice,
    stopLoss,
    maxAllocationPct: riskConfig.maxPositionAllocPct,
  });

  const rrCalc = calculateRiskReward({
    entryPrice,
    stopLoss,
    target1,
    target2,
    qty: sizing.qty,
  });

  // Validity text
  let validity = 'Monitor for clearer directional confirmation';
  if (signal === 'STRONG BUY' || signal === 'BUY') {
    validity = `Valid for 5–15 sessions while closing price holds above SL ₹${stopLoss}`;
  } else if (signal === 'HOLD') {
    validity = `Existing positions can hold with trailing SL ₹${stopLoss}; new buyers wait above ₹${sr.r1}`;
  } else if (signal === 'SELL' || signal === 'STRONG SELL') {
    validity = `Bearish bias valid while below SL ₹${stopLoss}; watch support near ₹${target1}`;
  } else {
    validity = `No active trade setup. Re-evaluate only on breakout above ₹${sr.r1} or dip to ₹${sr.s1}`;
  }

  const explanations = [
    ...bullFactors.slice(0, 3),
    ...bearFactors.slice(0, 3),
    ...cautionFactors.slice(0, 2),
  ];

  // Scanner tags for automated screener
  const scannerFlags = {
    bullishTrend: cmp > ema20 && ema20 > ema50 && score > 15,
    breakoutOpportunity:
      priceAction.breakout20 || (cmp >= sr.high20 * 0.982 && score > 15) || (bbBandwidth < 4.5 && bbPctB > 0.75),
    unusualVolume: volumeRatio >= 1.35,
    positiveMomentum: rsi >= 52 && rsi <= 70 && macdHist > 0,
    maCrossover: maBullishCross || macdBullishCross,
    srBreakout: cmp >= sr.r1 * 0.99 || priceAction.breakout20 || priceAction.breakdown20,
    favorableRR: rrRatio >= 1.8 && (signal === 'BUY' || signal === 'STRONG BUY'),
  };

  return {
    symbol: quoteData.symbol,
    yahooSymbol: quoteData.yahooSymbol,
    name: quoteData.name,
    sector: quoteData.sector,
    exchange: quoteData.exchange,
    cmp: roundPrice(cmp),
    previousClose: roundPrice(quoteData.previousClose),
    change: roundPrice(quoteData.change),
    changePct: roundPrice(quoteData.changePct),
    dayHigh: roundPrice(quoteData.dayHigh),
    dayLow: roundPrice(quoteData.dayLow),
    volume: currentVol,
    avgVolume20: Math.round(avgVol20),
    volumeRatio: roundPrice(volumeRatio),
    signal,
    score: Math.round(score),
    confidence: rawConfidence,
    trendLabel,
    priceAction,
    indicators: {
      rsi: roundPrice(rsi),
      macd: roundPrice(macd),
      macdSignal: roundPrice(macdSignal),
      macdHist: roundPrice(macdHist),
      ema9: roundPrice(ema9),
      ema20: roundPrice(ema20),
      ema50: roundPrice(ema50),
      ema200: roundPrice(ema200),
      sma20: roundPrice(sma20),
      sma50: roundPrice(sma50),
      sma200: roundPrice(sma200),
      vwap: roundPrice(vwap),
      bbUpper: roundPrice(bbUpper),
      bbMiddle: roundPrice(bbMiddle),
      bbLower: roundPrice(bbLower),
      bbBandwidth: roundPrice(bbBandwidth),
      bbPctB: roundPrice(bbPctB),
      atr: roundPrice(atr),
      atrPct: roundPrice(atrPct),
    },
    supportResistance: sr,
    tradeSetup: {
      entryPrice,
      entryLow,
      entryHigh,
      target1,
      target2,
      stopLoss,
      riskRewardRatio: rrRatio,
      suggestedQty: sizing.qty,
      capitalRequired: sizing.capitalAllocated,
      allocationPct: sizing.allocationPct,
      potentialLoss: rrCalc.potentialLoss,
      potentialProfit1: rrCalc.potentialProfit1,
      potentialProfit2: rrCalc.potentialProfit2,
      breakevenWinRate: rrCalc.breakevenWinRate,
    },
    explanations,
    validity,
    scannerFlags,
    series: {
      closes: closes.slice(-60),
      ema20: ema20Arr.slice(-60),
      ema50: ema50Arr.slice(-60),
      vwap: vwapArr.slice(-60),
      bbUpper: bb.upper.slice(-60),
      bbLower: bb.lower.slice(-60),
      timestamps: bars.slice(-60).map((b) => b.timestamp),
    },
    insufficientData: false,
    isStale: !!quoteData.isStale,
    fetchedAt: quoteData.fetchedAt,
  };
}

/**
 * Simple Intraday (9:15 AM - 3:30 PM) Decision & Range Helper.
 * Turns live price, today's Open/High/Low, and ATR into plain-language
 * Buy / Sell / Avoid guidance + expected upside/downside & P/L for user's qty.
 */
export function analyzeIntradayGuide(analysis, quoteData = null, qty = 10) {
  if (!analysis || analysis.insufficientData || !(analysis.cmp > 0)) {
    return null;
  }

  const cmp = analysis.cmp;
  const prevClose = analysis.previousClose > 0 ? analysis.previousClose : cmp;
  const dayHigh = Math.max(analysis.dayHigh || cmp, cmp);
  const dayLow = Math.min(analysis.dayLow || cmp, cmp);
  const bars = quoteData?.bars || [];
  const lastBar = bars.length > 0 ? bars[bars.length - 1] : null;
  const dayOpen =
    quoteData?.open > 0
      ? quoteData.open
      : lastBar?.open > 0
      ? lastBar.open
      : prevClose;

  const completedBars = bars.length > 5 ? bars.slice(0, -1) : bars;
  const completedAtrArr =
    completedBars.length >= 2 ? calcATRArray(completedBars, 14) : [];
  const completedAtr =
    completedAtrArr[completedAtrArr.length - 1] ??
    (analysis.indicators?.atr > 0 ? analysis.indicators.atr : prevClose * 0.015);
  const recent5 = completedBars.slice(-5);
  const avgRange5 =
    recent5.length > 0
      ? recent5.reduce((sum, b) => sum + Math.max(0, (b.high || 0) - (b.low || 0)), 0) /
        recent5.length
      : completedAtr;
  const typicalDayRange = roundPrice(
    Math.max(prevClose * 0.008, completedAtr * 0.55 + avgRange5 * 0.45)
  );

  // Anchor Expected High & Expected Low to 9:15 Open + Prev. Close + Yesterday's Completed Pivot S1/R1
  // so they stay 100% locked from market open instead of shifting when live CMP moves.
  const sessionAnchor = dayOpen > 0 ? dayOpen * 0.7 + prevClose * 0.3 : prevClose;
  const halfDayRange = Math.max(sessionAnchor * 0.008, typicalDayRange * 0.68);
  const prevBar = completedBars.length > 0 ? completedBars[completedBars.length - 1] : null;
  const pHigh = prevBar?.high > 0 ? prevBar.high : sessionAnchor + halfDayRange;
  const pLow = prevBar?.low > 0 ? prevBar.low : Math.max(0.5, sessionAnchor - halfDayRange);
  const sessionPivot = (pHigh + pLow + prevClose) / 3;
  const r1 = 2 * sessionPivot - pLow;
  const s1 = 2 * sessionPivot - pHigh;

  const fixedHighCand =
    r1 > sessionAnchor && r1 <= sessionAnchor + typicalDayRange * 1.25
      ? (sessionAnchor + halfDayRange) * 0.5 + r1 * 0.5
      : sessionAnchor + halfDayRange;
  const fixedLowCand =
    s1 > 0 && s1 < sessionAnchor && s1 >= sessionAnchor - typicalDayRange * 1.25
      ? (sessionAnchor - halfDayRange) * 0.5 + s1 * 0.5
      : sessionAnchor - halfDayRange;

  const expectedUpLevel = roundPrice(fixedHighCand);
  const expectedDownLevel = roundPrice(Math.max(0.5, fixedLowCand));
  const upMoveRs = roundPrice(Math.max(0, expectedUpLevel - cmp));
  const upMovePct = roundPrice((upMoveRs / cmp) * 100);
  const downMoveRs = roundPrice(Math.max(0, cmp - expectedDownLevel));
  const downMovePct = roundPrice((downMoveRs / cmp) * 100);

  // Simple Intraday Direction Score (-100 to +100)
  let score = 0;
  const reasons = [];
  const changePct = analysis.changePct || 0;

  if (changePct >= 0.3) {
    score += 20;
    reasons.push(`Kal ke close (₹${roundPrice(prevClose)}) se +${roundPrice(changePct)}% upar hai`);
  } else if (changePct <= -0.3) {
    score -= 20;
    reasons.push(`Kal ke close (₹${roundPrice(prevClose)}) se ${roundPrice(changePct)}% niche hai`);
  }

  if (cmp >= dayOpen * 1.0015) {
    score += 20;
    reasons.push(`Aaj ke open (₹${roundPrice(dayOpen)}) se upar trade kar raha hai`);
  } else if (cmp <= dayOpen * 0.9985) {
    score -= 20;
    reasons.push(`Aaj ke open (₹${roundPrice(dayOpen)}) se niche pressure mein hai`);
  }

  if (dayHigh > dayLow) {
    const rangePos = (cmp - dayLow) / (dayHigh - dayLow);
    if (rangePos >= 0.62) {
      score += 20;
      reasons.push('Buyers active hain (price aaj ke high ke paas hai)');
    } else if (rangePos <= 0.38) {
      score -= 20;
      reasons.push('Sellers active hain (price aaj ke low ke paas hai)');
    }
  }

  const ema9 = analysis.indicators?.ema9 || cmp;
  const ema20 = analysis.indicators?.ema20 || cmp;
  const rsi = analysis.indicators?.rsi || 50;
  if (ema9 > ema20 && rsi >= 48 && rsi <= 72) {
    score += 20;
  } else if (ema9 < ema20 && rsi <= 52 && rsi >= 28) {
    score -= 20;
  }

  const volRatio = analysis.volumeRatio || 1;
  if (volRatio >= 1.1 && Math.abs(changePct) >= 0.3) {
    score += changePct > 0 ? 10 : -10;
  }

  let verdict = 'AVOID';
  let verdictTitle = 'WAIT';
  let verdictHeadline = 'Sideways range';

  if (score >= 25 && rsi <= 76) {
    verdict = 'BUY';
    verdictTitle = 'BUY';
    verdictHeadline = 'Bullish intraday bias';
  } else if (score <= -25 && rsi >= 24) {
    verdict = 'SELL';
    verdictTitle = 'SELL';
    verdictHeadline = 'Bearish intraday bias';
  }

  if (reasons.length === 0) {
    reasons.push('Price abhi narrow range mein hai — clear move ke liye breakout ka wait karein');
  }

  const shares = Math.max(1, Math.floor(Number(qty) || 1));
  const slDist = Math.max(cmp * 0.004, typicalDayRange * 0.42);
  const targetBuffer = Math.max(0.5, typicalDayRange * 0.12);
  let targetPrice = roundPrice(
    cmp < expectedUpLevel - targetBuffer
      ? Math.min(expectedUpLevel - targetBuffer, cmp + Math.max(slDist * 1.2, (expectedUpLevel - cmp) * 0.8))
      : cmp + slDist * 1.25
  );
  let stopLoss = roundPrice(Math.max(0.5, cmp - slDist));

  if (verdict === 'SELL') {
    stopLoss = roundPrice(cmp + slDist);
    targetPrice = roundPrice(
      Math.max(
        0.5,
        cmp > expectedDownLevel + targetBuffer
          ? Math.max(
              expectedDownLevel + targetBuffer,
              cmp - Math.max(slDist * 1.2, (cmp - expectedDownLevel) * 0.8)
            )
          : cmp - slDist * 1.25
      )
    );
  } else if (verdict === 'AVOID') {
    targetPrice = expectedUpLevel;
    stopLoss = expectedDownLevel;
  }

  const profitPerShare =
    verdict === 'SELL'
      ? roundPrice(Math.max(0, cmp - targetPrice))
      : roundPrice(Math.max(0, targetPrice - cmp));
  const lossPerShare =
    verdict === 'SELL'
      ? roundPrice(Math.max(0, stopLoss - cmp))
      : roundPrice(Math.max(0, cmp - stopLoss));

  return {
    verdict,
    verdictTitle,
    verdictHeadline,
    reasons: reasons.slice(0, 2),
    cmp: roundPrice(cmp),
    dayOpen: roundPrice(dayOpen),
    prevClose: roundPrice(prevClose),
    dayHigh: roundPrice(dayHigh),
    dayLow: roundPrice(dayLow),
    week52High: quoteData?.week52High > 0 ? roundPrice(quoteData.week52High) : null,
    week52Low: quoteData?.week52Low > 0 ? roundPrice(quoteData.week52Low) : null,
    expectedUpLevel,
    expectedDownLevel,
    upMoveRs,
    upMovePct,
    downMoveRs,
    downMovePct,
    targetPrice,
    stopLoss,
    shares,
    estProfit: roundPrice(profitPerShare * shares),
    estLoss: roundPrice(lossPerShare * shares),
    typicalDayRange,
    intradayScore: score,
    targetMovePct: cmp > 0 ? roundPrice((profitPerShare / cmp) * 100) : 0,
  };
}

/**
 * Daily Intraday Picks Scanner across live NSE/BSE stocks.
 * Filters actionable BUY / SELL intraday setups (excluding sideways AVOID)
 * and ranks them by intraday score, volume activity, and expected target move.
 */
export function runIntradayPicksScanner(stocksList = [], riskConfig = DEFAULT_RISK_CONFIG) {
  if (!Array.isArray(stocksList) || stocksList.length === 0) return [];

  const picks = [];
  for (const q of stocksList) {
    const analysis = analyzeStockTechnicals(q, riskConfig);
    if (!analysis || analysis.insufficientData) continue;

    const guide = analyzeIntradayGuide(analysis, q);
    if (!guide || guide.verdict === 'AVOID') continue;

    const strength =
      Math.abs(guide.intradayScore || 0) +
      (guide.targetMovePct || 0) * 10 +
      ((analysis.volumeRatio || 1) >= 1.1 ? 12 : 0);

    picks.push({
      symbol: analysis.symbol,
      name: analysis.name,
      exchange: analysis.exchange,
      cmp: analysis.cmp,
      change: analysis.change,
      changePct: analysis.changePct,
      verdict: guide.verdict,
      targetPrice: guide.targetPrice,
      stopLoss: guide.stopLoss,
      targetMovePct: guide.targetMovePct,
      expectedUpLevel: guide.expectedUpLevel,
      expectedDownLevel: guide.expectedDownLevel,
      intradayScore: guide.intradayScore,
      under500: analysis.cmp <= 500,
      strength,
    });
  }

  const ranked = picks.sort((a, b) => b.strength - a.strength);
  const topOverall = ranked.slice(0, 10);
  const topUnder500 = ranked.filter((p) => p.under500).slice(0, 8);
  const seen = new Set();
  const merged = [];
  for (const item of [...topOverall, ...topUnder500]) {
    if (!seen.has(item.symbol)) {
      seen.add(item.symbol);
      merged.push(item);
    }
  }
  return merged.sort((a, b) => b.strength - a.strength).slice(0, 16);
}

/**
 * Automated Stock Scanner across NSE/BSE universe.
 * Evaluates every fetched stock with real historical OHLCV and ranks best setups.
 */
export function runStockScanner(stocksList = [], riskConfig = DEFAULT_RISK_CONFIG, filter = 'ALL') {
  const analyzed = stocksList
    .map((q) => analyzeStockTechnicals(q, riskConfig))
    .filter((a) => !a.insufficientData);

  const filtered = analyzed.filter((item) => {
    const f = item.scannerFlags || {};
    switch (filter) {
      case 'BULLISH_TREND':
        return f.bullishTrend;
      case 'BREAKOUT':
        return f.breakoutOpportunity;
      case 'UNUSUAL_VOLUME':
        return f.unusualVolume;
      case 'MOMENTUM':
        return f.positiveMomentum;
      case 'MA_CROSSOVER':
        return f.maCrossover;
      case 'SR_BREAKOUT':
        return f.srBreakout;
      case 'FAVORABLE_RR':
        return f.favorableRR;
      case 'ALL':
      default:
        return true;
    }
  });

  // Rank opportunities: actionable BUY / STRONG BUY highest, followed by score & R:R
  const priorityWeight = (sig) => {
    if (sig === 'STRONG BUY') return 500;
    if (sig === 'BUY') return 350;
    if (sig === 'HOLD') return 200;
    if (sig === 'WAIT') return 100;
    if (sig === 'SELL') return 50;
    return 10;
  };

  return filtered.sort((a, b) => {
    const pa = priorityWeight(a.signal) + a.score + (a.tradeSetup?.riskRewardRatio || 0) * 15;
    const pb = priorityWeight(b.signal) + b.score + (b.tradeSetup?.riskRewardRatio || 0) * 15;
    return pb - pa;
  });
}
