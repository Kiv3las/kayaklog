import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import MapView, { Marker, type Region } from 'react-native-maps';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../lib/themeContext';
import type { Colors } from '../constants/theme';
import { WATER_LEVEL_COLOR, WATER_LEVEL_I18N } from '../lib/water';
import { StationCurrent, buildCurrent, classifyFlow } from '../lib/flows';
import { stationsInRegion, toFlowStation } from '../lib/world/catalog';
import { useWorldFlows } from '../lib/useWorldFlows';
import { isWorldCode } from '../lib/worldFlows';
import { formatFlowValue } from '../lib/formatFlow';
import { flowReadingLabel, isFlowStale, timeAgoLabel } from '../lib/flowFreshness';

// Con pocas estaciones a la vista se muestra el caudal de cada una (es una
// consulta por estación); de más lejos, solo dónde hay.
const VALUES_AT_ONCE = 14;

const CHILE: Region = { latitude: -40, longitude: -71.8, latitudeDelta: 18, longitudeDelta: 10 };

function makeStyles(c: Colors) {
  return StyleSheet.create({
    map: { flex: 1 },
    pin: {
      minWidth: 34, paddingHorizontal: 6, paddingVertical: 3,
      borderRadius: 12, alignItems: 'center',
      borderWidth: 2, borderColor: '#ffffff',
      shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.25, shadowRadius: 2,
    },
    pinRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
    pinDot: { width: 7, height: 7, borderRadius: 4 },
    pinText: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'], color: c.gaugePanelText },
    pinAge: { fontSize: 11, color: c.gaugePanelMuted },
    dot: { width: 14, height: 14, borderRadius: 7, backgroundColor: c.gaugePanel, borderWidth: 2, borderColor: '#ffffff' },
  });
}

// Mapa del tablero: una píldora por estación con el caudal actual, del color
// de su nivel. Tocar la píldora abre el globo nativo (río + caudal + estación)
// y tocar el globo abre el detalle. Con `explore`, al mover el mapa aparecen
// además las estaciones de otros países que haya en esa zona.
export default function FlowsMap({ items, now, favorites, onOpen, explore, focus }: {
  items: StationCurrent[];
  now: number;
  favorites: string[];
  onOpen: (code: string) => void;
  explore: boolean;
  focus: Region | null;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const mapRef = useRef<MapView>(null);
  const [ready, setReady] = useState(false);
  const [start] = useState(focus ?? CHILE);
  const [region, setRegion] = useState<Region | null>(focus);
  const around = useMemo(() => (explore && region ? stationsInRegion(region) : []), [explore, region]);
  const { flows } = useWorldFlows(
    useMemo(() => (around.length <= VALUES_AT_ONCE ? around.map((s) => s.code) : []), [around]),
  );
  const aroundItems = around.map((s) => flows[s.code]?.item ?? buildCurrent(toFlowStation(s), []));

  const located = useMemo(
    () => items.filter((i) => i.station.lat !== null && i.station.lng !== null),
    [items],
  );
  const places = located.map((i) => i.station.code).join('|');

  // Encuadrar todas las estaciones visibles (Chile es largo: un zoom fijo
  // deja medio país fuera). Se re-encuadra cuando el buscador filtra.
  // Que llegue el caudal de una estación no mueve el mapa: solo cambiar cuáles
  // se muestran.
  const fit = useCallback(() => {
    if (focus) {
      // Recién abierto, el mapa no avisa de los movimientos que le pide la app.
      setRegion(focus);
      mapRef.current?.animateToRegion(focus, 400);
      return;
    }
    if (located.length === 0) return;
    mapRef.current?.fitToCoordinates(
      located.map((i) => ({ latitude: i.station.lat as number, longitude: i.station.lng as number })),
      { edgePadding: { top: 60, right: 50, bottom: 60, left: 50 }, animated: true },
    );
  }, [places, focus]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (ready) fit(); }, [ready, fit]);

  return (
    <MapView
      ref={mapRef}
      style={styles.map}
      onMapReady={() => setReady(true)}
      onRegionChangeComplete={explore ? setRegion : undefined}
      initialRegion={start}
    >
      {[...located, ...aroundItems].map((item) => {
        const { station, latest } = item;
        const stale = latest !== null && isFlowStale(latest.ts, now);
        const level = latest && !latest.isSample && !stale ? classifyFlow(station, latest.flow) : null;
        const value = latest ? formatFlowValue(latest.flow, i18n.language) : null;
        const flowText = value !== null ? `${value} m³/s` : t('flows.noData');
        const levelText = level ? ` · ${t(WATER_LEVEL_I18N[level] as any)}` : '';
        const readingText = latest ? ` · ${flowReadingLabel(t, latest.ts, now)}` : '';
        const sampleText = latest?.isSample ? ` · ${t('flows.sampleReading')}` : '';
        const favorite = favorites.includes(station.code);
        const coordinate = { latitude: station.lat as number, longitude: station.lng as number };
        if (!latest && isWorldCode(station.code)) {
          return (
            <Marker key={`${station.code}·`} coordinate={coordinate} title={station.riverName} description={station.name}
              anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false} onCalloutPress={() => onOpen(station.code)}>
              <View style={styles.dot} />
            </Marker>
          );
        }
        return (
          <Marker
            key={station.code}
            coordinate={coordinate}
            title={station.riverName}
            description={`${flowText}${levelText}${readingText}${sampleText} · ${station.name}`}
            onCalloutPress={() => onOpen(station.code)}
          >
            <View style={[styles.pin, { backgroundColor: stale || !latest ? '#39494B' : colors.gaugePanel }]}>
              <View style={styles.pinRow}>
                {favorite && <Text style={styles.pinAge}>♥</Text>}
                {level && <View style={[styles.pinDot, { backgroundColor: WATER_LEVEL_COLOR[level] }]} />}
                <Text style={styles.pinText}>{value ?? '–'}</Text>
              </View>
              {stale && latest && <Text style={styles.pinAge}>{timeAgoLabel(t, latest.ts, now)}</Text>}
            </View>
          </Marker>
        );
      })}
    </MapView>
  );
}
