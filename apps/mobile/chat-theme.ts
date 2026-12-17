import {useTheme} from './theme';
import {darkColors,lightColors} from './theme-tokens';

export type ChatPalette={
 canvas:string;
 assistantBubble:string;
 ownerBubble:string;
 ownerInk:string;
 ownerMuted:string;
 floatingSurface:string;
 floatingBorder:string;
 chipSurface:string;
 ink:string;
 muted:string;
 sendBackground:string;
 sendInk:string;
 shadow:string;
};

/** Scoped Bob chat surfaces. Light mode aligns with the warm beige app palette
 * in theme-tokens.ts so Chat and Sessions share one cohesive surface language. */
export const chatPalettes:Record<'light'|'dark',ChatPalette>={
 light:{
  canvas:lightColors.background,
  assistantBubble:lightColors.surface,
  ownerBubble:lightColors.ownerBubble,
  ownerInk:lightColors.foreground,
  ownerMuted:lightColors.bubbleMuted,
  floatingSurface:lightColors.panel,
  floatingBorder:'rgba(41, 39, 32, 0.12)',
  chipSurface:lightColors.selectedSurface,
  ink:lightColors.foreground,
  muted:lightColors.muted,
  sendBackground:lightColors.accent,
  sendInk:lightColors.onAccent,
  shadow:'0 4px 12px rgba(62, 56, 46, 0.10)',
 },
 dark:{
  canvas:'#141415',
  assistantBubble:'#222224',
  ownerBubble:darkColors.ownerBubble,
  ownerInk:darkColors.foreground,
  ownerMuted:darkColors.bubbleMuted,
  floatingSurface:'#29292d',
  floatingBorder:'rgba(247, 247, 250, 0.12)',
  chipSurface:'#36363b',
  ink:'#f7f7fa',
  muted:'#b1b1b9',
  sendBackground:darkColors.accent,
  sendInk:'#141415',
  shadow:'0 4px 12px rgba(0, 0, 0, 0.28)',
 },
};

export function useChatPalette():ChatPalette {
 const {scheme}=useTheme();
 return chatPalettes[scheme];
}
