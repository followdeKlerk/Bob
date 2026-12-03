import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Keyboard,Pressable,StyleSheet,View} from 'react-native';
import {Text,TextInput} from './app-text';
import {useTheme} from '../theme';

type Route={provider:string;model:string;reasoning?:string};
type Model={provider:string;modelId:string;name:string;available:boolean;thinkingLevels:string[]};
const labels:Record<string,string>={off:'Off',minimal:'Minimal',low:'Low',medium:'Medium',high:'High',xhigh:'Extra high',max:'Maximum'};
function catalog(value:unknown):Model[]{
 if(!Array.isArray(value)||!value.every(m=>m&&typeof m.provider==='string'&&!!m.provider.trim()&&typeof m.modelId==='string'&&!!m.modelId.trim()&&typeof m.name==='string'&&!!m.name.trim()&&typeof m.available==='boolean'&&Array.isArray(m.thinkingLevels)&&m.thinkingLevels.every((level:unknown)=>typeof level==='string'&&Object.hasOwn(labels,level))))throw Error('Invalid model catalog response.');
 return value.filter(m=>m.available&&!m.provider.startsWith('bob-ad-'));
}
// Deliberately inline: the saved-agent editor already lives in a native Modal.
export function AgentRouteSelectors({scopeKey,request,value,onChange,disabled=false,closeRef}:{scopeKey:string;request:(path:string,method:string)=>Promise<unknown>;value?:Route;onChange:(route:Route|undefined)=>void;disabled?:boolean;closeRef:React.MutableRefObject<(()=>boolean)|undefined>}){
 const {colors}=useTheme();
 const [models,setModels]=useState<Model[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[attempt,setAttempt]=useState(0),[open,setOpen]=useState<'model'|'thinking'>(),[query,setQuery]=useState('');
 const requestRef=useRef(request);requestRef.current=request;
 useEffect(()=>{
  let active=true;setLoading(true);setError('');setModels([]);setOpen(undefined);
  void requestRef.current('models','GET').then(result=>{const next=catalog(result);if(active)setModels(next);}).catch(e=>{if(active)setError(`Could not load models. ${String(e?.message??e)}`);}).finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[scopeKey,attempt]);
 useEffect(()=>{closeRef.current=()=>{if(!open)return false;setOpen(undefined);return true;};return()=>{closeRef.current=undefined;};},[open,closeRef]);
 const chosen=models.find(m=>m.provider===value?.provider&&m.modelId===value.model);
 const levels=chosen?.thinkingLevels??[];
 const toggle=(kind:'model'|'thinking')=>{Keyboard.dismiss();setQuery('');setOpen(old=>old===kind?undefined:kind);};
 const textStyle={color:colors.foreground};
 const option=(label:string,selected:boolean,onPress:()=>void)=><Pressable key={label} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{checked:selected,disabled}} disabled={disabled} onPress={onPress} style={[styles.option,{backgroundColor:selected?colors.selectedSurface:colors.surface}]}><Text typography="ui" style={textStyle}>{`${label}${selected?' ✓':''}`}</Text></Pressable>;
 return <View style={styles.root}>
  <View style={styles.row}>
   <View style={styles.field}><Text typography="ui" style={{color:colors.muted}}>Model</Text><Pressable accessibilityRole="button" accessibilityLabel="Agent model" accessibilityState={{expanded:open==='model',disabled:disabled||loading||!!error}} disabled={disabled||loading||!!error} onPress={()=>toggle('model')} style={[styles.trigger,{borderColor:colors.border,backgroundColor:colors.surface}]}><Text typography="ui" style={textStyle}>{`${value?`${chosen?.name??value.model} (${value.provider})`:'Workstation default'} ▾`}</Text></Pressable></View>
   <View style={styles.field}><Text typography="ui" style={{color:colors.muted}}>Thinking</Text><Pressable accessibilityRole="button" accessibilityLabel="Agent thinking" accessibilityState={{expanded:open==='thinking',disabled:disabled||loading||!!error||!chosen||!levels.length}} disabled={disabled||loading||!!error||!chosen||!levels.length} onPress={()=>toggle('thinking')} style={[styles.trigger,{borderColor:colors.border,backgroundColor:colors.surface}]}><Text typography="ui" style={textStyle}>{`${value?.reasoning?(labels[value.reasoning]??value.reasoning):value?'Model default':'Workstation default'} ▾`}</Text></Pressable></View>
  </View>
  {loading&&<View style={styles.status}><ActivityIndicator accessibilityLabel="Loading agent models" color={colors.muted}/><Text typography="ui" style={{color:colors.muted}}>Loading available models…</Text></View>}
  {!!error&&<><Text typography="ui" accessibilityLiveRegion="polite" style={textStyle}>{error}</Text><Pressable accessibilityRole="button" accessibilityLabel="Retry loading models" disabled={disabled} onPress={()=>setAttempt(n=>n+1)} style={styles.option}><Text typography="ui" style={textStyle}>Retry loading models</Text></Pressable></>}
  {!loading&&!error&&!models.length&&<Text typography="ui" style={{color:colors.muted}}>No available models. Connect a provider in Settings, then retry.</Text>}
  {!loading&&!error&&!models.length&&<Pressable accessibilityRole="button" accessibilityLabel="Reload available models" disabled={disabled} onPress={()=>setAttempt(n=>n+1)} style={styles.option}><Text typography="ui" style={textStyle}>Reload available models</Text></Pressable>}
  {!loading&&!error&&value&&!chosen&&<Text typography="ui" style={{color:colors.muted}}>Saved model is unavailable. Your route is unchanged; choose an available model or use workstation default.</Text>}
  {!loading&&!error&&chosen&&value?.reasoning&&!levels.includes(value.reasoning)&&<Text typography="ui" style={{color:colors.muted}}>Saved thinking level is unsupported. Choose a supported level before saving.</Text>}
  {open==='model'&&<View style={styles.options}><TextInput accessibilityLabel="Search agent models" value={query} onChangeText={setQuery} placeholder="Search models or providers" placeholderTextColor={colors.muted} style={[styles.trigger,{color:colors.foreground,borderColor:colors.border}]}/>{option('Workstation default',!value,()=>{onChange(undefined);setOpen(undefined);})}{models.filter(m=>`${m.name} ${m.modelId} ${m.provider}`.toLowerCase().includes(query.trim().toLowerCase())).map(m=>option(`${m.name} (${m.provider}) · ${m.modelId}`,m===chosen,()=>{onChange({provider:m.provider,model:m.modelId,...(value?.reasoning&&m.thinkingLevels.includes(value.reasoning)?{reasoning:value.reasoning}:{})});setOpen(undefined);} ))}</View>}
  {open==='thinking'&&<View style={styles.options}>{option('Model default',!value?.reasoning,()=>{if(value)onChange({provider:value.provider,model:value.model});setOpen(undefined);})}{levels.map(level=>option(`${labels[level]} thinking`,value?.reasoning===level,()=>{if(value)onChange({...value,reasoning:level});setOpen(undefined);}))}</View>}
  {value&&<Pressable accessibilityRole="button" accessibilityLabel="Use workstation default" disabled={disabled} onPress={()=>{onChange(undefined);setOpen(undefined);}} style={styles.option}><Text typography="ui" style={textStyle}>Use workstation default</Text></Pressable>}
 </View>;
}
const styles=StyleSheet.create({root:{alignSelf:'stretch',gap:8},row:{flexDirection:'row',flexWrap:'wrap',gap:12},field:{flexGrow:1,flexBasis:160,minWidth:0,gap:6},trigger:{minHeight:48,borderWidth:1,borderRadius:12,padding:12,justifyContent:'center'},option:{minHeight:48,padding:12,justifyContent:'center',borderRadius:12},options:{gap:4},status:{flexDirection:'row',alignItems:'center',gap:8}});
