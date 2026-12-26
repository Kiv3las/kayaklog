import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';
import type { FlowReading } from '../lib/flows';
import { FLOW_STALE_AFTER_MS } from '../lib/flowFreshness';

const DAY_MS = 24 * 3600_000;
const INSET = 3;

/** Observations over the 24 hours ending at the last measurement. */
export default function FlowSparkline({ readings, color, width, height }: {
  readings: FlowReading[];
  color: string;
  width: number;
  height: number;
}) {
  const last = readings[readings.length - 1];
  if (!last) return null;
  const start = Date.parse(last.ts) - DAY_MS;
  const window = readings.filter(point => !point.isSample)
    .map(({ ts, flow }) => ({ time: Date.parse(ts), flow }))
    .filter(({ time, flow }) => time >= start && time <= start + DAY_MS && Number.isFinite(flow));
  if (window.length < 2) return null;

  const low = Math.min(...window.map(p => p.flow));
  const high = Math.max(...window.map(p => p.flow));
  const points = window.map(({ time, flow }) => ({
    time,
    x: INSET + (time - start) / DAY_MS * (width - 2 * INSET),
    y: high === low ? height / 2 : INSET + (high - flow) / (high - low) * (height - 2 * INSET),
  }));
  const line = points.map((p, i) => {
    const startsSegment = i === 0 || p.time - points[i - 1].time > FLOW_STALE_AFTER_MS;
    return `${startsSegment ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  }).join(' ');
  const end = points[points.length - 1];
  const isolated = points.filter((p, i) => i < points.length - 1 &&
    (i === 0 || p.time - points[i - 1].time > FLOW_STALE_AFTER_MS) &&
    points[i + 1].time - p.time > FLOW_STALE_AFTER_MS);

  return (
    <Svg width={width} height={height} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      {isolated.map(p => <Circle key={p.time} cx={p.x} cy={p.y} r={1.5} fill={color} />)}
      <Circle cx={end.x} cy={end.y} r={2.6} fill={color} />
    </Svg>
  );
}
