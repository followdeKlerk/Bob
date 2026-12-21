import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Keyboard,Modal,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg,{Circle} from 'react-native-svg';
import {Text} from './app-text';
import {QuotaProviderIcon} from './quota-provider-icon';
import {menuButtonChrome} from '../menu-button-style';
import {themed,useTheme,useThemedValue} from '../theme';

type Bucket={id:string;name:string;window:'weekly'|'5h';remaining:number;resetsAt?:string};
type Group={name:string;buckets:Bucket[]};
type Snapshot={checkedAt:number;groups:Group[]};
type Props={scope:string;workstation?:string;autoHideMissing?:boolean;request:(signal:AbortSignal)=>Promise<unknown>};
const cache=new Map<string,Snapshot>();
const agyCacheKey=(scope:string)=>'agy-usage:v1:'+encodeURIComponent(scope);
const AGY_REFRESH_MS=20_000,AGY_MIN_GAP_MS=2500;
const percent=(value:number)=>Math.round(value*10)/10;
const windowLabel=(window:Bucket['window'])=>window==='5h'?'5-hour':'Weekly';
const resetLabel=(iso:string)=>new Date(iso).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const messages={
 missing:{cause:'AGY CLI was not found on this workstation.',next:'Install or expose AGY CLI where the Bob backend runs, then tap Refresh.'},
 busy:{cause:'AGY CLI is busy right now.',next:'Wait a few seconds, then tap Refresh to check again.'},
 timeout:{cause:'Checking AGY limits timed out.',next:'Check that this workstation is reachable, then tap Refresh.'},
 unavailable:{cause:'Could not read AGY limits from this workstation.',next:'Check the workstation connection or AGY CLI output, then tap Refresh.'},
} as const;
type ErrorKind=keyof typeof messages;
export function readAgyView(value:unknown):Group[]|undefined{
 if(!value||typeof value!=='object')return;
 const {status,groups}=value as {status?:unknown;groups?:unknown};
 if(status!=='ok'||!Array.isArray(groups)||!groups.length||groups.length>16)return;
 const text=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=100&&!/[\x00-\x1f\x7f]/.test(v);
 const validReset=(b:Bucket)=>b.resetsAt===undefined?b.remaining===100:typeof b.resetsAt==='string'&&Number.isFinite(Date.parse(b.resetsAt));
 if(!groups.every(g=>g&&text(g.name)&&Array.isArray(g.buckets)&&g.buckets.length>0&&g.buckets.length<=16&&g.buckets.every((b:Bucket)=>b&&text(b.id)&&text(b.name)&&(b.window==='weekly'||b.window==='5h')&&typeof b.remaining==='number'&&Number.isFinite(b.remaining)&&b.remaining>=0&&b.remaining<=100&&validReset(b))))return;
 return groups.map(g=>({name:g.name,buckets:g.buckets.map((b:Bucket)=>({id:b.id,name:b.name,window:b.window,remaining:b.remaining,...(b.resetsAt===undefined?{}:{resetsAt:b.resetsAt})}))}));
}
// Key internally as well as at the call site: a workstation switch never shows another's reading.
export function AgyUsageButton(props:Props){return <AgyUsageInstance key={props.scope} {...props}/>;}
function AgyUsageInstance({scope,workstation,autoHideMissing=false,request}:Props){
 const s=useThemedValue(styles),{colors,scheme}=useTheme(),storageKey=agyCacheKey(scope);
 const [open,setOpen]=useState(false),[snapshot,setSnapshot]=useState<Snapshot|undefined>(()=>cache.get(scope)),[selected,setSelected]=useState(0),[error,setError]=useState<ErrorKind>(),[loading,setLoading]=useState(false);
 const last=useRef(snapshot),current=useRef<AbortController|undefined>(undefined),lastAttempt=useRef(-Infinity),reader=useRef(request);reader.current=request;
 const refresh=useCallback((force=false)=>{
  const now=Date.now();if(current.current||now-lastAttempt.current<AGY_MIN_GAP_MS||(!force&&last.current&&now-last.current.checkedAt<AGY_REFRESH_MS))return;
  lastAttempt.current=now;const controller=new AbortController();current.current=controller;setLoading(true);setError(undefined);
  const timeout=setTimeout(()=>{controller.abort();if(current.current===controller){current.current=undefined;setLoading(false);setError('timeout');}},15_000);
  controller.signal.addEventListener('abort',()=>clearTimeout(timeout),{once:true});
  void Promise.resolve().then(()=>controller.signal.aborted?undefined:reader.current(controller.signal)).then(value=>{
   if(controller.signal.aborted)return;
   const groups=readAgyView(value);
   if(groups){const next={checkedAt:Date.now(),groups};last.current=next;cache.delete(scope);cache.set(scope,next);if(cache.size>16)cache.delete(cache.keys().next().value!);setSnapshot(next);setSelected(i=>Math.min(i,groups.length-1));void AsyncStorage.setItem(storageKey,JSON.stringify(next)).catch(()=>{});}
   else{
    const status=(value as {status?:unknown}|null)?.status;
    // Clear cached rings when the CLI itself is missing on this workstation;
    // preserve same-workstation last-known readings on transient failures and label them stale.
    if(status==='missing'){cache.delete(scope);last.current=undefined;setSnapshot(undefined);void AsyncStorage.removeItem(storageKey).catch(()=>{});}
    setError(status==='missing'||status==='busy'?status:'unavailable');
   }
  },()=>{if(!controller.signal.aborted)setError('unavailable');}).finally(()=>{clearTimeout(timeout);if(current.current===controller){current.current=undefined;setLoading(false);}});
 },[scope,storageKey]);
 useEffect(()=>{
  let live=true;
  if(!last.current){
   void AsyncStorage.getItem(storageKey).then(raw=>{
    if(!live||!raw||last.current)return;
    const parsed=JSON.parse(raw) as {checkedAt?:unknown;groups?:unknown};
    const groups=readAgyView({status:'ok',groups:parsed?.groups});
    if(groups&&typeof parsed.checkedAt==='number'&&Number.isFinite(parsed.checkedAt)){
     const hydrated={checkedAt:parsed.checkedAt,groups};
     last.current=hydrated;cache.set(scope,hydrated);setSnapshot(hydrated);
    }
   }).catch(()=>{});
  }
  refresh();
  return()=>{live=false;current.current?.abort();current.current=undefined;};
 },[refresh,scope,storageKey]);
 if(autoHideMissing&&error==='missing'&&!snapshot&&!open)return null;
 const group=snapshot?.groups[selected],green=scheme==='dark'?'#67d894':'#19804a',stale=!!snapshot&&!!error;
 const duplicateWindow=!!group&&(['weekly','5h'] as const).some(w=>group.buckets.filter(b=>b.window===w).length>1);
 const checkedText=snapshot?new Date(snapshot.checkedAt).toLocaleString():undefined;
 const summary=group?`${group.name}: ${group.buckets.map(b=>`${windowLabel(b.window)} ${percent(b.remaining)}% left`).join(', ')}.${stale?' Stale reading.':''} Last checked ${checkedText}`:'No quota reading';
 const close=()=>setOpen(false);
 return <>
  <Pressable accessibilityRole="button" accessibilityLabel="AGY usage limits" accessibilityHint="Shows separate quota groups on the selected workstation" accessibilityState={{expanded:open}} accessibilityValue={{text:summary}} onPress={()=>{Keyboard.dismiss();setOpen(true);refresh();}} style={s.circle}>
   <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
    <Svg width={38} height={38} viewBox="0 0 40 40" accessible={false}>{([['weekly',16],['5h',11]] as const).map(([window,r])=>{
     // Multiple buckets for one window are not aggregated or silently selected.
     const buckets=group?.buckets.filter(b=>b.window===window),remaining=buckets?.length===1?buckets[0].remaining:undefined,p=2*Math.PI*r;
     return <React.Fragment key={window}><Circle cx={20} cy={20} r={r} stroke={colors.muted} strokeOpacity={.4} strokeWidth={2.8} fill="none"/>{remaining!==undefined&&remaining>0&&<Circle testID={`agy-ring-${window}`} cx={20} cy={20} r={r} stroke={green} strokeWidth={2.8} fill="none" strokeLinecap="round" strokeDasharray={[p,p]} strokeDashoffset={p*(1-remaining/100)} rotation={-90} originX={20} originY={20}/>}</React.Fragment>;
    })}<QuotaProviderIcon provider="google" color={colors.foreground}/></Svg>
   </View>
  </Pressable>
  {open&&<Modal transparent visible animationType="none" onRequestClose={close} statusBarTranslucent navigationBarTranslucent><SafeAreaView style={s.overlay}>
   <Pressable accessibilityRole="button" accessibilityLabel="Dismiss AGY limits" style={StyleSheet.absoluteFill} onPress={close}/>
   <View style={s.sheet} accessibilityViewIsModal onAccessibilityEscape={close}><ScrollView contentContainerStyle={s.content}>
    <Text typography="ui" accessibilityRole="header" style={s.heading}>AGY usage limits</Text>
    <Text typography="ui" style={s.caption}>{workstation?`${workstation} · AGY CLI`:'Selected workstation · AGY CLI'}</Text>
    <View style={s.legend}>
     <Text typography="ui" style={s.caption}>Subscription quota remaining — separate from conversation context window.</Text>
     <Text typography="ui" style={s.caption}>{`Outer ring: Weekly · Inner ring: 5-hour · Circle: ${group?.name||'no group reading'}`}</Text>
     <Text typography="ui" style={s.caption}>Separate quota groups, not a combined allowance.</Text>
     {duplicateWindow&&<Text typography="ui" style={s.caption}>Multiple buckets share a window in this group; rings do not combine them.</Text>}
    </View>
    {stale&&<View testID="agy-stale-notice" style={s.notice}><Text typography="ui" style={s.noticeTitle}>Stale reading · Showing last successful refresh for this workstation</Text></View>}
    {snapshot?.groups.map((g,i)=><View key={`${g.name}-${i}`} style={[s.group,selected===i&&s.groupSelected]}>
     <Pressable accessibilityRole="radio" accessibilityState={{checked:selected===i}} accessibilityLabel={`Show ${g.name} in AGY circle`} onPress={()=>setSelected(i)} style={s.groupHeader}>
      <Text typography="ui" style={s.groupName}>{g.name}</Text>
      {selected===i&&<Text typography="ui" style={s.selectedTag}>Circle</Text>}
     </Pressable>
     {g.buckets.map((b,j)=><View key={`${b.id}-${j}`} testID={`agy-bucket-${i}-${j}`} style={s.bucket}>
      <View style={s.bucketHeading}>
       <Text typography="ui" style={s.label}>{`${b.name} · ${windowLabel(b.window)}`}</Text>
       <Text typography="ui" style={s.label}>{`${percent(b.remaining)}% left`}</Text>
      </View>
      <View accessible={false} testID={`agy-bar-${i}-${j}`} style={s.track}><View testID={`agy-bar-fill-${i}-${j}`} style={[s.fill,{width:`${b.remaining}%`,backgroundColor:green}]}/></View>
      {b.resetsAt&&<Text typography="ui" style={s.caption}>{`Resets ${resetLabel(b.resetsAt)}`}</Text>}
     </View>)}
    </View>)}
    {checkedText&&<Text typography="ui" testID="agy-last-checked" style={s.caption}>{stale?`Last checked ${checkedText} · Stale (this session)`:`Last checked ${checkedText} · This session`}</Text>}
    {loading&&<View style={s.loadingRow}><ActivityIndicator accessibilityLabel="Loading AGY limits" color={colors.accent}/>{snapshot&&<Text typography="ui" style={s.caption}>Refreshing…</Text>}</View>}
    {error&&<View testID="agy-error-notice" accessibilityLiveRegion="polite" style={s.notice}><Text typography="ui" style={s.label}>{messages[error].cause}</Text><Text typography="ui" style={s.caption}>{messages[error].next}</Text></View>}
    <View style={s.actions}><Pressable accessibilityRole="button" accessibilityLabel="Refresh AGY limits" disabled={loading} accessibilityState={{disabled:loading}} onPress={()=>refresh(true)} style={s.action}><Text typography="ui" style={s.label}>Refresh</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Close AGY limits" onPress={close} style={s.action}><Text typography="ui" style={s.label}>Close</Text></Pressable></View>
   </ScrollView></View>
  </SafeAreaView></Modal>}
 </>;
}
const styles=themed(({colors,shadows})=>StyleSheet.create({
 circle:menuButtonChrome({colors,shadows}).circle,
 overlay:{flex:1,justifyContent:'flex-end',backgroundColor:'#00000055'},
 sheet:{maxHeight:'92%',flexShrink:1,backgroundColor:colors.background,borderTopLeftRadius:16,borderTopRightRadius:16},
 content:{padding:16,gap:10},
 heading:{fontSize:20,fontWeight:'600',color:colors.foreground},
 caption:{fontSize:13,color:colors.muted},
 legend:{gap:4},
 label:{fontSize:15,color:colors.foreground},
 group:{gap:6,padding:12,borderRadius:12,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.subtle,backgroundColor:colors.panel},
 groupSelected:{borderColor:colors.selectedBorder,backgroundColor:colors.selectedSurface},
 groupHeader:{minHeight:48,flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',columnGap:12},
 groupName:{fontSize:16,fontWeight:'600',color:colors.foreground,flexShrink:1},
 selectedTag:{fontSize:13,fontWeight:'600',color:colors.accent},
 bucket:{paddingVertical:6,gap:6},
 bucketHeading:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',columnGap:16},
 track:{height:6,borderRadius:3,backgroundColor:colors.border,overflow:'hidden'},
 fill:{height:'100%',borderRadius:3,backgroundColor:colors.accent},
 loadingRow:{flexDirection:'row',alignItems:'center',gap:8},
 notice:{gap:4,paddingHorizontal:12,paddingVertical:10,borderRadius:10,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.subtle,backgroundColor:colors.panel},
 noticeTitle:{fontSize:13,fontWeight:'600',color:colors.foreground},
 actions:{flexDirection:'row',flexWrap:'wrap',justifyContent:'flex-end',gap:8},
 action:{minHeight:48,justifyContent:'center',paddingHorizontal:12},
}));
