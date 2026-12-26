import React, { useCallback, useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Chip from '../components/Chip';
import FlowSlider from '../components/FlowSlider';
import KayakerSays from '../components/Kayaker';
import NumberField from '../components/NumberField';
import Segmented from '../components/Segmented';
import WaterTank from '../components/WaterTank';
import { radius, spacing, type Colors } from '../constants/theme';
import { useApp } from '../lib/AppContext';
import { setGoal, useYearGoals } from '../lib/goalStore';
import { flowPosition } from '../lib/logForm';
import { andMore } from '../lib/mascot';
import { useTheme } from '../lib/themeContext';
import { useToday } from '../lib/useToday';
import {
  MOST_DAYS, goalLine, goalProgress, goalYear, namedGoals, paceFor, paceText, suggestGoal, yearsToPlan, type YearGoals,
} from '../lib/yearGoal';

// Topes del control: un tercio llega a una vez por semana y otro a dos, que es donde
// cae casi todo el mundo; el último alcanza para los que reman a diario.
const STOPS = [0, 52, 104, MOST_DAYS];

export default function GoalScreen() {
  const goals = useYearGoals();
  return goals && <GoalSheet goals={goals} />;
}

// La hoja para elegir cuántos días quieres remar en el año. El agua sube con el
// número, y el kayakista opina según cuánto pide.
function GoalSheet({ goals }: { goals: YearGoals }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  // iOS suma por su cuenta el borde de abajo al alto de la hoja.
  const bottom = useSafeAreaInsets().bottom * (Platform.OS === 'ios' ? 0 : 1) + spacing.sm;
  const compact = useWindowDimensions().height < 740;
  const { days } = useApp();
  const asked = Number(useLocalSearchParams<{ year?: string }>().year);

  const today = useToday();
  const years = yearsToPlan(today);
  const [picked, setPicked] = useState(() => (years.includes(asked) ? asked : goalYear(goals, years[0], today)!));
  const year = years.includes(picked) ? picked : years[0];
  const [draft, setDraft] = useState<Record<number, number | undefined>>({});
  const [sliding, setSliding] = useState<number | null>(null); // valor bajo el dedo
  const standing = useMemo(() => goalProgress(days, year, 1, today), [days, year, today]);
  const goal = year in draft ? draft[year] : goals[year] ?? suggestGoal(standing);
  const shown = sliding ?? goal;
  const asking = { daysLeft: standing.daysLeft, left: Math.max(0, (shown ?? 0) - standing.done) };

  // Más allá de dos por semana el control va de a diez y se pasaría del tope.
  const within = (next: number) => Math.min(MOST_DAYS, Math.max(1, next));
  const choose = useCallback((next: number | undefined) => setDraft((all) => ({ ...all, [year]: next })), [year]);
  const slide = useCallback((next: number) => setSliding(within(next)), []);
  const endSlide = useCallback((next: number) => { setSliding(null); choose(within(next)); }, [choose]);

  const line = goalLine(asking);
  const lines = useMemo(() => andMore([line]), [line]);
  const pace = paceFor(asking);
  const thisYear = years[0];
  const past = useMemo(() => [thisYear, thisYear - 1].map((of) => ({ of, count: goalProgress(days, of, 1, today).done }))
    .find(({ count }) => count > 0), [days, thisYear, today]);
  const facts = [
    past && t(`goal.${past.of === year ? 'here' : past.of === thisYear ? 'soFar' : 'before'}`, { year: past.of, count: past.count }),
    !shown ? '' : asking.left === 0 ? t('goal.already') : pace ? t('goal.enough', { pace: paceText(pace) })
      : t('goal.remaining', { count: asking.daysLeft, year }),
  ].filter(Boolean).join(' ');

  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));
  const save = () => {
    if (!goal) return;
    if (goal !== goals[year]) void setGoal(year, goal);
    close();
  };

  return (
    <View style={[styles.sheet, { paddingBottom: bottom }]}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>{t('goal.ask')}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={t('add.close')} hitSlop={8} onPress={close}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
          <Ionicons name="close" size={20} color={colors.textSecondary} />
        </Pressable>
      </View>

      {years.length > 1 && (
        <Segmented options={years.map((y) => ({ value: `${y}`, label: `${y}` }))} value={`${year}`} onChange={(y) => setPicked(Number(y))} />
      )}

      <View style={styles.number}>
        <NumberField value={shown} onChange={(next) => choose(next || undefined)} label={t('goal.field')} max={MOST_DAYS} inline placeholder="–" style={styles.days} />
        <Text style={styles.unit}>{t('goal.daysIn', { count: shown ?? 0, year })}</Text>
      </View>

      <WaterTank
        fill={0.12 + 0.3 * flowPosition(STOPS, shown ?? 0)}
        height={compact ? 122 : 152}
        follow={sliding !== null}
        style={styles.tank}
        floating={<KayakerSays lines={lines} size={compact ? 84 : 106} style={styles.kayaker} />}
      />
      <FlowSlider
        value={shown ?? 0}
        stops={STOPS}
        color={colors.primary}
        label={t('goal.field')}
        spoken={shown ? `${shown} ${t('goal.daysIn', { count: shown, year })}` : '–'}
        onSlide={slide}
        onEnd={endSlide}
      />

      {/* Con dos años a elegir guarda siempre el mismo alto, o el selector se movería bajo el dedo. */}
      <View style={[styles.chips, years.length > 1 && styles.twoRows]}>
        {namedGoals(standing).map((named) => (
          <Chip key={named.goal} label={`${paceText(named.pace)} · ${named.goal}`} selected={shown === named.goal} onPress={() => choose(named.goal)} />
        ))}
      </View>
      <Text style={styles.facts}>{facts}</Text>

      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !goal }} disabled={!goal} onPress={save}
        style={({ pressed }) => [styles.save, !goal && styles.disabled, pressed && styles.pressed]}>
        <Text style={styles.saveText}>{t('goal.save')}</Text>
      </Pressable>
      {goals[year] !== undefined && (
        <Pressable accessibilityRole="button" onPress={() => { void setGoal(year, null); close(); }}
          style={({ pressed }) => [styles.remove, pressed && styles.pressed]}>
          <Text style={styles.removeText}>{t('goal.remove')}</Text>
        </Pressable>
      )}
    </View>
  );
}

function makeStyles(c: Colors) {
  return StyleSheet.create({
    sheet: { paddingTop: 26, paddingHorizontal: spacing.md, gap: 10, backgroundColor: c.cardBg },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    title: { flex: 1, fontSize: 20, fontWeight: '800', letterSpacing: -0.3, color: c.textPrimary },
    close: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: c.border },
    number: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 8, marginTop: 2 },
    days: { minWidth: 34, paddingVertical: 0, fontSize: 56, lineHeight: 64, fontWeight: '900', letterSpacing: -2, fontVariant: ['tabular-nums'], color: c.textPrimary },
    unit: { fontSize: 20, fontWeight: '700', color: c.textPrimary },
    tank: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, backgroundColor: c.bg },
    kayaker: { position: 'absolute', left: 12, right: 12, bottom: '100%', marginBottom: -20 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start', gap: 8 },
    twoRows: { minHeight: 88 },
    facts: { minHeight: 20, fontSize: 15, lineHeight: 20, color: c.textSecondary },
    save: { minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, backgroundColor: c.primary, marginTop: 4 },
    saveText: { fontSize: 16, fontWeight: '700', color: '#fff' },
    remove: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    removeText: { fontSize: 15, fontWeight: '600', color: c.danger },
    disabled: { opacity: 0.4 },
    pressed: { opacity: 0.6 },
  });
}
