import React, { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../lib/themeContext';
import type { Colors } from '../constants/theme';
import { radius, spacing } from '../constants/theme';
import { countryByCode } from '../lib/countries';
import type { StationCurrent } from '../lib/flows';
import { formatFlowValue } from '../lib/formatFlow';
import {
  anotherLap, awaitFlow, changeRiver, fillFlow, isAppFlow, riverFromHistory, type FormLap, type FormRiver, type KnownRiver,
} from '../lib/logForm';
import { riverKey } from '../lib/riverNames';
import type { RiverRef } from '../lib/riverStation';
import { formatTime } from '../lib/stats';
import type { Day } from '../lib/types';
import { useRiverWater } from '../lib/useRiverWater';
import { WATER_LEVEL_I18N } from '../lib/water';
import LapEditor from './LapEditor';
import RiverPicker from './RiverPicker';

// Un río del formulario con sus bajadas. Solo la bajada activa se ve completa.
export default function RiverCard({
  river, date, days, known, dga, dgaFailed, reloadDga, editing, activeLap, onActivate, onChange, onRemove, onSearch,
}: {
  river: FormRiver;
  date: string;
  days: Day[];
  known: KnownRiver[];
  dga: StationCurrent[] | null;
  dgaFailed: boolean;
  reloadDga: () => void;
  editing: boolean;
  activeLap: string | null;
  onActivate: (uid: string | null) => void;
  onChange: (update: (river: FormRiver) => FormRiver) => void;
  onRemove?: () => void;
  onSearch: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [picking, setPicking] = useState(false);
  const named = river.name.trim().length > 0;
  const open = river.laps.some((l) => l.uid === activeLap);

  // Al editar no se escribe nada solo, salvo el caudal que quedó pendiente. El
  // dato se pide recién al abrir.
  const water = useRiverWater({ river, date, days, dga, dgaFailed, reloadDga, enabled: named && (!editing || open) });
  const { settled, key, found, levelOf } = water;
  const unanswered = water.status === 'loading' || water.status === 'error';
  useEffect(() => {
    if (!named) return;
    onChange((r) => {
      const laps = r.laps.map((l) => (editing && !isAppFlow(l) ? l
        : awaitFlow(settled ? fillFlow(l, key, found, levelOf) : l, unanswered)));
      return laps.some((l, i) => l !== r.laps[i]) ? { ...r, laps } : r;
    });
  }, [editing, named, settled, key, found, levelOf, unanswered, onChange]);

  const lastLap = useMemo(
    () => (editing ? undefined : known.find((k) => k.key === riverKey(river.name, river.country))?.lastLap),
    [editing, known, river.name, river.country],
  );

  const pick = (picked: RiverRef) => {
    const { name, country, station } = riverFromHistory(picked, known);
    onChange((r) => (editing ? { ...r, name, country, station } : changeRiver(r, riverFromHistory(picked, known))));
    onActivate(river.laps[0].uid);
    setPicking(false);
  };

  if (!named || picking) {
    return (
      <View style={styles.card}>
        <RiverPicker known={known} dga={dga} onPick={pick} onCancel={named ? () => setPicking(false) : onRemove} onSearch={onSearch} />
      </View>
    );
  }

  const changeLap = (uid: string) => (update: (lap: FormLap) => FormLap) =>
    onChange((r) => ({ ...r, laps: r.laps.map((l) => (l.uid === uid ? update(l) : l)) }));

  const addLap = () => {
    const lap = anotherLap(river.laps[river.laps.length - 1]);
    onChange((r) => ({ ...r, laps: [...r.laps, lap] }));
    onActivate(lap.uid);
  };

  const removeLap = (uid: string) => {
    const at = river.laps.findIndex((l) => l.uid === uid);
    const laps = river.laps.filter((l) => l.uid !== uid);
    onChange((r) => ({ ...r, laps: r.laps.filter((l) => l.uid !== uid) }));
    if (uid === activeLap) onActivate(laps[Math.min(at, laps.length - 1)].uid);
  };

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityHint={t('add.changeRiver')} onPress={() => setPicking(true)}
          style={({ pressed }) => [styles.titleRow, pressed && styles.pressed]}>
          <Text style={styles.flag}>{countryByCode[river.country]?.flag ?? '🏞️'}</Text>
          <Text style={styles.title} numberOfLines={2}>{river.name}</Text>
          <Ionicons name="chevron-down" size={18} color={colors.textSecondary} />
        </Pressable>
        {onRemove && (
          <Pressable accessibilityRole="button" accessibilityLabel={t('add.removeRiver')} onPress={onRemove} hitSlop={10}>
            <Ionicons name="close" size={22} color={colors.textSecondary} />
          </Pressable>
        )}
      </View>

      {river.laps.map((lap, i) => {
        const title = t('add.run', { n: i + 1 });
        const remove = river.laps.length > 1 && (
          <Pressable accessibilityRole="button" accessibilityLabel={t('add.removeRun', { n: i + 1 })} onPress={() => removeLap(lap.uid)} hitSlop={10}>
            <Ionicons name="trash-outline" size={19} color={colors.textSecondary} />
          </Pressable>
        );
        if (lap.uid !== activeLap) {
          return (
            <View key={lap.uid} style={styles.lapRow}>
              <Pressable accessibilityRole="button" onPress={() => onActivate(lap.uid)} style={({ pressed }) => [styles.lapOpen, pressed && styles.pressed]}>
                <Text style={styles.lapTitle}>{title}</Text>
                <Text style={styles.lapSummary} numberOfLines={1}>{lapSummary(lap, t, i18n.language)}</Text>
              </Pressable>
              {remove}
            </View>
          );
        }
        return (
          <View key={lap.uid} style={styles.lap}>
            {river.laps.length > 1 && <View style={styles.lapHeader}><Text style={styles.lapTitle}>{title}</Text>{remove}</View>}
            <LapEditor
              key={`${lap.uid}|${river.name}`}
              lap={lap}
              river={river}
              water={water}
              days={days}
              lastLap={lastLap}
              date={date}
              editing={editing}
              change={changeLap(lap.uid)}
              onRiver={(partial) => onChange((r) => ({ ...r, ...partial }))}
            />
          </View>
        );
      })}

      <Pressable accessibilityRole="button" onPress={addLap} style={({ pressed }) => [styles.add, pressed && styles.pressed]}>
        <Ionicons name="add" size={18} color={colors.primary} />
        <Text style={styles.addText}>{t('add.addRun')}</Text>
      </Pressable>
    </View>
  );
}

function lapSummary(lap: FormLap, t: (key: any, options?: any) => string, language: string): string {
  const minutes = lap.hours * 60 + lap.minutes;
  return [
    lap.flow ? `${formatFlowValue(lap.flow, language)} m³/s` : lap.waterLevel && t(WATER_LEVEL_I18N[lap.waterLevel]),
    minutes > 0 && formatTime(minutes),
    lap.stars > 0 && '★'.repeat(lap.stars),
  ].filter(Boolean).join(' · ');
}

function makeStyles(c: Colors) {
  return StyleSheet.create({
    card: {
      gap: 12, padding: spacing.md, borderRadius: radius.lg, backgroundColor: c.cardBg,
      borderWidth: StyleSheet.hairlineWidth, borderColor: c.border,
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    titleRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 },
    pressed: { opacity: 0.6 },
    flag: { fontSize: 24 },
    title: { flexShrink: 1, fontFamily: Platform.select({ ios: 'Georgia', default: 'serif' }), fontSize: 26, color: c.textPrimary },
    lap: { gap: 10 },
    lapHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    lapRow: {
      flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 12,
      borderRadius: radius.sm, backgroundColor: c.bg,
    },
    lapOpen: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
    lapTitle: { fontSize: 15, fontWeight: '700', color: c.textPrimary },
    lapSummary: { flex: 1, fontSize: 14, color: c.textSecondary },
    add: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, minHeight: 36 },
    addText: { fontSize: 15, fontWeight: '600', color: c.primary },
  });
}
