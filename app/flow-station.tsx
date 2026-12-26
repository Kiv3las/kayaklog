import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Linking, Platform, RefreshControl, useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { LineChart } from 'react-native-gifted-charts';
import { useTheme } from '../lib/themeContext';
import { useApp } from '../lib/AppContext';
import type { Colors } from '../constants/theme';
import { spacing, radius } from '../constants/theme';
import { WATER_LEVEL_COLOR, WATER_LEVEL_I18N } from '../lib/water';
import { formatDisplayDate, parseDateISO, isoFromDate } from '../lib/dates';
import {
  StationDetail, StationCurrent, FlowForecastDay, FlowStation, Paddle,
  loadCachedStations, fetchStationsWithLatest, classifyFlow, flowTrend,
} from '../lib/flows';
import { cachedStationDetail, emptyDetail, isWorldCode, sourceInfo, stationDetail } from '../lib/worldFlows';
import { knownRivers, roundFlow } from '../lib/logForm';
import { paddlesAt, riverOfStation } from '../lib/riverStation';
import { dayIn, startOfDayIn } from '../lib/zonedDays';
import { openLog } from '../lib/logIntent';
import { useFlowFavorites } from '../lib/flowFavorites';
import { flowsSignal } from '../lib/flowsSignal';
import { hourlyReadingsInRange, isFlowStale, timeAgoLabel } from '../lib/flowFreshness';
import { changeLabel, formatFlowValue, toCfs } from '../lib/formatFlow';
import FlowHistoryChart, { currentHistoryDay, type HistoryPoint, type HistoryRange } from '../components/FlowHistoryChart';
import { useFlowClock } from '../lib/useFlowClock';
import StarsDisplay from '../components/StarsDisplay';
import Chip from '../components/Chip';
import FlowAlertCard from '../components/FlowAlertCard';
import WaterfallLoader from '../components/WaterfallLoader';

const RANGES: HistoryRange[] = ['24h', '7d', '30d'];
// Las redes internacionales se consultan de a una semana.
const WORLD_RANGES: HistoryRange[] = ['24h', '7d'];
const PADDLES_SHOWN = 5;
const MAX_CONTENT_WIDTH = 720;
// Ancho fijo de las etiquetas del eje X: la librería les da el ancho entre
// puntos (~5 px con 56 puntos) y las trunca a "1.".
const AXIS_LABEL_W = 34;

function makeStyles(c: Colors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.bg },
    header: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: spacing.md, paddingVertical: spacing.xs,
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border,
    },
    backBtn: { minHeight: 44, minWidth: 44, flexDirection: 'row', alignItems: 'center', paddingRight: spacing.sm, flexShrink: 1 },
    backText: { color: c.gaugeAccent, fontSize: 16, fontWeight: '600', flexShrink: 1 },
    favBtn: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
    scroll: { alignSelf: 'center', width: '100%', maxWidth: MAX_CONTENT_WIDTH, padding: spacing.md, paddingBottom: spacing.xl },
    center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.lg },
    centerText: { fontSize: 15, color: c.textSecondary, textAlign: 'center' },
    identity: { gap: spacing.xs, marginTop: spacing.sm, marginBottom: spacing.lg },
    regionRow: { flexDirection: 'row', gap: spacing.xs, alignItems: 'center' },
    region: { flexShrink: 1, color: c.gaugeAccent, fontSize: 13, fontWeight: '700' },
    riverName: { color: c.textPrimary, fontSize: 38, fontFamily: Platform.select({ ios: 'Georgia', default: 'serif' }) },
    stationName: { color: c.textSecondary, fontSize: 16 },

    currentCard: {
      backgroundColor: c.gaugePanel, borderRadius: radius.xl, padding: spacing.lg, marginBottom: spacing.lg,
    },
    cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
    currentLabel: { color: c.gaugePanelMuted, fontSize: 14, fontWeight: '600', flexShrink: 1 },
    currentRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: spacing.sm, marginVertical: spacing.sm },
    currentValue: { fontSize: 54, fontWeight: '700', color: c.gaugePanelText, fontVariant: ['tabular-nums'], flexShrink: 1 },
    currentUnit: { fontSize: 20, fontWeight: '500', color: c.gaugePanelMuted },
    logBtn: {
      minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
      backgroundColor: c.gaugeAccent, borderRadius: radius.md, marginBottom: 12, paddingHorizontal: spacing.md,
    },
    logText: { fontSize: 16, fontWeight: '700', color: c.cardBg },
    link: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 },
    linkText: { fontSize: 14, fontWeight: '600', color: c.gaugeAccent },
    levelChip: {
      maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: spacing.xs, backgroundColor: '#FFFFFF16',
      paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.sm,
    },
    levelText: { fontSize: 13, fontWeight: '600', color: c.gaugePanelText, flexShrink: 1 },
    trendRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    trendText: { flexShrink: 1, fontSize: 14, fontWeight: '600', color: c.gaugePanelAccent },
    timestampRow: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderTopWidth: 1,
      borderTopColor: '#FFFFFF26', marginTop: spacing.md, paddingTop: spacing.md,
    },
    timestampText: { flex: 1, gap: 3 },
    observedAt: { fontSize: 14, color: c.gaugePanelText, fontWeight: '600' },
    updated: { fontSize: 13, color: c.gaugePanelMuted },
    noReading: { marginTop: spacing.md, fontSize: 16, color: c.gaugePanelText },
    retry: { flexDirection: 'row', marginTop: spacing.md },

    sectionTitle: {
      fontSize: 21, fontWeight: '700', color: c.textPrimary, marginBottom: spacing.sm, marginTop: spacing.sm,
    },
    segmented: {
      flexDirection: 'row', backgroundColor: c.gaugeTint, borderRadius: radius.md,
      padding: 3, marginBottom: spacing.md,
    },
    segment: { flex: 1, minHeight: 44, paddingVertical: spacing.xs, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
    segmentActive: { backgroundColor: c.cardBg },
    segmentText: { fontSize: 14, fontWeight: '500', color: c.textSecondary, textAlign: 'center' },
    segmentTextActive: { color: c.gaugeAccent, fontWeight: '700' },
    chartCard: {
      backgroundColor: c.cardBg, borderRadius: radius.md, borderWidth: 1, borderColor: c.border,
      padding: spacing.md, marginBottom: spacing.md, overflow: 'hidden',
    },
    noData: { textAlign: 'center', color: c.textSecondary, paddingVertical: spacing.lg },
    legendRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
    legendDot: { width: 8, height: 8, borderRadius: 4 },
    legendDash: { width: 16, height: 0, borderTopWidth: 2, borderStyle: 'dashed' },
    legendLine: { width: 16, height: 2 },
    legendText: { fontSize: 12, color: c.textSecondary, flexShrink: 1 },

    statsRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.sm, rowGap: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingTop: spacing.md, marginTop: spacing.sm },
    rangeStat: {
      flexGrow: 1, flexBasis: 70, gap: 2,
    },
    rangeStatValue: { fontSize: 18, fontWeight: '700', color: c.textPrimary, fontVariant: ['tabular-nums'] },
    rangeStatLabel: { fontSize: 12, color: c.textSecondary },

    forecastMeta: { fontSize: 11, color: c.textTertiary, marginTop: 4 },
    forecastNote: { fontSize: 12, color: c.textSecondary, lineHeight: 17 },
    dayStrip: { gap: 6, paddingTop: spacing.sm },
    dayCell: {
      minWidth: 58, alignItems: 'center', paddingHorizontal: spacing.sm, paddingVertical: spacing.sm, gap: 3,
      borderRadius: radius.sm, backgroundColor: c.bg,
    },
    dayName: { fontSize: 11, fontWeight: '700', color: c.textSecondary },
    dayNum: { fontSize: 11, color: c.textTertiary },
    dayRain: { fontSize: 12, fontWeight: '700' },
    dayTemp: { fontSize: 11, color: c.textTertiary },
    dayFlow: { fontSize: 12, fontWeight: '800', color: c.textPrimary, marginTop: 2 },

    infoCard: {
      backgroundColor: c.cardBg, borderRadius: radius.md, borderWidth: 1, borderColor: c.border,
      padding: spacing.md, marginBottom: spacing.md,
    },
    infoRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm, paddingVertical: spacing.sm },
    infoLabel: { fontSize: 13, color: c.textSecondary },
    infoValue: { fontSize: 13, color: c.textPrimary, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
    thrRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5 },
    thrDot: { width: 10, height: 10, borderRadius: 5 },
    thrText: { fontSize: 13, color: c.textSecondary },

    paddleSummary: { fontSize: 15, fontWeight: '700', color: c.textPrimary, marginBottom: 6 },
    paddleRow: {
      flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7,
      borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border,
    },
    firstRow: { borderTopWidth: 0, paddingTop: 0 },
    paddleInfo: { flex: 1 },
    paddleDate: { fontSize: 13, fontWeight: '600', color: c.textPrimary },
    paddleSection: { fontSize: 12, color: c.textTertiary },
    paddleFlow: { fontSize: 13, fontWeight: '700', color: c.textPrimary, textAlign: 'right' },
    paddleFlowSource: { fontSize: 10, color: c.textTertiary, textAlign: 'right' },
    paddleMore: { fontSize: 12, color: c.textTertiary, marginTop: 6 },

    source: { fontSize: 12, color: c.textSecondary, marginTop: spacing.xs },
    axisLabel: { width: AXIS_LABEL_W, textAlign: 'center', fontSize: 9, color: c.textTertiary },
  });
}

function RangeStat({ label, value, styles }: { label: string; value: string; styles: ReturnType<typeof makeStyles> }) {
  return (
    <View style={styles.rangeStat} accessible accessibilityLabel={`${label}, ${value} m³/s`}>
      <Text style={styles.rangeStatLabel}>{label}</Text>
      <Text style={styles.rangeStatValue}>{value}</Text>
    </View>
  );
}

// Reemplaza las etiquetas de texto por un componente de ancho fijo centrado
// en su punto (el contenedor de la librería mide `spacing` y no recorta).
function withAxisLabels<T extends { label: string }>(
  data: T[], spacingPx: number, style: object,
): (T & { labelComponent?: () => React.ReactNode })[] {
  return data.map((p) => (p.label
    ? { ...p, label: '', labelComponent: () => <Text style={[style, { marginLeft: (spacingPx - AXIS_LABEL_W) / 2 }]}>{p.label}</Text> }
    : p));
}

// Un marcador por día remado: el punto más cercano a las 13:00 de ese día en
// la hora del río. Los promedios diarios ya son fechas y no tienen hora.
function markPaddledPoints(times: Date[], paddleDays: Set<string>, timeZone: string | null): Set<number> {
  const best = new Map<string, { idx: number; dist: number }>();
  if (paddleDays.size === 0) return new Set();
  times.forEach((d, idx) => {
    const day = timeZone ? dayIn(d.getTime(), timeZone) : isoFromDate(d);
    if (!paddleDays.has(day)) return;
    const dist = timeZone ? Math.abs(d.getTime() - startOfDayIn(day, timeZone) - 13 * 3600_000) : 0;
    const cur = best.get(day);
    if (!cur || dist < cur.dist) best.set(day, { idx, dist });
  });
  return new Set(Array.from(best.values()).map((b) => b.idx));
}

export default function FlowStationScreen() {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? i18n.language;
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const { days } = useApp();
  const { isFavorite, toggle } = useFlowFavorites();
  // El param se llama "station" (no "code"): el handler de recuperación de
  // contraseña en _layout.tsx intercepta cualquier deep link con ?code=.
  const { station: code = '' } = useLocalSearchParams<{ station?: string }>();
  const world = isWorldCode(code);
  const source = useMemo(() => sourceInfo(code), [code]);

  const [detail, setDetail] = useState<StationDetail | null | undefined>(undefined);
  const [catalog, setCatalog] = useState<StationCurrent[] | null>(null);
  const [range, setRange] = useState<HistoryRange>('7d');
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const { width } = useWindowDimensions();
  const [measuredChartWidth, setMeasuredChartWidth] = useState<number | null>(null);
  const pendingDetail = useRef<Promise<StationDetail> | null>(null);
  const scroll = useRef<ScrollView>(null);
  const alertTop = useRef(0); // dónde queda la tarjeta de avisos

  useEffect(() => {
    let mounted = true;
    setDetail((prev) => prev?.station.code === code ? prev : undefined);
    // Stale-while-revalidate, como el tablero: el último detalle visto se
    // pinta al tiro y el fresco lo reemplaza al llegar.
    cachedStationDetail(code).then((cached) => {
      if (mounted && cached) setDetail((prev) => prev ?? cached);
    });
    // Catálogo para emparejar los ríos del registro con esta estación.
    (world ? Promise.resolve([]) : loadCachedStations())
      .then((cached) => cached ?? fetchStationsWithLatest())
      .then((items) => { if (mounted) setCatalog(items); })
      .catch(() => {});
    return () => {
      mounted = false;
      pendingDetail.current = null;
    };
  }, [code, world]);

  const refreshDetail = useCallback(async () => {
    if (pendingDetail.current) return;
    const request = stationDetail(code);
    pendingDetail.current = request;
    const result = await request.catch(() => null);
    if (pendingDetail.current === request) {
      pendingDetail.current = null;
      setFailed(!result);
      setDetail((prev) => result ?? prev ?? emptyDetail(code));
    }
  }, [code]);
  const now = useFlowClock(refreshDetail);
  const pullToRefresh = async () => {
    setRefreshing(true);
    try { await refreshDetail(); } finally { setRefreshing(false); }
  };

  const station = detail?.station ?? null;
  const hourly = detail?.hourly ?? [];
  const daily = detail?.daily ?? [];
  const latest = hourly.length > 0 ? hourly[hourly.length - 1] : null;
  // The detail RPC returns time/value pairs. The catalog also marks whether
  // the station's last reading is a sample; match the exact observation.
  const catalogReading = catalog?.find(item => item.station.code === code)?.latest;
  const catalogSampleTime = catalogReading?.isSample ? Date.parse(catalogReading.ts) : null;
  const sample = latest !== null && (latest.isSample || Date.parse(latest.ts) === catalogSampleTime);
  const stale = latest !== null && isFlowStale(latest.ts, now);
  const level = station && latest && !stale && !sample ? classifyFlow(station, latest.flow) : null;
  const statusLabel = stale ? t('flows.detail.paused') : level ? t(WATER_LEVEL_I18N[level]) : null;
  const chartColor = colors.gaugeAccent;
  const observedAt = useMemo(() => {
    if (!latest || !Number.isFinite(Date.parse(latest.ts))) return null;
    return new Date(latest.ts).toLocaleString(language === 'es' ? 'es-CL' : 'en', {
      year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: source.timeZone, timeZoneName: 'short',
    });
  }, [latest, language, source]);
  const hasThresholds = station != null && station.thrMedio !== null;

  // Lectura más cercana a 24 h antes de la última (si la serie alcanza).
  const dayAgo = useMemo(() => {
    if (!latest) return null;
    const target = new Date(latest.ts).getTime() - 24 * 3600_000;
    let best: { flow: number; dist: number } | null = null;
    for (const r of hourly) {
      if (r.isSample || Date.parse(r.ts) === catalogSampleTime) continue;
      const dist = Math.abs(new Date(r.ts).getTime() - target);
      if (!best || dist < best.dist) best = { flow: r.flow, dist };
    }
    return best && best.dist < 4 * 3600_000 ? best.flow : null;
  }, [hourly, latest, catalogSampleTime]);

  const trend = latest && !stale && !sample && dayAgo !== null && dayAgo > 0 ? flowTrend(latest.flow, dayAgo) : null;
  const change = latest ? changeLabel(t, latest.flow, dayAgo) : null;

  // ── Tus bajadas ──
  const paddles = useMemo<Paddle[]>(
    () => (catalog ? paddlesAt(days, catalog, code) : []),
    [days, catalog, code],
  );
  const dailyByDay = useMemo(() => new Map(daily.map((d) => [d.day, d])), [daily]);
  // Caudal de cada bajada: el anotado en el lap o, si no hay, el promedio de la
  // estación ese día.
  const paddleFlows = useMemo(() => paddles.map((p) => {
    if (p.flow != null) return { ...p, shownFlow: p.flow, measured: false };
    const mean = dailyByDay.get(p.date)?.avg;
    return { ...p, shownFlow: mean ?? null, measured: mean != null };
  }), [paddles, dailyByDay]);
  const paddleRange = useMemo(() => {
    const flows = paddleFlows.map((p) => p.shownFlow).filter((f): f is number => f !== null);
    if (flows.length === 0) return null;
    return { min: Math.min(...flows), max: Math.max(...flows) };
  }, [paddleFlows]);
  const paddleDays = useMemo(() => new Set(paddles.map((p) => p.date)), [paddles]);
  // La de más estrellas (la más nueva, si empatan): a ese caudal te gustó el río.
  const bestFlow = useMemo(() => {
    const best = paddleFlows.filter((p) => p.shownFlow && p.stars >= 4).sort((a, b) => b.stars - a.stars)[0];
    return best ? roundFlow(best.shownFlow!) : null;
  }, [paddleFlows]);

  // ── Serie del rango elegido ──
  const series = useMemo(() => {
    if (range === '30d') {
      const endDay = currentHistoryDay(now);
      const since = new Date(endDay - 29 * 86400_000).toISOString().slice(0, 10);
      const through = new Date(endDay).toISOString().slice(0, 10);
      const rows = daily.filter(d => d.day >= since && d.day <= through && Number.isFinite(d.avg));
      return {
        points: rows.map(d => ({ date: parseDateISO(d.day), flow: d.avg })),
        min: rows.length ? Math.min(...rows.map(d => d.min)) : 0,
        max: rows.length ? Math.max(...rows.map(d => d.max)) : 0,
      };
    }
    const rows = hourlyReadingsInRange(hourly, range, now).filter(r => Number.isFinite(r.flow));
    const points: HistoryPoint[] = rows.map(r => ({
      date: new Date(r.ts), flow: r.flow, isSample: r.isSample || Date.parse(r.ts) === catalogSampleTime,
    }));
    return {
      points,
      min: rows.length ? Math.min(...rows.map(r => r.flow)) : 0,
      max: rows.length ? Math.max(...rows.map(r => r.flow)) : 0,
    };
  }, [range, daily, hourly, now, catalogSampleTime]);

  const rangeStats = useMemo(() => {
    if (!series.points.length) return null;
    const avg = series.points.reduce((sum, p) => sum + p.flow, 0) / series.points.length;
    return { min: series.min, avg, max: series.max };
  }, [series]);

  // Only draw thresholds near the measured range, so larger values do not
  // flatten the hydrograph.
  const refLines = useMemo(() => {
    if (!station || !series.points.length) return [];
    const cap = Math.max(...series.points.map(p => p.flow)) * 1.6;
    return [
      { value: station.thrMedio, color: WATER_LEVEL_COLOR.medio },
      { value: station.thrAlto, color: WATER_LEVEL_COLOR.alto },
      { value: station.thrCrecida, color: WATER_LEVEL_COLOR.crecida },
    ].filter((line): line is { value: number; color: string } => line.value !== null && line.value >= 0 && line.value <= cap);
  }, [station, series.points]);
  const paddleIndices = useMemo(
    () => markPaddledPoints(series.points.map(p => p.date), paddleDays, range === '30d' ? null : source.timeZone),
    [series.points, paddleDays, range, source],
  );

  // ── Pronóstico ──
  const forecast = useMemo(() => detail?.forecast ?? [], [detail]);
  // Últimos 7 días medidos (promedio diario) + pronóstico desde hoy, que el
  // colector ancla a la medición de hoy: la curva continúa sin salto. El
  // tramo pronosticado se corta en el primer día sin caudal: las etiquetas se
  // ubican por posición y un hueco las correría a fechas equivocadas.
  const forecastChart = useMemo(() => {
    const run: { value: number; day: string }[] = [];
    for (const f of forecast) {
      if (f.flow === null) break;
      run.push({ value: f.flow, day: f.day });
    }
    if (run.length < 2) return null;
    const today = isoFromDate(new Date());
    const observed = daily.filter((d) => d.day < run[0].day).slice(-7);
    const points = [...observed.map((d) => ({ value: d.avg, day: d.day })), ...run];
    // Etiquetas cada 4 días contados desde hoy, para que "Hoy" no choque con
    // un número vecino.
    return {
      data: points.map((p, i) => {
        const offset = i - observed.length;
        return {
          value: p.value,
          label: offset === 0 && p.day === today
            ? t('flows.detail.today')
            : offset % 4 === 0 ? `${parseDateISO(p.day).getDate()}` : '',
          hideDataPoint: true,
        };
      }),
      splitIndex: Math.max(observed.length - 1, 0),
      max: Math.max(1, Math.ceil(Math.max(...points.map((p) => p.value)) * 1.15)),
    };
  }, [forecast, daily, t]);

  const logHere = () => {
    if (!station) return;
    const names = [...knownRivers(days).map((r) => r.name), ...(catalog ?? []).map((i) => i.station.riverName)];
    openLog(router, { river: riverOfStation(station, names) });
  };

  const retry = <Chip icon="refresh" label={t('flows.retry')} onPress={pullToRefresh} />;
  const isFav = isFavorite(code);
  const goBack = () => {
    if (router.canGoBack()) return router.back();
    flowsSignal.openFlows = true;
    router.replace('/(tabs)/rivers');
  };
  const availableWidth = measuredChartWidth ?? Math.min(width, MAX_CONTENT_WIDTH) - spacing.md * 2;
  const chartWidth = Math.max(40, availableWidth - spacing.md * 2 - 46);
  const forecastSpacing = forecastChart ? (chartWidth - 20) / Math.max(forecastChart.data.length - 1, 1) : 0;

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={goBack} accessibilityRole="button" accessibilityLabel={t('settings.back')}>
          <Ionicons name="chevron-back" size={22} color={colors.gaugeAccent} />
          <Text style={styles.backText}>{t('settings.back')}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.favBtn}
          onPress={() => toggle(code)}
          disabled={!station}
          accessibilityRole="button"
          accessibilityState={{ selected: isFav, disabled: !station }}
          accessibilityLabel={isFav ? t('flows.removeFavorite') : t('flows.addFavorite')}
        >
          {station && <Ionicons name={isFav ? 'heart' : 'heart-outline'} size={23} color={isFav ? colors.danger : colors.gaugeAccent} />}
        </TouchableOpacity>
      </View>

      {detail === undefined ? (
        <View style={styles.center}><WaterfallLoader label={t('flows.loading')} /></View>
      ) : detail === null || station === null ? (
        <ScrollView contentContainerStyle={styles.center} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pullToRefresh} />}>
          <Ionicons name="cloud-offline-outline" size={44} color={colors.textTertiary} />
          <Text style={styles.centerText}>{t('flows.error')}</Text>
          {retry}
        </ScrollView>
      ) : (
        <ScrollView ref={scroll} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pullToRefresh} />} showsVerticalScrollIndicator={false}>
          <View style={styles.identity}>
            <View style={styles.regionRow}>
              <Ionicons name="location-outline" size={16} color={colors.gaugeAccent} />
              <Text style={styles.region}>{station.region}</Text>
            </View>
            <Text style={styles.riverName} accessibilityRole="header">{station.riverName}</Text>
            <Text style={styles.stationName}>{station.name}</Text>
          </View>
          <View style={styles.currentCard}>
            <View style={styles.cardHead}>
              <Text style={styles.currentLabel}>{t(sample ? 'flows.sampleReading' : stale || !latest ? 'flows.lastReading' : 'flows.detail.current')}</Text>
              {statusLabel && (
                <View style={styles.levelChip}>
                  <Ionicons name={stale ? 'time-outline' : 'water'} size={15} color={stale ? '#FFD298' : colors.gaugePanelAccent} />
                  <Text style={styles.levelText}>{statusLabel}</Text>
                </View>
              )}
            </View>
            {latest ? (
              <>
                <View style={styles.currentRow}>
                  <Text style={styles.currentValue}>{formatFlowValue(latest.flow, language)}</Text>
                  <Text style={styles.currentUnit}>m³/s</Text>
                  {code.startsWith('usgs:') && (
                    <Text style={styles.currentUnit}>{`${formatFlowValue(toCfs(latest.flow), language)} cfs`}</Text>
                  )}
                </View>
                {trend && (
                  <View style={styles.trendRow}>
                    <Ionicons
                      name={trend === 'up' ? 'trending-up' : trend === 'down' ? 'trending-down' : 'remove'}
                      size={16}
                      color={colors.gaugePanelAccent}
                    />
                    <Text style={styles.trendText}>
                      {trend === 'flat' ? t('flows.trendFlat') : `${t(trend === 'up' ? 'flows.trendUp' : 'flows.trendDown')} · ${change}`}
                    </Text>
                  </View>
                )}
                <View style={styles.timestampRow} accessible>
                  <Ionicons name="time-outline" size={18} color={colors.gaugePanelMuted} />
                  <View style={styles.timestampText}>
                    {observedAt && <Text style={styles.observedAt}>{observedAt}</Text>}
                    <Text style={styles.updated}>{timeAgoLabel(t, latest.ts, now)}</Text>
                  </View>
                </View>
              </>
            ) : (
              <>
                <Text style={styles.noReading}>{t(failed ? 'flows.error' : 'flows.detail.empty')}</Text>
                {failed && <View style={styles.retry}>{retry}</View>}
              </>
            )}
          </View>

          <TouchableOpacity style={styles.logBtn} onPress={logHere} accessibilityRole="button">
            <Ionicons name="add-circle-outline" size={20} color={colors.cardBg} />
            <Text style={styles.logText}>{t('flows.logHere')}</Text>
          </TouchableOpacity>
          {source.live && (
            <View onLayout={(e) => { alertTop.current = e.nativeEvent.layout.y; }}>
              <FlowAlertCard
                key={code}
                station={station}
                now={latest && !stale && !sample ? latest.flow : null}
                best={bestFlow}
                known={daily.map((d) => d.max)}
                onOpen={() => scroll.current?.scrollTo({ y: alertTop.current - spacing.sm })}
              />
            </View>
          )}

          {(latest || !failed) && <View>
            <Text accessibilityRole="header" style={styles.sectionTitle}>{t('flows.detail.history')}</Text>
            <View style={styles.segmented} accessibilityRole="tablist" accessibilityLabel={t('flows.detail.history')}>
              {(world ? WORLD_RANGES : RANGES).map((r) => (
                <TouchableOpacity
                  key={r}
                  style={[styles.segment, range === r && styles.segmentActive]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: range === r }}
                  onPress={() => setRange(r)}
                >
                  <Text style={[styles.segmentText, range === r && styles.segmentTextActive]}>
                    {t(`flows.detail.range${r}` as any)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.chartCard} onLayout={(e) => setMeasuredChartWidth(e.nativeEvent.layout.width)}>
              {series.points.length === 0 ? (
                <Text style={styles.noData}>{t('flows.detail.emptyRange')}</Text>
              ) : (
                <>
                  <FlowHistoryChart
                    key={range}
                    points={series.points}
                    range={range}
                    now={now}
                    thresholds={refLines}
                    paddleIndices={paddleIndices}
                    timeZone={source.timeZone}
                  />
                  {paddleIndices.size > 0 && (
                    <View style={styles.legendRow}>
                      <View style={[styles.legendDot, { backgroundColor: colors.starGold }]} />
                      <Text style={styles.legendText}>{t('flows.detail.paddleLegend')}</Text>
                    </View>
                  )}
                </>
              )}
              {rangeStats && (
                <View style={styles.statsRow}>
                  <RangeStat label={t('flows.detail.min')} value={formatFlowValue(rangeStats.min, language)} styles={styles} />
                  <RangeStat label={t('flows.detail.avg')} value={formatFlowValue(rangeStats.avg, language)} styles={styles} />
                  <RangeStat label={t('flows.detail.max')} value={formatFlowValue(rangeStats.max, language)} styles={styles} />
                </View>
              )}
              {source.shortHistory && <Text style={styles.source}>{t('flows.detail.shortHistory')}</Text>}
            </View>
          </View>}

          {!world && <View>
            <Text accessibilityRole="header" style={styles.sectionTitle}>{t('flows.detail.forecast')}</Text>
            <View style={styles.chartCard}>
              {forecast.length === 0 ? (
                <Text style={styles.noData}>{t('flows.detail.forecastEmpty')}</Text>
              ) : (
                <>
                  {forecastChart ? (
                    <>
                      <LineChart
                        data={withAxisLabels(forecastChart.data, forecastSpacing, styles.axisLabel)}
                        width={chartWidth}
                        height={140}
                        thickness={2}
                        color={chartColor}
                        hideDataPoints
                        maxValue={forecastChart.max}
                        lineSegments={[{
                          startIndex: forecastChart.splitIndex,
                          endIndex: forecastChart.data.length - 1,
                          color: chartColor,
                          strokeDashArray: [6, 4],
                        }]}
                        yAxisTextStyle={{ color: colors.textSecondary, fontSize: 11 }}
                        xAxisLabelTextStyle={{ color: colors.textSecondary, fontSize: 11 }}
                        yAxisThickness={0}
                        xAxisThickness={1}
                        xAxisColor={colors.border}
                        noOfSections={3}
                        rulesColor={colors.border}
                        rulesType="dashed"
                        initialSpacing={4}
                        spacing={forecastSpacing}
                      />
                      <View style={styles.legendRow}>
                        <View style={[styles.legendLine, { backgroundColor: chartColor }]} />
                        <Text style={styles.legendText}>{t('flows.detail.observed')}</Text>
                        <View style={[styles.legendDash, { borderColor: chartColor, marginLeft: 8 }]} />
                        <Text style={styles.legendText}>{t('flows.detail.estimated')}</Text>
                      </View>
                    </>
                  ) : (
                    // Río calibrado sin caudal hoy = faltan lecturas DGA
                    // recientes, no es que el modelo no lo capte.
                    <Text style={styles.forecastNote}>
                      {t(detail.hasFlowForecast ? 'flows.detail.forecastFlowUnavailable' : 'flows.detail.forecastNoFlow')}
                    </Text>
                  )}
                  <ForecastStrip forecast={forecast} styles={styles} colors={colors} t={t} language={language} />
                  {detail.forecastIssuedAt && (
                    <Text style={styles.forecastMeta}>
                      {t('flows.detail.forecastIssued', { ago: timeAgoLabel(t, detail.forecastIssuedAt) })}
                    </Text>
                  )}
                </>
              )}
            </View>
          </View>}

          {paddles.length > 0 && (
            <View>
              <Text accessibilityRole="header" style={styles.sectionTitle}>{t('flows.detail.yourPaddles')}</Text>
              <View style={styles.infoCard}>
                {paddleRange && (
                  <Text style={styles.paddleSummary}>
                    {paddleRange.min === paddleRange.max
                      ? t('flows.detail.paddlesAt', { value: formatFlowValue(paddleRange.min, language) })
                      : t('flows.detail.paddlesBetween', { min: formatFlowValue(paddleRange.min, language), max: formatFlowValue(paddleRange.max, language) })}
                  </Text>
                )}
                {paddleFlows.slice(0, PADDLES_SHOWN).map((p, i) => (
                  <View key={`${p.date}-${i}`} style={[styles.paddleRow, i === 0 && !paddleRange && styles.firstRow]}>
                    <View style={styles.paddleInfo}>
                      <Text style={styles.paddleDate}>{formatDisplayDate(p.date)}</Text>
                      {p.section && <Text style={styles.paddleSection}>{p.section}</Text>}
                    </View>
                    <StarsDisplay value={p.stars} size={11} />
                    <View>
                      <Text style={styles.paddleFlow}>
                        {p.shownFlow !== null ? `${formatFlowValue(p.shownFlow, language)} m³/s` : '–'}
                      </Text>
                      {p.measured && <Text style={styles.paddleFlowSource}>{t('flows.detail.paddleDay', { source: source.name })}</Text>}
                    </View>
                  </View>
                ))}
                {paddleFlows.length > PADDLES_SHOWN && (
                  <Text style={styles.paddleMore}>{t('flows.detail.paddlesMore', { count: paddleFlows.length - PADDLES_SHOWN })}</Text>
                )}
              </View>
            </View>
          )}

          {hasThresholds && <Thresholds station={station} styles={styles} t={t} />}

          <Text accessibilityRole="header" style={styles.sectionTitle}>{t('flows.detail.station')}</Text>
          <View style={styles.infoCard}>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>{world ? t('flows.detail.stationCode', { source: source.name }) : t('flows.detail.code')}</Text>
              <Text style={styles.infoValue}>{source.stationId}</Text>
            </View>
            <Text style={styles.source}>{source.credit ?? t('flows.detail.source')}</Text>
            {source.page && (
              <TouchableOpacity style={styles.link} accessibilityRole="link" onPress={() => { void Linking.openURL(source.page!); }}>
                <Text style={styles.linkText}>{t('flows.detail.official')}</Text>
                <Ionicons name="open-outline" size={15} color={colors.gaugeAccent} />
              </TouchableOpacity>
            )}
          </View>

          {forecastChart && <Text style={styles.source}>{t('flows.detail.forecastNote')}</Text>}
          {forecast.length > 0 && <Text style={styles.source}>{t('flows.detail.forecastSource')}</Text>}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

// Tira horizontal de 16 días: lluvia, máxima y caudal estimado.
function ForecastStrip({ forecast, styles, colors, t, language }: {
  forecast: FlowForecastDay[];
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
  language: string;
  t: (k: any, o?: any) => any;
}) {
  const weekdays = t('days.short', { returnObjects: true }) as string[];
  const today = isoFromDate(new Date());
  // Intensidad del azul según los mm: a simple vista se ven los días de lluvia.
  const rainColor = (mm: number) =>
    mm >= 20 ? colors.primaryDark : mm >= 5 ? colors.primary : WATER_LEVEL_COLOR.bajo;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayStrip}>
      {forecast.map((f) => {
        const d = parseDateISO(f.day);
        const rain = f.precipMm ?? 0;
        return (
          <View key={f.day} style={styles.dayCell}>
            <Text style={styles.dayName}>{f.day === today ? t('flows.detail.today') : weekdays[(d.getDay() + 6) % 7]}</Text>
            <Text style={styles.dayNum}>{d.getDate()}</Text>
            <Ionicons name={rain >= 0.5 ? 'rainy' : 'sunny-outline'} size={16} color={rain >= 0.5 ? rainColor(rain) : colors.textTertiary} />
            <Text style={[styles.dayRain, { color: rain >= 0.5 ? rainColor(rain) : colors.textTertiary }]}>
              {rain >= 0.5 ? `${Math.round(rain)} mm` : '–'}
            </Text>
            {f.tempMax !== null && <Text style={styles.dayTemp}>{Math.round(f.tempMax)}°</Text>}
            {f.flow !== null && <Text style={styles.dayFlow}>{formatFlowValue(f.flow, language)} m³/s</Text>}
          </View>
        );
      })}
    </ScrollView>
  );
}

function Thresholds({ station, styles, t }: {
  station: FlowStation;
  styles: ReturnType<typeof makeStyles>;
  t: (k: any, o?: any) => string;
}) {
  return (
    <View>
      <Text accessibilityRole="header" style={styles.sectionTitle}>{t('flows.detail.thresholds')}</Text>
      <View style={styles.infoCard}>
        <View style={styles.thrRow}>
          <View style={[styles.thrDot, { backgroundColor: WATER_LEVEL_COLOR.bajo }]} />
          <Text style={styles.thrText}>{t('flows.detail.thresholdBajo', { value: station.thrMedio })}</Text>
        </View>
        <View style={styles.thrRow}>
          <View style={[styles.thrDot, { backgroundColor: WATER_LEVEL_COLOR.medio }]} />
          <Text style={styles.thrText}>{t('flows.detail.thresholdMedio', { from: station.thrMedio, to: station.thrAlto })}</Text>
        </View>
        <View style={styles.thrRow}>
          <View style={[styles.thrDot, { backgroundColor: WATER_LEVEL_COLOR.alto }]} />
          <Text style={styles.thrText}>{t('flows.detail.thresholdAlto', { from: station.thrAlto, to: station.thrCrecida })}</Text>
        </View>
        <View style={styles.thrRow}>
          <View style={[styles.thrDot, { backgroundColor: WATER_LEVEL_COLOR.crecida }]} />
          <Text style={styles.thrText}>{t('flows.detail.thresholdCrecida', { value: station.thrCrecida })}</Text>
        </View>
      </View>
    </View>
  );
}
