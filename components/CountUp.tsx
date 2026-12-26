import React, { useEffect, useRef, useState } from 'react';
import { Text, type TextProps } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

// Un número que rueda desde el valor anterior hasta el nuevo. Para lectores de
// pantalla, quien lo use pone el valor final en la etiqueta del bloque.
export default function CountUp({ value, from = value, format, duration = 550, ...props }: Omit<TextProps, 'children'> & {
  value: number;
  from?: number; // desde dónde parte al aparecer
  format: (value: number) => string;
  duration?: number;
}) {
  const still = useReducedMotion();
  const [shown, setShown] = useState(still ? value : from);
  const at = useRef(shown);

  useEffect(() => {
    const start = at.current;
    const show = (next: number) => { at.current = next; setShown(next); };
    if (still || start === value) { show(value); return; }
    const began = Date.now();
    let frame = requestAnimationFrame(function step() {
      const p = Math.min(1, (Date.now() - began) / duration);
      show(p === 1 ? value : start + (value - start) * (1 - (1 - p) ** 3));
      if (p < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value, still, duration]);

  return <Text {...props}>{format(shown)}</Text>;
}
