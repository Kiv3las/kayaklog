import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../lib/themeContext';
import type { Colors } from '../constants/theme';
import { radius, spacing } from '../constants/theme';
import { formatFlowValue } from '../lib/formatFlow';
import { haversineKm } from '../lib/geo';
import {
  cleanTime, customSections, isPresetActive, sameSetup, stepTime, togglePreset, withPins, withSection,
  type FormLap, type FormRiver,
} from '../lib/logForm';
import { isPresetCombo, sectionParts } from '../lib/sections';
import type { Day, Difficulty, Lap, SectionLoc } from '../lib/types';
import type { RiverWater } from '../lib/useRiverWater';
import Chip from './Chip';
import CountryPicker from './CountryPicker';
import FlowField, { StationChips } from './FlowField';
import MapPicker from './MapPicker';
import NumberField from './NumberField';
import StarRating from './StarRating';

const DIFFICULTY_COLOR: Record<Difficulty, string> = {
  I: '#30d158', II: '#34c759', III: '#ffd60a', IV: '#ff9f0a', V: '#ff453a', VI: '#bf5af2',
};
const DIFFICULTIES = Object.keys(DIFFICULTY_COLOR) as Difficulty[];

const PANEL_PADDING = 12;

const PRESETS = ['Alto', 'Medio', 'Bajo', 'Todo'];
const SECTION_I18N: Record<string, string> = {
  Alto: 'add.sectionAlto', Medio: 'add.sectionMedio', Bajo: 'add.sectionBajo', Todo: 'add.sectionTodo',
};

type Translate = (key: any, options?: any) => string;

const partLabel = (part: string, t: Translate) => (SECTION_I18N[part] ? t(SECTION_I18N[part]) : part);

// "Alto, clase IV, 5,2 km"
function setupLabel(lap: Lap, t: Translate, language: string): string {
  const section = isPresetActive(lap.section, 'Todo')
    ? t('add.sectionTodo')
    : sectionParts(lap.section).map((p) => partLabel(p, t)).join(' + ');
  return [
    section,
    t('add.setupClass', { level: lap.difficulty ?? 'III' }),
    lap.km > 0 && `${formatFlowValue(lap.km, language)} km`,
  ].filter(Boolean).join(', ');
}

// Una bajada: el tramo ya viene lleno con el de la última vez, así que lo que
// se toca cada vez (agua, tiempo, estrellas) queda a la vista.
export default function LapEditor({ lap, river, water, days, lastLap, date, editing, change, onRiver }: {
  lap: FormLap;
  river: FormRiver;
  water: RiverWater;
  days: Day[];
  lastLap?: Lap;
  date: string;
  editing: boolean;
  change: (update: (lap: FormLap) => FormLap) => void;
  onRiver: (partial: Partial<FormRiver>) => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  // La primera bajada de un río nuevo no tiene de dónde copiar: el tramo parte
  // abierto. La segunda ya copió el de la primera.
  const [open, setOpen] = useState(!editing && !lastLap && river.laps.length === 1);
  // Nombre de tramo a medio escribir: "Alto Puesco" pasa por "Alto", que es un
  // tramo de los botones.
  const [typing, setTyping] = useState<string | null>(null);
  // Parte del tramo que se está marcando en el mapa; null es la bajada entera.
  const [pinning, setPinning] = useState<string | null | undefined>(undefined);

  const custom = useMemo(() => customSections(days, river.name), [days, river.name]);
  const setSection = (section: string) => change((l) => withSection(l, section, days, river.name));
  const setup = setupLabel(lap, t, i18n.language);
  const parts = sectionParts(lap.section);
  const pinsOf = (part: string | null): SectionLoc => (part === null
    ? { start: lap.startLocation, end: lap.endLocation }
    : lap.sectionLocations?.[part] ?? {});

  const confirmPins = (pins: SectionLoc) => {
    change((l) => (pinning == null
      ? {
        ...l, startLocation: pins.start, endLocation: pins.end,
        ...(pins.start && pins.end ? { km: Math.round(haversineKm(pins.start, pins.end) * 10) / 10 } : {}),
      }
      : withPins(l, pinning, pins)));
    setPinning(undefined);
  };

  return (
    <View style={styles.root}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.setup}>
        <Ionicons name={open ? 'options-outline' : 'time-outline'} size={17} color={colors.textSecondary} />
        <Text style={styles.setupText}>
          {!editing && lastLap && sameSetup(lap, lastLap)
            ? t('add.likeLast', { setup })
            : setup.charAt(0).toUpperCase() + setup.slice(1)}
        </Text>
        <Text style={styles.link}>{t(open ? 'add.done' : 'add.change')}</Text>
      </Pressable>

      {open && (
        <View style={styles.panel}>
          <Text style={styles.label}>{t('add.section')}</Text>
          <View style={styles.wrap}>
            {PRESETS.map((preset) => (
              <Chip key={preset} label={partLabel(preset, t)} selected={isPresetActive(lap.section, preset)}
                onPress={() => setSection(togglePreset(lap.section ?? '', preset))} />
            ))}
            {custom.map((name) => (
              <Chip key={name} label={name} selected={lap.section === name}
                onPress={() => setSection(lap.section === name ? '' : name)} />
            ))}
          </View>
          <TextInput
            style={styles.input}
            value={typing ?? (isPresetCombo(lap.section ?? '') ? '' : lap.section ?? '')}
            onChangeText={(text) => { setTyping(text); setSection(text); }}
            onBlur={() => setTyping(null)}
            placeholder={t('add.sectionPlaceholder')}
            placeholderTextColor={colors.textTertiary}
            autoCorrect={false}
            maxLength={80}
            returnKeyType="done"
          />

          <Text style={styles.label}>{t('add.class')}</Text>
          <View style={styles.classes}>
            {DIFFICULTIES.map((level) => (
              <Chip key={level} label={level} spoken={t('rivers.class', { level })} tint={DIFFICULTY_COLOR[level]}
                selected={(lap.difficulty ?? 'III') === level} style={styles.classChip}
                onPress={() => change((l) => ({ ...l, difficulty: level }))} />
            ))}
          </View>

          <View style={styles.kmRow}>
            <Text style={styles.label}>{t('add.km')}</Text>
            <NumberField style={[styles.input, styles.km]} value={lap.km} label={t('add.km')} max={1000} decimals
              onChange={(km) => change((l) => ({ ...l, km: km ?? 0 }))} />
          </View>
          <View style={styles.wrap}>
            {(parts.length > 0 ? parts : [null]).map((part) => {
              const { start, end } = pinsOf(part);
              const label = t(start && end ? 'add.pinsSet' : 'add.pins');
              return (
                <Chip key={part ?? ''} icon={start && end ? 'location' : 'location-outline'} selected={!!(start && end)}
                  label={parts.length > 1 && part ? `${partLabel(part, t)}: ${label}` : label}
                  onPress={() => setPinning(part)} />
              );
            })}
          </View>

          {water.choices.length > 1 && water.code && (
            <>
              <Text style={styles.label}>{t('add.station')}</Text>
              <StationChips water={water} inset={PANEL_PADDING} onStation={(station) => onRiver({ station })} />
            </>
          )}

          {/* Con una estación elegida, el país ya se sabe. */}
          {(editing || !river.station) && (
            <>
              <Text style={styles.label}>{t('add.country')}</Text>
              <CountryPicker value={river.country} onChange={(country) => onRiver({ country, station: undefined })} />
            </>
          )}
        </View>
      )}

      <FlowField key={water.code ?? ''} lap={lap} water={water} date={date} editing={editing} change={change}
        onStation={(station) => onRiver({ station })} />

      <View style={styles.row}>
        <Text style={styles.label}>{t('add.time')}</Text>
        <View style={styles.time}>
          <StepButton icon="remove" label={t('add.lessTime')} onStep={() => change((l) => ({ ...l, ...stepTime(l, -1) }))} />
          <TimeFields lap={lap} change={change} styles={styles} t={t} />
          <StepButton icon="add" label={t('add.moreTime')} onStep={() => change((l) => ({ ...l, ...stepTime(l, 1) }))} />
        </View>
      </View>

      <View style={styles.row}>
        <Text style={styles.label}>{t('add.stars')}</Text>
        <StarRating value={lap.stars} onChange={(stars) => change((l) => ({ ...l, stars }))} />
      </View>

      <TextInput
        style={styles.input}
        value={lap.note}
        onChangeText={(note) => change((l) => ({ ...l, note }))}
        placeholder={t('add.commentPlaceholder')}
        accessibilityLabel={t('add.comment')}
        placeholderTextColor={colors.textTertiary}
        maxLength={2000}
        multiline
      />

      {pinning !== undefined && (
        <MapPicker
          visible
          riverName={river.name}
          initialStart={pinsOf(pinning).start}
          initialEnd={pinsOf(pinning).end}
          around={water.station?.lat != null && water.station.lng != null ? { lat: water.station.lat, lng: water.station.lng } : undefined}
          referencePins={pinning === null ? [] : parts.filter((p) => p !== pinning)
            .map((p) => ({ label: partLabel(p, t), ...pinsOf(p) })).filter((p) => p.start || p.end)}
          onConfirm={(start, end) => confirmPins({ start, end })}
          onCancel={() => setPinning(undefined)}
        />
      )}
    </View>
  );
}

function TimeFields({ lap, change, styles, t }: {
  lap: FormLap;
  change: (update: (lap: FormLap) => FormLap) => void;
  styles: ReturnType<typeof makeStyles>;
  t: Translate;
}) {
  const settle = () => change((l) => ({ ...l, ...cleanTime(l.hours, l.minutes) }));
  return (
    <View style={styles.timeFields}>
      <NumberField inline style={styles.timeInput} value={lap.hours} label={t('add.hours')} max={48} onDone={settle}
        onChange={(hours) => change((l) => ({ ...l, hours: hours ?? 0 }))} />
      <Text style={styles.timeUnit}>h</Text>
      <NumberField inline style={styles.timeInput} value={lap.minutes} label={t('add.minutes')} max={999} onDone={settle}
        onChange={(minutes) => change((l) => ({ ...l, minutes: minutes ?? 0 }))} />
      <Text style={styles.timeUnit}>min</Text>
    </View>
  );
}

// Un toque avanza un paso; mantenerlo apretado sigue avanzando.
function StepButton({ icon, label, onStep }: { icon: 'add' | 'remove'; label: string; onStep: () => void }) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);
  const stop = () => clearInterval(timer.current);
  useEffect(() => stop, []);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onStep}
      delayLongPress={350}
      onLongPress={() => { onStep(); timer.current = setInterval(onStep, 120); }}
      onPressOut={stop}
      hitSlop={4}
      style={({ pressed }) => [styles.step, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={22} color={colors.primary} />
    </Pressable>
  );
}

function makeStyles(c: Colors) {
  return StyleSheet.create({
    root: { gap: 12 },
    setup: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 32 },
    setupText: { flex: 1, fontSize: 15, lineHeight: 20, color: c.textSecondary },
    link: { fontSize: 15, fontWeight: '600', color: c.primary },
    panel: { gap: 10, padding: PANEL_PADDING, borderRadius: radius.md, backgroundColor: c.bg },
    label: { fontSize: 15, fontWeight: '600', color: c.textPrimary },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    classes: { flexDirection: 'row', gap: 5 },
    classChip: { flex: 1, paddingHorizontal: 2 },
    input: {
      minHeight: 44, borderWidth: 1, borderColor: c.border, borderRadius: radius.sm, backgroundColor: c.cardBg,
      paddingHorizontal: 12, paddingVertical: 11, fontSize: 15, color: c.textPrimary,
    },
    kmRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    km: { width: 96, textAlign: 'center', fontWeight: '600' },
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    time: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    timeFields: { flexDirection: 'row', alignItems: 'baseline', gap: 3 },
    timeInput: { minWidth: 28, fontSize: 19, fontWeight: '700', textAlign: 'right', fontVariant: ['tabular-nums'], paddingVertical: 0 },
    timeUnit: { fontSize: 15, color: c.textSecondary, marginRight: 3 },
    step: {
      width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
      borderWidth: 1.5, borderColor: c.border, backgroundColor: c.cardBg,
    },
    pressed: { opacity: 0.6 },
  });
}
