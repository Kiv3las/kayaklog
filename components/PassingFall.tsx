import React, { useEffect, useImperativeHandle, useState, type Ref } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withTiming,
} from 'react-native-reanimated';
import FallingWater, { FOAM_LINE, WATER } from './FallingWater';
import { FallingKayaker } from './Kayaker';
import Splash from './Splash';

export interface PassingFallHandle { go: () => void }

const POUR = 260;    // el agua llega abajo
const START = 120;   // el kayakista viene justo detrás
const FALL = 820;
const DRAIN = 360;   // el agua se va

// La cascada que a veces cruza la pantalla al cambiar de pestaña. Pasa por encima
// sin tapar los toques ni atrasar nada.
export default function PassingFall({ ref }: { ref: Ref<PassingFallHandle> }) {
  const still = useReducedMotion();
  const [run, setRun] = useState(0);
  useImperativeHandle(ref, () => ({ go: () => { if (!still) setRun((n) => n + 1); } }), [still]);
  if (run === 0) return null;
  return <Pass key={run} onEnd={() => setRun(0)} />;
}

function Pass({ onEnd }: { onEnd: () => void }) {
  const { width, height } = useWindowDimensions();
  const stream = Math.min(width * 0.42, 220);
  const tall = Math.min(height * 0.36, stream * 1.8);
  const pour = useSharedValue(0);  // 0 arriba, 1 la pantalla entera, 2 ya escurrió
  const fall = useSharedValue(0);

  useEffect(() => {
    pour.value = withSequence(
      withTiming(1, { duration: POUR, easing: Easing.in(Easing.quad) }),
      withDelay(START + FALL - 180 - POUR, withTiming(2, { duration: DRAIN, easing: Easing.in(Easing.quad) })),
    );
    fall.value = withDelay(START, withTiming(1, { duration: FALL, easing: Easing.in(Easing.quad) }));
    const timer = setTimeout(onEnd, START + FALL + 780); // hasta que caiga la última gota
    return () => clearTimeout(timer);
  }, []); // una sola pasada

  // Sobra un poco por arriba y por abajo: con la pantalla llena no se ven sus puntas redondeadas.
  const long = height + 80;
  const pouring = useAnimatedStyle(() => ({ transform: [{ translateY: (pour.value - 1) * long }] }));
  const falling = useAnimatedStyle(() => ({
    transform: [
      { translateY: -tall + (height + tall) * fall.value },
      { rotate: `${Math.sin(fall.value * 9) * 6}deg` },
    ],
  }));

  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, styles.clip]}>
      <Animated.View style={[styles.stream, { left: (width - stream) / 2, width: stream, height: long }, pouring]}>
        <FallingWater width={stream - 16} height={long} />
      </Animated.View>
      <Animated.View style={[styles.faller, falling]}><FallingKayaker height={tall} /></Animated.View>
      <Splash reach={height * 0.2} delay={START + FALL - 130} style={{ left: width / 2, top: height }} />
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  stream: {
    position: 'absolute', top: -40, alignItems: 'center', backgroundColor: WATER, overflow: 'hidden',
    borderWidth: 2, borderColor: FOAM_LINE, borderRadius: 30,
  },
  faller: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' },
});
