import {StyleSheet} from 'react-native';
import type {ThemeTokens} from './theme-context';
import {menuRadii} from './theme-tokens';

/** Shared flat chrome for non-chat controls. Keeps floating controls legible
 * over scrolling content without embossed shadows or pill borders on every action. */
export function menuButtonChrome({colors}:Pick<ThemeTokens,'colors'>&Partial<Pick<ThemeTokens,'shadows'>>){
 const surface={backgroundColor:colors.surface,borderColor:colors.border,borderWidth:StyleSheet.hairlineWidth};
 return {
  circle:{...surface,width:48,height:48,minWidth:48,minHeight:48,borderRadius:24,flexShrink:0,alignItems:'center' as const,justifyContent:'center' as const},
  pill:{...surface,minWidth:48,minHeight:48,maxWidth:'100%' as const,borderRadius:menuRadii.control,flexShrink:1,paddingHorizontal:14,paddingVertical:10,alignItems:'center' as const,justifyContent:'center' as const},
  quiet:{backgroundColor:'transparent',borderColor:'transparent',borderWidth:0,minWidth:48,minHeight:48,maxWidth:'100%' as const,borderRadius:menuRadii.control,flexShrink:1,paddingHorizontal:12,paddingVertical:10,alignItems:'center' as const,justifyContent:'center' as const},
  label:{textAlign:'center' as const,textAlignVertical:'center' as const,includeFontPadding:false},
  selected:{backgroundColor:colors.selectedSurface,borderColor:colors.selectedBorder},
  primary:{backgroundColor:colors.accent,borderColor:colors.accent},
  primaryLabel:{color:colors.onAccent,fontWeight:'600' as const},
 };
}
