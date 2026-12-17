import React,{useContext} from 'react';
import {Pressable,StyleSheet,View,type StyleProp,type ViewStyle} from 'react-native';
import {chatPalettes} from '../chat-theme';
import {themed,useThemedValue} from '../theme';
import {ThemeContext} from '../theme-context';

/** Presentation only. Activity and rich surfaces retain the transcript's full width. */
export function ChatBubble({variant='assistant',wide=false,children,style,testID,onLongPress}:{variant?:'owner'|'assistant'|'activity'|'upload';wide?:boolean;children:React.ReactNode;style?:StyleProp<ViewStyle>;testID?:string;onLongPress?:()=>void}){
 const styles=useThemedValue(bubbleTheme),parentTheme=useContext(ThemeContext);
 const ownerTheme=useThemedValue(ownerContentTheme),assistantTheme=useThemedValue(assistantContentTheme);
 const resolvedStyle=[styles.base,styles[variant],wide&&variant==='assistant'&&styles.wide,style];
 const scopedTheme=variant==='owner'?ownerTheme:variant==='assistant'?assistantTheme:parentTheme;
 return <ThemeContext.Provider value={scopedTheme}>{onLongPress?<Pressable testID={testID??`chat-bubble-${variant}`} onLongPress={onLongPress} delayLongPress={400} style={resolvedStyle}>{children}</Pressable>:<View testID={testID??`chat-bubble-${variant}`} style={resolvedStyle}>{children}</View>}</ThemeContext.Provider>;
}

// Scoped ink for filled bubbles so owner accent and muted assistant surfaces stay legible.
const ownerContentTheme=themed(theme=>{
 const palette=chatPalettes[theme.scheme];
 return {...theme,colors:{...theme.colors,foreground:palette.ownerInk,body:palette.ownerInk,muted:palette.ownerMuted,bubbleMuted:palette.ownerMuted}};
});
const assistantContentTheme=themed(theme=>{
 const palette=chatPalettes[theme.scheme];
 return {...theme,colors:{...theme.colors,foreground:palette.ink,body:palette.ink,muted:palette.muted,bubbleMuted:palette.muted}};
});

// Code and tables need the reading column, not a messenger's narrow text width.
export function needsWideBubble(text:string):boolean {
 return /^(?:\s{0,3}(?:`{3,}|~{3,})|\s*\|.*\|\s*$|\s*:?[-]{3,}[- :|]*\|)/m.test(text);
}
const bubbleTheme=themed(({scheme})=>{
 const palette=chatPalettes[scheme];
 return StyleSheet.create({
  base:{minWidth:0},
  owner:{alignSelf:'flex-end',maxWidth:'92%',paddingHorizontal:16,paddingVertical:12,borderRadius:22,backgroundColor:palette.ownerBubble},
  assistant:{alignSelf:'flex-start',maxWidth:'92%',paddingHorizontal:16,paddingVertical:12,borderRadius:22,backgroundColor:palette.assistantBubble},
  wide:{alignSelf:'stretch',maxWidth:'100%',marginRight:0},
  activity:{alignSelf:'stretch'},
  upload:{alignSelf:'flex-end',maxWidth:'100%'},
 });
});
