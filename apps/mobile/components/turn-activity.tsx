import React,{memo,useEffect,useRef,useState} from 'react';
import {Animated,AppState,FlatList,Modal,Pressable,StyleSheet,View,type NativeScrollEvent,type NativeSyntheticEvent} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {ArrowDown,Brain,ChevronDown,ChevronRight,Puzzle,Users,X,AlertCircle} from 'lucide-react-native';
import {actionStepCount,type TurnActivity,type TurnStep} from '../turn-activity';
import {useTheme} from '../theme';
import {activityTones} from '../theme-tokens';
import {MenuTheme,useMenuTheme} from '../menu-theme';
import {useAppMotion} from '../app-motion';
import {Text} from './app-text';
import {useModalTransition} from './modal-transition';
import {useOverlayHost} from './overlay-host';
import {safeAgentMascot,type AgentMascot} from '../agent-mascot';
import {PixelMascot} from './pixel-mascot';

const validTime=(time?:number):time is number=>time!==undefined&&Number.isFinite(time)&&time>=0;
function duration(activity:TurnActivity,now?:number){
 const end=activity.running?now:activity.endedAt;
 if(!validTime(activity.startedAt)||!validTime(end)||end<activity.startedAt)return undefined;
 const seconds=Math.floor((end-activity.startedAt)/1000);
 return seconds<60?`${seconds}s`:`${Math.floor(seconds/60)}m ${seconds%60}s`;
}
const countLabel=(count:number)=>count>0?`${count} ${count===1?'step':'steps'}`:undefined;

const isMetadataStep=(step:TurnStep):boolean=>/:status:(?:session|context|rollover)$/.test(step.id);

function formatStepHeadline(step:TurnStep):string{
 if(step.kind==='reasoning')return step.subtitle?`Thinking · ${step.subtitle}`:'Thinking…';
 if(step.subtitle&&!step.text.endsWith(step.subtitle))return `${step.text} · ${step.subtitle}`;
 return step.text;
}

function tidyHeadline(text:string):string{
 return text.replace(/[`*_~]+/g,'').replace(/\s+/g,' ').trim();
}

export function liveHeadline(activity:TurnActivity):string{
 if(activity.label)return tidyHeadline(activity.label)||'Working…';
 const steps=activity.steps.filter(step=>!isMetadataStep(step));
 const activeAction=[...steps].reverse().find(s=>s.kind!=='reasoning'&&s.status==='running');
 if(activeAction)return tidyHeadline(formatStepHeadline(activeAction))||'Working…';
 const activePlan=activity.plan?.entries.find(item=>item.status==='in_progress');
 if(activePlan)return tidyHeadline(activePlan.text)||'Working…';
 const activeReasoning=[...steps].reverse().find(s=>s.kind==='reasoning'&&s.status==='running');
 if(activeReasoning)return tidyHeadline(formatStepHeadline(activeReasoning))||'Thinking…';
 const last=steps.at(-1);
 if(last)return tidyHeadline(formatStepHeadline(last))||'Working…';
 return 'Working…';
}

/** No clock in transcript rows: only the open timeline owns a live timer. */
export const TurnActivityRow=memo(function TurnActivityRow({activity,onPress,mascot,animate=true}:{activity:TurnActivity;onPress:()=>void;mascot?:AgentMascot|null;animate?:boolean}){
 const {colors,scheme}=useTheme();
 const elapsed=duration(activity),count=countLabel(actionStepCount(activity.steps));
 const label=activity.running
  ?liveHeadline(activity)
  :activity.label||(elapsed?`Worked for ${elapsed}`:'Activity');
 const summary=[label,activity.running||activity.label?elapsed:undefined,count,activity.partial?'Partial':undefined].filter(Boolean).join(' · ');
 const validMascot=activity.running?safeAgentMascot(mascot):undefined;
 return <Pressable testID="turn-activity-row" accessibilityRole="button" accessibilityLabel={summary} accessibilityHint="Opens activity steps" onPress={onPress} style={styles.trigger}>
  {activity.running?(validMascot?<PixelMascot testID="turn-activity-mascot" mascot={validMascot} state="working" size={24} animate={animate}/>:<View style={[styles.liveDot,{backgroundColor:activityTones[scheme].done.ink}]}/>):activity.label?<AlertCircle size={17} color={activity.label==='Failed'?colors.danger:colors.muted}/>:<Brain size={17} color={colors.muted}/>}
  <Text typography="ui" numberOfLines={2} style={[styles.triggerText,{color:colors.muted}]}>{summary}</Text>
  <ChevronRight size={16} color={colors.muted}/>
 </Pressable>;
});

const Step=memo(function Step({step,last,onExpand}:{step:TurnStep;last:boolean;onExpand:()=>void}){
 const {colors}=useMenuTheme(),[expanded,setExpanded]=useState(false);
 const failed=step.status==='failed',ink=failed?colors.danger:step.kind==='update'||step.kind==='tool'?colors.foreground:colors.muted;
 const Icon=failed?AlertCircle:step.kind==='agent'?Users:step.kind==='reasoning'?Brain:Puzzle;
 const toggle=()=>{onExpand();setExpanded(value=>!value);};
 return <View style={styles.step} testID={`turn-step-${step.id}`}>
  <View style={styles.rail} accessible={false}>
   {step.kind==='update'&&!failed?<View style={[styles.ring,{borderColor:colors.accent}]}/>:<Icon size={16} color={failed?colors.danger:colors.muted}/>}
   {!last&&<View style={[styles.connector,{backgroundColor:colors.subtle}]}/>}
  </View>
  <View style={styles.stepBody}>
   <Text selectable style={[step.kind==='update'?styles.updateText:styles.toolText,{color:ink}]}>{step.text}</Text>
   {!!step.subtitle&&<Text numberOfLines={4} style={[styles.subtitle,{color:colors.muted}]}>{step.subtitle}</Text>}
   {(step.kind==='agent'||step.status)&&<Text typography="ui" style={[styles.caption,{color:failed?colors.danger:colors.muted}]}>{[step.kind==='agent'?'Agent':undefined,step.status==='unknown'?'Status unknown':step.status].filter(Boolean).join(' · ')}</Text>}
   {!!step.detail&&<>
    <Pressable accessibilityRole="button" accessibilityLabel={`${expanded?'Hide':'Show'} step details`} accessibilityState={{expanded}} onPress={toggle} style={styles.detailsButton}>
     <Text typography="ui" style={[styles.caption,{color:colors.muted}]}>{expanded?'Hide details':'Details'}</Text>
     {expanded?<ChevronDown size={15} color={colors.muted}/>:<ChevronRight size={15} color={colors.muted}/>}
    </Pressable>
    {expanded&&<Text selectable style={[styles.detail,{color:colors.foreground,backgroundColor:colors.surface}]}>{step.detail}</Text>}
   </>}
  </View>
 </View>;
});

function Timeline({activity}:{activity:TurnActivity}){
 const {colors,scheme}=useMenuTheme(),motion=useAppMotion();
 const [now,setNow]=useState(Date.now),[foreground,setForeground]=useState(AppState.currentState==='active');
 const [planExpanded,setPlanExpanded]=useState(false);
 const list=useRef<FlatList<TurnStep>>(null),following=useRef(activity.running),dragging=useRef(false),[behind,setBehind]=useState(false);
 const metrics=useRef({height:0,viewport:0,offset:0});
 const updateBehind=()=>{const {height,viewport,offset}=metrics.current;if(viewport>0)setBehind(height-offset-viewport>48);};
 useEffect(()=>{const sub=AppState.addEventListener('change',state=>setForeground(state==='active'));return()=>sub.remove();},[]);
 useEffect(()=>{
  if(!activity.running||!validTime(activity.startedAt)||!foreground)return;
  setNow(Date.now());
  const timer=setInterval(()=>setNow(Date.now()),1000);
  return()=>clearInterval(timer);
 },[activity.running,activity.startedAt,foreground]);
 const elapsed=duration(activity,now);
 const scroll=(event:NativeSyntheticEvent<NativeScrollEvent>)=>{
  const {contentSize,contentOffset,layoutMeasurement}=event.nativeEvent;
  metrics.current={height:contentSize.height,viewport:layoutMeasurement.height,offset:contentOffset.y};
  const near=contentSize.height-contentOffset.y-layoutMeasurement.height<=48;
  // Only an owner's gesture can re-enable follow; reflow and programmatic
  // scroll events (including detail expansion) must never steal the viewport.
  if(dragging.current)following.current=near;
  updateBehind();
 };
 const pause=()=>{following.current=false;};
 const plan=activity.plan;
 const planDone=plan?.entries.filter(item=>item.status==='completed').length;
 return <View style={styles.timeline}>
  <View style={styles.meta}>
   {activity.running&&<View testID="turn-activity-live" style={[styles.liveDot,{backgroundColor:activityTones[scheme].done.ink}]}/>}
   <Text typography="ui" testID="turn-activity-meta" style={[styles.caption,{color:colors.muted}]}>{[activity.running?'In progress':activity.label||'Finished',activity.sessionOrigin==='new'?'New session':activity.sessionOrigin==='recovered-from-handoff'?'Recovered from handoff':undefined,activity.contextCaption,elapsed,countLabel(actionStepCount(activity.steps)),activity.partial?'Partial activity':undefined].filter(Boolean).join(' · ')}</Text>
  </View>
  {plan&&<Pressable accessibilityRole="button" accessibilityLabel={planExpanded?'Hide agent plan':'Show agent plan'} accessibilityState={{expanded:planExpanded}}
   onPress={()=>{if(!planExpanded){pause();list.current?.scrollToOffset({offset:0,animated:false});}setPlanExpanded(v=>!v);}} style={styles.planToggle}>
   <Text typography="ui" style={[styles.toolText,{color:colors.foreground}]}>{`Agent plan · ${planDone}/${plan.entries.length} done${plan.truncated?' (shown)':''}`}</Text>
   {planExpanded?<ChevronDown size={16} color={colors.muted}/>:<ChevronRight size={16} color={colors.muted}/>}
  </Pressable>}
  <FlatList ref={list} testID="turn-activity-list" data={activity.steps} keyExtractor={step=>step.id} initialNumToRender={20} maxToRenderPerBatch={20} style={styles.list} contentContainerStyle={styles.listContent}
   renderItem={({item,index})=><Step step={item} last={index===activity.steps.length-1} onExpand={pause}/>}
   ListHeaderComponent={plan&&planExpanded?<View style={styles.planRows}>
    {!activity.running&&<Text typography="ui" style={[styles.caption,{color:colors.muted}]}>Last reported plan</Text>}
    {plan.entries.map((item,index)=><View key={index} style={styles.planItem}>
     <Text style={[styles.toolText,{color:colors.foreground}]}>{item.text}</Text>
     <Text typography="ui" style={[styles.caption,{color:colors.muted}]}>{item.status==='completed'?'Done':item.status==='in_progress'?'In progress':'Pending'}</Text>
    </View>)}
    {plan.truncated&&<Text typography="ui" style={[styles.caption,{color:colors.muted}]}>Showing the first 20 items.</Text>}
   </View>:undefined}
   ListEmptyComponent={!planExpanded||!plan?<Text style={[styles.toolText,{color:colors.muted}]}>No public activity steps available.</Text>:undefined}
   onScrollBeginDrag={()=>{dragging.current=true;following.current=false;}}
   onScrollEndDrag={()=>{dragging.current=false;}} onMomentumScrollBegin={()=>{dragging.current=true;}} onMomentumScrollEnd={event=>{scroll(event);dragging.current=false;}}
   onScroll={scroll} scrollEventThrottle={100}
   onLayout={event=>{metrics.current.viewport=event.nativeEvent.layout.height;updateBehind();}}
   onContentSizeChange={(_width,height)=>{metrics.current.height=height;if(following.current&&!dragging.current)list.current?.scrollToEnd({animated:false});else updateBehind();}}
  />
  {behind&&<Pressable testID="turn-activity-latest" accessibilityRole="button" accessibilityLabel="Go to latest activity" onPress={()=>{following.current=true;dragging.current=false;setBehind(false);list.current?.scrollToEnd({animated:motion});}} style={[styles.latest,{backgroundColor:colors.surface,borderColor:colors.border}]}>
   <ArrowDown size={16} color={colors.foreground}/><Text typography="ui" style={styles.toolText}>Latest activity</Text>
  </Pressable>}
 </View>;
}

export function TurnActivitySheet({activity,onClose}:{activity?:TurnActivity;onClose:()=>void}){
 const {colors}=useMenuTheme(),open=!!activity,transition=useModalTransition(open);
 const overlay=transition.mounted?<MenuTheme><SafeAreaView edges={['top','bottom','left','right']} pointerEvents={open?'auto':'none'} accessibilityElementsHidden={!open} importantForAccessibility={open?'auto':'no-hide-descendants'} style={styles.overlay}>
  <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:'#00000066'},transition.backdrop]}/>
  <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Dismiss activity" onPress={onClose}/>
  <Animated.View testID="turn-activity-sheet" accessibilityViewIsModal onAccessibilityEscape={onClose} style={[styles.sheet,{backgroundColor:colors.background,borderColor:colors.subtle},transition.panel]}>
   <View accessible={false} style={[styles.handle,{backgroundColor:colors.border}]}/>
   <View style={styles.header}>
    <Text accessibilityRole="header" style={styles.title}>Activity</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="Close activity" onPress={onClose} style={styles.close}><X size={22} color={colors.foreground}/></Pressable>
   </View>
   {activity&&<Timeline key={activity.id} activity={activity}/>}
  </Animated.View>
 </SafeAreaView></MenuTheme>:null;
 const hosted=useOverlayHost(open,transition.mounted,overlay,onClose);
 return hosted?null:<Modal transparent visible={transition.mounted} animationType="none" onRequestClose={onClose}>{overlay}</Modal>;
}

const styles=StyleSheet.create({
 trigger:{flexDirection:'row',alignItems:'center',gap:7,minHeight:48,paddingHorizontal:4,paddingVertical:8,maxWidth:'100%'},
 triggerText:{fontSize:14,flex:1,minWidth:0,flexShrink:1},
 liveDot:{width:8,height:8,borderRadius:4,flexShrink:0},
 overlay:{flex:1,justifyContent:'flex-end'},
 sheet:{height:'90%',width:'100%',maxWidth:640,alignSelf:'center',borderTopLeftRadius:24,borderTopRightRadius:24,borderWidth:StyleSheet.hairlineWidth,overflow:'hidden'},
 handle:{width:36,height:4,borderRadius:2,alignSelf:'center',marginTop:8},
 header:{flexDirection:'row',alignItems:'center',gap:8,paddingLeft:20,paddingRight:8},
 title:{fontSize:22,fontWeight:'600',flex:1,minWidth:0,paddingVertical:12},
 close:{minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center'},
 timeline:{flex:1,minHeight:0},meta:{flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:20,paddingTop:4,paddingBottom:16},
 caption:{fontSize:13,flexShrink:1},list:{flex:1},listContent:{paddingHorizontal:20,paddingBottom:24},
 planToggle:{minHeight:48,paddingHorizontal:20,flexDirection:'row',alignItems:'center',gap:8},planRows:{paddingBottom:16,gap:8},planItem:{gap:3},
 step:{flexDirection:'row',gap:12},rail:{width:20,alignItems:'center',paddingTop:5},
 ring:{width:10,height:10,borderRadius:5,borderWidth:2,marginTop:2},connector:{width:1,flex:1,marginTop:6,marginBottom:5},
 stepBody:{flex:1,minWidth:0,paddingBottom:20,gap:4},updateText:{fontSize:16},toolText:{fontSize:14,fontWeight:'500',flexShrink:1},subtitle:{fontSize:13,flexShrink:1},
 detailsButton:{minHeight:48,flexDirection:'row',alignItems:'center',gap:6,alignSelf:'flex-start'},
 detail:{fontSize:14,padding:12,borderRadius:12},
 latest:{alignSelf:'center',maxWidth:'90%',flexDirection:'row',alignItems:'center',gap:8,minHeight:48,paddingHorizontal:18,paddingVertical:10,borderWidth:1,borderRadius:26,marginBottom:12},
});
