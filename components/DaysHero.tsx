import React from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { todayISO } from '../lib/dates';
import type { ShownGoal } from '../lib/goalStore';
import type { DaysNote } from '../lib/season';
import { goalText } from '../lib/yearGoal';
import CountUp from './CountUp';
import GoalTank, { TANK, type TankLook } from './GoalTank';

// El número que importa: cuántos días remaste, y si son más o menos que antes. Si es
// un año, al lado va su meta.
export default function DaysHero({ days, note, good, look, goal, away = false, duration }: {
  days: number;
  note: DaysNote;
  good: string;
  look: TankLook;
  goal?: ShownGoal | null;
  away?: boolean;    // la meta se va, pero deja su lugar
  duration?: number; // cuánto tarda en llegar al número nuevo
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const unit = t('recap.days', { count: days });
  const { ink } = look;
  // En una línea, achicando un poco si hace falta; con letra grande, en las que ocupe.
  const oneLine = useWindowDimensions().fontScale > 1.15 ? undefined : { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.8 };
  const today = todayISO();
  const veil = useAnimatedStyle(() => ({ opacity: withTiming(away ? 0 : 1, { duration: 200 }) }));

  const line = goal?.progress ? goalText(goal.progress, today) : '';
  const past = !!goal && goal.year < Number(today.slice(0, 4));
  const open = goal && !past ? () => router.push({ pathname: '/goal', params: { year: goal.year } }) : undefined;

  return (
    <View>
      <View style={goal && styles.beside}>
        <View accessible accessibilityLabel={[`${days} ${unit}`, note.text].filter(Boolean).join('. ')} style={goal && !away && styles.days}>
          <View style={styles.row}>
            <CountUp
              value={days} from={0} format={(v) => `${Math.round(v)}`} duration={duration}
              style={[styles.number, { color: ink }]} maxFontSizeMultiplier={1.2} numberOfLines={1}
            />
            <Text style={[styles.unit, { color: ink }]} maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit>{unit}</Text>
          </View>
          <View style={styles.note}>
            {note.diff !== 0 && <Ionicons name={note.diff > 0 ? 'arrow-up' : 'arrow-down'} size={15} color={note.diff > 0 ? good : ink} />}
            <Text style={[styles.text, { color: ink }]} {...oneLine}>{note.text}</Text>
          </View>
        </View>
        {goal && (
          <Animated.View pointerEvents={away ? 'none' : 'auto'} accessibilityElementsHidden={away} style={[styles.tank, veil]}>
            <GoalTank goal={goal} look={look} label={line || t('goal.setFor', { year: goal.year })} onPress={open} />
          </Animated.View>
        )}
      </View>
      {line !== '' && (
        // Lo mismo que dice el estanque a quien no lo ve: se lee una sola vez.
        <Animated.View pointerEvents={away ? 'none' : 'auto'} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={veil}>
          <Pressable disabled={!open} onPress={open} hitSlop={6} style={({ pressed }) => [styles.note, pressed && styles.pressed]}>
            <Text style={[styles.text, { color: ink }]} {...oneLine}>{line}</Text>
            {open && <Ionicons name="chevron-forward" size={15} color={ink} />}
          </Pressable>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  beside: { minHeight: TANK },
  days: { marginRight: TANK + 10 },
  tank: { position: 'absolute', right: 0, top: 2 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 9 },
  number: { fontSize: 66, lineHeight: 68, fontWeight: '900', letterSpacing: -2.6 },
  unit: { flexShrink: 1, fontSize: 20, fontWeight: '700', letterSpacing: -0.3, paddingBottom: 9 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 1, minHeight: 20 }, // vacía también ocupa su lugar
  text: { flexShrink: 1, fontSize: 15, fontWeight: '500' },
  pressed: { opacity: 0.6 },
});
