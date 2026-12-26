import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { radius } from '../constants/theme';
import { useTheme } from '../lib/themeContext';

// Opciones lado a lado con una pastilla que se desliza hasta la elegida.
export default function Segmented<T extends string>({ options, value, onChange, tint, style }: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  tint?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const index = options.findIndex((o) => o.value === value);
  const at = useSharedValue(index);
  useEffect(() => { at.value = withSpring(index, { damping: 24, stiffness: 280, mass: 1 }); }, [index, at]);

  const slot = width / options.length;
  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: at.value * slot }] }), [slot]);

  return (
    <View style={[styles.frame, { backgroundColor: colors.border }, style]}>
      <View style={styles.row} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <Animated.View style={[styles.pill, { width: slot, backgroundColor: colors.cardBg }, pill]} />
        {options.map((o) => (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: o.value === value }}
            onPress={() => onChange(o.value)}
            style={styles.segment}
          >
            <Text style={[styles.text, { color: o.value === value ? tint ?? colors.primary : colors.textSecondary }]}>{o.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: radius.sm, padding: 2 },
  row: { flexDirection: 'row' },
  pill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 6 },
  segment: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  text: { fontSize: 14, fontWeight: '600' },
});
