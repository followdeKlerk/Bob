import React,{useCallback,useId,useLayoutEffect,useRef} from 'react';
import {View} from 'react-native';
import Svg,{Defs,LinearGradient,Path,Stop} from 'react-native-svg';
import Animated,{useAnimatedProps,useDerivedValue,useFrameCallback,useSharedValue,type FrameInfo} from 'react-native-reanimated';
import {useAppMotion} from '../app-motion';
import {useTheme} from '../theme';
import {AGENT_WISP_PALETTES,type AgentWispValue} from './agent-wisp';
import type {ComposerActivity} from '../composer-activity';
import {stepWisp,wispPath,WISP_FAMILIES,WISP_PRESETS,type WispState} from './wisp-geometry';

const AnimatedPath=Animated.createAnimatedComponent(Path);
/** One UI-thread clock survives activity changes. Only visibility, scope or the
 * authoritative foreground/accessibility policy can stop/reset it. No JS frames. */
export function PebbleBob({active,phase,scope,size,appearance}:{active:boolean;phase:ComposerActivity['phase'];scope:string;size?:number;appearance?:AgentWispValue}) {
 const motion=useAppMotion(),{scheme}=useTheme();
 const gradient=`wisp-${useId().replace(/:/g,'')}`;
 // Saved identity supplies the same geometry presets and gradient stops;
 // absent an appearance, every chat activity/default remains untouched.
 const family=appearance?(appearance.variant==='spark'?'think':appearance.variant==='orbit'?'writing':'idle'):WISP_FAMILIES[phase];
 const preset=WISP_PRESETS[family];
 const latestPreset=useRef(preset);
 const target=useSharedValue(preset);
 const state=useSharedValue<WispState>({...preset,phase:0});
 const tick=useCallback((info:FrameInfo)=>{
  'worklet';
  state.value=stepWisp(state.value,target.value,(info.timeSincePreviousFrame??0)/1000);
 },[state,target]);
 const frame=useFrameCallback(tick,false);
 useLayoutEffect(()=>{latestPreset.current=preset;target.value=preset;},[preset,target]);
 useLayoutEffect(()=>{
  frame.setActive(false);
  // JS writes to shared values are asynchronous: never read target back here.
  state.value={...latestPreset.current,phase:0};
  if(active&&motion)frame.setActive(true);
  return()=>{frame.setActive(false);};
 },[active,motion,scope,frame,state,target]);
 const paths=useDerivedValue(()=>({main:wispPath(state.value),trail:wispPath(state.value,true)}));
 const main=useAnimatedProps(()=>({d:paths.value.main,opacity:.78+.22*state.value.glow}));
 const trail=useAnimatedProps(()=>({d:paths.value.trail,opacity:.24+.18*state.value.glow}));
 const haze=useAnimatedProps(()=>({d:paths.value.main,opacity:.045+.055*state.value.glow}));
 const soft=useAnimatedProps(()=>({d:paths.value.main,opacity:.08+.08*state.value.glow}));
 // Chat keeps its sea-glass edge/luminous core; saved Agents keep their palette.
 // Layered paths avoid unsupported/expensive SVG blur filters.
 const edge=appearance?AGENT_WISP_PALETTES[appearance.palette]:scheme==='light'?'#398F86':'#8BD9CA',core=appearance?AGENT_WISP_PALETTES[appearance.palette]:scheme==='light'?'#94D6C7':'#D9FFF0';
 return <View testID="pebble-bob" pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{width:size??78,height:size??64,justifyContent:'center',alignItems:'center'}}>
  <Svg testID="wisp-ribbon" width={size===undefined?76:size} height={size===undefined?42:size*42/76} viewBox="0 0 76 42">
   <Defs><LinearGradient id={gradient} x1="4" y1="0" x2="72" y2="0" gradientUnits="userSpaceOnUse">
    <Stop offset={0} stopColor={edge} stopOpacity={0}/><Stop offset={.2} stopColor={edge} stopOpacity={.7}/>
    <Stop offset={.5} stopColor={core}/><Stop offset={.8} stopColor={edge} stopOpacity={.7}/><Stop offset={1} stopColor={edge} stopOpacity={0}/>
   </LinearGradient></Defs>
   <AnimatedPath testID="wisp-haze" animatedProps={haze} fill={`url(#${gradient})`} stroke={`url(#${gradient})`} strokeWidth={7} strokeLinejoin="round"/>
   <AnimatedPath animatedProps={soft} fill={`url(#${gradient})`} stroke={`url(#${gradient})`} strokeWidth={3} strokeLinejoin="round"/>
   <AnimatedPath testID="wisp-trail" animatedProps={trail} fill={`url(#${gradient})`}/>
   <AnimatedPath testID="wisp-main" animatedProps={main} fill={`url(#${gradient})`}/>
  </Svg>
 </View>;
}
