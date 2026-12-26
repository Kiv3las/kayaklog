import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { SlideOutLeft, interpolate, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import type { Line } from '../lib/mascot';
import KayakerSays from './Kayaker';

const SIZE = 124;
const WAIT = 1100;  // deja ver la pantalla antes de hablar
const STAY = 7000;  // lo que se queda antes de volver a esconderse

const AWAY = 0, PEEK = 1, OUT = 2;

// El kayakista se asoma por el costado, dice lo suyo y se va escondiendo hasta
// dejar solo media cara. Al tocarlo sale con otra frase; la X lo despide.
export default function PeekingKayaker({ lines, here, onClose }: {
  lines: Line[];
  here: boolean; // la pantalla está a la vista
  onClose: () => void;
}) {
  const [talking, setTalking] = useState(false);
  const hide = useRef<ReturnType<typeof setTimeout>>(undefined);
  const said = useRef('');
  const topic = lines.join();

  const talk = () => {
    setTalking(true);
    clearTimeout(hide.current);
    hide.current = setTimeout(() => setTalking(false), STAY);
  };

  // Sale por su cuenta solo si tiene algo nuevo que decir; si no, se queda asomado.
  useEffect(() => {
    if (!here) return;
    const start = said.current === topic ? undefined : setTimeout(() => {
      said.current = topic;
      talk();
    }, WAIT);
    return () => {
      clearTimeout(start);
      clearTimeout(hide.current);
      setTalking(false);
    };
  }, [here, topic]);

  const place = !here ? AWAY : talking ? OUT : PEEK;
  const at = useSharedValue(AWAY);
  useEffect(() => { at.value = withSpring(place, { damping: 15, stiffness: 150, mass: 1 }); }, [place, at]);
  const slide = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(at.value, [AWAY, PEEK, OUT], [-SIZE - 30, -SIZE * 0.6, 0]) },
      { rotate: `${interpolate(at.value, [AWAY, PEEK, OUT], [0, 12, 0])}deg` },
    ],
  }));

  return (
    <Animated.View pointerEvents="box-none" exiting={SlideOutLeft.duration(260)} style={styles.corner}>
      <Animated.View pointerEvents="box-none" style={[styles.kayaker, slide]}>
        <KayakerSays lines={lines} size={SIZE} paused={!here} quiet={!talking} onTap={talk} onClose={onClose} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // A la izquierda del botón +, que sobresale en el centro de las pestañas.
  corner: { position: 'absolute', left: 4, right: 16, bottom: 10 },
  kayaker: { alignItems: 'flex-start', transformOrigin: 'left bottom' },
});
