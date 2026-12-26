import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, SafeAreaView,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useApp } from '../lib/AppContext';
import { useTheme } from '../lib/themeContext';
import type { Colors } from '../constants/theme';
import { spacing, radius } from '../constants/theme';
import { Difficulty, Lap, LatLng, River } from '../lib/types';
import { formatTime } from '../lib/stats';
import { formatDisplayDate } from '../lib/dates';
import { countryByCode } from '../lib/countries';
import { WATER_LEVEL_COLOR, WATER_LEVEL_I18N, waterAmount } from '../lib/water';
import { StationCurrent, classifyFlow } from '../lib/flows';
import { currentForRiver, pinOf } from '../lib/riverStation';
import { stationsOfRiver } from '../lib/world/catalog';
import { flowsSignal } from '../lib/flowsSignal';
import { openLog } from '../lib/logIntent';
import StarsDisplay from '../components/StarsDisplay';
import WaterChip from '../components/WaterChip';
import PressableScale from '../components/PressableScale';
import { flowReadingLabel, isFlowStale } from '../lib/flowFreshness';
import { riverKey } from '../lib/riverNames';
import { formatFlowValue } from '../lib/formatFlow';
import { useFlowClock } from '../lib/useFlowClock';

const DIFFICULTY_COLOR: Record<Difficulty, string> = {
  I: '#30d158', II: '#34c759', III: '#ffd60a', IV: '#ff9f0a', V: '#ff453a', VI: '#bf5af2',
};
const DIFF_ORDER: Difficulty[] = ['I', 'II', 'III', 'IV', 'V', 'VI'];

interface Entry { id: string; date: string; lap: Lap }

function makeStyles(c: Colors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.bg },
    header: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: spacing.md, paddingVertical: 12,
      borderBottomWidth: 1, borderBottomColor: c.border, backgroundColor: c.cardBg,
    },
    backBtn: { flexDirection: 'row', alignItems: 'center', width: 70 },
    backText: { color: c.primary, fontSize: 15 },
    headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, justifyContent: 'center' },
    headerFlag: { fontSize: 18 },
    headerTitle: { fontSize: 17, fontWeight: '700', color: c.textPrimary, flexShrink: 1 },
    scroll: { padding: spacing.md, paddingBottom: 32 },

    flowNowCard: {
      flexDirection: 'row', alignItems: 'center', gap: 12,
      backgroundColor: c.cardBg, borderRadius: radius.md, padding: spacing.md,
      marginBottom: spacing.md, borderWidth: 1, borderColor: c.border,
    },
    flowNowIcon: {
      width: 40, height: 40, borderRadius: 20,
      alignItems: 'center', justifyContent: 'center',
    },
    flowNowLabel: { fontSize: 11, color: c.textTertiary, textTransform: 'uppercase', letterSpacing: 0.5 },
    flowNowValue: { fontSize: 17, fontWeight: '800', color: c.textPrimary, marginTop: 1 },
    flowNowUpdated: { fontSize: 11, color: c.textTertiary, marginTop: 1 },
    logBtn: {
      minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
      backgroundColor: c.primary, borderRadius: radius.md, marginBottom: spacing.md, paddingHorizontal: spacing.md,
    },
    logText: { fontSize: 15, fontWeight: '700', color: '#fff' },

    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: spacing.md },
    statCard: {
      backgroundColor: c.cardBg, borderRadius: radius.md, padding: spacing.md,
      alignItems: 'center', width: '31.5%', borderWidth: 1, borderColor: c.border,
    },
    statValue: { fontSize: 18, fontWeight: '800', color: c.textPrimary },
    statTint: { color: '#000', paddingHorizontal: 10, borderRadius: 6, overflow: 'hidden' },
    statLabel: { fontSize: 11, color: c.textTertiary, marginTop: 2, textAlign: 'center' },

    sectionTitle: {
      fontSize: 13, fontWeight: '700', color: c.textTertiary,
      textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: spacing.sm, marginTop: spacing.sm,
    },
    highlightRow: { flexDirection: 'row', gap: 8, marginBottom: spacing.md },
    highlightCard: {
      flex: 1, backgroundColor: c.cardBg, borderRadius: radius.md, padding: spacing.md,
      borderWidth: 1, borderColor: c.border,
    },
    highlightLabel: { fontSize: 11, color: c.textTertiary, marginBottom: 4 },
    highlightValueRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    highlightValue: { fontSize: 15, fontWeight: '800', color: c.textPrimary },
    highlightDate: { fontSize: 12, color: c.textSecondary, marginTop: 2 },

    sortRow: { flexDirection: 'row', gap: 6, marginBottom: spacing.sm },
    sortBtn: {
      flexDirection: 'row', alignItems: 'center', gap: 4,
      paddingVertical: 6, paddingHorizontal: 12, borderRadius: radius.sm,
      borderWidth: 1, borderColor: c.border, backgroundColor: c.cardBg,
    },
    sortBtnActive: { borderColor: c.primary, backgroundColor: `${c.primary}18` },
    sortBtnText: { fontSize: 13, fontWeight: '600', color: c.textSecondary },
    sortBtnTextActive: { color: c.primary },

    lapCard: {
      backgroundColor: c.cardBg, borderRadius: radius.md, padding: spacing.md,
      marginBottom: 8, borderWidth: 1, borderColor: c.border,
    },
    lapTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
    lapDate: { fontSize: 14, fontWeight: '700', color: c.textPrimary },
    badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
    badgeText: { fontSize: 11, fontWeight: '700', color: '#000' }, // en blanco no se lee sobre amarillo
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
    chip: {
      flexDirection: 'row', alignItems: 'center', gap: 3,
      backgroundColor: c.bg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6,
    },
    chipText: { fontSize: 12, color: c.textSecondary },
    note: { fontSize: 13, color: c.textSecondary, marginTop: 8, fontStyle: 'italic' },
    empty: { textAlign: 'center', color: c.textTertiary, paddingVertical: 40 },
  });
}

export default function RiverDetailScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const { days } = useApp();
  const { name = '', country = '' } = useLocalSearchParams<{ name?: string; country?: string }>();
  const [sort, setSort] = useState<'date' | 'water'>('date');

  const flag = countryByCode[country]?.flag ?? '🏞️';

  const entries = useMemo<Entry[]>(() => {
    const target = riverKey(name, country);
    const list: Entry[] = [];
    for (const day of days) {
      for (const river of day.rivers) {
        if (riverKey(river.name, river.country) !== target) continue;
        for (const lap of river.laps) list.push({ id: `${day.id}-${list.length}`, date: day.date, lap });
      }
    }
    return list;
  }, [days, name, country]);

  // La estación que elegiste la última vez en este río, y un punto tuyo para
  // reconocer la más cercana si nunca elegiste.
  const river = useMemo(() => {
    const target = riverKey(name, country);
    const station = days.flatMap((d) => d.rivers).find((r) => r.station && riverKey(r.name, r.country) === target)?.station;
    return { name, country, station };
  }, [days, name, country]);
  const pin = useMemo(() => pinOf(entries.map((e) => e.lap)), [entries]);

  const stats = useMemo(() => {
    let km = 0, minutes = 0, totalStars = 0, rated = 0, hardest = 0;
    const sections = new Set<string>();
    let first = '', last = '';
    for (const { date, lap } of entries) {
      km += lap.km;
      minutes += lap.hours * 60 + lap.minutes;
      if (lap.stars > 0) { totalStars += lap.stars; rated++; }
      const di = lap.difficulty ? DIFF_ORDER.indexOf(lap.difficulty) + 1 : 0;
      if (di > hardest) hardest = di;
      if (lap.section) for (const s of lap.section.split('-').filter(Boolean)) sections.add(s);
      if (!first || date < first) first = date;
      if (!last || date > last) last = date;
    }
    return {
      km: Math.round(km * 10) / 10, laps: entries.length, minutes,
      avgRating: rated > 0 ? Math.round((totalStars / rated) * 10) / 10 : 0,
      hardestClass: hardest > 0 ? DIFF_ORDER[hardest - 1] : null,
      sections: Array.from(sections), first, last,
    };
  }, [entries]);

  const amount = useMemo(() => waterAmount(entries.map((e) => e.lap)), [entries]);
  const highlights = useMemo(() => {
    const withWater = entries.filter((e) => amount(e.lap) !== null);
    if (withWater.length === 0) return null;
    const key = (e: Entry) => amount(e.lap) ?? 0;
    const most = withWater.reduce((a, b) => (key(b) > key(a) ? b : a));
    const least = withWater.reduce((a, b) => (key(b) < key(a) ? b : a));
    return { most, least };
  }, [entries, amount]);

  const sorted = useMemo(() => {
    const copy = [...entries];
    if (sort === 'water') {
      copy.sort((a, b) => (amount(b.lap) ?? 0) - (amount(a.lap) ?? 0));
    } else {
      copy.sort((a, b) => b.date.localeCompare(a.date));
    }
    return copy;
  }, [entries, sort, amount]);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/rivers' as any)}>
          <Ionicons name="chevron-back" size={24} color={colors.primary} />
          <Text style={styles.backText}>{t('settings.back')}</Text>
        </TouchableOpacity>
        <View style={styles.headerTitleRow}>
          <Text style={styles.headerFlag}>{flag}</Text>
          <Text style={styles.headerTitle} numberOfLines={1}>{name}</Text>
        </View>
        <View style={{ width: 70 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <TouchableOpacity style={styles.logBtn} accessibilityRole="button" onPress={() => openLog(router, { river })}>
          <Ionicons name="add-circle-outline" size={20} color="#fff" />
          <Text style={styles.logText}>{t('riverDetail.log')}</Text>
        </TouchableOpacity>
        {entries.length === 0 ? (
          <Text style={styles.empty}>{t('riverDetail.empty')}</Text>
        ) : (
          <>
            <FlowNowCard
              river={river}
              near={pin}
              styles={styles}
              colors={colors}
              t={t}
              onOpen={(code) => router.push({ pathname: '/flow-station', params: { station: code } } as any)}
              onSearch={() => {
                flowsSignal.openFlows = true;
                flowsSignal.query = name;
                router.dismissTo('/(tabs)/rivers');
              }}
            />

            <View style={styles.grid}>
              <Stat value={`${stats.km}`} label={t('riverDetail.km')} styles={styles} />
              <Stat value={`${stats.laps}`} label={t('riverDetail.laps')} styles={styles} />
              <Stat value={formatTime(stats.minutes)} label={t('riverDetail.time')} styles={styles} />
              <Stat value={stats.hardestClass ?? '—'} label={t('riverDetail.hardestClass')} styles={styles}
                tint={stats.hardestClass ? DIFFICULTY_COLOR[stats.hardestClass] : undefined} />
              <Stat value={stats.avgRating > 0 ? `${stats.avgRating}★` : '—'} label={t('riverDetail.rating')} styles={styles} />
              <Stat value={`${stats.sections.length || '—'}`} label={t('riverDetail.sections')} styles={styles} />
            </View>

            {highlights && (
              <>
                <Text style={styles.sectionTitle}>{t('riverDetail.waterHighlights')}</Text>
                <View style={styles.highlightRow}>
                  <WaterHighlight label={t('riverDetail.mostWater')} entry={highlights.most} styles={styles} colors={colors} />
                  <WaterHighlight label={t('riverDetail.leastWater')} entry={highlights.least} styles={styles} colors={colors} />
                </View>
              </>
            )}

            <Text style={styles.sectionTitle}>{t('riverDetail.history')}</Text>
            <View style={styles.sortRow}>
              {(['date', 'water'] as const).map((s) => (
                <TouchableOpacity key={s} style={[styles.sortBtn, sort === s && styles.sortBtnActive]} onPress={() => setSort(s)}>
                  <Ionicons name={s === 'date' ? 'calendar-outline' : 'water-outline'} size={14} color={sort === s ? colors.primary : colors.textTertiary} />
                  <Text style={[styles.sortBtnText, sort === s && styles.sortBtnTextActive]}>
                    {s === 'date' ? t('riverDetail.sortDate') : t('riverDetail.sortWater')}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {sorted.map((e) => <LapEntry key={e.id} entry={e} styles={styles} colors={colors} t={t} />)}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function FlowNowCard({ river, near, styles, colors, t, onOpen, onSearch }: {
  river: Pick<River, 'name' | 'country' | 'station'>;
  near?: LatLng;
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
  t: (k: any, o?: any) => string;
  onOpen: (code: string) => void;
  onSearch: () => void;
}) {
  const { i18n } = useTranslation();
  // undefined mientras se busca; null si el río no tiene una estación clara.
  const [match, setMatch] = useState<StationCurrent | null | undefined>(undefined);
  const request = useRef(0);
  const reload = useCallback(() => {
    const current = ++request.current;
    currentForRiver(river, near)
      .then(item => {
        if (request.current === current) setMatch(item);
      })
      .catch(() => {});
  }, [river, near]);
  const now = useFlowClock(reload);
  if (match === null && river.country !== 'CL' && stationsOfRiver(river.name, river.country).length > 1) {
    return (
      <PressableScale style={styles.flowNowCard} onPress={onSearch}>
        <Ionicons name="search" size={18} color={colors.gaugeAccent} />
        <Text style={[styles.flowNowValue, { flex: 1 }]}>{t('riverDetail.findStation')}</Text>
        <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
      </PressableScale>
    );
  }
  if (!match?.latest) return null;
  const { station, latest } = match;
  const stale = isFlowStale(latest.ts, now);
  const level = stale || latest.isSample ? null : classifyFlow(station, latest.flow);
  const levelColor = stale ? colors.textSecondary : level ? WATER_LEVEL_COLOR[level] : colors.gaugeAccent;
  return (
    <PressableScale style={styles.flowNowCard} onPress={() => onOpen(station.code)}>
      <View style={[styles.flowNowIcon, { backgroundColor: `${levelColor}22` }]}>
        <Ionicons name="water" size={18} color={levelColor} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.flowNowLabel}>{t(latest.isSample ? 'flows.sampleReading' : stale ? 'flows.lastReading' : 'flows.riverNow')}</Text>
        <Text style={styles.flowNowValue}>
          {formatFlowValue(latest.flow, i18n.language)} m³/s
          {level ? `  ·  ${t(WATER_LEVEL_I18N[level])}` : null}
        </Text>
        <Text style={[styles.flowNowUpdated, stale && { color: colors.textSecondary }]}>{flowReadingLabel(t, latest.ts, now)}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
    </PressableScale>
  );
}

function Stat({ value, label, styles, tint }: { value: string; label: string; styles: ReturnType<typeof makeStyles>; tint?: string }) {
  return (
    <View style={styles.statCard}>
      <Text style={[styles.statValue, tint ? [styles.statTint, { backgroundColor: tint }] : null]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function WaterHighlight({ label, entry, styles, colors }: { label: string; entry: Entry; styles: ReturnType<typeof makeStyles>; colors: Colors }) {
  const { t, i18n } = useTranslation();
  const { waterLevel: level, flow } = entry.lap;
  const color = level ? WATER_LEVEL_COLOR[level] : colors.primary;
  const amount = flow ? `${formatFlowValue(flow, i18n.language)} m³/s` : '';
  return (
    <View style={styles.highlightCard}>
      <Text style={styles.highlightLabel}>{label}</Text>
      <View style={styles.highlightValueRow}>
        <Ionicons name="water" size={16} color={color} />
        <Text style={styles.highlightValue}>{level ? t(WATER_LEVEL_I18N[level] as any) : amount}</Text>
      </View>
      <Text style={styles.highlightDate}>{[formatDisplayDate(entry.date), level && amount].filter(Boolean).join(' · ')}</Text>
    </View>
  );
}

function LapEntry({ entry, styles, colors, t }: { entry: Entry; styles: ReturnType<typeof makeStyles>; colors: Colors; t: (k: any, o?: any) => string }) {
  const { date, lap } = entry;
  const diff = lap.difficulty ?? 'III';
  const minutes = lap.hours * 60 + lap.minutes;
  return (
    <View style={styles.lapCard}>
      <View style={styles.lapTop}>
        <Text style={styles.lapDate}>{formatDisplayDate(date)}</Text>
        <View style={[styles.badge, { backgroundColor: DIFFICULTY_COLOR[diff] }]}>
          <Text style={styles.badgeText}>{t('rivers.class', { level: diff })}</Text>
        </View>
      </View>
      <View style={styles.chipRow}>
        <WaterChip lap={lap} />
        {lap.section ? <View style={styles.chip}><Text style={styles.chipText}>{lap.section.replace(/-/g, ' · ')}</Text></View> : null}
        {lap.km > 0 && <View style={styles.chip}><Ionicons name="speedometer-outline" size={12} color={colors.textSecondary} /><Text style={styles.chipText}>{lap.km} km</Text></View>}
        {minutes > 0 && <View style={styles.chip}><Ionicons name="time-outline" size={12} color={colors.textSecondary} /><Text style={styles.chipText}>{formatTime(minutes)}</Text></View>}
        {lap.stars > 0 && <StarsDisplay value={lap.stars} />}
      </View>
      {lap.note ? <Text style={styles.note}>{lap.note}</Text> : null}
    </View>
  );
}
