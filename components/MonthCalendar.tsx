import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { addDaysToISO, formatDisplayDate, todayISO } from '../lib/dates';
import { shadeOf, shadesFor } from '../lib/dayShades';
import { daysIn, periodEnd, periodOf, type Period } from '../lib/period';
import { bucketsOf, formatMetric, METRIC_ICON, shortMetric, type Metric } from '../lib/season';
import { statsForDays, type PeriodStats } from '../lib/stats';
import { useTheme } from '../lib/themeContext';
import type { Day } from '../lib/types';

// Un mes o una semana: los días en que remaste llevan agua y cada semana, su
// total.
export default function MonthCalendar({ period, days, metric, selected, onSelect }: {
  period: Period;
  days: Day[];
  metric: Metric;
  selected: string | null;
  onSelect: (iso: string | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const today = todayISO();
  const end = periodEnd(period);
  const names = t('daysOfWeek.veryShort', { returnObjects: true }) as string[];

  const weeks = useMemo(() => (period.type === 'week'
    ? [{ from: period.start, to: end, stats: statsForDays(daysIn(days, period)) }] : bucketsOf(days, period)), [days, period, end]);
  const byDate = useMemo(() => {
    const groups = new Map<string, Day[]>();
    for (const day of daysIn(days, period)) groups.set(day.date, [...(groups.get(day.date) ?? []), day]);
    return new Map(Array.from(groups).sort(([a], [b]) => a.localeCompare(b))
      .map(([date, list], order): [string, { stats: PeriodStats; order: number }] => [date, { stats: statsForDays(list), order }]));
  }, [days, period]);
  const most = Math.max(...Array.from(byDate.values(), ({ stats }) => stats[metric]), 0);

  return (
    <View>
      <View style={styles.week}>
        {names.map((name, i) => <Text key={i} style={[styles.head, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.2}>{name}</Text>)}
        <View style={[styles.total, styles.divider, { borderColor: colors.border }]}>
          <Ionicons name={METRIC_ICON[metric]} size={14} color={colors.textSecondary} />
        </View>
      </View>
      {weeks.map((week) => {
        const monday = periodOf('week', week.from).start;
        const total = week.stats[metric];
        return (
          <View key={week.from} style={styles.week}>
            {names.map((_, i) => {
              const iso = addDaysToISO(monday, i);
              if (iso < period.start || iso > end) return <View key={iso} style={styles.slot} />;
              const run = byDate.get(iso);
              const [shade, ink] = shadesFor(isDark)[run ? shadeOf(run.stats[metric], most) : 0];
              return (
                <Pressable
                  key={iso}
                  accessibilityRole="button"
                  accessibilityLabel={run ? `${formatDisplayDate(iso)}: ${t('stats.laps', { count: run.stats.laps })}` : t('stats.noRuns', { date: formatDisplayDate(iso) })}
                  accessibilityState={{ selected: selected === iso, disabled: iso > today }}
                  disabled={iso > today}
                  onPress={() => onSelect(selected === iso ? null : iso)}
                  style={({ pressed }) => [styles.slot, selected === iso && { backgroundColor: `${colors.primary}33` }, pressed && styles.pressed]}
                >
                  <View style={[styles.day, iso === today && { borderWidth: 2, borderColor: colors.primary }]}>
                    {run && (
                      <Animated.View
                        entering={ZoomIn.delay(80 + Math.min(run.order, 12) * 45).springify().damping(13).stiffness(170).mass(1)}
                        style={[StyleSheet.absoluteFill, styles.water, { backgroundColor: shade }]}
                      />
                    )}
                    <Text
                      maxFontSizeMultiplier={1.2}
                      style={[styles.number, { color: run ? ink : iso > today ? colors.textTertiary : colors.textPrimary }, run && styles.strong]}
                    >
                      {Number(iso.slice(8))}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
            <View style={[styles.total, styles.divider, { borderColor: colors.border }]}>
              <Text
                numberOfLines={1} maxFontSizeMultiplier={1.2} style={[styles.sum, { color: colors.textPrimary }]}
                accessibilityLabel={total > 0 ? `${formatDisplayDate(week.from)} – ${formatDisplayDate(week.to)}: ${formatMetric(metric, total, i18n.language)}` : undefined}
              >
                {shortMetric(metric, total, i18n.language)}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  week: { flexDirection: 'row' },
  head: { flex: 1, textAlign: 'center', fontSize: 13, fontWeight: '600', paddingBottom: 6 },
  slot: { flex: 1, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  pressed: { opacity: 0.6 },
  day: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  water: { borderRadius: 18 },
  number: { fontSize: 15, fontWeight: '500' },
  strong: { fontWeight: '800' },
  total: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  divider: { marginLeft: 4, borderLeftWidth: StyleSheet.hairlineWidth },
  sum: { fontSize: 14, fontWeight: '700' },
});
