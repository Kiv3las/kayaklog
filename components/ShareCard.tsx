import React, { forwardRef } from 'react';
import { View, Text, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import { todayISO } from '../lib/dates';
import { formatFlowValue } from '../lib/formatFlow';
import type { Period } from '../lib/period';
import { bucketsOf, type Recap } from '../lib/season';
import { formatTime } from '../lib/stats';
import type { Day } from '../lib/types';
import KayakLogo from './KayakLogo';
import PeriodDots from './PeriodDots';
import YearDrops from './YearDrops';

export interface ShareCardData {
  name: string;
  title: string; // "Temporada 2026" o "Diciembre 2026"
  recap: Recap;
  days: Day[];   // el registro entero: la tarjeta dibuja los de `period`
  period: Period;
}

export const SHARE_CARD_WIDTH = 360;

// Fixed-size branded card rasterized by react-native-view-shot. Self-contained
// (its own colors/fonts) so the exported image looks the same regardless of the
// app's current theme.
const ShareCard = forwardRef<View, { data: ShareCardData; style?: StyleProp<ViewStyle> }>(({ data, style }, ref) => {
  const { t, i18n } = useTranslation();
  const { stats, hardest } = data.recap;
  // Los kilómetros y el tiempo son opcionales al registrar.
  const rest = [
    { value: `${stats.laps}`, label: t('share.statLaps', { count: stats.laps }) },
    stats.km > 0 ? { value: formatFlowValue(stats.km, i18n.language), label: t('share.statKm') }
      : stats.timeMinutes > 0 && { value: formatTime(stats.timeMinutes), label: t('share.statTime') },
    { value: `${stats.rivers}`, label: t('share.statRivers', { count: stats.rivers }) },
    hardest && { value: hardest, label: t('achievements.unit.classLabel').toLowerCase() },
  ].filter((s): s is { value: string; label: string } => !!s);

  return (
    <View ref={ref} collapsable={false} style={[styles.root, style]}>
      <LinearGradient colors={['#3eb1ff', '#0a5dd1']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
        <View style={styles.header}>
          <KayakLogo size={44} />
          <View style={{ marginLeft: 12 }}>
            <Text style={styles.wordmark} allowFontScaling={false}>KayakLog</Text>
            <Text style={styles.tagline} allowFontScaling={false}>{t('share.tagline')}</Text>
          </View>
        </View>

        <Text style={styles.season} allowFontScaling={false}>{data.title}</Text>
        <Text style={styles.name} allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit>{data.name}</Text>

        <View style={styles.heroRow}>
          <Text style={styles.heroValue} allowFontScaling={false}>{stats.days}</Text>
          <Text style={styles.heroUnit} allowFontScaling={false}>{t('recap.days', { count: stats.days })}</Text>
        </View>

        <View style={styles.chart}>
          {data.period.type === 'year'
            ? <YearDrops months={bucketsOf(data.days, data.period)} width={SHARE_CARD_WIDTH - 2 * PADDING} today={todayISO()} slot="rgba(4,42,104,0.28)" still />
            : <PeriodDots period={data.period} days={data.days} still />}
        </View>

        <View style={styles.statsRow}>
          {rest.map((s, i) => (
            <React.Fragment key={s.label}>
              {i > 0 && <View style={styles.sep} />}
              <View style={styles.stat}>
                <Text style={styles.statValue} allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit>{s.value}</Text>
                <Text style={styles.statLabel} allowFontScaling={false}>{s.label}</Text>
              </View>
            </React.Fragment>
          ))}
        </View>
      </LinearGradient>
    </View>
  );
});

ShareCard.displayName = 'ShareCard';
export default ShareCard;

const PADDING = 28;

const styles = StyleSheet.create({
  root: { width: SHARE_CARD_WIDTH },
  card: { borderRadius: 28, padding: PADDING },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 28 },
  wordmark: { color: '#fff', fontSize: 22, fontWeight: '900', letterSpacing: -0.5 },
  tagline: { color: 'rgba(255,255,255,0.92)', fontSize: 13, marginTop: 1 },
  season: { color: '#fff', fontSize: 16, fontWeight: '700' },
  name: { color: '#fff', fontSize: 30, fontWeight: '900', letterSpacing: -0.5, marginTop: 2, marginBottom: 20 },
  heroRow: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 24 },
  heroValue: { color: '#fff', fontSize: 72, fontWeight: '900', letterSpacing: -2, lineHeight: 76 },
  heroUnit: { color: '#fff', fontSize: 24, fontWeight: '800', marginLeft: 8, marginBottom: 12 },
  chart: { alignItems: 'center', marginBottom: 20 },
  statsRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: 'rgba(4,42,104,0.34)', borderRadius: 18, paddingVertical: 16, paddingHorizontal: 8,
  },
  stat: { flex: 1, alignItems: 'center', paddingHorizontal: 2 },
  statValue: { color: '#fff', fontSize: 22, fontWeight: '900' },
  statLabel: { color: '#fff', fontSize: 12, marginTop: 2 },
  sep: { width: 1, height: 32, backgroundColor: 'rgba(255,255,255,0.25)' },
});
