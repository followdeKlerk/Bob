import {useCallback,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Animated,Easing,type LayoutChangeEvent} from 'react-native';
import {useAppMotion,APP_MOTION} from '../app-motion';

/** Keep Android's native dialog animationType constant. Only presentation is
 * retained after close: callers still execute dismissal/business callbacks at
 * once. A reopened surface reverses from its current presentation value. */
export function useModalTransition(open:boolean,enabled=true){
 const policy=useAppMotion(),motion=policy&&enabled,[mounted,setMounted]=useState(open);
 const progress=useRef(new Animated.Value(open&&motion?0:1)).current;
 const prior=useRef<boolean|undefined>(undefined),generation=useRef(0);
 useLayoutEffect(()=>{
  const was=prior.current;prior.current=open;
  const id=++generation.current;
  progress.stopAnimation();
  if(open)setMounted(true);
  if(!motion){progress.setValue(open?1:0);if(!open)setMounted(false);return;}
  // A late accessibility preference resolution must not replay an open dialog.
  if(open&&was===true){progress.setValue(1);return;}
  if(!open&&was===undefined){progress.setValue(0);setMounted(false);return;}
  const animation=Animated.timing(progress,{toValue:open?1:0,duration:APP_MOTION.enter,easing:Easing.out(Easing.cubic),useNativeDriver:true,isInteraction:false});
  animation.start(({finished})=>{if(finished&&generation.current===id&&!open)setMounted(false);});
  return()=>{generation.current++;animation.stop();};
 },[open,motion,progress]);
 return {mounted,backdrop:{opacity:progress},panel:{opacity:progress,transform:[{translateY:progress.interpolate({inputRange:[0,1],outputRange:[APP_MOTION.distance,0]})}]} };
}

/** A drawer enters from outside the window, not from a small modal offset.
 * Wait for native layout so mounting (including the hosted overlay commit)
 * cannot consume the beginning of the animation offscreen. */
export function useDrawerTransition(open:boolean){
 const motion=useAppMotion(),[retained,setRetained]=useState(false),[width,setWidth]=useState(0);
 const progress=useRef(new Animated.Value(0)).current;
 const ready=width>0;
 const offset=useMemo(()=>progress.interpolate({inputRange:[0,1],outputRange:[-width-16,0]}),[progress,width]);
 const onLayout=useCallback((event:LayoutChangeEvent)=>{
  const next=event.nativeEvent.layout.width;
  if(Number.isFinite(next)&&next>0)setWidth(previous=>previous===next?previous:next);
 },[]);
 useLayoutEffect(()=>{
  if(!motion){progress.setValue(open?1:0);if(!open){setRetained(false);setWidth(0);}return;}
  if(!ready){progress.setValue(0);return;}
  if(open)setRetained(true);
  let active=true;
  const animation=Animated.timing(progress,{toValue:open?1:0,duration:open?280:220,easing:Easing.inOut(Easing.cubic),useNativeDriver:true,isInteraction:false});
  animation.start(({finished})=>{if(active&&finished&&!open){setRetained(false);setWidth(0);}});
  return()=>{active=false;animation.stop();};
 },[open,motion,ready,progress]);
 return {
  mounted:open||retained,onLayout,backdrop:{opacity:motion?progress:Number(open)},
  // Before measurement the surface is hidden; once measured it starts fully
  // offscreen, including its shadow. Leaving the panel opaque makes it a drawer.
  panel:{opacity:!motion||ready?1:0,transform:[{translateX:motion?offset:0}]},
 };
}
