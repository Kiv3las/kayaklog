import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../lib/themeContext';
import type { Colors } from '../constants/theme';
import { radius } from '../constants/theme';
import { countryByCode } from '../lib/countries';
import { formatDisplayDate } from '../lib/dates';
import type { StationCurrent } from '../lib/flows';
import type { KnownRiver } from '../lib/logForm';
import { RIVER_GOALS, searchGoals } from '../lib/riverGoals';
import { baseName, cleanRiverName, foldText, riverCore, riverKey } from '../lib/riverNames';
import { riverOfStation, type RiverRef } from '../lib/riverStation';
import { searchWorld, toFlowStation } from '../lib/world/catalog';
import Chip from './Chip';
import SearchInput from './SearchInput';

const RECENT = 8;
const OWN = 4;
const CHILE = 6;
const GOALS = 6;
const WORLD = 10;

interface Option { key: string; flag: string; title: string; detail: string; river: RiverRef }

// Elegir el río: un toque si es de los últimos, o escribir. Busca a la vez en
// tus ríos, las estaciones de Chile, los ríos que valen un logro y las estaciones
// del resto del mundo; elegir una estación deja listo de dónde sacar el caudal.
export default function RiverPicker({ known, dga, onPick, onCancel, onSearch }: {
  known: KnownRiver[];
  dga: StationCurrent[] | null;
  onPick: (river: RiverRef) => void;
  onCancel?: () => void;
  onSearch?: () => void; // se abrió el teclado
}) {
  const { t } = useTranslation();
  const { height } = useWindowDimensions();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);

  // Buscar entre miles de ríos a cada tecla trabaría la escritura.
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSettled(query), 250);
    return () => clearTimeout(timer);
  }, [query]);

  const typed = cleanRiverName(query);
  const country = known[0]?.country ?? 'CL';
  const exact = known.find((r) => r.key === riverKey(typed, r.country));
  // Escribir "futaleufu" es elegir el Futaleufú de la lista, no agregar otro.
  const goal = exact ? undefined : RIVER_GOALS.find((g) => g.key === riverKey(typed, country));

  const near = useMemo<Option[]>(() => {
    const words = riverCore(query);
    if (!words) return [];
    const flagOf = (code: string) => countryByCode[code]?.flag ?? '🏞️';
    const own = known.filter((r) => foldText(r.name).includes(words)).slice(0, OWN).map((r) => ({
      key: r.key, flag: flagOf(r.country), title: r.name,
      detail: `${t('add.runs', { count: r.laps })} · ${t('add.lastRun', { date: formatDisplayDate(r.lastDate) })}`,
      river: { name: r.name, country: r.country, station: r.station },
    }));
    const names = [...known.map((r) => r.name), ...(dga ?? []).map((i) => i.station.riverName)];
    const chile = (dga ?? []).map((i) => i.station)
      .filter((s) => foldText(`${s.riverName} ${s.name}`).includes(words)).slice(0, CHILE)
      .map((s) => ({ key: s.code, flag: flagOf('CL'), title: s.riverName, detail: s.name, river: riverOfStation(s, names) }));
    return [...own, ...chile];
  }, [query, known, dga, t]);

  const abroad = useMemo<Option[]>(() => searchWorld(settled, WORLD).map((s) => ({
    key: s.code, flag: countryByCode[s.country]?.flag ?? '🏞️', title: s.river, detail: toFlowStation(s).name,
    river: riverOfStation({ code: s.code, riverName: s.river }, []),
  })), [settled]);

  // Los que valen un logro y no salieron ya con su estación, que trae el caudal.
  const listed = useMemo(
    () => new Set([...near, ...abroad].map((o) => riverKey(baseName(o.river.name), o.river.country))),
    [near, abroad],
  );
  const goals = useMemo<Option[]>(() => searchGoals(settled, GOALS + listed.size)
    .filter((g) => !listed.has(g.key)).slice(0, GOALS)
    .map(({ key, name, country: code }) => ({
      key: `goal:${key}`, flag: countryByCode[code].flag, title: name,
      detail: t('add.goal', { country: countryByCode[code].name }), river: { name, country: code },
    })), [settled, listed, t]);

  const pickTyped = () => {
    if (exact) onPick(exact);
    else if (typed) onPick({ name: goal?.name ?? typed, country });
  };

  return (
    <View style={styles.root}>
      <View style={styles.titleRow}>
        <Text style={styles.title}>{t('add.whichRiver')}</Text>
        {onCancel && (
          <Pressable accessibilityRole="button" onPress={onCancel} hitSlop={8}>
            <Text style={styles.cancel}>{t('add.cancel')}</Text>
          </Pressable>
        )}
      </View>

      {!typed && known.length > 0 && (
        <View style={styles.recent}>
          {known.slice(0, RECENT).map((r) => (
            <Chip key={r.key} label={`${countryByCode[r.country]?.flag ?? ''} ${r.name}`.trim()} spoken={r.name} onPress={() => onPick(r)} />
          ))}
        </View>
      )}

      <View style={styles.search}>
        <Ionicons name="search" size={18} color={colors.textSecondary} />
        <SearchInput
          style={styles.input}
          onChangeText={setQuery}
          onFocus={() => { setSearching(true); onSearch?.(); }}
          onBlur={() => setSearching(false)}
          onSubmitEditing={pickTyped}
          placeholder={t('add.searchRiver')}
          autoCapitalize="words"
          maxLength={80}
          returnKeyType="done"
        />
      </View>

      {/* Con el teclado abierto se reserva espacio para que los resultados
          quepan sobre él. */}
      {(typed.length > 0 || searching) && (
        <View style={searching && { minHeight: height * 0.6 }}>
          {[...near, ...goals, ...abroad].map((option) => (
            <Row key={option.key} option={option} styles={styles} onPress={() => onPick(option.river)} />
          ))}
          {typed.length > 0 && !exact && !goal && (
            <Pressable accessibilityRole="button" onPress={pickTyped} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
              <Ionicons name="add-circle-outline" size={22} color={colors.primary} style={styles.flag} />
              <Text style={styles.typed}>{t('add.typedRiver', { name: typed })}</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

function Row({ option, styles, onPress }: { option: Option; styles: ReturnType<typeof makeStyles>; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <Text style={styles.flag}>{option.flag}</Text>
      <View style={styles.names}>
        <Text style={styles.name} numberOfLines={1}>{option.title}</Text>
        {option.detail ? <Text style={styles.detail} numberOfLines={1}>{option.detail}</Text> : null}
      </View>
    </Pressable>
  );
}

function makeStyles(c: Colors) {
  return StyleSheet.create({
    root: { gap: 12 },
    titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    title: { fontSize: 19, fontWeight: '700', color: c.textPrimary },
    cancel: { fontSize: 15, fontWeight: '600', color: c.primary },
    recent: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    search: {
      flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46, paddingHorizontal: 12,
      borderWidth: 1, borderColor: c.border, borderRadius: radius.sm, backgroundColor: c.bg,
    },
    input: { flex: 1, fontSize: 16, color: c.textPrimary, paddingVertical: 9 },
    row: {
      flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54, paddingVertical: 8,
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border,
    },
    pressed: { opacity: 0.6 },
    flag: { width: 26, fontSize: 21, textAlign: 'center' },
    names: { flex: 1, gap: 1 },
    name: { fontSize: 16, fontWeight: '600', color: c.textPrimary },
    detail: { fontSize: 13, color: c.textSecondary },
    typed: { flex: 1, fontSize: 16, fontWeight: '600', color: c.primary },
  });
}
