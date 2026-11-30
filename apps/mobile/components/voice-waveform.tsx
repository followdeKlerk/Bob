import React,{useEffect,useRef} from 'react';
import {Animated,Easing,View} from 'react-native';
import {useTheme} from '../theme';

export type WaveformMode='listening'|'speaking'|'thinking'|'idle';

const BAR_PROFILES:Record<'listening'|'speaking',[number,number,number][]>={
 // [minScale, maxScale, durationMs]
 listening:[
  [0.28,0.85,420],
  [0.35,1.0,340],
  [0.3,0.95,380],
  [0.35,1.0,310],
  [0.25,0.8,450],
 ],
 speaking:[
  [0.22,0.9,280],
  [0.35,1.0,220],
  [0.25,0.95,250],
  [0.3,1.0,210],
  [0.22,0.85,290],
 ],
};

export function VoiceWaveform({mode,color,size='md'}:{mode:WaveformMode;color?:string;size?:'sm'|'md'}){
 const {colors}=useTheme();
 const barColor=color??(mode==='thinking'||mode==='idle'?colors.muted:colors.accent);
 const bars=useRef(Array.from({length:5},()=>new Animated.Value(0.35))).current;
 const dots=useRef(Array.from({length:3},()=>new Animated.Value(0.35))).current;

 useEffect(()=>{
  const running:Animated.CompositeAnimation[]=[];
  if(mode==='listening'||mode==='speaking'){
   const profile=BAR_PROFILES[mode];
   profile.forEach(([min,max,dur],index)=>{
    bars[index].setValue(min);
    const loop=Animated.loop(Animated.sequence([
     Animated.delay(index*65),
     Animated.timing(bars[index],{toValue:max,duration:dur,easing:Easing.inOut(Easing.sin),useNativeDriver:true}),
     Animated.timing(bars[index],{toValue:min,duration:dur,easing:Easing.inOut(Easing.sin),useNativeDriver:true}),
    ]));
    loop.start();
    running.push(loop);
   });
  }else if(mode==='thinking'){
   dots.forEach((dot,index)=>{
    dot.setValue(0.35);
    const loop=Animated.loop(Animated.sequence([
     Animated.delay(index*140),
     Animated.timing(dot,{toValue:1,duration:360,easing:Easing.inOut(Easing.ease),useNativeDriver:true}),
     Animated.timing(dot,{toValue:0.35,duration:360,easing:Easing.inOut(Easing.ease),useNativeDriver:true}),
    ]));
    loop.start();
    running.push(loop);
   });
  }else{
   bars.forEach(bar=>bar.setValue(0.32));
  }
  return()=>{running.forEach(anim=>anim.stop());};
 },[mode,bars,dots]);

 if(mode==='thinking'){
  const dotSize=size==='sm'?5:6;
  return <View accessible={false} style={{flexDirection:'row',alignItems:'center',gap:4,height:size==='sm'?16:20}}>
   {dots.map((dot,i)=><Animated.View key={i} style={{width:dotSize,height:dotSize,borderRadius:dotSize/2,backgroundColor:barColor,opacity:dot,transform:[{scale:dot.interpolate({inputRange:[0.35,1],outputRange:[0.8,1.15]})}]}}/>)}
  </View>;
 }

 const maxHeight=size==='sm'?16:22;
 const barWidth=size==='sm'?2.5:3;
 return <View accessible={false} style={{flexDirection:'row',alignItems:'center',gap:size==='sm'?2.5:3,height:maxHeight}}>
  {bars.map((bar,i)=><Animated.View key={i} style={{width:barWidth,height:maxHeight,borderRadius:barWidth/2,backgroundColor:barColor,transform:[{scaleY:bar}]}}/>)}
 </View>;
}
