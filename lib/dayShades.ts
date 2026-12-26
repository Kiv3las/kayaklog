// Más de lo elegido, más color. Cada tono trae el texto que se lee encima.
const SHADES = {
  light: [['#a9d2fb', '#000'], ['#5aa5f5', '#000'], ['#0b63cf', '#fff']],
  dark: [['#174f8c', '#fff'], ['#3f92e6', '#000'], ['#8cc8ff', '#000']],
} as const;

export const shadesFor = (isDark: boolean) => SHADES[isDark ? 'dark' : 'light'];

// Qué tono le toca a un valor si el más alto es `most`: 0, 1 o 2.
export const shadeOf = (value: number, most: number) => (most > 0 ? Math.max(0, Math.ceil((value / most) * 3) - 1) : 0);
