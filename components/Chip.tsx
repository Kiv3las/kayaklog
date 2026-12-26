import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../lib/themeContext';

// Opción que se elige con un toque. El color marca el borde y el fondo, nunca el
// texto: amarillo o celeste sobre blanco no se leen.
export default function Chip({ label, spoken, selected = false, tint, dot, icon, onPress, style }: {
  label: string;
  spoken?: string; // para lectores de pantalla, si la etiqueta sola no basta
  selected?: boolean;
  tint?: string;
  dot?: string;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const color = tint ?? colors.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken ?? label}
      accessibilityState={{ selected }}
      hitSlop={3}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        { borderColor: selected ? color : colors.border, backgroundColor: selected ? `${color}24` : colors.cardBg },
        pressed && styles.pressed,
        style,
      ]}
    >
      {dot && <View style={[styles.dot, { backgroundColor: dot }]} />}
      {icon && <Ionicons name={icon} size={16} color={selected ? color : colors.textSecondary} />}
      <Text numberOfLines={1} style={[styles.text, { color: colors.textPrimary }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 40, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingHorizontal: 13, borderRadius: 20, borderWidth: 1.5,
  },
  pressed: { opacity: 0.6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  text: { flexShrink: 1, fontSize: 15, fontWeight: '600' },
});
