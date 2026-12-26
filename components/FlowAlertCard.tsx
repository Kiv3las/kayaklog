import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import Animated, { FadeIn } from 'react-native-reanimated';
import { radius, spacing, type Colors } from '../constants/theme';
import { isMet, removeAlert, saveAlert, suggestLevel, useFlowAlerts, type FlowAlert } from '../lib/flowAlerts';
import { classifyFlow, type FlowStation } from '../lib/flows';
import { formatFlowValue } from '../lib/formatFlow';
import { flowScale, flowStops, tankFill } from '../lib/logForm';
import { openPrivacy } from '../lib/privacy';
import { useTheme } from '../lib/themeContext';
import { WATER_LEVEL_COLOR, WATER_LEVEL_I18N } from '../lib/water';
import Chip from './Chip';
import FlowSlider from './FlowSlider';
import NumberField from './NumberField';
import Segmented from './Segmented';
import WaterTank from './WaterTank';

const TANK_HEIGHT = 116;

// Marcar un río: eliges un nivel y te llega una notificación cuando el río llega
// ahí. Cerrada muestra el aviso puesto; abierta, el estanque para elegirlo.
export default function FlowAlertCard({ station, now, best, known, onOpen }: {
  station: FlowStation;
  now: number | null;     // caudal vigente
  best: number | null;    // caudal de tu bajada mejor evaluada aquí
  known: number[];        // otros caudales del río, para la escala
  onOpen: () => void;     // ya abierta: la pantalla la deja a la vista
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { alerts, unsent, registered, allowed, syncing } = useFlowAlerts();
  const alert = alerts.find((a) => a.station === station.code);
  const [editing, setEditing] = useState(false);
  const value = (n: number) => formatFlowValue(n, i18n.language);

  if (editing) {
    return <AlertEditor {...{ station, now, best, known, alert, onOpen }} onClose={() => setEditing(false)} />;
  }
  if (!alert) {
    return (
      <Pressable accessibilityRole="button" onPress={() => setEditing(true)}
        style={({ pressed }) => [styles.add, pressed && styles.pressed]}>
        <Ionicons name="notifications-outline" size={20} color={colors.gaugeAccent} />
        <Text style={styles.addText}>{t('alerts.add')}</Text>
      </Pressable>
    );
  }
  const waiting = !syncing && (unsent.includes(station.code) || !registered);
  return (
    <View style={[styles.card, styles.set]}>
      <Pressable accessibilityRole="button" onPress={() => setEditing(true)}
        style={({ pressed }) => [styles.summary, pressed && styles.pressed]}>
        <Ionicons name="notifications" size={20} color={colors.gaugeAccent} />
        <Text style={styles.summaryText}>{t(alert.direction === 'up' ? 'alerts.setUp' : 'alerts.setDown', { flow: value(alert.flow) })}</Text>
        <Text style={styles.link}>{t('alerts.edit')}</Text>
      </Pressable>
      {!allowed ? (
        <Pressable accessibilityRole="button" onPress={() => { void Linking.openSettings(); }}
          style={({ pressed }) => [styles.note, pressed && styles.pressed]}>
          <Text style={styles.noteText}>{t('alerts.off')} <Text style={styles.link}>{t('alerts.turnOn')}</Text></Text>
        </Pressable>
      ) : waiting && <Text style={[styles.note, styles.noteText]}>{t('alerts.waiting')}</Text>}
    </View>
  );
}

function AlertEditor({ station, now, best, known, alert, onOpen, onClose }: {
  station: FlowStation;
  now: number | null;
  best: number | null;
  known: number[];
  alert: FlowAlert | undefined;
  onOpen: () => void;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const value = (n: number) => formatFlowValue(n, i18n.language);
  useEffect(() => { onOpen(); }, []); // solo al aparecer

  const [flow, setFlow] = useState(() => alert?.flow ?? suggestLevel(station, now));
  const [sliding, setSliding] = useState<number | null>(null); // valor bajo el dedo
  const shown = sliding ?? flow;
  // Mientras no lo elijas tú, el sentido sale de si el nivel está sobre o bajo el
  // caudal de ahora.
  const [chosen, setChosen] = useState(alert?.direction);
  const direction = chosen ?? (now !== null && shown !== undefined && shown <= now ? 'down' : 'up');

  // El doble de lo que lleva ahora, para poder apuntar a una crecida. Solo se
  // agranda, o el control saltaría al soltarlo.
  const base = flowScale([now && now * 2, best, alert?.flow, ...known], station.thrCrecida);
  const [max, setMax] = useState(base);
  const needed = Math.max(base, flow && flow > max ? flowScale([flow]) : 0);
  if (needed > max) setMax(needed);
  const stops = useMemo(() => flowStops(max, station), [max, station]);

  const slide = useCallback((next: number) => setSliding(next), []);
  const endSlide = useCallback((next: number) => { setSliding(null); setFlow(next || undefined); }, []);

  const marks = (['medio', 'alto', 'crecida'] as const).flatMap((level) => {
    const mark = { medio: station.thrMedio, alto: station.thrAlto, crecida: station.thrCrecida }[level];
    return mark === null ? [] : [{ level, flow: mark }];
  });
  const level = shown ? classifyFlow(station, shown) : null;
  const nowFill = tankFill(now ?? undefined, undefined, stops);
  const met = now !== null && !!shown && isMet({ direction, flow: shown }, now);

  const save = () => {
    if (!flow) return;
    onClose();
    if (alert?.flow === flow && alert.direction === direction) return;
    void saveAlert({
      station: station.code, river: station.riverName, direction, flow, metAt: met ? new Date().toISOString() : null,
    });
  };

  return (
    <Animated.View entering={FadeIn.duration(220)} style={[styles.card, styles.editor]}>
      <Text accessibilityRole="header" style={styles.title}>{t('alerts.title')}</Text>
      <Segmented
        options={[{ value: 'up', label: t('alerts.up') }, { value: 'down', label: t('alerts.down') }]}
        value={direction}
        onChange={setChosen}
        tint={colors.gaugeAccent}
      />
      <WaterTank fill={tankFill(shown, undefined, stops)} height={TANK_HEIGHT} follow={sliding !== null} style={styles.tank}>
        {now !== null && (
          // Cerca del fondo el texto va sobre la línea, o quedaría fuera del estanque.
          <View pointerEvents="none" style={[styles.now, nowFill < 0.5
            ? { bottom: nowFill * TANK_HEIGHT, flexDirection: 'column-reverse' }
            : { top: (1 - nowFill) * TANK_HEIGHT }]}
          >
            <View style={styles.nowLine} />
            <Text style={styles.nowText}>{t('alerts.now', { flow: value(now) })}</Text>
          </View>
        )}
        <View style={styles.number}>
          <NumberField
            value={shown}
            onChange={(next) => { setMax(base); setFlow(next || undefined); }}
            label={t('alerts.field')}
            max={100_000}
            decimals
            inline
            placeholder="–"
            style={styles.flow}
          />
          <Text style={styles.unit}>m³/s</Text>
        </View>
      </WaterTank>
      <FlowSlider
        value={shown ?? 0}
        stops={stops}
        color={level ? WATER_LEVEL_COLOR[level] : colors.primary}
        label={t('alerts.field')}
        spoken={shown ? t('flows.spokenDischarge', { value: value(shown) }) : t('flows.noData')}
        onSlide={slide}
        onEnd={endSlide}
      />
      {(marks.length > 0 || best !== null) && (
        <View style={styles.marks}>
          {marks.map((mark) => (
            <Chip
              key={mark.level}
              label={`${t(WATER_LEVEL_I18N[mark.level] as any)} · ${value(mark.flow)}`}
              selected={shown === mark.flow}
              tint={WATER_LEVEL_COLOR[mark.level]}
              onPress={() => setFlow(mark.flow)}
            />
          ))}
          {best !== null && (
            <Chip icon="star" label={t('alerts.best', { flow: value(best) })} selected={shown === best} onPress={() => setFlow(best)} />
          )}
        </View>
      )}
      <Text style={styles.hint}>{t(met ? 'alerts.met' : 'alerts.hint')}</Text>
      {!alert && (
        <Pressable accessibilityRole="link" onPress={openPrivacy} style={({ pressed }) => [styles.kept, pressed && styles.pressed]}>
          <Text style={styles.noteText}>{t('alerts.kept')} <Text style={styles.link}>{t('settings.privacy')}</Text></Text>
        </Pressable>
      )}
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !flow }} disabled={!flow} onPress={save}
        style={({ pressed }) => [styles.save, !flow && styles.disabled, pressed && styles.pressed]}>
        <Text style={styles.saveText}>{t('alerts.save')}</Text>
      </Pressable>
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={onClose} style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
          <Text style={styles.actionText}>{t('add.cancel')}</Text>
        </Pressable>
        {alert && (
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => { onClose(); void removeAlert(station.code); }}
            style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
            <Text style={[styles.actionText, { color: colors.danger }]}>{t('alerts.remove')}</Text>
          </Pressable>
        )}
      </View>
    </Animated.View>
  );
}

function makeStyles(c: Colors) {
  return StyleSheet.create({
    pressed: { opacity: 0.6 },
    disabled: { opacity: 0.4 },
    add: {
      minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
      borderWidth: 1.5, borderColor: c.gaugeAccent, borderRadius: radius.md, marginBottom: spacing.lg, paddingHorizontal: spacing.md,
    },
    addText: { flexShrink: 1, fontSize: 16, fontWeight: '700', color: c.gaugeAccent },
    card: {
      backgroundColor: c.cardBg, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, marginBottom: spacing.lg,
    },
    set: { paddingHorizontal: spacing.md },
    summary: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
    summaryText: { flex: 1, fontSize: 15, fontWeight: '600', color: c.textPrimary },
    link: { fontSize: 14, fontWeight: '700', color: c.gaugeAccent },
    note: { paddingBottom: 12 },
    noteText: { fontSize: 14, lineHeight: 19, color: c.textSecondary },
    editor: { padding: spacing.md, gap: spacing.sm },
    title: { fontSize: 17, fontWeight: '700', color: c.textPrimary },
    tank: { borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, backgroundColor: c.bg },
    number: { position: 'absolute', left: 14, top: 12, flexDirection: 'row', alignItems: 'baseline', gap: 6 },
    flow: { fontSize: 34, fontWeight: '700', fontVariant: ['tabular-nums'], minWidth: 44, paddingVertical: 0 },
    unit: { fontSize: 17, fontWeight: '600', color: c.textPrimary },
    now: { position: 'absolute', left: '60%', right: 0, alignItems: 'flex-end' }, // deja libre el número
    nowLine: { alignSelf: 'stretch', height: 2, backgroundColor: c.gaugeAccent },
    nowText: { marginRight: 10, marginVertical: 2, fontSize: 13, fontWeight: '600', color: c.textPrimary },
    marks: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    hint: { fontSize: 14, lineHeight: 19, color: c.textSecondary },
    kept: { marginBottom: spacing.xs },
    save: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, backgroundColor: c.gaugeAccent },
    saveText: { fontSize: 16, fontWeight: '700', color: c.cardBg },
    actions: { flexDirection: 'row', justifyContent: 'space-between' },
    action: { minHeight: 40, justifyContent: 'center' },
    actionText: { fontSize: 15, fontWeight: '600', color: c.textSecondary },
  });
}
