import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import Animated, {
  Easing, FadeInDown, FadeOutUp, ZoomIn, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { useApp } from '../lib/AppContext';
import { countryByCode } from '../lib/countries';
import { formatDisplayDate, todayISO } from '../lib/dates';
import { formatFlowValue } from '../lib/formatFlow';
import { useGoalBeside } from '../lib/goalStore';
import { periodLabel, periodOf } from '../lib/period';
import { bucketsOf, formatMetric, recapOf } from '../lib/season';
import { shareViewAsImage } from '../lib/share';
import { formatTime } from '../lib/stats';
import { WATER_LEVEL_I18N } from '../lib/water';
import { goalText } from '../lib/yearGoal';
import CountUp from '../components/CountUp';
import PeriodDots from '../components/PeriodDots';
import ProgressBar from '../components/ProgressBar';
import ShareCard, { SHARE_CARD_WIDTH } from '../components/ShareCard';
import WaterDrops from '../components/WaterDrops';
import WaterTank from '../components/WaterTank';
import YearDrops from '../components/YearDrops';

const SCENE_MS = 5500;

interface Scene {
  id: string;
  fill: number;   // hasta dónde sube el agua
  spoken: string; // la escena entera, para lectores de pantalla
  body: React.ReactNode;
}

// El resumen de un mes, un año o una semana: escenas que pasan solas mientras el
// agua sube. Tocar avanza (a la izquierda, retrocede) y mantener apretado pausa.
export default function RecapScreen() {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const params = useLocalSearchParams<{ type?: string; start?: string }>();
  const { days, displayName } = useApp();
  const share = useRef<View>(null);

  const type = params.type === 'week' || params.type === 'month' ? params.type : 'year';
  const start = /^\d{4}-\d{2}-\d{2}$/.test(params.start ?? '') ? params.start! : todayISO();
  const period = useMemo(() => periodOf(type, start), [type, start]);
  const recap = useMemo(() => recapOf(days, period), [days, period]);
  const months = useMemo(() => (type === 'year' ? bucketsOf(days, period) : null), [days, period, type, i18n.language]);
  const title = type === 'year' ? t('home.season', { year: start.slice(0, 4) }) : periodLabel(period);
  const lang = i18n.language;
  const { stats, rivers, high, best } = recap;
  // La meta del año aparece solo si la cumpliste: esto es para celebrar.
  const year = Number(period.start.slice(0, 4));
  const goal = useGoalBeside(days, year, todayISO());
  const met = type === 'year' && goal?.year === year && goal.progress?.left === 0 ? goalText(goal.progress, todayISO()) : '';

  const place = (m: { river: string; date: string }) => `${m.river}, ${formatDisplayDate(m.date)}`;
  const lapsLine = [t('stats.laps', { count: stats.laps }), stats.km > 0 && `${formatMetric('km', stats.km, lang)} km`].filter(Boolean).join(' · ');
  const scenes: Scene[] = [
    {
      id: 'days', fill: 0.16,
      spoken: [`${stats.days} ${t('recap.days', { count: stats.days })}`, met, recap.streak > 1 && t('recap.streak', { count: recap.streak })].filter(Boolean).join('. '),
      body: (
        <>
          <CountUp value={stats.days} from={0} format={(v) => `${Math.round(v)}`} style={styles.huge} allowFontScaling={false} />
          <Text style={styles.unit}>{t('recap.days', { count: stats.days })}</Text>
          {met !== '' && <Text style={styles.line}>{met}</Text>}
          {recap.streak > 1 && <Text style={styles.line}>{t('recap.streak', { count: recap.streak })}</Text>}
          <View style={styles.chart}>
            {months ? <YearDrops months={months} width={width - 56} today={todayISO()} /> : <PeriodDots period={period} days={days} />}
          </View>
        </>
      ),
    },
    {
      id: 'time', fill: 0.3,
      spoken: `${stats.timeMinutes > 0 ? `${formatTime(stats.timeMinutes)} ${t('recap.onWater')}. ` : ''}${lapsLine}`,
      body: stats.timeMinutes > 0 ? (
        <>
          <CountUp value={stats.timeMinutes} from={0} format={(v) => formatTime(Math.round(v))} style={styles.big} allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit />
          <Text style={styles.unit}>{t('recap.onWater')}</Text>
          <Text style={styles.line}>{lapsLine}</Text>
        </>
      ) : <Text style={styles.unit}>{lapsLine}</Text>,
    },
    {
      id: 'rivers', fill: 0.44,
      spoken: `${stats.rivers} ${t('recap.rivers', { count: stats.rivers })}: ${rivers.slice(0, 4).map((r) => `${r.name}, ${t('stats.laps', { count: r.laps })}`).join('. ')}`,
      body: (
        <>
          <CountUp value={stats.rivers} from={0} format={(v) => `${Math.round(v)}`} style={styles.big} allowFontScaling={false} />
          <Text style={styles.unit}>{t('recap.rivers', { count: stats.rivers })}</Text>
          {recap.newRivers > 0 && <Text style={styles.line}>{t('recap.newRivers', { count: recap.newRivers })}</Text>}
          <View style={styles.rivers}>
            {rivers.slice(0, 4).map((r, i) => (
              <Animated.View key={`${r.country}-${r.name}`} entering={FadeInDown.delay(250 + i * 140).duration(380)} style={styles.river}>
                <View style={styles.riverTop}>
                  <Text style={styles.riverName} numberOfLines={1}>{countryByCode[r.country]?.flag} {r.name}</Text>
                  <Text style={styles.riverLaps}>{t('stats.laps', { count: r.laps })}</Text>
                </View>
                <ProgressBar value={r.laps / rivers[0].laps} color="#ffffff" track="rgba(255,255,255,0.2)" delay={450 + i * 140} />
              </Animated.View>
            ))}
          </View>
        </>
      ),
    },
  ];
  if (high) {
    scenes.push({
      id: 'high', fill: 0.88,
      spoken: `${t(high.readings > 1 ? 'recap.high' : 'recap.water')}: ${formatFlowValue(high.flow, lang)} m³/s. ${place(high)}`,
      body: (
        <>
          <Text style={styles.lead}>{t(high.readings > 1 ? 'recap.high' : 'recap.water')}</Text>
          <CountUp value={high.flow} from={0} format={(v) => formatFlowValue(high.flow >= 20 ? Math.round(v) : Math.round(v * 10) / 10, lang)} style={styles.huge} allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit />
          <Text style={styles.unit}>m³/s</Text>
          <Text style={styles.line}>{high.level ? `${t(WATER_LEVEL_I18N[high.level] as any)} · ` : ''}{place(high)}</Text>
        </>
      ),
    });
  }
  if (best) {
    scenes.push({
      id: 'best', fill: 0.56,
      spoken: `${t('recap.best')}: ${place(best)}. ${t('stars.label', { count: best.stars })}. ${best.note}`,
      body: (
        <>
          <Text style={styles.lead}>{t('recap.best')}</Text>
          <View style={styles.stars}>
            {Array.from({ length: best.stars }, (_, i) => (
              <Animated.Text key={i} entering={ZoomIn.delay(200 + i * 130).springify().damping(9).stiffness(160).mass(1)} style={styles.star} allowFontScaling={false}>★</Animated.Text>
            ))}
          </View>
          <Text style={styles.unit}>{best.river}</Text>
          <Text style={styles.line}>{formatDisplayDate(best.date)}</Text>
          {!!best.note && <Text style={styles.note} numberOfLines={5}>“{best.note}”</Text>}
        </>
      ),
    });
  }
  const scale = Math.min(1, (width - 40) / SHARE_CARD_WIDTH, (height - insets.top - insets.bottom - 230) / 500);
  scenes.push({
    id: 'card', fill: 0.26, spoken: title,
    body: (
      <View style={{ transform: [{ scale }] }}>
        <ShareCard ref={share} data={{ name: displayName, title, recap, days, period }} />
      </View>
    ),
  });

  // ── Avance ──
  const still = useReducedMotion();
  const [reader, setReader] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isScreenReaderEnabled().then(setReader);
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setReader);
    return () => sub.remove();
  }, []);

  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  const total = scenes.length;
  const scene = scenes[Math.min(index, total - 1)];
  const last = index >= total - 1;
  const manual = still || reader || last;
  const progress = useSharedValue(0);
  const step = useCallback((by: number) => setIndex((i) => Math.min(total - 1, Math.max(0, i + by))), [total]);

  // Todo en el hilo de la interfaz: desde aquí, `progress` todavía tendría el
  // valor de la escena anterior y las siguientes pasarían de largo.
  const playing = useRef(-1);
  useEffect(() => {
    const fresh = playing.current !== index;
    playing.current = index;
    scheduleOnUI(() => {
      'worklet';
      if (fresh) progress.value = 0;
      if (manual) progress.value = 1;
      else if (held) cancelAnimation(progress);
      else {
        progress.value = withTiming(1, { duration: (1 - progress.value) * SCENE_MS, easing: Easing.linear }, (done) => {
          if (done) scheduleOnRN(step, 1);
        });
      }
    });
  }, [index, manual, held, progress, step]);
  useEffect(() => () => cancelAnimation(progress), [progress]);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <LinearGradient colors={['#04203f', '#0a4fa8']} style={StyleSheet.absoluteFill} />
      <WaterTank fill={scene.fill} height={height} color="#2f8fe8" style={StyleSheet.absoluteFill} />

      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel={`${title}. ${t('recap.step', { n: index + 1, total })}`}
        accessibilityValue={{ text: scene.spoken }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
        style={StyleSheet.absoluteFill}
        delayLongPress={220}
        onLongPress={() => {}}
        onPressIn={() => setHeld(true)}
        onPressOut={() => setHeld(false)}
        onPress={(e) => step(e.nativeEvent.locationX < width * 0.3 ? -1 : 1)}
      />

      <Animated.View
        key={scene.id}
        entering={FadeInDown.duration(420)}
        exiting={FadeOutUp.duration(200)}
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.scene, { paddingTop: insets.top + 80, paddingBottom: insets.bottom + (last ? 150 : 60) }]}
      >
        {scene.body}
      </Animated.View>

      {last && <WaterDrops />}

      <View style={[styles.top, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.steps} pointerEvents="none">
          {scenes.map((s, i) => <Step key={s.id} state={i < index ? 'done' : i === index ? 'now' : 'next'} progress={progress} />)}
        </View>
        <View style={styles.header} pointerEvents="box-none">
          <Text accessibilityElementsHidden importantForAccessibility="no" style={styles.title} pointerEvents="none">{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t('recap.close')} onPress={close} hitSlop={6} style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
            <Ionicons name="close" size={26} color="#fff" />
          </Pressable>
        </View>
      </View>

      {last && (
        <Animated.View entering={FadeInDown.delay(350).duration(350)} style={[styles.actions, { paddingBottom: insets.bottom + 16 }]}>
          <Pressable accessibilityRole="button" onPress={() => shareViewAsImage(share)} style={({ pressed }) => [styles.button, styles.main, pressed && styles.pressed]}>
            <Ionicons name="share-outline" size={20} color="#073b82" />
            <Text style={[styles.buttonText, styles.mainText]}>{t('share.button')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={close} style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
            <Text style={styles.buttonText}>{t('saved.done')}</Text>
          </Pressable>
        </Animated.View>
      )}
    </View>
  );
}

function Step({ state, progress }: { state: 'done' | 'now' | 'next'; progress: SharedValue<number> }) {
  const bar = useAnimatedStyle(() => ({ width: `${(state === 'done' ? 1 : state === 'next' ? 0 : progress.value) * 100}%` }), [state]);
  return <View style={styles.step}><Animated.View style={[styles.stepFill, bar]} /></View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#04203f' },
  scene: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  top: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 14 },
  steps: { flexDirection: 'row', gap: 5 },
  step: { flex: 1, height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.3)' },
  stepFill: { height: 4, borderRadius: 2, backgroundColor: '#fff' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  title: { flexShrink: 1, color: '#fff', fontSize: 18, fontWeight: '800', paddingLeft: 4 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  // Sin lineHeight: al ajustarse al ancho, iOS los dejaría ilegibles.
  huge: { color: '#fff', fontSize: 128, marginVertical: -6, fontWeight: '900', letterSpacing: -5, textAlign: 'center' },
  big: { color: '#fff', fontSize: 84, marginVertical: -2, fontWeight: '900', letterSpacing: -3, textAlign: 'center' },
  unit: { color: '#fff', fontSize: 30, fontWeight: '800', letterSpacing: -0.6, textAlign: 'center' },
  lead: { color: '#fff', fontSize: 24, fontWeight: '700', letterSpacing: -0.4, textAlign: 'center' },
  line: { color: '#fff', fontSize: 18, lineHeight: 26, marginTop: 10, textAlign: 'center' },
  chart: { marginTop: 34 },
  rivers: { alignSelf: 'stretch', marginTop: 30, gap: 18 },
  river: { gap: 8 },
  riverTop: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  riverName: { flex: 1, color: '#fff', fontSize: 20, fontWeight: '700' },
  riverLaps: { color: '#fff', fontSize: 16 },
  stars: { flexDirection: 'row', gap: 4, marginVertical: 14 },
  star: { color: '#ffd45c', fontSize: 50, lineHeight: 58 },
  note: {
    marginTop: 22, color: '#fff', fontFamily: Platform.select({ ios: 'Georgia', default: 'serif' }), fontSize: 22, lineHeight: 31, fontStyle: 'italic',
    textAlign: 'center',
  },
  actions: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, gap: 10 },
  button: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.16)' },
  main: { backgroundColor: '#fff' },
  buttonText: { color: '#fff', fontSize: 17, fontWeight: '700' },
  mainText: { color: '#073b82' },
});
