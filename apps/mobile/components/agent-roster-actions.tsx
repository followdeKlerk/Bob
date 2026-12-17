import {MenuTheme,withMenuTheme} from '../menu-theme';
import {useOverlayHostAvailable,useRetainableOverlay,useOverlayKeyboardClearance} from './overlay-host';
import {Archive,MessageSquarePlus,MessagesSquare,Pencil,Pin,PinOff,Trash2,type LucideIcon} from 'lucide-react-native';
import React,{useEffect,useRef,useState} from 'react';
import {Alert,Animated,BackHandler,Keyboard,Platform,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import {IconBadge} from './kinetic-chrome';
import {Text} from './app-text';
import {SectionAction,SectionActions,SectionBody} from './section-ui';
import {SheetDragHandle,useSheetDrag} from './sheet-drag-handle';
import {themed,useThemedValue,useTheme} from '../theme';
import type {AgentRosterEntry} from '../agent-roster';
import type {SessionAction} from './side-drawer';

type Props={
 scopeKey?:string;
 entry:AgentRosterEntry;
 onClose:()=>void;
 onEdit?:()=>void;
 onNewChat?:()=>void;
 onOpenSession:(id:number)=>void;
 onSessionAction?:(id:string,action:SessionAction,title?:string)=>Promise<void>;
 formatDate?:(timestamp:number)=>string;
};

type ActionItem={
 key:string;
 label:string;
 icon:LucideIcon;
 danger?:boolean;
 onPress:()=>void;
};

function AgentRosterActionsContent({
 scopeKey='standalone',
 entry,
 onClose,
 onEdit,
 onNewChat,
 onOpenSession,
 onSessionAction,
 formatDate,
}:Props){
 const s=useThemedValue(styles),{colors}=useTheme();
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const lock=useRef(false),mounted=useRef(true);
 const hostAvailable=useOverlayHostAvailable(),overlayKeyboard=useOverlayKeyboardClearance();
 const close=()=>{Keyboard.dismiss();retainExit();onClose();};
 const sheetDrag=useSheetDrag(()=>{if(!lock.current)close();},!busy);

 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{
  if(hostAvailable)return;
  const listener=BackHandler.addEventListener('hardwareBackPress',()=>{if(!lock.current)close();return true;});
  return()=>listener.remove();
 },[onClose,hostAvailable]);

 async function performSessionAction(action:SessionAction){
  const primary=entry.primarySession;
  if(!primary||!onSessionAction||lock.current||!mounted.current)return;
  lock.current=true;setBusy(true);setError('');
  try{
   await onSessionAction(String(primary.conversationId),action);
   if(mounted.current)close();
  }catch(e){
   if(mounted.current)setError(String((e as Error).message??e));
  }finally{
   lock.current=false;
   if(mounted.current)setBusy(false);
  }
 }

 const actions:ActionItem[]=[];
 if(entry.editable&&onEdit){
  actions.push({
   key:'edit',
   label:`Edit ${entry.name}`,
   icon:Pencil,
   onPress:()=>{close();onEdit();},
  });
 }
 if(!entry.archivedProfile&&onNewChat){
  actions.push({
   key:'new-chat',
   label:'New chat',
   icon:MessageSquarePlus,
   onPress:()=>{close();onNewChat();},
  });
 }
 if(entry.primarySession&&onSessionAction){
  actions.push({
   key:'pin',
   label:entry.pinned?'Unpin':'Pin to top',
   icon:entry.pinned?PinOff:Pin,
   onPress:()=>void performSessionAction(entry.pinned?'unpin':'pin'),
  });
  actions.push({
   key:'archive',
   label:'Archive chat',
   icon:Archive,
   onPress:()=>void performSessionAction('archive'),
  });
  actions.push({
   key:'delete',
   label:'Delete chat',
   icon:Trash2,
   danger:true,
   onPress:()=>{
    Alert.alert(
     'Move conversation to Trash?',
     'Messages remain recoverable in Trash. This does not stop any running work.',
     [
      {text:'Cancel',style:'cancel'},
      {text:'Move to Trash',style:'destructive',onPress:()=>void performSessionAction('delete')},
     ],
    );
   },
  });
 }

 const overlay=<MenuTheme>
  <View testID="inline-agent-actions" accessibilityViewIsModal onAccessibilityEscape={()=>{if(!busy)close();}} style={s.overlay}>
   <Pressable accessibilityRole="button" accessibilityLabel="Dismiss agent controls" disabled={busy} onPress={close} style={StyleSheet.absoluteFill}/>
   <Animated.View testID="agent-action-sheet" style={[s.sheet,hostAvailable&&Platform.OS==='android'&&{marginBottom:overlayKeyboard??0},sheetDrag.dragStyle]}>
    <SheetDragHandle panHandlers={sheetDrag.panHandlers}/>
    <SectionBody surfaceColor={colors.background} style={s.body} footer={<SectionActions overlay leading={<SectionAction label="Close agent controls" text="Cancel" disabled={busy} onPress={close}/>}/>}>
     {clearance=><ScrollView style={s.scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content,{paddingBottom:clearance+16}]}>
      <Text typography="ui" accessibilityRole="header" style={s.title}>{entry.name}</Text>
      {actions.map(({key,label,icon:Icon,danger,onPress},index)=>(
       <Pressable key={key} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled:busy}} disabled={busy} onPress={onPress} style={[s.option,index>0&&s.divider,busy&&{opacity:0.4}]}>
        <IconBadge danger={danger}><Icon size={18} color={danger?colors.danger:colors.foreground}/></IconBadge>
        <Text typography="ui" style={[s.optionText,danger&&{color:colors.danger}]}>{label}</Text>
       </Pressable>
      ))}
      {entry.otherSessions.length>0&&<View testID="agent-older-chats" style={s.olderSection}>
       <Text typography="ui" style={s.sectionLabel}>Older chats</Text>
       {entry.otherSessions.map((session,index)=>(
        <Pressable
         key={session.conversationId}
         accessibilityRole="button"
         accessibilityLabel={`Open older chat ${session.title}`}
         disabled={busy}
         onPress={()=>{close();onOpenSession(session.conversationId);}}
         style={[s.olderRow,index>0&&s.divider,busy&&{opacity:0.4}]}
        >
         <MessagesSquare size={16} color={colors.muted}/>
         <Text typography="ui" numberOfLines={1} style={s.olderTitle}>{session.title}</Text>
         {!!session.presentation?.updatedAt&&formatDate&&<Text typography="ui" style={s.olderDate}>{formatDate(session.presentation.updatedAt)}</Text>}
        </Pressable>
       ))}
      </View>}
      {!!error&&<Text typography="ui" accessibilityRole="alert" style={s.error}>{error}</Text>}
     </ScrollView>}
    </SectionBody>
   </Animated.View>
  </View>
 </MenuTheme>;

 const {hosted,retainExit}=useRetainableOverlay(`agent-action:${scopeKey}:${entry.key}`,overlay,()=>{if(!lock.current)close();});
 return hosted?null:overlay;
}

const styles=themed(({colors,menuChrome,shadows})=>StyleSheet.create({
 overlay:{position:'absolute',top:0,bottom:0,left:0,right:0,zIndex:50,backgroundColor:'#00000077',justifyContent:'flex-end'},
 sheet:{...menuChrome.card,...shadows.popup,maxHeight:'100%',flexShrink:1,backgroundColor:colors.background},
 body:{flex:undefined,flexShrink:1},
 scroll:{flexGrow:0,flexShrink:1,minHeight:0},
 content:{padding:16,gap:6},
 title:{fontSize:16,lineHeight:24,fontWeight:'600',color:colors.foreground,paddingBottom:4},
 option:{minHeight:50,minWidth:48,paddingHorizontal:12,paddingVertical:10,flexDirection:'row',gap:12,alignItems:'center'},
 divider:{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.subtle},
 optionText:{fontSize:15,lineHeight:22,color:colors.foreground,flex:1,flexShrink:1},
 olderSection:{marginTop:8,paddingTop:10,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border,gap:2},
 sectionLabel:{fontSize:12,lineHeight:18,fontWeight:'600',color:colors.muted,paddingHorizontal:12,paddingBottom:4},
 olderRow:{minHeight:46,paddingHorizontal:12,paddingVertical:8,flexDirection:'row',alignItems:'center',gap:10},
 olderTitle:{flex:1,minWidth:0,fontSize:14,lineHeight:20,color:colors.foreground},
 olderDate:{fontSize:12,lineHeight:18,color:colors.muted,flexShrink:0},
 error:{color:colors.danger,fontSize:13,lineHeight:20},
}));

export const AgentRosterActions=withMenuTheme(AgentRosterActionsContent);
