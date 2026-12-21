import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Shuffle } from 'lucide-react-native';
import {
  MASCOT_BODIES,
  MASCOT_EYES,
  MASCOT_HATS,
  MASCOT_PALETTES,
  MASCOT_STATES,
  randomMascot,
  type AgentMascot,
  type MascotBody,
  type MascotEyes,
  type MascotHat,
  type MascotPalette,
  type MascotState,
} from '../agent-mascot';
import { selectionHaptic } from '../haptics';
import { useTheme } from '../theme';
import { Text } from './app-text';
import { PixelMascot, getMascotPalettePreview } from './pixel-mascot';

const BODY_LABELS: Record<MascotBody, string> = {
  frog: 'Frog',
  bot: 'Bot',
  egg: 'Eggbot',
  mailbot: 'Mailbot',
  blob: 'Blob',
  cat: 'Cat',
  ghost: 'Ghost',
  sprout: 'Sprout',
  owl: 'Owl',
};

const EYES_LABELS: Record<MascotEyes, string> = {
  dots: 'Dots',
  focused: 'Focused',
  visor: 'Visor',
  happy: 'Happy',
  glasses: 'Glasses',
  sleepy: 'Sleepy',
};

const HAT_LABELS: Record<MascotHat, string> = {
  none: 'None',
  hardhat: 'Hard Hat',
  antenna: 'Antenna',
  envelope: 'Envelope',
  crown: 'Crown',
  leaf: 'Sprout',
  beanie: 'Beanie',
  headphones: 'Headphones',
  wizard: 'Wizard',
};

const PALETTE_LABELS: Record<MascotPalette, string> = {
  sage: 'Emerald',
  amber: 'Amber',
  cobalt: 'Cobalt',
  plum: 'Plum',
  silver: 'Silver',
  terracotta: 'Terracotta',
  ink: 'Ink',
};

const STATE_LABELS: Record<MascotState, string> = {
  idle: 'Idle',
  thinking: 'Thinking',
  working: 'Working',
  writing: 'Writing',
  listening: 'Listening',
  waiting: 'Waiting',
  done: 'Done',
  error: 'Error',
};

export type MascotCustomizerProps = {
  value: AgentMascot;
  onChange: (next: AgentMascot) => void;
  disabled?: boolean;
};

export function MascotCustomizer({ value, onChange, disabled = false }: MascotCustomizerProps) {
  const { colors, scheme } = useTheme();
  const [previewState, setPreviewState] = useState<MascotState>('idle');

  const pillStyle = (selected: boolean) => [
    styles.pill,
    {
      backgroundColor: selected ? colors.selectedSurface : colors.surface,
      borderColor: selected ? colors.selectedBorder : colors.border,
      opacity: disabled ? 0.5 : 1,
    },
  ];

  const pillTextStyle = (selected: boolean) => [
    styles.pillText,
    {
      color: selected ? colors.foreground : colors.muted,
      fontWeight: selected ? ('600' as const) : ('500' as const),
    },
  ];

  return (
    <View testID="mascot-customizer" style={styles.root}>
      <View style={[styles.previewCard, { backgroundColor: colors.panel, borderColor: colors.subtle }]}>
        <PixelMascot
          testID="mascot-customizer-preview"
          mascot={value}
          state={previewState}
          size={96}
          animate
          accessibilityLabel={`Mascot preview (${BODY_LABELS[value.body]}, ${STATE_LABELS[previewState]})`}
        />
        <Pressable
          testID="mascot-shuffle-button"
          accessibilityRole="button"
          accessibilityLabel="Shuffle mascot"
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={() => {
            selectionHaptic();
            onChange(randomMascot());
          }}
          style={({ pressed }) => [
            styles.shuffleButton,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              opacity: disabled ? 0.5 : pressed ? 0.72 : 1,
            },
          ]}
        >
          <Shuffle size={16} color={colors.foreground} />
          <Text typography="ui" style={[styles.shuffleText, { color: colors.foreground }]}>Shuffle</Text>
        </Pressable>
      </View>

      <View style={styles.section}>
        <Text typography="ui" style={[styles.label, { color: colors.muted }]}>Preview state</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.horizontalRow}
        >
          {MASCOT_STATES.map((state) => {
            const selected = previewState === state;
            return (
              <Pressable
                key={state}
                testID={`mascot-state-${state}`}
                accessibilityRole="button"
                accessibilityLabel={`Preview state: ${STATE_LABELS[state]}`}
                accessibilityState={{ selected, disabled }}
                disabled={disabled}
                onPress={() => {
                  selectionHaptic();
                  setPreviewState(state);
                }}
                style={pillStyle(selected)}
              >
                <Text typography="ui" style={pillTextStyle(selected)}>{STATE_LABELS[state]}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.section}>
        <Text typography="ui" style={[styles.label, { color: colors.muted }]}>Character</Text>
        <View style={styles.wrapRow}>
          {MASCOT_BODIES.map((body) => {
            const selected = value.body === body;
            return (
              <Pressable
                key={body}
                testID={`mascot-body-${body}`}
                accessibilityRole="button"
                accessibilityLabel={`Character: ${BODY_LABELS[body]}`}
                accessibilityState={{ selected, disabled }}
                disabled={disabled}
                onPress={() => {
                  selectionHaptic();
                  onChange({ ...value, body });
                }}
                style={pillStyle(selected)}
              >
                <Text typography="ui" style={pillTextStyle(selected)}>{BODY_LABELS[body]}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Text typography="ui" style={[styles.label, { color: colors.muted }]}>Eyes</Text>
        <View style={styles.wrapRow}>
          {MASCOT_EYES.map((eyes) => {
            const selected = value.eyes === eyes;
            return (
              <Pressable
                key={eyes}
                testID={`mascot-eyes-${eyes}`}
                accessibilityRole="button"
                accessibilityLabel={`Eyes: ${EYES_LABELS[eyes]}`}
                accessibilityState={{ selected, disabled }}
                disabled={disabled}
                onPress={() => {
                  selectionHaptic();
                  onChange({ ...value, eyes });
                }}
                style={pillStyle(selected)}
              >
                <Text typography="ui" style={pillTextStyle(selected)}>{EYES_LABELS[eyes]}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Text typography="ui" style={[styles.label, { color: colors.muted }]}>Accessory</Text>
        <View style={styles.wrapRow}>
          {MASCOT_HATS.map((hat) => {
            const selected = value.hat === hat;
            return (
              <Pressable
                key={hat}
                testID={`mascot-hat-${hat}`}
                accessibilityRole="button"
                accessibilityLabel={`Accessory: ${HAT_LABELS[hat]}`}
                accessibilityState={{ selected, disabled }}
                disabled={disabled}
                onPress={() => {
                  selectionHaptic();
                  onChange({ ...value, hat });
                }}
                style={pillStyle(selected)}
              >
                <Text typography="ui" style={pillTextStyle(selected)}>{HAT_LABELS[hat]}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <Text typography="ui" style={[styles.label, { color: colors.muted }]}>Palette</Text>
        <View style={styles.wrapRow}>
          {MASCOT_PALETTES.map((palette) => {
            const selected = value.palette === palette;
            const preview = getMascotPalettePreview(palette, scheme);
            return (
              <Pressable
                key={palette}
                testID={`mascot-palette-${palette}`}
                accessibilityRole="button"
                accessibilityLabel={`Palette: ${PALETTE_LABELS[palette]}`}
                accessibilityState={{ selected, disabled }}
                disabled={disabled}
                onPress={() => {
                  selectionHaptic();
                  onChange({ ...value, palette });
                }}
                style={pillStyle(selected)}
              >
                <View
                  accessible={false}
                  style={[
                    styles.swatch,
                    { backgroundColor: preview.swatch, borderColor: preview.border },
                  ]}
                />
                <Text typography="ui" style={pillTextStyle(selected)}>{PALETTE_LABELS[palette]}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: 14,
  },
  previewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1,
    gap: 12,
  },
  shuffleButton: {
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  shuffleText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  section: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  horizontalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingRight: 8,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  pill: {
    minHeight: 44,
    minWidth: 48,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  pillText: {
    fontSize: 14,
    lineHeight: 18,
  },
  swatch: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
  },
});
