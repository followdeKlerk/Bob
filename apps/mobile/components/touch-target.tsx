import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Animated,Easing,Pressable,StyleSheet,type PressableProps} from 'react-native';
import {APP_MOTION,useAppMotion} from '../app-motion';
import {selectionHaptic} from '../haptics';

const AnimatedPressable=Animated.createAnimatedComponent(Pressable);
export type TouchTargetProps=PressableProps&React.RefAttributes<React.ComponentRef<typeof Pressable>>&{haptic?:boolean};
/** Feedback follows actual activation, never touch-down/scroll cancellation.
 * No geometry change or animation completion sits in the action path. */
export function TouchTarget({style,disabled,haptic=true,onPress,onPressIn,onPressOut,onBlur,ref,...props}:TouchTargetProps){
 const motion=useAppMotion(),opacity=useRef(new Animated.Value(1)).current;
 const dynamicStyle=typeof style==='function';
 const [pressed,setPressed]=useState(false);
 const resolved=dynamicStyle?style({pressed:pressed&&!disabled}):style;
 const base=StyleSheet.flatten(resolved)?.opacity;
 const feedbackOpacity=useMemo(()=>typeof base==='number'?Animated.multiply(opacity,base):opacity,[base,opacity]);
 const held=useRef(false),animation=useRef<Animated.CompositeAnimation|undefined>(undefined);
 const settle=(next:boolean)=>{
  held.current=next;
  if(dynamicStyle)setPressed(next);
  animation.current?.stop();
  const toValue=next?APP_MOTION.pressedOpacity:1;
  if(disabled||!motion){opacity.setValue(disabled?1:toValue);return;}
  animation.current=Animated.timing(opacity,{toValue,duration:next?APP_MOTION.press:APP_MOTION.release,easing:Easing.out(Easing.quad),useNativeDriver:true,isInteraction:false});
  animation.current.start();
 };
 useEffect(()=>{
  animation.current?.stop();
  held.current=false;
  if(dynamicStyle)setPressed(false);
  opacity.setValue(1);
  return()=>animation.current?.stop();
 },[disabled,motion,opacity,dynamicStyle]);
 // Keep opacity under one native animation owner across enabled/disabled
 // changes. Removing the graph while a release/reset is in flight can race
 // disabled static paint even though activation is fenced.
 return <AnimatedPressable {...props} ref={ref} disabled={disabled}
  style={[resolved,{opacity:feedbackOpacity}]}
  onPress={onPress?event=>{if(disabled)return;if(haptic)selectionHaptic();onPress(event);}:undefined}
  onPressIn={event=>{if(!disabled)settle(true);onPressIn?.(event);}}
  onPressOut={event=>{settle(false);onPressOut?.(event);}}
  onBlur={event=>{settle(false);onBlur?.(event);}}/>;
}
