import React,{useCallback,useLayoutEffect,useMemo,useRef} from 'react';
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
 ordinaryChat:boolean;
 deliveryChecks?:Record<string,DeliveryCheckState>;
 onCheckDelivery?:(item:OutgoingMessage)=>void;
 onRetryOutgoing:(item:OutgoingMessage)=>void;
 onStop:(tree:boolean)=>void;
 onInspectHelper?:(conversationId:number)=>void;
 onClose:()=>void;
};

/** Inspectable work, queue and helper status sheet grounded in authoritative state.
 * Never mutates accepted/uncertain operations or implies completed work can be undone. */
export function WorkQueueSheet({open,workstation,conversationTitle,snapshot,contextUsage,ordinaryChat,deliveryChecks,onCheckDelivery,onRetryOutgoing,onStop,onInspectHelper,onClose}:WorkQueueSheetProps){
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
      <Text typography="ui" style={s.idleNote}>Nothing queued. No active run, pending sends, or helper activity in this conversation.</Text>
     )}
    </ScrollView>
    <SectionActions leading={<RoundAction label="Close work and queue" icon={X} onPress={close}/>}/>
   </Animated.View>
  </SafeAreaView>
 </MenuTheme>:null,[open,transition.mounted,transition.backdrop,transition.panel,drag.dragStyle,drag.panHandlers,s,colors,subtitle,snapshot,contextUsage,ordinaryChat,deliveryChecks,onCheckDelivery,onInspectHelper,close]);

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
