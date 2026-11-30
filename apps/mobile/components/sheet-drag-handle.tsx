import React,{useEffect,useMemo,useRef} from 'react';
import {Animated,PanResponder,StyleSheet,View,type GestureResponderHandlers} from 'react-native';
import {useTheme} from '../theme';

const DISMISS_DISTANCE=56;
const DISMISS_VELOCITY=0.5;

/** Lightweight downward drag-to-dismiss for bottom sheets. Leaves internal ScrollViews untouched. */
export function useSheetDrag(onDismiss:()=>void,enabled=true){
 const offset=useRef(new Animated.Value(0)).current;
 const state=useRef({onDismiss,enabled});
 state.current={onDismiss,enabled};
 useEffect(()=>{if(!enabled)offset.setValue(0);},[enabled,offset]);
 const responder=useMemo(()=>PanResponder.create({
  onStartShouldSetPanResponder:()=>false,
  onMoveShouldSetPanResponder:(_event,gesture)=>state.current.enabled&&gesture.dy>6&&Math.abs(gesture.dy)>Math.abs(gesture.dx),
  onPanResponderMove:(_event,gesture)=>{
   if(!state.current.enabled)return;
   offset.setValue(Math.max(0,gesture.dy));
  },
  onPanResponderRelease:(_event,gesture)=>{
   if(!state.current.enabled){offset.setValue(0);return;}
   if(gesture.dy>DISMISS_DISTANCE||gesture.vy>DISMISS_VELOCITY){
    offset.setValue(0);
    state.current.onDismiss();
   }else{
    Animated.spring(offset,{toValue:0,useNativeDriver:true,bounciness:4,speed:18}).start();
   }
  },
  onPanResponderTerminate:()=>{
   Animated.spring(offset,{toValue:0,useNativeDriver:true,bounciness:4,speed:18}).start();
  },
 }),[offset]);
 return {offset,panHandlers:responder.panHandlers,dragStyle:{transform:[{translateY:offset}]}};
}

export function SheetDragHandle({panHandlers}:{panHandlers:GestureResponderHandlers}){
 const {colors}=useTheme();
 return <View testID="sheet-drag-handle" accessible={false} {...panHandlers} style={styles.zone}>
  <View style={[styles.pill,{backgroundColor:colors.border}]}/>
 </View>;
}

const styles=StyleSheet.create({
 zone:{width:'100%',paddingTop:8,paddingBottom:4,alignItems:'center',justifyContent:'center'},
 pill:{width:36,height:4,borderRadius:2},
});
