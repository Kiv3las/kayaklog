import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View, type StyleProp, type TextStyle } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../lib/themeContext';
import { formatFlowValue } from '../lib/formatFlow';
import { parseNumber } from '../lib/logForm';

// Número que se escribe a mano. Mientras lo editas conserva tu texto tal cual:
// si se guardara a cada tecla, "2," volvería a "2" y "2,5" terminaría en 25.
export default function NumberField({ value, onChange, onDone, label, max, decimals = false, inline = false, placeholder = '0', style }: {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  onDone?: () => void;
  label: string;
  max: number;
  decimals?: boolean;
  inline?: boolean; // ocupa solo lo que mide el número, para ir dentro de una frase
  placeholder?: string;
  style?: StyleProp<TextStyle>;
}) {
  const { colors } = useTheme();
  const { t, i18n } = useTranslation();
  const [typed, setTyped] = useState<string | null>(null);

  // Sin separador de miles, que al editar se confundiría con el decimal.
  const plain = value ? String(value).replace('.', i18n.language.startsWith('es') ? ',' : '.') : '';
  const shown = typed ?? (value ? formatFlowValue(value, i18n.language) : '');

  const input = (
    <TextInput
      style={[{ color: colors.textPrimary }, style, inline && styles.overlay]}
      accessibilityLabel={label}
      value={shown}
      placeholder={placeholder}
      placeholderTextColor={colors.textTertiary}
      keyboardType={decimals ? 'decimal-pad' : 'number-pad'}
      inputAccessoryViewButtonLabel={t('add.done')} // el teclado numérico de iOS no trae cómo cerrarse
      maxLength={9}
      selectTextOnFocus
      onFocus={() => setTyped(plain)}
      onChangeText={(text) => {
        setTyped(text);
        const number = parseNumber(text);
        onChange(number === undefined ? undefined : Math.min(max, decimals ? number : Math.round(number)));
      }}
      onBlur={() => {
        setTyped(null);
        onDone?.();
      }}
    />
  );
  if (!inline) return input;
  // En iOS un campo no se encoge cuando su texto se acorta: el ancho lo da un
  // texto invisible igual.
  return (
    <View>
      <Text style={[style, styles.ruler]} accessible={false} accessibilityElementsHidden importantForAccessibility="no">
        {shown || placeholder}
      </Text>
      {input}
    </View>
  );
}

const styles = StyleSheet.create({
  ruler: { opacity: 0, paddingRight: 3 },
  // Sobresale arriba y abajo para que sea fácil de tocar.
  overlay: { position: 'absolute', left: 0, right: 0, top: -9, bottom: -9 },
});
