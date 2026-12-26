import { Linking } from 'react-native';
import i18n from './i18n';

// La política de privacidad publicada (docs/index.html), en el idioma de la app.
// Apple exige que se pueda abrir desde aquí.
export function openPrivacy() {
  const lang = i18n.language.startsWith('en') ? 'en' : 'es';
  Linking.openURL(`https://kiv3las.github.io/kayaklog/?lang=${lang}`).catch(() => {});
}
