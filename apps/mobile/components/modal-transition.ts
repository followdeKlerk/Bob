import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Animated,Easing,useWindowDimensions,type LayoutChangeEvent} from 'react-native';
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

type DrawerMeasurement={width:number;windowWidth:number;windowHeight:number};
const EMPTY_MEASUREMENT:DrawerMeasurement={width:0,windowWidth:0,windowHeight:0};
// Fast-launch, silky deceleration curve matching a native push-aside drawer.
export const DRAWER_MOTION={enter:240,exit:200} as const;
const DRAWER_EASING=Easing.bezier(0.22,1,0.36,1);

/** A push-aside drawer slides in from the right edge while pushing the main
 * content left on the same native-driver progress value. Derive the initial
 * width synchronously from the window dimensions (matching the sheet's
 * 85% / 380px maxWidth) so native-driver motion starts immediately on frame 1
 * without waiting for an async onLayout round-trip. An exact onLayout
 * measurement refines the width if needed without restarting motion. */
export function useDrawerTransition(open:boolean){
 const motion=useAppMotion(),window=useWindowDimensions();
 const [retained,setRetained]=useState(false),[settledOpen,setSettledOpen]=useState(false);
 const [measured,setMeasured]=useState<DrawerMeasurement>(EMPTY_MEASUREMENT);
 const progress=useRef(new Animated.Value(0)).current;
 const wasMounted=useRef(false),priorOpen=useRef<boolean|undefined>(undefined);
 const viewport=useRef({width:window.width,height:window.height});
 viewport.current={width:window.width,height:window.height};

 const viewportMatches=measured.width>0&&measured.windowWidth===window.width&&measured.windowHeight===window.height;
 const stale=measured.width>0&&!viewportMatches&&!wasMounted.current;
 if(stale)setMeasured(EMPTY_MEASUREMENT);

 const estimated=Number.isFinite(window.width)&&window.width>0?Math.min(Math.round(window.width*0.85),380):0;
 const width=(stale?0:measured.width)||estimated,ready=width>0;
 const activeWidth=useRef(width);
 activeWidth.current=width;
 if(open&&motion&&ready&&!retained)setRetained(true);
 if(!open&&settledOpen)setSettledOpen(false);
 if(!motion&&!open&&retained)setRetained(false);

 const mounted=open||retained,animating=motion&&ready&&(!open||!settledOpen);
 const offset=useMemo(()=>progress.interpolate({inputRange:[0,1],outputRange:[width,0]}),[progress,width]);
 const contentOffset=useMemo(()=>progress.interpolate({inputRange:[0,1],outputRange:[0,-width]}),[progress,width]);
 const onLayout=useCallback((event:LayoutChangeEvent)=>{
  const next=event.nativeEvent.layout.width;
  if(!Number.isFinite(next)||next<=0)return;
  // Ignore subpixel density rounding from Android layout callbacks so we never
  // recreate native-driver interpolations mid-animation.
  if(Math.abs(next-activeWidth.current)<1)return;
  const {width:windowWidth,height:windowHeight}=viewport.current;
  setMeasured(previous=>previous.width===next&&previous.windowWidth===windowWidth&&previous.windowHeight===windowHeight?previous:{width:next,windowWidth,windowHeight});
 },[]);
 const setDragProgress=useCallback((value:number)=>{
  if(!motion||!ready)return;
  progress.stopAnimation();
  progress.setValue(Math.max(0,Math.min(1,value)));
 },[motion,ready,progress]);
 const snapOpen=useCallback(()=>{
  if(!motion||!ready)return;
  Animated.timing(progress,{toValue:1,duration:160,easing:DRAWER_EASING,useNativeDriver:true,isInteraction:false}).start();
 },[motion,ready,progress]);
 useLayoutEffect(()=>{wasMounted.current=mounted;},[mounted]);
 // Reset native-driver progress on unmount (e.g. navigating away from Agents
 // while the drawer is open) so main content never stays shifted offscreen.
 useLayoutEffect(()=>()=>{progress.stopAnimation();progress.setValue(0);},[progress]);
 // Start native-driver motion after useLayoutEffect has mounted the hosted
 // overlay and attached both panel and content views at progress=0.
 useEffect(()=>{
  const was=priorOpen.current;priorOpen.current=open;
  if(!motion){progress.setValue(open?1:0);return;}
  if(!ready){progress.setValue(0);return;}
  if(!open&&!was){progress.setValue(0);return;}
  let active=true;
  // Motion may resume while already open (foreground/accessibility policy).
  // A previous settled entrance must not disable the texture during this run.
  if(open)setSettledOpen(false);
  const animation=Animated.timing(progress,{toValue:open?1:0,duration:open?DRAWER_MOTION.enter:DRAWER_MOTION.exit,easing:DRAWER_EASING,useNativeDriver:true,isInteraction:false});
  animation.start(({finished})=>{
   if(!active||!finished)return;
   if(open)setSettledOpen(true);
   else setRetained(false);
  });
  return()=>{active=false;animation.stop();};
 },[open,motion,ready,progress]);
 const backdropOpacity=motion?progress:Number(open);
 return useMemo(()=>({
  mounted,animating,width,onLayout,setDragProgress,snapOpen,backdrop:{opacity:backdropOpacity},
  // Before measurement the surface is hidden; once ready it starts flush
  // offscreen and meets the pushed main content edge-to-edge.
  panel:{opacity:!motion||ready?1:0,transform:[{translateX:motion?offset:0}]},
  content:{transform:[{translateX:motion?contentOffset:(open?-width:0)}]},
 }),[mounted,animating,width,onLayout,setDragProgress,snapOpen,motion,backdropOpacity,ready,offset,contentOffset,open]);
}
