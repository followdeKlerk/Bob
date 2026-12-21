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
 missing:{cause:'Codex CLI was not found on this workstation.',next:'Install it where the Bob backend can run it, then retry.'},
 'signed-out':{cause:'Codex CLI is signed out on this workstation.',next:'Sign in to Codex CLI on this workstation, then retry.'},
 'not-subscription':{cause:'This Codex CLI login does not report ChatGPT subscription limits.',next:'Use a ChatGPT subscription login on this workstation to see plan limits.'},
 busy:{cause:'Codex CLI is busy right now.',next:'Wait a moment, then retry checking limits.'},
 timeout:{cause:'Checking Codex limits timed out.',next:'Check that this workstation is reachable, then retry.'},
 unavailable:{cause:'Could not read limits from Codex CLI on this workstation.',next:'Check the workstation connection or Codex CLI, then retry.'},
} as const;
type FailureKind=keyof typeof failure;
type Result={status:FailureKind}|{status:'ok';windows:CodexWindow[]};
type Snapshot={checkedAt:number;windows:CodexWindow[]};
type Props={scope:string;workstation?:string;autoHideMissing?:boolean;request:(signal:AbortSignal)=>Promise<unknown>};
const refreshAfter=20_000,minimumRetryGap=2500;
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
 return {status:typeof status==='string'&&status!=='timeout'&&Object.hasOwn(failure,status)?status as FailureKind:'unavailable'};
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

// Key internally as well as at the call site: a workstation switch never shows another's reading.
// Persist only sanitized last-known windows, never credentials or account identity.
export function CodexLimitsButton(props:Props){return <CodexLimitsInstance key={props.scope} {...props}/>;}
function CodexLimitsInstance({scope,workstation,autoHideMissing=false,request}:Props){
 const s=useThemedValue(styles),{colors,scheme}=useTheme(),key=codexCacheKey(scope);
 const [open,setOpen]=useState(false),[snapshot,setSnapshot]=useState<Snapshot>(),[source,setSource]=useState<'session'|'cached'>('cached'),[error,setError]=useState<FailureKind>(),[loading,setLoading]=useState(false);
 const last=useRef<Snapshot|undefined>(undefined),current=useRef<AbortController|undefined>(undefined),reader=useRef(request),hydrated=useRef(false),lastAttempt=useRef(-Infinity);
 reader.current=request;
 const remember=useCallback((next:Snapshot|undefined,origin:'session'|'cached'='cached')=>{last.current=next;setSnapshot(next);if(next)setSource(origin);},[]);
 const refresh=useCallback((force=false)=>{
  const now=Date.now();
  if(!hydrated.current||current.current||(!force&&(now-lastAttempt.current<minimumRetryGap||(last.current&&now-last.current.checkedAt<refreshAfter))))return;
  lastAttempt.current=now;
  const controller=new AbortController();current.current=controller;setLoading(true);setError(undefined);
  const timeout=setTimeout(()=>{
   if(!controller.signal.aborted){controller.abort();if(current.current===controller){current.current=undefined;setLoading(false);setError('timeout');}}
  },15_000);
  controller.signal.addEventListener('abort',()=>clearTimeout(timeout),{once:true});
  void Promise.resolve().then(()=>controller.signal.aborted?undefined:reader.current(controller.signal)).then(value=>{
   if(controller.signal.aborted)return;
   const result=readView(value);
   if(result.status==='ok'){
    const next={checkedAt:Date.now(),windows:result.windows};remember(next,'session');
    void AsyncStorage.setItem(key,JSON.stringify(next)).catch(()=>{});
   }else{
    if(result.status==='signed-out'||result.status==='not-subscription'||result.status==='missing'){
     remember(undefined);void AsyncStorage.removeItem(key).catch(()=>{});
    }
    setError(result.status);
   }
  },()=>{if(!controller.signal.aborted)setError('unavailable');}).finally(()=>{
   clearTimeout(timeout);if(current.current===controller){current.current=undefined;setLoading(false);}
  });
 },[key,remember]);
 useEffect(()=>{
  let active=true;hydrated.current=false;
  void AsyncStorage.getItem(key).then(raw=>{
   if(!active||!raw)return;
   try{
    const saved=JSON.parse(raw),stamp=saved?.checkedAt,result=readView({status:'ok',windows:saved?.windows});
    if(Number.isSafeInteger(stamp)&&stamp>0&&stamp<=Date.now()&&result.status==='ok')remember({checkedAt:stamp,windows:result.windows},'cached');
   }catch{/* Ignore malformed cache. */}
  },()=>{}).finally(()=>{if(active){hydrated.current=true;refresh();}});
  return()=>{active=false;hydrated.current=false;current.current?.abort();current.current=undefined;};
 },[key,refresh,remember]);
 const show=()=>{Keyboard.dismiss();setOpen(true);refresh();};
 const close=()=>setOpen(false);
 const stale=!!snapshot&&!!error;
 const ringSummary=[300,10080].map(minutes=>snapshot?.windows.find(w=>w.minutes===minutes)).filter((w):w is CodexWindow=>!!w)
  .map(w=>`${windowLabel(w.minutes)} ${percent(w.remaining)}% left`).join(', ');
 const accessibilitySummary=ringSummary?(stale?`${ringSummary} (stale)`:ringSummary):'No quota reading yet';
 const checkedText=snapshot?new Date(snapshot.checkedAt).toLocaleString():undefined;
 const checkedOrigin=source==='session'?'This session':'Saved from earlier session';
 const green=scheme==='dark'?'#67d894':'#19804a';
 if(autoHideMissing&&error==='missing'&&!snapshot&&!open)return null;
 return <>
  <Pressable accessibilityRole="button" accessibilityLabel="Codex usage limits" accessibilityState={{expanded:open}} accessibilityValue={{text:accessibilitySummary}} onPress={show} style={s.ringButton}>
   <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><QuotaRings windows={snapshot?.windows} track={colors.muted} green={green} iconColor={colors.foreground}/></View>
  </Pressable>
  {open&&<Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
   <SafeAreaView style={s.overlay}>
    <Pressable accessibilityRole="button" accessibilityLabel="Dismiss Codex limits" style={StyleSheet.absoluteFill} onPress={close}/>
    <View style={s.sheet} accessibilityViewIsModal onAccessibilityEscape={close}>
     <ScrollView contentContainerStyle={s.content}>
      <Text typography="ui" accessibilityRole="header" style={s.heading}>Codex usage limits</Text>
      <Text typography="ui" style={s.caption}>{workstation?`Codex CLI account · ${workstation}`:'Codex CLI account on this workstation'}</Text>
      <View style={s.legend}>
       <Text typography="ui" style={s.caption}>Subscription quota remaining — separate from conversation context window.</Text>
       <Text typography="ui" style={s.caption}>Outer ring: Weekly · Inner ring: 5-hour</Text>
      </View>
      {stale&&<View testID="codex-stale-notice" style={s.notice}><Text typography="ui" style={s.noticeTitle}>Stale reading · Showing last successful refresh for this workstation</Text></View>}
      {snapshot?<>
       {snapshot.windows.map((w,i)=>{const reset=resetLabel(w.resetsAt);return <View style={s.window} key={`${w.minutes}-${i}`}>
        <View style={s.windowHeading}><Text typography="ui" style={s.label}>{windowLabel(w.minutes)}</Text><Text typography="ui" style={s.label}>{percent(w.remaining)}% left</Text></View>
        <View accessible={false} style={s.track}><View style={[s.fill,{width:`${w.remaining}%`,backgroundColor:green}]} /></View>
        {reset&&<Text typography="ui" style={s.caption}>Resets {reset}</Text>}
       </View>;})}
       <Text typography="ui" testID="codex-last-checked" style={s.caption}>{stale?`Last checked ${checkedText} · Stale (${checkedOrigin.toLowerCase()})`:`Last checked ${checkedText} · ${checkedOrigin}`}</Text>
       {loading&&<Text typography="ui" style={s.caption}>Refreshing…</Text>}
      </>:!error&&<ActivityIndicator accessibilityLabel="Loading Codex limits" color={colors.accent}/>}
      {error&&<View testID="codex-error-notice" accessibilityLiveRegion="polite" style={s.notice}><Text typography="ui" style={s.label}>{failure[error].cause}</Text><Text typography="ui" style={s.caption}>{failure[error].next}</Text></View>}
      <View style={s.actions}>
       {error?<Pressable accessibilityRole="button" accessibilityLabel="Retry Codex limits" disabled={loading} accessibilityState={{disabled:loading}} onPress={()=>refresh(true)} style={s.action}><Text typography="ui" style={s.label}>Retry Codex limits</Text></Pressable>:<Pressable accessibilityRole="button" accessibilityLabel="Refresh Codex limits" disabled={loading} accessibilityState={{disabled:loading}} onPress={()=>refresh(true)} style={s.action}><Text typography="ui" style={s.label}>Refresh</Text></Pressable>}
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
 overlay:{flex:1,justifyContent:'flex-end',backgroundColor:'#00000055'},sheet:{maxHeight:'92%',flexShrink:1,backgroundColor:colors.background,borderTopLeftRadius:16,borderTopRightRadius:16},content:{padding:16,gap:10},heading:{fontSize:20,fontWeight:'600',color:colors.foreground},caption:{fontSize:13,color:colors.muted},legend:{gap:4},notice:{gap:4,paddingHorizontal:12,paddingVertical:10,borderRadius:10,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.subtle,backgroundColor:colors.panel},noticeTitle:{fontSize:13,fontWeight:'600',color:colors.foreground},window:{paddingVertical:6,gap:6},windowHeading:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',columnGap:16},label:{fontSize:15,color:colors.foreground},track:{height:6,borderRadius:3,backgroundColor:colors.border,overflow:'hidden'},fill:{height:'100%',borderRadius:3,backgroundColor:colors.accent},actions:{flexDirection:'row',flexWrap:'wrap',justifyContent:'flex-end',gap:8},action:{minHeight:48,justifyContent:'center',paddingHorizontal:12},
}));
