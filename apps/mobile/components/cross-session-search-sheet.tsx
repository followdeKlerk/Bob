import React,{useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {ActivityIndicator,Animated,Keyboard,Modal,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {Search,X,ChevronRight,History,AlertCircle} from 'lucide-react-native';
import {MenuTheme,useMenuTheme} from '../menu-theme';
import {themed} from '../theme';
import {Text,TextInput} from './app-text';
import {PageSearch} from './page-search';
import {EmptyState} from './empty-state';
import {TouchTarget} from './touch-target';
import {SectionActions,SectionAction,RoundAction} from './section-ui';
import {SheetDragHandle,useSheetDrag} from './sheet-drag-handle';
import {useModalTransition} from './modal-transition';
import {useOverlayHost} from './overlay-host';
import type {AgentSession,SessionFilter} from '../use-agent-overview';
import {
 CROSS_SESSION_MAX_QUERY_LENGTH,
 canContinueCrossSessionSearch,
 createCrossSessionSearch,
 pruneCrossSessionSearchState,
 runCrossSessionSearchBatch,
 selectEligibleMainSessions,
 summarizeCrossSessionCoverage,
 type CrossSessionHistoryRequest,
 type CrossSessionMatch,
 type CrossSessionSearchState,
} from '../cross-session-search';

export type CrossSessionSearchSheetProps={
 open:boolean;
 backendId:string;
 scope:string;
 filter:SessionFilter;
 workstation?:string;
 sessions:readonly AgentSession[];
 hasMoreSessions:boolean;
 initialQuery:string;
 launchToken:number;
 requestHistory:CrossSessionHistoryRequest;
 onOpenSession:(conversationId:number)=>void;
 onClose:()=>void;
};

const FILTER_LABELS:Record<SessionFilter,string>={all:'Active',archived:'Archived',trash:'Trash'};

function formatMatchDate(timestamp?:number):string|undefined{
 if(!timestamp||!Number.isFinite(timestamp))return undefined;
 const date=new Date(timestamp);
 const now=new Date();
 const sameDay=date.getFullYear()===now.getFullYear()&&date.getMonth()===now.getMonth()&&date.getDate()===now.getDate();
 if(sameDay)return date.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'});
 return date.toLocaleDateString(undefined,{
  day:'numeric',
  month:'short',
  ...(date.getFullYear()!==now.getFullYear()?{year:'numeric'}:{}),
 });
}

/** Explicit bounded progressive search across already-listed MAIN sessions on
 * the selected workstation and active filter. Never triggers network requests
 * on keystrokes, never persists a private index, and always reports partial
 * coverage and errors truthfully. */
export function CrossSessionSearchSheet({
 open,
 backendId,
 scope,
 filter,
 workstation,
 sessions,
 hasMoreSessions,
 initialQuery,
 launchToken,
 requestHistory,
 onOpenSession,
 onClose,
}:CrossSessionSearchSheetProps){
 const menuTheme=useMenuTheme();
 const {colors}=menuTheme;
 const s=useMemo(()=>sTheme(menuTheme),[menuTheme]);

 const scopeFilterKey=`${backendId}\0${scope}\0${filter}`;
 const [inputQuery,setInputQuery]=useState(()=>initialQuery.slice(0,CROSS_SESSION_MAX_QUERY_LENGTH));
 const [scanState,setScanState]=useState<CrossSessionSearchState|undefined>(undefined);

 const eligibleSessions=useMemo(()=>selectEligibleMainSessions(sessions,filter),[sessions,filter]);
 const eligibleSessionIds=useMemo(()=>new Set(eligibleSessions.map(item=>item.conversationId)),[eligibleSessions]);

 const inputRef=useRef<React.ComponentRef<typeof TextInput>>(null);
 const activeScanIdRef=useRef(0);
 const controllerRef=useRef<AbortController|undefined>(undefined);
 const scopeFilterRef=useRef(scopeFilterKey);
 scopeFilterRef.current=scopeFilterKey;
 const backendIdRef=useRef(backendId);
 backendIdRef.current=backendId;
 const scopeRef=useRef(scope);
 scopeRef.current=scope;
 const filterRef=useRef(filter);
 filterRef.current=filter;
 const sessionsRef=useRef(sessions);
 sessionsRef.current=sessions;
 const eligibleSessionIdsRef=useRef(eligibleSessionIds);
 eligibleSessionIdsRef.current=eligibleSessionIds;
 const hasMoreRef=useRef(hasMoreSessions);
 hasMoreRef.current=hasMoreSessions;
 const requestRef=useRef(requestHistory);
 requestRef.current=requestHistory;
 const handlers=useRef({onClose,onOpenSession});
 useLayoutEffect(()=>{handlers.current={onClose,onOpenSession};},[onClose,onOpenSession]);

 const abortActive=useCallback(()=>{
  activeScanIdRef.current++;
  controllerRef.current?.abort();
  controllerRef.current=undefined;
 },[]);

 // Reset results and abort any in-flight scan when workstation or filter changes.
 useEffect(()=>{
  abortActive();
  setScanState(undefined);
 },[scopeFilterKey,abortActive]);

 // Abort active scan when sheet closes or unmounts.
 useEffect(()=>{
  if(!open)abortActive();
  return ()=>{abortActive();};
 },[open,abortActive]);

 const runBatch=useCallback(async(baseState:CrossSessionSearchState)=>{
  abortActive();
  const scanId=activeScanIdRef.current;
  const capturedScopeFilter=scopeFilterRef.current;
  const controller=new AbortController();
  controllerRef.current=controller;
  const prunedBase=pruneCrossSessionSearchState(baseState,sessionsRef.current,hasMoreRef.current);
  setScanState({...prunedBase,status:'scanning',errorCode:undefined,error:undefined,errorNextStep:undefined});
  try{
   const result=await runCrossSessionSearchBatch(prunedBase,requestRef.current,{
    signal:controller.signal,
    isSessionEligible:conversationId=>eligibleSessionIdsRef.current.has(conversationId),
    onProgress:progress=>{
     if(activeScanIdRef.current!==scanId||scopeFilterRef.current!==capturedScopeFilter)return;
     setScanState(pruneCrossSessionSearchState(progress,sessionsRef.current,hasMoreRef.current));
    },
   });
   if(activeScanIdRef.current!==scanId||scopeFilterRef.current!==capturedScopeFilter)return;
   setScanState(pruneCrossSessionSearchState(result,sessionsRef.current,hasMoreRef.current));
  }finally{
   if(controllerRef.current===controller)controllerRef.current=undefined;
  }
 },[abortActive]);

 const startSearch=useCallback((queryText:string)=>{
  const trimmed=queryText.slice(0,CROSS_SESSION_MAX_QUERY_LENGTH).trim();
  if(!trimmed)return;
  Keyboard.dismiss();
  const initial=createCrossSessionSearch({
   backendId:backendIdRef.current,
   scope:scopeRef.current,
   filter:filterRef.current,
   query:trimmed,
   sessions:sessionsRef.current,
   hasMoreSessions:hasMoreRef.current,
  });
  void runBatch(initial);
 },[runBatch]);

 const continueSearch=useCallback(()=>{
  if(!scanState||scanState.status==='scanning')return;
  if(scanState.scope!==scopeRef.current||scanState.filter!==filterRef.current||scanState.backendId!==backendIdRef.current)return;
  const pruned=pruneCrossSessionSearchState(scanState,sessionsRef.current,hasMoreRef.current);
  if(!canContinueCrossSessionSearch(pruned)){
   setScanState(pruned);
   return;
  }
  Keyboard.dismiss();
  void runBatch(pruned);
 },[scanState,runBatch]);

 const stopSearch=useCallback(()=>{
  const current=controllerRef.current;
  if(!current)return;
  current.abort();
  controllerRef.current=undefined;
  setScanState(previous=>previous&&previous.status==='scanning'?{...previous,status:'cancelled'}:previous);
 },[]);

 // Auto-run ONLY when explicitly launched via the Sessions "Search messages
 // across sessions" button (tracked by `launchToken`). Never on keystrokes.
 const lastHandledToken=useRef(0);
 useEffect(()=>{
  if(!open||launchToken<=0||launchToken===lastHandledToken.current)return;
  lastHandledToken.current=launchToken;
  const bounded=initialQuery.slice(0,CROSS_SESSION_MAX_QUERY_LENGTH);
  setInputQuery(bounded);
  if(bounded.trim()){
   startSearch(bounded);
  }else{
   setScanState(undefined);
   inputRef.current?.focus();
  }
 },[open,launchToken,initialQuery,startSearch]);

 const close=useCallback(()=>{
  abortActive();
  Keyboard.dismiss();
  handlers.current.onClose();
 },[abortActive]);

 const openMatch=useCallback((match:CrossSessionMatch)=>{
  if(match.backendId!==backendIdRef.current||scopeFilterRef.current!==scopeFilterKey)return;
  if(!eligibleSessionIdsRef.current.has(match.conversationId))return;
  abortActive();
  Keyboard.dismiss();
  handlers.current.onClose();
  handlers.current.onOpenSession(match.conversationId);
 },[abortActive,scopeFilterKey]);

 const transition=useModalTransition(open);
 const drag=useSheetDrag(close,open);

 const activeScanState=useMemo(()=>{
  if(!scanState)return undefined;
  if(scanState.backendId!==backendId||scanState.scope!==scope||scanState.filter!==filter)return undefined;
  return pruneCrossSessionSearchState(scanState,sessions,hasMoreSessions);
 },[scanState,backendId,scope,filter,sessions,hasMoreSessions]);

 const scanning=activeScanState?.status==='scanning';
 const trimmedInput=inputQuery.trim();
 const queryChanged=!!activeScanState&&trimmedInput.toLowerCase()!==activeScanState.query.toLowerCase();
 const coverage=useMemo(()=>activeScanState?summarizeCrossSessionCoverage(activeScanState):undefined,[activeScanState]);
 const failedDetails=useMemo(
  ()=>activeScanState?activeScanState.sessions.filter(item=>!!item.error).slice(0,3).map(item=>`${item.session.title}: ${item.error}`):[],
  [activeScanState],
 );

 const scopeLabel=`${workstation?`${workstation} · `:''}${FILTER_LABELS[filter]} main sessions`;

 const overlay=useMemo(()=>transition.mounted?<MenuTheme>
  <SafeAreaView
   pointerEvents={open?'auto':'none'}
   accessibilityElementsHidden={!open}
   importantForAccessibility={open?'auto':'no-hide-descendants'}
   style={s.overlay}
  >
   <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:'#00000066'},transition.backdrop]}/>
   <Pressable accessibilityRole="button" accessibilityLabel="Dismiss cross-session message search" onPress={close} style={StyleSheet.absoluteFill}/>
   <Animated.View
    testID="cross-session-search-sheet"
    accessibilityViewIsModal
    onAccessibilityEscape={close}
    style={[s.sheet,transition.panel,drag.dragStyle]}
   >
    <SheetDragHandle panHandlers={drag.panHandlers}/>
    <View style={s.header}>
     <View style={s.titleRow}>
      <Text typography="ui" accessibilityRole="header" style={s.title}>Search messages across sessions</Text>
      {scanning&&<ActivityIndicator testID="cross-session-search-spinner" accessibilityLabel="Searching session history" size="small" color={colors.accent}/>}
     </View>
     <Text typography="ui" style={s.scopeText}>{scopeLabel}</Text>
     <PageSearch
      inputRef={inputRef}
      label="Search messages across sessions"
      hint="Type a query, then tap Search to scan listed main sessions"
      placeholder="Search messages…"
      value={inputQuery}
      onChangeText={text=>setInputQuery(text.slice(0,CROSS_SESSION_MAX_QUERY_LENGTH))}
      trailing={inputQuery?<Pressable accessibilityRole="button" accessibilityLabel="Clear cross-session search" onPress={()=>setInputQuery('')} style={s.clear}><X size={20} color={colors.foreground}/></Pressable>:undefined}
     />
     {coverage&&<View testID="cross-session-search-coverage" style={s.coverageBox}>
      <Text typography="ui" accessibilityLiveRegion="polite" style={s.coverageLine}>{coverage.coverageLine}</Text>
      {activeScanState?.status==='cancelled'&&<Text typography="ui" accessibilityLiveRegion="polite" style={s.caveatText}>{activeScanState.matches.length>0?'Search stopped. Partial results shown below.':'Search stopped.'}</Text>}
      {coverage.caveats.map((caveat,idx)=>(
       <Text key={idx} typography="ui" style={s.caveatText}>{caveat}</Text>
      ))}
      {failedDetails.length>0&&<View testID="cross-session-search-errors" style={s.errorBox}>
       <AlertCircle size={14} color={colors.muted}/>
       <View style={s.errorBody}>
        <Text typography="ui" accessibilityLiveRegion="polite" style={s.errorText}>{failedDetails.join(' · ')}</Text>
        {!!coverage.errorNextStep&&<Text typography="ui" style={s.caveatText}>{coverage.errorNextStep}</Text>}
       </View>
      </View>}
     </View>}
    </View>
    <ScrollView
     testID="cross-session-search-results"
     style={s.scroll}
     keyboardShouldPersistTaps="handled"
     keyboardDismissMode="on-drag"
     contentContainerStyle={s.content}
    >
     {!activeScanState?(
      <EmptyState
       icon={Search}
       title="Search across listed sessions"
       description="Tap Search to scan visible user and assistant messages in batches. Nothing is searched until you tap Search."
      />
     ):activeScanState.sessions.length===0?(
      <EmptyState
       icon={History}
       title="No listed sessions to search"
       description={hasMoreSessions?'Load sessions in the list first, then search again.':'There are no eligible main sessions in this filter.'}
      />
     ):activeScanState.matches.length>0?(
      <>
       <Text typography="ui" accessibilityLiveRegion="polite" style={s.matchSummary}>
        {`${activeScanState.matches.length}${activeScanState.resultCapReached?' (limit)':''} ${activeScanState.matches.length===1?'match':'matches'} for “${activeScanState.query}”`}
       </Text>
       <View style={s.groupCard}>
       {activeScanState.matches.map((match,idx)=>{
        const when=formatMatchDate(match.timestamp??match.sessionUpdatedAt);
        const speaker=match.role==='user'?'You':match.agentName;
        const meta=[speaker,when,match.readOnly?'Read only':undefined].filter(Boolean).join(' · ');
        return (
         <TouchTarget
          key={match.id}
          testID={`cross-session-match-${match.conversationId}-${match.entryId}`}
          accessibilityRole="button"
          accessibilityLabel={`Open chat ${match.sessionTitle}. ${speaker}: ${match.excerpt}`}
          accessibilityHint="Opens this chat session. Does not jump directly to unloaded messages."
          onPress={()=>openMatch(match)}
          style={[s.row,idx>0&&s.rowDivider]}
         >
          <View style={s.rowText}>
           <Text typography="ui" numberOfLines={1} style={s.rowTitle}>{match.sessionTitle}</Text>
           <Text typography="ui" style={s.rowMeta}>{meta}</Text>
           <Text typography="ui" numberOfLines={3} style={s.rowExcerpt}>{match.excerpt}</Text>
          </View>
          <ChevronRight size={18} color={colors.muted}/>
         </TouchTarget>
        );
       })}
       </View>
      </>
     ):scanning?(
      <EmptyState
       icon={Search}
       title="Searching listed sessions…"
       description="Scanning visible user and assistant messages in small batches."
      />
     ):(
      <EmptyState
       icon={History}
       title={activeScanState.status==='error'?'Could not search sessions':'No matches found so far'}
       description={
        activeScanState.status==='error'
         ?`${activeScanState.error??'History could not be read.'} ${activeScanState.errorNextStep??'Try Search again.'}`
         :coverage?.canContinue
          ?`Nothing matched “${activeScanState.query}” in the pages scanned so far. Tap Continue to scan more.`
          :`Nothing matched “${activeScanState.query}” in the ${activeScanState.messagesScanned} scanned messages.`
       }
      />
     )}
    </ScrollView>
    <SectionActions leading={<RoundAction label="Close cross-session search" icon={X} onPress={close}/>}>
     {scanning?(
      <SectionAction label="Stop searching" text="Stop" onPress={stopSearch}/>
     ):(!activeScanState||queryChanged||activeScanState.status==='error')?(
      <SectionAction label="Search messages across sessions" text="Search" primary disabled={!trimmedInput} onPress={()=>startSearch(inputQuery)}/>
     ):coverage?.canContinue?(
      <SectionAction label="Continue searching more sessions" text="Continue" primary onPress={continueSearch}/>
     ):(
      <SectionAction label="Search messages across sessions again" text="Search" disabled={!trimmedInput} onPress={()=>startSearch(inputQuery)}/>
     )}
    </SectionActions>
   </Animated.View>
  </SafeAreaView>
 </MenuTheme>:null,[open,transition.mounted,transition.backdrop,transition.panel,drag.dragStyle,drag.panHandlers,s,colors,scanning,scopeLabel,inputQuery,trimmedInput,queryChanged,coverage,failedDetails,activeScanState,hasMoreSessions,close,openMatch,startSearch,continueSearch,stopSearch]);

 const back=useCallback(()=>{if(open)close();},[open,close]);
 const hosted=useOverlayHost(open,transition.mounted,overlay,back);

 return !hosted?<Modal visible={transition.mounted} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={()=>{if(open)close();}}>{overlay}</Modal>:null;
}

const sTheme=themed(({colors,shadows})=>StyleSheet.create({
 overlay:{flex:1,justifyContent:'flex-end'},
 sheet:{...shadows.popup,maxHeight:'86%',flexShrink:1,backgroundColor:colors.background,borderTopLeftRadius:16,borderTopRightRadius:16,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.subtle},
 header:{paddingHorizontal:16,paddingBottom:8,gap:6},
 titleRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},
 title:{fontSize:16,lineHeight:22,fontWeight:'600',color:colors.foreground,flexShrink:1},
 scopeText:{color:colors.muted,fontSize:12,lineHeight:18},
 clear:{width:48,height:48,minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center'},
 coverageBox:{gap:2,paddingHorizontal:2,paddingTop:2},
 coverageLine:{color:colors.muted,fontSize:12,lineHeight:18,fontWeight:'600'},
 caveatText:{color:colors.muted,fontSize:12,lineHeight:17},
 errorBox:{flexDirection:'row',alignItems:'flex-start',gap:6,paddingTop:4},
 errorBody:{flex:1,minWidth:0,gap:2},
 errorText:{color:colors.foreground,fontSize:12,lineHeight:17,flexShrink:1},
 scroll:{flexGrow:0,flexShrink:1,minHeight:0},
 content:{paddingHorizontal:14,paddingBottom:12,gap:6},
 matchSummary:{color:colors.muted,fontSize:13,lineHeight:18,fontWeight:'600',paddingHorizontal:6,paddingVertical:4},
 groupCard:{borderRadius:16,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.subtle,backgroundColor:colors.panel,overflow:'hidden'},
 row:{minHeight:56,paddingHorizontal:14,paddingVertical:10,flexDirection:'row',alignItems:'center',gap:10},
 rowDivider:{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.subtle},
 rowText:{flex:1,minWidth:0,gap:3},
 rowTitle:{color:colors.foreground,fontSize:14,lineHeight:20,fontWeight:'600'},
 rowMeta:{color:colors.muted,fontSize:12,lineHeight:17},
 rowExcerpt:{color:colors.foreground,fontSize:14,lineHeight:20},
}));
