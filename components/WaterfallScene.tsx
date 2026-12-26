import React, { useEffect } from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import FallingWater from './FallingWater';
import { FallingKayaker } from './Kayaker';
import Splash from './Splash';

// El dibujo y dónde están en él la cascada, la espuma y el punto donde cae, en
// fracciones. Se hunde bajo la espuma hasta que no se asoma ni el casco.
const PICTURE = { width: 1080, height: 1920, left: 0.352, right: 0.648, foam: 0.745, landing: 0.8, sunk: 0.84 };

const START = 250; // lo que tarda en aparecer la pantalla
const FALL = 900;
const SINK = 480;  // bajo la espuma, antes de salir a flote

// Una cascada a pantalla completa por la que se tira el kayakista. Avisa cuando
// ya cayó; el agua sigue corriendo de fondo.
export default function WaterfallScene({ onLanded }: { onLanded: () => void }) {
  const screen = useWindowDimensions();
  // Cubre la pantalla apoyada abajo: la poza siempre se ve.
  const scale = Math.max(screen.width / PICTURE.width, screen.height / PICTURE.height);
  const width = PICTURE.width * scale;
  const height = PICTURE.height * scale;
  const top = screen.height - height;
  const stream = (PICTURE.right - PICTURE.left) * width;
  const tall = Math.min(screen.height * 0.36, stream * 2);

  const fall = useSharedValue(0);
  const foam = useSharedValue(0);
  useEffect(() => {
    fall.value = withDelay(START, withTiming(1, { duration: FALL, easing: Easing.in(Easing.quad) }));
    foam.value = withDelay(START + FALL - 60, withSequence(
      withTiming(1, { duration: 90 }),
      withSpring(0, { damping: 9, stiffness: 170, mass: 1 }),
    ));
    const timer = setTimeout(onLanded, START + FALL + SINK);
    return () => clearTimeout(timer);
  }, []); // solo al aparecer: que `onLanded` cambie no es para caer de nuevo

  const from = -top - tall;
  const to = PICTURE.sunk * height;
  const falling = useAnimatedStyle(() => ({
    transform: [
      { translateY: from + (to - from) * fall.value },
      { rotate: `${Math.sin(fall.value * 9) * 5}deg` },
    ],
  }));
  const burst = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.16 * Math.max(0, foam.value) }] }));

  return (
    <View style={[styles.picture, { left: (screen.width - width) / 2, top, width, height }]}>
      <Image source={require('../assets/mascot/waterfall.webp')} fadeDuration={0} style={{ width, height }} />
      <View style={[styles.stream, { left: PICTURE.left * width }]}>
        <FallingWater width={stream} height={height * 0.8} />
      </View>
      <Animated.View style={[styles.faller, falling]}><FallingKayaker height={tall} /></Animated.View>
      <Animated.Image
        source={require('../assets/mascot/foam.webp')}
        fadeDuration={0}
        style={[styles.foam, { top: PICTURE.foam * height, width, height: (1 - PICTURE.foam) * height }, burst]}
      />
      <Splash reach={screen.height * 0.24} delay={START + FALL - 40} style={{ left: width / 2, top: PICTURE.landing * height }} />
    </View>
  );
}

const styles = StyleSheet.create({
  picture: { position: 'absolute' },
  stream: { position: 'absolute', top: 0 },
  faller: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' },
  foam: { position: 'absolute', left: 0, transformOrigin: '50% 30%' },
});
