import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  FadeIn, FadeInDown, FadeInLeft, FadeInRight, useAnimatedStyle, useSharedValue, withSpring, withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useApp } from '../../lib/AppContext';
import { useTheme } from '../../lib/themeContext';
import type { Colors } from '../../constants/theme';
import { spacing, radius } from '../../constants/theme';
import { countryByCode } from '../../lib/countries';
import { formatDisplayDate, todayISO } from '../../lib/dates';
import { shadesFor } from '../../lib/dayShades';
import { useGoalBeside } from '../../lib/goalStore';
import { openLog } from '../../lib/logIntent';
import { daysIn, periodLabel, periodOf, shiftPeriod, type Period } from '../../lib/period';
import { bucketsOf, daysNote, formatMetric, raceOf, topRivers, type Metric } from '../../lib/season';
import { formatTime, statsForDays } from '../../lib/stats';
import { setStatsPeriod, useStatsPeriod } from '../../lib/statsPeriod';
import type { Day, StatsPeriodType } from '../../lib/types';
import { useToday } from '../../lib/useToday';
import CountUp from '../../components/CountUp';
import DayCard from '../../components/DayCard';
import DaysHero from '../../components/DaysHero';
import MonthCalendar from '../../components/MonthCalendar';
import PressableScale from '../../components/PressableScale';
import ProgressBar from '../../components/ProgressBar';
import Segmented from '../../components/Segmented';
import YearCalendar from '../../components/YearCalendar';
import YearRace from '../../components/YearRace';

// Lo que acompaña a los días. Elegir uno pinta el calendario según ese dato.
const TILES = [
  ['laps', 'stats.laps'], ['timeMinutes', 'stats.time'], ['km', 'stats.km'],
  ['rivers', 'home.rivers'], ['countries', 'home.countries'], ['avgRating', 'stats.avgRating'],
] as const satisfies readonly (readonly [Metric, string])[];
const BACK = { week: 'stats.backToWeek', month: 'stats.backToMonth', year: 'stats.backToYear' } as const;
const TOP = 5; // ríos a la vista antes de "Ver los N ríos"

export default function StatsScreen() {
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const { days } = useApp();
  const period = useStatsPeriod();
  const [metric, setMetric] = useState<Metric>('days');

  const today = useToday();
  const now = periodOf(period.type, today);
  const latest = period.start >= now.start;
  const mine = useMemo(() => daysIn(days, period), [days, period]);
  const stats = useMemo(() => statsForDays(mine), [mine]);
  const note = useMemo(() => daysNote(days, period, today), [days, period, today, i18n.language]);
  const year = Number(period.start.slice(0, 4));
  const goal = useGoalBeside(days, year, today);
  const target = goal?.year === year ? goal.progress?.goal : undefined; // en diciembre puede ser la del que viene
  const race = useMemo(() => (period.type === 'year' ? raceOf(days, period, today, target) : null), [days, period, today, target]);
  const inner = useInnerWidth();

  // De qué lado entra el período nuevo.
  const shown = useRef(period);
  const side = shown.current.type !== period.type ? 0 : period.start.localeCompare(shown.current.start);
  useEffect(() => { shown.current = period; }, [period]);

  // Un mes se abre desde el calendario del año, más abajo: hay que subir para
  // ver cuál es.
  const scroll = useRef<ScrollView>(null);
  useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: true }); }, [period.type]);

  return (
    <View style={styles.safe}>
      <ScrollView ref={scroll} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.titleRow}>
          <Text accessibilityRole="header" style={styles.title}>{t('stats.title')}</Text>
          {mine.length > 0 && (
            <Pressable
              accessibilityRole="button" hitSlop={6} style={({ pressed }) => [styles.recap, pressed && styles.pressed]}
              onPress={() => router.push({ pathname: '/recap', params: { type: period.type, start: period.start } })}
            >
              <Ionicons name="play" size={15} color={colors.primary} />
              <Text style={styles.link}>{t('home.seeRecap')}</Text>
            </Pressable>
          )}
        </View>

        <Segmented
          options={(['week', 'month', 'year'] as const).map((value) => ({ value, label: t(`stats.${value}`) }))}
          value={period.type}
          onChange={(type: StatsPeriodType) => setStatsPeriod(periodOf(type, latest ? today : period.start))}
        />

        <View style={styles.navigator}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('stats.previous')} hitSlop={8} style={styles.arrow} onPress={() => setStatsPeriod(shiftPeriod(period, -1))}>
            <Ionicons name="chevron-back" size={24} color={colors.primary} />
          </Pressable>
          <View style={styles.navCenter}>
            <Animated.Text key={period.start + period.type} entering={FadeIn.duration(250)} style={styles.navLabel}>{periodLabel(period)}</Animated.Text>
            {latest
              ? <Text style={styles.now}>{t('stats.current')}</Text>
              : (
                <Pressable accessibilityRole="button" hitSlop={10} onPress={() => setStatsPeriod(now)}>
                  <Text style={styles.back}>{t(BACK[period.type])}</Text>
                </Pressable>
              )}
          </View>
          <Pressable
            accessibilityRole="button" accessibilityLabel={t('stats.next')} accessibilityState={{ disabled: latest }}
            disabled={latest} hitSlop={8} style={styles.arrow} onPress={() => setStatsPeriod(shiftPeriod(period, 1))}
          >
            <Ionicons name="chevron-forward" size={24} color={latest ? colors.border : colors.primary} />
          </Pressable>
        </View>

        <DaysHero
          days={stats.days} note={note} good={isDark ? colors.success : '#1e8e3e'}
          look={{ ink: colors.textPrimary, base: colors.cardBg, water: '#378ADD', edge: colors.border }}
          goal={period.type === 'year' ? goal : null}
        />

        {race && (
          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>{race[race.length - 1].before > 0 ? t('stats.race', { year, before: year - 1 }) : t('goal.road')}</Text>
            <YearRace race={race} year={year} goal={target} width={inner} />
          </View>
        )}

        <View style={styles.tiles}>
          {TILES.map(([m, label]) => {
            const format = (v: number) => (m === 'avgRating' && stats.avgRating === 0 ? '—' : formatMetric(m, v, i18n.language));
            return (
              <Pressable
                key={m}
                accessibilityRole="button"
                accessibilityState={{ selected: metric === m }}
                accessibilityLabel={`${t(label)}: ${format(stats[m])}`}
                onPress={() => setMetric(metric === m ? 'days' : m)}
                style={({ pressed }) => [styles.tile, metric === m && styles.tileChosen, pressed && styles.pressed]}
              >
                <CountUp value={stats[m]} from={0} format={format} style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit />
                <Text style={styles.tileLabel} numberOfLines={1} adjustsFontSizeToFit>{t(label)}</Text>
              </Pressable>
            );
          })}
        </View>

        <PeriodBody
          key={period.type + period.start}
          period={period} days={days} mine={mine} metric={metric} latest={latest} side={side} styles={styles} colors={colors}
        />
      </ScrollView>
    </View>
  );
}

// Lo que cambia entero con el período: el calendario, el día elegido y los ríos. Deslizar hacia los lados pasa al anterior o al siguiente.
function PeriodBody({ period, days, mine, metric, latest, side, styles, colors }: {
  period: Period; days: Day[]; mine: Day[]; metric: Metric; latest: boolean; side: number;
  styles: ReturnType<typeof makeStyles>; colors: Colors;
}) {
  const { t, i18n } = useTranslation();
  const { isDark } = useTheme();
  const inner = useInnerWidth();
  const router = useRouter();
  const today = todayISO();
  const [picked, setPicked] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  const drag = useSharedValue(0);
  const leaving = useSharedValue(false);
  const go = useCallback((by: number) => setStatsPeriod(shiftPeriod(period, by)), [period]);
  const swipe = useMemo(() => Gesture.Pan()
    .activeOffsetX([-18, 18])
    .failOffsetY([-14, 14])
    .onUpdate((e) => { drag.value = e.translationX * (latest && e.translationX < 0 ? 0.12 : 0.55); })
    .onEnd((e) => {
      const by = e.translationX < -60 || e.velocityX < -700 ? 1 : e.translationX > 60 || e.velocityX > 700 ? -1 : 0;
      if (by === 0 || (by === 1 && latest)) return;
      leaving.value = true;
      drag.value = withTiming(by * -140, { duration: 120 });
      scheduleOnRN(go, by);
    })
    .onFinalize(() => { if (!leaving.value) drag.value = withSpring(0, { damping: 18, stiffness: 180, mass: 1 }); }),
  [drag, leaving, go, latest]);
  const slide = useAnimatedStyle(() => ({ opacity: 1 - Math.min(0.7, Math.abs(drag.value) / 200), transform: [{ translateX: drag.value }] }));

  const months = useMemo(() => (period.type === 'year' ? bucketsOf(days, period) : null), [days, period, i18n.language]);
  const rivers = useMemo(() => topRivers(mine), [mine]);
  const pickedDays = picked ? days.filter((d) => d.date === picked) : [];
  const hint = period.type === 'year' ? t('stats.pickMonth') : mine.length > 0 ? t('stats.pickDay') : t('stats.pickDayToLog');

  return (
    <GestureDetector gesture={swipe}>
      <Animated.View entering={(side > 0 ? FadeInRight : side < 0 ? FadeInLeft : FadeInDown).duration(280)}>
        <Animated.View style={slide}>
          <View style={styles.card}>
            {months
              ? <YearCalendar months={months} days={days} metric={metric} width={inner} onOpen={(m) => setStatsPeriod(periodOf('month', m.from))} />
              : <MonthCalendar period={period} days={days} metric={metric} selected={picked} onSelect={setPicked} />}
            {metric !== 'days' && mine.length > 0 && (
              <View style={styles.scale}>
                <Text style={styles.scaleText}>{t('stats.less')}</Text>
                {shadesFor(isDark).map(([shade]) => <View key={shade} style={[styles.shade, { backgroundColor: shade }]} />)}
                <Text style={styles.scaleText}>{t('stats.more')}</Text>
              </View>
            )}
            {!picked && <Text style={styles.hint}>{mine.length === 0 ? `${t('stats.noData')}. ${hint}` : hint}</Text>}
          </View>

          {picked && pickedDays.map((day) => (
            <Animated.View key={day.id} entering={FadeInDown.duration(260)} style={styles.dayCard}>
              <DayCard day={day} onEdit={() => openLog(router, { editId: String(day.id) })} />
            </Animated.View>
          ))}
          {picked && pickedDays.length === 0 && (
            <Animated.View key={picked} entering={FadeInDown.duration(260)} style={[styles.card, styles.empty]}>
              <Text style={styles.emptyText}>{t('stats.noRuns', { date: formatDisplayDate(picked) })}</Text>
              <Pressable accessibilityRole="button" onPress={() => openLog(router, { date: picked })} style={({ pressed }) => [styles.logDay, pressed && styles.pressed]}>
                <Ionicons name="add" size={18} color={colors.primary} />
                <Text style={styles.link}>{t('stats.logDay')}</Text>
              </Pressable>
            </Animated.View>
          )}

          {rivers.length > 0 && (
            <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>{t(`stats.riversOf.${period.type}`)}</Text>
              {(all ? rivers : rivers.slice(0, TOP)).map((r, i) => (
                <PressableScale
                  key={`${r.country}-${r.name}`}
                  style={styles.river}
                  accessibilityLabel={`${r.name}: ${t('stats.laps', { count: r.laps })}${r.timeMinutes > 0 ? `, ${formatTime(r.timeMinutes)}` : ''}`}
                  onPress={() => router.push({ pathname: '/river', params: { name: r.name, country: r.country } })}
                >
                  <View style={styles.riverTop}>
                    <Text style={styles.flag}>{countryByCode[r.country]?.flag ?? '🏳️'}</Text>
                    <Text style={styles.riverName} numberOfLines={1}>{r.name}</Text>
                    <Text style={styles.riverLaps}>{t('stats.laps', { count: r.laps })}</Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
                  </View>
                  <ProgressBar value={r.laps / rivers[0].laps} color={colors.primary} track={`${colors.primary}24`} delay={120 + i * 70} />
                </PressableScale>
              ))}
              {rivers.length > TOP && (
                <Pressable accessibilityRole="button" onPress={() => setAll(!all)} style={({ pressed }) => [styles.more, pressed && styles.pressed]}>
                  <Text style={styles.link}>{all ? t('stats.fewerRivers') : t('stats.allRivers', { count: rivers.length })}</Text>
                </Pressable>
              )}
            </View>
          )}
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

const CARD_PADDING = 14;

// El ancho que queda dentro de una tarjeta; el 1 es su borde.
const useInnerWidth = () => useWindowDimensions().width - 2 * (spacing.md + CARD_PADDING + 1);

function makeStyles(c: Colors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.bg },
    scroll: { padding: spacing.md, paddingBottom: 32 },
    titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 40, marginBottom: 12 },
    title: { fontSize: 22, fontWeight: '800', color: c.textPrimary },
    recap: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, borderRadius: 20, backgroundColor: `${c.primary}1f` },
    link: { fontSize: 15, fontWeight: '600', color: c.primary },
    pressed: { opacity: 0.6 },
    navigator: { flexDirection: 'row', alignItems: 'center', marginTop: 10, marginBottom: 10 },
    arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    navCenter: { flex: 1, alignItems: 'center', gap: 2 },
    navLabel: { fontSize: 18, fontWeight: '800', color: c.textPrimary, textAlign: 'center' },
    now: { fontSize: 13, color: c.textSecondary },
    back: { fontSize: 13, fontWeight: '600', color: c.primary },
    tiles: {
      flexDirection: 'row', flexWrap: 'wrap', marginTop: 14, padding: 5, rowGap: 2,
      borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, backgroundColor: c.cardBg,
    },
    tile: { width: '33.333%', alignItems: 'center', gap: 1, paddingVertical: 8, paddingHorizontal: 6, borderRadius: radius.md },
    tileChosen: { backgroundColor: `${c.primary}2e` },
    tileValue: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3, color: c.textPrimary },
    tileLabel: { fontSize: 13, color: c.textSecondary, textAlign: 'center' },
    scale: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 12 },
    scaleText: { fontSize: 13, color: c.textSecondary },
    shade: { width: 14, height: 14, borderRadius: 7 },
    card: { marginTop: 14, padding: CARD_PADDING, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, backgroundColor: c.cardBg },
    dayCard: { marginTop: 14, marginBottom: -10 }, // DayCard ya trae su margen
    hint: { marginTop: 10, fontSize: 14, color: c.textSecondary, textAlign: 'center' },
    empty: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    emptyText: { flexShrink: 1, fontSize: 15, color: c.textPrimary },
    logDay: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, borderRadius: 22, backgroundColor: `${c.primary}1f` },
    sectionTitle: { fontSize: 17, fontWeight: '700', color: c.textPrimary, marginBottom: 4 },
    river: { paddingVertical: 10, gap: 8 },
    riverTop: { flexDirection: 'row', alignItems: 'center', gap: 7 },
    flag: { fontSize: 18 },
    riverName: { flex: 1, fontSize: 16, fontWeight: '600', color: c.textPrimary },
    riverLaps: { fontSize: 14, color: c.textSecondary },
    more: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  });
}
