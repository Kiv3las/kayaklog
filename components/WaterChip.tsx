import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../lib/themeContext';
import { formatFlowValue } from '../lib/formatFlow';
import type { Lap } from '../lib/types';
import { isWaiting, WATER_LEVEL_COLOR, WATER_LEVEL_I18N } from '../lib/water';

// El agua de una bajada: "Medio · 72 m³/s". En los ríos sin umbrales conocidos
// queda solo el número, y si se guardó sin señal, que el caudal viene después.
// El color va en el fondo: el texto se lee al sol, en la orilla.
export default function WaterChip({ lap }: { lap: Pick<Lap, 'flow' | 'waterLevel' | 'flowPending'> }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const { flow, waterLevel: level } = lap;
  const waiting = isWaiting(lap);
  if (!level && !flow && !waiting) return null;
  const color = level ? WATER_LEVEL_COLOR[level] : flow ? colors.primary : colors.textSecondary;
  return (
    <View style={[styles.chip, { backgroundColor: `${color}33` }]}>
      <Text style={[styles.text, { color: waiting ? colors.textSecondary : colors.textPrimary }]}>
        💧 {[
          level && t(WATER_LEVEL_I18N[level] as any),
          flow ? `${formatFlowValue(flow, i18n.language)} m³/s` : waiting && t('water.pending'),
        ].filter(Boolean).join(' · ')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  text: { fontSize: 11, fontWeight: '700' },
});
