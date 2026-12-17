import React,{useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Animated,Keyboard,Modal,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {Search,X,ChevronRight,History} from 'lucide-react-native';
import {MenuTheme,useMenuTheme} from '../menu-theme';
import {menuRadii,themed} from '../theme';
import {Text,TextInput} from './app-text';
import {PageSearch} from './page-search';
import {EmptyState} from './empty-state';
import {TouchTarget} from './touch-target';
import {SectionActions,SectionAction,RoundAction} from './section-ui';
import {SheetDragHandle,useSheetDrag} from './sheet-drag-handle';
import {useModalTransition} from './modal-transition';
import {useOverlayHost} from './overlay-host';
import type {ImageAttachmentRow} from '../image-attachment-rows';
import {MAX_EXTRACTED_TEXT_CHARS,searchLoadedMessages,type MessageSearchMatch} from '../message-search';

export type MessageSearchSheetProps={
 open:boolean;
 scope:string;
 conversationTitle?:string;
 entries:readonly ImageAttachmentRow[];
 hasOlder:boolean;
 loadingOlder:boolean;
 historyError?:string;
 onLoadOlder:()=>void;
 onJump:(match:MessageSearchMatch)=>void;
 onClose:()=>void;
};

function formatMatchTime(timestamp?:number):string|undefined{
 if(!timestamp||!Number.isFinite(timestamp))return undefined;
 const date=new Date(timestamp);
 const now=new Date();
 const sameDay=date.getFullYear()===now.getFullYear()&&date.getMonth()===now.getMonth()&&date.getDate()===now.getDate();
 return sameDay
  ?date.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'})
  :date.toLocaleDateString(undefined,{day:'numeric',month:'short'});
}

/** Scoped search over loaded messages for one active conversation.
 * Always displays honest loaded coverage and never claims full-history search. */
export function MessageSearchSheet({open,scope,conversationTitle,entries,hasOlder,loadingOlder,historyError,onLoadOlder,onJump,onClose}:MessageSearchSheetProps){
 const menuTheme=useMenuTheme();
 const {colors}=menuTheme;
 const s=useMemo(()=>sTheme(menuTheme),[menuTheme]);
 const [query,setQuery]=useState('');
 const inputRef=useRef<React.ComponentRef<typeof TextInput>>(null);
 const wasOpen=useRef(false);
 const handlers=useRef({onClose,onJump,onLoadOlder});
 useLayoutEffect(()=>{handlers.current={onClose,onJump,onLoadOlder};},[onClose,onJump,onLoadOlder]);

 // Reset query whenever the conversation/workstation scope changes.
 useEffect(()=>{setQuery('');},[scope]);

 useEffect(()=>{
  if(open&&!wasOpen.current){
   inputRef.current?.focus();
  }
  wasOpen.current=open;
 },[open]);

 const close=useCallback(()=>{
  Keyboard.dismiss();
  handlers.current.onClose();
 },[]);

 const jump=useCallback((match:MessageSearchMatch)=>{
  Keyboard.dismiss();
  handlers.current.onClose();
  handlers.current.onJump(match);
 },[]);

 const loadOlder=useCallback(()=>{
  handlers.current.onLoadOlder();
 },[]);

 const transition=useModalTransition(open);
 const drag=useSheetDrag(close,open);

 const result=useMemo(()=>searchLoadedMessages(entries,query),[entries,query]);
 const trimmed=query.trim();
 const coverageText=`Searching ${result.searchedCount} loaded ${result.searchedCount===1?'message':'messages'} in ${conversationTitle||'this chat'}${hasOlder?' · Older messages not loaded':''}`;

 const overlay=useMemo(()=>transition.mounted?<MenuTheme>
  <SafeAreaView
   pointerEvents={open?'auto':'none'}
   accessibilityElementsHidden={!open}
   importantForAccessibility={open?'auto':'no-hide-descendants'}
   style={s.overlay}
  >
   <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:'#00000066'},transition.backdrop]}/>
   <Pressable accessibilityRole="button" accessibilityLabel="Dismiss message search" onPress={close} style={StyleSheet.absoluteFill}/>
   <Animated.View
    testID="message-search-sheet"
    accessibilityViewIsModal
    onAccessibilityEscape={close}
    style={[s.sheet,transition.panel,drag.dragStyle]}
   >
    <SheetDragHandle panHandlers={drag.panHandlers}/>
    <View style={s.header}>
     <PageSearch
      inputRef={inputRef}
      label="Search loaded messages"
      hint="Searches loaded messages in this conversation only"
      placeholder="Search loaded messages…"
      value={query}
      onChangeText={setQuery}
      trailing={query?<Pressable accessibilityRole="button" accessibilityLabel="Clear message search" onPress={()=>setQuery('')} style={s.clear}><X size={20} color={colors.foreground}/></Pressable>:undefined}
     />
     <Text testID="message-search-coverage" typography="ui" accessibilityLiveRegion="polite" style={s.coverage}>{coverageText}</Text>
     {result.longMessagesTruncated>0&&<Text testID="message-search-truncation-caveat" typography="ui" style={s.coverage}>{`Long messages are searched within the first ${MAX_EXTRACTED_TEXT_CHARS.toLocaleString('en-US')} characters (${result.longMessagesTruncated} ${result.longMessagesTruncated===1?'message':'messages'} affected).`}</Text>}
     {!!historyError&&<Text typography="ui" accessibilityLiveRegion="polite" style={s.errorText}>{`Could not load older messages: ${historyError}`}</Text>}
    </View>
    <ScrollView
     testID="message-search-results"
     style={s.scroll}
     keyboardShouldPersistTaps="handled"
     keyboardDismissMode="on-drag"
     contentContainerStyle={s.content}
    >
     {!trimmed?(
      <EmptyState
       icon={Search}
       title="Search loaded messages"
       description={result.searchedCount>0?'Type a word or phrase to jump to a matching message in this chat.':'No searchable messages are loaded in this chat yet.'}
      />
     ):result.matches.length>0?(
      <>
       <Text typography="ui" accessibilityLiveRegion="polite" style={s.matchSummary}>
        {`${result.matches.length}${result.truncated?'+':''} ${result.matches.length===1&&!result.truncated?'match':'matches'} in loaded history`}
       </Text>
       <View style={s.groupCard}>
       {result.matches.map((match,idx)=>{
        const when=formatMatchTime(match.timestamp);
        const speaker=match.role==='user'?'You':'Bob';
        const meta=[speaker,when,match.localDelivery].filter(Boolean).join(' · ');
        return (
         <TouchTarget
          key={`${match.displayKey}:${match.index}`}
          testID={`message-search-match-${match.entryId}`}
          accessibilityRole="button"
          accessibilityLabel={`Jump to ${speaker} message: ${match.excerpt}`}
          accessibilityHint="Closes search and scrolls to this message"
          onPress={()=>jump(match)}
          style={[s.row,idx>0&&s.rowDivider]}
         >
          <View style={s.rowText}>
           <Text typography="ui" style={s.rowMeta}>{meta}</Text>
           <Text typography="ui" numberOfLines={3} style={s.rowExcerpt}>{match.excerpt}</Text>
          </View>
          <ChevronRight size={18} color={colors.muted}/>
         </TouchTarget>
        );
       })}
       </View>
      </>
     ):(
      <EmptyState
       icon={History}
       title="No matches in loaded messages"
       description={hasOlder?`Nothing matched “${trimmed}” in the ${result.searchedCount} loaded messages. Load older messages to search further back.`:`Nothing matched “${trimmed}” in the ${result.searchedCount} loaded messages.`}
      />
     )}
    </ScrollView>
    <SectionActions leading={<RoundAction label="Close message search" icon={X} onPress={close}/>}>
     {hasOlder&&<SectionAction label="Load older messages" text={loadingOlder?'Loading older…':'Load older messages'} busy={loadingOlder} disabled={loadingOlder} onPress={loadOlder}/>}
    </SectionActions>
   </Animated.View>
  </SafeAreaView>
 </MenuTheme>:null,[open,transition.mounted,transition.backdrop,transition.panel,drag.dragStyle,drag.panHandlers,s,colors,query,trimmed,coverageText,historyError,result,hasOlder,loadingOlder,close,jump,loadOlder]);

 const back=useCallback(()=>{if(open)close();},[open,close]);
 const hosted=useOverlayHost(open,transition.mounted,overlay,back);

 return !hosted?<Modal visible={transition.mounted} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={()=>{if(open)close();}}>{overlay}</Modal>:null;
}

const sTheme=themed(({colors,shadows})=>StyleSheet.create({
 overlay:{flex:1,justifyContent:'flex-end'},
 sheet:{...shadows.popup,maxHeight:'85%',flexShrink:1,backgroundColor:colors.background,borderTopLeftRadius:menuRadii.card,borderTopRightRadius:menuRadii.card,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.subtle},
 header:{paddingHorizontal:16,paddingBottom:8,gap:8},
 clear:{width:48,height:48,minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center'},
 coverage:{color:colors.muted,fontSize:12,lineHeight:18,paddingHorizontal:2},
 errorText:{color:colors.foreground,fontSize:12,lineHeight:18,paddingHorizontal:2},
 scroll:{flexGrow:0,flexShrink:1,minHeight:0},
 content:{paddingHorizontal:14,paddingBottom:12,gap:4},
 matchSummary:{color:colors.muted,fontSize:13,lineHeight:18,fontWeight:'600',paddingHorizontal:10,paddingVertical:6},
 groupCard:{borderRadius:menuRadii.card,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.subtle,backgroundColor:colors.panel,overflow:'hidden'},
 row:{minHeight:54,paddingHorizontal:14,paddingVertical:10,flexDirection:'row',alignItems:'center',gap:10},
 rowDivider:{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.subtle},
 rowText:{flex:1,minWidth:0,gap:4},
 rowMeta:{color:colors.muted,fontSize:12,lineHeight:17,fontWeight:'600'},
 rowExcerpt:{color:colors.foreground,fontSize:14,lineHeight:21},
}));
