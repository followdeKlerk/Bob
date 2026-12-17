import React,{useCallback,useEffect,useState} from 'react';
import {Alert,DeviceEventEmitter,NativeModules,Pressable,StyleSheet,View} from 'react-native';
import {Check,Download,Trash2,X} from 'lucide-react-native';
import {Text} from './app-text';
import {KineticProgressBar} from './kinetic-chrome';
import {menuRadii,themed,useTheme,useThemedValue} from '../theme';

type ModelInfo={
 id:string;
 kind:'tts'|'stt';
 name:string;
 description:string;
 sizeBytes:number;
 installed:boolean;
 active:boolean;
 downloading:boolean;
 progress:number;
 error?:string;
};
type StatusPayload={models:ModelInfo[];kokoroSpeaker:number};

const KOKORO_VOICES=[
 {sid:21,label:'Emma (UK)'},
 {sid:26,label:'George (UK)'},
 {sid:3,label:'Heart (US)'},
 {sid:16,label:'Michael (US)'},
] as const;

export function VoiceModelsCard(){
 const bridge=NativeModules.BobVoiceModels;
 const {colors}=useTheme();
 const s=useThemedValue(sTheme);
 const [status,setStatus]=useState<StatusPayload|null>(null);
 const [stages,setStages]=useState<Record<string,string>>({});

 const reload=useCallback(async()=>{
  if(!bridge?.status)return;
  try{
   const next=await bridge.status();
   if(next?.models)setStatus(next);
  }catch{}
 },[bridge]);

 useEffect(()=>{
  if(!bridge?.status)return;
  void reload();
  const sub=DeviceEventEmitter.addListener('BobVoiceModelProgress',(event:{id?:string;progress?:number;stage?:string;error?:string})=>{
   if(!event?.id)return;
   const id=event.id;
   setStages(prev=>({...prev,[id]:event.stage??''}));
   if(event.stage==='ready'||event.stage==='cancelled'||event.stage==='error'){
    void reload();
    return;
   }
   setStatus(prev=>{
    if(!prev)return prev;
    return {
     ...prev,
     models:prev.models.map(m=>m.id===id?{...m,downloading:true,progress:typeof event.progress==='number'?event.progress:m.progress,error:undefined}:m),
    };
   });
  });
  return()=>sub.remove();
 },[bridge,reload]);

 if(!bridge?.status||!status)return null;

 const startDownload=async(id:string)=>{
  try{
   const next=await bridge.download(id);
   if(next?.models)setStatus(next);
  }catch(e:any){Alert.alert('Voice models',String(e?.message??e));}
 };
 const cancelDownload=async(id:string)=>{
  try{await bridge.cancelDownload(id);}catch{}
 };
 const toggleActive=async(model:ModelInfo)=>{
  try{
   const next=await bridge.setActive(model.kind,model.active?'system':model.id);
   if(next?.models)setStatus(next);
  }catch(e:any){Alert.alert('Voice models',String(e?.message??e));}
 };
 const pickSpeaker=async(sid:number)=>{
  try{
   const next=await bridge.setKokoroSpeaker(sid);
   if(next?.models)setStatus(next);
  }catch(e:any){Alert.alert('Voice models',String(e?.message??e));}
 };
 const confirmRemove=(model:ModelInfo)=>{
  Alert.alert(`Remove ${model.name}?`,'This deletes the downloaded model files from this phone.',[
   {text:'Cancel',style:'cancel'},
   {text:'Delete',style:'destructive',onPress:()=>{void bridge.remove(model.id).then((next:StatusPayload)=>{if(next?.models)setStatus(next);}).catch((e:any)=>Alert.alert('Voice models',String(e?.message??e)));}},
  ]);
 };

 const anyDownloading=status.models.some(m=>m.downloading);

 return <View style={[s.card,anyDownloading&&{borderColor:`${colors.accent}66`}]}>
  <KineticProgressBar active={anyDownloading}/>
  <View style={s.header}>
   <Text typography="ui" style={s.title}>On-device neural voice models</Text>
   <Text typography="ui" style={s.subtitle}>Download compact offline models to replace Android’s stock speech engine.</Text>
  </View>
  {status.models.map((model,idx)=>{
   const pct=Math.round((model.progress??0)*100);
   const stage=stages[model.id];
   const kindLabel=model.kind==='tts'?'Spoken replies (TTS)':'Speech-to-text (STT)';
   return <View key={model.id} style={[s.item,idx>0&&s.divider]}>
    <View style={s.rowTop}>
     <View style={s.info}>
      <Text typography="ui" style={s.kind}>{kindLabel}</Text>
      <Text typography="ui" style={s.name}>{model.name}</Text>
      <Text typography="ui" style={s.desc}>{model.description}</Text>
     </View>
     {model.downloading?<Pressable accessibilityRole="button" accessibilityLabel={`Cancel ${model.name} download`} onPress={()=>void cancelDownload(model.id)} style={s.pill}>
      <X size={15} color={colors.foreground}/>
      <Text typography="ui" style={s.pillText}>Cancel</Text>
     </Pressable>:!model.installed?<Pressable accessibilityRole="button" accessibilityLabel={`Download ${model.name}`} onPress={()=>void startDownload(model.id)} style={[s.pill,s.pillPrimary]}>
      <Download size={15} color={colors.onAccent}/>
      <Text typography="ui" style={s.pillPrimaryText}>Download</Text>
     </Pressable>:<View style={s.actions}>
      <Pressable accessibilityRole="button" accessibilityLabel={model.active?`Disable ${model.name}`:`Use ${model.name}`} onPress={()=>void toggleActive(model)} style={[s.pill,model.active&&s.pillActive]}>
       {model.active&&<Check size={14} color={colors.accent}/>}
       <Text typography="ui" style={[s.pillText,model.active&&{color:colors.accent,fontWeight:'600'}]}>{model.active?'Active':'Use'}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${model.name}`} onPress={()=>confirmRemove(model)} style={s.iconBtn}>
       <Trash2 size={16} color={colors.muted}/>
      </Pressable>
     </View>}
    </View>
    {model.downloading&&<View style={s.progressWrap}>
     <View style={s.progressTrack}><View style={[s.progressFill,{width:`${Math.max(4,Math.min(100,pct))}%`}]}/></View>
     <Text typography="ui" style={s.progressLabel}>{stage==='extracting'?'Extracting model…':`Downloading… ${pct}%`}</Text>
    </View>}
    {!!model.error&&<Text typography="ui" style={s.error}>{model.error}</Text>}
    {model.id==='kokoro-en'&&model.installed&&model.active&&<View style={s.voicesWrap}>
     <Text typography="ui" style={s.kind}>Kokoro voice</Text>
     <View style={s.voiceChips}>
      {KOKORO_VOICES.map(v=>{
       const selected=status.kokoroSpeaker===v.sid;
       return <Pressable key={v.sid} accessibilityRole="radio" accessibilityState={{checked:selected}} onPress={()=>void pickSpeaker(v.sid)} style={[s.chip,selected&&s.chipSelected]}>
        <Text typography="ui" style={[s.chipText,selected&&{color:colors.accent,fontWeight:'600'}]}>{v.label}</Text>
       </Pressable>;
      })}
     </View>
    </View>}
   </View>;
  })}
 </View>;
}

const sTheme=themed(({colors,menuChrome})=>StyleSheet.create({
 card:{...menuChrome.card,marginBottom:12,overflow:'hidden'},
 header:{paddingHorizontal:16,paddingTop:14,paddingBottom:10,gap:2},
 title:{fontSize:16,lineHeight:22,fontWeight:'600',color:colors.foreground},
 subtitle:{fontSize:13,lineHeight:18,color:colors.muted},
 item:{paddingHorizontal:16,paddingVertical:12,gap:10},
 divider:{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.subtle},
 rowTop:{flexDirection:'row',alignItems:'center',gap:12},
 info:{flex:1,minWidth:0,gap:2},
 kind:{fontSize:12,lineHeight:17,fontWeight:'600',color:colors.muted},
 name:{fontSize:15,lineHeight:21,fontWeight:'600',color:colors.foreground},
 desc:{fontSize:12,lineHeight:17,color:colors.muted},
 actions:{flexDirection:'row',alignItems:'center',gap:6,flexShrink:0},
 pill:{flexDirection:'row',alignItems:'center',gap:5,minHeight:48,paddingHorizontal:12,paddingVertical:8,borderRadius:menuRadii.control,backgroundColor:colors.surface,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border},
 pillPrimary:{backgroundColor:colors.accent,borderColor:colors.accent},
 pillActive:{backgroundColor:colors.selectedSurface,borderColor:colors.selectedBorder},
 pillText:{fontSize:13,lineHeight:18,color:colors.foreground},
 pillPrimaryText:{fontSize:13,lineHeight:18,fontWeight:'600',color:colors.onAccent},
 iconBtn:{width:48,height:48,borderRadius:menuRadii.control,alignItems:'center',justifyContent:'center'},
 progressWrap:{gap:4},
 progressTrack:{height:6,borderRadius:3,backgroundColor:colors.background,overflow:'hidden'},
 progressFill:{height:6,borderRadius:3,backgroundColor:colors.accent},
 progressLabel:{fontSize:12,lineHeight:16,color:colors.muted},
 error:{fontSize:12,lineHeight:17,color:colors.danger},
 voicesWrap:{gap:6,paddingTop:2},
 voiceChips:{flexDirection:'row',flexWrap:'wrap',gap:6},
 chip:{minHeight:48,justifyContent:'center',paddingHorizontal:12,paddingVertical:8,borderRadius:menuRadii.control,backgroundColor:colors.surface,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.subtle},
 chipSelected:{backgroundColor:colors.selectedSurface,borderColor:colors.selectedBorder},
 chipText:{fontSize:13,lineHeight:18,color:colors.foreground},
}));
