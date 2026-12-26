import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../lib/themeContext';
import type { Colors } from '../constants/theme';
import { radius, spacing } from '../constants/theme';
import { todayISO } from '../lib/dates';
import { formatFlowValue, toCfs } from '../lib/formatFlow';
import {
  fillFlow, flowScale, flowStops, forgetFlow, tankFill, withFlow, withLevel, type FormLap,
} from '../lib/logForm';
import { WATER_LEVELS, WATER_LEVEL_COLOR, WATER_LEVEL_I18N } from '../lib/water';
import type { RiverWater } from '../lib/useRiverWater';
import Chip from './Chip';
import FlowSlider from './FlowSlider';
import NumberField from './NumberField';
import WaterTank from './WaterTank';

const TANK_HEIGHT = 124;

// El agua de una bajada: el dato de la estación si lo hay, y tres formas de
// corregirlo (escribir el número, deslizar o elegir el nivel a ojo).
export default function FlowField({ lap, water, date, editing, change, onStation }: {
  lap: FormLap;
  water: RiverWater;
  date: string;
  editing: boolean;
  change: (update: (lap: FormLap) => FormLap) => void;
  onStation: (code: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { levelOf, found, key, source } = water;

  // Valor bajo el dedo mientras arrastras; se guarda recién al soltar.
  const [sliding, setSliding] = useState<number | null>(null);
  const view = sliding === null ? lap : withFlow(lap, sliding, levelOf);
  const value = (n: number) => formatFlowValue(n, i18n.language);

  // El tope solo crece al deslizar, o el control saltaría al soltarlo; al escribir
  // se calcula de nuevo, para que un dedazo no deje la escala enorme.
  const [max, setMax] = useState(0);
  const needed = Math.max(water.scale ?? 0, lap.flow && lap.flow > max ? flowScale([lap.flow]) : 0);
  if (needed > max) setMax(needed);
  const stops = useMemo(() => flowStops(max || 1, water.station), [max, water.station]);

  const slide = useCallback((flow: number) => setSliding(flow), []);
  const endSlide = useCallback((flow: number) => {
    setSliding(null);
    change((l) => withFlow(l, flow || undefined, levelOf));
  }, [change, levelOf]);

  const measured = view.flow !== undefined && (view.flowFrom === key || view.flow === found);
  // Una lectura más nueva del mismo día no se ofrece: la que hay también es buena.
  const offer = measured || sliding !== null ? null : found;
  const note = measured
    ? t(date === todayISO() ? 'add.flowToday' : 'add.flowThatDay', { source })
    : view.flow ? (found !== null && !editing ? t('add.flowAdjusted') : '')
    : water.status === 'loading' ? t('add.flowLoading')
    : water.status === 'error' ? t(view.flowPending ? 'add.flowLater' : 'add.flowError')
    : water.status === 'empty' ? t('add.flowEmpty', { source })
    : water.status === 'none' && water.choices.length === 0 ? t('add.flowNone') : '';
  const cfs = view.flow && water.code?.startsWith('usgs:') ? `${value(toCfs(view.flow))} cfs` : '';
  const action = water.status === 'error' && !view.flow
    ? { label: t('flows.retry'), icon: 'refresh' as const, run: water.retry }
    : offer !== null
      ? {
        label: t(view.flow && !editing ? 'add.flowBack' : 'add.flowUse', { flow: value(offer) }),
        icon: 'arrow-undo' as const,
        run: () => change((l) => fillFlow(forgetFlow(l), key, offer, levelOf)),
      }
      : null;

  return (
    <View style={styles.root}>
      {water.status === 'none' && water.choices.length > 0 && (
        <>
          <Text style={styles.prompt}>{t('add.flowPick')}</Text>
          <StationChips water={water} inset={spacing.md} onStation={onStation} />
        </>
      )}

      <WaterTank fill={tankFill(view.flow, view.waterLevel, stops)} height={TANK_HEIGHT} follow={sliding !== null} style={styles.tank}>
        <View style={styles.tankText}>
          <View style={styles.number}>
            <NumberField
              value={view.flow}
              onChange={(flow) => {
                setMax(water.scale ?? 0);
                change((l) => withFlow(l, flow || undefined, levelOf));
              }}
              label={t('add.flowField')}
              max={100_000}
              decimals
              inline
              placeholder="–"
              style={styles.flow}
            />
            <Text style={styles.unit}>m³/s</Text>
          </View>
          {(note || cfs) && <Text style={styles.note} numberOfLines={2}>{[note, cfs].filter(Boolean).join(' · ')}</Text>}
          {water.station && <Text style={styles.station} numberOfLines={1}>{water.station.name}</Text>}
        </View>
        {action && (
          <Pressable accessibilityRole="button" hitSlop={6} onPress={action.run}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
            <Ionicons name={action.icon} size={15} color={colors.primary} />
            <Text style={styles.actionText}>{action.label}</Text>
          </Pressable>
        )}
      </WaterTank>

      {max > 0 && (
        <FlowSlider
          value={view.flow ?? 0}
          stops={stops}
          color={view.waterLevel ? WATER_LEVEL_COLOR[view.waterLevel] : colors.primary}
          label={t('add.flowField')}
          spoken={view.flow ? t('flows.spokenDischarge', { value: value(view.flow) }) : t('flows.noData')}
          onSlide={slide}
          onEnd={endSlide}
        />
      )}

      <View style={styles.levels}>
        {WATER_LEVELS.map((level) => (
          <Chip
            key={level}
            label={t(WATER_LEVEL_I18N[level] as any)}
            selected={view.waterLevel === level}
            tint={WATER_LEVEL_COLOR[level]}
            onPress={() => change((l) => withLevel(l, level))}
            style={styles.level}
          />
        ))}
      </View>
    </View>
  );
}

// La fila llega hasta los bordes de su caja (`inset` es el margen interior de
// esa caja), para que se note que se desliza.
export function StationChips({ water, inset, onStation }: {
  water: RiverWater;
  inset: number;
  onStation: (code: string) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
      style={{ flexGrow: 0, marginHorizontal: -inset }} contentContainerStyle={{ gap: 6, paddingHorizontal: inset }}>
      {water.choices.map(({ code, place }) => (
        <Chip key={code} label={place} selected={code === water.code} onPress={() => onStation(code)} style={{ maxWidth: 230 }} />
      ))}
    </ScrollView>
  );
}

function makeStyles(c: Colors) {
  return StyleSheet.create({
    root: { gap: spacing.sm },
    tank: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, backgroundColor: c.bg },
    tankText: { flex: 1, paddingHorizontal: 14, paddingTop: 10 },
    number: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
    flow: { fontSize: 34, fontWeight: '700', fontVariant: ['tabular-nums'], minWidth: 44, paddingVertical: 0 },
    unit: { fontSize: 17, fontWeight: '600', color: c.textPrimary },
    note: { fontSize: 14, color: c.textPrimary, marginTop: 2 },
    station: { fontSize: 13, color: c.textSecondary, marginTop: 2 },
    action: {
      position: 'absolute', right: 10, top: 10, minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 5,
      paddingHorizontal: 11, borderRadius: 17, backgroundColor: c.cardBg,
      borderWidth: StyleSheet.hairlineWidth, borderColor: c.border,
    },
    actionText: { fontSize: 14, fontWeight: '600', color: c.primary },
    pressed: { opacity: 0.6 },
    levels: { flexDirection: 'row', gap: 6 },
    level: { flex: 1, paddingHorizontal: 4 },
    prompt: { fontSize: 15, fontWeight: '600', color: c.textPrimary },
  });
}
