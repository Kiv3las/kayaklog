import React, { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

export const WATER = '#67CEE6';
export const FOAM = '#F2FBFD';
export const FOAM_LINE = '#4A7F9C';

const LAYERS = [
  { count: 7, color: '#4FB8D6', wide: 7, long: 0.34, share: 1 },
  { count: 9, color: '#CCEEF7', wide: 5, long: 0.26, share: 0.72 },
];

const fraction = (n: number) => n - Math.floor(n);

// Vetas con punta, repartidas por la proporción áurea: parejas sin verse en fila
// y siempre las mismas, para que no salten al volver a dibujarse.
function streaks(width: number, height: number, { count, wide, long }: (typeof LAYERS)[number]): string {
  let path = '';
  for (let i = 0; i < count; i++) {
    const x = wide + fraction(i * 0.618 + wide * 0.13) * (width - wide * 2);
    const y = fraction(i * 0.382 + wide * 0.07) * height;
    const h = height * long * (0.6 + 0.8 * fraction(i * 0.271));
    // Tres copias: la que sale por un borde entra por el otro y el ciclo no se nota.
    for (const top of [y - height, y, y + height]) {
      path += `M${x} ${top}q${wide} ${h / 2} 0 ${h}q${-wide} ${-h / 2} 0 ${-h}Z`;
    }
  }
  return path;
}

// Vetas de agua cayendo sin fin. `up` las hace subir: así se ve el agua cuando
// la cámara va cayendo con el kayakista.
export default function FallingWater({ width, height, duration = 800, up = false }: {
  width: number; height: number; duration?: number; up?: boolean;
}) {
  return (
    <View pointerEvents="none" style={[styles.box, { width, height }]}>
      {LAYERS.map((layer, i) => (
        <Layer key={i} layer={layer} width={width} height={height} duration={duration * layer.share} up={up} />
      ))}
    </View>
  );
}

function Layer({ layer, width, height, duration, up }: {
  layer: (typeof LAYERS)[number]; width: number; height: number; duration: number; up: boolean;
}) {
  const still = useReducedMotion();
  const path = useMemo(() => streaks(width, height, layer), [width, height, layer]);
  const flow = useSharedValue(0);
  useEffect(() => {
    if (still) return;
    flow.value = 0;
    flow.value = withRepeat(withTiming(1, { duration, easing: Easing.linear }), -1);
    return () => cancelAnimation(flow);
  }, [still, duration, flow]);
  const move = useAnimatedStyle(() => ({ transform: [{ translateY: (up ? -flow.value : flow.value - 1) * height }] }));
  return (
    <Animated.View style={[styles.layer, move]}>
      <Svg width={width} height={height * 2}><Path d={path} fill={layer.color} /></Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden' },
  layer: { position: 'absolute', left: 0, top: 0 },
});
