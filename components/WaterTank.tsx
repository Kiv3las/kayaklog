import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useIsFocused } from 'expo-router';
import Animated, {
  Easing, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

const WAVE = 120; // largo de una ola
const CREST = 10; // entre la cresta y el valle

// Olas repetidas hasta cubrir el ancho más una ola: al correrse justo una, el
// dibujo calza consigo mismo y el ciclo no se nota.
function wavePath(width: number, depth: number): string {
  const halves = Math.ceil((width + WAVE) / WAVE) * 2;
  return `M0 ${CREST / 2} q${WAVE / 4} ${-CREST} ${WAVE / 2} 0 ${`t${WAVE / 2} 0 `.repeat(halves - 1)}V${depth} H0 Z`;
}

// Un estanque con olas cuyo nivel sube y baja con el caudal.
export default function WaterTank({ fill, height, color = '#378ADD', follow = false, floating, children, style }: {
  fill: number; // 0 vacío, 1 lleno
  height: number;
  color?: string;
  follow?: boolean; // mientras arrastras el control, el agua va pegada al dedo
  floating?: React.ReactNode; // flota entre las dos olas; su borde de arriba parte en la superficie
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const still = useReducedMotion();
  const focused = useIsFocused();
  const [width, setWidth] = useState(0);
  const level = useSharedValue(fill);
  const drift = useSharedValue(0);

  useEffect(() => {
    level.value = still ? fill : withTiming(fill, { duration: follow ? 100 : 700, easing: Easing.out(Easing.cubic) });
  }, [fill, follow, still, level]);

  useEffect(() => {
    if (still || !focused) return;
    drift.value = 0;
    drift.value = withRepeat(withTiming(1, { duration: 3000, easing: Easing.linear }), -1);
    return () => cancelAnimation(drift);
  }, [still, focused, drift]);

  const rise = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - level.value) * height - CREST / 2 }] }));
  const front = useAnimatedStyle(() => ({ transform: [{ translateX: -WAVE * drift.value }] }));
  const back = useAnimatedStyle(() => ({ transform: [{ translateX: -WAVE * (1 - drift.value) }] }));

  const depth = height + CREST;
  const path = useMemo(() => wavePath(width, depth), [width, depth]);
  const span = Math.ceil((width + WAVE) / WAVE) * WAVE;

  return (
    <View style={[styles.tank, { height }, style]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 && (
        <Animated.View pointerEvents="box-none" style={[styles.water, { height: depth }, rise]}>
          {[{ move: back, opacity: 0.22 }, { move: front, opacity: 0.32 }].map(({ move, opacity }, i) => (
            <React.Fragment key={i}>
              {i === 1 && floating}
              <Animated.View pointerEvents="none" style={[styles.layer, move]}>
                <Svg width={span} height={depth}><Path d={path} fill={color} fillOpacity={opacity} /></Svg>
              </Animated.View>
            </React.Fragment>
          ))}
        </Animated.View>
      )}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  tank: { overflow: 'hidden' },
  water: { position: 'absolute', left: 0, right: 0, top: 0 },
  layer: { position: 'absolute', left: 0, top: 0 },
});
