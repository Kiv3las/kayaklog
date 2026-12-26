import React, { useEffect } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

// Barra que se llena desde cero al aparecer y se ajusta si cambia el valor.
export default function ProgressBar({ value, color, track, height = 8, delay = 0, style }: {
  value: number; // de 0 a 1
  color: string;
  track: string;
  height?: number;
  delay?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const filled = useSharedValue(0);
  const share = Math.min(1, value);
  useEffect(() => {
    filled.value = withDelay(delay, withTiming(share, { duration: 800, easing: Easing.out(Easing.cubic) }));
  }, [filled, share, delay]);
  const bar = useAnimatedStyle(() => ({ width: `${filled.value * 100}%` }));

  return (
    <View style={[{ height, borderRadius: height / 2, overflow: 'hidden', backgroundColor: track }, style]}>
      <Animated.View style={[{ height, borderRadius: height / 2, backgroundColor: color }, bar]} />
    </View>
  );
}
