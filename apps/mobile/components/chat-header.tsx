import React,{memo} from 'react';
import {Pressable,StyleSheet,View} from 'react-native';
import {ArrowLeft,Search} from 'lucide-react-native';
import {useChatPalette} from '../chat-theme';
import {AgentAvatar} from './agent-avatar';
import type {AgentMascot,MascotState} from '../agent-mascot';
import {Text} from './app-text';
import {EdgeFade} from './edge-fade';
import {TouchTarget} from './touch-target';

export const CHAT_HEADER_HEIGHT=56;

export type ChatHeaderProps={
 topInset:number;
 agentName:string;
 contextLabel:string;
 photo?:string|null;
 mascot?:AgentMascot|null;
 mascotState?:MascotState;
 animateMascot?:boolean;
 bob?:boolean;
 showSearch?:boolean;
 searchDisabled?:boolean;
 visible?:boolean;
 accessibilityHidden?:boolean;
 onBack:()=>void;
 onIdentityPress?:()=>void;
 onSearchPress?:()=>void;
 onHeightChange?:(height:number)=>void;
};

/** Floating chat header: circular Back to Sessions, centered real agent
 * portrait/name/context capsule, and circular shortcut to message search. */
export const ChatHeader=memo(function ChatHeader({
 topInset,
 agentName,
 contextLabel,
 photo,
 mascot,
 mascotState,
 animateMascot,
 bob=true,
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
 const floatingSurface={
  backgroundColor:palette.floatingSurface,
  borderColor:palette.floatingBorder,
  boxShadow:palette.shadow,
 };
 const identityBody=<>
  <AgentAvatar photo={photo} mascot={mascot} mascotState={mascotState} animateMascot={animateMascot??visible} bob={bob} size={32}/>
  <View style={styles.identityText}>
   <Text typography="ui" numberOfLines={1} style={[styles.agentName,{color:palette.ink}]}>{agentName}</Text>
   <Text typography="ui" numberOfLines={1} style={[styles.context,{color:palette.muted}]}>{contextLabel}</Text>
  </View>
 </>;

 return <View
  testID="chat-header-overlay"
  pointerEvents={visible&&!accessibilityHidden?'box-none':'none'}
  accessibilityElementsHidden={!visible||accessibilityHidden}
  importantForAccessibility={visible&&!accessibilityHidden?'auto':'no-hide-descendants'}
  style={[styles.overlay,{opacity:visible?1:0}]}
 >
  <EdgeFade edge="top" height={topInset+CHAT_HEADER_HEIGHT+18} color={palette.canvas}/>
  <View
   testID="chat-header"
   pointerEvents="box-none"
   onLayout={event=>{
    const height=event.nativeEvent.layout.height;
    if(Number.isFinite(height)&&height>0)onHeightChange?.(height);
   }}
   style={[styles.bar,{paddingTop:topInset+8}]}
  >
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
     accessibilityLabel={`${agentName}, ${contextLabel}`}
     onPress={onIdentityPress}
     style={[styles.identityCapsule,floatingSurface]}
    >
     {identityBody}
    </Pressable>:<View
     testID="chat-header-identity"
     accessible
     accessibilityRole="header"
     accessibilityLabel={`${agentName}, ${contextLabel}`}
     style={[styles.identityCapsule,floatingSurface]}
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
 </View>;
});

const styles=StyleSheet.create({
 overlay:{position:'absolute',top:0,left:0,right:0,zIndex:22},
 bar:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10,paddingHorizontal:15,paddingBottom:8},
 roundButton:{width:48,height:48,minWidth:48,minHeight:48,borderRadius:24,borderWidth:1,alignItems:'center',justifyContent:'center',flexShrink:0},
 centerSlot:{flex:1,minWidth:0,alignItems:'center',justifyContent:'center'},
 identityCapsule:{flexDirection:'row',alignItems:'center',gap:10,minHeight:44,maxWidth:'100%',paddingLeft:6,paddingRight:16,paddingVertical:5,borderRadius:26,borderWidth:1,flexShrink:1},
 identityText:{minWidth:0,flexShrink:1},
 agentName:{fontSize:15,lineHeight:18,fontWeight:'600'},
 context:{fontSize:12,lineHeight:16},
 disabled:{opacity:0.4},
 spacer:{width:48,height:48,flexShrink:0},
});
