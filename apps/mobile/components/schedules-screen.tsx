import {withMenuTheme} from '../menu-theme';
import {MotionSurface} from './motion-surface';
import {menuButtonChrome} from '../menu-button-style';
import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Alert,AppState,FlatList,Pressable,StyleSheet,View} from 'react-native';
import {Clock3,RefreshCw} from 'lucide-react-native';
import {v4 as uuid} from 'uuid';
import {Text} from './app-text';
import {EmptyState} from './empty-state';
import {IconBadge,KineticProgressBar,KineticStatusBadge} from './kinetic-chrome';
import {RoundAction,SectionHeading,SectionActions,SectionBody,SectionViewport,SectionSegments,SectionAction} from './section-ui';
import {ScheduleEditorSheet,describeCron} from './schedule-editor-sheet';
import {themed,useTheme,useThemedValue} from '../theme';

export type ScheduleJob={id:string;revision:number;conversationId:number;title:string;kind:'reminder'|'check';text:string;timezone:string;firstRunAt:number;intervalMs?:number;cron?:string;maxRuns:number;stopOnMatch:boolean;failureThreshold?:number;consecutiveFailures?:number;skills?:string[];model?:{provider:string;modelId:string};state:'active'|'paused'|'finished'|'cancelled';nextRunAt?:number;runs:number;health?:string;history:{number:number;dueAt:number;startedAt:number;finishedAt?:number;outcome:string;message?:string;lateByMs:number}[]};
export function scheduleTime(at:number|undefined,zone:string){if(at===undefined)return '—';try{return new Intl.DateTimeFormat(undefined,{timeZone:zone,month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',timeZoneName:'short'}).format(at);}catch{return new Date(at).toISOString();}}
export function scheduleFrequency(job:ScheduleJob){
 if(job.cron)return describeCron(job.cron);
 if(!job.intervalMs)return 'One-off';
 const seconds=job.intervalMs/1000,[count,unit]=seconds%86400===0?[seconds/86400,'day']:seconds%3600===0?[seconds/3600,'hour']:seconds%60===0?[seconds/60,'minute']:[seconds,'second'];
 return `Every ${count} ${unit}${count===1?'':'s'} (elapsed)`;
}
function scheduleNextSummary(job:ScheduleJob,running:boolean,last?:ScheduleJob['history'][number]){
 if(running&&last)return `Running since ${scheduleTime(last.startedAt,job.timezone)}`;
 if(job.nextRunAt!==undefined)return `Next: ${scheduleTime(job.nextRunAt,job.timezone)}`;
 return job.state==='paused'?'Next: Paused':'Next: None';
}
function scheduleLastSummary(job:ScheduleJob,running:boolean,last?:ScheduleJob['history'][number]){
 if(running&&last){
  const prev=job.history.length>1?job.history[job.history.length-2]:undefined;
  return prev?`Last: ${prev.outcome.replaceAll('_',' ')} · ${scheduleTime(prev.finishedAt??prev.startedAt,job.timezone)}`:`Run #${last.number} in progress · ${job.runs}/${job.maxRuns} completed`;
 }
 if(last)return `Last: ${last.outcome.replaceAll('_',' ')} · ${scheduleTime(last.finishedAt??last.startedAt,job.timezone)}`;
 return 'Last: Not run yet';
}
function Action({label,onPress,disabled=false}:{label:string;onPress:()=>void;disabled?:boolean}){
 const s=useThemedValue(sTheme);
return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[s.action,disabled&&{opacity:0.4}]}><Text typography="ui" style={s.actionText}>{label}</Text></Pressable>;}
export function ScheduleReceipt({job,onOpen}:{job?:ScheduleJob;onOpen:()=>void}){
 const {colors}=useTheme();
 const s=useThemedValue(sTheme);

 return <Pressable accessibilityRole="button" accessibilityLabel={job?`View schedule ${job.title}`:'View schedules'} onPress={onOpen} style={s.receipt}><View style={{flexDirection:'row',gap:10,alignItems:'center'}}><IconBadge size={32} radius={16} active={job?.state==='active'}><Clock3 size={17} color={colors.foreground}/></IconBadge><Text style={[s.title,{flex:1}]}>{job?.title??'Schedule saved'}</Text></View>{job&&<><Text style={s.caption}>{job.state==='active'&&job.health==='needs_attention'?'Needs attention':job.state[0].toUpperCase()+job.state.slice(1)} · {scheduleFrequency(job)}</Text>{job.history.at(-1)?.outcome==='running'?<Text style={s.body}>Running since {scheduleTime(job.history.at(-1)!.startedAt,job.timezone)}</Text>:job.nextRunAt!==undefined&&<Text style={s.body}>Next: {scheduleTime(job.nextRunAt,job.timezone)}</Text>}</>}<Text style={s.caption}>View schedule & controls</Text></Pressable>;
}
export function ScheduleAlert({data,onOpen}:{data:unknown;onOpen:()=>void}){
 const s=useThemedValue(sTheme);

 const value=data&&typeof data==='object'?data as {title?:unknown;text?:unknown}:{};
 return <View style={s.receipt}><Text style={s.caption}>Scheduled result</Text><Text style={s.title}>{typeof value.title==='string'?value.title:'Schedule'}</Text><Text selectable style={s.body}>{typeof value.text==='string'?value.text:'Open schedules to inspect this result.'}</Text><Action label="View schedules" onPress={onOpen}/></View>;
}
type Request=(path:string,method?:string,body?:unknown,signal?:AbortSignal)=>Promise<any>;
function SchedulesScreenContent({menu,visible,conversationId,request,onCompose,onOpenChat,onBack}:{menu?:React.ReactNode;visible:boolean;conversationId?:number;request:Request;onCompose:(text:string)=>void;onOpenChat:(id:number)=>void;onBack?:()=>void}){
 const {colors}=useTheme();
 const s=useThemedValue(sTheme);

 const api=useRef(request);api.current=request;
 const [jobs,setJobs]=useState<ScheduleJob[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState(''),[expanded,setExpanded]=useState(''),[tab,setTab]=useState<'active'|'paused'|'finished'>('active');
 const [editor,setEditor]=useState<{open:boolean;job?:ScheduleJob}>({open:false});
 const mounted=useRef(true),generation=useRef(0),pending=useRef(0),readAbort=useRef<AbortController|undefined>(undefined),mutating=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;generation.current++;readAbort.current?.abort();};},[]);
 async function refresh(){
  if(pending.current||mutating.current)return;
  const ticket=++generation.current,controller=new AbortController();pending.current=ticket;readAbort.current=controller;
  let timeout:ReturnType<typeof setTimeout>|undefined;
  let cancel=()=>{};
  const deadline=new Promise<never>((_resolve,reject)=>{
   cancel=()=>reject(Error('Schedule read cancelled.'));
   controller.signal.addEventListener('abort',cancel,{once:true});
   timeout=setTimeout(()=>{
    // Reject first: even a transport which ignores abort cannot retain admission.
    reject(Error('Schedule read timed out. Refresh to try again.'));
    controller.abort();
   },15000);
  });
  try{const value=await Promise.race([api.current('schedules','GET',undefined,controller.signal),deadline]);if(!Array.isArray(value.jobs))throw Error('Invalid schedule response');if(mounted.current&&ticket===generation.current){setJobs(value.jobs);setError('');}}
  catch(e){if(mounted.current&&ticket===generation.current)setError(String((e as Error).message??e));}
  finally{clearTimeout(timeout);controller.signal.removeEventListener('abort',cancel);if(pending.current===ticket)pending.current=0;if(readAbort.current===controller)readAbort.current=undefined;if(mounted.current&&ticket===generation.current)setLoading(false);}
 }
 useEffect(()=>{
  if(!visible)return;void refresh();
  const timer=setInterval(()=>{if(AppState.currentState==='active')void refresh();},10000),listener=AppState.addEventListener('change',state=>{if(state==='active')void refresh();});
  return()=>{clearInterval(timer);listener.remove();generation.current++;readAbort.current?.abort();readAbort.current=undefined;pending.current=0;};
 },[visible]);
 async function change(job:ScheduleJob,action:'pause'|'resume'|'cancel'|'run_now'){
  if(mutating.current)return;mutating.current=true;setBusy(job.id);setError('');generation.current++;readAbort.current?.abort();readAbort.current=undefined;pending.current=0;
  try{await api.current('schedules','POST',{requestId:uuid(),operation:{action,id:job.id,expectedRevision:job.revision}});if(mounted.current){const value=await api.current('schedules');if(mounted.current){setJobs(value.jobs);setError('');}}}
  catch(e){if(mounted.current)setError(`${String((e as Error).message??e)} Refresh to check the saved state before trying again.`);}
  finally{mutating.current=false;if(mounted.current)setBusy('');}
 }
 if(!visible)return null;
 const filtered=jobs.filter(j=>tab==='finished'?j.state==='finished'||j.state==='cancelled':j.state===tab);
 return <MotionSurface active={visible} style={s.screen} testID="schedules-screen"><SectionViewport><SectionHeading title="Schedules"/>
  <SectionBody fadeTop={false} footer={<SectionActions overlay menu={menu} onBack={onBack}><RoundAction icon={RefreshCw} label="Refresh schedules" disabled={!!busy} onPress={()=>void refresh()}/><SectionAction text="Create" label="Create a schedule in chat" primary onPress={()=>{if(conversationId)setEditor({open:true});else onCompose('Create a schedule: ');}}/></SectionActions>}>{clearance=><View style={s.bodyRegion}>
  <SectionSegments wrap label="Schedule filters" options={[{value:'active',label:'Active'},{value:'paused',label:'Paused'},{value:'finished',label:'Finished'}]} value={tab} onChange={setTab} style={s.tabs}/>
  {loading?<ActivityIndicator accessibilityLabel="Loading schedules" style={{padding:24}} color={colors.foreground}/>:<FlatList style={s.bodyRegion} data={filtered} keyExtractor={j=>j.id} contentContainerStyle={[s.list,{paddingBottom:clearance+32}]} showsVerticalScrollIndicator={false} extraData={`${expanded}:${busy}`} ListHeaderComponent={error?<View style={s.notice}><Text typography="ui" accessibilityLiveRegion="polite" style={s.body}>{error}</Text><Action label="Refresh saved state" onPress={()=>void refresh()}/></View>:undefined} ListEmptyComponent={<EmptyState icon={Clock3} title={tab==='active'?'Nothing scheduled':tab==='paused'?'No paused schedules':'No finished schedules'} description={tab==='active'?'Create a reminder or recurring check.':'Paused and completed schedules appear here.'}/>} renderItem={({item:job})=>{
   const last=job.history.at(-1),open=expanded===job.id,running=last?.outcome==='running',attention=job.health==='needs_attention';
   return <View style={[s.card,running&&{borderColor:`${colors.accent}66`},!running&&attention&&{borderColor:'#F59E0B66'}]}><KineticProgressBar active={running}/><Pressable accessibilityRole="button" accessibilityLabel={`${job.title}, ${job.state}. ${open?'Hide':'Show'} details`} accessibilityState={{expanded:open}} onPress={()=>setExpanded(open?'':job.id)} style={s.summary}><View style={{flexDirection:'row',alignItems:'center',gap:8}}>{running?<KineticStatusBadge mode="working" size={22}/>:attention?<KineticStatusBadge mode="attention" size={22}/>:null}<Text typography="ui" style={[s.title,{flex:1}]}>{job.title}</Text></View><Text typography="ui" style={s.caption}>{attention?'Needs attention':job.state} · {job.kind==='check'?'Read-only check':'Reminder'}</Text><Text typography="ui" style={s.body}>{scheduleNextSummary(job,running,last)}</Text><Text typography="ui" style={s.caption}>{scheduleLastSummary(job,running,last)}</Text></Pressable>
    <View style={s.actions}>{(job.state==='active'||job.state==='paused')&&!running&&<Action label={busy===job.id?'Starting…':'Run now'} disabled={!!busy} onPress={()=>void change(job,'run_now')}/>}{job.state==='active'&&<Action label={busy===job.id?'Saving…':'Pause'} disabled={!!busy} onPress={()=>void change(job,'pause')}/>}{job.state==='paused'&&<Action label={busy===job.id?'Saving…':'Resume'} disabled={!!busy} onPress={()=>void change(job,'resume')}/>}{(job.state==='active'||job.state==='paused')&&<Action label="Cancel" disabled={!!busy} onPress={()=>Alert.alert('Cancel schedule?',`Stop future runs of “${job.title}”. In-flight checks will be asked to stop. Saved history is kept.`,[{text:'Keep schedule',style:'cancel'},{text:'Cancel schedule',style:'destructive',onPress:()=>void change(job,'cancel')}])}/>}</View>
    {open&&<View style={s.details}><Text typography="ui" style={s.caption}>{scheduleFrequency(job)}</Text><Text typography="ui" style={s.caption}>{last?`Last run: ${last.outcome.replaceAll('_',' ')}`:'Not run yet'} · {job.runs}/{job.maxRuns} runs</Text><Text typography="ui" selectable style={s.body}>{job.text}</Text>{!!job.skills?.length&&<Text typography="ui" style={s.caption}>Skills: {job.skills.join(', ')}</Text>}{!!job.model&&<Text typography="ui" style={s.caption}>Model: {job.model.modelId}</Text>}<Text typography="ui" style={s.caption}>Timezone: {job.timezone}{'\n'}{job.kind==='check'?`On match: ${job.stopOnMatch?'stop':'continue'}. Pauses after ${job.failureThreshold??1} consecutive ${(job.failureThreshold??1)===1?'failure':'failures'}. Checks may use model tokens.`:'Reminders do not use model inference.'}{'\n'}After downtime: catch up once; skip missed intervals. Runs do not overlap.</Text><Text selectable style={s.caption}>ID: {job.id}{'\n'}Revision: {job.revision}</Text><Text typography="ui" style={s.caption}>Results are saved in the source chat. Phone notices use Android background polling and may be delayed or unavailable; delivery is not confirmed here.</Text><View style={s.actions}><Action label="Open source chat" onPress={()=>onOpenChat(job.conversationId)}/>{(job.state==='active'||job.state==='paused')&&conversationId&&<Action label="Edit" onPress={()=>setEditor({open:true,job})}/>}{(job.state==='active'||job.state==='paused')&&<Action label="Edit in chat" onPress={()=>onCompose(`Update schedule ${job.id}. Please get its latest revision first. Changes: `)}/>}</View><Text typography="ui" style={s.title}>Recent runs</Text>{job.history.length===0?<Text typography="ui" style={s.caption}>No runs yet.</Text>:[...job.history].reverse().map(run=><View key={run.number} style={s.run}><Text typography="ui" style={s.body}>#{run.number} · {run.outcome.replaceAll('_',' ')}</Text><Text typography="ui" style={s.caption}>{scheduleTime(run.startedAt,job.timezone)}{run.lateByMs>=60000?` · ${Math.floor(run.lateByMs/60000)} min late`:''}</Text>{!!run.message&&<Text typography="ui" selectable style={s.body}>{run.message}</Text>}</View>)}</View>}
   </View>;
  }}/>}
  </View>
  }</SectionBody>
  <ScheduleEditorSheet visible={editor.open} job={editor.job} conversationId={conversationId} request={(path,method,body)=>api.current(path,method,body)} onClose={()=>setEditor({open:false})} onSaved={()=>void refresh()} onAskBob={onCompose}/>
 </SectionViewport></MotionSurface>;
}
const sTheme=themed(({colors,menuChrome,shadows})=>StyleSheet.create({bodyRegion:{flex:1,minHeight:0},screen:{position:'absolute',top:0,bottom:0,left:0,right:0,zIndex:25,backgroundColor:colors.background},tabs:{marginHorizontal:16},list:{padding:16,gap:12,paddingBottom:32},notice:{paddingVertical:4,gap:12},card:{...menuChrome.card,position:'relative',overflow:'hidden',padding:8},receipt:{...menuChrome.card,padding:16,gap:8},summary:{minHeight:48,paddingHorizontal:8,paddingTop:12,paddingBottom:8,gap:4},title:{fontSize:17,lineHeight:25,fontWeight:'600',color:colors.foreground},body:{fontSize:15,lineHeight:23,color:colors.body},caption:{fontSize:13,lineHeight:21,color:colors.muted},actions:{flexDirection:'row',flexWrap:'wrap',gap:8,paddingHorizontal:12,paddingBottom:8},action:{...menuButtonChrome({colors,shadows}).pill,minHeight:48,maxWidth:'100%',flexShrink:1,paddingHorizontal:12,paddingVertical:8,justifyContent:'center'},actionText:{...menuButtonChrome({colors,shadows}).label,fontSize:15,lineHeight:23,fontWeight:'500',color:colors.foreground},details:{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.subtle,paddingHorizontal:8,paddingTop:16,paddingBottom:16,gap:16},run:{paddingTop:8,gap:4}}));

export const SchedulesScreen=withMenuTheme(SchedulesScreenContent);
