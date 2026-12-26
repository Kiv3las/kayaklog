import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { flowAt, flowPosition } from '../lib/logForm';
import { useTheme } from '../lib/themeContext';

const THUMB = 28;

// Control deslizante del caudal. Avisa cada paso mientras arrastras (onSlide) y
// el valor final al soltar (onEnd).
export default function FlowSlider({ value, stops, color, label, spoken, onSlide, onEnd }: {
  value: number;
  stops: number[]; // de flowStops
  color: string;
  label: string;
  spoken: string; // valor para lectores de pantalla
  onSlide: (value: number) => void;
  onEnd: (value: number) => void;
}) {
  const { colors } = useTheme();
  const width = useSharedValue(0);
  const at = useSharedValue(flowPosition(stops, value));
  const from = useSharedValue(0);
  const last = useSharedValue(value);
  const sliding = useRef(false);

  // Un cambio de afuera (el dato de la estación, un número escrito) mueve el
  // control; mientras arrastras manda el dedo.
  useEffect(() => {
    if (!sliding.current) at.value = withTiming(flowPosition(stops, value), { duration: 300 });
  }, [value, stops, at]);

  const slide = useCallback((next: number) => { sliding.current = true; onSlide(next); }, [onSlide]);
  const end = useCallback((next: number) => { sliding.current = false; onEnd(next); }, [onEnd]);

  const gesture = useMemo(() => {
    // Solo en horizontal: deslizar hacia arriba sobre el control mueve la página.
    const pan = Gesture.Pan()
      .activeOffsetX([-6, 6])
      .failOffsetY([-12, 12])
      .onStart(() => { from.value = at.value; last.value = -1; })
      .onUpdate((e) => {
        at.value = Math.min(1, Math.max(0, from.value + e.translationX / width.value));
        const next = flowAt(stops, at.value);
        if (next !== last.value) {
          last.value = next;
          scheduleOnRN(slide, next);
        }
      })
      .onFinalize((_e, moved) => { if (moved) scheduleOnRN(end, flowAt(stops, at.value)); });
    const tap = Gesture.Tap().onEnd((e) => {
      const x = Math.min(1, Math.max(0, (e.x - THUMB / 2) / width.value));
      at.value = withTiming(x, { duration: 150 });
      scheduleOnRN(end, flowAt(stops, x));
    });
    return Gesture.Race(pan, tap);
  }, [stops, slide, end, at, from, last, width]);

  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: at.value * width.value }] }));
  const filled = useAnimatedStyle(() => ({ width: at.value * width.value + THUMB / 2 }));

  const nudge = (direction: 1 | -1) =>
    onEnd(flowAt(stops, Math.min(1, Math.max(0, flowPosition(stops, value) + direction * 0.025))));

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={styles.area}
        onLayout={(e) => { width.value = Math.max(1, e.nativeEvent.layout.width - THUMB); }}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: spoken }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      >
        <View style={[styles.track, { backgroundColor: colors.border }]}>
          <Animated.View style={[styles.filled, { backgroundColor: color }, filled]} />
        </View>
        <Animated.View style={[styles.thumb, thumb]} />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  area: { height: 44, justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  filled: { height: 6 },
  thumb: {
    position: 'absolute', left: 0, width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: '#fff',
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(0,0,0,0.15)',
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.25, shadowRadius: 4, elevation: 4,
  },
});
