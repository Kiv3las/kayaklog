import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useReducedMotion, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';
import { periodLabel, periodOf } from '../lib/period';
import type { Bucket } from '../lib/season';

const PER_ROW = 3;
const ROWS = 11;            // caben 31 días
const ORDER = [1, 0, 2];    // la fila a medias queda con la punta al centro
const LABEL = 18;           // alto del número de arriba y del mes de abajo

const SLOT = 0.33;          // radios, en partes de la separación
const DROP = 0.41;

// Un círculo por día, de abajo hacia arriba.
function dots(count: number, step: number, radius: number): string {
  const r = step * radius;
  let d = '';
  for (let i = 0; i < count; i++) {
    const x = (ORDER[i % PER_ROW] + 0.5) * step;
    const y = (ROWS - Math.floor(i / PER_ROW) - 0.5) * step;
    d += `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
  }
  return d;
}

const fallIn = (delay: number) => () => {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateY: -44 }] },
    animations: {
      opacity: withDelay(delay, withTiming(1, { duration: 90 })),
      transform: [{ translateY: withDelay(delay, withSpring(0, { damping: 18, stiffness: 190, mass: 1 })) }],
    },
  };
};

// El año en gotas: una por cada día en el río, apiladas en su mes. Los huecos
// son los demás días del mes, así la escala es la misma para todos los años.
// Con `onSelect`, un mes se elige tocándolo o pasando el dedo por encima.
export default function YearDrops({ months, width, today, selected = null, onSelect, slot = 'rgba(255,255,255,0.17)', still = false }: {
  months: Bucket[];
  width: number;
  today: string;
  selected?: number | null;
  onSelect?: (index: number | null) => void;
  slot?: string;
  still?: boolean; // sin caída, para exportar como imagen
}) {
  const calm = useReducedMotion() || still;
  const column = width / 12;
  const step = Math.min(9, column / 3.55);
  const slots = useMemo(() => new Map([28, 29, 30, 31].map((n) => [n, dots(n, step, SLOT)])), [step]);
  const open = months.filter((m) => m.from <= today).length;
  const last = useSharedValue(-1);

  const slide = useMemo(() => Gesture.Pan()
    .activeOffsetX([-6, 6])
    .failOffsetY([-12, 12])
    .onStart(() => { last.value = -1; })
    .onUpdate((e) => {
      const at = Math.min(open - 1, Math.max(0, Math.floor(e.x / column)));
      if (at === last.value || !onSelect) return;
      last.value = at;
      scheduleOnRN(onSelect, at);
    }), [column, open, onSelect, last]);

  const row = (
    <View
      style={[styles.row, { width }]}
      pointerEvents={onSelect ? 'auto' : 'none'}
      accessibilityElementsHidden={!onSelect}
      importantForAccessibility={onSelect ? 'auto' : 'no-hide-descendants'}
    >
      {months.map((m, i) => {
        const count = m.stats.days;
        const label = { allowFontScaling: !still, maxFontSizeMultiplier: 1.15, numberOfLines: 1 };
        return (
          <Pressable
            key={m.from}
            accessibilityRole="button"
            accessibilityLabel={`${periodLabel(periodOf('month', m.from))}: ${count}`}
            accessibilityState={{ selected: selected === i, disabled: i >= open }}
            disabled={i >= open}
            onPress={() => onSelect?.(selected === i ? null : i)}
            style={[styles.month, { width: column }, selected === i && styles.chosen, (i >= open || (selected !== null && selected !== i)) && styles.dim]}
          >
            <Text {...label} style={styles.count}>{count > 0 ? count : ''}</Text>
            <View style={{ width: step * PER_ROW, height: step * ROWS }}>
              <Svg width={step * PER_ROW} height={step * ROWS}>
                <Path d={slots.get(Number(m.to.slice(8)))} fill={slot} />
                {calm && <Path d={dots(count, step, DROP)} fill="#fff" />}
              </Svg>
              {!calm && Array.from({ length: Math.ceil(count / PER_ROW) }, (_, line) => (
                <Animated.View
                  key={line}
                  entering={fallIn(150 + i * 45 + line * 70)}
                  style={{ position: 'absolute', left: 0, right: 0, height: step, bottom: line * step }}
                >
                  {ORDER.slice(0, count - line * PER_ROW).map((spot) => (
                    <View key={spot} style={[styles.drop, { left: (spot + 0.5 - DROP) * step, top: (0.5 - DROP) * step, width: 2 * DROP * step, height: 2 * DROP * step, borderRadius: step }]} />
                  ))}
                </Animated.View>
              ))}
            </View>
            <View style={styles.label}>
              <Text {...label} adjustsFontSizeToFit minimumFontScale={0.7} style={styles.name}>{m.label}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );

  return onSelect ? <GestureDetector gesture={slide}>{row}</GestureDetector> : row;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  month: { alignItems: 'center', gap: 3, paddingVertical: 4, borderRadius: 9 },
  chosen: { backgroundColor: 'rgba(0,16,46,0.34)' },
  dim: { opacity: 0.45 },
  count: { height: LABEL, lineHeight: LABEL, color: '#fff', fontSize: 13, fontWeight: '800' },
  label: { height: LABEL, justifyContent: 'center' },
  name: { color: '#fff', fontSize: 12, fontWeight: '500' }, // sin lineHeight: al ajustarse, iOS lo dejaría ilegible
  drop: { position: 'absolute', backgroundColor: '#fff' },
});
