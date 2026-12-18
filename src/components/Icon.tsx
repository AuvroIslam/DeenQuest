// Hand-drawn two-tone icon set (24×24 grid). Each glyph has a main tone and a
// deeper shade, the way Upscroll's icons do — but drawn here as plain geometry
// instead of generated art. Active state: saffron + deep saffron. Inactive:
// one muted tone, with the shade at reduced opacity.

import React from 'react';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

export type IconName = 'today' | 'quran' | 'salah' | 'profile' | 'star' | 'lamp' | 'feed';

interface Props {
  name: IconName;
  size?: number;
  /** Main tone. */
  color: string;
  /** Deeper tone for the secondary shapes. Defaults to `color` at 55% opacity. */
  shade?: string;
}

export function Icon({ name, size = 24, color, shade }: Props) {
  const s = shade ?? color;
  const so = shade ? 1 : 0.55;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {GLYPHS[name](color, s, so)}
    </Svg>
  );
}

type Glyph = (tone: string, shade: string, shadeOpacity: number) => React.ReactNode;

const GLYPHS: Record<IconName, Glyph> = {
  // A mihrab doorway — the arch the Today screen opens with — holding a small
  // 8-point star. The niche is cut out (even-odd), so it shows the tab bar.
  today: (tone, shade, so) => (
    <>
      <Path
        fillRule="evenodd"
        fill={tone}
        d="M4 22V10a8 8 0 0 1 16 0v12ZM7.6 22V10.6a4.4 4.4 0 0 1 8.8 0V22Z"
      />
      <Rect x={10.1} y={13.4} width={3.8} height={3.8} rx={0.4} fill={tone} />
      <Rect x={10.1} y={13.4} width={3.8} height={3.8} rx={0.4} fill={tone} transform="rotate(45 12 15.3)" />
      <Rect x={9} y={20.6} width={6} height={1.4} rx={0.7} fill={shade} fillOpacity={so} />
    </>
  ),

  // An open mushaf resting on a rehal (folding Quran stand).
  quran: (tone, shade, so) => (
    <>
      <Line x1={6.2} y1={21.6} x2={17.8} y2={16.6} stroke={shade} strokeOpacity={so} strokeWidth={2} strokeLinecap="round" />
      <Line x1={17.8} y1={21.6} x2={6.2} y2={16.6} stroke={shade} strokeOpacity={so} strokeWidth={2} strokeLinecap="round" />
      <Path d="M2.6 5.6c3.2-1.3 6.3-1 8.7.9v10.6c-2.6-1.6-5.6-1.8-8.7-.8Z" fill={tone} />
      <Path d="M21.4 5.6c-3.2-1.3-6.3-1-8.7.9v10.6c2.6-1.6 5.6-1.8 8.7-.8Z" fill={tone} />
    </>
  ),

  // A prayer mat with its mihrab arch cut through it (even-odd fill, so the
  // arch shows whatever is behind the icon) and a fringe.
  salah: (tone, shade, so) => (
    <>
      <Path
        fillRule="evenodd"
        fill={tone}
        d="M7.2 2.5h9.6a2.2 2.2 0 0 1 2.2 2.2v12.1a2.2 2.2 0 0 1-2.2 2.2H7.2A2.2 2.2 0 0 1 5 16.8V4.7a2.2 2.2 0 0 1 2.2-2.2ZM8.6 16.4V10a3.4 3.4 0 0 1 6.8 0v6.4Z"
      />
      {[7, 10, 14, 17].map((x) => (
        <Line key={x} x1={x} y1={20.3} x2={x} y2={22} stroke={shade} strokeOpacity={so} strokeWidth={1.5} strokeLinecap="round" />
      ))}
    </>
  ),

  // The 8-point star (khatam): two squares, one turned 45°.
  star: (tone, shade, so) => (
    <>
      <Rect x={5.7} y={5.7} width={12.6} height={12.6} rx={0.8} fill={tone} />
      <Rect x={5.7} y={5.7} width={12.6} height={12.6} rx={0.8} fill={tone} transform="rotate(45 12 12)" />
      <Circle cx={12} cy={12} r={2.6} fill={shade} fillOpacity={so} />
    </>
  ),

  // An oil lamp (misbah): light, and understanding (An-Nur 24:35).
  lamp: (tone, shade, so) => (
    <>
      <Path d="M7.6 2.6c1.7 1.9 2.6 3.5 2.6 4.9a2.6 2.6 0 0 1-5.2 0c0-1.4.9-3 2.6-4.9Z" fill={tone} />
      <Path
        d="M2.6 11.2 7 13.3h7.6c3.2 0 5.6 1 5.6 2.4 0 2-3 3.3-7.2 3.3-3.3 0-5.6-.9-6.6-2.4L2.6 11.2Z"
        fill={tone}
      />
      <Path d="M19.6 13.4c1.6-.2 2.4.6 2.2 1.7-.2 1-1.1 1.6-2.3 1.7" stroke={tone} strokeWidth={1.6} strokeLinecap="round" fill="none" />
      <Rect x={9} y={19.8} width={8} height={1.8} rx={0.9} fill={shade} fillOpacity={so} />
    </>
  ),

  // Stories: a picture card with two lines of text, and the next card peeking
  // out behind it, the way the feed stacks.
  feed: (tone, shade, so) => (
    <>
      <Rect x={6.5} y={2.4} width={11} height={3} rx={1.2} fill={shade} fillOpacity={so} />
      <Path
        fillRule="evenodd"
        fill={tone}
        d="M5.7 6.6h12.6a2.2 2.2 0 0 1 2.2 2.2v10.8a2.2 2.2 0 0 1-2.2 2.2H5.7a2.2 2.2 0 0 1-2.2-2.2V8.8a2.2 2.2 0 0 1 2.2-2.2ZM6.8 15.3h10.4v1.6H6.8ZM6.8 18.3h6.6v1.5H6.8Z"
      />
    </>
  ),

  profile: (tone, shade, so) => (
    <>
      <Circle cx={12} cy={8} r={4.3} fill={tone} />
      <Path d="M4 21c.7-4.4 4-6.8 8-6.8s7.3 2.4 8 6.8Z" fill={shade} fillOpacity={so} />
    </>
  ),
};
