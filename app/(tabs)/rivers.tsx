import React, { useRef, useMemo, useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, SectionList, TouchableOpacity,
} from 'react-native';
import BottomSheet from '@gorhom/bottom-sheet';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useApp } from '../../lib/AppContext';
import { useTheme } from '../../lib/themeContext';
import type { Colors } from '../../constants/theme';
import { FilterType } from '../../lib/types';
import { applyFilter, filterLabel } from '../../lib/filters';
import { aggregateRivers, formatTime, RiverStat } from '../../lib/stats';
import { countryByCode } from '../../lib/countries';
import { spacing, radius } from '../../constants/theme';
import StarsDisplay from '../../components/StarsDisplay';
import FilterSheet from '../../components/FilterSheet';
import GearButton from '../../components/GearButton';
import FlowsBoard from '../../components/FlowsBoard';
import PressableScale from '../../components/PressableScale';
import Segmented from '../../components/Segmented';
import { flowsSignal } from '../../lib/flowsSignal';

interface CountrySection {
  title: string;
  country: string;
  flag: string;
  totalKm: number;
  totalRivers: number;
  data: RiverStat[];
}

function buildSections(rivers: RiverStat[]): CountrySection[] {
  const byCountry = new Map<string, RiverStat[]>();
  for (const r of rivers) {
    const list = byCountry.get(r.country) ?? [];
    list.push(r);
    byCountry.set(r.country, list);
  }
  return Array.from(byCountry.entries())
    .map(([code, list]) => {
      const country = countryByCode[code];
      const totalKm = list.reduce((acc, r) => acc + r.km, 0);
      return {
        title: country?.name ?? code,
        country: code,
        flag: country?.flag ?? '🏳️',
        totalKm: Math.round(totalKm * 10) / 10,
        totalRivers: list.length,
        data: list.sort((a, b) => b.km - a.km || b.laps - a.laps),
      };
    })
    .sort((a, b) => b.totalKm - a.totalKm || b.totalRivers - a.totalRivers);
}

function makeStyles(c: Colors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.bg },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
      paddingBottom: spacing.sm,
    },
    title: { flex: 1, fontSize: 28, fontWeight: '700', letterSpacing: -0.7, color: c.textPrimary },
    segmented: { marginHorizontal: spacing.md, marginBottom: spacing.sm },
    filterBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginHorizontal: spacing.md,
      marginBottom: spacing.sm,
      backgroundColor: c.cardBg,
      borderRadius: radius.sm,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderWidth: 1,
      borderColor: c.border,
      alignSelf: 'flex-start',
    },
    filterText: { fontSize: 14, color: c.primary, fontWeight: '600' },
    list: { padding: spacing.md, paddingTop: 0, paddingBottom: 32 },
    countryHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
      marginBottom: 6,
      marginTop: 12,
    },
    countryFlag: { fontSize: 28 },
    countryInfo: { flex: 1 },
    countryName: { fontSize: 15, fontWeight: '700', color: c.textPrimary },
    countryMeta: { fontSize: 12, color: c.textTertiary },
    riverCard: {
      backgroundColor: c.cardBg,
      borderRadius: radius.sm,
      padding: 12,
      marginBottom: 8,
      borderWidth: 1,
      borderColor: c.border,
    },
    riverTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
    riverName: { fontSize: 14, fontWeight: '700', color: c.textPrimary, flex: 1 },
    diffBadge: {
      backgroundColor: c.bg,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: c.border,
      marginLeft: 8,
    },
    diffText: { fontSize: 11, fontWeight: '600', color: c.textSecondary },
    riverStats: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 4 },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      backgroundColor: c.bg,
      paddingHorizontal: 6,
      paddingVertical: 3,
      borderRadius: 6,
    },
    pillText: { fontSize: 12, color: c.textSecondary },
    empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
    emptyText: { fontSize: 16, color: c.textTertiary },
  });
}

export default function RiversScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { days } = useApp();
  const router = useRouter();
  const sheetRef = useRef<BottomSheet>(null);
  const [filter, setFilter] = useState<FilterType>({ kind: 'all' });
  const [tab, setTab] = useState<'mine' | 'flows'>('mine');
  const [board, setBoard] = useState({ id: 0, query: '' });

  // "Ver todos" del carrusel del home levanta esta señal para aterrizar
  // directo en el segmento Caudales; la página de un río, además, lo busca.
  useFocusEffect(
    useCallback(() => {
      if (flowsSignal.openFlows) {
        const { query } = flowsSignal;
        flowsSignal.openFlows = false;
        flowsSignal.query = '';
        setTab('flows');
        if (query) setBoard((b) => ({ id: b.id + 1, query }));
      }
    }, []),
  );

  const filtered = useMemo(() => applyFilter(days, filter), [days, filter]);
  const rivers = useMemo(() => aggregateRivers(filtered), [filtered]);
  const sections = useMemo(() => buildSections(rivers), [rivers]);

  return (
    <View style={styles.safe}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>{tab === 'mine' ? t('rivers.title') : t('flows.title')}</Text>
        <GearButton />
      </View>

      <Segmented
        options={[{ value: 'mine', label: t('flows.segMine') }, { value: 'flows', label: t('flows.segFlows') }]}
        value={tab}
        onChange={setTab}
        tint={colors.gaugeAccent}
        style={styles.segmented}
      />

      {tab === 'flows' ? (
        <FlowsBoard key={board.id} initialQuery={board.query} />
      ) : (
        <>
          <TouchableOpacity style={styles.filterBtn} onPress={() => sheetRef.current?.expand()}>
            <Ionicons name="filter-outline" size={16} color={colors.primary} />
            <Text style={styles.filterText}>{filterLabel(filter)}</Text>
            <Ionicons name="chevron-down" size={14} color={colors.textTertiary} />
          </TouchableOpacity>

          {sections.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="water-outline" size={48} color={colors.textTertiary} />
              <Text style={styles.emptyText}>{t('rivers.empty')}</Text>
            </View>
          ) : (
            <SectionList
              sections={sections}
              keyExtractor={(item, i) => `${item.name}-${item.country}-${i}`}
              contentContainerStyle={styles.list}
              stickySectionHeadersEnabled={false}
              renderSectionHeader={({ section }) => <RiversSectionHeader section={section} styles={styles} />}
              renderItem={({ item }) => (
                <RiverRow
                  river={item}
                  styles={styles}
                  colors={colors}
                  onPress={() => router.push({ pathname: '/river', params: { name: item.name, country: item.country } } as any)}
                />
              )}
            />
          )}

          <FilterSheet days={days} filter={filter} onSelect={setFilter} sheetRef={sheetRef} />
        </>
      )}
    </View>
  );
}

function RiversSectionHeader({ section, styles }: { section: CountrySection; styles: ReturnType<typeof makeStyles> }) {
  const { t } = useTranslation();
  return (
    <View style={styles.countryHeader}>
      <Text style={styles.countryFlag}>{section.flag}</Text>
      <View style={styles.countryInfo}>
        <Text style={styles.countryName}>{section.title}</Text>
        <Text style={styles.countryMeta}>
          {t('rivers.count', { count: section.totalRivers })}{section.totalKm > 0 && ` · ${section.totalKm} ${t('rivers.km')}`}
        </Text>
      </View>
    </View>
  );
}

function RiverRow({ river, styles, colors, onPress }: { river: RiverStat; styles: ReturnType<typeof makeStyles>; colors: Colors; onPress: () => void }) {
  const { t } = useTranslation();
  return (
    <PressableScale style={styles.riverCard} onPress={onPress}>
      <View style={styles.riverTop}>
        <Text style={styles.riverName}>{river.name}</Text>
        <View style={styles.diffBadge}>
          <Text style={styles.diffText}>{t('rivers.class', { level: river.difficulty })}</Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} style={{ marginLeft: 4 }} />
      </View>
      {river.sections.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginBottom: 6 }}>
          {river.sections.map((s) => (
            <View key={s} style={[styles.diffBadge, { borderColor: `${colors.primary}40`, backgroundColor: `${colors.primary}18` }]}>
              <Text style={[styles.diffText, { color: colors.primary }]}>{s}</Text>
            </View>
          ))}
        </View>
      )}
      {river.avgRating > 0 && <View style={{ marginBottom: 6 }}><StarsDisplay value={Math.round(river.avgRating)} /></View>}
      <View style={styles.riverStats}>
        {river.km > 0 && <StatPill icon="speedometer-outline" label={`${river.km} km`} styles={styles} colors={colors} />}
        <StatPill icon="repeat-outline" label={`${river.laps} lap${river.laps !== 1 ? 's' : ''}`} styles={styles} colors={colors} />
        {river.timeMinutes > 0 && <StatPill icon="time-outline" label={formatTime(river.timeMinutes)} styles={styles} colors={colors} />}
      </View>
    </PressableScale>
  );
}

function StatPill({ icon, label, styles, colors }: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; styles: ReturnType<typeof makeStyles>; colors: Colors }) {
  return (
    <View style={styles.pill}>
      <Ionicons name={icon} size={12} color={colors.textSecondary} />
      <Text style={styles.pillText}>{label}</Text>
    </View>
  );
}
