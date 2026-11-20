import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Keyboard,Modal,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {Gauge} from 'lucide-react-native';
import {Text} from './app-text';
import {RoundAction} from './section-ui';
import {themed,useTheme,useThemedValue} from '../theme';

type CodexWindow={minutes:number;remaining:number;resetsAt?:number};
const failure={
 missing:'Codex CLI was not found on this workstation. Install it where the Bob backend can run it.',
 'signed-out':'Sign in to Codex CLI on this workstation to see its plan limits.',
 'not-subscription':'This Codex CLI login does not report ChatGPT subscription limits.',
 busy:'Wait a moment before checking the limits again.',
 unavailable:'Could not read limits from Codex CLI on this workstation.',
} as const;
type ViewState={status:'loading'}|{status:keyof typeof failure}|{status:'ok';windows:CodexWindow[]};
function readView(value:unknown):ViewState{
 if(!value||typeof value!=='object')return {status:'unavailable'};
 const {status,windows}=value as {status?:unknown;windows?:unknown};
 if(status==='ok'&&Array.isArray(windows)){
  const checked=windows.slice(0,2).filter((w):w is CodexWindow=>!!w&&Number.isSafeInteger(w.minutes)&&w.minutes>0&&typeof w.remaining==='number'&&Number.isFinite(w.remaining)&&w.remaining>=0&&w.remaining<=100);
  if(checked.length)return {status:'ok',windows:checked};
 }
 return {status:typeof status==='string'&&Object.hasOwn(failure,status)?status as keyof typeof failure:'unavailable'};
}
function windowLabel(minutes:number){
 if(minutes===10080)return 'Weekly';
 if(minutes%1440===0)return `${minutes/1440}-day`;
 if(minutes%60===0)return `${minutes/60}-hour`;
 return `${minutes}-minute`;
}
function resetLabel(seconds:unknown){
 if(typeof seconds!=='number'||!Number.isSafeInteger(seconds)||seconds<=0||seconds>8.64e12)return undefined;
 return new Date(seconds*1000).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
}

// The caller keys this control by workstation/endpoint and mounts it only on
// the visible Sessions list. No background read or cross-account cache.
export function CodexLimitsButton({workstation,request}:{workstation?:string;request:(signal:AbortSignal)=>Promise<unknown>}){
 const s=useThemedValue(styles),{colors}=useTheme();
 const [view,setView]=useState<ViewState>();
 const current=useRef<AbortController|undefined>(undefined);
 useEffect(()=>()=>current.current?.abort(),[]);
 const close=()=>{current.current?.abort();current.current=undefined;setView(undefined);};
 const load=()=>{
  Keyboard.dismiss();current.current?.abort();
  const controller=new AbortController();current.current=controller;setView({status:'loading'});
  const timeout=setTimeout(()=>{if(!controller.signal.aborted){controller.abort();setView({status:'unavailable'});}},15_000);
  controller.signal.addEventListener('abort',()=>clearTimeout(timeout),{once:true});
  void Promise.resolve().then(()=>controller.signal.aborted?undefined:request(controller.signal)).then(value=>{
   if(!controller.signal.aborted)setView(readView(value));
  },()=>{if(!controller.signal.aborted)setView({status:'unavailable'});}).finally(()=>clearTimeout(timeout));
 };
 return <>
  <RoundAction label="Codex usage limits" icon={Gauge} onPress={load}/>
  {!!view&&<Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
   <SafeAreaView style={s.overlay}>
    <Pressable accessibilityRole="button" accessibilityLabel="Dismiss Codex limits" style={StyleSheet.absoluteFill} onPress={close}/>
    <View style={s.sheet} accessibilityViewIsModal onAccessibilityEscape={close}>
     <ScrollView contentContainerStyle={s.content}>
      <Text typography="ui" accessibilityRole="header" style={s.heading}>Codex usage limits</Text>
      <Text typography="ui" style={s.caption}>{workstation?`Codex CLI account · ${workstation}`:'Codex CLI account on this workstation'}</Text>
      {view.status==='loading'?<ActivityIndicator accessibilityLabel="Loading Codex limits" color={colors.accent}/>:view.status==='ok'?
       view.windows.map((w,i)=>{const reset=resetLabel(w.resetsAt),remaining=Math.round(w.remaining*10)/10;return <View style={s.window} key={`${w.minutes}-${i}`}>
        <View style={s.windowHeading}><Text typography="ui" style={s.label}>{windowLabel(w.minutes)}</Text><Text typography="ui" style={s.label}>{remaining}% left</Text></View>
        <View accessible={false} style={s.track}><View style={[s.fill,{width:`${w.remaining}%`}]} /></View>
        {reset&&<Text typography="ui" style={s.caption}>Resets {reset}</Text>}
       </View>;}):<Text typography="ui" accessibilityLiveRegion="polite" style={s.label}>{failure[view.status]}</Text>}
      <View style={s.actions}>
       {view.status!=='loading'&&view.status!=='ok'&&<Pressable accessibilityRole="button" accessibilityLabel="Retry Codex limits" onPress={load} style={s.action}><Text typography="ui" style={s.label}>Retry Codex limits</Text></Pressable>}
       <Pressable accessibilityRole="button" accessibilityLabel="Close Codex limits" onPress={close} style={s.action}><Text typography="ui" style={s.label}>Close</Text></Pressable>
      </View>
     </ScrollView>
    </View>
   </SafeAreaView>
  </Modal>}
 </>;
}

const styles=themed(({colors})=>StyleSheet.create({
 overlay:{flex:1,justifyContent:'flex-end',backgroundColor:'#00000055'},sheet:{maxHeight:'92%',flexShrink:1,backgroundColor:colors.background,borderTopLeftRadius:20,borderTopRightRadius:20},content:{padding:20,gap:10},heading:{fontSize:22,fontWeight:'600',color:colors.foreground},caption:{fontSize:14,color:colors.muted},window:{paddingVertical:6,gap:6},windowHeading:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',columnGap:16},label:{fontSize:16,color:colors.foreground},track:{height:6,borderRadius:3,backgroundColor:colors.border,overflow:'hidden'},fill:{height:'100%',borderRadius:3,backgroundColor:colors.accent},actions:{flexDirection:'row',flexWrap:'wrap',justifyContent:'flex-end',gap:8},action:{minHeight:48,justifyContent:'center',paddingHorizontal:12},
}));
