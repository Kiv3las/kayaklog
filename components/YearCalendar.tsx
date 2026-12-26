import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Animated, { FadeIn } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';
import { addDaysToISO, parseDateISO, todayISO } from '../lib/dates';
import { shadeOf, shadesFor } from '../lib/dayShades';
import { periodLabel, periodOf } from '../lib/period';
import { formatMetric, shortMetric, type Bucket, type Metric } from '../lib/season';
import { statsForDays } from '../lib/stats';
import { useTheme } from '../lib/themeContext';
import type { Day } from '../lib/types';

const COLUMNS = 4;
const GAP = 14;

const dot = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

// El año día por día, en doce meses chicos: los días con color son los que
// remaste. Tocar un mes lo abre.
export default function YearCalendar({ months, days, metric, width, onOpen }: {
  months: Bucket[];
  days: Day[];
  metric: Metric;
  width: number;
  onOpen: (month: Bucket) => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const today = todayISO();
  const shades = shadesFor(isDark);
  const side = (width - GAP * (COLUMNS - 1)) / COLUMNS;
  const step = side / 7;

  const byDate = useMemo(() => {
    const groups = new Map<string, Day[]>();
    for (const day of days) groups.set(day.date, [...(groups.get(day.date) ?? []), day]);
    return new Map(Array.from(groups, ([date, list]): [string, number] => [date, statsForDays(list)[metric]]));
  }, [days, metric]);
  const first = months[0].from;
  const last = months[11].to;
  const most = Math.max(0, ...Array.from(byDate, ([date, value]) => (date >= first && date <= last ? value : 0)));

  return (
    <View style={styles.grid}>
      {months.map((month, order) => {
        const offset = (parseDateISO(month.from).getDay() + 6) % 7;
        const length = Number(month.to.slice(8));
        const at = (day: number) => [(((offset + day - 1) % 7) + 0.5) * step, (Math.floor((offset + day - 1) / 7) + 0.5) * step] as const;
        let rest = '';
        const lit = ['', '', ''];
        for (let day = 1; day <= length; day++) {
          const value = byDate.get(addDaysToISO(month.from, day - 1));
          if (value === undefined) rest += dot(...at(day), step * 0.3);
          else lit[shadeOf(value, most)] += dot(...at(day), step * 0.43);
        }
        const total = month.stats[metric];
        const ahead = month.from > today;
        return (
          <Pressable
            key={month.from}
            accessibilityRole="button"
            accessibilityLabel={`${periodLabel(periodOf('month', month.from))}: ${metric === 'days' ? `${total} ${t('recap.days', { count: total })}` : formatMetric(metric, total, i18n.language)}`}
            accessibilityState={{ disabled: ahead }}
            disabled={ahead}
            onPress={() => onOpen(month)}
            style={({ pressed }) => [{ width: side }, ahead && styles.ahead, pressed && styles.pressed]}
          >
            <View style={styles.head}>
              <Text style={[styles.name, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.2}>{month.label}</Text>
              <Text style={[styles.total, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.2}>{shortMetric(metric, total, i18n.language)}</Text>
            </View>
            <View style={{ height: step * 6 }}>
              <Svg width={side} height={step * 6}>
                <Path d={rest} fill={colors.textPrimary} fillOpacity={0.13} />
                {today >= month.from && today <= month.to && (
                  <Circle cx={at(Number(today.slice(8)))[0]} cy={at(Number(today.slice(8)))[1]} r={step * 0.43} fill="none" stroke={colors.primary} strokeWidth={1.5} />
                )}
              </Svg>
              <Animated.View entering={FadeIn.delay(120 + order * 55).duration(320)} style={StyleSheet.absoluteFill}>
                <Svg width={side} height={step * 6}>
                  {lit.map((d, i) => d !== '' && <Path key={i} d={d} fill={shades[i][0]} />)}
                </Svg>
              </Animated.View>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: GAP, rowGap: 10 },
  ahead: { opacity: 0.45 },
  pressed: { opacity: 0.6 },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 5 },
  name: { fontSize: 13, fontWeight: '500' },
  total: { fontSize: 14, fontWeight: '800' },
});
