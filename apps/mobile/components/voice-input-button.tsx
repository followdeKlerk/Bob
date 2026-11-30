import {useModalTransition} from './modal-transition';
import {useOverlayHost} from './overlay-host';
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Animated,AppState,Modal,ScrollView,StyleSheet,View,useWindowDimensions} from 'react-native';
import {Check,Mic,Square,X} from 'lucide-react-native';
import {Button} from './ui/button';
import {TouchTarget} from './touch-target';
import {useTheme} from '../theme';
import {Text} from './app-text';
import {connectVoiceInput,VoiceInputSession,type VoicePhase} from '../voice-input';
import {useSpeechOptions} from './speech-options';
import {VoiceWaveform} from './voice-waveform';

export type DictationLiveState={phase:VoicePhase;partial:string;cancel:()=>void;finish:()=>void};
const formatElapsed=(seconds:number)=>`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;

export function DictationLiveBar({state}:{state?:DictationLiveState}){
 const {colors}=useTheme();
 const [elapsed,setElapsed]=useState(0);
 const pulse=useRef(new Animated.Value(1)).current;
 const active=!!state&&state.phase!=='idle'&&state.phase!=='external';
 const listening=state?.phase==='listening';

 useEffect(()=>{
  if(!listening){setElapsed(0);return;}
  setElapsed(0);
  const start=Date.now();
  const id=setInterval(()=>setElapsed(Math.floor((Date.now()-start)/1000)),500);
  return()=>clearInterval(id);
 },[listening]);

 useEffect(()=>{
  if(!listening){pulse.setValue(1);return;}
  const anim=Animated.loop(Animated.sequence([
   Animated.timing(pulse,{toValue:0.35,duration:550,useNativeDriver:true}),
   Animated.timing(pulse,{toValue:1,duration:550,useNativeDriver:true}),
  ]));
  anim.start();
  return()=>anim.stop();
 },[listening,pulse]);

 if(!active||!state)return null;
 const statusCopy=state.partial.trim()
  ?state.partial.trim()
  :listening
   ?'Listening…'
   :state.phase==='finishing'
    ?'Transcribing…'
    :'Starting microphone…';

 return <View testID="dictation-live-bar" style={{flexDirection:'row',alignItems:'center',gap:10,paddingHorizontal:12,paddingTop:10,paddingBottom:6,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border}}>
  <View style={{flexDirection:'row',alignItems:'center',gap:8,flexShrink:0}}>
   {listening&&<Animated.View accessible={false} style={{width:8,height:8,borderRadius:4,backgroundColor:'#d9483b',opacity:pulse}}/>}
   <VoiceWaveform mode={listening?'listening':'thinking'} size="sm"/>
   {listening&&<Text typography="ui" style={{fontSize:12,lineHeight:16,fontVariant:['tabular-nums'],color:colors.muted}}>{formatElapsed(elapsed)}</Text>}
  </View>
  <Text typography="ui" numberOfLines={1} accessibilityLiveRegion="polite" style={{flex:1,minWidth:0,fontSize:13,lineHeight:18,color:state.partial.trim()?colors.foreground:colors.muted}}>{statusCopy}</Text>
  <View style={{flexDirection:'row',alignItems:'center',gap:6,flexShrink:0}}>
   <TouchTarget accessibilityRole="button" accessibilityLabel="Cancel voice dictation" onPress={state.cancel} style={{width:34,height:34,minWidth:34,minHeight:34,borderRadius:17,backgroundColor:colors.surface,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,alignItems:'center',justifyContent:'center'}}>
    <X size={16} color={colors.muted}/>
   </TouchTarget>
   {listening&&<TouchTarget accessibilityRole="button" accessibilityLabel="Insert voice dictation" onPress={state.finish} style={{width:34,height:34,minWidth:34,minHeight:34,borderRadius:17,backgroundColor:colors.accent,alignItems:'center',justifyContent:'center'}}>
    <Check size={16} strokeWidth={2.4} color={colors.background}/>
   </TouchTarget>}
  </View>
 </View>;
}

type Props={disabled:boolean;active:boolean;scope:string;onTranscript:(text:string)=>void;onError?:(message:string)=>void;onBegin?:()=>void;onExternalChange?:(external:boolean)=>void;onStateChange?:(state:DictationLiveState)=>void};
export function VoiceInputButton({disabled,active,scope,onTranscript,onError,onBegin,onExternalChange,onStateChange}:Props){
 const {colors}=useTheme();

 const [phase,setPhase]=useState<VoicePhase>('idle');
 const [failure,setFailure]=useState<{scope:string;message:string}|null>(null);
 const recovery=useRef<typeof failure>(null);
 const live=useRef({scope,active,disabled});live.current={scope,active,disabled};
 const close=()=>{recovery.current=null;setFailure(null);};
 const callbacks=useRef({onTranscript,onError,onExternalChange,onBegin,onStateChange});
 callbacks.current={onTranscript,onError,onExternalChange,onBegin,onStateChange};
 const stateRef=useRef<{phase:VoicePhase;partial:string}>({phase:'idle',partial:''});
 const session=useRef<VoiceInputSession|null>(null);
 const emitState=(nextPhase:VoicePhase,nextPartial:string)=>{
  if(nextPhase===stateRef.current.phase&&nextPartial===stateRef.current.partial)return;
  stateRef.current={phase:nextPhase,partial:nextPartial};
  const v=session.current;
  callbacks.current.onStateChange?.({phase:nextPhase,partial:nextPartial,cancel:()=>v?.cancel(),finish:()=>{if(v)void v.press();}});
 };
 if(!session.current)session.current=new VoiceInputSession(nextPhase=>{
  setPhase(nextPhase);
  emitState(nextPhase,nextPhase==='idle'?'':stateRef.current.partial);
 },text=>callbacks.current.onTranscript(text),message=>{
  callbacks.current.onError?.(message);
  const current=live.current;
  if(current.active&&!current.disabled&&AppState.currentState==='active'){
   const entry={scope:current.scope,message};recovery.current=entry;setFailure(entry);
  }
 },undefined,details=>{
  callbacks.current.onExternalChange?.(details.external);
  emitState(stateRef.current.phase,details.partial);
 });
 const voice=session.current;
 const options=useSpeechOptions(voice);
 useLayoutEffect(()=>connectVoiceInput(voice),[voice]);
 useLayoutEffect(()=>{const app=AppState.addEventListener('change',value=>{if(value!=='active')close();});return()=>app.remove();},[]);
 useLayoutEffect(()=>{if(failure&&(failure.scope!==scope||!active||disabled))close();voice.configure(scope,active&&!disabled);},[voice,scope,active,disabled,failure]);
 const listening=phase==='listening';
 const label=listening?'Finish dictation':phase==='preparing'?'Cancel dictation setup':phase==='finishing'?'Cancel dictation':'Dictate message';
 const Icon=listening?Square:phase==='idle'?Mic:X;
 const {height}=useWindowDimensions();
 const shown=failure?.scope===scope&&active&&!disabled?failure:null;
 const lastShown=useRef<typeof shown>(null);if(shown)lastShown.current=shown;
 const transition=useModalTransition(!!shown,active&&!disabled);
 const overlay=<View pointerEvents={shown?'auto':'none'} style={{flex:1,justifyContent:'center',paddingHorizontal:16}}><Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:'rgba(0,0,0,0.7)'},transition.backdrop]}/>
   <Animated.View testID="dictation-recovery" style={[{backgroundColor:colors.background,borderWidth:1,borderColor:colors.border,borderRadius:16,maxHeight:Math.max(0,height-48),padding:16,gap:12},transition.panel]}>
    <Text accessibilityRole="header" style={{color:colors.foreground,fontSize:20}}>Dictation needs attention</Text>
    <ScrollView style={{flexShrink:1,minHeight:0}}><Text style={{color:colors.foreground,fontSize:16,lineHeight:24}}>{lastShown.current?.message}</Text></ScrollView>
    <View style={{flexDirection:'row',gap:8}}>
     <Button variant="outline" accessibilityLabel="Close dictation recovery" onPress={close} style={{flex:1,minHeight:48,minWidth:48,height:'auto',paddingLeft:8,paddingRight:8,paddingTop:8,paddingBottom:8,borderColor:colors.border}}><Text style={{color:colors.foreground}}>Close</Text></Button>
     <Button variant="outline" accessibilityLabel="Open speech options from dictation recovery" onPress={()=>{if(!shown||recovery.current!==shown||live.current.scope!==shown.scope||!live.current.active||live.current.disabled||AppState.currentState!=='active')return;close();callbacks.current.onBegin?.();void voice.press(true);}} style={{flex:1,minHeight:48,minWidth:48,height:'auto',paddingLeft:8,paddingRight:8,paddingTop:8,paddingBottom:8,borderColor:colors.border}}><Text style={{color:colors.foreground}}>Speech options</Text></Button>
    </View>
   </Animated.View>
  </View>
 ;
 const hosted=useOverlayHost(!!shown,transition.mounted,overlay,()=>{if(shown)close();});
 return <>{options}{!hosted&&<Modal visible={!!shown} transparent animationType="none" onRequestClose={close} accessibilityViewIsModal>{overlay}</Modal>}<Button variant="ghost" size="icon" disabled={disabled||!active} accessibilityLabel={label}
  accessibilityHint={listening?'Microphone on. Tap to finish, or hold to cancel without inserting text.':phase==='idle'?'Speak one utterance into the draft. Nothing is sent.':'Tap to cancel without inserting text.'}
  accessibilityState={{disabled:disabled||!active,selected:phase!=='idle'}}
  onPress={()=>{close();if(phase==='idle')onBegin?.();void voice.press();}} onLongPress={()=>{close();voice.cancel();}}
  style={{width:48,height:48,padding:0,flexShrink:0,borderRadius:24,borderWidth:phase==='idle'?0:2,borderColor:colors.accent,backgroundColor:phase==='idle'?'transparent':colors.selectedSurface,opacity:disabled||!active?0.4:1}}>
  <Icon size={20} strokeWidth={1.8} color={phase==='idle'?colors.muted:colors.accent}/>
 </Button></>;
}
