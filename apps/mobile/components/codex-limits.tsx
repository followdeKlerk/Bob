import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Keyboard,Modal,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg,{Circle} from 'react-native-svg';
import {menuButtonChrome} from '../menu-button-style';
import {Text} from './app-text';
import {QuotaProviderIcon} from './quota-provider-icon';
import {themed,useTheme,useThemedValue} from '../theme';

type CodexWindow={minutes:number;remaining:number;resetsAt?:number};
const failure={
 missing:'Codex CLI was not found on this workstation. Install it where the Bob backend can run it.',
 'signed-out':'Sign in to Codex CLI on this workstation to see its plan limits.',
 'not-subscription':'This Codex CLI login does not report ChatGPT subscription limits.',
 busy:'Wait a moment before checking the limits again.',
 unavailable:'Could not read limits from Codex CLI on this workstation.',
} as const;
type Result={status:keyof typeof failure}|{status:'ok';windows:CodexWindow[]};
type Snapshot={checkedAt:number;windows:CodexWindow[]};
const refreshAfter=60_000,minimumRetryGap=4000;
const percent=(value:number)=>Math.round(value*10)/10;
export const codexCacheKey=(scope:string)=>'codex-limits:v1:'+encodeURIComponent(scope);
function readView(value:unknown):Result{
 if(!value||typeof value!=='object')return {status:'unavailable'};
 const {status,windows}=value as {status?:unknown;windows?:unknown};
 if(status==='ok'&&Array.isArray(windows)){
  const checked=windows.slice(0,2).flatMap((w):CodexWindow[]=>{
   if(!w||!Number.isSafeInteger(w.minutes)||w.minutes<=0||typeof w.remaining!=='number'||!Number.isFinite(w.remaining)||w.remaining<0||w.remaining>100)return [];
   return [{minutes:w.minutes,remaining:w.remaining,...(typeof w.resetsAt==='number'&&Number.isSafeInteger(w.resetsAt)&&w.resetsAt>0&&w.resetsAt<=8.64e12?{resetsAt:w.resetsAt}:{})}];
  });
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

function QuotaRings({windows,track,green,iconColor}:{windows?:CodexWindow[];track:string;green:string;iconColor:string}){
 return <Svg width={38} height={38} viewBox="0 0 40 40" accessible={false}>
  {[[10080,16],[300,11]].map(([minutes,r])=>{
   const value=windows?.find(w=>w.minutes===minutes)?.remaining,perimeter=2*Math.PI*r;
   return <React.Fragment key={minutes}>
    <Circle cx={20} cy={20} r={r} stroke={track} strokeOpacity={0.4} strokeWidth={2.8} fill="none"/>
    {value!==undefined&&value>0&&<Circle testID={`codex-ring-${minutes}`} cx={20} cy={20} r={r} stroke={green} strokeWidth={2.8} fill="none" strokeLinecap="round" strokeDasharray={[perimeter,perimeter]} strokeDashoffset={perimeter*(1-value/100)} rotation={-90} originX={20} originY={20}/>}
   </React.Fragment>;
  })}
  <QuotaProviderIcon provider="openai" color={iconColor}/>
 </Svg>;
}

// This instance is keyed by workstation/endpoint and unmounts outside Sessions.
// Persist only sanitized last-known windows, never credentials or account identity.
export function CodexLimitsButton({scope,workstation,request}:{scope:string;workstation?:string;request:(signal:AbortSignal)=>Promise<unknown>}){
 const s=useThemedValue(styles),{colors,scheme}=useTheme(),key=codexCacheKey(scope);
 const [open,setOpen]=useState(false),[snapshot,setSnapshot]=useState<Snapshot>(),[error,setError]=useState<keyof typeof failure>();
 const last=useRef<Snapshot|undefined>(undefined),current=useRef<AbortController|undefined>(undefined),reader=useRef(request),hydrated=useRef(false),lastAttempt=useRef(-Infinity);
 reader.current=request;
 const remember=useCallback((next:Snapshot|undefined)=>{last.current=next;setSnapshot(next);},[]);
 const refresh=useCallback((force=false)=>{
  const now=Date.now();
  if(!hydrated.current||current.current||(!force&&(now-lastAttempt.current<minimumRetryGap||(last.current&&now-last.current.checkedAt<refreshAfter))))return;
  lastAttempt.current=now;
  const controller=new AbortController();current.current=controller;setError(undefined);
  const timeout=setTimeout(()=>{
   if(!controller.signal.aborted){controller.abort();current.current=undefined;setError('unavailable');}
  },15_000);
  controller.signal.addEventListener('abort',()=>clearTimeout(timeout),{once:true});
  void Promise.resolve().then(()=>controller.signal.aborted?undefined:reader.current(controller.signal)).then(value=>{
   if(controller.signal.aborted)return;
   const result=readView(value);
   if(result.status==='ok'){
    const next={checkedAt:Date.now(),windows:result.windows};remember(next);
    void AsyncStorage.setItem(key,JSON.stringify(next)).catch(()=>{});
   }else{
    if(result.status==='signed-out'||result.status==='not-subscription'||result.status==='missing'){
     remember(undefined);void AsyncStorage.removeItem(key).catch(()=>{});
    }
    setError(result.status);
   }
  },()=>{if(!controller.signal.aborted)setError('unavailable');}).finally(()=>{
   clearTimeout(timeout);if(current.current===controller)current.current=undefined;
  });
 },[key,remember]);
 useEffect(()=>{
  let active=true;hydrated.current=false;
  void AsyncStorage.getItem(key).then(raw=>{
   if(!active||!raw)return;
   try{
    const saved=JSON.parse(raw),stamp=saved?.checkedAt,result=readView({status:'ok',windows:saved?.windows});
    if(Number.isSafeInteger(stamp)&&stamp>0&&stamp<=Date.now()&&result.status==='ok')remember({checkedAt:stamp,windows:result.windows});
   }catch{/* Ignore malformed cache. */}
  },()=>{}).finally(()=>{if(active){hydrated.current=true;refresh();}});
  return()=>{active=false;hydrated.current=false;current.current?.abort();current.current=undefined;};
 },[key,refresh,remember]);
 const show=()=>{Keyboard.dismiss();setOpen(true);refresh();};
 const close=()=>setOpen(false);
 const ringSummary=[300,10080].map(minutes=>snapshot?.windows.find(w=>w.minutes===minutes)).filter((w):w is CodexWindow=>!!w)
  .map(w=>`${windowLabel(w.minutes)} ${percent(w.remaining)}% left`).join(', ');
 const green=scheme==='dark'?'#67d894':'#19804a';
 return <>
  <Pressable accessibilityRole="button" accessibilityLabel="Codex usage limits" accessibilityState={{expanded:open}} accessibilityValue={{text:ringSummary||'No quota reading yet'}} onPress={show} style={s.ringButton}>
   <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><QuotaRings windows={snapshot?.windows} track={colors.muted} green={green} iconColor={colors.foreground}/></View>
  </Pressable>
  {open&&<Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
   <SafeAreaView style={s.overlay}>
    <Pressable accessibilityRole="button" accessibilityLabel="Dismiss Codex limits" style={StyleSheet.absoluteFill} onPress={close}/>
    <View style={s.sheet} accessibilityViewIsModal onAccessibilityEscape={close}>
     <ScrollView contentContainerStyle={s.content}>
      <Text typography="ui" accessibilityRole="header" style={s.heading}>Codex usage limits</Text>
      <Text typography="ui" style={s.caption}>{workstation?`Codex CLI account · ${workstation}`:'Codex CLI account on this workstation'}</Text>
      {snapshot?<>
       {snapshot.windows.map((w,i)=>{const reset=resetLabel(w.resetsAt);return <View style={s.window} key={`${w.minutes}-${i}`}>
        <View style={s.windowHeading}><Text typography="ui" style={s.label}>{windowLabel(w.minutes)}</Text><Text typography="ui" style={s.label}>{percent(w.remaining)}% left</Text></View>
        <View accessible={false} style={s.track}><View style={[s.fill,{width:`${w.remaining}%`,backgroundColor:green}]} /></View>
        {reset&&<Text typography="ui" style={s.caption}>Resets {reset}</Text>}
       </View>;})}
       <Text typography="ui" style={s.caption}>Last checked {new Date(snapshot.checkedAt).toLocaleString()}</Text>
      </>:!error&&<ActivityIndicator accessibilityLabel="Loading Codex limits" color={colors.accent}/>}
      {error&&<Text typography="ui" accessibilityLiveRegion="polite" style={s.label}>{failure[error]}</Text>}
      <View style={s.actions}>
       {error&&<Pressable accessibilityRole="button" accessibilityLabel="Retry Codex limits" onPress={()=>refresh(true)} style={s.action}><Text typography="ui" style={s.label}>Retry Codex limits</Text></Pressable>}
       <Pressable accessibilityRole="button" accessibilityLabel="Close Codex limits" onPress={close} style={s.action}><Text typography="ui" style={s.label}>Close</Text></Pressable>
      </View>
     </ScrollView>
    </View>
   </SafeAreaView>
  </Modal>}
 </>;
}

const styles=themed(({colors,shadows})=>StyleSheet.create({
 ringButton:menuButtonChrome({colors,shadows}).circle,
 overlay:{flex:1,justifyContent:'flex-end',backgroundColor:'#00000055'},sheet:{maxHeight:'92%',flexShrink:1,backgroundColor:colors.background,borderTopLeftRadius:20,borderTopRightRadius:20},content:{padding:20,gap:10},heading:{fontSize:22,fontWeight:'600',color:colors.foreground},caption:{fontSize:14,color:colors.muted},window:{paddingVertical:6,gap:6},windowHeading:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',columnGap:16},label:{fontSize:16,color:colors.foreground},track:{height:6,borderRadius:3,backgroundColor:colors.border,overflow:'hidden'},fill:{height:'100%',borderRadius:3,backgroundColor:colors.accent},actions:{flexDirection:'row',flexWrap:'wrap',justifyContent:'flex-end',gap:8},action:{minHeight:48,justifyContent:'center',paddingHorizontal:12},
}));
