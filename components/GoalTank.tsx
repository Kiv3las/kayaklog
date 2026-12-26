import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import type { ShownGoal } from '../lib/goalStore';
import CountUp from './CountUp';
import WaterTank from './WaterTank';

export const TANK = 84;

export interface TankLook { ink: string; base: string; water: string; edge: string }

// La meta del año en un estanque redondo: se llena a medida que remas y dice cuántos
// días faltan. Sin meta, invita a ponerla.
export default function GoalTank({ goal: { year, progress }, look, label, onPress }: {
  goal: ShownGoal;
  look: TankLook;
  label: string;        // lo que lee un lector de pantalla
  onPress?: () => void; // un año que ya pasó no se cambia
}) {
  const { t } = useTranslation();
  const text = (words: string) => (
    <Text style={[styles.text, { color: look.ink }]} numberOfLines={2} adjustsFontSizeToFit maxFontSizeMultiplier={1.15}>{words}</Text>
  );
  const over = progress?.daysLeft === 0;

  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : 'text'} accessibilityLabel={label} disabled={!onPress} onPress={onPress} hitSlop={6}
      style={({ pressed }) => pressed && styles.pressed}
    >
      <WaterTank
        fill={progress ? Math.min(1, progress.done / progress.goal) : 0}
        height={TANK}
        color={look.water}
        style={[styles.tank, { borderColor: look.edge, backgroundColor: look.base }, !progress && styles.empty]}
      >
        <View style={styles.inside}>
          {!progress ? (
            <>
              <Ionicons name="flag" size={20} color={look.ink} />
              {text(t('goal.set'))}
            </>
          ) : progress.left === 0 ? (
            <>
              <Ionicons name="checkmark" size={32} color={look.ink} />
              {text(t('goal.reached'))}
            </>
          ) : (
            <>
              <CountUp
                value={progress.left} from={progress.goal} format={(v) => `${Math.round(v)}`} duration={700}
                style={[styles.left, { color: look.ink }]} maxFontSizeMultiplier={1.15} numberOfLines={1}
              />
              {text(progress.ahead ? t('goal.inYear', { year }) : t(over ? 'goal.missedBy' : 'goal.left', { count: progress.left }))}
            </>
          )}
        </View>
      </WaterTank>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tank: { width: TANK, borderRadius: TANK / 2, borderWidth: 1.5 },
  empty: { borderStyle: 'dashed' },
  inside: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 9 },
  left: { fontSize: 30, lineHeight: 33, fontWeight: '900', letterSpacing: -1 },
  text: { fontSize: 13, fontWeight: '700', textAlign: 'center' }, // sin lineHeight: al ajustarse, iOS lo dejaría ilegible
  pressed: { opacity: 0.6 },
});
