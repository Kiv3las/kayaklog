import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';
import { formatDayMonth, monthName } from '../lib/dates';
import { shadesFor } from '../lib/dayShades';
import type { RaceDay } from '../lib/season';
import { useTheme } from '../lib/themeContext';

const HEIGHT = 150;
const LEFT = 31;   // los números de la izquierda, hasta tres cifras
const TOP = 8;     // aire para el punto más alto
const BEFORE = '#8e8e93';

const unroll = (width: number) => () => {
  'worklet';
  return { initialValues: { width: 0 }, animations: { width: withTiming(width, { duration: 900, easing: Easing.out(Easing.cubic) }) } };
};

// Escalones: el total no cambia hasta el día en que remas.
function stairs(values: (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  let d = `M${x(0)} ${y(0)}`;
  let level = 0;
  let end = 0;
  values.forEach((value, i) => {
    if (value === null) return;
    end = i;
    if (value !== level) { d += `H${x(i)}V${y(value)}`; level = value; }
  });
  return `${d}H${x(end)}`;
}

// Este año contra el anterior y contra la meta: cuántos días llevabas en cada
// fecha. Pasar el dedo muestra cualquier otra.
export default function YearRace({ race, year, goal, width }: { race: RaceDay[]; year: number; goal?: number; width: number }) {
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const calm = useReducedMotion();
  const mine = shadesFor(isDark)[2][0];
  const [picked, setPicked] = useState<number | null>(null);
  const last = useSharedValue(-1);

  const reached = race.filter((day) => day.now !== null).length - 1; // hasta hoy
  const plot = width - LEFT - 6;
  const rival = race[race.length - 1].before > 0;
  const most = Math.max(1, race[race.length - 1].before, race[reached]?.now ?? 0, goal ?? 0);
  const tick = [1, 2, 5, 10, 20, 25, 50, 100].find((n) => most / n <= 4) ?? 100;
  const top = Math.ceil(most / tick) * tick;
  const x = (i: number) => LEFT + (i / (race.length - 1)) * plot;
  const y = (value: number) => TOP + (1 - value / top) * (HEIGHT - TOP - 1);

  const lines = useMemo(() => {
    const now = stairs(race.map((day) => day.now), x, y);
    return { now, area: `${now}V${y(0)}H${x(0)}Z`, before: rival ? stairs(race.map((day) => day.before), x, y) : '' };
  }, [race, width, top]);

  const slide = useMemo(() => Gesture.Pan()
    .activeOffsetX([-6, 6])
    .failOffsetY([-12, 12])
    .onStart(() => { last.value = -1; })
    .onUpdate((e) => {
      const at = Math.min(race.length - 1, Math.max(0, Math.round(((e.x - LEFT) / plot) * (race.length - 1))));
      if (at === last.value) return;
      last.value = at;
      scheduleOnRN(setPicked, at);
    })
    .onFinalize(() => { scheduleOnRN(setPicked, null); }), [race.length, plot, last]);

  const at = picked ?? Math.max(0, reached);
  const day = race[at];
  const key = [
    { name: `${year}`, value: day.now, color: mine },
    ...(rival ? [{ name: `${year - 1}`, value: day.before, color: BEFORE }] : []),
  ];

  return (
    <View accessible accessibilityLabel={`${formatDayMonth(race[Math.max(0, reached)].date)}. ${key.map((k) => `${k.name}: ${k.value ?? 0}`).join('. ')}${goal ? `. ${t('goal.line', { goal })}` : ''}`}>
      <View style={styles.legend}>
        {key.map((k) => (
          <View key={k.name} style={styles.key}>
            <View style={[styles.swatch, { backgroundColor: k.color }]} />
            <Text style={[styles.name, { color: colors.textSecondary }]}>{k.name}</Text>
            <Text style={[styles.value, { color: colors.textPrimary }]}>{k.value ?? '–'}</Text>
          </View>
        ))}
        <Text style={[styles.date, { color: colors.textSecondary }]}>{t('stats.upTo', { date: formatDayMonth(day.date) })}</Text>
      </View>
      <GestureDetector gesture={slide}>
        <View style={{ height: HEIGHT + 20 }}>
          <Svg width={width} height={HEIGHT} style={styles.layer}>
            {Array.from({ length: top / tick + 1 }, (_, i) => (
              <Line key={i} x1={LEFT} x2={width} y1={y(i * tick)} y2={y(i * tick)} stroke={colors.border} strokeWidth={StyleSheet.hairlineWidth} />
            ))}
          </Svg>
          {Array.from({ length: top / tick + 1 }, (_, i) => (
            <Text key={i} style={[styles.tick, { top: y(i * tick) - 8, color: colors.textSecondary }]} allowFontScaling={false} numberOfLines={1}>{i * tick}</Text>
          ))}
          <Animated.View key={race[0].date} entering={calm ? undefined : unroll(width)} style={[styles.layer, styles.clip, { width, height: HEIGHT }]}>
            <Svg width={width} height={HEIGHT}>
              <Path d={lines.before} fill="none" stroke={BEFORE} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              <Path d={lines.area} fill={mine} fillOpacity={0.13} />
              <Path d={lines.now} fill="none" stroke={mine} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
            </Svg>
          </Animated.View>
          {goal !== undefined && (
            <>
              <Svg width={width} height={HEIGHT} style={styles.layer} pointerEvents="none">
                <Line x1={LEFT} x2={width} y1={y(goal)} y2={y(goal)} stroke={colors.textPrimary} strokeWidth={1.5} strokeDasharray="5 4" />
              </Svg>
              {/* Bajo la línea, a la izquierda: en enero todavía no hay nada que tape. */}
              <Text style={[styles.goal, { top: y(goal) + (y(goal) > HEIGHT - 24 ? -20 : 3), color: colors.textPrimary }]} allowFontScaling={false}>
                {t('goal.line', { goal })}
              </Text>
            </>
          )}
          <Svg width={width} height={HEIGHT} style={styles.layer} pointerEvents="none">
            <Line x1={x(at)} x2={x(at)} y1={TOP} y2={HEIGHT - 1} stroke={colors.textSecondary} strokeWidth={1} strokeOpacity={0.6} />
            {[...key].reverse().map((k) => k.value !== null && (
              <Circle key={k.name} cx={x(at)} cy={y(k.value)} r={5} fill={k.color} stroke={colors.cardBg} strokeWidth={2} />
            ))}
          </Svg>
          <View style={[styles.months, { left: LEFT, width: plot }]}>
            {Array.from({ length: 12 }, (_, i) => (
              <Text key={i} style={[styles.month, { color: colors.textSecondary }]} allowFontScaling={false}>{monthName(i + 1).charAt(0)}</Text>
            ))}
          </View>
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 16, rowGap: 2, marginBottom: 6 },
  key: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 5 },
  name: { fontSize: 14 },
  value: { fontSize: 17, fontWeight: '800', minWidth: 24 },
  date: { marginLeft: 'auto', fontSize: 14 },
  layer: { position: 'absolute', left: 0, top: 0 },
  clip: { overflow: 'hidden' },
  goal: { position: 'absolute', left: LEFT + 5, fontSize: 13, lineHeight: 16, fontWeight: '700' },
  tick: { position: 'absolute', left: 0, width: LEFT - 6, textAlign: 'right', fontSize: 12, lineHeight: 16 },
  months: { position: 'absolute', top: HEIGHT + 3, flexDirection: 'row' },
  month: { flex: 1, textAlign: 'center', fontSize: 12, lineHeight: 16 },
});
