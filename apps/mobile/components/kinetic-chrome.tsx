import React,{useEffect,useRef} from 'react';
import {Animated,Easing,StyleSheet,View,type StyleProp,type ViewStyle} from 'react-native';
import {AlertCircle,Check,RefreshCw,type LucideIcon} from 'lucide-react-native';
import {useAppMotion} from '../app-motion';
import {useTheme} from '../theme';

export type KineticBadgeMode='working'|'done'|'attention'|'accent';

/** Hairline sweeping progress bar matching UpdatePopover's top kinetic track.
 * Respects reduced-motion by rendering a calm static indicator when !motion. */
export function KineticProgressBar({active=true,tint,inset=14,testID}:{active?:boolean;tint?:string;inset?:number;testID?:string}){
 const {colors}=useTheme(),motion=useAppMotion();
 const progress=useRef(new Animated.Value(0)).current;
 useEffect(()=>{
  if(!active||!motion){progress.setValue(0);return;}
  const loop=Animated.loop(Animated.sequence([
   Animated.timing(progress,{toValue:1,duration:1350,easing:Easing.inOut(Easing.ease),useNativeDriver:true,isInteraction:false}),
   Animated.timing(progress,{toValue:0,duration:0,useNativeDriver:true,isInteraction:false}),
  ]));
  loop.start();
  return()=>loop.stop();
 },[active,motion,progress]);
 if(!active)return null;
 const color=tint??colors.accent;
 const barX=progress.interpolate({inputRange:[0,1],outputRange:[-96,320]});
 return <View testID={testID} pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[styles.progressTrack,{left:inset,right:inset}]}>
  {motion?(
   <Animated.View style={[styles.progressBar,{backgroundColor:color,transform:[{translateX:barX}]}]}/>
  ):(
   <View style={[styles.progressStatic,{backgroundColor:color}]}/>
  )}
 </View>;
}

/** Tinted circular status badge with purposeful motion matching UpdatePopover. */
export function KineticStatusBadge({mode,size=26,icon:CustomIcon,testID}:{mode:KineticBadgeMode;size?:number;icon?:LucideIcon;testID?:string}){
 const {colors}=useTheme(),motion=useAppMotion();
 const pulse=useRef(new Animated.Value(0)).current;
 const spin=useRef(new Animated.Value(0)).current;
 useEffect(()=>{
  if(!motion){pulse.setValue(0);spin.setValue(0);return;}
  const loops:Animated.CompositeAnimation[]=[];
  if(mode==='working'){
   const rotate=Animated.loop(Animated.timing(spin,{toValue:1,duration:1500,easing:Easing.linear,useNativeDriver:true,isInteraction:false}));
   loops.push(rotate);rotate.start();
  }else if(mode==='done'){
   pulse.setValue(0);
   const ripple=Animated.timing(pulse,{toValue:1,duration:900,easing:Easing.out(Easing.cubic),useNativeDriver:true,isInteraction:false});
   loops.push(ripple);ripple.start();
  }else if(mode==='attention'){
   const beacon=Animated.loop(Animated.sequence([
    Animated.timing(pulse,{toValue:1,duration:900,easing:Easing.inOut(Easing.sin),useNativeDriver:true,isInteraction:false}),
    Animated.timing(pulse,{toValue:0,duration:900,easing:Easing.inOut(Easing.sin),useNativeDriver:true,isInteraction:false}),
   ]));
   loops.push(beacon);beacon.start();
  }
  return()=>loops.forEach(a=>a.stop());
 },[mode,motion,pulse,spin]);
 const tint=mode==='attention'?'#F59E0B':colors.accent;
 const bg=mode==='attention'?'#F59E0B24':`${colors.accent}22`;
 const radius=size/2,iconSize=Math.round(size*0.54);
 const spinDeg=spin.interpolate({inputRange:[0,1],outputRange:['0deg','360deg']});
 const haloScale=pulse.interpolate({inputRange:[0,1],outputRange:[1,mode==='done'?1.8:1.45]});
 const haloOpacity=pulse.interpolate({inputRange:[0,1],outputRange:[mode==='done'?0.55:0.45,0]});
 const Icon=CustomIcon??(mode==='done'?Check:mode==='attention'?AlertCircle:RefreshCw);
 return <View testID={testID} pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[styles.badge,{width:size,height:size,borderRadius:radius,backgroundColor:bg}]}>
  {motion&&(mode==='done'||mode==='attention')&&(
   <Animated.View pointerEvents="none" style={[styles.halo,{width:size,height:size,borderRadius:radius,borderColor:tint,opacity:haloOpacity,transform:[{scale:haloScale}]}]}/>
  )}
  {mode==='working'?(
   <Animated.View style={{transform:[{rotate:spinDeg}]}}>
    <Icon size={iconSize} color={tint} strokeWidth={2.4}/>
   </Animated.View>
  ):(
   <Icon size={iconSize} color={tint} strokeWidth={mode==='done'?2.6:2.3}/>
  )}
 </View>;
}

/** Framed rounded icon container for settings rows, menus, sheets, and tool lists. */
export function IconBadge({children,size=34,radius=10,active=false,danger=false,style}:{children:React.ReactNode;size?:number;radius?:number;active?:boolean;danger?:boolean;style?:StyleProp<ViewStyle>}){
 const {colors}=useTheme();
 const backgroundColor=danger?`${colors.danger}1f`:active?colors.selectedSurface:colors.iconSurface;
 const borderColor=danger?`${colors.danger}44`:active?`${colors.accent}55`:`${colors.border}55`;
 return <View pointerEvents="none" style={[styles.iconBadge,{width:size,height:size,borderRadius:radius,backgroundColor,borderColor},style]}>{children}</View>;
}

const styles=StyleSheet.create({
 progressTrack:{position:'absolute',top:0,height:2.5,overflow:'hidden',borderRadius:2,zIndex:2},
 progressBar:{width:76,height:2.5,borderRadius:2,opacity:0.9},
 progressStatic:{width:'100%',height:2.5,borderRadius:2,opacity:0.45},
 badge:{alignItems:'center',justifyContent:'center',flexShrink:0},
 halo:{position:'absolute',borderWidth:1.5},
 iconBadge:{alignItems:'center',justifyContent:'center',flexShrink:0,borderWidth:StyleSheet.hairlineWidth},
});
