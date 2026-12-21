import React, { memo, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import type { AgentMascot, MascotBody, MascotEyes, MascotHat, MascotPalette, MascotState } from '../agent-mascot';
import { useAppMotion } from '../app-motion';
import { useTheme } from '../theme';
import { darkColors, lightColors } from '../theme-tokens';

const GRID = 32;
const EYE_CATCHLIGHT = lightColors.onAccent;
const INK_PAPER = lightColors.panel;
const INK_LIGHT = darkColors.foreground;
const LENS_GLARE = lightColors.onAccent;

type PaletteSpec = {
  bg: string;
  outline: string;
  deep: string;
  shade: string;
  base: string;
  light: string;
  highlight: string;
  accent: string;
  accentShade: string;
  accentLight: string;
  accent2: string;
  accent2Light: string;
  screen: string;
  screenRim: string;
  cheek: string;
  eye: string;
  eyeLight: string;
  eyeGlow: string;
  lens: string;
  lensLight: string;
  alert: string;
  spark: string;
  dither?: boolean;
};

const PALETTES: Record<MascotPalette, Record<'light' | 'dark', PaletteSpec>> = {
  terracotta: {
    light: {
      bg: '#f2e0d2',
      outline: '#361a10',
      deep: '#8c351b',
      shade: '#b84c29',
      base: '#e06c42',
      light: '#f4996e',
      highlight: '#ffd0b3',
      accent: '#2f7a6d',
      accentShade: '#1d544b',
      accentLight: '#63b5a6',
      accent2: '#f2b838',
      accent2Light: '#ffe38c',
      screen: '#18222e',
      screenRim: '#293748',
      cheek: '#f08682',
      eye: '#1c100c',
      eyeLight: EYE_CATCHLIGHT,
      eyeGlow: '#b8f4ff',
      lens: '#cbe6ff',
      lensLight: LENS_GLARE,
      alert: '#d93829',
      spark: '#ffe073',
    },
    dark: {
      bg: '#33221c',
      outline: '#1c0d08',
      deep: '#963b1f',
      shade: '#c4542f',
      base: '#eb794e',
      light: '#faa882',
      highlight: '#ffd8bf',
      accent: '#429688',
      accentShade: '#26665b',
      accentLight: '#7acbc0',
      accent2: '#f7c548',
      accent2Light: '#ffeb9e',
      screen: '#141d29',
      screenRim: '#253345',
      cheek: '#f59590',
      eye: '#140b08',
      eyeLight: EYE_CATCHLIGHT,
      eyeGlow: '#c7f7ff',
      lens: '#d4ecff',
      lensLight: LENS_GLARE,
      alert: '#f56558',
      spark: '#ffe680',
    },
  },
  sage: {
    light: {
      bg: '#d4eed8',
      outline: '#113320',
      deep: '#1d663a',
      shade: '#2b8a4e',
      base: '#44b868',
      light: '#74d98c',
      highlight: '#b0f2bd',
      accent: '#d96b2b',
      accentShade: '#9e4314',
      accentLight: '#f59c56',
      accent2: '#f2c138',
      accent2Light: '#ffe88a',
      screen: '#13241d',
      screenRim: '#213b30',
      cheek: '#349e56',
      eye: '#0e1a18',
      eyeLight: EYE_CATCHLIGHT,
      eyeGlow: '#b8ffe0',
      lens: '#c9edff',
      lensLight: LENS_GLARE,
      alert: '#d93b30',
      spark: '#ffe680',
    },
    dark: {
      bg: '#1c2e22',
      outline: '#0b2114',
      deep: '#217040',
      shade: '#319655',
      base: '#4ec472',
      light: '#82e39a',
      highlight: '#bdf7c9',
      accent: '#e87835',
      accentShade: '#a84a18',
      accentLight: '#ffa966',
      accent2: '#f7cb48',
      accent2Light: '#ffed9e',
      screen: '#101f19',
      screenRim: '#1d362b',
      cheek: '#3ba85e',
      eye: '#0b1413',
      eyeLight: EYE_CATCHLIGHT,
      eyeGlow: '#c7ffe8',
      lens: '#d1f0ff',
      lensLight: LENS_GLARE,
      alert: '#f56a5e',
      spark: '#ffea8c',
    },
  },
  cobalt: {
    light: {
      bg: '#d6e6fa',
      outline: '#0d2147',
      deep: '#14448f',
      shade: '#1e63bf',
      base: '#2e86e8',
      light: '#5eaaf7',
      highlight: '#a6d6ff',
      accent: '#e8a025',
      accentShade: '#a8690f',
      accentLight: '#ffd15c',
      accent2: '#f2b82e',
      accent2Light: '#ffeb85',
      screen: '#101c33',
      screenRim: '#1e3257',
      cheek: '#2673cc',
      eye: '#0d1524',
      eyeLight: EYE_CATCHLIGHT,
      eyeGlow: '#b8f4ff',
      lens: '#c7e6ff',
      lensLight: LENS_GLARE,
      alert: '#d93832',
      spark: '#ffeb85',
    },
    dark: {
      bg: '#19273d',
      outline: '#08152e',
      deep: '#194fa3',
      shade: '#246fd1',
      base: '#3a92f2',
      light: '#6eb5ff',
      highlight: '#b3deff',
      accent: '#f2ad33',
      accentShade: '#b57414',
      accentLight: '#ffdb73',
      accent2: '#f7c33e',
      accent2Light: '#fff099',
      screen: '#0d172b',
      screenRim: '#1a2c4d',
      cheek: '#2e7fd9',
      eye: '#09101c',
      eyeLight: EYE_CATCHLIGHT,
      eyeGlow: '#c7f7ff',
      lens: '#d1ecff',
      lensLight: LENS_GLARE,
      alert: '#f56a62',
      spark: '#fff099',
    },
  },
  amber: {
    light: {
      bg: '#f7ead0',
      outline: '#3b2108',
      deep: '#9e5a0b',
      shade: '#cc7c14',
      base: '#f2ab27',
      light: '#ffd059',
      highlight: '#fff1a8',
      accent: '#2c6eb5',
      accentShade: '#19467d',
      accentLight: '#63a8ed',
      accent2: '#ffdc40',
      accent2Light: '#fff8b8',
      screen: '#131d2e',
      screenRim: '#22334d',
      cheek: '#e69422',
      eye: '#1c140b',
      eyeLight: EYE_CATCHLIGHT,
      eyeGlow: '#8ceaff',
      lens: '#cbe8ff',
      lensLight: LENS_GLARE,
      alert: '#d9362b',
      spark: '#fff399',
    },
    dark: {
      bg: '#332717',
      outline: '#211203',
      deep: '#a8610e',
      shade: '#d6861c',
      base: '#f7b636',
      light: '#ffd86e',
      highlight: '#fff5ba',
      accent: '#3b82cc',
      accentShade: '#21548f',
      accentLight: '#78b8f7',
      accent2: '#ffe259',
      accent2Light: '#fffac7',
      screen: '#101929',
      screenRim: '#1e2e47',
      cheek: '#eb9d2c',
      eye: '#140e07',
      eyeLight: EYE_CATCHLIGHT,
      eyeGlow: '#a3f0ff',
      lens: '#d4eeff',
      lensLight: LENS_GLARE,
      alert: '#f5685d',
      spark: '#fff6ad',
    },
  },
  plum: {
    light: {
      bg: '#ebd9f5',
      outline: '#22133d',
      deep: '#512d87',
      shade: '#6e42b0',
      base: '#9263d4',
      light: '#b992f0',
      highlight: '#e2d1ff',
      accent: '#eb9c26',
      accentShade: '#ad680e',
      accentLight: '#ffd05c',
      accent2: '#2eb8b0',
      accent2Light: '#80f0e8',
      screen: '#181833',
      screenRim: '#2a2a54',
      cheek: '#a774e3',
      eye: '#140e24',
      eyeLight: EYE_CATCHLIGHT,
      eyeGlow: '#e8e0ff',
      lens: '#cce8ff',
      lensLight: LENS_GLARE,
      alert: '#d93848',
      spark: '#ffe073',
    },
    dark: {
      bg: '#281e36',
      outline: '#140a26',
      deep: '#5b3496',
      shade: '#7b4dc2',
      base: '#a070e3',
      light: '#c7a3f7',
      highlight: '#ebdeff',
      accent: '#f5a833',
      accentShade: '#b87214',
      accentLight: '#ffda70',
      accent2: '#3cc9c0',
      accent2Light: '#94f7f0',
      screen: '#13132b',
      screenRim: '#23234a',
      cheek: '#b380ed',
      eye: '#0e0a1a',
      eyeLight: EYE_CATCHLIGHT,
      eyeGlow: '#f0ebff',
      lens: '#d4eeff',
      lensLight: LENS_GLARE,
      alert: '#f56a78',
      spark: '#ffe680',
    },
  },
  silver: {
    light: {
      bg: '#d7e0ed',
      outline: '#252b38',
      deep: '#6a7487',
      shade: '#98a4b8',
      base: '#d4deec',
      light: INK_LIGHT,
      highlight: EYE_CATCHLIGHT,
      accent: '#596375',
      accentShade: '#39404f',
      accentLight: '#b8c4d6',
      accent2: '#b8c4d6',
      accent2Light: INK_LIGHT,
      screen: '#232836',
      screenRim: '#384054',
      cheek: '#bac4d6',
      eye: '#1c212b',
      eyeLight: EYE_CATCHLIGHT,
      eyeGlow: EYE_CATCHLIGHT,
      lens: '#d4ebff',
      lensLight: LENS_GLARE,
      alert: '#d93832',
      spark: '#ffe473',
    },
    dark: {
      bg: '#232730',
      outline: '#161a24',
      deep: '#6e798c',
      shade: '#9da9bf',
      base: '#d6e0ee',
      light: INK_LIGHT,
      highlight: EYE_CATCHLIGHT,
      accent: '#6a758a',
      accentShade: '#424a5c',
      accentLight: '#c2cde0',
      accent2: '#c2cde0',
      accent2Light: EYE_CATCHLIGHT,
      screen: '#1d2230',
      screenRim: '#323a4d',
      cheek: '#c2cde0',
      eye: '#161a24',
      eyeLight: EYE_CATCHLIGHT,
      eyeGlow: EYE_CATCHLIGHT,
      lens: '#d4ecff',
      lensLight: LENS_GLARE,
      alert: '#f56a62',
      spark: '#ffea85',
    },
  },
  ink: {
    light: {
      bg: '#eae4d6',
      outline: '#1e1d1a',
      deep: '#1e1d1a',
      shade: '#1e1d1a',
      base: INK_PAPER,
      light: INK_PAPER,
      highlight: INK_PAPER,
      accent: '#1e1d1a',
      accentShade: '#1e1d1a',
      accentLight: INK_PAPER,
      accent2: '#1e1d1a',
      accent2Light: INK_PAPER,
      screen: INK_PAPER,
      screenRim: '#1e1d1a',
      cheek: '#1e1d1a',
      eye: '#1e1d1a',
      eyeLight: INK_PAPER,
      eyeGlow: '#1e1d1a',
      lens: INK_PAPER,
      lensLight: INK_PAPER,
      alert: '#1e1d1a',
      spark: '#1e1d1a',
      dither: true,
    },
    dark: {
      bg: '#222326',
      outline: INK_LIGHT,
      deep: INK_LIGHT,
      shade: INK_LIGHT,
      base: '#2b2c30',
      light: '#2b2c30',
      highlight: '#2b2c30',
      accent: INK_LIGHT,
      accentShade: INK_LIGHT,
      accentLight: '#2b2c30',
      accent2: INK_LIGHT,
      accent2Light: '#2b2c30',
      screen: '#2b2c30',
      screenRim: INK_LIGHT,
      cheek: INK_LIGHT,
      eye: INK_LIGHT,
      eyeLight: '#2b2c30',
      eyeGlow: INK_LIGHT,
      lens: '#2b2c30',
      lensLight: '#2b2c30',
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
  if (previous !== 'rest' && Math.random() < 0.42) return 'rest';
  const pool = ACTIVE_IDLE_BEHAVIORS.filter((b) => b !== previous);
  return pool[Math.floor(Math.random() * pool.length)] ?? 'blink';
}

function jitteredMs(base: number): number {
  return Math.max(60, Math.round(base * (0.75 + Math.random() * 0.5)));
}

type Span = { x: number; y: number; w: number; fill: string };

class PixelCanvas {
  grid: (string | null)[] = new Array(GRID * GRID).fill(null);

  px(x: number, y: number, fill: string | null) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= GRID || iy < 0 || iy >= GRID) return;
    this.grid[iy * GRID + ix] = fill;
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

  hline(x: number, y: number, w: number, fill: string | null) {
    for (let dx = 0; dx < w; dx++) this.px(x + dx, y, fill);
  }

  vline(x: number, y: number, h: number, fill: string | null) {
    for (let dy = 0; dy < h; dy++) this.px(x, y + dy, fill);
  }

  /** Draw a symmetric horizontal row centered on x=15.5 with given half-span from 16. */
  symSpan(cx: number, y: number, halfWidth: number, fill: string | null) {
    this.hline(cx - halfWidth, y, halfWidth * 2, fill);
  }

  toSpans(): Span[] {
    const spans: Span[] = [];
    for (let y = 0; y < GRID; y++) {
      let x = 0;
      const row = y * GRID;
      while (x < GRID) {
        const fill = this.grid[row + x];
        if (!fill) {
          x++;
          continue;
        }
        let w = 1;
        while (x + w < GRID && this.grid[row + x + w] === fill) w++;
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

function drawDeep(c: PixelCanvas, x: number, y: number, w: number, h: number, p: PaletteSpec) {
  if (p.dither) {
    c.ditherRect(x, y, w, h, p.deep, p.base);
  } else {
    c.rect(x, y, w, h, p.deep);
  }
}

function drawCheek(c: PixelCanvas, x: number, y: number, w: number, h: number, p: PaletteSpec) {
  if (p.dither) {
    c.ditherRect(x, y, w, h, p.cheek, p.base);
  } else {
    c.rect(x, y, w, h, p.cheek);
  }
}

function usesCrtScreen(body: MascotBody, eyes: MascotEyes): boolean {
  if (body === 'mailbot') return true;
  if (body === 'bot' && eyes !== 'glasses') return true;
  return false;
}

function drawBody(
  c: PixelCanvas,
  body: MascotBody,
  eyes: MascotEyes,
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
  const squish =
    (state === 'working' && frame % 2 === 1) ||
    (state === 'idle' && idleBehavior === 'squish' && (frame === 1 || frame === 2)) ||
    (state === 'idle' && (idleBehavior === 'hop' || idleBehavior === 'double_hop') && frame === 0)
      ? 1
      : 0;

  if (body === 'frog') {
    const sy = oy + squish;
    // Chunky emerald frog silhouette with twin top eye-humps and stubby feet
    // Outline
    c.hline(8 + ox, 9 + sy, 5, p.outline);
    c.hline(19 + ox, 9 + sy, 5, p.outline);
    c.hline(7 + ox, 10 + sy, 7, p.outline);
    c.hline(18 + ox, 10 + sy, 7, p.outline);
    c.hline(6 + ox, 11 + sy, 20, p.outline);
    c.rect(5 + ox, 12 + sy, 22, 6 - squish, p.outline);
    c.rect(4 + ox, 17 + oy, 24, 7, p.outline);
    c.rect(5 + ox, 24 + oy, 22, 3, p.outline);
    c.hline(6 + ox, 27 + oy, 20, p.outline);
    // Stubby feet outline
    c.rect(7 + ox, 27 + oy, 6, 3, p.outline);
    c.rect(19 + ox, 27 + oy, 6, 3, p.outline);

    // Inner fill
    c.hline(8 + ox, 10 + sy, 5, p.light);
    c.hline(19 + ox, 10 + sy, 5, p.light);
    c.hline(7 + ox, 11 + sy, 7, p.light);
    c.hline(18 + ox, 11 + sy, 7, p.light);
    c.hline(6 + ox, 12 + sy, 20, p.base);
    c.hline(7 + ox, 12 + sy, 6, p.light);
    c.hline(19 + ox, 12 + sy, 6, p.light);
    c.rect(6 + ox, 13 + sy, 20, 5 - squish, p.base);
    c.rect(5 + ox, 17 + oy, 22, 7, p.base);
    c.rect(6 + ox, 24 + oy, 20, 2, p.base);

    // Rich lower & side shading
    drawShade(c, 5 + ox, 21 + oy, 2, 3, p);
    drawShade(c, 25 + ox, 21 + oy, 2, 3, p);
    drawShade(c, 6 + ox, 23 + oy, 20, 3, p);
    drawDeep(c, 7 + ox, 25 + oy, 18, 2, p);
    // Feet fill
    drawShade(c, 8 + ox, 27 + oy, 4, 2, p);
    drawDeep(c, 8 + ox, 28 + oy, 4, 1, p);
    drawShade(c, 20 + ox, 27 + oy, 4, 2, p);
    drawDeep(c, 20 + ox, 28 + oy, 4, 1, p);

    // Soft cheeks
    drawCheek(c, 6 + ox, 19 + oy, 3, 2, p);
    drawCheek(c, 23 + ox, 19 + oy, 3, 2, p);

    // Cute tiny nostrils & smile
    c.px(14 + ox, 16 + oy, p.deep);
    c.px(17 + ox, 16 + oy, p.deep);
    c.px(13 + ox, 19 + oy, p.outline);
    c.hline(14 + ox, 20 + oy, 4, p.outline);
    c.px(18 + ox, 19 + oy, p.outline);
    return;
  }

  if (body === 'egg') {
    const sy = oy + squish;
    // Glossy egg-shaped dome outline
    c.hline(12 + ox, 9 + sy, 8, p.outline);
    c.hline(10 + ox, 10 + sy, 12, p.outline);
    c.hline(9 + ox, 11 + sy, 14, p.outline);
    c.hline(8 + ox, 12 + sy, 16, p.outline);
    c.rect(7 + ox, 13 + sy, 18, 3, p.outline);
    c.rect(6 + ox, 16 + sy, 20, 3 - squish, p.outline);
    c.rect(5 + ox, 18 + oy, 22, 6, p.outline);
    c.hline(6 + ox, 24 + oy, 20, p.outline);
    c.hline(8 + ox, 25 + oy, 16, p.outline);

    // Egg dome fill
    c.hline(12 + ox, 10 + sy, 8, p.light);
    c.hline(10 + ox, 11 + sy, 12, p.light);
    c.hline(9 + ox, 12 + sy, 14, p.base);
    c.hline(8 + ox, 13 + sy, 16, p.base);
    c.rect(7 + ox, 14 + sy, 18, 4 - squish, p.base);
    c.rect(6 + ox, 18 + oy, 20, 6, p.base);
    c.hline(8 + ox, 24 + oy, 16, p.base);

    // Glossy specular top-left shine (signature Dr. Eggbot highlight)
    c.hline(11 + ox, 11 + sy, 4, p.highlight);
    c.hline(10 + ox, 12 + sy, 4, p.eyeLight);
    c.hline(9 + ox, 13 + sy, 3, p.highlight);
    c.px(9 + ox, 14 + sy, p.light);

    // Cylindrical side & lower shading
    drawShade(c, 6 + ox, 18 + oy, 2, 5, p);
    drawShade(c, 24 + ox, 18 + oy, 2, 5, p);
    drawShade(c, 7 + ox, 22 + oy, 18, 2, p);
    drawDeep(c, 8 + ox, 24 + oy, 16, 1, p);

    // Cheek specular glints & deadpan white mouth bar
    c.hline(7 + ox, 20 + oy, 2, p.highlight);
    c.px(23 + ox, 20 + oy, p.highlight);
    c.hline(11 + ox, 21 + oy, 10, p.eyeLight);

    // Dark metallic hover-base underneath
    const hoverDip = state === 'working' && frame % 2 === 1 ? 1 : 0;
    c.hline(8 + ox, 25 + oy + hoverDip, 16, p.outline);
    c.hline(9 + ox, 26 + oy + hoverDip, 14, p.screen);
    c.hline(10 + ox, 27 + oy + hoverDip, 12, p.outline);
    c.hline(11 + ox, 26 + oy + hoverDip, 10, p.screenRim);
    c.hline(12 + ox, 28 + oy + hoverDip, 8, p.outline);
    return;
  }

  if (body === 'mailbot') {
    // Side ear-pods
    c.rect(4 + ox, 16 + oy, 2, 6, p.outline);
    c.rect(5 + ox, 17 + oy, 1, 4, p.light);
    c.rect(26 + ox, 16 + oy, 2, 6, p.outline);
    c.rect(26 + ox, 17 + oy, 1, 4, p.shade);

    // Rounded pill body outline
    c.hline(9 + ox, 10 + oy, 14, p.outline);
    c.hline(7 + ox, 11 + oy, 18, p.outline);
    c.rect(6 + ox, 12 + oy, 20, 14, p.outline);
    c.hline(7 + ox, 26 + oy, 18, p.outline);
    c.hline(9 + ox, 27 + oy, 14, p.outline);
    c.hline(10 + ox, 28 + oy, 12, p.outline);

    // Fill + 3D shading
    c.hline(9 + ox, 11 + oy, 14, p.light);
    c.hline(7 + ox, 12 + oy, 18, p.light);
    c.hline(9 + ox, 12 + oy, 5, p.highlight);
    c.rect(7 + ox, 13 + oy, 18, 13, p.base);
    c.vline(7 + ox, 13 + oy, 11, p.light);
    drawShade(c, 23 + ox, 13 + oy, 2, 12, p);
    drawShade(c, 8 + ox, 25 + oy, 16, 2, p);
    drawDeep(c, 10 + ox, 27 + oy, 12, 1, p);

    // Dark rounded CRT visor
    c.hline(9 + ox, 13 + oy, 14, p.outline);
    c.rect(8 + ox, 14 + oy, 16, 6, p.outline);
    c.hline(9 + ox, 20 + oy, 14, p.outline);
    c.rect(9 + ox, 14 + oy, 14, 6, p.screen);
    c.hline(9 + ox, 14 + oy, 14, p.screenRim);

    // Crisp envelope badge on belly
    c.rect(10 + ox, 21 + oy, 12, 6, p.highlight);
    c.hline(10 + ox, 21 + oy, 12, p.eyeLight);
    c.rect(11 + ox, 22 + oy, 10, 4, p.highlight);
    // V-flap lines
    c.px(11 + ox, 22 + oy, p.base);
    c.px(12 + ox, 22 + oy, p.shade);
    c.px(13 + ox, 23 + oy, p.shade);
    c.px(14 + ox, 24 + oy, p.shade);
    c.hline(15 + ox, 24 + oy, 2, p.deep);
    c.px(17 + ox, 24 + oy, p.shade);
    c.px(18 + ox, 23 + oy, p.shade);
    c.px(19 + ox, 22 + oy, p.shade);
    c.px(20 + ox, 22 + oy, p.base);
    return;
  }

  if (body === 'bot') {
    const showCrt = usesCrtScreen(body, eyes);
    // Side ear-bolts
    c.rect(4 + ox, 15 + oy, 2, 6, p.outline);
    c.rect(5 + ox, 16 + oy, 1, 4, p.accent);
    c.px(5 + ox, 16 + oy, p.accentLight);
    c.rect(26 + ox, 15 + oy, 2, 6, p.outline);
    c.rect(26 + ox, 16 + oy, 1, 4, p.accent);
    c.px(26 + ox, 16 + oy, p.accentLight);

    // Main chassis outline (chunky rounded robot head/body)
    c.hline(8 + ox, 10 + oy, 16, p.outline);
    c.hline(7 + ox, 11 + oy, 18, p.outline);
    c.rect(6 + ox, 12 + oy, 20, 14, p.outline);
    c.hline(7 + ox, 26 + oy, 18, p.outline);
    c.hline(8 + ox, 27 + oy, 16, p.outline);
    c.hline(10 + ox, 28 + oy, 12, p.outline);

    // Chassis fill with rich metallic shading
    c.hline(8 + ox, 11 + oy, 16, p.light);
    c.hline(7 + ox, 12 + oy, 18, p.light);
    c.rect(7 + ox, 13 + oy, 18, 13, p.base);
    c.hline(8 + ox, 26 + oy, 16, p.base);
    // Left highlight & right/bottom shading
    c.vline(7 + ox, 12 + oy, 13, p.light);
    c.vline(8 + ox, 12 + oy, 12, p.highlight);
    drawShade(c, 23 + ox, 12 + oy, 2, 13, p);
    drawShade(c, 7 + ox, 24 + oy, 18, 2, p);
    drawDeep(c, 9 + ox, 26 + oy, 14, 2, p);

    if (showCrt) {
      // Dark CRT screen bezel
      c.hline(9 + ox, 13 + oy, 14, p.outline);
      c.rect(8 + ox, 14 + oy, 16, 7, p.outline);
      c.hline(9 + ox, 21 + oy, 14, p.outline);
      c.rect(9 + ox, 14 + oy, 14, 7, p.screen);
      c.hline(9 + ox, 14 + oy, 14, p.screenRim);

      // Metallic chin speaker / grille
      c.rect(12 + ox, 23 + oy, 8, 4, p.outline);
      c.rect(13 + ox, 24 + oy, 6, 3, p.accent);
      c.hline(13 + ox, 24 + oy, 6, p.accentLight);
      c.hline(13 + ox, 26 + oy, 6, p.accentShade);
      // Animated status LED / grille bars
      const ledOn =
        state === 'working'
          ? (frame + variant) % 2 === 0
          : state === 'error'
            ? true
            : state === 'idle' && (idleBehavior === 'sparkle_idle' || idleBehavior === 'hop')
              ? frame % 2 === 1
              : (frame + variant) % 4 === 0;
      c.px(14 + ox, 25 + oy, p.outline);
      c.px(16 + ox, 25 + oy, ledOn ? (state === 'error' ? p.alert : p.spark) : p.outline);
      c.px(18 + ox, 25 + oy, p.outline);
    } else {
      // Friendly full-face robot (Tecglass Expert with glasses!)
      // Subtle nose & warm smile
      c.px(15 + ox, 20 + oy, p.outline);
      c.px(16 + ox, 20 + oy, p.outline);
      c.px(13 + ox, 22 + oy, p.shade);
      c.hline(14 + ox, 23 + oy, 4, p.shade);
      c.px(18 + ox, 22 + oy, p.shade);
      // Amber/accent chin gem / goatee
      c.px(15 + ox, 23 + oy, p.accentLight);
      c.px(16 + ox, 23 + oy, p.accent);
      c.hline(14 + ox, 24 + oy, 4, p.accent);
      c.px(15 + ox, 24 + oy, p.accentLight);
      c.hline(14 + ox, 25 + oy, 4, p.accentShade);
      c.hline(15 + ox, 26 + oy, 2, p.accentShade);
    }

    // Compact feet
    c.rect(9 + ox, 28 + oy, 4, 1, p.outline);
    c.rect(19 + ox, 28 + oy, 4, 1, p.outline);
    return;
  }

  if (body === 'blob') {
    const sy = oy + squish;
    // Cute subtle side ear-nubs (like Researcher!)
    c.rect(4 + ox, 17 + oy, 2, 5, p.outline);
    c.rect(5 + ox, 18 + oy, 1, 3, p.shade);
    c.rect(26 + ox, 17 + oy, 2, 5, p.outline);
    c.rect(26 + ox, 18 + oy, 1, 3, p.shade);

    // Chunky round body outline
    c.hline(10 + ox, 9 + sy, 12, p.outline);
    c.hline(8 + ox, 10 + sy, 16, p.outline);
    c.hline(7 + ox, 11 + sy, 18, p.outline);
    c.rect(6 + ox, 12 + sy, 20, 5 - squish, p.outline);
    c.rect(5 + ox, 16 + oy, 22, 8, p.outline);
    c.hline(6 + ox, 24 + oy, 20, p.outline);
    c.hline(7 + ox, 25 + oy, 18, p.outline);
    c.hline(8 + ox, 26 + oy, 16, p.outline);
    c.hline(10 + ox, 27 + oy, 12, p.outline);
    c.hline(11 + ox, 28 + oy, 10, p.outline);

    // Inner fill + spherical multi-tone shading
    c.hline(10 + ox, 10 + sy, 12, p.light);
    c.hline(8 + ox, 11 + sy, 16, p.light);
    c.hline(9 + ox, 11 + sy, 6, p.highlight);
    c.hline(7 + ox, 12 + sy, 18, p.base);
    c.hline(8 + ox, 12 + sy, 5, p.light);
    c.rect(6 + ox, 13 + sy, 20, 11 - squish, p.base);
    c.hline(7 + ox, 24 + oy, 18, p.base);
    c.hline(8 + ox, 25 + oy, 16, p.base);
    c.hline(10 + ox, 26 + oy, 12, p.base);

    drawShade(c, 6 + ox, 21 + oy, 2, 3, p);
    drawShade(c, 24 + ox, 21 + oy, 2, 3, p);
    drawShade(c, 7 + ox, 24 + oy, 18, 2, p);
    drawDeep(c, 9 + ox, 26 + oy, 14, 2, p);

    // Cute tiny nose/mouth + glossy belly emblem (Researcher magnifying glass/badge feel)
    c.hline(15 + ox, 20 + oy, 2, p.outline);
    if (eyes === 'glasses') {
      c.rect(13 + ox, 22 + oy, 6, 4, p.shade);
      c.rect(14 + ox, 22 + oy, 4, 3, p.light);
      c.hline(15 + ox, 22 + oy, 2, p.highlight);
      c.px(18 + ox, 25 + oy, p.light);
      c.px(19 + ox, 26 + oy, p.shade);
    } else {
      drawCheek(c, 7 + ox, 19 + oy, 2, 2, p);
      drawCheek(c, 23 + ox, 19 + oy, 2, 2, p);
    }
    return;
  }

  if (body === 'cat') {
    // Pointy ears
    c.px(8 + ox, 7 + oy, p.outline);
    c.hline(7 + ox, 8 + oy, 3, p.outline);
    c.hline(7 + ox, 9 + oy, 4, p.outline);
    c.px(23 + ox, 7 + oy, p.outline);
    c.hline(22 + ox, 8 + oy, 3, p.outline);
    c.hline(21 + ox, 9 + oy, 4, p.outline);

    // Body outline
    c.hline(8 + ox, 10 + oy, 16, p.outline);
    c.rect(6 + ox, 11 + oy, 20, 15, p.outline);
    c.hline(7 + ox, 26 + oy, 18, p.outline);
    c.hline(9 + ox, 27 + oy, 14, p.outline);
    c.hline(10 + ox, 28 + oy, 12, p.outline);

    // Ear fills & inner pink ears
    c.px(8 + ox, 8 + oy, p.light);
    c.hline(8 + ox, 9 + oy, 2, p.base);
    c.px(8 + ox, 10 + oy, p.cheek);
    c.px(23 + ox, 8 + oy, p.light);
    c.hline(22 + ox, 9 + oy, 2, p.base);
    c.px(23 + ox, 10 + oy, p.cheek);

    // Body fill + shading
    c.hline(8 + ox, 11 + oy, 16, p.light);
    c.rect(7 + ox, 12 + oy, 18, 14, p.base);
    c.hline(9 + ox, 26 + oy, 14, p.base);
    // Soft light belly
    c.rect(11 + ox, 21 + oy, 10, 5, p.light);
    c.hline(12 + ox, 21 + oy, 8, p.highlight);
    drawShade(c, 7 + ox, 23 + oy, 3, 3, p);
    drawShade(c, 22 + ox, 23 + oy, 3, 3, p);
    drawDeep(c, 9 + ox, 26 + oy, 14, 2, p);

    // Cute nose, mouth & cheeks
    drawCheek(c, 7 + ox, 19 + oy, 2, 2, p);
    drawCheek(c, 23 + ox, 19 + oy, 2, 2, p);
    c.hline(15 + ox, 19 + oy, 2, p.outline);
    c.px(14 + ox, 20 + oy, p.outline);
    c.px(17 + ox, 20 + oy, p.outline);

    // Swishing tail on left
    const tailUp =
      state === 'idle' && (idleBehavior === 'sway' || idleBehavior === 'squish' || idleBehavior === 'hop' || idleBehavior === 'double_hop')
        ? frame % 2 === 1
        : (frame + variant) % 4 === 1 || (frame + variant) % 4 === 2;
    c.rect(4 + ox, 22 + oy, 2, 3, p.outline);
    c.rect(3 + ox, (tailUp ? 18 : 20) + oy, 2, 4, p.outline);
    c.rect(4 + ox, (tailUp ? 19 : 21) + oy, 1, 3, p.base);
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
    c.hline(11 + ox, 9 + oy, 10, p.outline);
    c.hline(9 + ox, 10 + oy, 14, p.outline);
    c.hline(7 + ox, 11 + oy, 18, p.outline);
    c.rect(6 + ox, 12 + oy, 20, 15, p.outline);

    // Fill + shading
    c.hline(11 + ox, 10 + oy, 10, p.light);
    c.hline(9 + ox, 11 + oy, 14, p.light);
    c.hline(10 + ox, 11 + oy, 5, p.highlight);
    c.rect(7 + ox, 12 + oy, 18, 14, p.base);
    c.vline(8 + ox, 12 + oy, 5, p.light);
    drawShade(c, 22 + ox, 13 + oy, 3, 13, p);
    drawDeep(c, 24 + ox, 15 + oy, 1, 11, p);

    // Animated wavy skirt
    for (let x = 6; x <= 25; x++) {
      const dip = (x + wave) % 4 < 2;
      c.px(x + ox, 26 + oy, dip ? p.base : p.outline);
      c.px(x + ox, 27 + oy, dip ? p.shade : null);
      c.px(x + ox, 28 + oy, dip ? p.outline : null);
    }
    c.px(6 + ox, 26 + oy, p.outline);
    c.px(25 + ox, 26 + oy, p.outline);
    drawCheek(c, 7 + ox, 19 + oy, 2, 2, p);
    drawCheek(c, 23 + ox, 19 + oy, 2, 2, p);
    return;
  }

  if (body === 'sprout') {
    const sway =
      state === 'idle' && (idleBehavior === 'sway' || idleBehavior === 'peek_up' || idleBehavior === 'hop')
        ? frame % 2 === 1
          ? 1
          : 0
        : (frame + variant) % 4 < 2
          ? 0
          : 1;
    // Swaying top leaves
    c.rect(15 + ox, 7 + oy, 2, 3, p.outline);
    c.px(15 + ox, 8 + oy, p.accent);
    c.hline(10 + ox + sway, 4 + oy, 5, p.outline);
    c.hline(11 + ox + sway, 5 + oy, 4, p.accentLight);
    c.hline(12 + ox + sway, 6 + oy, 3, p.accent);
    c.hline(17 + ox - sway, 4 + oy, 5, p.outline);
    c.hline(17 + ox - sway, 5 + oy, 4, p.accentLight);
    c.hline(17 + ox - sway, 6 + oy, 3, p.accent);

    // Bulb body outline
    c.hline(11 + ox, 10 + oy, 10, p.outline);
    c.hline(8 + ox, 11 + oy, 16, p.outline);
    c.rect(6 + ox, 12 + oy, 20, 13, p.outline);
    c.hline(7 + ox, 25 + oy, 18, p.outline);
    c.hline(9 + ox, 26 + oy, 14, p.outline);
    c.hline(11 + ox, 27 + oy, 10, p.outline);

    // Fill + shading
    c.hline(11 + ox, 11 + oy, 10, p.light);
    c.hline(8 + ox, 12 + oy, 16, p.light);
    c.hline(10 + ox, 12 + oy, 4, p.highlight);
    c.rect(7 + ox, 13 + oy, 18, 12, p.base);
    c.hline(9 + ox, 25 + oy, 14, p.base);
    drawShade(c, 7 + ox, 22 + oy, 18, 3, p);
    drawDeep(c, 9 + ox, 25 + oy, 14, 2, p);
    drawCheek(c, 7 + ox, 19 + oy, 2, 2, p);
    drawCheek(c, 23 + ox, 19 + oy, 2, 2, p);
    c.hline(14 + ox, 20 + oy, 4, p.outline);
    return;
  }

  // owl
  // Ear tufts
  c.rect(7 + ox, 8 + oy, 3, 3, p.outline);
  c.px(8 + ox, 9 + oy, p.light);
  c.rect(22 + ox, 8 + oy, 3, 3, p.outline);
  c.px(23 + ox, 9 + oy, p.light);
  // Wings
  const flap =
    ((state === 'working' || state === 'done') && frame % 2 === 1) ||
    (state === 'idle' && (idleBehavior === 'hop' || idleBehavior === 'double_hop' || idleBehavior === 'squish') && frame % 2 === 1)
      ? -1
      : 0;
  c.rect(4 + ox, 15 + oy + flap, 3, 8, p.outline);
  c.rect(5 + ox, 16 + oy + flap, 2, 6, p.shade);
  c.rect(25 + ox, 15 + oy + flap, 3, 8, p.outline);
  c.rect(25 + ox, 16 + oy + flap, 2, 6, p.shade);

  // Body outline
  c.hline(9 + ox, 10 + oy, 14, p.outline);
  c.hline(7 + ox, 11 + oy, 18, p.outline);
  c.rect(6 + ox, 12 + oy, 20, 14, p.outline);
  c.hline(8 + ox, 26 + oy, 16, p.outline);
  c.hline(10 + ox, 27 + oy, 12, p.outline);

  // Fill + shading
  c.hline(9 + ox, 11 + oy, 14, p.light);
  c.rect(7 + ox, 12 + oy, 18, 14, p.base);
  drawShade(c, 7 + ox, 23 + oy, 18, 3, p);
  // Feathered belly
  c.rect(11 + ox, 21 + oy, 10, 5, p.light);
  c.hline(12 + ox, 21 + oy, 8, p.highlight);
  c.px(12 + ox, 22 + oy, p.shade);
  c.px(15 + ox, 22 + oy, p.shade);
  c.px(19 + ox, 22 + oy, p.shade);
  c.px(14 + ox, 24 + oy, p.shade);
  c.px(17 + ox, 24 + oy, p.shade);
  // Beak
  c.hline(15 + ox, 19 + oy, 2, p.accent2);
  c.px(15 + ox, 20 + oy, p.accent);
  c.px(16 + ox, 20 + oy, p.accent);
  // Talons
  c.hline(10 + ox, 27 + oy, 3, p.accent2);
  c.hline(19 + ox, 27 + oy, 3, p.accent2);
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
  const isCrt = usesCrtScreen(body, eyes);
  const eyeColor = isCrt && !p.dither ? p.eyeGlow : p.eye;
  const catchColor = isCrt && !p.dither ? p.eyeLight : p.eyeLight;

  const drawHappyEyes = () => {
    // Bold ^ ^ happy arcs
    c.px(9 + ox, 17 + oy, eyeColor);
    c.hline(10 + ox, 16 + oy, 2, eyeColor);
    c.px(12 + ox, 17 + oy, eyeColor);

    c.px(19 + ox, 17 + oy, eyeColor);
    c.hline(20 + ox, 16 + oy, 2, eyeColor);
    c.px(22 + ox, 17 + oy, eyeColor);
  };

  if (state === 'done') {
    drawHappyEyes();
    return;
  }

  if (state === 'error') {
    const col = p.alert;
    // Crisp X X eyes
    c.px(9 + ox, 15 + oy, col);
    c.px(12 + ox, 15 + oy, col);
    c.hline(10 + ox, 16 + oy, 2, col);
    c.px(9 + ox, 17 + oy, col);
    c.px(12 + ox, 17 + oy, col);

    c.px(19 + ox, 15 + oy, col);
    c.px(22 + ox, 15 + oy, col);
    c.hline(20 + ox, 16 + oy, 2, col);
    c.px(19 + ox, 17 + oy, col);
    c.px(22 + ox, 17 + oy, col);
    return;
  }

  // Expressive idle eye behaviors (non-visor)
  if (state === 'idle' && eyes !== 'visor') {
    if (
      (idleBehavior === 'blink' && frame === 1) ||
      (idleBehavior === 'double_blink' && (frame === 1 || frame === 3)) ||
      (idleBehavior === 'rest' && frame === 5)
    ) {
      c.hline(9 + ox, 17 + oy, 4, eyeColor);
      c.hline(19 + ox, 17 + oy, 4, eyeColor);
      return;
    }
    if (idleBehavior === 'wink_left' && (frame === 1 || frame === 2)) {
      c.hline(9 + ox, 17 + oy, 4, eyeColor);
      c.rect(19 + ox, 15 + oy, 4, 4, eyeColor);
      c.rect(20 + ox, 15 + oy, 2, 2, catchColor);
      return;
    }
    if (idleBehavior === 'wink_right' && (frame === 1 || frame === 2)) {
      c.rect(9 + ox, 15 + oy, 4, 4, eyeColor);
      c.rect(10 + ox, 15 + oy, 2, 2, catchColor);
      c.hline(19 + ox, 17 + oy, 4, eyeColor);
      return;
    }
    if ((idleBehavior === 'hop' && frame === 1) || (idleBehavior === 'double_hop' && (frame === 1 || frame === 3))) {
      drawHappyEyes();
      return;
    }
    if (idleBehavior === 'sleepy_nod' && (frame === 1 || frame === 2 || frame === 3)) {
      c.hline(9 + ox, 16 + oy, 4, isCrt ? p.screenRim : p.shade);
      c.hline(9 + ox, 17 + oy, 4, eyeColor);
      c.hline(19 + ox, 16 + oy, 4, isCrt ? p.screenRim : p.shade);
      c.hline(19 + ox, 17 + oy, 4, eyeColor);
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
    c.rect(9 + ox, 15 + oy, 14, 4, p.outline);
    c.rect(10 + ox, 16 + oy, 12, 2, p.accent);
    const reverse = variant % 2 === 1 || idleBehavior === 'glance_left';
    const rawPos = state === 'working' ? frame % 10 : Math.floor((frame + variant) / 2) % 10;
    const scanPos = reverse ? 9 - rawPos : rawPos;
    c.hline(10 + ox + scanPos, 16 + oy, 2, p.eyeLight);
    c.px(10 + ox + ((scanPos + 2) % 10), 17 + oy, p.spark);
    return;
  }

  if (eyes === 'happy') {
    drawHappyEyes();
    return;
  }

  if (eyes === 'sleepy') {
    if (isCrt) {
      // Calm horizontal glowing white slits (matches email.png!)
      c.hline(10 + ox + glanceX, 16 + oy, 4, p.eyeLight);
      c.hline(10 + ox + glanceX, 17 + oy, 4, p.screenRim);
      c.hline(18 + ox + glanceX, 16 + oy, 4, p.eyeLight);
      c.hline(18 + ox + glanceX, 17 + oy, 4, p.screenRim);
    } else {
      c.hline(9 + ox, 16 + oy, 4, p.shade);
      c.hline(9 + ox, 17 + oy, 4, eyeColor);
      c.hline(19 + ox, 16 + oy, 4, p.shade);
      c.hline(19 + ox, 17 + oy, 4, eyeColor);
    }
    return;
  }

  if (eyes === 'focused') {
    if (isCrt) {
      // Sharp side-eyeing CRT eyes + deadpan visor mouth (matches reviewer.png!)
      const gx = glanceX;
      c.hline(10 + ox + gx, 16 + oy, 3, p.eyeLight);
      c.hline(11 + ox + gx, 17 + oy, 3, p.eyeLight);
      c.hline(19 + ox + gx, 16 + oy, 3, p.eyeLight);
      c.hline(18 + ox + gx, 17 + oy, 3, p.eyeLight);
      // Tiny flat mouth on visor
      c.hline(14 + ox, 19 + oy, 4, p.outline);
      return;
    }
    // Cheeky cocked-brow / monocle squint eyes (matches dr-eggbot.png!)
    const gx = glanceX;
    // Left eye (white sclera + bold dark pupil + brow)
    c.hline(9 + ox, 15 + oy, 4, p.outline);
    c.rect(9 + ox, 16 + oy, 4, 3, p.eyeLight);
    c.rect(11 + ox + (gx < 0 ? -1 : 0), 16 + oy, 2, 3, p.eye);
    // Right eye (squinting cheeky brow)
    c.hline(19 + ox, 15 + oy, 4, p.outline);
    c.rect(19 + ox, 16 + oy, 4, 3, p.eyeLight);
    c.rect(19 + ox + (gx > 0 ? 1 : 0), 16 + oy, 2, 2, p.eye);
    c.px(18 + ox, 17 + oy, p.outline);
    return;
  }

  if (eyes === 'glasses') {
    // Chunky rounded pixel glasses with glossy blue-white lenses (matches tecglass-expert.png & researcher.png!)
    const pupilShift = glanceX > 0 ? 1 : glanceX < 0 ? -1 : 0;
    // Side white temple arms
    c.hline(6 + ox, 15 + oy, 2, p.eyeLight);
    c.hline(24 + ox, 15 + oy, 2, p.eyeLight);
    // Left rounded frame (7x6 with chamfered corners)
    c.hline(8 + ox, 13 + oy, 5, p.outline);
    c.rect(7 + ox, 14 + oy, 7, 4, p.outline);
    c.hline(8 + ox, 18 + oy, 5, p.outline);
    c.hline(8 + ox, 19 + oy, 5, p.outline);
    // Right rounded frame (7x6 with chamfered corners)
    c.hline(19 + ox, 13 + oy, 5, p.outline);
    c.rect(18 + ox, 14 + oy, 7, 4, p.outline);
    c.hline(19 + ox, 18 + oy, 5, p.outline);
    c.hline(19 + ox, 19 + oy, 5, p.outline);
    // Bridge
    c.hline(14 + ox, 15 + oy, 4, p.outline);
    c.hline(14 + ox, 16 + oy, 4, p.outline);
    // Rounded lenses
    c.rect(8 + ox, 14 + oy, 5, 5, p.lens);
    c.rect(19 + ox, 14 + oy, 5, 5, p.lens);
    // Glossy diagonal lens glare
    c.hline(9 + ox, 14 + oy, 2, p.lensLight);
    c.rect(8 + ox, 15 + oy, 2, 2, p.lensLight);
    c.hline(20 + ox, 14 + oy, 2, p.lensLight);
    c.rect(19 + ox, 15 + oy, 2, 2, p.lensLight);
    // Expressive dark pupils inside lenses
    c.rect(10 + ox + pupilShift, 15 + oy, 2, 2, p.eye);
    c.rect(20 + ox + pupilShift, 15 + oy, 2, 2, p.eye);
    return;
  }

  // dots (default)
  const gx = glanceX;
  if (isCrt) {
    // Glowing cyan-white CRT eyes (matches worker.png!)
    c.rect(10 + ox + gx, 16 + oy, 4, 3, p.eyeGlow);
    c.rect(11 + ox + gx, 16 + oy, 2, 2, p.eyeLight);
    c.rect(18 + ox + gx, 16 + oy, 4, 3, p.eyeGlow);
    c.rect(19 + ox + gx, 16 + oy, 2, 2, p.eyeLight);
    return;
  }

  // Big glossy 4x4 dark eyes with crisp 2x2 catchlights (matches bob.png!)
  const catchOffset = gx > 0 ? 1 : 0;
  c.rect(8 + ox + gx, 14 + oy, 4, 4, eyeColor);
  c.rect(9 + ox + gx + catchOffset, 14 + oy, 2, 2, catchColor);
  c.rect(20 + ox + gx, 14 + oy, 4, 4, eyeColor);
  c.rect(21 + ox + gx + catchOffset, 14 + oy, 2, 2, catchColor);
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

  if (hat === 'hardhat') {
    // Chunky 3-rib construction hard-hat (matches worker.png & tecglass-expert.png!)
    c.hline(13 + ox, 2 + oy, 6, p.outline);
    c.hline(10 + ox, 3 + oy, 12, p.outline);
    c.hline(8 + ox, 4 + oy, 16, p.outline);
    c.hline(7 + ox, 5 + oy, 18, p.outline);
    c.rect(6 + ox, 6 + oy, 20, 4, p.outline);
    // Brim outline
    c.rect(4 + ox, 9 + oy, 24, 3, p.outline);

    // Dome fill
    c.hline(13 + ox, 3 + oy, 6, p.accentLight);
    c.hline(10 + ox, 4 + oy, 12, p.accent);
    c.hline(8 + ox, 5 + oy, 16, p.accent);
    c.rect(7 + ox, 6 + oy, 18, 4, p.accent);
    // Left highlight & right shading
    c.vline(8 + ox, 6 + oy, 3, p.accentLight);
    c.vline(9 + ox, 5 + oy, 4, p.accentLight);
    c.vline(10 + ox, 4 + oy, 5, p.accentLight);
    c.vline(23 + ox, 6 + oy, 3, p.accentShade);
    c.vline(24 + ox, 6 + oy, 3, p.accentShade);
    // Ribbed creases flanking center ridge
    c.vline(12 + ox, 4 + oy, 5, p.accentShade);
    c.vline(19 + ox, 4 + oy, 5, p.accentShade);
    // Raised center rib
    c.rect(14 + ox, 3 + oy, 4, 6, p.accentLight);
    c.vline(14 + ox, 3 + oy, 6, p.highlight);
    // Brim fill
    c.hline(5 + ox, 10 + oy, 22, p.accentLight);
    c.hline(5 + ox, 11 + oy, 22, p.accentShade);
    return;
  }

  if (hat === 'antenna') {
    // Metallic base collar + stem + glowing orb (matches reviewer.png & dr-eggbot.png!)
    c.hline(13 + ox, 9 + oy, 6, p.outline);
    c.hline(14 + ox, 9 + oy, 4, p.accentLight);
    c.rect(15 + ox, 6 + oy, 2, 3, p.outline);
    // Orb outline (rounded 4x4)
    c.hline(14 + ox, 1 + oy, 4, p.outline);
    c.rect(13 + ox, 2 + oy, 6, 4, p.outline);
    c.hline(14 + ox, 6 + oy, 4, p.outline);
    const glow =
      state === 'working' || state === 'listening' || (state === 'idle' && idleBehavior === 'sparkle_idle')
        ? frame % 2 === 0
        : false;
    c.rect(14 + ox, 2 + oy, 4, 4, glow ? p.spark : p.accent2);
    c.rect(15 + ox, 3 + oy, 2, 2, p.eyeLight);
    return;
  }

  if (hat === 'envelope') {
    // Cute teal/accent2 envelope hat with connected tilted flag (matches email.png!)
    const bob = frame % 4 < 2 ? 0 : 1;
    // Connected tilted flag on top
    c.rect(16 + ox, 3 + oy, 2, 2, p.outline);
    c.px(16 + ox, 3 + oy, p.accent2);
    c.rect(17 + ox + bob, 1 + oy, 3, 2, p.outline);
    c.hline(17 + ox + bob, 2 + oy, 2, p.accent2Light);
    // Envelope body outline (slightly rounded top)
    c.hline(11 + ox, 4 + oy, 10, p.outline);
    c.rect(10 + ox, 5 + oy, 12, 6, p.outline);
    // Envelope fill
    c.rect(11 + ox, 5 + oy, 10, 5, p.accent2);
    c.hline(11 + ox, 5 + oy, 10, p.accent2Light);
    // V-flap crease
    c.px(11 + ox, 6 + oy, p.outline);
    c.px(12 + ox, 6 + oy, p.shade);
    c.px(13 + ox, 7 + oy, p.shade);
    c.px(14 + ox, 8 + oy, p.outline);
    c.hline(15 + ox, 8 + oy, 2, p.outline);
    c.px(17 + ox, 8 + oy, p.outline);
    c.px(18 + ox, 7 + oy, p.shade);
    c.px(19 + ox, 6 + oy, p.shade);
    c.px(20 + ox, 6 + oy, p.outline);
    return;
  }

  if (hat === 'crown') {
    // Chunky golden 3-point royal crown (matches researcher.png!)
    // Outline
    c.hline(15 + ox, 2 + oy, 2, p.outline);
    c.hline(14 + ox, 3 + oy, 4, p.outline);
    c.rect(9 + ox, 4 + oy, 3, 6, p.outline);
    c.rect(20 + ox, 4 + oy, 3, 6, p.outline);
    c.rect(13 + ox, 4 + oy, 6, 6, p.outline);
    c.rect(9 + ox, 6 + oy, 14, 5, p.outline);

    // Gold fill
    c.hline(15 + ox, 3 + oy, 2, p.accent2Light);
    c.hline(14 + ox, 4 + oy, 4, p.accent2Light);
    c.rect(10 + ox, 5 + oy, 2, 4, p.accent2);
    c.rect(20 + ox, 5 + oy, 2, 4, p.accent2);
    c.rect(14 + ox, 5 + oy, 4, 4, p.accent2);
    c.rect(10 + ox, 7 + oy, 12, 3, p.accent2);
    // Specular shine & base band
    c.vline(11 + ox, 6 + oy, 3, p.accent2Light);
    c.vline(15 + ox, 4 + oy, 5, p.accent2Light);
    c.hline(10 + ox, 9 + oy, 12, p.accent);
    return;
  }

  if (hat === 'leaf') {
    // Warm twin-leaf sprout cleanly connected to stem (matches bob.png!)
    const sway = frame % 4 < 2 ? 0 : 1;
    // Stem
    c.rect(15 + ox, 5 + oy, 2, 5, p.outline);
    c.vline(15 + ox, 5 + oy, 5, p.accent);
    // Left leaf (connected at x=14..15)
    c.hline(11 + ox + sway, 4 + oy, 5, p.outline);
    c.rect(11 + ox + sway, 5 + oy, 5, 3, p.outline);
    c.hline(12 + ox + sway, 5 + oy, 3, p.accentLight);
    c.hline(13 + ox + sway, 6 + oy, 2, p.accent);
    // Right leaf (slightly taller, connected at x=16..17)
    c.hline(16 + ox - sway, 3 + oy, 5, p.outline);
    c.rect(16 + ox - sway, 4 + oy, 5, 3, p.outline);
    c.hline(17 + ox - sway, 4 + oy, 3, p.accentLight);
    c.hline(16 + ox - sway, 5 + oy, 3, p.accent);
    return;
  }

  if (hat === 'beanie') {
    // Pom-pom
    c.rect(14 + ox, 2 + oy, 4, 3, p.outline);
    c.rect(15 + ox, 3 + oy, 2, 1, p.accent2Light);
    // Knit dome
    c.hline(11 + ox, 4 + oy, 10, p.outline);
    c.hline(9 + ox, 5 + oy, 14, p.outline);
    c.rect(7 + ox, 6 + oy, 18, 4, p.outline);
    c.hline(11 + ox, 5 + oy, 10, p.accentLight);
    c.rect(8 + ox, 6 + oy, 16, 3, p.accent);
    c.vline(10 + ox, 6 + oy, 3, p.accentLight);
    c.vline(21 + ox, 6 + oy, 3, p.accentShade);
    // Ribbed cuff
    c.rect(7 + ox, 9 + oy, 18, 3, p.outline);
    c.hline(8 + ox, 10 + oy, 16, p.accentShade);
    for (let x = 9; x <= 21; x += 3) {
      c.px(x + ox, 10 + oy, p.accent2);
    }
    return;
  }

  if (hat === 'headphones') {
    // Cushioned headband arc
    c.hline(10 + ox, 5 + oy, 12, p.outline);
    c.hline(8 + ox, 6 + oy, 16, p.outline);
    c.hline(10 + ox, 6 + oy, 12, p.accent);
    c.hline(12 + ox, 6 + oy, 6, p.accentLight);
    c.rect(6 + ox, 7 + oy, 2, 6, p.outline);
    c.rect(24 + ox, 7 + oy, 2, 6, p.outline);
    // Chunky side earcups
    c.rect(3 + ox, 13 + oy, 4, 8, p.outline);
    c.rect(4 + ox, 14 + oy, 2, 6, p.accent);
    c.vline(4 + ox, 14 + oy, 5, p.accentLight);
    c.rect(25 + ox, 13 + oy, 4, 8, p.outline);
    c.rect(26 + ox, 14 + oy, 2, 6, p.accent);
    c.vline(26 + ox, 14 + oy, 5, p.accentLight);
    return;
  }

  // wizard
  c.hline(16 + ox, 1 + oy, 3, p.outline);
  c.hline(14 + ox, 2 + oy, 5, p.outline);
  c.hline(12 + ox, 3 + oy, 6, p.outline);
  c.hline(11 + ox, 4 + oy, 8, p.outline);
  c.hline(10 + ox, 5 + oy, 11, p.outline);
  c.hline(9 + ox, 6 + oy, 13, p.outline);
  c.hline(8 + ox, 7 + oy, 16, p.outline);
  c.rect(6 + ox, 8 + oy, 20, 3, p.outline);
  // Fill
  c.hline(14 + ox, 3 + oy, 3, p.accentLight);
  c.hline(12 + ox, 4 + oy, 6, p.accent);
  c.hline(11 + ox, 5 + oy, 9, p.accent);
  c.hline(10 + ox, 6 + oy, 11, p.accent);
  c.hline(9 + ox, 7 + oy, 14, p.accentShade);
  c.hline(7 + ox, 9 + oy, 18, p.accent);
  // Gold band & star
  c.hline(9 + ox, 8 + oy, 14, p.accent2);
  c.px(18 + ox, 2 + oy, p.spark);
  c.px(15 + ox, 6 + oy, p.accent2Light);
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
      const cx = variant % 2 === 0 ? 27 : 4;
      const cy = variant < 2 ? 7 : 10;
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
    const lift = frame % 4;
    c.rect(25, 11 - (lift === 3 ? 1 : 0), 2, 2, p.outline);
    c.px(25, 11 - (lift === 3 ? 1 : 0), p.eyeLight);
    if (lift >= 1) {
      c.rect(26, 7, 3, 3, p.outline);
      c.px(27, 8, p.eyeLight);
    }
    if (lift >= 2) {
      c.rect(24, 3, 5, 3, p.outline);
      c.hline(25, 4, 3, p.eyeLight);
    }
    return;
  }

  if (state === 'working') {
    const phase = frame % 4;
    if (phase === 0 || phase === 1) {
      c.px(27, 6, p.spark);
      c.px(28, 5, p.outline);
      c.px(26, 6, p.eyeLight);
    }
    if (phase === 1 || phase === 2) {
      c.px(4, 7, p.spark);
      c.px(3, 6, p.outline);
      c.px(5, 7, p.eyeLight);
    }
    if (phase === 2 || phase === 3) {
      c.px(28, 12, p.spark);
      c.px(27, 11, p.accent2);
    }
    return;
  }

  if (state === 'writing') {
    const step = frame % 4;
    c.hline(23, 6, Math.min(5, step + 2), p.outline);
    c.hline(23, 8, Math.max(2, step + 1), p.outline);
    const px = 24 + step;
    const py = step < 2 ? 5 : 7;
    c.px(px, py, p.accent);
    c.px(px + 1, py - 1, p.accent2);
    return;
  }

  if (state === 'listening') {
    const pulse = frame % 3;
    c.vline(27, 13, 4, p.accent);
    if (pulse >= 1) {
      c.px(28, 12, p.accent);
      c.vline(29, 13, 4, p.accent);
      c.px(28, 17, p.accent);
    }
    return;
  }

  if (state === 'waiting') {
    const bounce = frame % 4 === 1 || frame % 4 === 2 ? -1 : 0;
    c.hline(25, 4 + bounce, 4, p.outline);
    c.px(28, 5 + bounce, p.outline);
    c.px(27, 6 + bounce, p.outline);
    c.px(26, 7 + bounce, p.outline);
    c.rect(26, 9 + bounce, 2, 2, p.accent);
    return;
  }

  if (state === 'done') {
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
    drawSparkle(27, 6, alt);
    drawSparkle(5, 7, !alt);
    return;
  }

  if (state === 'error') {
    const blink = frame % 4 !== 3;
    if (blink) {
      c.rect(26, 3, 2, 5, p.alert);
      c.rect(26, 9, 2, 2, p.alert);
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
  drawBody(canvas, mascot.body, mascot.eyes, pal, dx, dy, frame, state, idleBehavior, variant);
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
      <Svg width={size} height={size} viewBox={`0 0 ${GRID} ${GRID}`}>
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
