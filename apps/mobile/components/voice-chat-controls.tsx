import React,{useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {subscribeSpeech,speechState,stopSpeech} from '../speech';
import {Alert,Animated,Easing,PanResponder,Pressable,View,useWindowDimensions} from 'react-native';
import {voicePanelMetrics} from '../composer-geometry';
import {ChevronDown,ChevronUp,Headphones,Mic,Square,X,Settings2,Volume2,Clock} from 'lucide-react-native';
import {Button} from './ui/button';
import {Text} from './app-text';
import {useTheme} from '../theme';
import type {AgentIdentity} from '../agent-photo';
import {mascotStateFromPhase} from '../agent-mascot';
import type {VoiceChatSession,VoiceChatState} from '../voice-chat';
import {useSpeechOptions} from './speech-options';
import {VoiceWaveform,type WaveformMode} from './voice-waveform';
import {PebbleBob} from './pebble-bob';

export function VoiceChatButton({state,session,disabled}:{state:VoiceChatState;session:VoiceChatSession;disabled:boolean}){
 const {colors}=useTheme();
 const options=useSpeechOptions(session.capture,session);
 const capturing=['preparing','listening','finishing','external'].includes(state.phase);
 const label=state.phase==='listening'?'Finish speaking to Bob':capturing?'Cancel voice capture':state.open?'Speak to Bob':'Start Voice Chat';
 const Icon=state.phase==='listening'?Square:capturing?X:Headphones;
 const blocked=disabled||state.phase==='waiting';
 return <>{options}<Button variant="ghost" size="icon" accessibilityLabel={label} accessibilityState={{disabled:blocked,selected:state.open}}
  accessibilityHint="Voice Chat automatically sends your finished speech as its own message and reads the completed reply. Tap again for each new turn. Draft dictation is the separate microphone."
  disabled={blocked} onPress={()=>void session.press()} style={{width:48,height:48,padding:0,flexShrink:0,borderRadius:24,borderWidth:state.open?2:0,borderColor:colors.accent,backgroundColor:state.open?colors.selectedSurface:'transparent',opacity:blocked?0.4:1}}>
  <Icon size={20} strokeWidth={1.8} color={state.open?colors.accent:colors.muted}/>
 </Button></>;
}

function LivingAvatarHalo({phase,identity,scope}:{phase:VoiceChatState['phase'];identity?:AgentIdentity & {builtin?:boolean};scope?:string}){
 const {colors}=useTheme();
 const outerScale=useRef(new Animated.Value(1)).current;
 const outerOpacity=useRef(new Animated.Value(0.18)).current;
 const midScale=useRef(new Animated.Value(1)).current;
 const midOpacity=useRef(new Animated.Value(0.28)).current;
 const listening=phase==='listening';
 const speaking=phase==='speaking';
 const thinking=phase==='waiting'||phase==='preparing'||phase==='finishing';
 const ringColor=listening?'#d9483b':colors.accent;

 useEffect(()=>{
  const running:Animated.CompositeAnimation[]=[];
  if(listening){
   const outer=Animated.loop(Animated.parallel([
    Animated.sequence([
     Animated.timing(outerScale,{toValue:1.38,duration:1050,easing:Easing.out(Easing.ease),useNativeDriver:true}),
     Animated.timing(outerScale,{toValue:1.0,duration:1050,easing:Easing.in(Easing.ease),useNativeDriver:true}),
    ]),
    Animated.sequence([
     Animated.timing(outerOpacity,{toValue:0.05,duration:1050,useNativeDriver:true}),
     Animated.timing(outerOpacity,{toValue:0.26,duration:1050,useNativeDriver:true}),
    ]),
   ]));
   const mid=Animated.loop(Animated.parallel([
    Animated.sequence([
     Animated.timing(midScale,{toValue:1.2,duration:750,easing:Easing.inOut(Easing.sin),useNativeDriver:true}),
     Animated.timing(midScale,{toValue:1.02,duration:750,easing:Easing.inOut(Easing.sin),useNativeDriver:true}),
    ]),
    Animated.sequence([
     Animated.timing(midOpacity,{toValue:0.38,duration:750,useNativeDriver:true}),
     Animated.timing(midOpacity,{toValue:0.18,duration:750,useNativeDriver:true}),
    ]),
   ]));
   outer.start();mid.start();running.push(outer,mid);
  }else if(speaking){
   const outer=Animated.loop(Animated.parallel([
    Animated.sequence([
     Animated.timing(outerScale,{toValue:1.3,duration:420,easing:Easing.out(Easing.quad),useNativeDriver:true}),
     Animated.timing(outerScale,{toValue:1.05,duration:340,easing:Easing.in(Easing.quad),useNativeDriver:true}),
     Animated.timing(outerScale,{toValue:1.22,duration:320,easing:Easing.out(Easing.quad),useNativeDriver:true}),
     Animated.timing(outerScale,{toValue:1.0,duration:380,easing:Easing.in(Easing.quad),useNativeDriver:true}),
    ]),
    Animated.sequence([
     Animated.timing(outerOpacity,{toValue:0.28,duration:420,useNativeDriver:true}),
     Animated.timing(outerOpacity,{toValue:0.1,duration:340,useNativeDriver:true}),
     Animated.timing(outerOpacity,{toValue:0.24,duration:320,useNativeDriver:true}),
     Animated.timing(outerOpacity,{toValue:0.12,duration:380,useNativeDriver:true}),
    ]),
   ]));
   const mid=Animated.loop(Animated.sequence([
    Animated.timing(midScale,{toValue:1.16,duration:290,easing:Easing.inOut(Easing.sin),useNativeDriver:true}),
    Animated.timing(midScale,{toValue:1.02,duration:290,easing:Easing.inOut(Easing.sin),useNativeDriver:true}),
   ]));
   midOpacity.setValue(0.32);
   outer.start();mid.start();running.push(outer,mid);
  }else if(thinking){
   const mid=Animated.loop(Animated.parallel([
    Animated.sequence([
     Animated.timing(midScale,{toValue:1.14,duration:1200,easing:Easing.inOut(Easing.sin),useNativeDriver:true}),
     Animated.timing(midScale,{toValue:0.98,duration:1200,easing:Easing.inOut(Easing.sin),useNativeDriver:true}),
    ]),
    Animated.sequence([
     Animated.timing(midOpacity,{toValue:0.24,duration:1200,useNativeDriver:true}),
     Animated.timing(midOpacity,{toValue:0.08,duration:1200,useNativeDriver:true}),
    ]),
   ]));
   outerScale.setValue(1);outerOpacity.setValue(0.06);
   mid.start();running.push(mid);
  }else{
   outerScale.setValue(1.06);outerOpacity.setValue(0.08);
   midScale.setValue(1.03);midOpacity.setValue(0.14);
  }
  return()=>{running.forEach(a=>a.stop());};
 },[listening,speaking,thinking,outerScale,outerOpacity,midScale,midOpacity]);

 const StatusIcon=listening?Mic:speaking?Volume2:thinking?Clock:Headphones;
 const bobPhase=listening||speaking||thinking?'working':'idle';

 return <View accessible={false} style={{width:96,height:96,alignItems:'center',justifyContent:'center'}}>
  <Animated.View style={{position:'absolute',width:84,height:84,borderRadius:42,backgroundColor:ringColor,opacity:outerOpacity,transform:[{scale:outerScale}]}}/>
  <Animated.View style={{position:'absolute',width:74,height:74,borderRadius:37,borderWidth:2,borderColor:ringColor,opacity:midOpacity,transform:[{scale:midScale}]}}/>
  <View style={{width:64,height:64,borderRadius:32,alignItems:'center',justifyContent:'center',overflow:'hidden'}}>
   <PebbleBob active={listening||speaking||thinking} phase={bobPhase} scope={`voice-stage:${scope??'chat'}`} photo={identity?.photo} mascot={identity?.mascot} mascotState={mascotStateFromPhase(phase)} bob={identity?identity.builtin===true:true} size={64}/>
  </View>
  <View testID="voice-chat-state-icon" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{position:'absolute',right:8,bottom:8,width:28,height:28,borderRadius:14,borderWidth:listening?2:1,borderColor:listening?ringColor:colors.border,backgroundColor:colors.background,alignItems:'center',justifyContent:'center'}}>
   <StatusIcon size={15} color={listening?ringColor:colors.accent}/>
  </View>
 </View>;
}

export function VoiceChatPanel({state,session,maxHeight,identity,scope}:{state:VoiceChatState;session:VoiceChatSession;maxHeight:number;identity?:AgentIdentity & {builtin?:boolean};scope?:string}){
 const {colors}=useTheme();
 const metrics=voicePanelMetrics(useWindowDimensions().fontScale);
 const [expanded,setExpanded]=useState(true);
 const canExpand=maxHeight>=190;
 const showStage=expanded&&canExpand;
 useEffect(()=>{if(!state.open)setExpanded(true);},[state.open]);
 const panResponder=useMemo(()=>PanResponder.create({
  onMoveShouldSetPanResponder:(_,g)=>Math.abs(g.dy)>10&&Math.abs(g.dy)>Math.abs(g.dx),
  onPanResponderRelease:(_,g)=>{if(g.dy>28)setExpanded(false);else if(g.dy<-24&&canExpand)setExpanded(true);},
 }),[canExpand]);

 if(!state.open||maxHeight<=0)return null;
 const phases={idle:'Tap to speak',preparing:'Starting mic…',listening:'Listening…',finishing:'Finishing…',external:'Voice input active',waiting:'Thinking…',speaking:'Speaking…',error:'Voice needs attention'};
 const a11yPhases={idle:'Tap headphones to speak',preparing:'Preparing microphone',listening:'Listening · auto-send',finishing:'Finishing recognition',external:'Chosen speech screen',waiting:'Waiting for reply',speaking:'Reading reply',error:'Voice needs attention'};
 const error=state.phase==='error'?state.message:undefined;
 const livePhase=error?`Voice error · tap for details\n${error}`:state.message??a11yPhases[state.phase];
 const StatusIcon=state.phase==='listening'?Mic:state.phase==='speaking'?Volume2:['preparing','finishing','waiting'].includes(state.phase)?Clock:Headphones;
 const waveMode:WaveformMode=state.phase==='listening'?'listening':state.phase==='speaking'?'speaking':['preparing','finishing','waiting'].includes(state.phase)?'thinking':'idle';
 const iconStyle={width:48,height:48,minWidth:48,minHeight:48,padding:0,flexShrink:0,borderRadius:24};
 const activePhase=state.phase==='listening'||state.phase==='speaking';
 const stageHints:Partial<Record<VoiceChatState['phase'],string>>={
  idle:'Sends speech automatically · draft untouched',
  preparing:'Starting microphone…',
  listening:'Tap avatar when done · auto-sends',
  finishing:'Processing speech…',
  external:'Finish in the speech screen',
  waiting:'Waiting for Bob’s reply',
  speaking:'Tap avatar to interrupt',
 };
 const compactHints:Partial<Record<VoiceChatState['phase'],string>>={
  idle:'Auto-sends · draft untouched',
  preparing:'Starting microphone…',
  listening:'Tap to finish · auto-sends',
  finishing:'Processing speech…',
  external:'Finish in speech screen',
  waiting:'Waiting for reply',
  speaking:'Tap to interrupt',
 };
 const hintCopy=stageHints[state.phase];
 const compactHint=compactHints[state.phase];

 if(showStage&&!error){
  return <View testID="voice-chat-panel" {...panResponder.panHandlers} style={{maxHeight,paddingHorizontal:12,paddingTop:6,paddingBottom:10,alignItems:'center',gap:6}}>
   <View style={{width:'100%',flexDirection:'row',alignItems:'center',justifyContent:'center',position:'relative',height:20}}>
    <View accessible={false} style={{width:34,height:4,borderRadius:2,backgroundColor:colors.border}}/>
    <Pressable accessibilityRole="button" accessibilityLabel="Minimize voice stage" hitSlop={10} onPress={()=>setExpanded(false)} style={{position:'absolute',right:0,width:32,height:32,alignItems:'center',justifyContent:'center'}}>
     <ChevronDown size={18} color={colors.muted}/>
    </Pressable>
   </View>
   <Pressable accessible accessibilityRole="button" accessibilityLabel={`Voice Chat: ${livePhase}${state.partial?`\n${state.partial}`:''}`} accessibilityHint={state.provider} accessibilityLiveRegion="polite" disabled={state.phase==='waiting'} onPress={()=>void session.press()} testID="voice-chat-phase" style={{alignItems:'center',gap:6,paddingHorizontal:8,width:'100%'}}>
    <LivingAvatarHalo phase={state.phase} identity={identity} scope={scope}/>
    <View accessible={false} style={{flexDirection:'row',alignItems:'center',gap:8}}>
     <Text typography="ui" numberOfLines={1} style={{fontSize:15,lineHeight:20,fontWeight:'600',color:colors.foreground}}>{phases[state.phase]}</Text>
     {waveMode!=='idle'&&<VoiceWaveform mode={waveMode} size="sm" color={state.phase==='listening'?'#d9483b':colors.accent}/>}
    </View>
    {state.partial.trim()?<Text typography="ui" numberOfLines={2} style={{fontSize:13,lineHeight:18,color:colors.muted,textAlign:'center',paddingHorizontal:8}}>{state.partial.trim()}</Text>:hintCopy?<Text typography="ui" numberOfLines={1} style={{fontSize:12,lineHeight:16,color:colors.muted}}>{hintCopy}</Text>:null}
   </Pressable>
   <View testID="voice-chat-fixed-controls" style={{width:'100%',flexDirection:'row',alignItems:'center',justifyContent:'center',gap:20,paddingTop:4}}>
    <Button variant="ghost" size="icon" accessibilityLabel="Stop voice" accessibilityHint="Stop capture or reading without cancelling backend work." onPress={()=>void session.stop()} style={[iconStyle,{backgroundColor:activePhase?colors.selectedSurface:colors.surface}]}><Square size={18} color={activePhase?colors.accent:colors.muted}/></Button>
    <Button variant="ghost" size="icon" accessibilityLabel="Speech options" disabled={state.phase==='waiting'} accessibilityState={{disabled:state.phase==='waiting'}} onPress={()=>void session.press(true)} style={[iconStyle,{backgroundColor:colors.surface}]}><Settings2 size={18} color={colors.foreground}/></Button>
    <Button variant="ghost" size="icon" accessibilityLabel="Exit Voice Chat" accessibilityHint="Close Voice Chat without cancelling backend work." onPress={()=>session.cancel(true)} style={[iconStyle,{backgroundColor:colors.surface}]}><X size={18} color={colors.foreground}/></Button>
   </View>
  </View>;
 }

 return <View testID="voice-chat-panel" {...panResponder.panHandlers} style={{maxHeight,flexDirection:'row',alignItems:'center',gap:4,paddingHorizontal:8,paddingVertical:6}}>
  {canExpand&&!error&&<Pressable accessibilityRole="button" accessibilityLabel="Expand voice stage" hitSlop={8} onPress={()=>setExpanded(true)} style={{width:32,height:48,alignItems:'center',justifyContent:'center',flexShrink:0}}>
   <ChevronUp size={18} color={colors.muted}/>
  </Pressable>}
  {error?<Pressable disabled={false} accessible accessibilityRole="button" accessibilityLabel="Read full voice error" accessibilityHint="Opens the complete error and recovery steps." hitSlop={8} onPress={()=>Alert.alert('Voice error',error,[{text:'Close'}])} style={{flex:1,minWidth:0,paddingHorizontal:6,maxHeight:metrics.phase}}>
   <Text testID="voice-chat-phase" accessibilityRole="header" accessibilityLabel={`Voice Chat: ${livePhase}`} accessibilityLiveRegion="polite" numberOfLines={2} style={{color:colors.foreground,fontSize:13,lineHeight:18}}>{livePhase}</Text>
  </Pressable>:<Pressable accessible accessibilityRole="button" accessibilityLabel={`Voice Chat: ${livePhase}${state.partial?`\n${state.partial}`:''}`} accessibilityHint={state.provider} accessibilityLiveRegion="polite" disabled={state.phase==='waiting'} onPress={()=>void session.press()} testID="voice-chat-phase" style={{flex:1,minWidth:0,minHeight:48,flexDirection:'row',alignItems:'center',gap:10,paddingHorizontal:4,paddingVertical:4,borderRadius:24}}>
   <View testID="voice-chat-state-icon" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{width:36,height:36,borderRadius:18,borderWidth:state.phase==='listening'?2:0,borderColor:colors.accent,backgroundColor:activePhase?colors.selectedSurface:colors.surface,alignItems:'center',justifyContent:'center',flexShrink:0}}>
    <StatusIcon size={18} color={colors.accent}/>
   </View>
   <View accessible={false} style={{flex:1,minWidth:0,gap:2}}>
    <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
     <Text typography="ui" numberOfLines={1} style={{fontSize:14,lineHeight:18,fontWeight:'600',color:colors.foreground,flexShrink:1}}>{phases[state.phase]}</Text>
     {waveMode!=='idle'&&<VoiceWaveform mode={waveMode} size="sm"/>}
    </View>
    {state.partial.trim()?<Text typography="ui" numberOfLines={1} style={{fontSize:12,lineHeight:16,color:colors.muted}}>{state.partial.trim()}</Text>:compactHint?<Text typography="ui" numberOfLines={1} style={{fontSize:12,lineHeight:16,color:colors.muted}}>{compactHint}</Text>:null}
   </View>
  </Pressable>}
  <View testID="voice-chat-fixed-controls" style={{flexDirection:'row',alignItems:'center',gap:2,flexShrink:0}}>
   <Button variant="ghost" size="icon" accessibilityLabel="Stop voice" accessibilityHint="Stop capture or reading without cancelling backend work." onPress={()=>void session.stop()} style={[iconStyle,activePhase&&{backgroundColor:colors.selectedSurface}]}><Square size={18} color={activePhase?colors.accent:colors.muted}/></Button>
   <Button variant="ghost" size="icon" accessibilityLabel="Speech options" disabled={state.phase==='waiting'} accessibilityState={{disabled:state.phase==='waiting'}} onPress={()=>void session.press(true)} style={iconStyle}><Settings2 size={18} color={colors.muted}/></Button>
   <Button variant="ghost" size="icon" accessibilityLabel="Exit Voice Chat" accessibilityHint="Close Voice Chat without cancelling backend work." onPress={()=>session.cancel(true)} style={[iconStyle,{backgroundColor:colors.surface}]}><X size={18} color={colors.foreground}/></Button>
  </View>
 </View>;
}

/** Recovery is not owned by a virtualized reply cell or even an open voice panel. */
export function SpeechRecoveryControl({maxHeight=180}:{maxHeight?:number}){
 const {colors}=useTheme();
 const state=useSyncExternalStore(subscribeSpeech,speechState,speechState);
 if(state.phase!=='stop-unconfirmed')return null;
 return <View testID="speech-stop-recovery" style={{paddingHorizontal:12,paddingTop:8,maxHeight}}>
  <Text numberOfLines={2} accessibilityLiveRegion="polite" accessibilityLabel="Audio cleanup is unconfirmed. Microphone capture is blocked until cleanup succeeds." style={{color:colors.foreground,fontSize:13,lineHeight:18}}>Audio cleanup unconfirmed — mic paused until Stop succeeds.</Text>
  <Button variant="ghost" accessibilityLabel="Retry stopping playback" onPress={()=>void stopSpeech()} style={{minHeight:48,height:'auto',minWidth:48,paddingHorizontal:12,paddingVertical:8}}><Text style={{color:colors.accent,fontSize:13,lineHeight:18}}>Retry Stop</Text></Button>
 </View>;
}
