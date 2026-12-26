import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import ConfettiCannon from 'react-native-confetti-cannon';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import Animated, { FadeIn, FadeInDown, ZoomIn, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../lib/themeContext';
import type { Colors } from '../constants/theme';
import { radius, spacing } from '../constants/theme';
import { achievementLabel, type Achievement } from '../lib/achievements';
import type { SavedSummary } from '../lib/celebration';
import type { GoalCountry } from '../lib/riverGoals';
import { formatDisplayDate } from '../lib/dates';
import { formatFlowValue } from '../lib/formatFlow';
import type { Line } from '../lib/mascot';
import { shareViewAsImage } from '../lib/share';
import { formatTime } from '../lib/stats';
import { WATER_LEVEL_I18N } from '../lib/water';
import type { GoalProgress } from '../lib/yearGoal';
import KayakLogo from './KayakLogo';
import KayakerSays from './Kayaker';
import ProgressBar from './ProgressBar';
import WaterTank from './WaterTank';
import WaterfallScene from './WaterfallScene';

// Lo que aparece al guardar una bajada: el kayakista se tira por la cascada, sale
// a flote con un comentario y queda la tarjeta para compartir, con cuánto le falta a
// tu meta del año y el logro que acabas de desbloquear o el que tienes más cerca.
export default function SavedOverlay({ summary, date, goal, onAgain, onDone }: {
  summary: SavedSummary;
  date: string;
  goal: GoalProgress | null; // solo si este día la movió
  onAgain: () => void;
  onDone: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const still = useReducedMotion();
  const card = useRef<View>(null);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const compact = height < 740;
  const [landed, setLanded] = useState(still);
  const land = useCallback(() => setLanded(true), []);

  const reached = goal?.left === 0;
  const lines = useMemo(() => (reached ? [...new Set<Line>(['goalReached', ...summary.lines])] : summary.lines), [reached, summary.lines]);
  // En una pantalla chica no caben las dos cosas: gana el logro nuevo.
  const yearGoal = goal && (reached || !compact || summary.unlocked.length === 0) ? goal : null;

  const title = t(summary.lapNumber === 1 ? 'saved.first' : 'saved.count', { n: summary.lapNumber, river: summary.river });
  const level = summary.level && t(WATER_LEVEL_I18N[summary.level] as any);
  const stats = [
    summary.flow
      ? { value: `${formatFlowValue(summary.flow, i18n.language)} m³/s`, label: level ?? t('saved.water') }
      : level && { value: level, label: t('saved.water') },
    summary.minutes > 0 && { value: formatTime(summary.minutes), label: t('saved.time') },
    summary.km > 0 && { value: formatFlowValue(summary.km, i18n.language), label: 'km' },
  ].filter((s): s is { value: string; label: string } => !!s);

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent onRequestClose={onDone}>
      {!still && <WaterfallScene onLanded={land} />}
      {!landed ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('saved.skip')} onPress={land} style={StyleSheet.absoluteFill} />
      ) : (
        <Animated.View entering={still ? undefined : FadeIn.duration(260)} style={[styles.backdrop, still && styles.solid]} accessibilityViewIsModal>
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}
          >
            <View style={styles.body}>
              {/* Va antes que la tarjeta para asomarse desde atrás de ella. */}
              <Animated.View
                entering={still ? undefined
                  : FadeInDown.delay(180).springify().damping(12).stiffness(170).mass(1)
                    .withInitialValues({ opacity: 0, transform: [{ translateY: 110 }] })}
              >
                <KayakerSays lines={lines} size={compact ? 96 : 128} style={styles.kayaker} />
              </Animated.View>

              <Animated.View entering={still ? undefined : ZoomIn.springify().damping(14).stiffness(170).mass(1)}>
                <View ref={card} collapsable={false} style={styles.card}>
                  <LinearGradient colors={['#3eb1ff', '#0a5dd1']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                  <WaterTank fill={0.3} height={300} color="#ffffff" style={styles.sea} />
                  <View style={styles.brand}>
                    <KayakLogo size={30} />
                    <Text style={styles.wordmark}>KayakLog</Text>
                    <Text style={styles.date}>{formatDisplayDate(date)}</Text>
                  </View>
                  <Text accessibilityRole="header" style={styles.title}>{title}</Text>
                  {summary.stars > 0 && (
                    <Text style={styles.stars} accessibilityLabel={t('stars.label', { count: summary.stars })}>
                      {'★'.repeat(summary.stars)}<Text style={styles.starsLeft}>{'★'.repeat(5 - summary.stars)}</Text>
                    </Text>
                  )}
                  {stats.length > 0 && (
                    <View style={styles.stats}>
                      {stats.map((s) => (
                        <View key={s.label} style={styles.stat}>
                          <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>{s.value}</Text>
                          <Text style={styles.statLabel}>{s.label}</Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              </Animated.View>

              <Animated.View entering={still ? undefined : FadeInDown.delay(250).duration(350)} style={styles.panel}>
                {yearGoal && (
                  <Row
                    icon="flag" color={colors.primary} title={t('goal.of', { year: yearGoal.year })}
                    name={reached ? t('goal.madeIt', { goal: yearGoal.goal }) : t('goal.still', { count: yearGoal.left })}
                    progress={reached ? undefined : { current: yearGoal.done, target: yearGoal.goal }} styles={styles} colors={colors}
                  />
                )}
                {summary.unlocked.slice(0, yearGoal ? 2 : 3).map((a) => (
                  <Goal key={a.id} achievement={a} title={t('saved.unlocked')} place={summary.countries.find((c) => c.code === a.country)} styles={styles} colors={colors} />
                ))}
                {summary.unlocked.length === 0 && summary.next && !compact && !yearGoal && (
                  <Goal achievement={summary.next} title={t('saved.next')} styles={styles} colors={colors} progress />
                )}
                <View style={styles.actions}>
                  <Pressable accessibilityRole="button" onPress={() => shareViewAsImage(card)}
                    style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
                    <Ionicons name="share-outline" size={18} color={colors.primary} />
                    <Text style={styles.buttonText}>{t('share.button')}</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={onAgain} style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
                    <Ionicons name="add" size={18} color={colors.primary} />
                    <Text style={styles.buttonText} numberOfLines={1}>{t('saved.another')}</Text>
                  </Pressable>
                </View>
                <Pressable accessibilityRole="button" onPress={onDone} style={({ pressed }) => [styles.done, pressed && styles.pressed]}>
                  <Text style={styles.doneText}>{t('saved.done')}</Text>
                </Pressable>
              </Animated.View>
            </View>
          </ScrollView>
          {reached && !still && (
            <ConfettiCannon
              count={160} origin={{ x: width / 2, y: -20 }} autoStart fadeOut fallSpeed={3200} explosionSpeed={380}
              colors={['#0a84ff', '#ffb800', '#ff9500', '#ff3b30', '#34c759', '#a855f7']}
            />
          )}
        </Animated.View>
      )}
    </Modal>
  );
}

interface RowLook { styles: ReturnType<typeof makeStyles>; colors: Colors }

function Goal({ achievement: a, title, place, progress = false, ...look }: RowLook & {
  achievement: Achievement;
  title: string;
  place?: GoalCountry; // si es un río, cuántos llevas en su país
  progress?: boolean;
}) {
  const { t } = useTranslation();
  const goal = achievementLabel(a, t);
  return (
    <Row
      icon={a.icon as RowIcon} color={a.color} title={title}
      name={a.group === 'year' ? t('saved.inYear', { goal, year: new Date().getFullYear() }) : goal}
      detail={place && t('saved.countryProgress', { country: place.name, done: place.done, total: place.total })}
      progress={progress ? { current: Math.floor(a.current * 10) / 10, target: a.target } : undefined}
      {...look}
    />
  );
}

type RowIcon = React.ComponentProps<typeof Ionicons>['name'];

// Algo conseguido o, con `progress`, cuánto le falta.
function Row({ icon, color, title, name, detail, progress, styles, colors }: RowLook & {
  icon: RowIcon;
  color: string;
  title: string;
  name: string;
  detail?: string;
  progress?: { current: number; target: number };
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.goal}>
      <View style={[styles.badge, { backgroundColor: progress ? `${color}2E` : color }]}>
        <Ionicons name={icon} size={20} color={progress ? color : '#fff'} />
      </View>
      <View style={styles.goalBody}>
        <Text style={styles.goalTitle}>{title}</Text>
        <Text style={styles.goalName}>{name}</Text>
        {!!detail && <Text style={styles.goalTitle}>{detail}</Text>}
        {progress && (
          <View style={styles.progress}>
            <ProgressBar value={progress.current / progress.target} color={color} track={colors.border} height={7} delay={500} style={styles.bar} />
            <Text style={styles.progressText}>{t('saved.progress', progress)}</Text>
          </View>
        )}
      </View>
      {!progress && <Ionicons name="checkmark-circle" size={24} color={colors.success} />}
    </View>
  );
}

function makeStyles(c: Colors) {
  return StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(3,18,38,0.7)' },
    solid: { backgroundColor: 'rgb(3,18,38)' }, // sin la cascada, detrás está el formulario
    scroll: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
    body: { width: '100%', maxWidth: 420, gap: 12 },
    kayaker: { paddingHorizontal: 4 },
    card: { borderRadius: radius.xl, padding: 22, overflow: 'hidden' },
    sea: { position: 'absolute', left: 0, right: 0, bottom: 0 },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 26 },
    wordmark: { flex: 1, color: '#fff', fontSize: 17, fontWeight: '900', letterSpacing: -0.3 },
    date: { color: 'rgba(255,255,255,0.9)', fontSize: 14, fontWeight: '600' },
    title: {
      color: '#fff', fontFamily: Platform.select({ ios: 'Georgia', default: 'serif' }), fontSize: 33, lineHeight: 40, fontWeight: '700',
    },
    stars: { color: '#ffd45c', fontSize: 24, letterSpacing: 3, marginTop: 10 },
    starsLeft: { color: 'rgba(255,255,255,0.35)' },
    stats: { flexDirection: 'row', marginTop: 26, paddingVertical: 14, borderRadius: radius.lg, backgroundColor: 'rgba(4,42,104,0.34)' },
    stat: { flex: 1, alignItems: 'center', paddingHorizontal: 6 },
    statValue: { color: '#fff', fontSize: 20, fontWeight: '800' },
    statLabel: { color: 'rgba(255,255,255,0.9)', fontSize: 13, marginTop: 2 },
    panel: { gap: 12, padding: spacing.md, borderRadius: radius.xl, backgroundColor: c.cardBg },
    goal: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    badge: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    goalBody: { flex: 1 },
    goalTitle: { fontSize: 13, color: c.textSecondary },
    goalName: { fontSize: 17, fontWeight: '700', color: c.textPrimary },
    progress: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 5 },
    bar: { flex: 1 },
    progressText: { fontSize: 13, color: c.textSecondary, fontVariant: ['tabular-nums'] },
    actions: { flexDirection: 'row', gap: 10 },
    button: {
      flex: 1, minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8,
      borderRadius: radius.md, borderWidth: 1.5, borderColor: c.border,
    },
    buttonText: { flexShrink: 1, fontSize: 15, fontWeight: '600', color: c.primary },
    done: { minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, backgroundColor: c.primary },
    doneText: { fontSize: 16, fontWeight: '700', color: '#fff' },
    pressed: { opacity: 0.6 },
  });
}
