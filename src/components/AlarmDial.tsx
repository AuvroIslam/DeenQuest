// ── A round dial for placing an alarm inside a prayer window ─────────
//
// A 270° gauge: the window's start sits at the lower left, its end at the
// lower right, and the knob moves between them in fixed steps (5 minutes —
// the steps come from the caller). The gap at the bottom is deliberate: a full
// circle would put the start and the end of the window on the same spot.
//
// Dragging anywhere on the ring moves the knob; the centre is left alone so a
// tap on the read-out does not jump the alarm. Dragging through the bottom gap
// pins to whichever end the knob was nearer, rather than flipping from the
// last step to the first.

import React, { useEffect, useMemo, useRef } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import type { AppColors } from '../theme';

const SWEEP = 270;
const FROM = -SWEEP / 2; // degrees clockwise from 12 o'clock
const TRACK = 14;
const KNOB = 15;

interface Props {
  /** Number of positions on the dial. */
  count: number;
  index: number;
  onChange: (index: number) => void;
  /** Positions of the prayer's other alarms, drawn as dots on the track. */
  markers?: number[];
  size: number;
  colors: AppColors;
  startLabel: string;
  endLabel: string;
  accessibilityLabel: string;
  accessibilityValue: string;
  children?: React.ReactNode;
}

const rad = (deg: number) => (deg * Math.PI) / 180;

export default function AlarmDial({
  count, index, onChange, markers = [], size, colors,
  startLabel, endLabel, accessibilityLabel, accessibilityValue, children,
}: Props) {
  const c = size / 2;
  const r = c - KNOB - 6;
  const frac = (i: number) => (count > 1 ? i / (count - 1) : 0);
  const angle = (f: number) => FROM + f * SWEEP;
  const point = (deg: number) => ({ x: c + r * Math.sin(rad(deg)), y: c - r * Math.cos(rad(deg)) });

  const arc = (from: number, to: number) => {
    if (to - from < 0.5) return '';
    const a = point(from);
    const b = point(to);
    return `M ${a.x} ${a.y} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${b.x} ${b.y}`;
  };

  // The responder is created once, so it reads the live props through a ref.
  const live = useRef({ count, index, onChange });
  live.current = { count, index, onChange };
  const lastFrac = useRef(frac(index));
  useEffect(() => { lastFrac.current = frac(index); }); // buttons move it too
  const origin = useRef({ x: 0, y: 0 });

  const pan = useMemo(() => {
    const update = (x: number, y: number) => {
      const { count: n, index: i, onChange: change } = live.current;
      const deg = (Math.atan2(x - c, -(y - c)) * 180) / Math.PI;
      const inGap = deg < FROM || deg > FROM + SWEEP;
      const f = inGap ? (lastFrac.current < 0.5 ? 0 : 1) : (deg - FROM) / SWEEP;
      lastFrac.current = f;
      const next = Math.round(f * (n - 1));
      if (next !== i) change(next);
    };
    return PanResponder.create({
      // Only the ring, not the read-out in the middle.
      onStartShouldSetPanResponder: (e) => {
        const { locationX: x, locationY: y } = e.nativeEvent;
        return Math.hypot(x - c, y - c) > r * 0.55;
      },
      onMoveShouldSetPanResponder: () => false,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const { locationX, locationY, pageX, pageY } = e.nativeEvent;
        // locationX is only trustworthy for the first event; after that the
        // finger may be over another view. Page coordinates minus this origin
        // stay correct for the whole drag.
        origin.current = { x: pageX - locationX, y: pageY - locationY };
        update(locationX, locationY);
      },
      onPanResponderMove: (e) => {
        update(e.nativeEvent.pageX - origin.current.x, e.nativeEvent.pageY - origin.current.y);
      },
    });
    // c and r follow size, which is fixed for the dial's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size]);

  const knobDeg = angle(frac(index));
  const knob = point(knobDeg);
  const startPt = point(FROM);
  const endPt = point(FROM + SWEEP);

  return (
    <View
      style={{ width: size, height: size }}
      {...pan.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ text: accessibilityValue }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'increment') onChange(Math.min(count - 1, index + 1));
        if (e.nativeEvent.actionName === 'decrement') onChange(Math.max(0, index - 1));
      }}
    >
      <Svg width={size} height={size} pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Path d={arc(FROM, FROM + SWEEP)} stroke={colors.cardBorder} strokeWidth={TRACK} strokeLinecap="round" fill="none" />
        <Path d={arc(FROM, knobDeg)} stroke={colors.primary} strokeWidth={TRACK} strokeLinecap="round" fill="none" />
        {markers.map((m) => {
          const p = point(angle(frac(m)));
          return (
            <Circle key={`m${m}`} cx={p.x} cy={p.y} r={4.5} fill={colors.accent} stroke={colors.card} strokeWidth={2} />
          );
        })}
        <Circle cx={knob.x} cy={knob.y} r={KNOB} fill={colors.card} stroke={colors.primary} strokeWidth={5} />
        <Circle cx={knob.x} cy={knob.y} r={4.5} fill={colors.primary} />
      </Svg>

      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
        {children}
      </View>

      <Text
        pointerEvents="none"
        style={[styles.edge, { color: colors.textMuted, left: startPt.x - 40, top: startPt.y + KNOB }]}
      >
        {startLabel}
      </Text>
      <Text
        pointerEvents="none"
        style={[styles.edge, { color: colors.textMuted, left: endPt.x - 40, top: endPt.y + KNOB }]}
      >
        {endLabel}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 44 },
  edge: {
    position: 'absolute', width: 80, textAlign: 'center',
    fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'],
  },
});
