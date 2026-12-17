import React,{memo,useState} from 'react';
import {Pressable,StyleSheet,View} from 'react-native';
import {ChevronDown,ChevronRight,ChevronUp,Inbox,Megaphone,Send} from 'lucide-react-native';
import type {AgentExchangeSummary} from '../chat-presentation';
import {useChatPalette} from '../chat-theme';
import {selectionHaptic} from '../haptics';
import {AgentAvatar} from './agent-avatar';
import {Text} from './app-text';

const AVATAR_SIZE=16;
const ICON_SIZE=14;

export type AgentPhotoLookup=(agentKey:string)=>string|null|undefined;

function exchangeLabel(exchange:AgentExchangeSummary):string {
 if(!exchange.expectsReply){
  return exchange.direction==='outgoing'?'Informed':'Update from';
 }
 return exchange.direction==='outgoing'?'Messaged':'Message from';
}

function AgentStack({participants,photoFor}:{participants:{agentKey:string;name:string}[];photoFor?:AgentPhotoLookup}){
 const shown=participants.slice(0,3);
 if(!shown.length)return null;
 return <View style={styles.stack}>
  {shown.map((p,idx)=><View key={p.agentKey} style={idx>0?styles.stackOverlap:undefined}>
   <AgentAvatar photo={photoFor?.(p.agentKey)} bob={p.agentKey==='bob'} size={AVATAR_SIZE}/>
  </View>)}
 </View>;
}

/** Compact OpenBot-mobile-style inter-agent activity line. Never renders a
 * bulky chat bubble or inline full-message wall inside the mobile timeline. */
export const ChatExchangeMarker=memo(function ChatExchangeMarker({
 exchange,
 photoFor,
 onOpenConversation,
}:{
 exchange:AgentExchangeSummary;
 photoFor?:AgentPhotoLookup;
 onOpenConversation?:(conversationId:number)=>void;
}){
 const palette=useChatPalette();
 const [expanded,setExpanded]=useState(false);
 const label=exchangeLabel(exchange);
 const Icon=exchange.direction==='incoming'?Inbox:exchange.expectsReply?Send:Megaphone;

 const participants=exchange.direction==='incoming'
  ?[{agentKey:exchange.senderAgentKey,name:exchange.senderName,conversationId:exchange.senderConversationId}]
  :exchange.recipients.map(r=>({agentKey:r.agentKey,name:r.name,conversationId:r.conversationId}));

 if(participants.length<=1){
  const only=participants[0];
  const name=only?.name??'Agent';
  const canOpen=!!onOpenConversation&&!!only?.conversationId;
  const content=<View style={styles.line}>
   <Icon size={ICON_SIZE} color={palette.muted}/>
   <Text typography="ui" numberOfLines={1} style={[styles.label,{color:palette.muted}]}>{label}</Text>
   {only&&<AgentAvatar photo={photoFor?.(only.agentKey)} bob={only.agentKey==='bob'} size={AVATAR_SIZE}/>}
   <Text typography="ui" numberOfLines={1} style={[styles.name,{color:palette.ink}]}>{name}</Text>
   {canOpen&&<ChevronRight size={13} color={palette.muted}/>}
  </View>;
  if(!canOpen){
   return <View testID={`chat-exchange-marker-${exchange.messageId}`} accessible accessibilityLabel={`${label} ${name}`} style={styles.row}>{content}</View>;
  }
  return <Pressable
   testID={`chat-exchange-marker-${exchange.messageId}`}
   accessibilityRole="button"
   accessibilityLabel={`${label} ${name}`}
   accessibilityHint={`Open chat with ${name}`}
   onPress={()=>{selectionHaptic();onOpenConversation(only.conversationId);}}
   style={({pressed})=>[styles.row,pressed&&styles.pressed]}
  >{content}</Pressable>;
 }

 const countLabel=`${participants.length} agents`;
 return <View testID={`chat-exchange-marker-${exchange.messageId}`} style={styles.group}>
  <Pressable
   accessibilityRole="button"
   accessibilityLabel={`${label} ${countLabel}`}
   accessibilityState={{expanded}}
   onPress={()=>{selectionHaptic();setExpanded(v=>!v);}}
   style={({pressed})=>[styles.row,pressed&&styles.pressed]}
  >
   <View style={styles.line}>
    <Icon size={ICON_SIZE} color={palette.muted}/>
    <Text typography="ui" numberOfLines={1} style={[styles.label,{color:palette.muted}]}>{label}</Text>
    <AgentStack participants={participants} photoFor={photoFor}/>
    <Text typography="ui" numberOfLines={1} style={[styles.name,{color:palette.ink}]}>{countLabel}</Text>
    {expanded?<ChevronUp size={13} color={palette.muted}/>:<ChevronDown size={13} color={palette.muted}/>}
   </View>
  </Pressable>
  {expanded&&<View style={styles.indented}>
   {participants.map(p=>{
    const canOpen=!!onOpenConversation&&!!p.conversationId;
    const inner=<View style={styles.line}>
     <AgentAvatar photo={photoFor?.(p.agentKey)} bob={p.agentKey==='bob'} size={AVATAR_SIZE}/>
     <Text typography="ui" numberOfLines={1} style={[styles.name,{color:palette.ink}]}>{p.name}</Text>
     {canOpen&&<ChevronRight size={13} color={palette.muted}/>}
    </View>;
    return canOpen?<Pressable
     key={p.agentKey}
     accessibilityRole="button"
     accessibilityLabel={`Open chat with ${p.name}`}
     onPress={()=>{selectionHaptic();onOpenConversation(p.conversationId);}}
     style={({pressed})=>[styles.subRow,pressed&&styles.pressed]}
    >{inner}</Pressable>:<View key={p.agentKey} style={styles.subRow}>{inner}</View>;
   })}
  </View>}
 </View>;
});

const styles=StyleSheet.create({
 group:{paddingVertical:2},
 row:{alignSelf:'flex-start',maxWidth:'100%',paddingVertical:4,paddingHorizontal:2},
 subRow:{alignSelf:'flex-start',maxWidth:'100%',paddingVertical:3},
 line:{flexDirection:'row',alignItems:'center',gap:6,maxWidth:'100%'},
 label:{fontSize:13,lineHeight:18,flexShrink:0},
 name:{fontSize:13,lineHeight:18,fontWeight:'500',flexShrink:1},
 stack:{flexDirection:'row',alignItems:'center'},
 stackOverlap:{marginLeft:-6},
 indented:{paddingLeft:20,paddingTop:2,gap:2},
 pressed:{opacity:0.6},
});
