import React, { useEffect, useRef, type ComponentProps, type ReactNode } from 'react';
import { Pressable, StyleSheet, type PressableProps } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { Tabs, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useTheme } from '../../lib/themeContext';
import { openLog } from '../../lib/logIntent';
import { timeToFall } from '../../lib/mascot';
import PassingFall, { type PassingFallHandle } from '../../components/PassingFall';

type IoniconsName = ComponentProps<typeof Ionicons>['name'];
type TabOptions = Exclude<ComponentProps<typeof Tabs.Screen>['options'], undefined | ((...args: any[]) => unknown)>;
type TabButtonProps = Parameters<NonNullable<TabOptions['tabBarButton']>>[0];

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

// Cuánto está hundido un botón, de 0 a 1: baja al tocarlo y vuelve de un salto.
function usePress() {
  const press = useSharedValue(0);
  return {
    press,
    handlers: {
      onPressIn: () => { press.value = withTiming(1, { duration: 90 }); },
      // La masa por defecto (4) lo dejaría rebotando varios segundos.
      onPressOut: () => { press.value = withSpring(0, { damping: 13, stiffness: 320, mass: 1 }); },
    },
  };
}

function TabButton({ children, style, ...props }: TabButtonProps) {
  const { press, handlers } = usePress();
  const dip = useAnimatedStyle(() => ({ transform: [{ scale: 1 - press.value * 0.16 }] }));
  return (
    <AnimatedPressable {...(props as PressableProps)} {...handlers} style={[style, dip]}>
      {children}
    </AnimatedPressable>
  );
}

function TabIcon({ name, focused, outlineName }: { name: IoniconsName; focused: boolean; outlineName: IoniconsName }) {
  const { colors } = useTheme();
  return <Ionicons name={focused ? name : outlineName} size={24} color={focused ? colors.primary : colors.textTertiary} />;
}

function AddTabButton() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const { press, handlers } = usePress();
  const dip = useAnimatedStyle(() => ({ transform: [{ scale: 1 - press.value * 0.12 }] }));
  const turn = useAnimatedStyle(() => ({ transform: [{ rotate: `${press.value * 90}deg` }] }));
  return (
    <Pressable
      style={styles.addBtn}
      onPress={() => openLog(router)}
      accessibilityRole="button"
      accessibilityLabel={t('newDay')}
      {...handlers}
    >
      <Animated.View style={[styles.addBtnCircle, { backgroundColor: colors.primary, shadowColor: colors.primary }, dip]}>
        <Animated.View style={turn}>
          <Ionicons name="add" size={32} color="#fff" />
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
}

// Una pestaña entra desde el lado en que está; el formulario sube. No se usa la
// animación del navegador porque al cerrar el formulario dejaba la pestaña en negro.
// `side`: 0 si es la visible; si no, -1 o 1 según a qué lado de ella está.
function Scene({ side, from, rises, children }: { side: number; from: number; rises: boolean; children: ReactNode }) {
  // Con movimiento reducido no entra desde ningún lado: partir afuera sería un parpadeo en negro.
  const still = useReducedMotion();
  const away = useSharedValue(side || (still ? 0 : from));
  // Aquí y no con un SafeAreaView en cada pestaña: ese se entera del espacio de la
  // barra de estado después de aparecer, y el título daba un salto. El formulario
  // lo maneja solo.
  const { top } = useSafeAreaInsets();
  useEffect(() => {
    away.value = side || withTiming(0, { duration: 240, easing: Easing.out(Easing.cubic) });
  }, [side, away]);
  const style = useAnimatedStyle(() => ({
    opacity: 1 - Math.abs(away.value),
    transform: [{ translateX: rises ? 0 : away.value * 36 }, { translateY: rises ? Math.abs(away.value) * 120 : 0 }],
  }));
  return <Animated.View style={[styles.scene, !rises && { paddingTop: top }, style]}>{children}</Animated.View>;
}

const renderScene: ComponentProps<typeof Tabs>['screenLayout'] = ({ route, navigation, children }) => {
  const { index, routes, history } = navigation.getState();
  const place = routes.findIndex((r) => r.key === route.key);
  // La pestaña anterior dice de dónde entra una que se abre por primera vez.
  const last = history.at(-2);
  const previous = last ? routes.findIndex((r) => r.key === last.key) : place;
  return (
    <Scene side={Math.sign(place - index)} from={Math.sign(place - previous)} rises={route.name === 'add'}>
      {children}
    </Scene>
  );
};

export default function TabLayout() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const fall = useRef<PassingFallHandle>(null);

  return (
    <>
      <Tabs
        // De vez en cuando, al cambiar de pestaña, el kayakista se tira por una cascada.
        screenListeners={({ navigation }) => ({
          tabPress: () => { if (!navigation.isFocused() && timeToFall()) fall.current?.go(); },
        })}
        // Cerrar el registro vuelve a la pestaña donde estabas, no siempre a Inicio.
        backBehavior="history"
        screenLayout={renderScene}
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: colors.bg },
          tabBarButton: (props) => <TabButton {...props} />,
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.textTertiary,
          tabBarStyle: {
            borderTopColor: colors.border,
            backgroundColor: colors.cardBg,
            overflow: 'visible',
          },
        }}
      >
        <Tabs.Screen name="index" options={{ title: t('tabs.home'), tabBarIcon: ({ focused }) => <TabIcon name="home" focused={focused} outlineName="home-outline" /> }} />
        <Tabs.Screen name="log" options={{ title: t('tabs.log'), tabBarIcon: ({ focused }) => <TabIcon name="list" focused={focused} outlineName="list-outline" /> }} />
        <Tabs.Screen
          name="add"
          options={{
            title: '',
            tabBarButton: () => <AddTabButton />,
            // El formulario usa toda la pantalla y se sale con "Cerrar".
            tabBarStyle: { display: 'none' },
          }}
        />
        <Tabs.Screen name="stats" options={{ title: t('tabs.stats'), tabBarIcon: ({ focused }) => <TabIcon name="bar-chart" focused={focused} outlineName="bar-chart-outline" /> }} />
        <Tabs.Screen name="rivers" options={{ title: t('tabs.rivers'), tabBarIcon: ({ focused }) => <TabIcon name="water" focused={focused} outlineName="water-outline" /> }} />
      </Tabs>
      <PassingFall ref={fall} />
    </>
  );
}

const styles = StyleSheet.create({
  scene: { flex: 1 },
  addBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', top: -16 },
  addBtnCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.45,
    shadowRadius: 8,
    elevation: 10,
  },
});
