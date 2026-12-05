import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, {
  Defs,
  LinearGradient as SvgLinearGradient,
  Stop,
  Path,
  Line,
  Circle,
  Text as SvgText,
} from 'react-native-svg';
import { Colors } from '../theme/colors';

/**
 * Clean SVG price trend + EMA/VWAP/Trade-Level overlay chart.
 * Built directly on react-native-svg with zero external chart dependencies.
 */
export default function StockMiniChart({
  series,
  tradeSetup,
  signal,
  overlay = 'EMA', // 'EMA' | 'VWAP' | 'BB'
  width = 330,
  height = 175,
}) {
  const chartData = useMemo(() => {
    const closes = series?.closes || [];
    if (closes.length < 2) return null;

    const ema20 = series?.ema20 || [];
    const ema50 = series?.ema50 || [];
    const vwap = series?.vwap || [];
    const bbUpper = series?.bbUpper || [];
    const bbLower = series?.bbLower || [];

    const showLevels =
      signal && signal !== 'WAIT' && tradeSetup && tradeSetup.target1 > 0 && tradeSetup.stopLoss > 0;

    const allValues = [...closes];
    if (overlay === 'EMA') {
      ema20.forEach((v) => v != null && allValues.push(v));
      ema50.forEach((v) => v != null && allValues.push(v));
    } else if (overlay === 'VWAP') {
      vwap.forEach((v) => v != null && allValues.push(v));
    } else if (overlay === 'BB') {
      bbUpper.forEach((v) => v != null && allValues.push(v));
      bbLower.forEach((v) => v != null && allValues.push(v));
    }

    if (showLevels) {
      allValues.push(tradeSetup.target1, tradeSetup.stopLoss);
    }

    const rawMin = Math.min(...allValues);
    const rawMax = Math.max(...allValues);
    const pad = Math.max((rawMax - rawMin) * 0.08, 1);
    const minVal = rawMin - pad;
    const maxVal = rawMax + pad;
    const span = Math.max(maxVal - minVal, 0.01);

    const padLeft = 8;
    const padRight = 56;
    const padTop = 14;
    const padBottom = 16;
    const plotW = Math.max(120, width - padLeft - padRight);
    const plotH = Math.max(80, height - padTop - padBottom);

    const toX = (i) => padLeft + (i / (closes.length - 1)) * plotW;
    const toY = (val) => padTop + ((maxVal - val) / span) * plotH;

    const buildLinePath = (arr) => {
      let d = '';
      let started = false;
      for (let i = 0; i < arr.length; i += 1) {
        const val = arr[i];
        if (val == null || !Number.isFinite(val)) continue;
        const x = toX(i).toFixed(1);
        const y = toY(val).toFixed(1);
        d += started ? ` L ${x} ${y}` : `M ${x} ${y}`;
        started = true;
      }
      return d;
    };

    const pricePath = buildLinePath(closes);
    const areaPath = `${pricePath} L ${toX(closes.length - 1).toFixed(1)} ${(
      padTop + plotH
    ).toFixed(1)} L ${toX(0).toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

    const lastClose = closes[closes.length - 1];
    const firstClose = closes[0];
    const isUp = lastClose >= firstClose;

    return {
      pricePath,
      areaPath,
      ema20Path: overlay === 'EMA' ? buildLinePath(ema20) : '',
      ema50Path: overlay === 'EMA' ? buildLinePath(ema50) : '',
      vwapPath: overlay === 'VWAP' ? buildLinePath(vwap) : '',
      bbUpperPath: overlay === 'BB' ? buildLinePath(bbUpper) : '',
      bbLowerPath: overlay === 'BB' ? buildLinePath(bbLower) : '',
      lastX: toX(closes.length - 1),
      lastY: toY(lastClose),
      lastClose,
      minVal,
      maxVal,
      plotW,
      padLeft,
      padTop,
      padBottom,
      plotH,
      isUp,
      showLevels,
      t1Y: showLevels ? toY(tradeSetup.target1) : null,
      slY: showLevels ? toY(tradeSetup.stopLoss) : null,
    };
  }, [series, tradeSetup, signal, overlay, width, height]);

  if (!chartData) {
    return (
      <View style={[styles.emptyBox, { height }]}>
        <Text style={styles.emptyText}>Chart candles unavailable</Text>
      </View>
    );
  }

  const lineColor = chartData.isUp ? '#10B981' : '#EF4444';

  return (
    <View style={styles.container}>
      <Svg width={width} height={height}>
        <Defs>
          <SvgLinearGradient id="priceAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={lineColor} stopOpacity="0.28" />
            <Stop offset="100%" stopColor={lineColor} stopOpacity="0.01" />
          </SvgLinearGradient>
        </Defs>

        {/* Horizontal subtle grid lines */}
        {[0.2, 0.5, 0.8].map((frac) => {
          const y = chartData.padTop + chartData.plotH * frac;
          return (
            <Line
              key={frac}
              x1={chartData.padLeft}
              x2={chartData.padLeft + chartData.plotW}
              y1={y}
              y2={y}
              stroke="rgba(148, 163, 184, 0.12)"
              strokeDasharray="3,3"
              strokeWidth={1}
            />
          );
        })}

        {/* Target 1 Dashed Line */}
        {chartData.showLevels && chartData.t1Y != null && (
          <>
            <Line
              x1={chartData.padLeft}
              x2={chartData.padLeft + chartData.plotW}
              y1={chartData.t1Y}
              y2={chartData.t1Y}
              stroke="#10B981"
              strokeDasharray="4,3"
              strokeWidth={1.1}
            />
            <SvgText
              x={chartData.padLeft + chartData.plotW + 4}
              y={chartData.t1Y + 3}
              fontSize="9"
              fontWeight="700"
              fill="#34D399"
            >
              T1 ₹{Math.round(tradeSetup.target1)}
            </SvgText>
          </>
        )}

        {/* Stop Loss Dashed Line */}
        {chartData.showLevels && chartData.slY != null && (
          <>
            <Line
              x1={chartData.padLeft}
              x2={chartData.padLeft + chartData.plotW}
              y1={chartData.slY}
              y2={chartData.slY}
              stroke="#EF4444"
              strokeDasharray="4,3"
              strokeWidth={1.1}
            />
            <SvgText
              x={chartData.padLeft + chartData.plotW + 4}
              y={chartData.slY + 3}
              fontSize="9"
              fontWeight="700"
              fill="#F87171"
            >
              SL ₹{Math.round(tradeSetup.stopLoss)}
            </SvgText>
          </>
        )}

        {/* Area Fill under Price */}
        <Path d={chartData.areaPath} fill="url(#priceAreaGrad)" />

        {/* Overlay Indicators */}
        {overlay === 'EMA' && chartData.ema50Path ? (
          <Path d={chartData.ema50Path} stroke="#A78BFA" strokeWidth={1.3} fill="none" />
        ) : null}
        {overlay === 'EMA' && chartData.ema20Path ? (
          <Path d={chartData.ema20Path} stroke="#F59E0B" strokeWidth={1.4} fill="none" />
        ) : null}
        {overlay === 'VWAP' && chartData.vwapPath ? (
          <Path d={chartData.vwapPath} stroke="#38BDF8" strokeWidth={1.6} fill="none" />
        ) : null}
        {overlay === 'BB' && chartData.bbUpperPath ? (
          <>
            <Path
              d={chartData.bbUpperPath}
              stroke="#38BDF8"
              strokeWidth={1.2}
              strokeDasharray="3,2"
              fill="none"
            />
            <Path
              d={chartData.bbLowerPath}
              stroke="#38BDF8"
              strokeWidth={1.2}
              strokeDasharray="3,2"
              fill="none"
            />
          </>
        ) : null}

        {/* Primary Closing Price Line */}
        <Path d={chartData.pricePath} stroke={lineColor} strokeWidth={2.2} fill="none" />

        {/* Current Price Terminal Dot */}
        <Circle
          cx={chartData.lastX}
          cy={chartData.lastY}
          r={4}
          fill={lineColor}
          stroke="#0F172A"
          strokeWidth={1.5}
        />

        {/* CMP label on right axis */}
        <SvgText
          x={chartData.padLeft + chartData.plotW + 4}
          y={chartData.lastY + 3}
          fontSize="9.5"
          fontWeight="800"
          fill="#F8FAFC"
        >
          ₹{Math.round(chartData.lastClose)}
        </SvgText>
      </Svg>

      {/* Legend Bar */}
      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: lineColor }]} />
          <Text style={styles.legendText}>Price (60D)</Text>
        </View>
        {overlay === 'EMA' && (
          <>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: '#F59E0B' }]} />
              <Text style={styles.legendText}>EMA 20</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: '#A78BFA' }]} />
              <Text style={styles.legendText}>EMA 50</Text>
            </View>
          </>
        )}
        {overlay === 'VWAP' && (
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#38BDF8' }]} />
            <Text style={styles.legendText}>20D VWAP</Text>
          </View>
        )}
        {overlay === 'BB' && (
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: '#38BDF8' }]} />
            <Text style={styles.legendText}>Bollinger (20,2)</Text>
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    alignItems: 'center',
  },
  emptyBox: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    borderRadius: 12,
  },
  emptyText: {
    fontSize: 12,
    color: Colors.textDim,
    fontWeight: '600',
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 14,
    marginTop: 4,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 10.5,
    fontWeight: '600',
    color: Colors.textMuted,
  },
});
