import React, { memo, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import type { AgentMascot, MascotBody, MascotEyes, MascotHat, MascotPalette, MascotState } from '../agent-mascot';
import { useAppMotion } from '../app-motion';
import { useTheme } from '../theme';
import { darkColors, lightColors } from '../theme-tokens';

const EYE_CATCHLIGHT = lightColors.onAccent;
const INK_PAPER = lightColors.panel;
const INK_LIGHT = darkColors.foreground;

type PaletteSpec = {
  bg: string;
  outline: string;
  base: string;
  shade: string;
  light: string;
  accent: string;
  accent2: string;
  cheek: string;
  eye: string;
  eyeLight: string;
  alert: string;
  spark: string;
  dither?: boolean;
};

const PALETTES: Record<MascotPalette, Record<'light' | 'dark', PaletteSpec>> = {
  terracotta: {
    light: {
      bg: '#efe1d4',
      outline: '#362119',
      base: '#d46a43',
      shade: '#b04e2d',
      light: '#eda17f',
      accent: '#3e6e63',
      accent2: '#e9b949',
      cheek: '#e68c8a',
      eye: '#261812',
      eyeLight: EYE_CATCHLIGHT,
      alert: '#c7362b',
      spark: '#e9b949',
    },
    dark: {
      bg: '#33251f',
      outline: '#1a110e',
      base: '#df7b54',
      shade: '#b55635',
      light: '#f3b193',
      accent: '#599b8b',
      accent2: '#f2c85b',
      cheek: '#eb9997',
      eye: '#1c120e',
      eyeLight: EYE_CATCHLIGHT,
      alert: '#f06a5d',
      spark: '#f2c85b',
    },
  },
  sage: {
    light: {
      bg: '#d8e8d6',
      outline: '#1f2e22',
      base: '#6f9c73',
      shade: '#4f7a55',
      light: '#a7caa8',
      accent: '#c76d4b',
      accent2: '#e2b84f',
      cheek: '#df958e',
      eye: '#18241b',
      eyeLight: EYE_CATCHLIGHT,
      alert: '#bf3b30',
      spark: '#e2b84f',
    },
    dark: {
      bg: '#232e25',
      outline: '#111a13',
      base: '#80b084',
      shade: '#59855e',
      light: '#b4d6b5',
      accent: '#db7f5b',
      accent2: '#efc65f',
      cheek: '#e69f98',
      eye: '#141e16',
      eyeLight: EYE_CATCHLIGHT,
      alert: '#f06d60',
      spark: '#efc65f',
    },
  },
  cobalt: {
    light: {
      bg: '#dde6f0',
      outline: '#1a2638',
      base: '#5482ba',
      shade: '#3b6294',
      light: '#91b4de',
      accent: '#d98c45',
      accent2: '#ebd060',
      cheek: '#e296a0',
      eye: '#151f2e',
      eyeLight: EYE_CATCHLIGHT,
      alert: '#c93c34',
      spark: '#ebd060',
    },
    dark: {
      bg: '#1f2a38',
      outline: '#0e1621',
      base: '#6a98cf',
      shade: '#4770a6',
      light: '#a3c4eb',
      accent: '#e69c55',
      accent2: '#f5d96c',
      cheek: '#eb9fa9',
      eye: '#111926',
      eyeLight: EYE_CATCHLIGHT,
      alert: '#f06e65',
      spark: '#f5d96c',
    },
  },
  amber: {
    light: {
      bg: '#f2e8d2',
      outline: '#362712',
      base: '#dfa138',
      shade: '#b87c1f',
      light: '#f4cc78',
      accent: '#48758a',
      accent2: '#c95c3f',
      cheek: '#e68c7d',
      eye: '#261b0c',
      eyeLight: EYE_CATCHLIGHT,
      alert: '#c4362b',
      spark: '#fff2b2',
    },
    dark: {
      bg: '#332a1c',
      outline: '#1c150a',
      base: '#ebb049',
      shade: '#c28627',
      light: '#f8d78e',
      accent: '#6397b0',
      accent2: '#de6f50',
      cheek: '#ed998a',
      eye: '#1c1409',
      eyeLight: EYE_CATCHLIGHT,
      alert: '#f06a5d',
      spark: '#fff2b2',
    },
  },
  plum: {
    light: {
      bg: '#e6d6e9',
      outline: '#2b1b30',
      base: '#95689e',
      shade: '#714a7a',
      light: '#c39ec9',
      accent: '#d69748',
      accent2: '#68a691',
      cheek: '#e695a8',
      eye: '#211426',
      eyeLight: EYE_CATCHLIGHT,
      alert: '#c43a3d',
      spark: '#f0c869',
    },
    dark: {
      bg: '#2c2130',
      outline: '#160e1a',
      base: '#a87bb2',
      shade: '#7f578a',
      light: '#d1afd6',
      accent: '#e3a656',
      accent2: '#7bbba5',
      cheek: '#ed9fb2',
      eye: '#190f1d',
      eyeLight: EYE_CATCHLIGHT,
      alert: '#f06e70',
      spark: '#f5d073',
    },
  },
  ink: {
    light: {
      bg: '#eae4d6',
      outline: '#1e1d1a',
      base: INK_PAPER,
      shade: '#1e1d1a',
      light: INK_PAPER,
      accent: '#1e1d1a',
      accent2: '#1e1d1a',
      cheek: '#1e1d1a',
      eye: '#1e1d1a',
      eyeLight: INK_PAPER,
      alert: '#1e1d1a',
      spark: '#1e1d1a',
      dither: true,
    },
    dark: {
      bg: '#222326',
      outline: INK_LIGHT,
      base: '#2b2c30',
      shade: INK_LIGHT,
      light: '#2b2c30',
      accent: INK_LIGHT,
      accent2: INK_LIGHT,
      cheek: INK_LIGHT,
      eye: INK_LIGHT,
      eyeLight: '#2b2c30',
      alert: INK_LIGHT,
      spark: INK_LIGHT,
      dither: true,
    },
  },
};

export function getMascotPalettePreview(palette: MascotPalette, scheme: 'light' | 'dark'): { bg: string; swatch: string; border: string } {
  const spec = PALETTES[palette][scheme];
  return {
    bg: spec.bg,
    swatch: palette === 'ink' ? spec.outline : spec.base,
    border: spec.outline,
  };
}

const FRAME_MS: Record<MascotState, number> = {
  idle: 340,
  thinking: 320,
  working: 185,
  writing: 230,
  listening: 250,
  waiting: 310,
  done: 240,
  error: 160,
};

const FRAME_COUNT = 8;
const ACTIVE_VARIANT_COUNT = 4;

export const MASCOT_IDLE_BEHAVIORS = [
  'rest',
  'blink',
  'double_blink',
  'wink_left',
  'wink_right',
  'glance_left',
  'glance_right',
  'look_around',
  'hop',
  'double_hop',
  'sway',
  'squish',
  'sleepy_nod',
  'peek_up',
  'sparkle_idle',
] as const;

export type MascotIdleBehavior = (typeof MASCOT_IDLE_BEHAVIORS)[number];

const ACTIVE_IDLE_BEHAVIORS: readonly MascotIdleBehavior[] = MASCOT_IDLE_BEHAVIORS.filter((b) => b !== 'rest');

const IDLE_BEHAVIOR_LENGTH: Record<MascotIdleBehavior, number> = {
  rest: 3,
  blink: 3,
  double_blink: 5,
  wink_left: 4,
  wink_right: 4,
  glance_left: 4,
  glance_right: 4,
  look_around: 6,
  hop: 4,
  double_hop: 5,
  sway: 5,
  squish: 4,
  sleepy_nod: 5,
  peek_up: 4,
  sparkle_idle: 5,
};

function pickNextIdleBehavior(previous: MascotIdleBehavior): MascotIdleBehavior {
  // Interleave calm rests with expressive behaviors so characters feel organic, not frantic.
  if (previous !== 'rest' && Math.random() < 0.42) return 'rest';
  const pool = ACTIVE_IDLE_BEHAVIORS.filter((b) => b !== previous);
  return pool[Math.floor(Math.random() * pool.length)] ?? 'blink';
}

function jitteredMs(base: number): number {
  return Math.max(60, Math.round(base * (0.75 + Math.random() * 0.5)));
}

type Span = { x: number; y: number; w: number; fill: string };

class PixelCanvas {
  grid: (string | null)[] = new Array(24 * 24).fill(null);

  px(x: number, y: number, fill: string | null) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= 24 || iy < 0 || iy >= 24) return;
    this.grid[iy * 24 + ix] = fill;
  }

  rect(x: number, y: number, w: number, h: number, fill: string | null) {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        this.px(x + dx, y + dy, fill);
      }
    }
  }

  ditherRect(x: number, y: number, w: number, h: number, fillA: string, fillB: string) {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const ix = x + dx;
        const iy = y + dy;
        this.px(ix, iy, (ix + iy) % 2 === 0 ? fillA : fillB);
      }
    }
  }

  hline(x: number, y: number, w: number, fill: string) {
    for (let dx = 0; dx < w; dx++) this.px(x + dx, y, fill);
  }

  toSpans(): Span[] {
    const spans: Span[] = [];
    for (let y = 0; y < 24; y++) {
      let x = 0;
      const row = y * 24;
      while (x < 24) {
        const fill = this.grid[row + x];
        if (!fill) {
          x++;
          continue;
        }
        let w = 1;
        while (x + w < 24 && this.grid[row + x + w] === fill) w++;
        spans.push({ x, y, w, fill });
        x += w;
      }
    }
    return spans;
  }
}

function drawShade(c: PixelCanvas, x: number, y: number, w: number, h: number, p: PaletteSpec) {
  if (p.dither) {
    c.ditherRect(x, y, w, h, p.shade, p.base);
  } else {
    c.rect(x, y, w, h, p.shade);
  }
}

function drawCheek(c: PixelCanvas, x: number, y: number, p: PaletteSpec) {
  if (p.dither) {
    if ((x + y) % 2 === 0) c.px(x, y, p.cheek);
  } else {
    c.px(x, y, p.cheek);
  }
}

function drawBody(
  c: PixelCanvas,
  body: MascotBody,
  p: PaletteSpec,
  dx: number,
  dy: number,
  frame: number,
  state: MascotState,
  idleBehavior: MascotIdleBehavior = 'rest',
  variant = 0,
) {
  const ox = dx;
  const oy = dy;

  if (body === 'blob') {
    const squish =
      (state === 'working' && frame % 2 === 1) ||
      (state === 'idle' && idleBehavior === 'squish' && (frame === 1 || frame === 2)) ||
      (state === 'idle' && (idleBehavior === 'hop' || idleBehavior === 'double_hop') && frame === 0)
        ? 1
        : 0;
    // Outline
    c.hline(9 + ox, 8 + oy + squish, 6, p.outline);
    c.hline(7 + ox, 9 + oy + squish, 10, p.outline);
    c.rect(6 + ox, 10 + oy + squish, 12, 7 - squish, p.outline);
    c.rect(5 + ox, 13 + oy, 14, 5, p.outline);
    c.hline(6 + ox, 18 + oy, 12, p.outline);
    c.hline(8 + ox, 19 + oy, 8, p.outline);
    // Fill
    c.hline(9 + ox, 9 + oy + squish, 6, p.base);
    c.hline(7 + ox, 10 + oy + squish, 10, p.base);
    c.rect(7 + ox, 11 + oy + squish, 10, 6 - squish, p.base);
    c.rect(6 + ox, 13 + oy, 12, 5, p.base);
    c.hline(8 + ox, 18 + oy, 8, p.base);
    // Highlight & shading
    c.hline(9 + ox, 10 + oy + squish, 3, p.light);
    c.px(8 + ox, 11 + oy + squish, p.light);
    drawShade(c, 6 + ox, 16 + oy, 12, 2, p);
    drawShade(c, 8 + ox, 18 + oy, 8, 1, p);
    // Cheeks
    drawCheek(c, 7 + ox, 14 + oy, p);
    drawCheek(c, 16 + ox, 14 + oy, p);
    return;
  }

  if (body === 'bot') {
    // Side ear bolts
    c.rect(4 + ox, 12 + oy, 2, 3, p.outline);
    c.px(5 + ox, 13 + oy, p.accent);
    c.rect(18 + ox, 12 + oy, 2, 3, p.outline);
    c.px(18 + ox, 13 + oy, p.accent);
    // Main chassis outline
    c.hline(7 + ox, 8 + oy, 10, p.outline);
    c.rect(6 + ox, 9 + oy, 12, 10, p.outline);
    c.hline(7 + ox, 19 + oy, 10, p.outline);
    // Chassis fill
    c.rect(7 + ox, 9 + oy, 10, 10, p.base);
    c.hline(7 + ox, 9 + oy, 10, p.light);
    drawShade(c, 7 + ox, 17 + oy, 10, 2, p);
    // CRT screen bezel
    c.rect(7 + ox, 10 + oy, 10, 6, p.outline);
    c.rect(8 + ox, 11 + oy, 8, 4, p.dither ? p.base : '#1e242b');
    // Status LED on chin
    const ledOn =
      state === 'working'
        ? (frame + variant) % 2 === 0
        : state === 'error'
          ? true
          : state === 'idle' && (idleBehavior === 'sparkle_idle' || idleBehavior === 'hop')
            ? frame % 2 === 1
            : (frame + variant) % 4 === 0;
    c.px(11 + ox, 17 + oy, ledOn ? (state === 'error' ? p.alert : p.spark) : p.accent);
    c.px(12 + ox, 17 + oy, p.accent);
    // Feet
    c.rect(8 + ox, 19 + oy, 2, 1, p.outline);
    c.rect(14 + ox, 19 + oy, 2, 1, p.outline);
    return;
  }

  if (body === 'cat') {
    // Pointy ears
    c.px(7 + ox, 7 + oy, p.outline);
    c.hline(6 + ox, 8 + oy, 3, p.outline);
    c.px(16 + ox, 7 + oy, p.outline);
    c.hline(15 + ox, 8 + oy, 3, p.outline);
    // Head + body outline
    c.hline(7 + ox, 9 + oy, 10, p.outline);
    c.rect(6 + ox, 9 + oy, 12, 10, p.outline);
    c.hline(7 + ox, 19 + oy, 10, p.outline);
    // Fill
    c.px(7 + ox, 8 + oy, p.base);
    c.px(16 + ox, 8 + oy, p.base);
    c.rect(7 + ox, 9 + oy, 10, 9, p.base);
    c.hline(8 + ox, 18 + oy, 8, p.base);
    // Inner ears
    c.px(7 + ox, 9 + oy, p.cheek);
    c.px(16 + ox, 9 + oy, p.cheek);
    // Belly & shading
    c.rect(9 + ox, 15 + oy, 6, 3, p.light);
    drawShade(c, 7 + ox, 17 + oy, 2, 2, p);
    drawShade(c, 15 + ox, 17 + oy, 2, 2, p);
    // Cheeks + tiny nose
    drawCheek(c, 7 + ox, 14 + oy, p);
    drawCheek(c, 16 + ox, 14 + oy, p);
    c.px(11 + ox, 14 + oy, p.outline);
    c.px(12 + ox, 14 + oy, p.outline);
    // Swishing tail on left side
    const tailUp =
      state === 'idle' && (idleBehavior === 'sway' || idleBehavior === 'squish' || idleBehavior === 'hop' || idleBehavior === 'double_hop')
        ? frame % 2 === 1
        : (frame + variant) % 4 === 1 || (frame + variant) % 4 === 2;
    c.px(5 + ox, 17 + oy, p.outline);
    c.px(4 + ox, (tailUp ? 15 : 16) + oy, p.outline);
    c.px(4 + ox, (tailUp ? 14 : 15) + oy, p.base);
    c.px(3 + ox, (tailUp ? 14 : 15) + oy, p.outline);
    return;
  }

  if (body === 'ghost') {
    const wave =
      state === 'idle' && (idleBehavior === 'sway' || idleBehavior === 'hop' || idleBehavior === 'double_hop')
        ? frame % 3
        : (frame + variant) % 2 === 1
          ? 1
          : 0;
    // Rounded dome outline
    c.hline(9 + ox, 7 + oy, 6, p.outline);
    c.hline(7 + ox, 8 + oy, 10, p.outline);
    c.rect(6 + ox, 9 + oy, 12, 10, p.outline);
    // Fill
    c.hline(9 + ox, 8 + oy, 6, p.base);
    c.hline(7 + ox, 9 + oy, 10, p.base);
    c.rect(7 + ox, 10 + oy, 10, 8, p.base);
    // Highlight & shading
    c.hline(9 + ox, 9 + oy, 3, p.light);
    c.px(8 + ox, 10 + oy, p.light);
    drawShade(c, 15 + ox, 10 + oy, 2, 7, p);
    // Animated wavy skirt at bottom
    c.hline(6 + ox, 18 + oy, 12, p.base);
    for (let x = 6; x <= 17; x++) {
      const dip = ((x + wave) % 3) === 0;
      c.px(x + ox, 19 + oy, dip ? p.outline : null);
      c.px(x + ox, 18 + oy, dip ? p.base : p.outline);
    }
    c.px(6 + ox, 18 + oy, p.outline);
    c.px(17 + ox, 18 + oy, p.outline);
    // Cheeks
    drawCheek(c, 7 + ox, 14 + oy, p);
    drawCheek(c, 16 + ox, 14 + oy, p);
    return;
  }

  if (body === 'sprout') {
    // Swaying top leaves (natural sprout leaves)
    const sway =
      state === 'idle' && (idleBehavior === 'sway' || idleBehavior === 'peek_up' || idleBehavior === 'hop')
        ? frame % 2 === 1
          ? 1
          : 0
        : (frame + variant) % 4 < 2
          ? 0
          : 1;
    c.px(11 + ox, 7 + oy, p.outline);
    c.px(12 + ox, 7 + oy, p.outline);
    // Left leaf
    c.hline(8 + ox + sway, 5 + oy, 3, p.outline);
    c.hline(9 + ox + sway, 6 + oy, 2, p.accent);
    // Right leaf
    c.hline(13 + ox - sway, 5 + oy, 3, p.outline);
    c.hline(13 + ox - sway, 6 + oy, 2, p.accent);
    // Bulb body outline
    c.hline(9 + ox, 8 + oy, 6, p.outline);
    c.hline(7 + ox, 9 + oy, 10, p.outline);
    c.rect(6 + ox, 10 + oy, 12, 8, p.outline);
    c.hline(7 + ox, 18 + oy, 10, p.outline);
    c.hline(9 + ox, 19 + oy, 6, p.outline);
    // Fill
    c.hline(9 + ox, 9 + oy, 6, p.base);
    c.rect(7 + ox, 10 + oy, 10, 8, p.base);
    c.hline(9 + ox, 18 + oy, 6, p.base);
    // Highlight & shading
    c.hline(9 + ox, 10 + oy, 3, p.light);
    drawShade(c, 7 + ox, 16 + oy, 10, 2, p);
    drawCheek(c, 7 + ox, 14 + oy, p);
    drawCheek(c, 16 + ox, 14 + oy, p);
    return;
  }

  // owl
  // Ear tufts
  c.px(7 + ox, 7 + oy, p.outline);
  c.px(8 + ox, 8 + oy, p.outline);
  c.px(16 + ox, 7 + oy, p.outline);
  c.px(15 + ox, 8 + oy, p.outline);
  // Wings
  const flap =
    ((state === 'working' || state === 'done') && frame % 2 === 1) ||
    (state === 'idle' && (idleBehavior === 'hop' || idleBehavior === 'double_hop' || idleBehavior === 'squish') && frame % 2 === 1)
      ? -1
      : 0;
  c.rect(5 + ox, 12 + oy + flap, 2, 5, p.outline);
  c.rect(17 + ox, 12 + oy + flap, 2, 5, p.outline);
  // Body outline
  c.hline(7 + ox, 8 + oy, 10, p.outline);
  c.rect(6 + ox, 9 + oy, 12, 10, p.outline);
  c.hline(8 + ox, 19 + oy, 8, p.outline);
  // Fill
  c.rect(7 + ox, 9 + oy, 10, 9, p.base);
  c.hline(8 + ox, 18 + oy, 8, p.base);
  // Wing fill
  c.rect(6 + ox, 13 + oy + flap, 1, 3, p.shade);
  c.rect(17 + ox, 13 + oy + flap, 1, 3, p.shade);
  // Feathered belly
  c.rect(9 + ox, 15 + oy, 6, 3, p.light);
  c.px(10 + ox, 16 + oy, p.shade);
  c.px(13 + ox, 16 + oy, p.shade);
  c.px(11 + ox, 17 + oy, p.shade);
  c.px(12 + ox, 17 + oy, p.shade);
  // Beak
  c.px(11 + ox, 14 + oy, p.accent2);
  c.px(12 + ox, 14 + oy, p.accent2);
  // Feet
  c.px(9 + ox, 19 + oy, p.accent2);
  c.px(14 + ox, 19 + oy, p.accent2);
}

function drawEyes(
  c: PixelCanvas,
  eyes: MascotEyes,
  body: MascotBody,
  p: PaletteSpec,
  dx: number,
  dy: number,
  frame: number,
  state: MascotState,
  idleBehavior: MascotIdleBehavior = 'rest',
  variant = 0,
) {
  const ox = dx;
  const oy = dy;
  const isBot = body === 'bot';
  const eyeColor = isBot && !p.dither ? p.eyeLight : p.eye;
  const catchColor = isBot && !p.dither ? p.accent2 : p.eyeLight;

  const drawHappyEyes = () => {
    c.px(8 + ox, 13 + oy, eyeColor);
    c.px(9 + ox, 12 + oy, eyeColor);
    c.px(10 + ox, 13 + oy, eyeColor);
    c.px(13 + ox, 13 + oy, eyeColor);
    c.px(14 + ox, 12 + oy, eyeColor);
    c.px(15 + ox, 13 + oy, eyeColor);
  };

  // State overrides for done & error
  if (state === 'done') {
    drawHappyEyes();
    return;
  }

  if (state === 'error') {
    const col = p.alert;
    // x x eyes
    c.px(8 + ox, 12 + oy, col);
    c.px(10 + ox, 12 + oy, col);
    c.px(9 + ox, 13 + oy, col);
    c.px(8 + ox, 14 + oy, col);
    c.px(10 + ox, 14 + oy, col);

    c.px(13 + ox, 12 + oy, col);
    c.px(15 + ox, 12 + oy, col);
    c.px(14 + ox, 13 + oy, col);
    c.px(13 + ox, 14 + oy, col);
    c.px(15 + ox, 14 + oy, col);
    return;
  }

  // Expressive idle eye behaviors (non-visor)
  if (state === 'idle' && eyes !== 'visor') {
    if (
      (idleBehavior === 'blink' && frame === 1) ||
      (idleBehavior === 'double_blink' && (frame === 1 || frame === 3)) ||
      (idleBehavior === 'rest' && frame === 5)
    ) {
      c.hline(8 + ox, 13 + oy, 3, eyeColor);
      c.hline(13 + ox, 13 + oy, 3, eyeColor);
      return;
    }
    if (idleBehavior === 'wink_left' && (frame === 1 || frame === 2)) {
      c.hline(8 + ox, 13 + oy, 3, eyeColor);
      c.rect(14 + ox, 12 + oy, 2, 2, eyeColor);
      c.px(14 + ox, 12 + oy, catchColor);
      return;
    }
    if (idleBehavior === 'wink_right' && (frame === 1 || frame === 2)) {
      c.rect(8 + ox, 12 + oy, 2, 2, eyeColor);
      c.px(8 + ox, 12 + oy, catchColor);
      c.hline(13 + ox, 13 + oy, 3, eyeColor);
      return;
    }
    if ((idleBehavior === 'hop' && frame === 1) || (idleBehavior === 'double_hop' && (frame === 1 || frame === 3))) {
      drawHappyEyes();
      return;
    }
    if (idleBehavior === 'sleepy_nod' && (frame === 1 || frame === 2 || frame === 3)) {
      c.hline(8 + ox, 12 + oy, 3, p.shade);
      c.hline(8 + ox, 13 + oy, 3, eyeColor);
      c.hline(13 + ox, 12 + oy, 3, p.shade);
      c.hline(13 + ox, 13 + oy, 3, eyeColor);
      return;
    }
  }

  let glanceX = 0;
  if (state === 'idle') {
    if (idleBehavior === 'glance_left' && (frame === 1 || frame === 2)) glanceX = -1;
    else if (idleBehavior === 'glance_right' && (frame === 1 || frame === 2)) glanceX = 1;
    else if (idleBehavior === 'look_around') {
      if (frame === 1 || frame === 2) glanceX = -1;
      else if (frame === 4 || frame === 5) glanceX = 1;
    }
  } else if (state === 'thinking') {
    if (variant % 2 === 0 && frame >= 2 && frame <= 5) glanceX = 1;
    else if (variant % 2 === 1 && frame >= 2 && frame <= 5) glanceX = -1;
  } else if (state === 'waiting' && variant === 1 && frame % 4 >= 2) {
    glanceX = 1;
  }

  if (eyes === 'visor') {
    c.rect(8 + ox, 12 + oy, 8, 2, p.outline);
    c.hline(8 + ox, 12 + oy, 8, p.accent);
    const reverse = variant % 2 === 1 || idleBehavior === 'glance_left';
    const rawPos = state === 'working' ? frame % 6 : Math.floor((frame + variant) / 2) % 6;
    const scanPos = reverse ? 5 - rawPos : rawPos;
    c.px(8 + ox + scanPos, 12 + oy, p.eyeLight);
    c.px(8 + ox + ((scanPos + 1) % 6), 12 + oy, p.spark);
    return;
  }

  if (eyes === 'happy') {
    drawHappyEyes();
    return;
  }

  if (eyes === 'sleepy') {
    c.hline(8 + ox, 12 + oy, 3, p.shade);
    c.hline(8 + ox, 13 + oy, 3, eyeColor);
    c.hline(13 + ox, 12 + oy, 3, p.shade);
    c.hline(13 + ox, 13 + oy, 3, eyeColor);
    return;
  }

  if (eyes === 'glasses') {
    const pupilOffset = glanceX > 0 ? 1 : 0;
    // Frames
    c.rect(7 + ox, 11 + oy, 4, 4, p.outline);
    c.rect(13 + ox, 11 + oy, 4, 4, p.outline);
    c.hline(11 + ox, 12 + oy, 2, p.outline);
    // Lenses
    c.rect(8 + ox, 12 + oy, 2, 2, p.eyeLight);
    c.rect(14 + ox, 12 + oy, 2, 2, p.eyeLight);
    // Pupils
    c.px(8 + ox + pupilOffset, 13 + oy, p.eye);
    c.px(14 + ox + pupilOffset, 13 + oy, p.eye);
    return;
  }

  // dots (default)
  const eyeShift = glanceX;
  const catchOffset = glanceX > 0 ? 1 : 0;
  c.rect(8 + ox + eyeShift, 12 + oy, 2, 2, eyeColor);
  c.rect(14 + ox + eyeShift, 12 + oy, 2, 2, eyeColor);
  c.px(8 + ox + eyeShift + catchOffset, 12 + oy, catchColor);
  c.px(14 + ox + eyeShift + catchOffset, 12 + oy, catchColor);
}

function drawHat(
  c: PixelCanvas,
  hat: MascotHat,
  p: PaletteSpec,
  dx: number,
  dy: number,
  frame: number,
  state: MascotState,
  idleBehavior: MascotIdleBehavior = 'rest',
  variant = 0,
) {
  if (hat === 'none') return;
  const ox = dx;
  const oy = dy;

  if (hat === 'antenna') {
    c.px(11 + ox, 7 + oy, p.outline);
    c.px(11 + ox, 6 + oy, p.outline);
    c.rect(10 + ox, 4 + oy, 3, 2, p.outline);
    const glow =
      state === 'working' || state === 'listening' || (state === 'idle' && idleBehavior === 'sparkle_idle')
        ? frame % 2 === 0
        : (frame + variant) % 4 === 0;
    c.px(11 + ox, 4 + oy, glow ? p.spark : p.accent);
    c.px(11 + ox, 5 + oy, p.accent);
    return;
  }

  if (hat === 'beanie') {
    // Pom-pom
    c.hline(11 + ox, 4 + oy, 2, p.outline);
    c.px(11 + ox, 5 + oy, p.accent2);
    c.px(12 + ox, 5 + oy, p.accent2);
    // Dome
    c.hline(9 + ox, 5 + oy, 6, p.outline);
    c.hline(8 + ox, 6 + oy, 8, p.accent);
    c.hline(7 + ox, 7 + oy, 10, p.accent);
    // Ribbed cuff
    c.hline(7 + ox, 8 + oy, 10, p.outline);
    for (let x = 8; x <= 15; x += 2) c.px(x + ox, 8 + oy, p.accent2);
    return;
  }

  if (hat === 'leaf') {
    const bob = frame % 4 < 2 ? 0 : 1;
    c.px(11 + ox, 7 + oy, p.outline);
    c.hline(11 + ox + bob, 5 + oy, 3, p.outline);
    c.hline(11 + ox + bob, 6 + oy, 3, p.accent);
    c.px(12 + ox + bob, 5 + oy, p.accent);
    return;
  }

  if (hat === 'headphones') {
    // Headband arc
    c.hline(8 + ox, 6 + oy, 8, p.outline);
    c.hline(9 + ox, 6 + oy, 6, p.accent);
    c.px(7 + ox, 7 + oy, p.outline);
    c.px(16 + ox, 7 + oy, p.outline);
    c.px(6 + ox, 8 + oy, p.outline);
    c.px(17 + ox, 8 + oy, p.outline);
    c.px(6 + ox, 9 + oy, p.outline);
    c.px(17 + ox, 9 + oy, p.outline);
    // Earcups
    c.rect(4 + ox, 10 + oy, 2, 5, p.outline);
    c.rect(5 + ox, 11 + oy, 1, 3, p.accent);
    c.rect(18 + ox, 10 + oy, 2, 5, p.outline);
    c.rect(18 + ox, 11 + oy, 1, 3, p.accent);
    return;
  }

  if (hat === 'crown') {
    c.hline(8 + ox, 8 + oy, 8, p.outline);
    c.hline(8 + ox, 7 + oy, 8, p.accent2);
    c.px(8 + ox, 6 + oy, p.accent2);
    c.px(11 + ox, 5 + oy, p.accent2);
    c.px(12 + ox, 5 + oy, p.accent2);
    c.px(11 + ox, 6 + oy, p.accent2);
    c.px(12 + ox, 6 + oy, p.accent2);
    c.px(15 + ox, 6 + oy, p.accent2);
    // Jewel
    c.px(11 + ox, 7 + oy, p.accent);
    c.px(12 + ox, 7 + oy, p.eyeLight);
    return;
  }

  // wizard
  c.hline(6 + ox, 8 + oy, 12, p.outline);
  c.hline(7 + ox, 7 + oy, 10, p.accent);
  c.hline(8 + ox, 6 + oy, 8, p.accent);
  c.hline(9 + ox, 5 + oy, 5, p.accent);
  c.hline(10 + ox, 4 + oy, 3, p.outline);
  c.px(12 + ox, 3 + oy, p.spark);
  c.px(11 + ox, 6 + oy, p.accent2);
}

function drawStateOverlay(
  c: PixelCanvas,
  state: MascotState,
  p: PaletteSpec,
  frame: number,
  idleBehavior: MascotIdleBehavior = 'rest',
  variant = 0,
) {
  if (state === 'idle') {
    if (idleBehavior === 'sparkle_idle' && frame >= 1 && frame <= 3) {
      const cx = variant % 2 === 0 ? 19 : 4;
      const cy = variant < 2 ? 6 : 8;
      c.px(cx, cy, p.spark);
      if (frame === 2) {
        c.px(cx - 1, cy, p.spark);
        c.px(cx + 1, cy, p.spark);
        c.px(cx, cy - 1, p.spark);
        c.px(cx, cy + 1, p.spark);
      }
    }
    return;
  }

  if (state === 'thinking') {
    // Rising thought bubbles o O in upper-right
    const lift = frame % 4;
    c.px(18, 9 - (lift === 3 ? 1 : 0), p.outline);
    if (lift >= 1) {
      c.rect(19, 6, 2, 2, p.outline);
      c.px(19, 6, p.eyeLight);
    }
    if (lift >= 2) {
      c.rect(18, 3, 3, 2, p.outline);
      c.hline(19, 3, 1, p.eyeLight);
    }
    return;
  }

  if (state === 'working') {
    // 3 animated pixel sparks
    const phase = frame % 4;
    const s1 = phase === 0 || phase === 1;
    const s2 = phase === 1 || phase === 2;
    const s3 = phase === 2 || phase === 3;
    if (s1) {
      c.px(19, 5, p.spark);
      c.px(20, 4, p.outline);
    }
    if (s2) {
      c.px(4, 6, p.spark);
      c.px(3, 5, p.outline);
    }
    if (s3) {
      c.px(20, 9, p.spark);
      c.px(19, 8, p.accent2);
    }
    return;
  }

  if (state === 'writing') {
    // Gliding pixel pen / text lines in top-right
    const step = frame % 4;
    c.hline(17, 5, Math.min(4, step + 1), p.outline);
    c.hline(17, 7, Math.max(1, step), p.outline);
    // Tiny pen nib moving along
    const px = 17 + step;
    const py = step < 2 ? 4 : 6;
    c.px(px, py, p.accent);
    c.px(px + 1, py - 1, p.accent2);
    return;
  }

  if (state === 'listening') {
    // Pulsing sound-wave arcs on right side
    const pulse = frame % 3;
    c.px(19, 10, p.accent);
    c.px(19, 11, p.accent);
    c.px(19, 12, p.accent);
    if (pulse >= 1) {
      c.px(20, 9, p.accent);
      c.px(21, 10, p.accent);
      c.px(21, 11, p.accent);
      c.px(21, 12, p.accent);
      c.px(20, 13, p.accent);
    }
    return;
  }

  if (state === 'waiting') {
    // Bouncing pixel ? in top-right
    const bounce = frame % 4 === 1 || frame % 4 === 2 ? -1 : 0;
    c.hline(18, 4 + bounce, 3, p.outline);
    c.px(20, 5 + bounce, p.outline);
    c.px(19, 6 + bounce, p.outline);
    c.px(19, 8 + bounce, p.accent);
    return;
  }

  if (state === 'done') {
    // Twin 4-point pixel sparkles
    const alt = frame % 2 === 0;
    const drawSparkle = (cx: number, cy: number, big: boolean) => {
      c.px(cx, cy, p.spark);
      if (big) {
        c.px(cx - 1, cy, p.spark);
        c.px(cx + 1, cy, p.spark);
        c.px(cx, cy - 1, p.spark);
        c.px(cx, cy + 1, p.spark);
      }
    };
    drawSparkle(19, 5, alt);
    drawSparkle(5, 6, !alt);
    return;
  }

  if (state === 'error') {
    // Crisp pixel ! alert in top-right
    const blink = frame % 4 !== 3;
    if (blink) {
      c.rect(19, 3, 2, 4, p.alert);
      c.rect(19, 8, 2, 2, p.alert);
    }
  }
}

function frameMotion(
  state: MascotState,
  frame: number,
  idleBehavior: MascotIdleBehavior = 'rest',
  variant = 0,
): { dx: number; dy: number } {
  switch (state) {
    case 'idle':
      switch (idleBehavior) {
        case 'hop':
          return { dx: 0, dy: frame === 1 ? -2 : frame === 2 ? -1 : 0 };
        case 'double_hop':
          return { dx: 0, dy: frame === 1 || frame === 3 ? -1 : 0 };
        case 'sway':
          return { dx: frame === 1 ? -1 : frame === 3 ? 1 : 0, dy: 0 };
        case 'sleepy_nod':
          return { dx: 0, dy: frame === 2 ? 1 : 0 };
        case 'peek_up':
          return { dx: 0, dy: frame === 1 || frame === 2 ? -1 : 0 };
        case 'squish':
          return { dx: 0, dy: frame === 2 ? 1 : 0 };
        default:
          return { dx: 0, dy: frame === 2 || frame === 3 ? -1 : 0 };
      }
    case 'thinking':
      return {
        dx: variant === 2 ? (frame % 4 === 1 ? 1 : frame % 4 === 3 ? -1 : 0) : 0,
        dy: frame % 4 < 2 ? 0 : -1,
      };
    case 'working':
      return {
        dx: variant === 1 ? (frame % 4 === 1 ? 1 : frame % 4 === 3 ? -1 : 0) : 0,
        dy: variant === 2 ? (frame % 4 === 1 ? -2 : frame % 2 === 1 ? -1 : 0) : frame % 2 === 1 ? -1 : 0,
      };
    case 'writing':
      return {
        dx: (frame + variant) % 4 === 1 ? 1 : 0,
        dy: frame % 2 === 1 ? -1 : 0,
      };
    case 'listening':
      return {
        dx: variant === 1 && frame % 4 === 2 ? 1 : 0,
        dy: frame % 4 === 1 ? -1 : 0,
      };
    case 'waiting':
      return {
        dx: (frame + variant) % 4 === 2 ? (variant % 2 === 0 ? 1 : -1) : 0,
        dy: variant === 2 && frame % 4 === 1 ? -1 : 0,
      };
    case 'done':
      return {
        dx: variant === 2 ? (frame % 4 === 1 ? -1 : frame % 4 === 3 ? 1 : 0) : 0,
        dy: frame % 2 === 1 ? -2 : 0,
      };
    case 'error': {
      const shake = variant % 2 === 0 ? [-1, 1, -1, 0] : [1, -1, 1, 0];
      return { dx: shake[frame % 4]!, dy: 0 };
    }
  }
}

export function renderMascotSpans(
  mascot: AgentMascot,
  state: MascotState,
  scheme: 'light' | 'dark',
  frame: number,
  idleBehavior: MascotIdleBehavior = 'rest',
  variant = 0,
): { bg: string; spans: Span[] } {
  const pal = PALETTES[mascot.palette][scheme];
  const canvas = new PixelCanvas();
  const { dx, dy } = frameMotion(state, frame, idleBehavior, variant);
  drawBody(canvas, mascot.body, pal, dx, dy, frame, state, idleBehavior, variant);
  drawEyes(canvas, mascot.eyes, mascot.body, pal, dx, dy, frame, state, idleBehavior, variant);
  drawHat(canvas, mascot.hat, pal, dx, dy, frame, state, idleBehavior, variant);
  drawStateOverlay(canvas, state, pal, frame, idleBehavior, variant);
  return { bg: pal.bg, spans: canvas.toSpans() };
}

export type PixelMascotProps = {
  mascot: AgentMascot;
  state?: MascotState;
  size?: number;
  animate?: boolean;
  testID?: string;
  accessibilityLabel?: string;
};

type AnimTick = {
  frame: number;
  idleBehavior: MascotIdleBehavior;
  variant: number;
};

const STATIC_TICK: AnimTick = { frame: 0, idleBehavior: 'rest', variant: 0 };

export const PixelMascot = memo(function PixelMascot({
  mascot,
  state = 'idle',
  size = 48,
  animate = true,
  testID = 'pixel-mascot',
  accessibilityLabel,
}: PixelMascotProps) {
  const { scheme } = useTheme();
  const appMotion = useAppMotion();
  const shouldAnimate = animate && appMotion;
  const [tick, setTick] = useState<AnimTick>(STATIC_TICK);

  useEffect(() => {
    if (!shouldAnimate) {
      setTick(STATIC_TICK);
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const baseMs = FRAME_MS[state];

    // Give each mascot instance its own randomized starting variant, behavior, and stagger
    // so multiple mascots on the Agents screen never animate in lockstep.
    let currentVariant = Math.floor(Math.random() * ACTIVE_VARIANT_COUNT);
    let currentBehavior: MascotIdleBehavior = state === 'idle' ? pickNextIdleBehavior('rest') : 'rest';
    let currentFrame = state === 'idle' ? 0 : Math.floor(Math.random() * FRAME_COUNT);

    setTick({ frame: currentFrame, idleBehavior: currentBehavior, variant: currentVariant });

    const scheduleNext = (delayMs: number) => {
      timer = setTimeout(() => {
        if (cancelled) return;
        if (state === 'idle') {
          const maxLen = IDLE_BEHAVIOR_LENGTH[currentBehavior];
          currentFrame += 1;
          if (currentFrame >= maxLen) {
            currentFrame = 0;
            currentBehavior = pickNextIdleBehavior(currentBehavior);
            currentVariant = Math.floor(Math.random() * ACTIVE_VARIANT_COUNT);
          }
        } else {
          currentFrame = (currentFrame + 1) % FRAME_COUNT;
          if (currentFrame === 0) {
            currentVariant = Math.floor(Math.random() * ACTIVE_VARIANT_COUNT);
          }
        }
        setTick({ frame: currentFrame, idleBehavior: currentBehavior, variant: currentVariant });
        scheduleNext(jitteredMs(baseMs));
      }, delayMs);
    };

    const initialDelay = Math.max(40, Math.round(baseMs * (0.25 + Math.random() * 0.65)));
    scheduleNext(initialDelay);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [shouldAnimate, state]);

  const activeTick = shouldAnimate ? tick : STATIC_TICK;
  const { spans } = useMemo(
    () =>
      renderMascotSpans(
        mascot,
        state,
        scheme,
        activeTick.frame,
        activeTick.idleBehavior,
        activeTick.variant,
      ),
    [
      mascot.body,
      mascot.eyes,
      mascot.hat,
      mascot.palette,
      state,
      scheme,
      activeTick.frame,
      activeTick.idleBehavior,
      activeTick.variant,
    ],
  );

  return (
    <View
      testID={testID}
      accessible={!!accessibilityLabel}
      accessibilityRole={accessibilityLabel ? 'image' : undefined}
      accessibilityLabel={accessibilityLabel}
      style={{
        width: size,
        height: size,
        backgroundColor: 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Svg width={size} height={size} viewBox="0 0 24 24">
        {spans.map((span, index) => (
          <Rect
            key={index}
            x={span.x}
            y={span.y}
            width={span.w}
            height={1}
            fill={span.fill}
          />
        ))}
      </Svg>
    </View>
  );
});
