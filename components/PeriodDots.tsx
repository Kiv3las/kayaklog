import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { addDaysToISO } from '../lib/dates';
import { daysIn, periodEnd, periodOf, type Period } from '../lib/period';
import type { Day } from '../lib/types';

// Un mes o una semana con un punto por día; los que remaste aparecen de a uno.
export default function PeriodDots({ period, days, still = false }: { period: Period; days: Day[]; still?: boolean }) {
  const dates = new Set(daysIn(days, period).map((d) => d.date));
  const end = periodEnd(period);
  const cells: string[] = [];
  for (let iso = periodOf('week', period.start).start; iso <= end; iso = addDaysToISO(iso, 1)) cells.push(iso);
  let order = 0;
  return (
    <View style={styles.dots}>
      {cells.map((iso) => (
        <View key={iso} style={styles.slot}>
          {iso >= period.start && <View style={styles.dot} />}
          {dates.has(iso) && (
            <Animated.View
              entering={still ? undefined : ZoomIn.delay(500 + Math.min(order++, 14) * 90).springify().damping(9).stiffness(150).mass(1)}
              style={[styles.dot, styles.lit]}
            />
          )}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  dots: { flexDirection: 'row', flexWrap: 'wrap', width: 252 },
  slot: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 14, height: 14, borderRadius: 7, backgroundColor: 'rgba(255,255,255,0.22)' },
  lit: { position: 'absolute', width: 26, height: 26, borderRadius: 13, backgroundColor: '#fff' },
});
