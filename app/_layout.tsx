import { useEffect, useState, useRef, type ReactNode } from 'react';
import { Stack, useRouter, useSegments, type Href } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AppState, StyleSheet, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import { clearLastNotificationResponse, useLastNotificationResponse } from 'expo-notifications';
import 'react-native-reanimated';
import { AppProvider, useApp } from '../lib/AppContext';
import { ThemeProvider, useTheme } from '../lib/themeContext';
import { RecoveryContext, isResetUrl, readRecovery } from '../lib/recovery';
import { initLanguage } from '../lib/i18n';
import { openAlerts, syncAlerts } from '../lib/flowAlerts';
import { openGoals, sendGoals } from '../lib/goalStore';
import { usePendingFlows } from '../lib/usePendingFlows';
import WaterfallLoader from '../components/WaterfallLoader';

WebBrowser.maybeCompleteAuthSession();

function AuthGate({ session }: { session: boolean }) {
  const segments: readonly string[] = useSegments();
  const router = useRouter();

  useEffect(() => {
    const inAuth = segments[0] === 'auth';
    // Un enlace de recuperación tiene su propia sesión temporal.
    const onReset = inAuth && segments[1] === 'reset';
    if (!session && !inAuth) {
      router.replace('/auth/login' as Href);
    } else if (session && inAuth && !onReset) {
      router.replace('/(tabs)' as Href);
    }
  }, [session, segments]);

  return null;
}

// El formulario solo recibe la autorización del último enlace validado y la
// pierde al salir de la pantalla. Nunca se consulta la sesión de la bitácora.
function PasswordResetLinks({ children }: { children: ReactNode }) {
  const router = useRouter();
  const segments: readonly string[] = useSegments();
  const onReset = segments[0] === 'auth' && segments[1] === 'reset';
  const [recovery, setRecovery] = useState<React.ContextType<typeof RecoveryContext>>(null);
  const request = useRef(0);

  useEffect(() => {
    if (!onReset) {
      request.current++;
      setRecovery(null);
    }
  }, [onReset]);

  useEffect(() => {
    const handle = async (url: string | null) => {
      if (!url || !isResetUrl(url)) return;
      const id = ++request.current;
      setRecovery(undefined);
      router.replace('/auth/reset' as Href);
      const result = await readRecovery(url).catch(() => null);
      if (id === request.current) setRecovery(result);
    };
    const first = request.current;
    void Linking.getInitialURL().then((url) => { if (request.current === first) void handle(url); });
    const sub = Linking.addEventListener('url', (e) => { void handle(e.url); });
    return () => { request.current++; sub.remove(); };
  }, [router]);

  return <RecoveryContext.Provider value={recovery}>{children}</RecoveryContext.Provider>;
}

// Aparte para que un cambio en los días no vuelva a dibujar toda la navegación.
function PendingFlows() {
  usePendingFlows();
  return null;
}

// Mantiene al día los avisos de caudal y, al tocar uno, abre su río.
function FlowAlerts() {
  const { user } = useApp();
  const router = useRouter();
  useEffect(() => { void openAlerts(user?.id ?? null); }, [user]);
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => { if (state === 'active') void syncAlerts(); });
    return () => listener.remove();
  }, []);

  const station = useLastNotificationResponse()?.notification.request.content.data?.station;
  useEffect(() => {
    if (!user || typeof station !== 'string') return;
    clearLastNotificationResponse(); // o se abriría otra vez en el próximo arranque
    router.navigate({ pathname: '/flow-station', params: { station } });
  }, [user, station, router]);
  return null;
}

// Trae la meta del año de la cuenta y manda la que cambiaste sin señal.
function YearGoals() {
  const { user } = useApp();
  useEffect(() => { void openGoals(user); }, [user]);
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => { if (state === 'active') void sendGoals(); });
    return () => listener.remove();
  }, []);
  return null;
}

function RootContent() {
  const { colors } = useTheme();
  const { user, isLoading } = useApp();
  const [i18nReady, setI18nReady] = useState(false);

  useEffect(() => {
    initLanguage().then(() => setI18nReady(true));
  }, []);

  if ((!user && isLoading) || !i18nReady) {
    return (
      <View style={[styles.splash, { backgroundColor: colors.bg }]}>
        <WaterfallLoader />
      </View>
    );
  }

  return (
    <PasswordResetLinks>
      <AuthGate session={!!user} />
      <PendingFlows />
      <YearGoals />
      {/* Sin este fondo, en modo oscuro se asoma un gris claro al cambiar de pantalla. */}
      <Stack screenOptions={{ contentStyle: { backgroundColor: colors.bg } }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="auth" options={{ headerShown: false }} />
        <Stack.Screen name="settings" options={{ presentation: 'modal', headerShown: false }} />
        <Stack.Screen name="map" options={{ headerShown: false }} />
        <Stack.Screen name="achievements" options={{ headerShown: false }} />
        <Stack.Screen name="river" options={{ headerShown: false }} />
        <Stack.Screen name="flow-station" options={{ headerShown: false }} />
        <Stack.Screen
          name="goal"
          options={{
            presentation: 'formSheet', sheetAllowedDetents: 'fitToContents', sheetGrabberVisible: true, sheetCornerRadius: 24,
            headerShown: false, contentStyle: { backgroundColor: colors.cardBg },
          }}
        />
        <Stack.Screen name="recap" options={{ presentation: 'fullScreenModal', animation: 'fade', headerShown: false }} />
      </Stack>
      <FlowAlerts />
    </PasswordResetLinks>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <ThemeProvider>
        <AppProvider>
          <RootContent />
        </AppProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  splash: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
