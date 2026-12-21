import React,{memo,useEffect,useRef,useState} from 'react';
import {Animated,Easing,Pressable,StyleSheet,View} from 'react-native';
import {ArrowLeft,Brain,ChevronRight,Search} from 'lucide-react-native';
import {useAppMotion} from '../app-motion';
import {useChatPalette} from '../chat-theme';
import {AgentAvatar} from './agent-avatar';
import {safeAgentMascot,type AgentMascot,type MascotState} from '../agent-mascot';
import type {TurnActivity} from '../turn-activity';
import {Text} from './app-text';
import {EdgeFade} from './edge-fade';
import {PixelMascot} from './pixel-mascot';
import {TouchTarget} from './touch-target';
import {liveHeadline} from './turn-activity';

export const CHAT_HEADER_HEIGHT=92;
const ROLL_DISTANCE=20;

export type ChatHeaderProps={
 topInset:number;
 agentName:string;
 contextLabel?:string;
 photo?:string|null;
 mascot?:AgentMascot|null;
 mascotState?:MascotState;
 animateMascot?:boolean;
 bob?:boolean;
 liveActivity?:TurnActivity;
 onActivityPress?:()=>void;
 showSearch?:boolean;
 searchDisabled?:boolean;
 visible?:boolean;
 accessibilityHidden?:boolean;
 onBack:()=>void;
 onIdentityPress?:()=>void;
 onSearchPress?:()=>void;
 onHeightChange?:(height:number)=>void;
};

const RollingActivityText=memo(function RollingActivityText({text,color}:{text:string;color:string}){
 const motion=useAppMotion();
 const [current,setCurrent]=useState(text);
 const [previous,setPrevious]=useState<string|null>(null);
 const lastText=useRef(text);
 const progress=useRef(new Animated.Value(1)).current;

 useEffect(()=>{
  if(text===lastText.current)return;
  const outgoing=lastText.current;
  lastText.current=text;
  if(!motion){
   setPrevious(null);
   setCurrent(text);
   progress.setValue(1);
   return;
  }
  setPrevious(outgoing);
  setCurrent(text);
  progress.stopAnimation();
  progress.setValue(0);
  let active=true;
  const animation=Animated.timing(progress,{
   toValue:1,
   duration:220,
   easing:Easing.out(Easing.cubic),
   useNativeDriver:true,
   isInteraction:false,
  });
  animation.start(({finished})=>{
   if(active&&finished)setPrevious(null);
  });
  return()=>{active=false;animation.stop();};
 },[text,motion,progress]);

 const outgoingY=progress.interpolate({inputRange:[0,1],outputRange:[0,-ROLL_DISTANCE]});
 const outgoingOpacity=progress.interpolate({inputRange:[0,1],outputRange:[1,0]});
 const incomingY=progress.interpolate({inputRange:[0,1],outputRange:[ROLL_DISTANCE,0]});
 const incomingOpacity=progress.interpolate({inputRange:[0,1],outputRange:[0,1]});

 return <View style={styles.rollingClip}>
  {previous!==null&&<Animated.View pointerEvents="none" style={[styles.rollingOutgoing,{opacity:outgoingOpacity,transform:[{translateY:outgoingY}]}]}>
   <Text typography="ui" numberOfLines={2} ellipsizeMode="tail" style={[styles.activityText,{color}]}>{previous}</Text>
  </Animated.View>}
  <Animated.View style={[styles.rollingLayer,previous!==null&&{opacity:incomingOpacity,transform:[{translateY:incomingY}]}]}>
   <Text typography="ui" numberOfLines={2} ellipsizeMode="tail" style={[styles.activityText,{color}]}>{current}</Text>
  </Animated.View>
 </View>;
});

/** Floating chat header: circular Back to Sessions, centered larger agent
 * portrait pill with agent name underneath (plus rolling live chain-of-thought
 * pill while working), and circular shortcut to message search. */
export const ChatHeader=memo(function ChatHeader({
 topInset,
 agentName,
 photo,
 mascot,
 mascotState,
 animateMascot,
 bob=true,
 liveActivity,
 onActivityPress,
 showSearch=true,
 searchDisabled=false,
 visible=true,
 accessibilityHidden=false,
 onBack,
 onIdentityPress,
 onSearchPress,
 onHeightChange,
}:ChatHeaderProps){
 const palette=useChatPalette();
 const [measuredHeight,setMeasuredHeight]=useState(CHAT_HEADER_HEIGHT);
 const floatingSurface={
  backgroundColor:palette.floatingSurface,
  borderColor:palette.floatingBorder,
  boxShadow:palette.shadow,
 };
 const activityRunning=!!liveActivity?.running;
 const activityHeadline=activityRunning&&liveActivity?liveHeadline(liveActivity):undefined;
 const activityMascot=activityRunning?safeAgentMascot(mascot):undefined;
 const identityBody=<>
  <View style={[styles.avatarPill,floatingSurface]}>
   <AgentAvatar photo={photo} mascot={mascot} mascotState={mascotState} animateMascot={animateMascot??visible} bob={bob} size={60}/>
  </View>
  <View testID="chat-header-name-pill" style={[styles.namePill,floatingSurface]}>
   <Text typography="ui" numberOfLines={1} style={[styles.agentName,{color:palette.ink}]}>{agentName}</Text>
  </View>
 </>;

 return <View
  testID="chat-header-overlay"
  pointerEvents={visible&&!accessibilityHidden?'box-none':'none'}
  accessibilityElementsHidden={!visible||accessibilityHidden}
  importantForAccessibility={visible&&!accessibilityHidden?'auto':'no-hide-descendants'}
  style={[styles.overlay,{opacity:visible?1:0}]}
 >
  <EdgeFade edge="top" height={Math.max(measuredHeight+24,topInset+CHAT_HEADER_HEIGHT+24)} color={palette.canvas}/>
  <View
   testID="chat-header"
   pointerEvents="box-none"
   onLayout={event=>{
    const height=event.nativeEvent.layout.height;
    if(Number.isFinite(height)&&height>0){
     setMeasuredHeight(previous=>Math.abs(previous-height)>0.5?height:previous);
     onHeightChange?.(height);
    }
   }}
   style={[styles.bar,{paddingTop:topInset+8}]}
  >
   <View pointerEvents="box-none" style={styles.topRow}>
    <TouchTarget
     testID="chat-header-back"
     accessibilityRole="button"
     accessibilityLabel="Back to Sessions"
     onPress={onBack}
     style={[styles.roundButton,floatingSurface]}
    >
     <ArrowLeft size={20} color={palette.ink}/>
    </TouchTarget>
    <View pointerEvents="box-none" style={styles.centerSlot}>
     {onIdentityPress?<Pressable
      testID="chat-header-identity"
      accessibilityRole="button"
      accessibilityLabel={agentName}
      onPress={onIdentityPress}
      style={styles.identityStack}
     >
      {identityBody}
     </Pressable>:<View
      testID="chat-header-identity"
      accessible
      accessibilityRole="header"
      accessibilityLabel={agentName}
      style={styles.identityStack}
     >
      {identityBody}
     </View>}
    </View>
    {showSearch?<TouchTarget
     testID="chat-header-search"
     accessibilityRole="button"
     accessibilityLabel="Search loaded messages"
     accessibilityState={{disabled:searchDisabled}}
     disabled={searchDisabled}
     onPress={onSearchPress}
     style={[styles.roundButton,floatingSurface,searchDisabled&&styles.disabled]}
    >
     <Search size={20} color={palette.ink}/>
    </TouchTarget>:<View pointerEvents="none" style={styles.spacer}/>}
   </View>
   {activityRunning&&!!activityHeadline&&<View pointerEvents="box-none" style={styles.activityRow}>
    <Pressable
     testID="chat-header-activity"
     accessibilityRole="button"
     accessibilityLabel={activityHeadline}
     accessibilityHint="Opens activity steps"
     hitSlop={{top:8,bottom:8,left:10,right:10}}
     disabled={!onActivityPress}
     onPress={onActivityPress}
     style={[styles.activityPill,floatingSurface]}
    >
     {activityMascot?<PixelMascot testID="chat-header-activity-mascot" mascot={activityMascot} state="working" size={18} animate={animateMascot??visible}/>:<Brain size={14} color={palette.muted}/>}
     <RollingActivityText text={activityHeadline} color={palette.muted}/>
     <ChevronRight size={14} color={palette.muted}/>
    </Pressable>
   </View>}
  </View>
 </View>;
});

const styles=StyleSheet.create({
 overlay:{position:'absolute',top:0,left:0,right:0,zIndex:22},
 bar:{paddingHorizontal:15,paddingBottom:8},
 topRow:{flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between',gap:10},
 roundButton:{width:48,height:48,minWidth:48,minHeight:48,borderRadius:24,borderWidth:1,alignItems:'center',justifyContent:'center',flexShrink:0,marginTop:8},
 centerSlot:{flex:1,minWidth:0,alignItems:'center',justifyContent:'flex-start'},
 identityStack:{alignItems:'center',justifyContent:'center',maxWidth:'100%',paddingHorizontal:4},
 avatarPill:{width:68,height:68,borderRadius:34,borderWidth:1,alignItems:'center',justifyContent:'center'},
 namePill:{marginTop:-12,zIndex:2,borderRadius:999,borderWidth:1,paddingHorizontal:12,paddingVertical:3,maxWidth:'100%',alignItems:'center',justifyContent:'center'},
 agentName:{fontSize:13,lineHeight:17,fontWeight:'600',textAlign:'center',includeFontPadding:false},
 activityRow:{marginTop:8,alignItems:'center',justifyContent:'center',paddingHorizontal:4},
 activityPill:{flexDirection:'row',alignItems:'center',gap:7,minHeight:32,maxWidth:'100%',paddingLeft:10,paddingRight:8,paddingVertical:6,borderRadius:18,borderWidth:1},
 rollingClip:{minHeight:18,overflow:'hidden',justifyContent:'center',flexShrink:1,minWidth:40},
 rollingLayer:{justifyContent:'center'},
 rollingOutgoing:{position:'absolute',left:0,right:0,top:0,justifyContent:'center'},
 activityText:{fontSize:12,lineHeight:16,fontWeight:'500'},
 disabled:{opacity:0.4},
 spacer:{width:48,height:48,flexShrink:0,marginTop:8},
});
