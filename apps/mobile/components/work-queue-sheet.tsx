import React,{useCallback,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Animated,Keyboard,Modal,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {X,ChevronRight} from 'lucide-react-native';
import {MenuTheme,useMenuTheme} from '../menu-theme';
import {menuRadii,themed} from '../theme';
import {Text} from './app-text';
import {TouchTarget} from './touch-target';
import {SectionHeading,SectionActions,SectionAction,RoundAction} from './section-ui';
import {SheetDragHandle,useSheetDrag} from './sheet-drag-handle';
import {useModalTransition} from './modal-transition';
import {useOverlayHost} from './overlay-host';
import type {OutgoingMessage} from '../message-outbox';
import type {WorkQueueSnapshot} from '../work-status';
import type {ConversationContextDisplay} from '../context-usage';
import {z} from 'zod';

const followUps=z.object({backendId:z.string(),conversationId:z.number(),items:z.array(z.object({requestId:z.string().uuid(),text:z.string().max(240)})).max(50),truncated:z.boolean()});
const cancelled=z.object({backendId:z.string(),conversationId:z.number(),status:z.literal('cancelled')});
type FollowUpAccess={scope:string;backendId:string;conversationId:number;request:(method:'GET'|'DELETE',id?:string)=>Promise<unknown>;onCancelled:(id:string)=>void};

function WorkstationFollowUps({access}:{access:FollowUpAccess}){
 const theme=useMenuTheme(),s=useMemo(()=>sTheme(theme),[theme]);
 const [queue,setQueue]=useState<z.infer<typeof followUps>>();
 const [message,setMessage]=useState('');
 const [busy,setBusy]=useState(false);
 const [confirm,setConfirm]=useState<string>();
 const pending=useRef(false),mounted=useRef(true);
 useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 async function run(id?:string){
  if(pending.current)return;
  pending.current=true;setBusy(true);setMessage('');setConfirm(undefined);
  try{
   const raw=await access.request(id?'DELETE':'GET',id);
   if(!mounted.current)return;
   const result=(id?cancelled:followUps).parse(raw);
   if(result.backendId!==access.backendId||result.conversationId!==access.conversationId)throw Error('Wrong queue scope');
   if(id){
    setQueue(previous=>previous?{...previous,items:previous.items.filter(row=>row.requestId!==id)}:undefined);
    setMessage('Follow-up cancelled.');access.onCancelled(id);
   }else if('items' in result)setQueue(result);
  }catch{
   if(!mounted.current)return;
   setQueue(undefined);
   setMessage(id?'Cancellation could not be confirmed. Refresh before trying again.':'Could not load queued follow-ups. This workstation may need a Bob backend update.');
  }finally{pending.current=false;if(mounted.current)setBusy(false);}
 }
 return <View style={s.section}>
  <Text typography="ui" accessibilityRole="header" style={s.sectionTitle}>Workstation follow-ups</Text>
  <Text typography="ui" style={s.caption}>Only follow-ups queued by this device. Messages that have started cannot be cancelled here.</Text>
  <View style={s.actionRow}><SectionAction label={busy?'Checking workstation…':queue?'Refresh follow-ups':'Load queued follow-ups'} disabled={busy} onPress={()=>{void run();}}/></View>
  {!!message&&<Text typography="ui" accessibilityLiveRegion="polite" style={s.caption}>{message}</Text>}
  {!!queue&&!queue.items.length&&<Text typography="ui" style={s.caption}>No queued follow-ups from this device at the last check.</Text>}
  {!!queue?.truncated&&<Text typography="ui" style={s.caption}>Showing the first 50 queued follow-ups.</Text>}
  {queue?.items.map(item=><View key={item.requestId} style={s.card}>
   <Text typography="ui" style={s.primaryText}>{item.text}</Text>
   <View style={s.actionRow}>{confirm===item.requestId?<>
    <SectionAction label="Confirm cancellation" disabled={busy} onPress={()=>{void run(item.requestId);}}/>
    <SectionAction label="Keep follow-up" disabled={busy} onPress={()=>setConfirm(undefined)}/>
   </>:<SectionAction label={`Cancel queued follow-up: ${item.text}`} text="Cancel follow-up" disabled={busy} onPress={()=>setConfirm(item.requestId)}/>}</View>
  </View>)}
 </View>;
}

export type DeliveryCheckState={
 checking?:boolean;
 message?:string;
};

export type WorkQueueSheetProps={
 open:boolean;
 workstation?:string;
 conversationTitle?:string;
 snapshot:WorkQueueSnapshot;
 contextUsage?:ConversationContextDisplay;
 followUpAccess?:FollowUpAccess;
 ordinaryChat:boolean;
 deliveryChecks?:Record<string,DeliveryCheckState>;
 onCheckDelivery?:(item:OutgoingMessage)=>void;
 onRetryOutgoing:(item:OutgoingMessage)=>void;
 onStop:(tree:boolean)=>void;
 onInspectHelper?:(conversationId:number)=>void;
 onClose:()=>void;
};

/** Local send receipts and explicit workstation queue actions are separate. */
export function WorkQueueSheet({open,workstation,conversationTitle,snapshot,contextUsage,followUpAccess,ordinaryChat,deliveryChecks,onCheckDelivery,onRetryOutgoing,onStop,onInspectHelper,onClose}:WorkQueueSheetProps){
 const menuTheme=useMenuTheme();
 const {colors}=menuTheme;
 const s=useMemo(()=>sTheme(menuTheme),[menuTheme]);
 const handlers=useRef({onClose,onCheckDelivery,onRetryOutgoing,onStop,onInspectHelper});
 useLayoutEffect(()=>{handlers.current={onClose,onCheckDelivery,onRetryOutgoing,onStop,onInspectHelper};},[onClose,onCheckDelivery,onRetryOutgoing,onStop,onInspectHelper]);

 const close=useCallback(()=>{
  Keyboard.dismiss();
  handlers.current.onClose();
 },[]);

 const transition=useModalTransition(open);
 const drag=useSheetDrag(close,open);

 const subtitle=[workstation,conversationTitle].filter(Boolean).join(' · ');

 const overlay=useMemo(()=>transition.mounted?<MenuTheme>
  <SafeAreaView
   pointerEvents={open?'auto':'none'}
   accessibilityElementsHidden={!open}
   importantForAccessibility={open?'auto':'no-hide-descendants'}
   style={s.overlay}
  >
   <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:'#00000066'},transition.backdrop]}/>
   <Pressable accessibilityRole="button" accessibilityLabel="Dismiss work and queue" onPress={close} style={StyleSheet.absoluteFill}/>
   <Animated.View
    testID="work-queue-sheet"
    accessibilityViewIsModal
    onAccessibilityEscape={close}
    style={[s.sheet,transition.panel,drag.dragStyle]}
   >
    <SheetDragHandle panHandlers={drag.panHandlers}/>
    <SectionHeading title="Work & queue" subtitle={subtitle||undefined}/>
    <ScrollView
     testID="work-queue-scroll"
     style={s.scroll}
     keyboardShouldPersistTaps="handled"
     contentContainerStyle={s.content}
    >
     <View testID="work-queue-run-status" style={s.card}>
      <Text typography="ui" accessibilityRole="header" style={s.sectionTitle}>Current status</Text>
      <Text typography="ui" accessibilityLiveRegion="polite" style={s.primaryText}>{snapshot.activityText}</Text>
      {ordinaryChat&&(snapshot.busy||snapshot.activeHelperCount>0)&&<View style={s.stopControls}>
       <Text typography="ui" style={s.caption}>Stopping does not undo completed actions.</Text>
       <View style={s.actionRow}>
        {snapshot.busy&&<SectionAction label="Stop Bob" onPress={()=>{close();handlers.current.onStop(false);}}/>}
        <SectionAction label="Stop Bob and subagents" text="Stop all" onPress={()=>{close();handlers.current.onStop(true);}}/>
       </View>
      </View>}
     </View>

     {!!contextUsage&&(
      <View testID="work-queue-context-usage" accessible={false} style={s.card}>
       <View style={s.itemHeader}>
        <Text typography="ui" accessibilityRole="header" style={s.sectionTitle}>Context usage</Text>
        {contextUsage.badge!=='Not recorded'&&<Text typography="ui" testID="work-queue-context-badge" style={s.modeLabel}>{contextUsage.badge}</Text>}
       </View>
       <Text typography="ui" testID="work-queue-context-headline" style={s.primaryText}>{contextUsage.headline}</Text>
       {contextUsage.ratio!==undefined&&(
        <View
         testID="work-queue-context-bar"
         accessibilityRole="progressbar"
         accessibilityLabel="Last recorded context usage"
         accessibilityValue={{min:0,max:100,now:Math.round(contextUsage.ratio*100)}}
         style={s.meterTrack}
        >
         <View style={[s.meterFill,{width:`${Math.round(contextUsage.ratio*100)}%`}]}/>
        </View>
       )}
       {!!contextUsage.detail&&<Text typography="ui" testID="work-queue-context-detail" style={s.caption}>{contextUsage.detail}</Text>}
       {!!contextUsage.modelNote&&<Text typography="ui" testID="work-queue-context-model-note" style={s.caption}>{contextUsage.modelNote}</Text>}
       <Text typography="ui" testID="work-queue-context-footnote" style={s.footnote}>{contextUsage.footnote}</Text>
      </View>
     )}

     {snapshot.queue.length>0&&(
      <View testID="work-queue-messages" style={s.section}>
       <Text typography="ui" accessibilityRole="header" style={s.sectionTitle}>Message queue</Text>
       {snapshot.queue.map(item=>{
        const check=deliveryChecks?.[item.id];
        return (
        <View key={item.id} testID={`work-queue-item-${item.id}`} style={s.card}>
         <View style={s.itemHeader}>
          <Text typography="ui" style={s.stateLabel}>{item.stateLabel}</Text>
          <Text typography="ui" style={s.modeLabel}>{item.mode==='followUp'?'After reply':'Steer'}</Text>
         </View>
         <Text typography="ui" style={s.primaryText}>{item.text}</Text>
         {item.attachmentCount>0&&<Text typography="ui" style={s.caption}>{`${item.attachmentCount} ${item.attachmentCount===1?'attachment':'attachments'}`}</Text>}
         {!!item.detail&&<Text typography="ui" style={s.caption}>{item.detail}</Text>}
         {!!check?.message&&<Text typography="ui" accessibilityLiveRegion="polite" testID={`work-queue-check-result-${item.id}`} style={s.caption}>{check.message}</Text>}
         {item.canCheckDelivery&&!!onCheckDelivery&&<View style={s.actionRow}><SectionAction label={`Check delivery for ${item.text}`} text={check?.checking?'Checking delivery…':'Check delivery'} disabled={!!check?.checking} onPress={()=>handlers.current.onCheckDelivery?.(item.raw)}/></View>}
         {item.canRetry&&<View style={s.actionRow}><SectionAction label={`Retry sending ${item.text}`} text="Retry sending" onPress={()=>handlers.current.onRetryOutgoing(item.raw)}/></View>}
        </View>
        );
       })}
      </View>
     )}

     {open&&ordinaryChat&&followUpAccess&&<WorkstationFollowUps key={followUpAccess.scope} access={followUpAccess}/>}

     {snapshot.helpers.length>0&&(
      <View testID="work-queue-helpers" style={s.section}>
       <Text typography="ui" accessibilityRole="header" style={s.sectionTitle}>Helpers in this chat</Text>
       {snapshot.helpers.map(helper=>(
        <TouchTarget
         key={`${helper.name}:${helper.conversationId}`}
         testID={`work-queue-helper-${helper.conversationId}`}
         accessibilityRole="button"
         accessibilityLabel={`Inspect helper ${helper.name}, ${helper.statusLabel}`}
         disabled={!onInspectHelper}
         onPress={()=>{if(handlers.current.onInspectHelper){close();handlers.current.onInspectHelper(helper.conversationId);}}}
         style={[s.helperRow,!onInspectHelper&&{opacity:0.7}]}
        >
         <View style={s.rowText}>
          <Text typography="ui" style={s.primaryText}>{helper.name}</Text>
          <Text typography="ui" style={s.caption}>{helper.statusLabel}</Text>
         </View>
         {!!onInspectHelper&&<ChevronRight size={18} color={colors.muted}/>}
        </TouchTarget>
       ))}
      </View>
     )}

     {!snapshot.hasInspectableWork&&snapshot.helpers.length===0&&(
      <Text typography="ui" style={s.idleNote}>{followUpAccess?'No active run, local pending sends, or helper activity.':'Nothing queued. No active run, pending sends, or helper activity in this conversation.'}</Text>
     )}
    </ScrollView>
    <SectionActions leading={<RoundAction label="Close work and queue" icon={X} onPress={close}/>}/>
   </Animated.View>
  </SafeAreaView>
 </MenuTheme>:null,[open,transition.mounted,transition.backdrop,transition.panel,drag.dragStyle,drag.panHandlers,s,colors,subtitle,snapshot,contextUsage,followUpAccess,ordinaryChat,deliveryChecks,onCheckDelivery,onInspectHelper,close]);

 const back=useCallback(()=>{if(open)close();},[open,close]);
 const hosted=useOverlayHost(open,transition.mounted,overlay,back);

 return !hosted?<Modal visible={transition.mounted} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={()=>{if(open)close();}}>{overlay}</Modal>:null;
}

const sTheme=themed(({colors,shadows})=>StyleSheet.create({
 overlay:{flex:1,justifyContent:'flex-end'},
 sheet:{...shadows.popup,maxHeight:'85%',flexShrink:1,backgroundColor:colors.background,borderTopLeftRadius:menuRadii.card,borderTopRightRadius:menuRadii.card,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.subtle},
 scroll:{flexGrow:0,flexShrink:1,minHeight:0},
 content:{paddingHorizontal:16,paddingBottom:12,gap:12},
 section:{gap:8},
 sectionTitle:{color:colors.muted,fontSize:13,lineHeight:18,fontWeight:'600'},
 card:{borderRadius:menuRadii.card,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.subtle,backgroundColor:colors.panel,padding:14,gap:6},
 itemHeader:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:8},
 stateLabel:{color:colors.foreground,fontSize:13,lineHeight:18,fontWeight:'600'},
 modeLabel:{color:colors.muted,fontSize:12,lineHeight:17,fontWeight:'500'},
 primaryText:{color:colors.foreground,fontSize:15,lineHeight:22},
 caption:{color:colors.muted,fontSize:13,lineHeight:19},
 footnote:{color:colors.muted,fontSize:12,lineHeight:17},
 meterTrack:{height:5,borderRadius:999,backgroundColor:colors.subtle,overflow:'hidden',marginVertical:2},
 meterFill:{height:'100%',borderRadius:999,backgroundColor:colors.accent},
 stopControls:{gap:8,paddingTop:4},
 actionRow:{flexDirection:'row',flexWrap:'wrap',gap:8,paddingTop:4},
 helperRow:{borderRadius:menuRadii.card,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.subtle,backgroundColor:colors.panel,minHeight:54,paddingHorizontal:14,paddingVertical:10,flexDirection:'row',alignItems:'center',gap:10},
 idleNote:{color:colors.muted,fontSize:13,lineHeight:19,paddingHorizontal:4,paddingVertical:4},
 rowText:{flex:1,minWidth:0,gap:2},
}));
