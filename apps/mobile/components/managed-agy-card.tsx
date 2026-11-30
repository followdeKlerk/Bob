import React,{useEffect,useRef,useState} from 'react';
import {Pressable,StyleSheet,View} from 'react-native';
import {Text} from './app-text';
import {KineticProgressBar,KineticStatusBadge} from './kinetic-chrome';
import {useTheme} from '../theme';
export type ManagedAgyApproval={
 id:string;kind:string;details:string;expiresAt:number;status:string;choice?:string;
 options:{optionId:string;name:string;kind:string}[];
 review?:{status:'bob'|'owner'|'decided';reason?:string;model?:{provider:string;modelId:string}};
 decision?:{actor:'bob'|'owner';optionId:string;reason:string;at:number};
};
export type ManagedAgyRun={id:string;role:string;cwd:string;prompt:string;previousRun?:string;status:string;output:string;progress:string;error?:string;stopReason?:string;expiresAt:number;canRespond:boolean;reviewBudget?:{limit:number;used:number;exhausted?:boolean};approval?:ManagedAgyApproval};
/** All AGY strings are untrusted plain text, never HTML, links or executable actions. */
export function ManagedAgyControls({run,respond}:{run:ManagedAgyRun;respond:(value:object)=>Promise<unknown>}){
 const {colors,menuChrome}=useTheme(),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[now,setNow]=useState(Date.now());
 const lock=useRef(false),mounted=useRef(true);
 const running=['approval','running'].includes(run.status),a=run.approval;
 const pending=running&&a?.status==='pending'&&!a.decision&&a.expiresAt>now&&run.expiresAt>now;
 // Do not flash an owner prompt while Bob is reviewing or once decided; preserve legacy approvals with no review field.
 const needsOwnerDecision=pending&&(!a.review||a.review.status==='owner');
 const liveState=useRef({running,canRespond:run.canRespond,approvalId:a?.id,needsOwnerDecision});
 liveState.current={running,canRespond:run.canRespond,approvalId:a?.id,needsOwnerDecision};
 useEffect(()=>{setMessage('');},[run.id,a?.id]);
 useEffect(()=>{mounted.current=true;const timer=running&&a?.status==='pending'?setInterval(()=>setNow(Date.now()),1000):undefined;return()=>{mounted.current=false;if(timer)clearInterval(timer);};},[running,a?.id,a?.status]);
 const send=async(value:{runId:string;action:'choose'|'cancel';approvalId?:string;optionId?:string})=>{
  const cur=liveState.current;
  if(lock.current||!cur.running||!cur.canRespond)return;
  if(value.action==='choose'&&(!cur.needsOwnerDecision||cur.approvalId!==value.approvalId))return;
  lock.current=true;setBusy(true);setMessage('');
  try{
   await respond(value);
   if(mounted.current)setMessage('Decision received. Status will refresh.');
  }catch(err){
   const text=err instanceof Error?err.message:'';
   if(mounted.current)setMessage(/already decided|409/i.test(text)?'Already decided. Status will refresh.':'Could not confirm the decision. No automatic retry; inspect refreshed status before acting again.');
  }finally{lock.current=false;if(mounted.current)setBusy(false);}
 };
 // Completed/history runs have no presentation, not even an empty card.
 if(!running||(!needsOwnerDecision&&!run.canRespond))return null;
 const cardBorder=needsOwnerDecision?'#F59E0B66':`${colors.accent}66`;
 return <View testID="managed-agy-controls" style={{position:'relative',overflow:'hidden',borderRadius:20,borderWidth:1,borderColor:cardBorder,backgroundColor:colors.surface,padding:14,gap:10}}>
  <KineticProgressBar active={running} tint={needsOwnerDecision?'#F59E0B':colors.accent} inset={14}/>
  {needsOwnerDecision&&a&&<>
   <View style={{flexDirection:'row',alignItems:'center',gap:10}}>
    <KineticStatusBadge mode="attention"/>
    <View style={{flex:1,minWidth:0,gap:2}}>
     <Text style={{color:colors.foreground,fontSize:15,fontWeight:'600'}}>AGY requests permission (untrusted details)</Text>
     <Text style={{color:colors.muted,fontSize:13}}>External unsandboxed {run.role==='reviewer'?'reviewer (not enforced read-only)':'worker'} · {run.cwd}</Text>
    </View>
   </View>
   {!!a.review?.reason&&<Text style={{color:colors.muted,fontSize:13}}>{a.review.reason}</Text>}
   <View style={{borderRadius:12,backgroundColor:colors.background,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,padding:10}}>
    <Text selectable style={{color:colors.foreground,fontSize:13}}>{a.details}</Text>
   </View>
   {run.canRespond?a.options.map(o=>{
    const once=['allow_once','reject_once'].includes(o.kind);
    const allow=o.kind==='allow_once';
    return <Pressable key={o.optionId} accessibilityRole="button" accessibilityLabel={`${o.name} (${o.kind})`} disabled={busy||!once} onPress={()=>void send({runId:run.id,approvalId:a.id,action:'choose',optionId:o.optionId})} style={{...menuChrome.control,borderColor:allow?`${colors.accent}88`:colors.border,backgroundColor:allow?colors.selectedSurface:colors.surface,padding:12,minHeight:48,opacity:busy||!once?0.5:1}}>
     <Text style={{color:colors.foreground,fontSize:14,fontWeight:allow?'600':'400'}}>{o.name} · {o.kind}{!once?' — persistent permissions disabled':''}</Text>
    </Pressable>;
   }):<Text style={{color:colors.muted,fontSize:13}}>Only the paired phone that initiated this run can approve.</Text>}
  </>}
  {running&&run.canRespond&&<Pressable accessibilityRole="button" accessibilityLabel="Cancel external AGY run" disabled={busy} onPress={()=>void send({runId:run.id,action:'cancel'})} style={{...menuChrome.control,padding:12,minHeight:48}}><Text style={{color:colors.foreground}}>Cancel AGY run</Text></Pressable>}
  {run.canRespond&&<Text style={{color:colors.muted,fontSize:11}}>Cancellation cannot undo external agent effects.</Text>}
  {!!message&&<Text accessibilityLiveRegion="polite" style={{color:colors.muted,fontSize:13}}>{message}</Text>}
 </View>;
}
