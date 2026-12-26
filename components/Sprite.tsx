import React, { useEffect } from 'react';
import { View, type ImageSourcePropType, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing, cancelAnimation, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';

// Una animación dibujada cuadro a cuadro: todos los cuadros van en una sola
// imagen, en filas, y se muestra uno a la vez.
export interface Sheet {
  source: ImageSourcePropType;
  frames: number;
  columns: number;
  fps: number;
  // Tamaño de un cuadro. Todas las hojas usan la misma escala, así el kayakista
  // mide lo mismo en todas sus poses.
  width: number;
  height: number;
}

export default function Sprite({ sheet, scale, paused = false, style }: {
  sheet: Sheet;
  scale: number;
  paused?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { source, frames, columns, fps } = sheet;
  const width = sheet.width * scale;
  const height = sheet.height * scale;
  const still = useReducedMotion() || paused;
  const clock = useSharedValue(0);
  // Cambia solo al pasar de cuadro, no en cada refresco de la pantalla.
  const frame = useDerivedValue(() => Math.floor(clock.value) % frames);

  useEffect(() => {
    if (still) return;
    clock.value = 0;
    clock.value = withRepeat(withTiming(frames, { duration: (frames / fps) * 1000, easing: Easing.linear }), -1);
    return () => cancelAnimation(clock);
  }, [still, frames, fps, clock]);

  const move = useAnimatedStyle(() => ({
    transform: [
      { translateX: -(frame.value % columns) * width },
      { translateY: -Math.floor(frame.value / columns) * height },
    ],
  }));

  return (
    <View style={[{ width, height, overflow: 'hidden' }, style]}>
      <Animated.Image
        source={source}
        fadeDuration={0}
        resizeMode="stretch"
        style={[{ width: width * columns, height: height * Math.ceil(frames / columns) }, move]}
      />
    </View>
  );
}
