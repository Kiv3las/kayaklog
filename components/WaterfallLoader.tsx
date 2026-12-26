import React, { useEffect } from 'react';
import { Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing, FadeIn, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../lib/themeContext';
import FallingWater from './FallingWater';
import { FallingKayaker } from './Kayaker';

// Una franja de roca y agua que calza consigo misma: repetida, no tiene fin.
const TILE = { width: 480, height: 569, left: 0.253, right: 0.747 };
const PASS = 1100; // lo que tarda en pasar una franja

// Lo que se ve mientras algo carga: el kayakista cayendo sin fin. Aparece solo si
// la espera se nota, para que lo que carga al tiro no parpadee.
export default function WaterfallLoader({ size = 150, label, showLabel = true, style }: {
  size?: number;
  label?: string;
  showLabel?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const still = useReducedMotion();
  const height = size * 1.16;
  const tile = (size * TILE.height) / TILE.width;
  const pass = useSharedValue(0);

  useEffect(() => {
    if (still) return;
    pass.value = withRepeat(withTiming(1, { duration: PASS, easing: Easing.linear }), -1);
    return () => cancelAnimation(pass);
  }, [still, pass]);

  // La cámara cae con él: el paisaje sube.
  const rising = useAnimatedStyle(() => ({ transform: [{ translateY: -pass.value * tile }] }));
  const shaking = useAnimatedStyle(() => ({
    transform: [
      { translateY: Math.sin(pass.value * Math.PI * 2) * height * 0.03 },
      { rotate: `${Math.sin(pass.value * Math.PI * 4) * 4}deg` },
    ],
  }));

  return (
    <Animated.View
      entering={FadeIn.delay(250).duration(200)}
      accessible={!!label}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={[styles.box, style]}
    >
      <View style={[styles.window, { width: size, height, borderRadius: size * 0.16, borderColor: colors.border }]}>
        <Animated.View style={[styles.rocks, rising]}>
          {/* Cada franja se monta un punto sobre la siguiente: justas, se les ve la unión al moverse. */}
          {[0, 1, 2].map((i) => (
            <Image key={i} source={require('../assets/mascot/falls-tile.webp')} fadeDuration={0} style={{ width: size, height: tile + 1, marginBottom: -1 }} />
          ))}
        </Animated.View>
        <View style={[styles.stream, { left: TILE.left * size }]}>
          <FallingWater width={(TILE.right - TILE.left) * size} height={height} duration={620} up />
        </View>
        <Animated.View style={shaking}><FallingKayaker height={height * 0.78} /></Animated.View>
      </View>
      {label && showLabel && <Text style={[styles.label, { color: colors.textSecondary }]}>{label}</Text>}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', gap: 12 },
  window: { overflow: 'hidden', borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  rocks: { position: 'absolute', left: 0, top: 0 },
  stream: { position: 'absolute', top: 0 },
  label: { fontSize: 15, fontWeight: '600', textAlign: 'center' },
});
