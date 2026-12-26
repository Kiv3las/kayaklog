import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { radius, spacing } from '../constants/theme';
import { useTheme } from '../lib/themeContext';
import { FLOW_STALE_AFTER_MS } from '../lib/flowFreshness';
import { FLOW_TIME_ZONE, formatFlowValue } from '../lib/formatFlow';

export type HistoryRange = '24h' | '7d' | '30d';
export type HistoryPoint = { date: Date; flow: number; isSample?: boolean };
const DAY = 86400_000;
const chileDate = new Intl.DateTimeFormat('en-US', {
  timeZone: FLOW_TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric',
});

// The database groups daily averages by Chilean civil date.
export function currentHistoryDay(time: number): number {
  const fields = Object.fromEntries(chileDate.formatToParts(time).map(p => [p.type, p.value]));
  return Date.UTC(Number(fields.year), Number(fields.month) - 1, Number(fields.day));
}

// Daily averages describe calendar dates. Treat consecutive days as adjacent
// even when the local clock changed between them.
function calendarDay(date: Date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

const styles = StyleSheet.create({
  chart: { width: '100%' },
  unit: { fontSize: 12, marginBottom: spacing.xs },
  plot: { width: '100%', position: 'relative' },
  selection: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm,
  },
  reading: { flexGrow: 1, flexBasis: 150, gap: 2 },
  value: { fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
  date: { fontSize: 13 },
  controls: { flexDirection: 'row', gap: spacing.xs },
  button: { width: 44, minHeight: 44, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
});

export default function FlowHistoryChart({ points, range, now, thresholds, paddleIndices, timeZone = FLOW_TIME_ZONE }: {
  points: HistoryPoint[];
  range: HistoryRange;
  now: number;
  thresholds: { value: number; color: string }[];
  paddleIndices: Set<number>;
  timeZone?: string;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const [pickedTime, setPickedTime] = useState<number | null>(null);
  const locale = i18n.language.startsWith('es') ? 'es-CL' : 'en';
  const daily = range === '30d';
  const timeOf = (date: Date) => daily ? calendarDay(date) : date.getTime();
  const span = (daily ? 29 : range === '7d' ? 7 : 1) * DAY;
  const end = daily ? currentHistoryDay(now) : now;
  const start = end - span;
  const maxGap = daily ? DAY : FLOW_STALE_AFTER_MS;
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(locale, {
    day: 'numeric', month: 'short', year: 'numeric',
    ...(!daily && { hour: 'numeric', minute: '2-digit', timeZone, timeZoneName: 'short' }),
  }), [daily, locale, timeZone]);
  const tickFormat = useMemo(() => new Intl.DateTimeFormat(locale, range === '24h'
    ? { hour: 'numeric', minute: '2-digit', timeZone }
    : { day: 'numeric', month: 'short', timeZone: daily ? 'UTC' : timeZone }), [daily, locale, range, timeZone]);

  if (!points.length) return null;
  const pickedIndex = points.findIndex(p => p.date.getTime() === pickedTime);
  const index = pickedIndex < 0 ? points.length - 1 : pickedIndex;
  const selected = points[index];
  const labelSize = Math.min(18, 11 * fontScale);
  const high = Math.max(...points.map(p => p.flow), ...thresholds.map(line => line.value));
  // Four intervals, each a multiple of 1, 2, 5 or 10 at the data's scale.
  const targetStep = high > 0 ? high / 4 : 0.25;
  const magnitude = 10 ** Math.floor(Math.log10(targetStep));
  const step = ([1, 2, 5, 10].find(n => n * magnitude >= targetStep) ?? 10) * magnitude;
  const ceiling = step * 4;
  const left = Math.max(34, (formatFlowValue(ceiling, locale).length + 1) * labelSize * 0.7);
  const right = Math.max(left + 1, width - 6);
  const top = 10, bottom = 141;
  const plotWidth = right - left;
  const x = (time: number) => left + (time - start) / span * plotWidth;
  const y = (flow: number) => bottom - flow / ceiling * (bottom - top);
  const plot = points.map(({ date, flow }) => ({ time: timeOf(date), y: y(flow) }));
  const line = plot.map((p, i) => {
    const startsRun = i === 0 || p.time - plot[i - 1].time > maxGap;
    return `${startsRun ? 'M' : 'L'}${x(p.time).toFixed(1)} ${p.y.toFixed(1)}`;
  }).join(' ');
  const currentX = x(plot[index].time);
  const fractions = plotWidth / labelSize < 18 ? [0, 1] : [0, 0.5, 1];
  const selectAt = (fraction: number) => {
    const time = start + fraction * span;
    const nearest = plot.reduce((best, p, i) =>
      Math.abs(p.time - time) < Math.abs(plot[best].time - time) ? i : best, 0);
    setPickedTime(points[nearest].date.getTime());
  };

  return (
    <View style={styles.chart} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
      <Text style={[styles.unit, { color: colors.textSecondary }]}>m³/s</Text>
      <View style={styles.plot}>
        {width > 0 && (
          <>
            <Svg width={width} height={bottom + labelSize * 2 + 4} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {[0, 1, 2, 3, 4].map(i => (
                <React.Fragment key={i}>
                  <Line x1={left} x2={right} y1={y(i * step)} y2={y(i * step)} stroke={colors.border} strokeDasharray="3 4" />
                  <SvgText x={left - 6} y={y(i * step) + labelSize * 0.33} textAnchor="end" fill={colors.textSecondary} fontSize={labelSize}>
                    {formatFlowValue(i * step, locale)}
                  </SvgText>
                </React.Fragment>
              ))}
              {thresholds.map(({ value, color }) => (
                <Line key={value} x1={left} x2={right} y1={y(value)} y2={y(value)} stroke={color} strokeDasharray="5 4" />
              ))}
              <Path d={line} fill="none" stroke={colors.gaugeAccent} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              {plot.map((p, i) => {
                const paddled = paddleIndices.has(i);
                const isolated = (i === 0 || p.time - plot[i - 1].time > maxGap)
                  && (i === plot.length - 1 || plot[i + 1].time - p.time > maxGap);
                return paddled || isolated
                  ? <Circle key={p.time} cx={x(p.time)} cy={p.y} r={paddled ? 4 : 2.5} fill={paddled ? colors.starGold : colors.gaugeAccent} />
                  : null;
              })}
              <Line x1={currentX} x2={currentX} y1={top} y2={bottom} stroke={colors.gaugeAccent} strokeDasharray="2 4" strokeOpacity={0.6} />
              <Circle cx={currentX} cy={plot[index].y} r={5} stroke={colors.gaugeAccent} strokeWidth={2} fill={paddleIndices.has(index) ? colors.starGold : colors.cardBg} />
              {fractions.map(fraction => (
                <SvgText key={fraction} x={x(start + span * fraction)} y={bottom + labelSize + 7}
                  textAnchor={fraction === 0 ? 'start' : fraction === 1 ? 'end' : 'middle'} fill={colors.textSecondary} fontSize={labelSize}>
                  {tickFormat.format(start + span * fraction)}
                </SvgText>
              ))}
            </Svg>
            <Pressable
              accessible={false} focusable={false} importantForAccessibility="no"
              style={{ position: 'absolute', left, top: 0, width: plotWidth, height: bottom + 6 }}
              onPress={event => selectAt(event.nativeEvent.locationX / plotWidth)}
            />
          </>
        )}
      </View>
      <View style={styles.selection}>
        <View style={styles.reading} accessible accessibilityLiveRegion="polite">
          <Text style={[styles.value, { color: colors.textPrimary }]}>{formatFlowValue(selected.flow, locale)} m³/s</Text>
          <Text style={[styles.date, { color: colors.textSecondary }]}>{dateFormat.format(selected.date)}{daily ? ` · ${t('flows.detail.dailyMean')}` : ''}</Text>
          {selected.isSample && <Text style={[styles.date, { color: colors.textSecondary }]}>{t('flows.sampleReading')}</Text>}
        </View>
        <View style={styles.controls}>
          {([-1, 1] as const).map(direction => {
            const next = points[index + direction];
            return (
              <Pressable key={direction} disabled={!next} accessibilityRole="button" accessibilityState={{ disabled: !next }}
                accessibilityLabel={t(direction === -1 ? 'flows.detail.previousReading' : 'flows.detail.nextReading')}
                style={[styles.button, { backgroundColor: next ? colors.gaugeTint : colors.bg }]}
                onPress={() => next && setPickedTime(next.date.getTime())}>
                <Ionicons name={direction === -1 ? 'chevron-back' : 'chevron-forward'} size={20} color={next ? colors.gaugeAccent : colors.textTertiary} />
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}
