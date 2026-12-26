import React, { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Dimensions, RefreshControl,
} from 'react-native';
import ConfettiCannon from 'react-native-confetti-cannon';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useIsFocused, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useApp } from '../../lib/AppContext';
import { useTheme } from '../../lib/themeContext';
import type { Colors } from '../../constants/theme';
import { computeStreaks } from '../../lib/streak';
import { computeAchievements } from '../../lib/achievements';
import { formatDisplayDate } from '../../lib/dates';
import { countryByCode } from '../../lib/countries';
import { openLog } from '../../lib/logIntent';
import { linesForHome } from '../../lib/mascot';
import { closeMascot, isAround, useMascot } from '../../lib/useMascot';
import { useToday } from '../../lib/useToday';
import { spacing, radius } from '../../constants/theme';
import StreakWidget from '../../components/StreakWidget';
import GearButton from '../../components/GearButton';
import PaddleIcon from '../../components/PaddleIcon';
import PeekingKayaker from '../../components/PeekingKayaker';
import SeasonCard from '../../components/SeasonCard';
import FlowsCarousel from '../../components/FlowsCarousel';
import PressableScale from '../../components/PressableScale';
import WaterfallLoader from '../../components/WaterfallLoader';

const { width } = Dimensions.get('window');

function makeStyles(c: Colors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.bg },
    loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg },
    scroll: { padding: spacing.md, paddingBottom: 32 },
    // Lo último de la lista alcanza a subir por encima del kayakista.
    scrollPastKayaker: { paddingBottom: 140 },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: spacing.md,
    },
    greetingRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    greeting: { fontSize: 22, fontWeight: '800', color: c.textPrimary },
    subtitle: { fontSize: 14, color: c.textSecondary, marginTop: 2 },
    card: {
      backgroundColor: c.cardBg,
      borderRadius: radius.md,
      padding: spacing.md,
      marginBottom: spacing.md,
      borderWidth: 1,
      borderColor: c.border,
    },
    cardTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: c.textTertiary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: 6,
    },
    achCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: c.cardBg,
      borderRadius: radius.md,
      padding: spacing.md,
      marginBottom: spacing.md,
      borderWidth: 1,
      borderColor: c.border,
    },
    achIcon: {
      width: 40, height: 40, borderRadius: 20,
      alignItems: 'center', justifyContent: 'center',
      backgroundColor: `${c.starGold}22`,
    },
    achTitle: { fontSize: 15, fontWeight: '700', color: c.textPrimary },
    achSub: { fontSize: 12, color: c.textTertiary, marginTop: 1 },
    achCount: { fontSize: 15, fontWeight: '800', color: c.primary },
    lastDate: { fontSize: 16, fontWeight: '700', color: c.textPrimary, marginBottom: 6 },
    lastRiver: { fontSize: 14, color: c.textSecondary, marginBottom: 2 },
    actionsRow: { flexDirection: 'row', gap: 12 },
    actionBtn: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      paddingVertical: 12,
      paddingHorizontal: 6,
      borderRadius: radius.md,
    },
    actionText: { color: '#fff', fontWeight: '700', fontSize: 14, textAlign: 'center' },
  });
}

export default function InicioScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { days, isLoading, displayName } = useApp();
  const router = useRouter();
  const today = useToday();
  const { current: streak } = useMemo(() => computeStreaks(days), [days, today]);
  const [confettiKey, setConfettiKey] = useState(0);
  const prevStreak = useRef<number | null>(null);

  useEffect(() => {
    const prev = prevStreak.current;
    prevStreak.current = streak;
    if (streak > 5 && prev !== streak) setConfettiKey((k) => k + 1);
  }, [streak]);

  const year = Number(today.slice(0, 4));
  const ach = useMemo(() => computeAchievements(days, year), [days, year]);
  const lastDay = days[0];
  const lines = useMemo(() => linesForHome(days, today), [days, today]);
  const focused = useIsFocused();
  const kayaker = isAround(useMascot(), today);

  // Pull-to-refresh: recarga los caudales (el resto del home es local/sync).
  const [refreshing, setRefreshing] = useState(false);
  const [flowsToken, setFlowsToken] = useState(0);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    setFlowsToken((n) => n + 1);
  }, []);
  const onFlowsLoaded = useCallback(() => setRefreshing(false), []);

  if (isLoading) return <View style={styles.loading}><WaterfallLoader label={t('home.loading')} /></View>;

  return (
    <View style={styles.safe}>
      {confettiKey > 0 && (
        <ConfettiCannon
          key={confettiKey}
          count={220}
          origin={{ x: width / 2, y: -20 }}
          autoStart fadeOut fallSpeed={3200} explosionSpeed={380}
          colors={['#0a84ff', '#ffb800', '#ff9500', '#ff3b30', '#34c759', '#a855f7']}
        />
      )}
      <ScrollView
        contentContainerStyle={[styles.scroll, kayaker && styles.scrollPastKayaker]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
      >
        <View style={styles.header}>
          <View>
            <View style={styles.greetingRow}>
              <Text style={styles.greeting}>{t('home.hello', { name: displayName })}</Text>
              <PaddleIcon size={26} color={colors.primary} />
            </View>
            <Text style={styles.subtitle}>{t('home.yearSubtitle')}</Text>
          </View>
          <GearButton />
        </View>

        <FlowsCarousel refreshToken={flowsToken} onLoaded={onFlowsLoaded} />

        <SeasonCard days={days} name={displayName} />

        <StreakWidget days={days} />

        <Animated.View entering={FadeInDown.duration(400).delay(140)}>
          <PressableScale style={styles.achCard} onPress={() => router.push('/achievements' as any)}>
            <View style={styles.achIcon}>
              <Ionicons name="trophy" size={20} color={colors.starGold} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.achTitle}>{t('achievements.homeCard')}</Text>
              <Text style={styles.achSub}>{t('achievements.unlocked', { count: ach.unlockedCount, total: ach.total })}</Text>
            </View>
            <Text style={styles.achCount}>{ach.unlockedCount}/{ach.total}</Text>
            <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
          </PressableScale>
        </Animated.View>

        {lastDay && (
          <Animated.View entering={FadeInDown.duration(400).delay(200)} style={styles.card}>
            <Text style={styles.cardTitle}>{t('home.lastTrip')}</Text>
            <Text style={styles.lastDate}>{formatDisplayDate(lastDay.date)}</Text>
            {lastDay.rivers.map((r, i) => {
              const c = countryByCode[r.country];
              return (
                <Text key={i} style={styles.lastRiver}>
                  {c?.flag} {r.name} · {t('rivers.class', { level: r.laps[0]?.difficulty ?? 'III' })}
                </Text>
              );
            })}
          </Animated.View>
        )}

        <Animated.View entering={FadeInDown.duration(400).delay(260)} style={styles.actionsRow}>
          <PressableScale containerStyle={{ flex: 1 }} style={[styles.actionBtn, { backgroundColor: colors.primary }]} onPress={() => openLog(router)}>
            <Ionicons name="add-circle-outline" size={20} color="#fff" />
            <Text style={styles.actionText}>{t('home.newDay')}</Text>
          </PressableScale>
          <PressableScale containerStyle={{ flex: 1 }} style={[styles.actionBtn, { backgroundColor: colors.cardBg, borderWidth: 1, borderColor: colors.border }]} onPress={() => router.push('/(tabs)/stats')}>
            <Ionicons name="bar-chart-outline" size={20} color={colors.primary} />
            <Text style={[styles.actionText, { color: colors.primary }]}>{t('home.stats')}</Text>
          </PressableScale>
          <PressableScale containerStyle={{ flex: 1 }} style={[styles.actionBtn, { backgroundColor: colors.cardBg, borderWidth: 1, borderColor: colors.border }]} onPress={() => router.push('/map' as any)}>
            <Ionicons name="map-outline" size={20} color={colors.primary} />
            <Text style={[styles.actionText, { color: colors.primary }]}>{t('home.myRoutes')}</Text>
          </PressableScale>
        </Animated.View>
      </ScrollView>
      {kayaker && <PeekingKayaker lines={lines} here={focused} onClose={() => closeMascot(today)} />}
    </View>
  );
}
