import React,{useCallback,useEffect,useRef,useState} from 'react';
import {useModalTransition} from './modal-transition';
import {useOverlayHost,useOverlayHostAvailable,useOverlayKeyboardClearance} from './overlay-host';
import {AccessibilityInfo,Animated,Easing,findNodeHandle,Modal,Platform,Pressable,ScrollView,StyleSheet,View,useWindowDimensions} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {AlertCircle,ArrowDownToLine,Check,RefreshCw} from 'lucide-react-native';
import {useAppMotion} from '../app-motion';
import {Text} from './app-text';
import {themed,useTheme,useThemedValue} from '../theme';

export type UpdatePopoverMode='working'|'available'|'installed'|'attention';

/** The dialog owns Back/accessibility isolation, not the underlying chat tree.
 * Anchored to the bottom-center above the update pill so tapping the pill
 * opens an aligned surface with matching kinetic feedback.
 * Measure its viewport: Android Modal can resize for the IME even when the
 * Activity does not. Reserve only keyboard occlusion not already removed. */
export function UpdatePopover({visible,status,mode,children,onClose,keyboardInset=0,acknowledge}:{visible:boolean;status:string;mode?:UpdatePopoverMode;children:React.ReactNode;onClose:()=>void;keyboardInset?:number;acknowledge?:{label:string;onPress:()=>void}}){
 const {colors}=useTheme(),s=useThemedValue(styles),insets=useSafeAreaInsets(),window=useWindowDimensions(),motion=useAppMotion();
 const heading=useRef<React.ComponentRef<typeof Text>>(null),hostAvailable=useOverlayHostAvailable(),overlayKeyboard=useOverlayKeyboardClearance(),visibleRef=useRef(visible);visibleRef.current=visible;
 const focusHeading=()=>{const node=findNodeHandle(heading.current);if(node)AccessibilityInfo.setAccessibilityFocus(node);};
 const headingRef=useCallback((node:React.ComponentRef<typeof Text>|null)=>{(heading as React.MutableRefObject<React.ComponentRef<typeof Text>|null>).current=node;if(node&&visibleRef.current&&hostAvailable){const handle=findNodeHandle(node);if(handle)AccessibilityInfo.setAccessibilityFocus(handle);}},[hostAvailable]);
 const transition=useModalTransition(visible);
 const shimmer=useRef(new Animated.Value(0)).current;
 const pulse=useRef(new Animated.Value(0)).current;
 const spin=useRef(new Animated.Value(0)).current;
 const bob=useRef(new Animated.Value(0)).current;
 const progress=useRef(new Animated.Value(0)).current;

 useEffect(()=>{
  if(!visible||!mode||!motion){
   shimmer.setValue(0);pulse.setValue(0);spin.setValue(0);bob.setValue(0);progress.setValue(0);
   return;
  }
  const loops:Animated.CompositeAnimation[]=[];
  if(mode==='available'||mode==='working'){
   const sheen=Animated.loop(Animated.sequence([
    Animated.delay(mode==='working'?1400:2400),
    Animated.timing(shimmer,{toValue:1,duration:1050,easing:Easing.inOut(Easing.cubic),useNativeDriver:true,isInteraction:false}),
    Animated.timing(shimmer,{toValue:0,duration:0,useNativeDriver:true,isInteraction:false}),
   ]));
   loops.push(sheen);sheen.start();
  }
  if(mode==='working'){
   const rotate=Animated.loop(Animated.timing(spin,{toValue:1,duration:1500,easing:Easing.linear,useNativeDriver:true,isInteraction:false}));
   const bar=Animated.loop(Animated.sequence([
    Animated.timing(progress,{toValue:1,duration:1350,easing:Easing.inOut(Easing.ease),useNativeDriver:true,isInteraction:false}),
    Animated.timing(progress,{toValue:0,duration:0,useNativeDriver:true,isInteraction:false}),
   ]));
   loops.push(rotate,bar);rotate.start();bar.start();
  }else if(mode==='available'){
   const halo=Animated.loop(Animated.sequence([
    Animated.timing(pulse,{toValue:1,duration:1300,easing:Easing.inOut(Easing.sin),useNativeDriver:true,isInteraction:false}),
    Animated.timing(pulse,{toValue:0,duration:1300,easing:Easing.inOut(Easing.sin),useNativeDriver:true,isInteraction:false}),
   ]));
   const bounce=Animated.loop(Animated.sequence([
    Animated.delay(1400),
    Animated.timing(bob,{toValue:1,duration:220,easing:Easing.out(Easing.quad),useNativeDriver:true,isInteraction:false}),
    Animated.timing(bob,{toValue:0,duration:280,easing:Easing.bounce,useNativeDriver:true,isInteraction:false}),
    Animated.delay(900),
   ]));
   loops.push(halo,bounce);halo.start();bounce.start();
  }else if(mode==='installed'){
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
 },[visible,mode,motion,shimmer,pulse,spin,bob,progress]);

 const [viewport,setViewport]=useState<{width:number;height:number}>();
 const width=Math.min(window.width,viewport?.width??window.width),height=Math.min(window.height,viewport?.height??window.height);
 const occlusion=hostAvailable&&Platform.OS==='android'?(overlayKeyboard??0):Math.max(0,keyboardInset-Math.max(0,window.height-height));
 const bottom=Math.max(insets.bottom,occlusion)+12;
 const top=insets.top+12;
 const accentTint=mode==='attention'?'#F59E0B':colors.accent;
 const bubbleBorder=mode==='attention'?'#F59E0B66':mode==='installed'?`${colors.accent}55`:mode?`${colors.accent}88`:colors.border;
 const badgeBg=mode==='attention'?'#F59E0B24':`${colors.accent}22`;
 const sheenX=shimmer.interpolate({inputRange:[0,1],outputRange:[-120,340]});
 const spinDeg=spin.interpolate({inputRange:[0,1],outputRange:['0deg','360deg']});
 const bobY=bob.interpolate({inputRange:[0,1],outputRange:[0,2.5]});
 const haloScale=pulse.interpolate({inputRange:[0,1],outputRange:[1,mode==='installed'?1.85:1.5]});
 const haloOpacity=pulse.interpolate({inputRange:[0,1],outputRange:[mode==='installed'?0.55:0.45,0]});
 const barX=progress.interpolate({inputRange:[0,1],outputRange:[-96,310]});

 const overlay=<View testID="update-popover-viewport" onLayout={({nativeEvent:{layout}})=>{if(layout.width>0&&layout.height>0)setViewport(old=>old?.width===layout.width&&old.height===layout.height?old:{width:layout.width,height:layout.height});}} style={[s.overlay,{paddingTop:top,paddingBottom:bottom,paddingLeft:insets.left+12,paddingRight:insets.right+12}]}>
   <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,s.scrim,transition.backdrop]}/>
   <Pressable accessibilityRole="button" accessibilityLabel="Close update bubble" onPress={onClose} style={StyleSheet.absoluteFill}/>
   <Animated.View testID="update-popover" accessibilityViewIsModal onAccessibilityEscape={onClose} style={[s.bubble,{borderColor:bubbleBorder,maxWidth:Math.max(0,Math.min(304,width-insets.left-insets.right-24)),maxHeight:Math.max(0,height-top-bottom)},transition.panel]}>
    {(mode==='available'||mode==='working')&&(
     <Animated.View
      testID="update-popover-sheen"
      pointerEvents="none"
      style={[s.sheen,{backgroundColor:colors.foreground,transform:[{translateX:sheenX},{rotate:'-18deg'}]}]}
     />
    )}
    {mode==='working'&&(
     <View testID="update-popover-progress" pointerEvents="none" style={s.progressTrack}>
      <Animated.View style={[s.progressBar,{backgroundColor:accentTint,transform:[{translateX:barX}]}]}/>
     </View>
    )}
    <ScrollView style={s.scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="always" showsVerticalScrollIndicator>
     <View style={s.header}>
      {!!mode&&(
       <View testID="update-popover-badge" pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[s.badge,{backgroundColor:badgeBg}]}>
        {(mode==='available'||mode==='installed'||mode==='attention')&&(
         <Animated.View
          pointerEvents="none"
          style={[s.halo,{borderColor:accentTint,opacity:haloOpacity,transform:[{scale:haloScale}]}]}
         />
        )}
        {mode==='working'?(
         <Animated.View style={{transform:[{rotate:spinDeg}]}}>
          <RefreshCw size={14} color={accentTint} strokeWidth={2.4}/>
         </Animated.View>
        ):mode==='installed'?(
         <Check size={14} color={accentTint} strokeWidth={2.6}/>
        ):mode==='attention'?(
         <AlertCircle size={14} color={accentTint} strokeWidth={2.4}/>
        ):(
         <Animated.View style={{transform:[{translateY:bobY}]}}>
          <ArrowDownToLine size={14} color={accentTint} strokeWidth={2.4}/>
         </Animated.View>
        )}
       </View>
      )}
      <Text ref={headingRef} accessible accessibilityLiveRegion="polite" style={s.status}>{status}</Text>
     </View>
     {children}
     <Pressable accessibilityRole="button" accessibilityLabel={acknowledge?.label??'Close updates'} onPress={acknowledge?.onPress??onClose} style={s.close}><Text style={s.text}>{acknowledge?'Done':'Close'}</Text></Pressable>
    </ScrollView>
   </Animated.View>
  </View>;
 const hosted=useOverlayHost(visible,transition.mounted,overlay,()=>{if(visible)onClose();});
 return hosted?null:<Modal transparent statusBarTranslucent navigationBarTranslucent visible={visible} animationType="none" onRequestClose={onClose} onShow={focusHeading}>{overlay}</Modal>;
}
const styles=themed(({colors,shadows})=>StyleSheet.create({
 overlay:{flex:1,justifyContent:'flex-end',alignItems:'center'},
 scrim:{backgroundColor:'rgba(0,0,0,0.18)'},
 bubble:{...shadows.popup,position:'relative',flexShrink:1,width:304,borderRadius:16,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,backgroundColor:colors.surface,overflow:'hidden'},
 sheen:{position:'absolute',top:-24,bottom:-24,width:44,opacity:0.06},
 progressTrack:{position:'absolute',left:14,right:14,top:0,height:2.5,overflow:'hidden',borderRadius:2},
 progressBar:{width:76,height:2.5,borderRadius:2,opacity:0.9},
 scroll:{flexGrow:0,flexShrink:1,minHeight:0},content:{padding:16,gap:12},
 header:{flexDirection:'row',alignItems:'center',gap:10},
 badge:{width:26,height:26,borderRadius:13,alignItems:'center',justifyContent:'center',flexShrink:0},
 halo:{position:'absolute',width:26,height:26,borderRadius:13,borderWidth:1.5},
 status:{flex:1,flexShrink:1,fontSize:15,lineHeight:23,fontWeight:'600',color:colors.foreground},text:{fontSize:14,lineHeight:22,color:colors.body},
 close:{minHeight:48,justifyContent:'center',alignItems:'center'},
}));
