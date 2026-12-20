import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ActivityIndicator,Keyboard,Modal,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import {Archive,Plus} from 'lucide-react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {v4 as uuid} from 'uuid';
import {SafeAreaView} from 'react-native-safe-area-context';
import {AgentAvatar} from './agent-avatar';
import {safeAgentMascot,type AgentMascot} from '../agent-mascot';
import {AgentProfilesScreen,type AgentProfile} from './agent-profiles-screen';
import {Text} from './app-text';
import {useTheme} from '../theme';
import {cacheGeneration} from '../download-cache';
import {clearBackendSessionsCache,peekProfilesCache,readProfilesCache,reconcileProfiles,writeProfilesCache,type CachedCarouselProfile,type ProfilesCacheScope} from '../sessions-cache';

const VALID_ETAG=/^[a-f0-9]{16,64}$/;
export type AgentCarouselProps={scopeKey:string;cacheScope?:ProfilesCacheScope;request:(path:string,method:string,body?:unknown)=>Promise<any>;onStart:(id:number,cleanupReceipt?:string)=>void;onNewBob:()=>void;newBusy?:boolean;bottomInset?:number;visible:boolean;floating?:boolean;showUtilityControls?:boolean;openPanelRef?:React.MutableRefObject<((panel:'create'|'archived')=>void)|undefined>};
/** The host measures this whole rail when floating, reserving scroll clearance.
 * Only the opt-in floating root passes gestures through its exposed gutters. */
export function AgentCarousel({scopeKey,cacheScope,request,onStart,onNewBob,newBusy=false,bottomInset=0,visible,floating=false,showUtilityControls=true,openPanelRef}:AgentCarouselProps){
 const {colors}=useTheme();
 const initialCache=visible&&cacheScope?peekProfilesCache(cacheScope):undefined;
 const [profiles,setProfiles]=useState<CachedCarouselProfile[]>(()=>initialCache?.profiles??[]),[bobPhoto,setBobPhoto]=useState<string|null|undefined>(()=>initialCache?.bobPhoto),[bobMascot,setBobMascot]=useState<AgentMascot|null|undefined>(()=>initialCache?.bobMascot),[bobEditable,setBobEditable]=useState(()=>initialCache?.bobEditable??false),[error,setError]=useState(''),[busy,setBusy]=useState(false),[panel,setPanel]=useState<string>();
 const requestClose=useRef<(()=>void)|undefined>(undefined);
 const alive=useRef(false),visit=useRef(0),locked=useRef(false),readVersion=useRef(0),loadedScope=useRef(initialCache?scopeKey:''),etagRef=useRef<string|undefined>(initialCache?.etag),requestRef=useRef(request);
 requestRef.current=request;
 const cacheBackendId=cacheScope?.backendId,cacheEndpoint=cacheScope?.endpoint,cachePairedIdentity=cacheScope?.pairedIdentity;
 useLayoutEffect(()=>{alive.current=visible;visit.current++;return()=>{alive.current=false;visit.current++;};},[visible]);
 const load=async(background=false)=>{
  const version=++readVersion.current,current=visit.current,cacheEpoch=cacheGeneration();
  const activeCacheScope=cacheBackendId&&cacheEndpoint?{backendId:cacheBackendId,endpoint:cacheEndpoint,pairedIdentity:cachePairedIdentity}:undefined;
  const sentEtag=loadedScope.current===scopeKey?etagRef.current:undefined;
  const path=sentEtag?`agent-profiles?photos=1&ifNoneMatch=${encodeURIComponent(sentEtag)}`:'agent-profiles?photos=1';
  try{
   const result=await requestRef.current(path,'GET');
   if(!(alive.current&&visit.current===current&&version===readVersion.current))return;
   if(result?.notModified===true&&sentEtag&&result.etag===sentEtag){
    loadedScope.current=scopeKey;
    setError('');
    return;
   }
   if(!Array.isArray(result?.profiles))throw Error('Agents are unavailable on this workstation.');
   const nextEtag=typeof result.etag==='string'&&VALID_ETAG.test(result.etag)?result.etag:undefined;
   const nextBobPhoto=result.bobPhoto?.photo;
   const nextBobMascot=safeAgentMascot(result.bobPhoto?.mascot)??(result.bobPhoto?.mascot===null?null:undefined);
   const nextBobEditable=!!result.bobPhoto;
   loadedScope.current=scopeKey;
   etagRef.current=nextEtag;
   setProfiles(prev=>reconcileProfiles(prev,result.profiles));
   setBobPhoto(nextBobPhoto);
   setBobMascot(nextBobMascot);
   setBobEditable(nextBobEditable);
   setError('');
   if(activeCacheScope){
    void writeProfilesCache(activeCacheScope,{
     profiles:result.profiles,
     bobPhoto:nextBobPhoto,
     bobMascot:nextBobMascot,
     bobEditable:nextBobEditable,
     etag:nextEtag,
    },cacheEpoch);
   }
  }catch(e){
   if(!(alive.current&&visit.current===current&&version===readVersion.current))return;
   const status=(e as {httpStatus?:number}|undefined)?.httpStatus;
   if((status===401||status===403)&&activeCacheScope){
    loadedScope.current='';
    etagRef.current=undefined;
    setProfiles([]);
    setBobPhoto(undefined);
    setBobMascot(undefined);
    setBobEditable(false);
    void clearBackendSessionsCache(activeCacheScope.backendId);
    setError(String((e as Error).message??e));
    return;
   }
   if(!(background&&loadedScope.current===scopeKey))setError(String((e as Error).message??e));
  }
 };
 useEffect(()=>{
  if(!visible){setPanel(undefined);return;}
  setBusy(locked.current);
  const activeCacheScope=cacheBackendId&&cacheEndpoint?{backendId:cacheBackendId,endpoint:cacheEndpoint,pairedIdentity:cachePairedIdentity}:undefined;
  if(loadedScope.current===scopeKey){
   void load(true);
   return;
  }
  etagRef.current=undefined;
  if(!activeCacheScope){
   void load(false);
   return;
  }
  const hot=peekProfilesCache(activeCacheScope);
  if(hot){
   loadedScope.current=scopeKey;
   etagRef.current=hot.etag;
   setProfiles(prev=>reconcileProfiles(prev,hot.profiles));
   setBobPhoto(hot.bobPhoto);
   setBobMascot(hot.bobMascot);
   setBobEditable(hot.bobEditable);
   setError('');
   void load(true);
   return;
  }
  const version=++readVersion.current,current=visit.current;
  void readProfilesCache(activeCacheScope).then(cached=>{
   if(!(alive.current&&visit.current===current&&version===readVersion.current))return;
   if(cached){
    loadedScope.current=scopeKey;
    etagRef.current=cached.etag;
    setProfiles(prev=>reconcileProfiles(prev,cached.profiles));
    setBobPhoto(cached.bobPhoto);
    setBobMascot(cached.bobMascot);
    setBobEditable(cached.bobEditable);
    setError('');
    void load(true);
   }else{
    void load(false);
   }
  },()=>{
   if(alive.current&&visit.current===current&&version===readVersion.current)void load(false);
  });
 },[visible,scopeKey,cacheBackendId,cacheEndpoint,cachePairedIdentity]);
 const close=()=>{setPanel(undefined);void load(loadedScope.current===scopeKey);};
 const open=(value:string)=>{if(!alive.current||locked.current||newBusy)return;Keyboard.dismiss();setPanel(value);};
 if(openPanelRef)openPanelRef.current=(value:'create'|'archived')=>open(value);
 const start=async(profile:Pick<AgentProfile,'id'>)=>{
  if(!alive.current||locked.current||newBusy)return;
  locked.current=true;setBusy(true);setError('');const current=visit.current;
  const valid=()=>alive.current&&visit.current===current;
  // Persist before sending. An uncertain network response retries the same NEW
  // session; a confirmed start removes the receipt before another tap is allowed.
  const key=`agent-start:v1:${scopeKey}:${profile.id}`;
  try{
   let id=await AsyncStorage.getItem(key);if(!valid())return;
   if(!id){id=uuid();await AsyncStorage.setItem(key,id);}if(!valid())return;
   const result=await requestRef.current(`agent-profiles/${profile.id}/start`,'POST',{requestId:id});
   if(!Number.isSafeInteger(result?.conversationId)||result.conversationId<=0)throw Error('Invalid start response; retry to recover the new session.');
   if(!valid())return;
   await AsyncStorage.removeItem(key);if(valid()){if(typeof result.cleanupReceipt==='string')onStart(result.conversationId,result.cleanupReceipt);else onStart(result.conversationId);}
  }catch(e){if(valid())setError(String((e as Error).message??e));}
  finally{locked.current=false;if(alive.current)setBusy(false);}
 };
 const disabled=busy||newBusy;
 const portrait=(id:string,name:string,photo:string|null|undefined,mascot:AgentMascot|null|undefined,bob:boolean,onPress:()=>void,onEdit:()=>void,editable=true)=><Pressable key={id} accessibilityRole="button" accessibilityLabel={`Start new session with ${name}`} accessibilityHint={editable?'Tap to start a new conversation. Long press to edit agent.':'Tap to start a new conversation.'} accessibilityState={{disabled,busy}} accessibilityActions={editable?[{name:'longpress',label:`Edit ${name}`}]:undefined} onAccessibilityAction={event=>{if(event.nativeEvent.actionName==='longpress'&&!disabled)onEdit();}} disabled={disabled} onPress={onPress} onLongPress={editable?onEdit:undefined} style={[styles.portrait,{opacity:disabled?.5:1}]}><AgentAvatar photo={photo} mascot={mascot} bob={bob} size={48}/><Text typography="ui" numberOfLines={1} style={[styles.name,{color:colors.foreground}]}>{name}</Text></Pressable>;
 return <View testID="session-agent-carousel" pointerEvents={floating?'box-none':'auto'} style={styles.container}>
  {!!error&&<View style={styles.error}><Text typography="ui" numberOfLines={2} accessibilityLiveRegion="polite" style={{flex:1,color:colors.muted}}>{error}</Text><Pressable accessibilityRole="button" accessibilityLabel="Reload agents" onPress={()=>void load()} style={styles.control}><Text typography="ui" style={{color:colors.foreground}}>Retry</Text></Pressable></View>}
  <View testID="session-agent-rail" style={[styles.rail,{backgroundColor:colors.surface,borderColor:colors.border}]}>
   <ScrollView horizontal showsHorizontalScrollIndicator keyboardShouldPersistTaps="handled" testID="session-agent-scroll" contentContainerStyle={styles.items} style={{flex:1}}>
    {portrait('bob','Bob',bobPhoto,bobMascot,true,()=>{if(alive.current&&!locked.current)onNewBob();},()=>open('bob'),bobEditable)}
    {profiles.filter(p=>!p.archived).map(p=>portrait(p.id,p.name,p.photo,p.mascot,false,()=>void start(p),()=>open(p.id)))}
   </ScrollView>
  </View>
  {showUtilityControls&&<View testID="session-agent-utility-strip" style={styles.utilityStrip}>
   <View style={styles.controls}>
    <Pressable accessibilityRole="button" accessibilityLabel="Create agent" disabled={disabled} onPress={()=>open('create')} style={[styles.control,{opacity:disabled?.5:1}]}><Plus size={20} color={colors.foreground}/></Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel="Archived agents" disabled={disabled} onPress={()=>open('archived')} style={[styles.control,{opacity:disabled?.5:1}]}>{busy?<ActivityIndicator size="small" color={colors.muted}/>:<Archive size={18} color={colors.muted}/>}</Pressable>
   </View>
  </View>}
  {visible&&panel&&<Modal visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={()=>requestClose.current?.()}><SafeAreaView edges={['bottom']} style={{flex:1,backgroundColor:colors.background}}><View style={{flex:1}}><AgentProfilesScreen key={scopeKey+':'+panel} scopeKey={scopeKey} request={request} onBack={close} requestCloseRef={requestClose} onDone={close} initialEditor={panel==='archived'?undefined:panel} archivedOnly={panel==='archived'} onStart={onStart} onNewBob={onNewBob} bottomInset={bottomInset}/></View></SafeAreaView></Modal>}
 </View>;
}
const styles=StyleSheet.create({
 container:{flexShrink:0,paddingHorizontal:12,paddingTop:4,paddingBottom:8},
 rail:{borderWidth:StyleSheet.hairlineWidth,borderRadius:28,flexDirection:'row',overflow:'hidden'},
 items:{paddingLeft:8,paddingRight:8,paddingVertical:6,gap:4,alignItems:'center'},
 portrait:{minWidth:64,minHeight:72,width:72,alignItems:'center',justifyContent:'center',gap:4},name:{fontSize:12,maxWidth:68},
 utilityStrip:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',columnGap:8},
 controls:{flexDirection:'row',marginLeft:'auto',flexShrink:0},
 control:{minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center'},error:{flexDirection:'row',alignItems:'center',gap:4},
});
