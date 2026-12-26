import React, { useRef, useState } from 'react';
import { Pressable, TextInput, type TextInputProps } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../lib/themeContext';

// Texto de búsqueda con su propia "x": la del sistema no se ve con la app en
// oscuro y el teléfono en claro. No acepta `value`: reescribir el texto desde
// aquí se comía letras al escribir rápido recién abierta la app.
export default function SearchInput({ onChangeText, ...props }: Omit<TextInputProps, 'value' | 'onChangeText'> & {
  onChangeText: (text: string) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const input = useRef<TextInput>(null);
  const [empty, setEmpty] = useState(!props.defaultValue);

  const change = (text: string) => {
    setEmpty(!text);
    onChangeText(text);
  };
  const clear = () => {
    input.current?.clear();
    change('');
  };

  return (
    <>
      <TextInput
        accessibilityLabel={props.placeholder}
        placeholderTextColor={colors.textSecondary}
        autoCorrect={false}
        {...props}
        ref={input}
        onChangeText={change}
      />
      {!empty && (
        <Pressable accessibilityRole="button" accessibilityLabel={t('flows.clearSearch')} onPress={clear} hitSlop={14}>
          <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
        </Pressable>
      )}
    </>
  );
}
