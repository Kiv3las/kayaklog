import React, { useEffect } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming, type SharedValue } from 'react-native-reanimated';
import { FOAM, FOAM_LINE } from './FallingWater';

const DROPS = 16;

// Salpicadura: gotas que saltan desde un punto y vuelven a caer, una sola vez.
// `reach` es la altura a la que llega la gota más alta.
export default function Splash({ reach, delay = 0, style }: { reach: number; delay?: number; style?: StyleProp<ViewStyle> }) {
  const time = useSharedValue(0);
  useEffect(() => {
    time.value = withDelay(delay, withTiming(1, { duration: 760, easing: Easing.linear }));
  }, [time, delay]);
  return (
    <View pointerEvents="none" style={[styles.origin, style]}>
      {Array.from({ length: DROPS }, (_, i) => <Drop key={i} index={i} reach={reach} time={time} />)}
    </View>
  );
}

function Drop({ index, reach, time }: { index: number; reach: number; time: SharedValue<number> }) {
  // De un lado al otro en abanico; las del centro suben más.
  const side = (index / (DROPS - 1)) * 2 - 1;
  const uneven = ((index * 7) % 5) / 5;
  const size = 8 + 9 * uneven;
  const height = reach * (1 - 0.55 * side * side) * (0.6 + 0.4 * uneven);
  const spread = side * reach * 0.85;
  const move = useAnimatedStyle(() => {
    const s = time.value;
    const slope = 4 * height * (1 - 2 * s);
    return {
      opacity: s === 0 ? 0 : 1 - Math.max(0, s - 0.75) * 4,
      transform: [
        { translateX: spread * s },
        { translateY: -4 * height * s * (1 - s) },
        // La punta de la gota mira hacia donde viene.
        { rotate: `${Math.atan2(-slope, spread) + Math.PI * 1.25}rad` },
      ],
    };
  });
  return <Animated.View style={[styles.drop, { width: size, height: size, left: -size / 2, top: -size / 2, borderRadius: size / 2 }, move]} />;
}

const styles = StyleSheet.create({
  origin: { position: 'absolute', width: 0, height: 0 },
  drop: { position: 'absolute', borderTopLeftRadius: 0, borderWidth: 1.5, borderColor: FOAM_LINE, backgroundColor: FOAM },
});
