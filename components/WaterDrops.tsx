import React, { useEffect, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

const DROPS = 26;
const COLORS = ['#378ADD', '#5DCAA5', '#EF9F27', '#85B7EB'];

// Una lluvia de gotas de colores, una sola vez, para celebrar.
export default function WaterDrops() {
  const { width, height } = useWindowDimensions();
  if (useReducedMotion()) return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {Array.from({ length: DROPS }, (_, i) => <Drop key={i} color={COLORS[i % COLORS.length]} width={width} height={height} />)}
    </View>
  );
}

function Drop({ color, width, height }: { color: string; width: number; height: number }) {
  const [{ left, delay, size }] = useState(() => ({
    left: Math.random() * width, delay: Math.random() * 600, size: 8 + Math.random() * 6,
  }));
  const fall = useSharedValue(0);
  useEffect(() => {
    fall.value = withDelay(delay, withTiming(1, { duration: 1600, easing: Easing.in(Easing.quad) }));
  }, [fall, delay]);
  const style = useAnimatedStyle(() => ({
    opacity: 1 - fall.value ** 3,
    transform: [{ translateY: -20 + fall.value * height }, { rotate: '45deg' }],
  }));
  // Un cuadrado redondeado con una punta, girado: una gota.
  return (
    <Animated.View style={[{
      position: 'absolute', top: 0, left, width: size, height: size, borderRadius: size / 2, borderTopLeftRadius: 0, backgroundColor: color,
    }, style]} />
  );
}
