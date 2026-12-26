import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, SectionList, Pressable, RefreshControl, ActivityIndicator,
  Platform, ScrollView, useWindowDimensions, type ViewToken,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../lib/themeContext';
import type { Colors } from '../constants/theme';
import { spacing, radius } from '../constants/theme';
import { WATER_LEVEL_COLOR, WATER_LEVEL_I18N } from '../lib/water';
import {
  StationCurrent, fetchStationsWithLatest, loadCachedStations, classifyFlow, flowTrend, FlowTrend,
  normalizeRiverName, buildCurrent,
} from '../lib/flows';
import { useFlowAlerts } from '../lib/flowAlerts';
import { useFlowFavorites } from '../lib/flowFavorites';
import { flowReadingLabel, isFlowStale } from '../lib/flowFreshness';
import { useFlowClock } from '../lib/useFlowClock';
import { changeLabel, formatFlowValue } from '../lib/formatFlow';
import { countryByCode } from '../lib/countries';
import { useWorldFlows } from '../lib/useWorldFlows';
import { emptyCurrent, isWorldCode } from '../lib/worldFlows';
import { WORLD_COUNTRIES, regionOfCountry, searchWorld, toFlowStation } from '../lib/world/catalog';
import FlowSparkline from './FlowSparkline';
import FlowsMap from './FlowsMap';
import SearchInput from './SearchInput';
import WaterfallLoader from './WaterfallLoader';

export { timeAgoLabel } from '../lib/flowFreshness';

// Se pide el caudal de una fila cuando se queda a la vista, no al pasar.
const VIEWABILITY = { itemVisiblePercentThreshold: 40, minimumViewTime: 300 };

// Tope de resultados internacionales: más que eso se acota escribiendo.
const WORLD_LIMIT = 100;

interface BoardSection {
  key: string;
  title: string;
  isFavorites: boolean;
  data: StationCurrent[];
}

const TREND_ICON: Record<FlowTrend, React.ComponentProps<typeof Ionicons>['name']> = {
  up: 'trending-up',
  down: 'trending-down',
  flat: 'remove',
};

function makeStyles(c: Colors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: c.cardBg },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: spacing.lg },
    centerText: { fontSize: 16, color: c.textSecondary, textAlign: 'center' },
    toolbar: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
      paddingHorizontal: spacing.md, paddingTop: spacing.sm, backgroundColor: c.bg,
    },
    toolbarStack: { flexDirection: 'column', alignItems: 'stretch' },
    countries: { flexGrow: 0, flexShrink: 0, backgroundColor: c.bg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border },
    countriesContent: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: spacing.sm },
    country: {
      minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12,
      borderRadius: 20, borderWidth: 1, borderColor: c.border, backgroundColor: c.cardBg,
    },
    countrySelected: { backgroundColor: c.gaugeTint, borderColor: c.gaugeAccent },
    countryText: { fontSize: 14, fontWeight: '600', color: c.textPrimary },
    refine: { fontSize: 14, color: c.textSecondary, textAlign: 'center', paddingVertical: spacing.lg },
    searchBox: {
      flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
      backgroundColor: c.cardBg, borderRadius: radius.sm, borderWidth: 1, borderColor: c.border,
      paddingHorizontal: 12, minHeight: 46,
    },
    searchBoxStack: { flexBasis: 'auto', flexGrow: 0 },
    searchInput: { flex: 1, minWidth: 0, fontSize: 15, color: c.textPrimary, paddingVertical: 9 },
    modes: {
      flexDirection: 'row', alignSelf: 'flex-start', backgroundColor: c.cardBg,
      borderRadius: radius.sm, borderWidth: 1, borderColor: c.border, overflow: 'hidden',
    },
    modeBtn: { width: 46, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    modeSelected: { backgroundColor: c.gaugeTint, borderBottomWidth: 2, borderBottomColor: c.gaugeAccent },
    pressed: { backgroundColor: c.gaugeTint },
    retry: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 46, paddingHorizontal: spacing.md },
    retryText: { fontSize: 16, fontWeight: '600', color: c.gaugeAccent },
    list: { flexGrow: 1, paddingHorizontal: spacing.md, paddingBottom: spacing.xl },
    sampleBanner: {
      flexDirection: 'row', alignItems: 'center', gap: 8,
      backgroundColor: `${c.warning}18`, borderColor: `${c.warning}55`, borderWidth: 1,
      borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 8, marginHorizontal: spacing.md,
      marginVertical: spacing.sm,
    },
    sampleText: { flex: 1, fontSize: 14, color: c.textPrimary },
    regionHeader: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
      marginTop: spacing.lg, paddingBottom: spacing.sm,
      borderBottomWidth: 1.5, borderBottomColor: c.gaugeAccent,
    },
    regionName: { flex: 1, fontSize: 13, fontWeight: '700', color: c.gaugeAccent, textTransform: 'uppercase', letterSpacing: 1 },
    stationRow: {
      flexDirection: 'row', alignItems: 'flex-start',
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border,
    },
    stationOpen: { flex: 1, minWidth: 0, paddingVertical: spacing.md, paddingRight: spacing.xs, gap: spacing.sm },
    identityLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.sm },
    identityStack: { flexDirection: 'column' },
    names: { flex: 1, minWidth: 0, gap: 2 },
    namesStack: { flex: 0, alignSelf: 'stretch' },
    riverName: { fontFamily: Platform.select({ ios: 'Georgia', default: 'serif' }), fontSize: 23, color: c.textPrimary },
    stationName: { fontSize: 14, color: c.textSecondary },
    value: { fontSize: 25, fontVariant: ['tabular-nums'], fontWeight: '600', color: c.gaugeAccent, flexShrink: 1 },
    valueOld: { color: c.textSecondary },
    unit: { fontSize: 13, fontWeight: '500' },
    telemetry: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.sm },
    meta: { flexGrow: 1, flexShrink: 1, minWidth: 100, gap: 3 },
    conditions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
    condition: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%' },
    conditionText: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: c.textPrimary },
    dot: { height: 7, width: 7, borderRadius: 4 },
    age: { fontSize: 13, color: c.textSecondary },
    noData: { fontSize: 15, color: c.textSecondary, fontWeight: '600', flexShrink: 1 },
    favorite: { width: 44, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4, borderRadius: radius.sm },
  });
}

export default function FlowsBoard({ initialQuery = '' }: { initialQuery?: string }) {
  const { t, i18n } = useTranslation();
  const { width, fontScale } = useWindowDimensions();
  const stackedRow = width / fontScale < 350;
  const stackedToolbar = width / fontScale < 315;
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const { favorites, isFavorite, toggle } = useFlowFavorites();
  const { alerts } = useFlowAlerts();

  const [items, setItems] = useState<StationCurrent[] | null>(null);
  const [error, setError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState(initialQuery);
  const [mode, setMode] = useState<'list' | 'map'>('list');
  // País elegido en la fila de banderas; sin elegir, el tablero de Chile.
  const [country, setCountry] = useState<string | null>(null);
  const [visible, setVisible] = useState<string[]>([]);
  const foreignFavorites = useMemo(() => favorites.filter(isWorldCode), [favorites]);
  // Cada estación internacional es una consulta aparte: solo se piden los
  // favoritos y las que están a la vista.
  const { flows: worldFlows, reload: reloadWorld } = useWorldFlows(
    useMemo(() => [...new Set([...foreignFavorites, ...visible])], [foreignFavorites, visible]),
  );
  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    setVisible(viewableItems.map((v) => v.item?.station?.code).filter((code) => code && isWorldCode(code)));
  }).current;
  // Guardia de generación: un load antiguo no debe pisar el resultado de uno
  // más nuevo (p. ej. pull-to-refresh mientras el de montaje sigue en vuelo).
  const loadGen = useRef(0);

  const load = useCallback(async () => {
    const gen = ++loadGen.current;
    void reloadWorld();
    try {
      const result = await fetchStationsWithLatest();
      if (gen !== loadGen.current) return;
      setError(false);
      setItems(result);
    } catch {
      if (gen === loadGen.current) setError(true);
    }
  }, [reloadWorld]);

  const now = useFlowClock(load);

  // Stale-while-revalidate: pintar al tiro el último tablero conocido
  // mientras llega el fresco.
  useEffect(() => {
    loadCachedStations().then((cached) => {
      if (cached) setItems((prev) => prev ?? cached);
    });
  }, []);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const searching = query.trim().length > 0;

  const filtered = useMemo(() => {
    if (!items) return [];
    const q = normalizeRiverName(query);
    if (!q) return items;
    return items.filter((it) =>
      [it.station.riverName, it.station.name, it.station.region].some((s) => normalizeRiverName(s).includes(q)),
    );
  }, [items, query]);

  // Buscar entre miles de ríos a cada tecla trabaría la escritura.
  const [worldQuery, setWorldQuery] = useState(query);
  useEffect(() => {
    const timer = setTimeout(() => setWorldQuery(query), 250);
    return () => clearTimeout(timer);
  }, [query]);
  const found = useMemo(
    () => (country || worldQuery.trim() ? searchWorld(worldQuery, WORLD_LIMIT, country ?? undefined) : []),
    [worldQuery, country],
  );
  const foundItems = useMemo(() => found.map((s) => ({
    country: s.country, item: worldFlows[s.code]?.item ?? buildCurrent(toFlowStation(s), []),
  })), [found, worldFlows]);

  // Favoritos arriba (los de Chile en orden de catálogo, norte→sur) y el resto
  // por región; después, los de otros países. Buscando no hay sección de
  // favoritos: los resultados van en su región.
  const sections = useMemo<BoardSection[]>(() => {
    const byCountry = new Map<string, StationCurrent[]>();
    for (const { country: code, item } of foundItems) byCountry.set(code, [...(byCountry.get(code) ?? []), item]);
    const abroad = Array.from(byCountry.entries()).map(([code, data]) => ({
      key: code, title: `${countryByCode[code]?.flag ?? ''} ${countryByCode[code]?.name ?? code}`, isFavorites: false, data,
    }));
    if (country) return abroad;
    const favSet = new Set(searching ? [] : favorites);
    const byRegion = new Map<string, StationCurrent[]>();
    const favItems: StationCurrent[] = [];
    for (const it of filtered) {
      if (favSet.has(it.station.code)) { favItems.push(it); continue; }
      const list = byRegion.get(it.station.region) ?? [];
      list.push(it);
      byRegion.set(it.station.region, list);
    }
    if (!searching) {
      for (const code of foreignFavorites) {
        const item = worldFlows[code]?.item ?? emptyCurrent(code);
        if (item) favItems.push(item);
      }
    }
    const regions = Array.from(byRegion.entries())
      .map(([title, data]) => ({ key: title, title, isFavorites: false, data }));
    return favItems.length > 0
      ? [{ key: '__favorites', title: t('flows.favorites'), isFavorites: true, data: favItems }, ...regions, ...abroad]
      : [...regions, ...abroad];
  }, [filtered, favorites, foreignFavorites, foundItems, country, searching, worldFlows, t]);
  const mapItems = useMemo(
    () => (country ? [] : filtered).concat(searching ? foundItems.map((f) => f.item) : []),
    [country, filtered, foundItems, searching],
  );
  const mapFocus = useMemo(() => (mode === 'map' && country ? regionOfCountry(country) : null), [mode, country]);

  const hasSample = useMemo(() => (items ?? []).some((i) => i.latest?.isSample), [items]);

  const openStation = useCallback(
    (code: string) => router.push({ pathname: '/flow-station', params: { station: code } } as any),
    [router],
  );

  // Sin el tablero de Chile igual se puede buscar en los demás países.
  const abroadOnly = country !== null || searching;
  if (items === null && !error && !abroadOnly) {
    return (
      <View style={styles.center}>
        <WaterfallLoader label={t('flows.loading')} />
      </View>
    );
  }

  if (error && items === null && !abroadOnly) {
    return (
      <View style={styles.center}>
        <Ionicons name="cloud-offline-outline" size={36} color={colors.textSecondary} />
        <Text style={styles.centerText}>{t('flows.error')}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={t('flows.retry')} onPress={load}
          style={({ pressed }) => [styles.retry, pressed && styles.pressed]}>
          <Ionicons name="refresh" size={18} color={colors.gaugeAccent} />
          <Text style={styles.retryText}>{t('flows.retry')}</Text>
        </Pressable>
      </View>
    );
  }

  // Entre una tecla y la siguiente aún no se sabe si habrá resultados.
  const typing = query !== worldQuery;
  const hasMapLocation = mode === 'map' && (!searching || typing || mapItems.some(({ station }) =>
    Number.isFinite(station.lat) && Number.isFinite(station.lng)));
  const missingLocations = mode === 'map' && mapItems.length > 0 && !hasMapLocation;
  const emptyState = (
    <View style={styles.center}>
      <Ionicons name={missingLocations ? 'map-outline' : searching ? 'search' : 'water-outline'} size={36} color={colors.textSecondary} />
      <Text style={styles.centerText}>
        {missingLocations ? t('flows.noMapLocations') : searching ? t('flows.noResults', { query: query.trim() }) : t('flows.empty')}
      </Text>
      {missingLocations && (
        <Pressable accessibilityRole="button" onPress={() => setMode('list')}
          style={({ pressed }) => [styles.retry, pressed && styles.pressed]}>
          <Text style={styles.retryText}>{t('flows.viewList')}</Text>
        </Pressable>
      )}
    </View>
  );

  const placeholder = country
    ? t('flows.searchIn', { country: countryByCode[country]?.name ?? country })
    : t('flows.searchPlaceholder');

  return (
    <View style={styles.root}>
      <View style={[styles.toolbar, stackedToolbar && styles.toolbarStack]}>
        <View style={[styles.searchBox, stackedToolbar && styles.searchBoxStack]}>
          <Ionicons name="search" size={19} color={colors.textSecondary} />
          <SearchInput
            style={styles.searchInput}
            defaultValue={initialQuery}
            onChangeText={setQuery}
            placeholder={placeholder}
            returnKeyType="search"
          />
        </View>
        <View style={styles.modes}>
          {(['list', 'map'] as const).map((view) => (
            <Pressable
              key={view}
              accessibilityRole="button"
              accessibilityLabel={t(view === 'list' ? 'flows.viewList' : 'flows.viewMap')}
              accessibilityState={{ selected: mode === view }}
              style={({ pressed }) => [styles.modeBtn, mode === view && styles.modeSelected, pressed && styles.pressed]}
              onPress={() => setMode(view)}
            >
              <Ionicons name={view === 'list' ? 'list' : 'map-outline'} size={20}
                color={mode === view ? colors.gaugeAccent : colors.textSecondary} />
            </Pressable>
          ))}
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        style={styles.countries} contentContainerStyle={styles.countriesContent}>
        {[null, ...WORLD_COUNTRIES].map((code) => {
          const { flag, name } = countryByCode[code ?? 'CL'];
          // Sin país elegido, buscar recorre todos: ahí no se marca Chile.
          const selected = country === code && (code !== null || !searching);
          return (
            <Pressable
              key={name}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => setCountry(code)}
              style={[styles.country, selected && styles.countrySelected]}
            >
              <Text style={styles.countryText}>{flag} {name}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {hasSample && !country && (
        <View style={styles.sampleBanner}>
          <Ionicons name="flask-outline" size={18} color={colors.textSecondary} />
          <Text style={styles.sampleText}>{t('flows.sampleBanner')}</Text>
        </View>
      )}
      {mode === 'map' ? (
        hasMapLocation ? (
          <FlowsMap items={mapItems} now={now} favorites={favorites} onOpen={openStation} explore={!searching} focus={searching ? null : mapFocus} />
        ) : emptyState
      ) : (
        <SectionList
          sections={sections}
          // Al informar qué está a la vista, la lista pasa aquí también los
          // encabezados, que son secciones y no estaciones.
          keyExtractor={(item) => item.station?.code ?? (item as unknown as BoardSection).key}
          contentContainerStyle={styles.list}
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.gaugeAccent} />}
          ListEmptyComponent={typing ? null : emptyState}
          ListFooterComponent={found.length === WORLD_LIMIT ? <Text style={styles.refine}>{t('flows.refine')}</Text> : null}
          onViewableItemsChanged={onViewable}
          viewabilityConfig={VIEWABILITY}
          renderSectionHeader={({ section }) => (
            <View style={styles.regionHeader}>
              {section.isFavorites && <Ionicons name="heart" size={14} color={colors.gaugeAccent} />}
              <Text accessibilityRole="header" style={styles.regionName}>{section.title}</Text>
            </View>
          )}
          renderItem={({ item }) => (
            <StationRow
              item={item}
              now={now}
              styles={styles}
              colors={colors}
              t={t}
              language={i18n.language}
              stacked={stackedRow}
              // La que aún no se ha consultado también está por cargar.
              loading={worldFlows[item.station.code]?.loading ?? isWorldCode(item.station.code)}
              favorite={isFavorite(item.station.code)}
              marked={alerts.some((a) => a.station === item.station.code)}
              onToggleFavorite={() => toggle(item.station.code)}
              onPress={() => openStation(item.station.code)}
            />
          )}
        />
      )}
    </View>
  );
}

function StationRow({ item, now, styles, colors, t, language, stacked, loading, favorite, marked, onToggleFavorite, onPress }: {
  item: StationCurrent;
  now: number;
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
  t: (k: any, o?: any) => string;
  language: string;
  stacked: boolean;
  loading: boolean;
  favorite: boolean;
  marked: boolean; // tiene un aviso de caudal
  onToggleFavorite: () => void;
  onPress: () => void;
}) {
  const { station, latest, dayAgo } = item;
  const stale = latest !== null && isFlowStale(latest.ts, now);
  const current = latest && !latest.isSample && !stale ? latest : null;
  const comparison = dayAgo && !dayAgo.isSample ? dayAgo : null;
  const level = current ? classifyFlow(station, current.flow) : null;
  const trend = current && comparison ? flowTrend(current.flow, comparison.flow) : null;
  const change = current && comparison ? changeLabel(t, current.flow, comparison.flow) : null;
  const sampleLabel = latest?.isSample ? t('flows.sampleReading') : null;
  const value = latest ? formatFlowValue(latest.flow, language) : null;
  const age = latest ? flowReadingLabel(t, latest.ts, now) : null;
  const levelLabel = level ? t(WATER_LEVEL_I18N[level]) : null;
  const spoken = [
    station.riverName, station.name, marked && t('alerts.marked'),
    value !== null ? t('flows.spokenDischarge', { value }) : t(loading ? 'flows.loading' : 'flows.noData'),
    sampleLabel, age, levelLabel, change,
  ].filter(Boolean).join('. ');

  return (
    <View style={styles.stationRow}>
      <Pressable
        accessibilityRole="button" accessibilityLabel={spoken} onPress={onPress}
        style={({ pressed }) => [styles.stationOpen, pressed && styles.pressed]}
      >
        <View style={[styles.identityLine, stacked && styles.identityStack]}>
          <View style={[styles.names, stacked && styles.namesStack]}>
            <Text style={styles.riverName}>
              {station.riverName}
              {marked && <>{' '}<Ionicons name="notifications" size={15} color={colors.gaugeAccent} /></>}
            </Text>
            <Text style={styles.stationName}>{station.name}</Text>
          </View>
          {value !== null ? (
            <Text style={[styles.value, !current && styles.valueOld]}>
              {value}<Text style={styles.unit}>{' m³/s'}</Text>
            </Text>
          ) : loading ? (
            <ActivityIndicator size="small" color={colors.gaugeAccent} />
          ) : (
            <Text style={styles.noData}>{t('flows.noData')}</Text>
          )}
        </View>
        {age && (
          <View style={styles.telemetry}>
            <View style={styles.meta}>
              {(levelLabel || change) && (
                <View style={styles.conditions}>
                  {level && (
                    <View style={styles.condition}>
                      <View style={[styles.dot, { backgroundColor: WATER_LEVEL_COLOR[level] }]} />
                      <Text style={styles.conditionText}>{levelLabel}</Text>
                    </View>
                  )}
                  {change && trend && (
                    <View style={styles.condition}>
                      <Ionicons name={TREND_ICON[trend]} size={15} color={colors.textSecondary} />
                      <Text style={styles.conditionText}>{change}</Text>
                    </View>
                  )}
                </View>
              )}
              <Text style={styles.age}>{sampleLabel ? `${sampleLabel} · ${age}` : age}</Text>
            </View>
            {current && item.series?.length >= 2 && (
              <FlowSparkline readings={item.series} color={colors.gaugeAccent} width={66} height={26} />
            )}
          </View>
        )}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: favorite }}
        accessibilityLabel={`${t(favorite ? 'flows.removeFavorite' : 'flows.addFavorite')}, ${station.riverName}, ${station.name}`}
        onPress={onToggleFavorite}
        style={({ pressed }) => [styles.favorite, pressed && styles.pressed]}
      >
        <Ionicons name={favorite ? 'heart' : 'heart-outline'} size={20} color={favorite ? colors.gaugeAccent : colors.textSecondary} />
      </Pressable>
    </View>
  );
}
