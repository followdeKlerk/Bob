import React,{useEffect,useState} from 'react';
import {Animated,Keyboard,KeyboardAvoidingView,Platform,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {v4 as uuid} from 'uuid';
import {MenuTheme,withMenuTheme} from '../menu-theme';
import {useOverlayHost,useOverlayHostAvailable,useOverlayKeyboardClearance} from './overlay-host';
import {useModalTransition} from './modal-transition';
import {SheetDragHandle,useSheetDrag} from './sheet-drag-handle';
import {SectionAction,SectionActions,SectionBody,SectionHeading,SectionSegments} from './section-ui';
import {Text,TextInput} from './app-text';
import {themed,useTheme,useThemedValue} from '../theme';
import {menuButtonChrome} from '../menu-button-style';
import type {ScheduleJob} from './schedules-screen';

const AnimatedSafeAreaView=Animated.createAnimatedComponent(SafeAreaView);

type Preset={id:string;label:string;mode:'once'|'interval'|'cron';offsetMinutes?:number;intervalSeconds?:number;cron?:string};
const PRESETS:Preset[]=[
 {id:'once-15m',label:'In 15 min',mode:'once',offsetMinutes:15},
 {id:'once-1h',label:'In 1 hour',mode:'once',offsetMinutes:60},
 {id:'every-30m',label:'Every 30m',mode:'interval',intervalSeconds:1800},
 {id:'every-1h',label:'Every hour',mode:'interval',intervalSeconds:3600},
 {id:'daily-9',label:'Daily 9:00',mode:'cron',cron:'0 9 * * *'},
 {id:'weekdays-830',label:'Weekdays 8:30',mode:'cron',cron:'30 8 * * 1-5'},
 {id:'weekly-mon',label:'Mon 9:00',mode:'cron',cron:'0 9 * * 1'},
];

function deviceTimezone():string{
 try{return Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';}catch{return 'UTC';}
}

export function describeCron(expr:string):string{
 const parts=expr.trim().split(/\s+/);
 if(parts.length!==5)return expr;
 const [min,hour,dom,month,dow]=parts;
 const pad=(n:string)=>n.length===1?`0${n}`:n;
 if(/^\d+$/.test(min!)&&/^\d+$/.test(hour!)&&dom==='*'&&month==='*'){
  const time=`${pad(hour!)}:${pad(min!)}`;
  if(dow==='*')return `Daily at ${time}`;
  if(dow==='1-5')return `Weekdays at ${time}`;
  if(dow==='0,6'||dow==='6,0')return `Weekends at ${time}`;
  const days:Record<string,string>={'0':'Sun','1':'Mon','2':'Tue','3':'Wed','4':'Thu','5':'Fri','6':'Sat','7':'Sun'};
  if(days[dow!])return `${days[dow!]} at ${time}`;
 }
 return `Cron: ${expr.trim()}`;
}

type Request=(path:string,method?:string,body?:unknown)=>Promise<any>;

function ScheduleEditorSheetContent({visible,job,conversationId,request,onClose,onSaved,onAskBob}:{
 visible:boolean;job?:ScheduleJob;conversationId?:number;request:Request;onClose:()=>void;onSaved:()=>void;onAskBob:(prompt:string)=>void;
}){
 const {colors}=useTheme();
 const s=useThemedValue(styles);
 const transition=useModalTransition(visible);
 const hostAvailable=useOverlayHostAvailable(),overlayKeyboard=useOverlayKeyboardClearance();
 const [title,setTitle]=useState('');
 const [kind,setKind]=useState<'reminder'|'check'>('reminder');
 const [text,setText]=useState('');
 const [mode,setMode]=useState<'once'|'interval'|'cron'>('cron');
 const [presetId,setPresetId]=useState('daily-9');
 const [cron,setCron]=useState('0 9 * * *');
 const [intervalSeconds,setIntervalSeconds]=useState(3600);
 const [offsetMinutes,setOffsetMinutes]=useState(60);
 const [failureThreshold,setFailureThreshold]=useState<'1'|'3'>('3');
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState('');

 useEffect(()=>{
  if(!visible)return;
  setError('');setSaving(false);
  if(job){
   setTitle(job.title);
   setKind(job.kind);
   setText(job.text);
   setFailureThreshold((job.failureThreshold??1)>=3?'3':'1');
   if(job.cron){setMode('cron');setCron(job.cron);setPresetId('');}
   else if(job.intervalMs){setMode('interval');setIntervalSeconds(Math.round(job.intervalMs/1000));setPresetId('');}
   else{setMode('once');setOffsetMinutes(60);setPresetId('once-1h');}
  }else{
   setTitle('');setKind('reminder');setText('');setMode('cron');setPresetId('daily-9');setCron('0 9 * * *');setIntervalSeconds(3600);setOffsetMinutes(60);setFailureThreshold('3');
  }
 },[visible,job]);

 const drag=useSheetDrag(()=>{if(!saving)onClose();},visible&&!saving);

 const applyPreset=(preset:Preset)=>{
  setPresetId(preset.id);
  setMode(preset.mode);
  if(preset.cron)setCron(preset.cron);
  if(preset.intervalSeconds)setIntervalSeconds(preset.intervalSeconds);
  if(preset.offsetMinutes)setOffsetMinutes(preset.offsetMinutes);
 };

 const save=async()=>{
  if(saving)return;
  const cleanTitle=title.trim(),cleanText=text.trim();
  if(!cleanTitle||!cleanText){setError('Title and instructions are required.');return;}
  if(mode==='cron'&&cron.trim().split(/\s+/).length!==5){setError('Use a 5-field cron expression (e.g. "0 9 * * 1-5").');return;}
  if(!job&&!conversationId){setError('Open a conversation first to create a schedule.');return;}
  setSaving(true);setError('');
  try{
   const timezone=job?.timezone||deviceTimezone();
   const operation=job
    ?{
      action:'update',
      id:job.id,
      expectedRevision:job.revision,
      title:cleanTitle,
      text:cleanText,
      timezone,
      ...(mode==='cron'?{cron:cron.trim()}:mode==='interval'?{intervalSeconds}:{firstRunAt:new Date(Date.now()+offsetMinutes*60000).toISOString()}),
      ...(job.kind==='check'?{failureThreshold:Number(failureThreshold)}:{}),
     }
    :{
      action:'create',
      title:cleanTitle,
      kind,
      text:cleanText,
      timezone,
      ...(mode==='cron'?{cron:cron.trim()}:mode==='interval'?{firstRunAt:new Date(Date.now()+intervalSeconds*1000).toISOString(),intervalSeconds}:{firstRunAt:new Date(Date.now()+offsetMinutes*60000).toISOString()}),
      ...(kind==='check'?{failureThreshold:Number(failureThreshold)}:{}),
     };
   await request('schedules','POST',{requestId:uuid(),...(job?{}:{conversationId}),operation});
   Keyboard.dismiss();
   onSaved();
   onClose();
  }catch(e){
   setError(String((e as Error).message??e));
  }finally{setSaving(false);}
 };

 const overlay=transition.mounted?<MenuTheme><KeyboardAvoidingView pointerEvents={visible?'auto':'none'} accessibilityElementsHidden={!visible} importantForAccessibility={visible?'auto':'no-hide-descendants'} style={[s.overlay,hostAvailable&&Platform.OS==='android'&&{paddingBottom:overlayKeyboard??0}]} enabled={!(hostAvailable&&Platform.OS==='android')} behavior={Platform.OS==='ios'?'padding':'height'}>
  <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:'#00000088'},transition.backdrop]}/>
  <Pressable accessibilityRole="button" accessibilityLabel="Dismiss schedule editor" onPress={()=>{if(!saving)onClose();}} style={StyleSheet.absoluteFill}/>
  <AnimatedSafeAreaView edges={['bottom']} testID="schedule-editor-sheet" style={[s.sheet,transition.panel,drag.dragStyle]}>
   <SheetDragHandle panHandlers={drag.panHandlers}/>
   <SectionHeading title={job?'Edit schedule':'New schedule'}/>
   <SectionBody surfaceColor={colors.background} style={s.body} footer={<SectionActions overlay leading={<SectionAction label="Cancel schedule editor" text="Cancel" disabled={saving} onPress={onClose}/>}><SectionAction label="Save schedule" text={saving?'Saving…':'Save'} primary busy={saving} disabled={saving||!title.trim()||!text.trim()} onPress={()=>{void save();}}/></SectionActions>}>{clearance=>
    <ScrollView style={s.scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content,{paddingBottom:clearance+16}]}>
     {!job&&<SectionSegments label="Schedule type" options={[{value:'reminder',label:'Reminder'},{value:'check',label:'Read-only check'}]} value={kind} onChange={setKind}/>}
     <View style={s.field}>
      <Text typography="ui" style={s.label}>Title</Text>
      <TextInput typography="ui" accessibilityLabel="Schedule title" value={title} onChangeText={setTitle} editable={!saving} maxLength={160} placeholder="Morning briefing" placeholderTextColor={colors.muted} style={s.input}/>
     </View>
     <View style={s.field}>
      <Text typography="ui" style={s.label}>When</Text>
      <View style={s.presets}>
       {PRESETS.map(preset=>{
        const selected=presetId===preset.id;
        return <Pressable key={preset.id} accessibilityRole="radio" accessibilityState={{checked:selected}} onPress={()=>applyPreset(preset)} style={[s.chip,selected&&s.chipSelected]}>
         <Text typography="ui" style={[s.chipText,selected&&s.chipTextSelected]}>{preset.label}</Text>
        </Pressable>;
       })}
      </View>
     </View>
     {mode==='cron'&&<View style={s.field}>
      <Text typography="ui" style={s.label}>Cron expression ({job?.timezone||deviceTimezone()})</Text>
      <TextInput typography="mono" accessibilityLabel="Cron expression" value={cron} onChangeText={v=>{setPresetId('');setCron(v);}} editable={!saving} autoCapitalize="none" autoCorrect={false} placeholder="0 9 * * 1-5" placeholderTextColor={colors.muted} style={s.input}/>
      <Text typography="ui" style={s.hint}>{describeCron(cron)}</Text>
     </View>}
     <View style={s.field}>
      <Text typography="ui" style={s.label}>{kind==='check'?'Check instructions':'Reminder message'}</Text>
      <TextInput typography="ui" accessibilityLabel="Schedule instructions" value={text} onChangeText={setText} editable={!saving} multiline textAlignVertical="top" placeholder={kind==='check'?'What should Bob inspect and when should it alert you?':'What should Bob remind you about?'} placeholderTextColor={colors.muted} style={[s.input,s.multiline]}/>
     </View>
     {kind==='check'&&<View style={s.field}>
      <Text typography="ui" style={s.label}>Auto-pause on failure</Text>
      <SectionSegments label="Failure tolerance" options={[{value:'3',label:'After 3 failures'},{value:'1',label:'First failure'}]} value={failureThreshold} onChange={setFailureThreshold}/>
     </View>}
     {!!error&&<Text typography="ui" accessibilityLiveRegion="polite" style={s.error}>{error}</Text>}
     <Pressable accessibilityRole="button" accessibilityLabel="Ask Bob in chat instead" onPress={()=>{onClose();onAskBob(job?`Update schedule ${job.id}. Please get its latest revision first. Changes: `:'Create a schedule: ');}} style={s.chatLink}>
      <Text typography="ui" style={s.chatLinkText}>Or ask Bob in chat instead →</Text>
     </Pressable>
    </ScrollView>
   }</SectionBody>
  </AnimatedSafeAreaView>
 </KeyboardAvoidingView></MenuTheme>:null;
 const hosted=useOverlayHost(visible,transition.mounted,overlay,()=>{if(!saving)onClose();});
 return hosted?null:overlay;
}

const styles=themed(({colors,menuChrome,shadows})=>StyleSheet.create({
 overlay:{position:'absolute',top:0,bottom:0,left:0,right:0,zIndex:50,justifyContent:'flex-end'},
 sheet:{...menuChrome.card,...shadows.popup,maxHeight:'90%',flexShrink:1,backgroundColor:colors.background},
 body:{flex:undefined,flexShrink:1},
 scroll:{flexGrow:0,flexShrink:1,minHeight:0},
 content:{paddingHorizontal:16,paddingTop:8,gap:14},
 field:{gap:6},
 label:{fontSize:13,lineHeight:18,fontWeight:'600',color:colors.muted},
 hint:{fontSize:12,lineHeight:18,color:colors.muted},
 input:{...menuChrome.input,minHeight:48,paddingHorizontal:12,paddingVertical:10,fontSize:15,color:colors.foreground},
 multiline:{minHeight:96},
 presets:{flexDirection:'row',flexWrap:'wrap',gap:8},
 chip:{...menuButtonChrome({colors,shadows}).pill,minHeight:38,paddingHorizontal:12,paddingVertical:6},
 chipSelected:{...menuButtonChrome({colors,shadows}).selected},
 chipText:{fontSize:13,lineHeight:18,color:colors.foreground},
 chipTextSelected:{fontWeight:'600'},
 error:{fontSize:13,lineHeight:20,color:colors.danger},
 chatLink:{minHeight:44,justifyContent:'center',alignSelf:'flex-start'},
 chatLinkText:{fontSize:13,lineHeight:20,color:colors.muted},
}));

export const ScheduleEditorSheet=withMenuTheme(ScheduleEditorSheetContent);
