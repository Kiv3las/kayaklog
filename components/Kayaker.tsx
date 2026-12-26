import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, Ellipse, G, Path } from 'react-native-svg';
import Animated, {
  Easing, ZoomIn, ZoomOut, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue,
  withRepeat, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../lib/themeContext';
import { moodOf, type Line, type Mood } from '../lib/mascot';

const INK = '#101b2e';
const SKIN = '#ffc18c';
const HAIR = '#663723';
const SUIT = '#2b394b';
type Pose = Mood | 'fall';

// Los ojos y la boca son distintos hasta con las animaciones apagadas.
function Eye({ x, wink, lookingUp }: { x: number; wink: boolean; lookingUp: boolean }) {
  return (
    <G transform={`translate(${x} 88)`}>
      {wink ? (
        <Path d="M-10 2Q-2-10 10 1Q-1-3-10 2Z" fill={INK} strokeWidth={2.6} />
      ) : (
        <>
          <Ellipse rx={10.3} ry={11.5} fill="#fffaf0" stroke="none" />
          <G transform={lookingUp ? 'translate(2 -3)' : 'translate(1.8 1)'}>
            <Ellipse rx={7.4} ry={9.7} fill={INK} stroke="none" />
            <Path d="M-6 1Q0 7 6 1C5 11-5 11-6 1" fill="#5b9cad" stroke="none" />
            <Circle cx={-2} cy={-4} r={3.1} fill="white" stroke="none" />
            <Circle cx={3.5} cy={2} r={1.2} fill="white" stroke="none" />
          </G>
          <Path d="M-11 0C-11-16 8-18 11-3" strokeWidth={3.3} fill="none" />
        </>
      )}
    </G>
  );
}

function Smile({ pose }: { pose: Pose }) {
  if (pose === 'wait') {
    return <Path d="M115 113Q121 110 129 112T139 111" fill="none" strokeWidth={2.6} />;
  }
  if (pose === 'tease') {
    return (
      <>
        <Path d="M109 107Q124 114 145 104C140 120 120 126 109 107Z" fill="#60263b" strokeWidth={2} />
        <Path d="M125 114Q132 109 140 110C146 124 129 127 125 114Z" fill="#ff717d" strokeWidth={1.8} />
        <Path d="M133 113L134 117" stroke="#c84364" strokeWidth={1.5} />
      </>
    );
  }
  if (pose === 'cheer' || pose === 'fall') {
    return (
      <>
        <Path d="M108 106Q124 108 143 105C142 127 109 127 108 106Z" fill="#54243a" strokeWidth={2.4} />
        <Path d="M112 107Q125 109 139 106Q139 112 126 112T112 107" fill="#fffcf7" stroke="none" />
        <Path d="M115 116Q125 111 136 116Q126 123 115 116" fill="#ff7884" stroke="none" />
      </>
    );
  }
  return <Path d="M110 107Q125 112 143 106C138 122 114 121 110 107Z" fill="#fffcf7" strokeWidth={2.2} />;
}

function Head({ pose }: { pose: Pose }) {
  return (
    <G stroke={INK} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round">
      {/* Mechones, orejas y aro. */}
      <Path d="M63 73L56 96L64 95Q63 104 54 106Q62 110 68 107L63 116L73 114Q70 121 83 124L82 119L96 124L137 122L154 118L167 119L163 111Q170 113 175 106L168 105L174 83L181 80L171 70L165 54Z" fill={HAIR} />
      <Path d="M77 90C61 75 53 97 67 106Q75 112 84 104M161 87C178 75 181 101 165 104" fill={SKIN} />
      <Path d="M65 96Q65 87 73 94Q68 95 74 101" stroke="#ba593b" strokeWidth={2.5} fill="none" />
      <Circle cx={169} cy={103} r={3.1} fill="#ecf9ff" strokeWidth={1.7} />
      {/* Cara y sombra bajo el casco. */}
      <Path d="M75 63Q78 93 81 103C84 115 102 125 121 127C137 129 160 117 164 104Q168 91 165 60C141 43 97 46 75 63Z" fill={SKIN} />
      <Path d="M77 64L79 85C86 67 141 60 164 72L163 61Q123 46 77 64M81 96C87 109 101 118 113 120Q130 125 152 114Q126 136 95 114Q83 106 81 96" fill="#ec8b62" stroke="none" />
      <Path d="M78 64L82 92L89 95Q84 85 91 77Q95 71 96 60M152 54L158 71L166 80L165 60" fill={HAIR} strokeWidth={2} />
      <Path d="M75 75L82 106L87 110L91 108L84 73M161 60Q169 75 166 99Q172 86 170 62" fill={SUIT} strokeWidth={2.2} />
      <Path d="M80 108L89 102L94 109L86 114Z" fill="#536173" strokeWidth={2.1} />
      <G stroke="none">
        <Ellipse cx={96} cy={100} rx={7} ry={3.8} fill="#f78e72" />
        <Ellipse cx={156} cy={99} rx={6.5} ry={3.5} fill="#f78e72" />
        <Path d="M127 95L131 99L126 101" fill="#b66444" />
        <Path d="M107 106Q110 101 124 103L120 105L119 104L116 105L116 104L110 106ZM130 103Q141 100 145 105L138 104L139 105L133 104L134 105Z" fill="#94502e" />
        <Path d="M98 117L103 119L102 116L109 121L109 119L114 123L113 120L120 124L119 122L124 124L124 121L129 124L135 120L134 123L144 119Q121 134 98 117" fill="#8c502e" />
      </G>
      <Smile pose={pose} />
      <G fill={HAIR} strokeWidth={1.4}>
        <Path d={pose === 'wait' ? 'M92 75Q99 66 115 71L114 74Q103 71 92 75Z' : 'M91 74C99 65 107 74 117 74Q114 79 106 76Q97 72 91 74Z'} />
        <Path d={pose === 'tease' ? 'M136 75Q147 76 158 71Q154 81 136 75Z' : 'M136 73Q151 62 158 72C151 69 144 74 136 76Z'} />
      </G>
      {/* Casco de aguas blancas con visera, ventilación y reflejos del agua. */}
      <Path d="M57 87C45 41 75 10 112 9C150 7 175 30 176 61L178 67L168 71Q150 56 96 65C83 67 89 82 74 79Q63 75 62 88Z" fill={SUIT} strokeWidth={3.7} />
      <Path d="M54 57C57 29 80 9 113 9Q164 9 175 58C153 45 106 48 92 56C77 65 78 69 54 61Z" fill="#219fe3" />
      <Path d="M56 60Q62 29 90 17Q67 38 71 63ZM141 16Q166 28 173 55L159 51Q157 29 141 16" fill="#1471bd" stroke="none" />
      <Path d="M70 33Q108-6 154 28Q112-1 70 33" fill="#8bdefa" stroke="none" />
      <Path d="M78 40L84 34M90 30L91 29" stroke="#d4f5ff" strokeWidth={4} />
      <Path d="M115 20L119 27M128 21L132 27M140 24L143 29" stroke="#11456f" strokeWidth={4.4} />
      <Path d="M88 65Q113 47 167 58Q126 51 88 65" fill="#798a9a" stroke="none" />
      <Circle cx={76} cy={71} r={3.1} fill="#95afc5" strokeWidth={1.8} />
    </G>
  );
}

// En la cascada se ve la cubierta desde arriba en vez del costado del casco.
function Hull({ falling }: { falling: boolean }) {
  if (falling) {
    return (
      <>
        <Path d="M111 45C35 53 34 222 95 266Q111 279 127 266C191 217 185 53 111 45Z" fill="#ed2066" />
        <Path d="M60 183C64 218 89 264 111 265Q137 259 156 203C148 238 126 272 111 271Q82 268 60 183" fill="#a71151" stroke="none" />
        <Path d="M65 183Q70 221 95 247M87 204L78 190M140 209Q150 197 155 174" stroke="#ff8baf" fill="none" strokeWidth={4} />
        <Ellipse cx={111} cy={147} rx={43} ry={49} fill="#43596a" />
        <Ellipse cx={111} cy={145} rx={38} ry={44} fill={INK} />
        <Path d="M83 193L100 231L80 207ZM141 193L122 231L143 207Z" fill="#bc1855" stroke="none" />
        <Path d="M102 242Q110 237 120 242" strokeWidth={6} fill="none" />
      </>
    );
  }
  return (
    <>
      <Path d="M33 149Q29 136 49 140L86 147L141 152Q173 161 189 172Q204 177 223 177C245 177 218 215 177 221C111 231 38 195 33 149Z" fill="#ed2468" strokeWidth={4} />
      <Path d="M37 154C58 183 127 205 180 200Q211 197 230 182C219 208 181 227 127 217Q57 204 37 154" fill="#bd1753" stroke="none" />
      <Path d="M60 182Q114 224 195 214Q128 234 60 182" fill="#881145" stroke="none" />
      <Path d="M38 155C65 190 168 226 228 184" fill="none" stroke="#831345" strokeWidth={2.2} />
      <Path d="M40 146C56 142 67 151 90 152M182 174Q192 180 219 181" fill="none" stroke="#ff9dc2" strokeWidth={3.2} />
      <Path d="M52 150Q58 144 65 148M198 185Q203 179 210 182" fill="none" strokeWidth={5} />
      <Path d="M77 154C104 149 174 150 169 166C166 179 90 187 73 168Q65 162 77 154" fill="#526271" />
      <Path d="M78 159Q107 147 162 161Q165 173 103 172Q69 169 78 159Z" fill={INK} stroke="none" />
      <Path d="M135 183L154 179L183 184L154 182ZM155 187L175 189L186 186L174 192Z" fill="#ff7da9" stroke="none" />
    </>
  );
}

function Jacket({ falling }: { falling: boolean }) {
  return (
    <G transform={falling ? 'translate(-8 5)' : undefined}>
      <Path d={falling
        ? 'M142 127L169 96L182 106L173 129L141 148Z'
        : 'M134 121Q145 115 151 128L165 132L168 149Q155 169 141 153Z'} fill={SUIT} />
      <Path d="M83 131Q88 113 103 112L133 112Q150 118 147 149L143 164Q120 175 89 164Z" fill={SUIT} />
      <Path d="M93 120L105 141L138 137L136 118L146 133L145 157Q133 164 105 162L88 142Z" fill="#405569" strokeWidth={2.4} />
      <Path d="M114 130L127 141L136 127" stroke="#d3f6f9" fill="none" strokeWidth={1.8} />
      <Path d="M127 138L133 144L128 149L123 143Z" fill="#64e4dd" strokeWidth={1.8} />
      <Path d="M102 147L108 156M138 143L139 151" stroke="#ffc23f" strokeWidth={4.5} />
      <Path d={falling
        ? 'M95 124Q78 112 77 135C77 160 101 182 149 181L153 158Q112 158 95 124Z'
        : 'M100 127C88 110 67 132 67 150Q65 163 86 166L97 148L86 143Q102 144 100 127Z'} fill={SUIT} />
      <Path d={falling ? 'M84 139Q94 159 121 163' : 'M76 140Q81 127 88 127'} stroke="#627289" fill="none" strokeWidth={4} />
    </G>
  );
}

function Blade() {
  return (
    <>
      <Path d="M59-3C70-4 78-19 105-16Q119-15 116 5C115 17 90 19 76 10Q68 4 59 3Z" fill="#a35be7" strokeWidth={3.6} />
      <Path d="M61 0L105-3L78 2Q95 11 111 10Q96 20 75 8L62 2Z" fill="#6528af" stroke="none" />
      <Path d="M72-5Q89-17 107-12Q96-13 72-5" fill="#ead4ff" stroke="none" />
    </>
  );
}

function Grip() {
  return (
    <G strokeWidth={2.4}>
      <Path d="M-12 3Q-11-11-4-10Q5-13 11-6Q14 0 10 4Q7 7 3 7L1 9Q-5 12-9 7L-9 3Z" fill={SKIN} />
      <Path d="M-5-4Q-3 0-4 5M1-6Q4-1 2 5M7-5Q9 0 8 3M-8 4Q-3 4 2 7" fill="none" stroke="#7d3f34" strokeWidth={1.6} />
    </G>
  );
}

// Los dos puños se mueven con la pértiga, anclados a los puños del traje.
const PADDLE: Record<Pose, string> = {
  calm: 'translate(120 153) rotate(-17)',
  cheer: 'translate(120 147) rotate(-26)',
  tease: 'translate(120 152) rotate(9)',
  wait: 'translate(120 157) rotate(-5)',
  fall: 'translate(160 140) rotate(-77) scale(1.04 0.85)',
};

function Paddle({ pose }: { pose: Pose }) {
  return (
    <G transform={PADDLE[pose]} stroke={INK} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M-64 0H64" strokeWidth={8.5} />
      <Path d="M-64-1H64" stroke="#627694" strokeWidth={2.6} />
      <Blade />
      <G transform="rotate(180)"><Blade /></G>
      <G transform="translate(-35 0)"><Grip /></G>
      <G transform="translate(35 0) scale(-1 1)"><Grip /></G>
    </G>
  );
}

function Sparks() {
  const star = 'M0-11Q1-2 9 0Q1 2 0 11Q-1 2-9 0Q-1-2 0-11';
  return (
    <G stroke={INK} fill="#ffce40" strokeWidth={2.1} strokeLinejoin="round">
      <Path transform="translate(34 54)" d={star} />
      <Path transform="translate(202 31) scale(1.2)" d={star} />
      <Path transform="translate(215 55) scale(0.7)" d={star} />
      <Circle cx={28} cy={77} r={3} fill="#63e1ff" />
    </G>
  );
}

// Las capas vectoriales quedan fijas. Solo se animan sus vistas en el hilo de UI.
function Paddler({ pose, width, height, paused }: {
  pose: Pose; width: number; height: number; paused?: boolean;
}) {
  const falling = pose === 'fall';
  const cheering = pose === 'cheer';
  const still = useReducedMotion() || paused;
  const phase = useSharedValue(0);
  const duration = falling ? 760 : cheering ? 1650 : 3000;
  const units = falling ? 156 : 240;
  const scale = width / units;
  const viewBox = falling ? '42 0 156 276.3913' : '0 0 240 230';
  const frame = { width, height, viewBox };
  const face = falling ? 'translate(-8 3)' : undefined;

  useEffect(() => {
    phase.value = 0;
    if (still) return;
    phase.value = withRepeat(withTiming(1, { duration, easing: Easing.linear }), -1);
    return () => cancelAnimation(phase);
  }, [phase, still, duration]);

  const afloat = useAnimatedStyle(() => {
    const wave = Math.sin(phase.value * Math.PI * 2);
    return { transform: [{ translateY: scale * wave * (cheering ? 4 : 2) }, { rotate: `${wave * 1.4}deg` }] };
  });
  const nod = useAnimatedStyle(() => {
    const wave = Math.sin(phase.value * Math.PI * 4);
    const tilt = pose === 'tease' ? -7 : pose === 'wait' ? 6 : 0;
    return { transform: [{ translateY: scale * (cheering ? -4 : -2) * wave }, { rotate: `${tilt + wave * 2}deg` }] };
  });
  const blink = useAnimatedStyle(() => ({
    transform: [{ scaleY: cheering || falling ? 1 : Math.max(0.11, Math.min(1, Math.abs(phase.value - 0.76) * 35)) }],
  }));
  const stroke = useAnimatedStyle(() => ({
    transform: [{ rotate: `${Math.sin(phase.value * Math.PI * 2) * (falling ? 3 : 5)}deg` }],
  }));

  return (
    <Animated.View style={[{ width, height }, afloat]} pointerEvents="none">
      <Svg {...frame}>
        <G stroke={INK} strokeWidth={3.4} strokeLinejoin="round" strokeLinecap="round">
          <Hull falling={falling} />
          <Jacket falling={falling} />
        </G>
      </Svg>
      <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: [width / 2, 80 * scale, 0] }, nod]}>
        <Svg {...frame}>
          {cheering && <Sparks />}
          <G transform={face}><Head pose={pose} /></G>
        </Svg>
        <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: [width / 2, (falling ? 91 : 88) * scale, 0] }, blink]}>
          <Svg {...frame}>
            <G transform={face} stroke={INK} strokeLinecap="round" strokeLinejoin="round">
              <Eye x={106} wink={cheering} lookingUp={pose === 'wait'} />
              <Eye x={146} wink={cheering || pose === 'tease'} lookingUp={pose === 'wait'} />
            </G>
          </Svg>
        </Animated.View>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: [width / 2, 150 * scale, 0] }, stroke]}>
        <Svg {...frame}><Paddle pose={pose} /></Svg>
      </Animated.View>
    </Animated.View>
  );
}

export function FallingKayaker({ height }: { height: number }) {
  return <Paddler pose="fall" width={height * 1104 / 1956} height={height} />;
}

export function Kayaker({ mood, size, paused }: { mood: Mood; size: number; paused?: boolean }) {
  return <Paddler pose={mood} width={size} height={size * 23 / 24} paused={paused} />;
}

// El kayakista con su globo. Al tocarlo salta y pasa a la frase siguiente.
export default function KayakerSays({ lines, size = 124, paused, quiet, onTap, onClose, style }: {
  lines: Line[];
  size?: number;
  paused?: boolean;
  quiet?: boolean;       // sin globo
  onTap?: () => void;
  onClose?: () => void;  // con esto el globo lleva una X
  style?: StyleProp<ViewStyle>;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const still = useReducedMotion();
  const [turn, setTurn] = useState(0);
  const line = lines[turn % lines.length];
  const text = t(`mascot.lines.${line}`);

  // Con otras frases se parte de la primera.
  const topic = lines.join();
  useEffect(() => setTurn(0), [topic]);

  const hop = useSharedValue(0);
  const jump = useAnimatedStyle(() => ({
    transform: [{ translateY: -14 * hop.value }, { scaleX: 1 - 0.05 * hop.value }, { scaleY: 1 + 0.05 * hop.value }],
  }));
  const next = () => {
    setTurn(turn + 1);
    onTap?.();
    if (!still) hop.value = withSequence(withTiming(1, { duration: 110 }), withSpring(0, { damping: 9, stiffness: 260, mass: 1 }));
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('mascot.says', { line: text })}
      accessibilityHint={lines.length > 1 ? t('mascot.another') : undefined}
      accessibilityLiveRegion="polite"
      // Dentro de un botón, un lector de pantalla no llega a la X: se la ofrece como acción.
      accessibilityActions={onClose ? [{ name: 'close', label: t('mascot.close') }] : undefined}
      onAccessibilityAction={onClose}
      onPress={next}
      style={[styles.row, style]}
    >
      <Animated.View style={jump}>
        <Kayaker mood={moodOf(line)} size={size} paused={paused} />
      </Animated.View>
      {!quiet && <Animated.View
        key={`${topic}-${turn}`}
        entering={ZoomIn.springify().damping(13).stiffness(230).mass(1)}
        exiting={ZoomOut.duration(120)}
        style={[styles.bubble, { backgroundColor: colors.cardBg, borderColor: colors.border }]}
      >
        <View style={styles.tailBox}><View style={[styles.tail, { backgroundColor: colors.cardBg, borderColor: colors.border }]} /></View>
        <Text style={[styles.text, { color: colors.textPrimary }]}>{text}</Text>
        {onClose && (
          <Pressable onPress={onClose} hitSlop={8} style={styles.close}>
            <Ionicons name="close" size={18} color={colors.textSecondary} />
          </Pressable>
        )}
      </Animated.View>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  bubble: {
    flexShrink: 1, flexDirection: 'row', borderWidth: 1.5, borderRadius: 18, paddingVertical: 12, paddingHorizontal: 16,
    transformOrigin: 'left center',
  },
  // Un cuadrado girado del que solo se ve la punta: tapa el borde del globo donde nace.
  tailBox: { position: 'absolute', left: -7.5, top: 0, bottom: 0, justifyContent: 'center' },
  tail: {
    width: 13, height: 13, borderLeftWidth: 1.5, borderBottomWidth: 1.5, borderBottomLeftRadius: 3, transform: [{ rotate: '45deg' }],
  },
  text: { flexShrink: 1, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  // Se come el relleno del globo para que sea fácil de tocar.
  close: { width: 36, marginVertical: -12, marginRight: -14, paddingTop: 13, alignItems: 'center' },
});
