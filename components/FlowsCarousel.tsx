import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Platform, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../lib/themeContext';
import type { Colors } from '../constants/theme';
import { spacing, radius } from '../constants/theme';
import { WATER_LEVEL_COLOR, WATER_LEVEL_I18N } from '../lib/water';
import { StationCurrent, fetchStationsWithLatest, loadCachedStations, classifyFlow } from '../lib/flows';
import { flowsSignal } from '../lib/flowsSignal';
import { useFlowFavorites } from '../lib/flowFavorites';
import { flowReadingLabel, isFlowStale } from '../lib/flowFreshness';
import { useFlowClock } from '../lib/useFlowClock';
import FlowSparkline from './FlowSparkline';
import WaterfallLoader from './WaterfallLoader';
import { changeLabel, formatFlowValue } from '../lib/formatFlow';
import { useWorldFlows } from '../lib/useWorldFlows';
import { emptyCurrent, isWorldCode } from '../lib/worldFlows';

function makeStyles(c: Colors) {
  return StyleSheet.create({
    headerRow: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      marginBottom: spacing.sm,
    },
    title: { flex: 1, fontSize: 19, fontWeight: '700', color: c.textPrimary },
    seeAll: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 2 },
    seeAllText: { fontSize: 14, fontWeight: '600', color: c.gaugeAccent },
    scroll: { marginHorizontal: -spacing.md },
    scrollContent: { paddingHorizontal: spacing.md, gap: 10 },
    card: {
      backgroundColor: c.cardBg,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: c.border,
      padding: spacing.md,
      gap: 8,
    },
    river: { fontSize: 22, fontFamily: Platform.OS === 'android' ? 'serif' : 'Georgia', color: c.textPrimary },
    station: { fontSize: 13, color: c.textSecondary, marginTop: 2 },
    flowRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 4 },
    flowValue: { fontSize: 30, fontWeight: '700', letterSpacing: -1, fontVariant: ['tabular-nums'], color: c.gaugeAccent },
    flowUnit: { fontSize: 14, color: c.textSecondary },
    trace: { marginTop: 'auto' },
    readingMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
    levelDot: { width: 8, height: 8, borderRadius: 4 },
    metaText: { fontSize: 12, color: c.textSecondary },
    updated: { fontSize: 12, color: c.textSecondary, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingTop: 8 },
    loadingBox: { height: 120, alignItems: 'center', justifyContent: 'center' },
    emptyCard: {
      flexDirection: 'row', alignItems: 'center', gap: 10,
      backgroundColor: c.cardBg, borderRadius: radius.md, borderWidth: 1, borderColor: c.border,
      paddingVertical: 14, paddingHorizontal: 14,
    },
    emptyText: { flex: 1, fontSize: 13, color: c.textSecondary },
    section: { marginBottom: spacing.md },
  });
}

export default function FlowsCarousel({ refreshToken = 0, onLoaded }: {
  // Incrementar para forzar recarga (pull-to-refresh del home).
  refreshToken?: number;
  onLoaded?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const cardWidth = Math.min(width - 2 * spacing.md, Math.max(224, 208 * fontScale));
  const { favorites, loaded: favoritesLoaded } = useFlowFavorites();
  const [items, setItems] = useState<StationCurrent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const foreign = useMemo(() => favorites.filter(isWorldCode), [favorites]);
  const { flows: worldFlows, reload: reloadWorld } = useWorldFlows(foreign);
  // Guardia de generación: si un load antiguo resuelve después de uno nuevo
  // (pull-to-refresh mientras el de montaje sigue en vuelo), el viejo no debe
  // pisar los datos frescos ni apagar el spinner del refresh ajeno.
  const loadGen = useRef(0);

  const load = useCallback(async () => {
    const gen = ++loadGen.current;
    void reloadWorld();
    try {
      const result = await fetchStationsWithLatest();
      if (gen !== loadGen.current) return;
      setItems(result);
      setFailed(false);
    } catch {
      if (gen === loadGen.current) setFailed(true);
    } finally {
      if (gen === loadGen.current) onLoaded?.();
    }
  }, [onLoaded, reloadWorld]);

  const now = useFlowClock(load);
  const lastRefreshToken = useRef(refreshToken);
  useEffect(() => {
    if (refreshToken !== lastRefreshToken.current) {
      lastRefreshToken.current = refreshToken;
      void load();
    }
  }, [load, refreshToken]);

  // Stale-while-revalidate: pintar al tiro el último tablero conocido
  // mientras llega el fresco (la antigüedad se ve en el "hace X").
  useEffect(() => {
    loadCachedStations().then((cached) => {
      if (cached) setItems((prev) => prev ?? cached);
    });
  }, []);

  const openBoard = () => {
    flowsSignal.openFlows = true;
    router.navigate('/(tabs)/rivers');
  };

  // Solo los ríos marcados con ♥: los de Chile en orden de catálogo
  // (norte→sur) y después los de otros países. Un favorito sin lectura se
  // muestra igual ("Sin datos"): que no desaparezca en silencio.
  const favoriteItems = useMemo(() => {
    const fav = new Set(favorites);
    return [
      ...(items ?? []).filter((i) => fav.has(i.station.code)),
      ...foreign.map((code) => worldFlows[code]?.item ?? emptyCurrent(code)).filter((i) => i !== null),
    ];
  }, [items, favorites, foreign, worldFlows]);
  // Los favoritos de otros países no dependen del tablero de Chile.
  const missingBoard = items === null && foreign.length < favorites.length;

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text accessibilityRole="header" style={styles.title}>{t('flows.homeTitle')}</Text>
        <TouchableOpacity accessibilityRole="button" style={styles.seeAll} onPress={openBoard}>
          <Text style={styles.seeAllText}>{t('flows.seeAll')}</Text>
          <Ionicons name="chevron-forward" size={14} color={colors.gaugeAccent} />
        </TouchableOpacity>
      </View>

      {failed && missingBoard ? (
        <View style={styles.emptyCard}>
          <Ionicons name="cloud-offline-outline" size={22} color={colors.textSecondary} />
          <Text style={styles.emptyText}>{t('flows.error')}</Text>
          <TouchableOpacity style={styles.seeAll} accessibilityRole="button" onPress={load}>
            <Text style={styles.seeAllText}>{t('flows.retry')}</Text>
          </TouchableOpacity>
        </View>
      ) : missingBoard || !favoritesLoaded ? (
        <View style={styles.loadingBox}><WaterfallLoader size={92} label={t('flows.loading')} showLabel={false} /></View>
      ) : favoriteItems.length === 0 ? (
        <TouchableOpacity accessibilityRole="button" style={styles.emptyCard} onPress={openBoard}>
          <Ionicons name="heart-outline" size={22} color={colors.gaugeAccent} />
          <Text style={styles.emptyText}>{t('flows.homeEmpty')}</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
        </TouchableOpacity>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          snapToInterval={cardWidth + 10}
          decelerationRate="fast"
        >
          {favoriteItems.map((item) => (
            <FlowCard
              key={item.station.code}
              item={item}
              loading={worldFlows[item.station.code]?.loading ?? isWorldCode(item.station.code)}
              width={cardWidth}
              language={i18n.language}
              now={now}
              styles={styles}
              colors={colors}
              t={t}
              onPress={() => router.push({ pathname: '/flow-station', params: { station: item.station.code } } as any)}
            />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function FlowCard({ item, loading, width, language, now, styles, colors, t, onPress }: {
  item: StationCurrent;
  loading: boolean;
  width: number;
  language: string;
  now: number;
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
  t: (k: any, o?: any) => string;
  onPress: () => void;
}) {
  const { station, latest, dayAgo, series = [] } = item;
  const fresh = latest && !latest.isSample && !isFlowStale(latest.ts, now);
  const level = fresh ? classifyFlow(station, latest.flow) : null;
  const change = fresh && dayAgo && !dayAgo.isSample ? changeLabel(t, latest.flow, dayAgo.flow) : null;
  const value = latest ? formatFlowValue(latest.flow, language) : null;
  const status = latest ? flowReadingLabel(t, latest.ts, now) : t(loading ? 'flows.loading' : 'flows.noData');
  const sample = latest?.isSample ? t('flows.sampleReading') : null;
  const levelText = level && t(WATER_LEVEL_I18N[level]);
  const label = [station.riverName, station.name, value !== null && t('flows.spokenDischarge', { value }), sample, status, levelText, change]
    .filter(Boolean).join(', ');

  return (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} style={[styles.card, { width }]} onPress={onPress}>
      <View>
        <Text style={styles.river}>{station.riverName}</Text>
        <Text style={styles.station}>{station.name}</Text>
      </View>
      {latest && (
        <View style={styles.flowRow}>
          <Text style={[styles.flowValue, !fresh && { color: colors.textSecondary }]}>{value}</Text>
          <Text style={styles.flowUnit}>m³/s</Text>
        </View>
      )}
      {(level || change) && (
        <View style={styles.readingMeta}>
          {level && <View style={[styles.levelDot, { backgroundColor: WATER_LEVEL_COLOR[level] }]} />}
          {levelText && <Text style={styles.metaText}>{levelText}</Text>}
          {change && <Text style={styles.metaText}>{change}</Text>}
        </View>
      )}
      <View style={styles.trace}>
        {fresh && <FlowSparkline readings={series} color={colors.gaugeAccent} width={width - spacing.md * 2 - 2} height={28} />}
      </View>
      <Text style={styles.updated}>{[sample, status].filter(Boolean).join(' · ')}</Text>
    </TouchableOpacity>
  );
}
