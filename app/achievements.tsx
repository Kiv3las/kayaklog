import React, { useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, SafeAreaView,
} from 'react-native';
import Animated, { FadeInDown, ZoomIn } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useApp } from '../lib/AppContext';
import { useTheme } from '../lib/themeContext';
import type { Colors } from '../constants/theme';
import { spacing, radius } from '../constants/theme';
import { computeAchievements, achievementLabel, Achievement } from '../lib/achievements';
import type { GoalCountry } from '../lib/riverGoals';
import { openLog } from '../lib/logIntent';
import { useToday } from '../lib/useToday';
import Chip from '../components/Chip';
import CountUp from '../components/CountUp';
import PressableScale from '../components/PressableScale';
import ProgressBar from '../components/ProgressBar';

type TFunc = ReturnType<typeof useTranslation>['t'];
type Styles = ReturnType<typeof makeStyles>;

function makeStyles(c: Colors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
      backgroundColor: c.cardBg,
    },
    backBtn: { flexDirection: 'row', alignItems: 'center', width: 70 },
    backText: { color: c.primary, fontSize: 15 },
    headerTitle: { fontSize: 17, fontWeight: '700', color: c.textPrimary },
    scroll: { padding: spacing.md, paddingBottom: 32 },

    summary: {
      backgroundColor: c.cardBg,
      borderRadius: radius.md,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: c.border,
      marginBottom: spacing.md,
    },
    summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
    summaryCount: { fontSize: 22, fontWeight: '800', color: c.textPrimary },
    summaryLabel: { fontSize: 13, color: c.textTertiary, flex: 1 },

    sectionTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: c.textTertiary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: spacing.sm,
      marginTop: spacing.sm,
    },

    recordsCard: {
      backgroundColor: c.cardBg,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: c.border,
      marginBottom: spacing.md,
      overflow: 'hidden',
    },
    recordRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      paddingVertical: 12,
      gap: 12,
    },
    recordDivider: { borderTopWidth: 1, borderTopColor: c.border },
    recordLabel: { fontSize: 14, color: c.textSecondary, flex: 1 },
    recordValue: { fontSize: 15, fontWeight: '700', color: c.textPrimary },

    // Las fichas llegan al borde de la pantalla aunque el resto tenga margen.
    chips: { marginHorizontal: -spacing.md, marginBottom: 12 },
    chipsRow: { gap: 8, paddingHorizontal: spacing.md },
    place: { gap: 8, marginBottom: 12 },
    placeRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
    placeName: { fontSize: 17, fontWeight: '700', color: c.textPrimary },
    placeCount: { fontSize: 14, color: c.textSecondary, fontVariant: ['tabular-nums'] },
    placeHint: { fontSize: 13, color: c.textSecondary },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    badge: {
      width: '31.8%',
      backgroundColor: c.cardBg,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: c.border,
      paddingVertical: spacing.md,
      paddingHorizontal: 6,
      alignItems: 'center',
    },
    badgeLocked: { opacity: 0.5 },
    riverCell: { width: '31.8%' },
    riverBadge: { width: '100%', flexGrow: 1 },
    circle: {
      width: 52, height: 52, borderRadius: 26,
      alignItems: 'center', justifyContent: 'center',
      marginBottom: 8,
    },
    badgeValue: { fontSize: 13, fontWeight: '800', color: c.textPrimary, textAlign: 'center' },
    badgeCaption: { fontSize: 11, color: c.textTertiary, marginTop: 1, textAlign: 'center' },
    badgeTrack: { width: '80%', marginTop: 8 },
    badgeProgress: { fontSize: 10, color: c.textTertiary, marginTop: 3 },

    empty: { textAlign: 'center', color: c.textTertiary, paddingVertical: 40 },
  });
}

const LEGENDS = 'legends';

function AchievementBadge({ a, order, styles, colors, t }: { a: Achievement; order: number; styles: Styles; colors: Colors; t: TFunc }) {
  const delay = 120 + Math.min(order, 9) * 60;
  return (
    <View style={[styles.badge, !a.unlocked && styles.badgeLocked]}>
      <Animated.View
        entering={a.unlocked ? ZoomIn.delay(delay).springify().damping(11).stiffness(170).mass(1) : undefined}
        style={[styles.circle, { backgroundColor: a.unlocked ? a.color : `${a.color}22` }]}
      >
        <Ionicons
          name={(a.unlocked ? a.icon : 'lock-closed') as React.ComponentProps<typeof Ionicons>['name']}
          size={24}
          color={a.unlocked ? '#fff' : a.color}
        />
      </Animated.View>
      <Text style={styles.badgeValue} numberOfLines={2}>{achievementLabel(a, t)}</Text>
      <Text style={styles.badgeCaption}>{t(`achievements.cat.${a.category}`)}</Text>
      {!a.unlocked && (
        <>
          <ProgressBar value={a.current / a.target} color={a.color} track={colors.border} height={4} delay={delay} style={styles.badgeTrack} />
          <Text style={styles.badgeProgress}>
            {a.category === 'distance' ? Math.round(a.current) : a.current}/{a.target}
          </Text>
        </>
      )}
    </View>
  );
}

// Un río de la colección: si ya lo bajaste abre su página; si no, lo registra.
function RiverBadge({ a, order, styles, colors, t, onPress }: { a: Achievement; order: number; styles: Styles; colors: Colors; t: TFunc; onPress: () => void }) {
  const kind = t(a.legendary ? 'achievements.cat.river' : 'achievements.cat.classic');
  const caption = a.unlocked ? t('add.runs', { count: a.runs ?? 0 }) : kind;
  return (
    <PressableScale
      onPress={onPress}
      containerStyle={styles.riverCell}
      style={[styles.badge, styles.riverBadge]}
      accessibilityLabel={a.unlocked ? `${a.name}: ${caption}` : t('achievements.logRiver', { river: a.name })}
    >
      <Animated.View
        entering={a.unlocked ? ZoomIn.delay(120 + Math.min(order, 9) * 60).springify().damping(11).stiffness(170).mass(1) : undefined}
        style={[styles.circle, { backgroundColor: a.unlocked ? a.color : `${a.color}22` }]}
      >
        <Ionicons
          name={(a.unlocked ? a.icon : `${a.icon}-outline`) as React.ComponentProps<typeof Ionicons>['name']}
          size={24}
          color={a.unlocked ? '#fff' : a.color}
        />
      </Animated.View>
      <Text style={styles.badgeValue} numberOfLines={2}>{a.name}</Text>
      <Text style={styles.badgeCaption}>{caption}</Text>
    </PressableScale>
  );
}

// Los ríos que valen un logro, de a un país o solo los legendarios.
function RiverCollection({ rivers, countries, styles, colors, t }: {
  rivers: Achievement[]; countries: GoalCountry[]; styles: Styles; colors: Colors; t: TFunc;
}) {
  const router = useRouter();
  const [chosen, setChosen] = useState(countries[0].code);
  const legends = rivers.filter((a) => a.legendary);
  const places = [
    { code: LEGENDS, name: t('achievements.legends'), flag: '🏅', done: legends.filter((a) => a.unlocked).length, total: legends.length },
    ...countries,
  ];
  const place = places.find((p) => p.code === chosen) ?? places[1];
  const shown = place.code === LEGENDS ? legends : rivers.filter((a) => a.country === place.code);

  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chips} contentContainerStyle={styles.chipsRow}>
        {places.map((p) => (
          <Chip
            key={p.code}
            label={`${p.flag} ${p.name}`}
            spoken={`${p.name}: ${t('achievements.ofTotal', { done: p.done, total: p.total })}`}
            selected={p.code === place.code}
            onPress={() => setChosen(p.code)}
          />
        ))}
      </ScrollView>
      <View style={styles.place}>
        <View style={styles.placeRow}>
          <Text style={styles.placeName}>{place.name}</Text>
          <Text style={styles.placeCount}>{t('achievements.ofTotal', { done: place.done, total: place.total })}</Text>
        </View>
        <ProgressBar value={place.done / place.total} color={colors.primary} track={colors.border} height={6} />
        {place.done < place.total && <Text style={styles.placeHint}>{t('achievements.tapToLog')}</Text>}
      </View>
      <Animated.View key={place.code} entering={FadeInDown.duration(260)} style={styles.grid}>
        {shown.map((a, i) => (
          <RiverBadge
            key={a.id} a={a} order={i} styles={styles} colors={colors} t={t}
            onPress={() => (a.logged
              ? router.push({ pathname: '/river', params: { ...a.logged } })
              : openLog(router, { river: { name: a.name!, country: a.country! } }))}
          />
        ))}
      </Animated.View>
    </>
  );
}

export default function AchievementsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const { days } = useApp();
  const year = Number(useToday().slice(0, 4));

  const { sections, countries, unlockedCount, total, totals } = useMemo(
    () => computeAchievements(days, year),
    [days, year],
  );

  const pct = total > 0 ? unlockedCount / total : 0;

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)' as any)}>
          <Ionicons name="chevron-back" size={24} color={colors.primary} />
          <Text style={styles.backText}>{t('settings.back')}</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t('achievements.title')}</Text>
        <View style={{ width: 70 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {totals.days === 0 ? (
          <Text style={styles.empty}>{t('achievements.empty')}</Text>
        ) : (
          <>
            <View style={styles.summary}>
              <View style={styles.summaryRow}>
                <Ionicons name="trophy" size={26} color={colors.starGold} />
                <Text style={styles.summaryCount}><CountUp value={unlockedCount} from={0} format={(n) => String(Math.round(n))} />/{total}</Text>
                <Text style={styles.summaryLabel}>
                  {t('achievements.unlocked', { count: unlockedCount, total })}
                </Text>
              </View>
              <ProgressBar value={pct} color={colors.primary} track={colors.border} />
            </View>

            <Text style={styles.sectionTitle}>{t('achievements.records')}</Text>
            <View style={styles.recordsCard}>
              <RecordRow icon="water-outline" label={t('achievements.record.days')}
                value={t('achievements.unit.days', { count: totals.days })} styles={styles} colors={colors} first />
              <RecordRow icon="calendar-outline" label={t('achievements.record.bestMonth')}
                value={t('achievements.unit.days', { count: totals.bestMonthDays })} styles={styles} colors={colors} />
              <RecordRow icon="flame-outline" label={t('achievements.record.longestStreak')}
                value={t('achievements.unit.days', { count: totals.longestStreak })} styles={styles} colors={colors} />
              <RecordRow icon="trophy-outline" label={t('achievements.record.hardestClass')}
                value={totals.hardestClass ? `${t('achievements.unit.classLabel')} ${totals.hardestClass}` : '—'}
                styles={styles} colors={colors} />
              {totals.km > 0 && (
                <>
                  <RecordRow icon="speedometer-outline" label={t('achievements.record.totalKm')}
                    value={`${totals.km} km`} styles={styles} colors={colors} />
                  <RecordRow icon="navigate-outline" label={t('achievements.record.longestDay')}
                    value={`${totals.longestDayKm} km`} styles={styles} colors={colors} />
                  <RecordRow icon="repeat-outline" label={t('achievements.record.longestLap')}
                    value={`${totals.longestLapKm} km`} styles={styles} colors={colors} />
                </>
              )}
            </View>

            <Text style={styles.sectionTitle}>{t('achievements.section.rivers')}</Text>
            <RiverCollection rivers={sections.rivers} countries={countries} styles={styles} colors={colors} t={t} />

            <Text style={styles.sectionTitle}>{t('achievements.section.year', { year })}</Text>
            <View style={styles.grid}>
              {sections.yearly.map((a, i) => <AchievementBadge key={a.id} a={a} order={i} styles={styles} colors={colors} t={t} />)}
            </View>

            <Text style={styles.sectionTitle}>{t('achievements.section.allTime')}</Text>
            <View style={styles.grid}>
              {sections.allTime.map((a, i) => <AchievementBadge key={a.id} a={a} order={i} styles={styles} colors={colors} t={t} />)}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function RecordRow({ icon, label, value, styles, colors, first }: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string; value: string;
  styles: Styles;
  colors: Colors;
  first?: boolean;
}) {
  return (
    <View style={[styles.recordRow, !first && styles.recordDivider]}>
      <Ionicons name={icon} size={18} color={colors.primary} />
      <Text style={styles.recordLabel}>{label}</Text>
      <Text style={styles.recordValue}>{value}</Text>
    </View>
  );
}
