import React,{memo,useState} from 'react';
import {ActivityIndicator,Modal,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import {ChevronUp,Clock,X} from 'lucide-react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useChatPalette} from '../chat-theme';
import {selectionHaptic} from '../haptics';
import {useTheme} from '../theme';
import {AgentAvatar} from './agent-avatar';
import {mascotStateFromPhase,type AgentMascot} from '../agent-mascot';
import {Text} from './app-text';
import type {AgentPhotoLookup} from './chat-exchange-marker';

export type AgentMascotLookup=(agentKey:string)=>AgentMascot|null|undefined;

export type AwaitingReplyItem={
 deliveryId:string;
 messageId:string;
 agentKey:string;
 agentName:string;
 conversationId:number;
 state:'asked'|'working'|'replied'|'failed';
 preview?:string;
 error?:string;
 updatedAt:number;
};

const STATE_LABEL:Record<AwaitingReplyItem['state'],string>={
 asked:'Asked',
 working:'Working',
 replied:'Replied',
 failed:'Failed',
};

/** OpenBot-mobile-style floating pill above the composer that opens a dedicated
 * sheet listing peer agents being waited on, keeping the keyboard area clean. */
export const AwaitingRepliesPill=memo(function AwaitingRepliesPill({
 rows,
 photoFor,
 mascotFor,
 onOpenConversation,
 onDismiss,
}:{
 rows:readonly AwaitingReplyItem[];
 photoFor?:AgentPhotoLookup;
 mascotFor?:AgentMascotLookup;
 onOpenConversation?:(conversationId:number)=>void;
 onDismiss?:()=>void;
}){
 const [open,setOpen]=useState(false);
 const palette=useChatPalette();
 const {colors}=useTheme();

 if(!rows.length)return null;
 const pendingCount=rows.filter(r=>r.state==='asked'||r.state==='working').length;
 const label=pendingCount>0
  ?(pendingCount===1?'Waiting for 1 reply':`Waiting for ${pendingCount} replies`)
  :(rows.length===1?'1 reply ready':`${rows.length} replies ready`);

 return <>
  <View style={styles.pillHost} pointerEvents="box-none">
   <Pressable
    testID="awaiting-replies-pill"
    accessibilityRole="button"
    accessibilityLabel={label}
    onPress={()=>{selectionHaptic();setOpen(true);}}
    style={({pressed})=>[
     styles.pill,
     {
      backgroundColor:palette.floatingSurface,
      borderColor:palette.floatingBorder,
      boxShadow:palette.shadow,
     },
     pressed&&styles.pressed,
    ]}
   >
    {pendingCount>0?<ActivityIndicator size="small" color={palette.muted}/>:<Clock size={16} color={palette.muted}/>}
    <Text typography="ui" style={[styles.pillText,{color:palette.ink}]}>{label}</Text>
    <ChevronUp size={16} color={palette.muted}/>
   </Pressable>
  </View>

  <Modal visible={open} transparent animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={()=>setOpen(false)}>
   <SafeAreaView edges={['bottom']} style={styles.modalBackdrop}>
    <Pressable accessibilityRole="button" accessibilityLabel="Close awaiting replies" onPress={()=>setOpen(false)} style={StyleSheet.absoluteFill}/>
    <View testID="awaiting-replies-sheet" style={[styles.sheet,{backgroundColor:colors.background,borderColor:colors.border}]}>
     <View style={styles.sheetHeader}>
      <Text typography="ui" accessibilityRole="header" style={[styles.sheetTitle,{color:colors.foreground}]}>Agent replies</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Close agent replies" onPress={()=>setOpen(false)} style={styles.closeBtn}>
       <X size={20} color={colors.foreground}/>
      </Pressable>
     </View>
     <ScrollView style={styles.sheetList} contentContainerStyle={styles.sheetListContent}>
      {rows.map(row=>{
       const subtitle=row.error??row.preview;
       const isWorking=row.state==='working';
       const isFailed=row.state==='failed';
       return <Pressable
        key={row.deliveryId}
        testID={`awaiting-reply-row-${row.deliveryId}`}
        accessibilityRole="button"
        accessibilityLabel={`${row.agentName}, ${STATE_LABEL[row.state]}`}
        onPress={()=>{
         selectionHaptic();
         setOpen(false);
         if(row.conversationId)onOpenConversation?.(row.conversationId);
        }}
        style={({pressed})=>[styles.row,{backgroundColor:colors.surface,borderColor:colors.subtle},pressed&&styles.pressed]}
       >
        <AgentAvatar photo={photoFor?.(row.agentKey)} mascot={mascotFor?.(row.agentKey)} mascotState={mascotStateFromPhase(row.state==='asked'?'waiting':row.state)} bob={row.agentKey==='bob'} size={28}/>
        <View style={styles.rowBody}>
         <Text typography="ui" numberOfLines={1} style={[styles.rowName,{color:colors.foreground}]}>{row.agentName}</Text>
         {!!subtitle&&<Text typography="ui" numberOfLines={2} style={[styles.rowPreview,{color:isFailed?colors.danger:colors.muted}]}>{subtitle}</Text>}
        </View>
        <View style={styles.rowState}>
         {isWorking&&<ActivityIndicator size="small" color={colors.accent}/>}
         <Text typography="ui" style={[styles.stateText,{color:isFailed?colors.danger:colors.muted}]}>{STATE_LABEL[row.state]}</Text>
        </View>
       </Pressable>;
      })}
     </ScrollView>
     {pendingCount===0&&onDismiss&&<Pressable
      testID="awaiting-replies-hide"
      accessibilityRole="button"
      accessibilityLabel="Hide settled replies"
      onPress={()=>{
       selectionHaptic();
       setOpen(false);
       onDismiss();
      }}
      style={({pressed})=>[styles.hideBtn,{backgroundColor:colors.surface,borderColor:colors.subtle},pressed&&styles.pressed]}
     >
      <Text typography="ui" style={[styles.hideBtnText,{color:colors.foreground}]}>Hide</Text>
     </Pressable>}
    </View>
   </SafeAreaView>
  </Modal>
 </>;
});

const styles=StyleSheet.create({
 pillHost:{alignItems:'center',marginBottom:8},
 pill:{height:44,minHeight:44,paddingHorizontal:16,borderRadius:22,borderWidth:1,flexDirection:'row',alignItems:'center',gap:8},
 pillText:{fontSize:14,lineHeight:20,fontWeight:'600'},
 modalBackdrop:{flex:1,justifyContent:'flex-end',backgroundColor:'#00000055'},
 sheet:{maxHeight:'72%',borderTopLeftRadius:18,borderTopRightRadius:18,borderTopWidth:StyleSheet.hairlineWidth,paddingHorizontal:16,paddingTop:14,paddingBottom:16,gap:12},
 sheetHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
 sheetTitle:{fontSize:17,lineHeight:24,fontWeight:'600'},
 closeBtn:{width:40,height:40,alignItems:'center',justifyContent:'center'},
 sheetList:{flexGrow:0},
 sheetListContent:{gap:8},
 row:{flexDirection:'row',alignItems:'center',gap:12,paddingHorizontal:12,paddingVertical:10,borderRadius:14,borderWidth:StyleSheet.hairlineWidth,minHeight:54},
 rowBody:{flex:1,minWidth:0,gap:2},
 rowName:{fontSize:15,lineHeight:20,fontWeight:'600'},
 rowPreview:{fontSize:13,lineHeight:18},
 rowState:{flexDirection:'row',alignItems:'center',gap:6,flexShrink:0},
 stateText:{fontSize:12,lineHeight:16,fontWeight:'500'},
 hideBtn:{minHeight:48,borderRadius:14,borderWidth:StyleSheet.hairlineWidth,alignItems:'center',justifyContent:'center'},
 hideBtnText:{fontSize:15,lineHeight:20,fontWeight:'600'},
 pressed:{opacity:0.65},
});
