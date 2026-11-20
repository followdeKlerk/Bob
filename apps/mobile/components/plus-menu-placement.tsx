import React,{useLayoutEffect,useRef,useState} from 'react';
import {StyleSheet,View,type ViewStyle} from 'react-native';
import Animated,{measure,useAnimatedRef,useAnimatedStyle,useFrameCallback,useSharedValue} from 'react-native-reanimated';
import {nativeKeyboardLayout} from './keyboard-layout';

export type PlusMenuAnchor=React.RefObject<React.ComponentRef<typeof View>|null>;
type Props={anchor:PlusMenuAnchor;revision:string|number;children:React.ReactNode};
/** Both measurements use window coordinates. Never subtract an IME inset here:
 * the real composer already includes native overlap and any Activity resize. */
export function plusMenuPlacement(hostY:number,hostHeight:number,anchorY:number){
 'worklet';
 if(!Number.isFinite(hostY)||!Number.isFinite(hostHeight)||!Number.isFinite(anchorY)||hostHeight<=0)return null;
 const top=8,gap=6,anchor=Math.max(top,Math.min(hostHeight,anchorY-hostY));
 return {bottom:hostHeight-anchor+gap,maxHeight:Math.max(0,anchor-gap-top)};
}
const frame:ViewStyle={position:'absolute',left:16,width:280,maxWidth:'90%',flexShrink:1};
/** Measure the shared overlay plane, not useWindowDimensions (which can have a
 * different height after adjustResize). Keep the popup hidden until anchored. */
export function PlusMenuPlacement(props:Props){
 return nativeKeyboardLayout?<NativePlacement {...props}/>:<MeasuredPlacement {...props}/>;
}
function NativePlacement({anchor,children}:Props){
 const viewport=useAnimatedRef<View>(),composer=useAnimatedRef<View>();
 const geometry=useSharedValue<{bottom:number;maxHeight:number}|null>(null);
 const tick=useFrameCallback(()=>{
  'worklet';
  const host=measure(viewport),row=measure(composer);
  if(host&&row){const next=plusMenuPlacement(host.pageY,host.height,row.pageY);if(next&&(geometry.value?.bottom!==next.bottom||geometry.value.maxHeight!==next.maxHeight))geometry.value=next;}
 },false);
 useLayoutEffect(()=>{
  // The anchor stays in the editor tree; only its native measurement reference
  // is shared with the overlay. No reparenting, blur, or JS per-frame listeners.
  composer(anchor.current);tick.setActive(true);
  return()=>{tick.setActive(false);composer(null);};
 },[anchor,composer,tick]);
 const placement=useAnimatedStyle(()=>geometry.value?{...geometry.value,opacity:1}:{bottom:0,maxHeight:0,opacity:0});
 return <Animated.View ref={viewport} collapsable={false} testID="plus-menu-viewport" pointerEvents="box-none" style={StyleSheet.absoluteFill}><Animated.View testID="plus-menu-placement" style={[frame,placement]}>{children}</Animated.View></Animated.View>;
}
function MeasuredPlacement({anchor,revision,children}:Props){
 const viewport=useRef<React.ComponentRef<typeof View>>(null),generation=useRef(0);
 const [geometry,setGeometry]=useState<ReturnType<typeof plusMenuPlacement>>(null);
 const sample=()=>{
  const id=++generation.current;
  viewport.current?.measureInWindow((_x,hostY,_width,hostHeight)=>{
   anchor.current?.measureInWindow((_ax,anchorY)=>{
    if(id!==generation.current)return;
    const next=plusMenuPlacement(hostY,hostHeight,anchorY);
    if(next)setGeometry(previous=>previous?.bottom===next.bottom&&previous.maxHeight===next.maxHeight?previous:next);
   });
  });
 };
 useLayoutEffect(()=>{sample();return()=>{generation.current++;};},[anchor,revision]);
 return <View ref={viewport} collapsable={false} testID="plus-menu-viewport" pointerEvents="box-none" onLayout={sample} style={StyleSheet.absoluteFill}><View testID="plus-menu-placement" style={[frame,geometry??{maxHeight:0,opacity:0}]}>{children}</View></View>;
}
