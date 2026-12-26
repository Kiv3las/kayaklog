import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  ZoomIn, ZoomOut, useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../lib/themeContext';
import { moodOf, type Line, type Mood } from '../lib/mascot';
import Sprite, { type Sheet } from './Sprite';

// El kayakista de la app: su cara, un Dragorossi Naga y equipo Hiko. Los dibujos
// originales están en design/mascota/poses.
const MOODS: Record<Mood, Sheet> = {
  calm: { source: require('../assets/mascot/calm.webp'), frames: 36, columns: 6, fps: 12, width: 1920, height: 1754 },
  cheer: { source: require('../assets/mascot/cheer.webp'), frames: 24, columns: 6, fps: 8, width: 1869, height: 1794 },
  tease: { source: require('../assets/mascot/tease.webp'), frames: 36, columns: 6, fps: 12, width: 1914, height: 1777 },
  wait: { source: require('../assets/mascot/wait.webp'), frames: 36, columns: 6, fps: 12, width: 1743, height: 1840 },
};

// Cayendo por la cascada, visto de frente.
const FALLING: Sheet = { source: require('../assets/mascot/fall.webp'), frames: 12, columns: 6, fps: 16, width: 1104, height: 1956 };

export function FallingKayaker({ height }: { height: number }) {
  return <Sprite sheet={FALLING} scale={height / FALLING.height} />;
}

const WIDEST = Math.max(...Object.values(MOODS).map((s) => s.width));
const TALLEST = Math.max(...Object.values(MOODS).map((s) => s.height));

// El kayakista solo. `size` es el ancho; el espacio que ocupa no cambia con la pose.
export function Kayaker({ mood, size, paused }: { mood: Mood; size: number; paused?: boolean }) {
  const scale = size / WIDEST;
  return (
    <View style={{ width: size, height: TALLEST * scale, alignItems: 'center', justifyContent: 'flex-end' }}>
      <Sprite key={mood} sheet={MOODS[mood]} scale={scale} paused={paused} />
    </View>
  );
}

// El kayakista con su globo. Al tocarlo salta y pasa a la frase siguiente.
export default function KayakerSays({ lines, size = 124, paused, quiet, onTap, onClose, style }: {
  lines: Line[];
  size?: number;
  paused?: boolean;
  quiet?: boolean;       // sin globo
  onTap?: () => void;
  onClose?: () => void;  // con esto el globo lleva una X
  style?: StyleProp<ViewStyle>;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const still = useReducedMotion();
  const [turn, setTurn] = useState(0);
  const line = lines[turn % lines.length];
  const text = t(`mascot.lines.${line}`);

  // Con otras frases se parte de la primera.
  const topic = lines.join();
  useEffect(() => setTurn(0), [topic]);

  const hop = useSharedValue(0);
  const jump = useAnimatedStyle(() => ({
    transform: [{ translateY: -14 * hop.value }, { scaleX: 1 - 0.05 * hop.value }, { scaleY: 1 + 0.05 * hop.value }],
  }));
  const next = () => {
    setTurn(turn + 1);
    onTap?.();
    if (!still) hop.value = withSequence(withTiming(1, { duration: 110 }), withSpring(0, { damping: 9, stiffness: 260, mass: 1 }));
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('mascot.says', { line: text })}
      accessibilityHint={lines.length > 1 ? t('mascot.another') : undefined}
      accessibilityLiveRegion="polite"
      // Dentro de un botón, un lector de pantalla no llega a la X: se la ofrece como acción.
      accessibilityActions={onClose ? [{ name: 'close', label: t('mascot.close') }] : undefined}
      onAccessibilityAction={onClose}
      onPress={next}
      style={[styles.row, style]}
    >
      <Animated.View style={jump}>
        <Kayaker mood={moodOf(line)} size={size} paused={paused} />
      </Animated.View>
      {!quiet && <Animated.View
        key={`${topic}-${turn}`}
        entering={ZoomIn.springify().damping(13).stiffness(230).mass(1)}
        exiting={ZoomOut.duration(120)}
        style={[styles.bubble, { backgroundColor: colors.cardBg, borderColor: colors.border }]}
      >
        <View style={styles.tailBox}><View style={[styles.tail, { backgroundColor: colors.cardBg, borderColor: colors.border }]} /></View>
        <Text style={[styles.text, { color: colors.textPrimary }]}>{text}</Text>
        {onClose && (
          <Pressable onPress={onClose} hitSlop={8} style={styles.close}>
            <Ionicons name="close" size={18} color={colors.textSecondary} />
          </Pressable>
        )}
      </Animated.View>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  bubble: {
    flexShrink: 1, flexDirection: 'row', borderWidth: 1.5, borderRadius: 18, paddingVertical: 12, paddingHorizontal: 16,
    transformOrigin: 'left center',
  },
  // Un cuadrado girado del que solo se ve la punta: tapa el borde del globo donde nace.
  tailBox: { position: 'absolute', left: -7.5, top: 0, bottom: 0, justifyContent: 'center' },
  tail: {
    width: 13, height: 13, borderLeftWidth: 1.5, borderBottomWidth: 1.5, borderBottomLeftRadius: 3, transform: [{ rotate: '45deg' }],
  },
  text: { flexShrink: 1, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  // Se come el relleno del globo para que sea fácil de tocar.
  close: { width: 36, marginVertical: -12, marginRight: -14, paddingTop: 13, alignItems: 'center' },
});
