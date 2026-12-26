import React, { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Animated, {
  useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '../lib/themeContext';

const STAR_PATH = 'M12 2 L15.09 8.26 L22 9.27 L17 14.14 L18.18 21.02 L12 17.77 L5.82 21.02 L7 14.14 L2 9.27 L8.91 8.26 Z';

// Estrellas que saltan una tras otra al marcarlas. Tocar la misma las borra.
export default function StarRating({ value, onChange, size = 32 }: {
  value: number;
  onChange: (n: number) => void;
  size?: number;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.row}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Pressable
          key={i}
          onPress={() => onChange(value === i ? 0 : i)}
          accessibilityRole="button"
          accessibilityLabel={t('stars.label', { count: i })}
          accessibilityState={{ selected: i <= value }}
          style={styles.star}
        >
          <Star filled={i <= value} order={i} size={size} />
        </Pressable>
      ))}
    </View>
  );
}

function Star({ filled, order, size }: { filled: boolean; order: number; size: number }) {
  const { colors } = useTheme();
  const still = useReducedMotion();
  const scale = useSharedValue(1);
  const before = useRef(filled);

  useEffect(() => {
    if (filled && !before.current && !still) {
      scale.value = withDelay(order * 35, withSequence(withTiming(1.35, { duration: 90 }), withSpring(1, { damping: 12, stiffness: 260, mass: 1 })));
    }
    before.current = filled;
  }, [filled, order, still, scale]);

  const jump = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <Animated.View style={jump}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path
          d={STAR_PATH}
          fill={filled ? colors.starGold : 'transparent'}
          stroke={filled ? colors.starBorder : colors.textTertiary}
          strokeWidth={1.5}
        />
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  star: { paddingHorizontal: 3, minHeight: 44, justifyContent: 'center' },
});
