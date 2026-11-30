import React,{useCallback,useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Keyboard,Modal,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import Svg,{Circle} from 'react-native-svg';
import {Text} from './app-text';
import {QuotaProviderIcon} from './quota-provider-icon';
import {menuButtonChrome} from '../menu-button-style';
import {themed,useTheme,useThemedValue} from '../theme';

type Bucket={id:string;name:string;window:'weekly'|'5h';remaining:number;resetsAt:string};
type Group={name:string;buckets:Bucket[]};
type Snapshot={checkedAt:number;groups:Group[]};
type Props={scope:string;workstation?:string;request:(signal:AbortSignal)=>Promise<unknown>};
const cache=new Map<string,Snapshot>();
const percent=(value:number)=>Math.round(value*10)/10;
const windowLabel=(window:Bucket['window'])=>window==='5h'?'5-hour':'Weekly';
const resetLabel=(iso:string)=>new Date(iso).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const messages={missing:'AGY CLI was not found on this workstation.',busy:'Wait a moment before checking AGY again.',unavailable:'AGY usage is unavailable on this workstation. Its CLI may be signed out or use an unsupported response format.'};
export function readAgyView(value:unknown):Group[]|undefined{
 if(!value||typeof value!=='object')return;
 const {status,groups}=value as {status?:unknown;groups?:unknown};
 if(status!=='ok'||!Array.isArray(groups)||!groups.length||groups.length>16)return;
 const text=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=100&&!/[\x00-\x1f\x7f]/.test(v);
 if(!groups.every(g=>g&&text(g.name)&&Array.isArray(g.buckets)&&g.buckets.length>0&&g.buckets.length<=16&&g.buckets.every((b:Bucket)=>b&&text(b.id)&&text(b.name)&&(b.window==='weekly'||b.window==='5h')&&typeof b.remaining==='number'&&Number.isFinite(b.remaining)&&b.remaining>=0&&b.remaining<=100&&typeof b.resetsAt==='string'&&Number.isFinite(Date.parse(b.resetsAt)))))return;
 return groups.map(g=>({name:g.name,buckets:g.buckets.map((b:Bucket)=>({id:b.id,name:b.name,window:b.window,remaining:b.remaining,resetsAt:b.resetsAt}))}));
}
// Key internally as well as at the call site: a workstation switch never shows another's reading.
export function AgyUsageButton(props:Props){return <AgyUsageInstance key={props.scope} {...props}/>;}
function AgyUsageInstance({scope,workstation,request}:Props){
 const s=useThemedValue(styles),{colors,scheme}=useTheme();
 const [open,setOpen]=useState(false),[snapshot,setSnapshot]=useState<Snapshot|undefined>(()=>cache.get(scope)),[selected,setSelected]=useState(0),[error,setError]=useState<keyof typeof messages>(),[loading,setLoading]=useState(false);
 const last=useRef(snapshot),current=useRef<AbortController|undefined>(undefined),lastAttempt=useRef(-Infinity),reader=useRef(request);reader.current=request;
 const refresh=useCallback((force=false)=>{
  const now=Date.now();if(current.current||now-lastAttempt.current<4000||(!force&&last.current&&now-last.current.checkedAt<60_000))return;
  lastAttempt.current=now;const controller=new AbortController();current.current=controller;setLoading(true);setError(undefined);
  const timeout=setTimeout(()=>{controller.abort();if(current.current===controller){current.current=undefined;setLoading(false);setError('unavailable');}},15_000);
  controller.signal.addEventListener('abort',()=>clearTimeout(timeout),{once:true});
  void Promise.resolve().then(()=>controller.signal.aborted?undefined:reader.current(controller.signal)).then(value=>{
   if(controller.signal.aborted)return;
   const groups=readAgyView(value);
   if(groups){const next={checkedAt:Date.now(),groups};last.current=next;cache.delete(scope);cache.set(scope,next);if(cache.size>16)cache.delete(cache.keys().next().value!);setSnapshot(next);setSelected(i=>Math.min(i,groups.length-1));}
   else{
    // Clear old quota when CLI cannot confirm it; no signed-out account's rings remain.
    cache.delete(scope);last.current=undefined;setSnapshot(undefined);
    const status=(value as {status?:unknown}|null)?.status;setError(status==='missing'||status==='busy'?status:'unavailable');
   }
  },()=>{if(!controller.signal.aborted)setError('unavailable');}).finally(()=>{clearTimeout(timeout);if(current.current===controller){current.current=undefined;setLoading(false);}});
 },[scope]);
 useEffect(()=>{refresh();return()=>{current.current?.abort();current.current=undefined;};},[refresh]);
 const group=snapshot?.groups[selected],green=scheme==='dark'?'#67d894':'#19804a';
 const duplicateWindow=!!group&&(['weekly','5h'] as const).some(w=>group.buckets.filter(b=>b.window===w).length>1);
 const summary=group?`${group.name}: ${group.buckets.map(b=>`${windowLabel(b.window)} ${percent(b.remaining)}% left`).join(', ')}. Last checked ${new Date(snapshot!.checkedAt).toLocaleString()}`:'No quota reading';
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
     <Text typography="ui" style={s.caption}>{`Outer ring: Weekly · Inner ring: 5-hour · Circle: ${group?.name||'no group reading'}`}</Text>
     <Text typography="ui" style={s.caption}>Separate quota groups, not a combined allowance. Last-known readings, not live quota.</Text>
     {duplicateWindow&&<Text typography="ui" style={s.caption}>Multiple buckets share a window in this group; rings do not combine them.</Text>}
    </View>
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
      <Text typography="ui" style={s.caption}>{`Resets ${resetLabel(b.resetsAt)}`}</Text>
     </View>)}
    </View>)}
    {snapshot&&<Text typography="ui" style={s.caption}>{`Last checked ${new Date(snapshot.checkedAt).toLocaleString()}`}</Text>}
    {loading&&<View style={s.loadingRow}><ActivityIndicator accessibilityLabel="Loading AGY limits" color={colors.accent}/>{snapshot&&<Text typography="ui" style={s.caption}>Refreshing…</Text>}</View>}
    {error&&<Text typography="ui" accessibilityLiveRegion="polite" style={s.label}>{messages[error]}</Text>}
    <View style={s.actions}><Pressable accessibilityRole="button" accessibilityLabel="Refresh AGY limits" disabled={loading} accessibilityState={{disabled:loading}} onPress={()=>refresh(true)} style={s.action}><Text typography="ui" style={s.label}>Refresh</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Close AGY limits" onPress={close} style={s.action}><Text typography="ui" style={s.label}>Close</Text></Pressable></View>
   </ScrollView></View>
  </SafeAreaView></Modal>}
 </>;
}
const styles=themed(({colors,shadows})=>StyleSheet.create({
 circle:menuButtonChrome({colors,shadows}).circle,
 overlay:{flex:1,justifyContent:'flex-end',backgroundColor:'#00000055'},
 sheet:{maxHeight:'92%',flexShrink:1,backgroundColor:colors.background,borderTopLeftRadius:20,borderTopRightRadius:20},
 content:{padding:20,gap:10},
 heading:{fontSize:22,fontWeight:'600',color:colors.foreground},
 caption:{fontSize:14,color:colors.muted},
 legend:{gap:4},
 label:{fontSize:16,color:colors.foreground},
 group:{gap:6,padding:12,borderRadius:14,borderWidth:1,borderColor:colors.subtle,backgroundColor:colors.panel},
 groupSelected:{borderColor:colors.selectedBorder,backgroundColor:colors.selectedSurface},
 groupHeader:{minHeight:48,flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',columnGap:12},
 groupName:{fontSize:16,fontWeight:'600',color:colors.foreground,flexShrink:1},
 selectedTag:{fontSize:13,fontWeight:'600',color:colors.accent},
 bucket:{paddingVertical:6,gap:6},
 bucketHeading:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',columnGap:16},
 track:{height:6,borderRadius:3,backgroundColor:colors.border,overflow:'hidden'},
 fill:{height:'100%',borderRadius:3,backgroundColor:colors.accent},
 loadingRow:{flexDirection:'row',alignItems:'center',gap:8},
 actions:{flexDirection:'row',flexWrap:'wrap',justifyContent:'flex-end',gap:8},
 action:{minHeight:48,justifyContent:'center',paddingHorizontal:12},
}));
