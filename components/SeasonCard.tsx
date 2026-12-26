import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { radius, spacing } from '../constants/theme';
import { getAvailableYears } from '../lib/filters';
import { useGoalBeside } from '../lib/goalStore';
import { periodLabel, periodOf } from '../lib/period';
import { bucketsOf, daysNote, formatMetric, recapOf, type Metric } from '../lib/season';
import { shareViewAsImage } from '../lib/share';
import { openStats } from '../lib/statsPeriod';
import type { Day } from '../lib/types';
import { useToday } from '../lib/useToday';
import CountUp from './CountUp';
import DaysHero from './DaysHero';
import ShareCard from './ShareCard';
import YearDrops from './YearDrops';

const CARD_PADDING = 14;
const LOOK = { ink: '#fff', base: 'rgba(0,16,46,0.34)', water: '#4cb8ff', edge: 'rgba(255,255,255,0.4)' };

// Lo que acompaña a los días. Los kilómetros son opcionales al registrar.
const REST = [
  ['laps', 'home.laps'], ['timeMinutes', 'home.time'], ['rivers', 'home.rivers'], ['countries', 'home.countries'], ['km', 'riverDetail.km'],
] as const satisfies readonly (readonly [Metric, string])[];

// La temporada en Inicio: cuántos días remaste en el año y en qué meses. Tocar
// un mes muestra solo sus números.
export default function SeasonCard({ days, name }: { days: Day[]; name: string }) {
  const { t, i18n } = useTranslation();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const share = useRef<View>(null);
  const today = useToday();
  const thisYear = Number(today.slice(0, 4));
  // Sin elegir otro es el año en curso, que el 1 de enero pasa solo al nuevo.
  const [otherYear, setOtherYear] = useState<number | null>(null);
  const year = otherYear ?? thisYear;
  const [monthStart, setMonthStart] = useState<string | null>(null);

  const years = useMemo(() => [...new Set([thisYear, ...getAvailableYears(days)])].sort((a, b) => a - b), [days, thisYear]);
  const whole = useMemo(() => periodOf('year', `${year}-01-01`), [year]);
  const months = useMemo(() => bucketsOf(days, whole), [days, whole, i18n.language]); // trae los nombres de los meses
  const found = months.findIndex((m) => m.from === monthStart);
  const month = found < 0 ? null : found;
  const setMonth = useCallback((index: number | null) => setMonthStart(index === null ? null : months[index].from), [months]);
  const period = month === null ? whole : periodOf('month', months[month].from);
  const recap = useMemo(() => recapOf(days, period), [days, period.type, period.start]);
  const note = useMemo(() => daysNote(days, period, today), [days, period.type, period.start, today, i18n.language]);
  const goal = useGoalBeside(days, year, today);
  const title = month === null ? t('home.season', { year }) : periodLabel(period);

  const goYear = (next: number) => { setOtherYear(next === thisYear ? null : next); setMonth(null); };
  const at = years.indexOf(year);
  const pace = month === null ? 550 : 140; // al pasar el dedo, el número tiene que ir al día
  const pickYear = years.length > 1 && month === null; // junto a un mes parecerían cambiar de mes

  return (
    <>
      <Animated.View entering={FadeInDown.duration(400).delay(80)}>
        <LinearGradient colors={['#0a62c4', '#073b82']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
          <View style={styles.header}>
            {pickYear && <Arrow icon="chevron-back" label={t('home.previousYear')} to={years[at - 1]} go={goYear} />}
            <Animated.Text key={title} entering={FadeIn.duration(250)} accessibilityRole="header" style={styles.title} numberOfLines={1}>
              {title}
            </Animated.Text>
            {pickYear && <Arrow icon="chevron-forward" label={t('home.nextYear')} to={years[at + 1]} go={goYear} />}
            <View style={styles.flex} />
            {recap.stats.days > 0 && (
              <Pressable
                accessibilityRole="button" accessibilityLabel={t('share.season')} hitSlop={6}
                onPress={() => shareViewAsImage(share)} style={({ pressed }) => [styles.round, pressed && styles.pressed]}
              >
                <Ionicons name="share-outline" size={20} color="#fff" />
              </Pressable>
            )}
          </View>

          <DaysHero days={recap.stats.days} note={note} good="#7dffb0" look={LOOK} goal={goal} away={month !== null} duration={pace} />

          <YearDrops months={months} width={width - 2 * (spacing.md + CARD_PADDING)} today={today} selected={month} onSelect={setMonth} />

          <View style={styles.footer}>
            {month === null
              ? <Text style={styles.hint}>{t(recap.stats.days > 0 ? 'home.dropPerDay' : 'home.firstDrop')}</Text>
              : <Action label={t('home.wholeYear')} onPress={() => setMonth(null)} plain />}
          </View>
          <View style={styles.numbers}>
            {REST.filter(([m]) => m !== 'km' || months.some((b) => b.stats.km > 0)).map(([m, label]) => (
              <View key={m} style={styles.number} accessible accessibilityLabel={`${t(label)}: ${formatMetric(m, recap.stats[m], i18n.language)}`}>
                <View style={styles.numberBox}>
                  <CountUp
                    value={recap.stats[m]} from={0} format={(v) => formatMetric(m, v, i18n.language)} duration={pace}
                    style={styles.numberValue} numberOfLines={1} adjustsFontSizeToFit
                  />
                </View>
                <Text style={styles.numberText} numberOfLines={1} adjustsFontSizeToFit>{t(label)}</Text>
              </View>
            ))}
          </View>

          <View style={styles.actions}>
            <Action icon="play" label={t('home.seeRecap')} disabled={recap.stats.days === 0}
              onPress={() => router.push({ pathname: '/recap', params: { type: period.type, start: period.start } })} />
            <Action icon="calendar-outline" label={t('home.seeDetail')} onPress={() => openStats(router, period)} />
          </View>
        </LinearGradient>
      </Animated.View>

      <ShareCard
        ref={share}
        style={styles.offscreen}
        data={{ name, title, recap, days, period }}
      />
    </>
  );
}

function Arrow({ icon, label, to, go }: { icon: 'chevron-back' | 'chevron-forward'; label: string; to?: number; go: (year: number) => void }) {
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: to === undefined }}
      disabled={to === undefined} hitSlop={8} onPress={() => go(to!)} style={to === undefined && styles.off}
    >
      <Ionicons name={icon} size={22} color="#fff" />
    </Pressable>
  );
}

function Action({ icon, label, onPress, plain = false, disabled = false }: {
  icon?: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void; plain?: boolean; disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} hitSlop={plain ? 10 : 4}
      style={({ pressed }) => [plain ? styles.plain : styles.action, pressed && styles.pressed, disabled && styles.off]}
    >
      {icon && <Ionicons name={icon} size={17} color="#fff" />}
      <Text style={styles.actionText} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, padding: CARD_PADDING, marginBottom: spacing.md, gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34 },
  title: { flexShrink: 1, color: '#fff', fontSize: 19, fontWeight: '800', letterSpacing: -0.3 },
  flex: { flex: 1 },
  off: { opacity: 0.35 },
  round: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.16)' },
  numbers: { flexDirection: 'row', paddingVertical: 9, borderRadius: radius.md, backgroundColor: 'rgba(0,16,46,0.28)' },
  number: { flex: 1, alignItems: 'center', paddingHorizontal: 3 },
  numberBox: { minHeight: 24, justifyContent: 'center' }, // si uno se achica, sigue en línea con los demás
  numberValue: { color: '#fff', fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  numberText: { color: '#fff', fontSize: 13 },
  footer: { minHeight: 24, alignItems: 'center', justifyContent: 'center' },
  hint: { color: '#fff', fontSize: 14 },
  actions: { flexDirection: 'row', gap: 10 },
  action: {
    flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 8,
    borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.16)',
  },
  plain: { paddingHorizontal: 8 },
  actionText: { flexShrink: 1, color: '#fff', fontSize: 15, fontWeight: '600' },
  pressed: { opacity: 0.6 },
  offscreen: { position: 'absolute', left: -9999, top: 0 },
});
