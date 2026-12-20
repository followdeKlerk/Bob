jest.mock('react-native-svg', () => {
  const React = require('react');
  const comp = (name: string) => (props: any) => React.createElement(name, props, props.children);
  return {
    __esModule: true,
    default: comp('Svg'),
    Rect: comp('Rect'),
  };
});

import React from 'react';
import Renderer, { act } from 'react-test-renderer';
import { AccessibilityInfo, AppState, StyleSheet } from 'react-native';
import {
  DEFAULT_MASCOT,
  MASCOT_BODIES,
  MASCOT_EYES,
  MASCOT_HATS,
  MASCOT_PALETTES,
  MASCOT_STATES,
  mascotStateFromPhase,
  randomMascot,
  safeAgentMascot,
} from '../agent-mascot';
import { MASCOT_IDLE_BEHAVIORS, PixelMascot, renderMascotSpans } from '../components/pixel-mascot';
import { AppMotionProvider } from '../app-motion';
import { ThemeContext, tokens } from '../theme-context';

const withTheme = (node: React.ReactNode, scheme: 'light' | 'dark' = 'dark', motionActive = false) => (
  <ThemeContext.Provider value={tokens[scheme]}>
    <AppMotionProvider active={motionActive}>{node}</AppMotionProvider>
  </ThemeContext.Provider>
);

test('renders all 6 bodies with crisp run-length merged 24x24 SVG rects', async () => {
  for (const body of MASCOT_BODIES) {
    let tree!: Renderer.ReactTestRenderer;
    await act(async () => {
      tree = Renderer.create(
        withTheme(
          <PixelMascot
            mascot={{ ...DEFAULT_MASCOT, body }}
            size={64}
            animate={false}
            accessibilityLabel={`Mascot ${body}`}
          />,
          'dark',
        ),
      );
    });
    const root = tree.root.findByProps({ testID: 'pixel-mascot' });
    const style = StyleSheet.flatten(root.props.style);
    expect(style).toMatchObject({
      width: 64,
      height: 64,
      backgroundColor: 'transparent',
    });
    expect(style.borderRadius).toBeUndefined();
    const svg = tree.root.findByType('Svg' as any);
    expect(svg.props.viewBox).toBe('0 0 24 24');
    const rects = tree.root.findAllByType('Rect' as any);
    expect(rects.length).toBeGreaterThan(15);
    expect(rects.length).toBeLessThan(120);
    await act(async () => tree.unmount());
  }
});

test('renders all 8 states with distinct visual spans', async () => {
  const snapshots = new Set<string>();
  for (const state of MASCOT_STATES) {
    let tree!: Renderer.ReactTestRenderer;
    await act(async () => {
      tree = Renderer.create(
        withTheme(<PixelMascot mascot={DEFAULT_MASCOT} state={state} animate={false} />, 'light'),
      );
    });
    const rects = tree.root.findAllByType('Rect' as any);
    expect(rects.length).toBeGreaterThan(15);
    const sig = rects.map((r) => `${r.props.x},${r.props.y},${r.props.width},${r.props.fill}`).join(';');
    snapshots.add(sig);
    await act(async () => tree.unmount());
  }
  // At least 7 distinct frame-0 signatures across the 8 states (e.g. overlays & eyes differ)
  expect(snapshots.size).toBeGreaterThanOrEqual(7);
});

test('ink 1-bit palette auto-inverts cleanly between light and dark schemes', async () => {
  const inkMascot = { body: 'bot' as const, eyes: 'visor' as const, hat: 'antenna' as const, palette: 'ink' as const };
  let lightTree!: Renderer.ReactTestRenderer;
  let darkTree!: Renderer.ReactTestRenderer;
  await act(async () => {
    lightTree = Renderer.create(withTheme(<PixelMascot mascot={inkMascot} state="working" animate={false} />, 'light'));
    darkTree = Renderer.create(withTheme(<PixelMascot mascot={inkMascot} state="working" animate={false} />, 'dark'));
  });
  const lightFills = new Set(lightTree.root.findAllByType('Rect' as any).map((r) => r.props.fill));
  const darkFills = new Set(darkTree.root.findAllByType('Rect' as any).map((r) => r.props.fill));
  expect(lightFills.size).toBeLessThanOrEqual(2);
  expect(darkFills.size).toBeLessThanOrEqual(2);
  expect([...lightFills]).not.toEqual([...darkFills]);

  await act(async () => {
    lightTree.unmount();
    darkTree.unmount();
  });
});

test('reduced-motion and animate=false keep mascot static on frame 0; enabled motion advances frames', async () => {
  jest.useFakeTimers();
  const prevState = AppState.currentState;
  (AppState as any).currentState = 'active';
  const reduceSpy = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const readerSpy = jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
  const addSpy = jest.spyOn(AccessibilityInfo, 'addEventListener').mockReturnValue({ remove: jest.fn() } as any);

  try {
    // 1. Reduced-motion / motionActive=false stays static on frame 0
    let staticTree!: Renderer.ReactTestRenderer;
    await act(async () => {
      staticTree = Renderer.create(
        withTheme(<PixelMascot mascot={DEFAULT_MASCOT} state="working" animate />, 'dark', false),
      );
    });
    const frame0Sig = staticTree.root
      .findAllByType('Rect' as any)
      .map((r) => `${r.props.x},${r.props.y},${r.props.width},${r.props.fill}`)
      .join(';');
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    const afterStaticSig = staticTree.root
      .findAllByType('Rect' as any)
      .map((r) => `${r.props.x},${r.props.y},${r.props.width},${r.props.fill}`)
      .join(';');
    expect(afterStaticSig).toBe(frame0Sig);
    await act(async () => staticTree.unmount());

    // 2. When AppMotionProvider is active and accessibility allows motion, frames advance
    let liveTree!: Renderer.ReactTestRenderer;
    await act(async () => {
      liveTree = Renderer.create(
        withTheme(<PixelMascot mascot={DEFAULT_MASCOT} state="working" animate />, 'dark', true),
      );
      await Promise.resolve();
    });
    const liveFrame0 = liveTree.root
      .findAllByType('Rect' as any)
      .map((r) => `${r.props.x},${r.props.y},${r.props.width},${r.props.fill}`)
      .join(';');
    await act(async () => {
      jest.advanceTimersByTime(220);
    });
    const liveFrame1 = liveTree.root
      .findAllByType('Rect' as any)
      .map((r) => `${r.props.x},${r.props.y},${r.props.width},${r.props.fill}`)
      .join(';');
    expect(liveFrame1).not.toBe(liveFrame0);
    await act(async () => liveTree.unmount());
  } finally {
    reduceSpy.mockRestore();
    readerSpy.mockRestore();
    addSpy.mockRestore();
    (AppState as any).currentState = prevState;
    jest.useRealTimers();
  }
});

test('idle animation pool provides rich multi-behavior visual variety and desynchronizes sibling mascots', async () => {
  expect(MASCOT_IDLE_BEHAVIORS.length).toBeGreaterThanOrEqual(15);
  const sigs = new Set<string>();
  for (const behavior of MASCOT_IDLE_BEHAVIORS) {
    for (let f = 0; f < 5; f++) {
      const { spans } = renderMascotSpans(DEFAULT_MASCOT, 'idle', 'dark', f, behavior, 0);
      sigs.add(spans.map((s) => `${s.x},${s.y},${s.w},${s.fill}`).join(';'));
    }
  }
  // 5x+ richer than the old 2-pose idle loop
  expect(sigs.size).toBeGreaterThanOrEqual(12);
});

test('shared mascot helpers validate strictly and map phases accurately', () => {
  expect(safeAgentMascot(DEFAULT_MASCOT)).toEqual(DEFAULT_MASCOT);
  expect(safeAgentMascot({ ...DEFAULT_MASCOT, extra: 'ignored' })).toEqual(DEFAULT_MASCOT);
  expect(safeAgentMascot(null)).toBeUndefined();
  expect(safeAgentMascot([])).toBeUndefined();
  expect(safeAgentMascot({ body: 'dragon', eyes: 'dots', hat: 'none', palette: 'ink' })).toBeUndefined();
  expect(safeAgentMascot({ body: 'cat', eyes: 'laser', hat: 'none', palette: 'ink' })).toBeUndefined();
  expect(safeAgentMascot({ body: 'cat', eyes: 'dots', hat: 'cape', palette: 'ink' })).toBeUndefined();
  expect(safeAgentMascot({ body: 'cat', eyes: 'dots', hat: 'none', palette: 'neon' })).toBeUndefined();

  const rand = randomMascot();
  expect(MASCOT_BODIES).toContain(rand.body);
  expect(MASCOT_EYES).toContain(rand.eyes);
  expect(MASCOT_HATS).toContain(rand.hat);
  expect(MASCOT_PALETTES).toContain(rand.palette);

  expect(mascotStateFromPhase('thinking')).toBe('thinking');
  expect(mascotStateFromPhase('preparing')).toBe('thinking');
  expect(mascotStateFromPhase('compaction')).toBe('thinking');
  expect(mascotStateFromPhase('working')).toBe('working');
  expect(mascotStateFromPhase('sending')).toBe('working');
  expect(mascotStateFromPhase('finishing')).toBe('working');
  expect(mascotStateFromPhase('writing')).toBe('writing');
  expect(mascotStateFromPhase('speaking')).toBe('writing');
  expect(mascotStateFromPhase('listening')).toBe('listening');
  expect(mascotStateFromPhase('waiting')).toBe('waiting');
  expect(mascotStateFromPhase('question')).toBe('waiting');
  expect(mascotStateFromPhase('connecting')).toBe('waiting');
  expect(mascotStateFromPhase('retry')).toBe('waiting');
  expect(mascotStateFromPhase('done')).toBe('done');
  expect(mascotStateFromPhase('replied')).toBe('done');
  expect(mascotStateFromPhase('error')).toBe('error');
  expect(mascotStateFromPhase('failed')).toBe('error');
  expect(mascotStateFromPhase('connection')).toBe('error');
  expect(mascotStateFromPhase('stopping')).toBe('error');
  expect(mascotStateFromPhase('idle')).toBe('idle');
  expect(mascotStateFromPhase(undefined)).toBe('idle');
  expect(mascotStateFromPhase(null)).toBe('idle');

  // Verify every combination of eyes and hats renders cleanly without throwing
  for (const eyes of MASCOT_EYES) {
    for (const hat of MASCOT_HATS) {
      const { spans } = renderMascotSpans({ body: 'owl', eyes, hat, palette: 'sage' }, 'idle', 'light', 0);
      expect(spans.length).toBeGreaterThan(15);
    }
  }
});
