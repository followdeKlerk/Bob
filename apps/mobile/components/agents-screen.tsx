import {withMenuTheme,ChatTheme,useChatTheme} from '../menu-theme';
import {selectionHaptic} from '../haptics';
import {useAppMotion} from '../app-motion';
import {PersistentMotionSurface} from './motion-surface';
import {PageSearch} from './page-search';
import {EmptyState} from './empty-state';
import {menuButtonChrome} from '../menu-button-style';
import React,{memo,useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Animated,Easing,View,FlatList,Pressable,StyleSheet,ActivityIndicator,Keyboard,Modal,ScrollView,useWindowDimensions,type LayoutChangeEvent,type ListViewToken} from 'react-native';
import {ArrowLeft,Pin,Plus,Ellipsis,Clock3,MessagesSquare,Search,X,Archive,Compass,CornerDownRight} from 'lucide-react-native';
import {Text,TextInput} from './app-text';
import {themed,useTheme,useThemedValue} from '../theme';
import {SectionActions,RoundAction,SECTION_HEADING_TOP} from './section-ui';
import {AgyUsageButton} from './agy-usage';
import {CodexLimitsButton} from './codex-limits';
import {useUsageTrackerPrefs} from '../usage-tracker-prefs';
import {SessionActions} from './session-actions';
import {AgentRosterActions} from './agent-roster-actions';
import {AgentProfilesScreen} from './agent-profiles-screen';
import type {AgentCarouselProps} from './agent-carousel';
import {CrossSessionSearchSheet} from './cross-session-search-sheet';
import type {CrossSessionHistoryRequest} from '../cross-session-search';
import {PebbleBob} from './pebble-bob';
import {AgentAvatar} from './agent-avatar';
import {mascotStateFromPhase} from '../agent-mascot';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useAgentProfiles} from '../use-agent-profiles';
import {buildAgentRoster,filterAgentRoster,type AgentRosterEntry} from '../agent-roster';
// Cap work even on unusually tall viewports. Only native-reported visible rows
// own clocks; the initial report does not require a scroll/interaction.
const MAX_ANIMATED_SESSION_ROWS=8;
import type {SessionAction} from './side-drawer';
import type {AgentSession,AgentStatus,OverviewAgent,SessionFilter} from '../use-agent-overview';
const calendarDay=(date:Date)=>Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000;
const relativeDate=(timestamp:number)=>{const date=new Date(timestamp),now=new Date(),days=calendarDay(now)-calendarDay(date);if(days===0)return 'Today';if(days===1)return 'Yesterday';if(days>1&&days<7)return `${days} days ago`;return date.toLocaleDateString(undefined,{day:'numeric',month:'short',...(date.getFullYear()!==now.getFullYear()?{year:'numeric'}:{})});};
const active=(status:AgentStatus)=>status==='working'||status==='stopping';
const label=(status:AgentStatus)=>({working:'Running',stopping:'Stopping',idle:'Idle',unknown:'Status unavailable'}[status]);
type Props={topInset?:number;agentProfiles?:Omit<AgentCarouselProps,'visible'|'bottomInset'|'newBusy'|'floating'|'showUtilityControls'|'openPanelRef'>;scopeKey?:string;menu?:React.ReactNode;updateIndicator?:React.ReactNode;agy?:{scope:string;autoHideMissing?:boolean;request:(signal:AbortSignal)=>Promise<unknown>};codex?:{scope:string;autoHideMissing?:boolean;request:(signal:AbortSignal)=>Promise<unknown>};messageSearch?:{backendId:string;scope:string;requestHistory:CrossSessionHistoryRequest};sessions:AgentSession[];currentSessionId?:number;hasUnreadReply?:(conversationId:number|undefined,replyUpdatedAt:number|undefined)=>boolean;selected?:{parentId:number;agent:OverviewAgent;title:string};onSelect:(parentId:number,id:number)=>void;onOpenSession:(id:number)=>void;onBack:()=>void;status:string;children:React.ReactNode|((clearance:number)=>React.ReactNode);visible?:boolean;bottomInset?:number;history?:boolean;onHistoryChange:(value:boolean)=>void;workstation?:string;loading?:boolean;hydrating?:boolean;error?:string;onRetry?:()=>void;hasMore?:boolean;onLoadMore?:()=>void;onNew?:()=>void;newBusy?:boolean;onSchedules?:()=>void;onProfiles?:()=>void;onOpenPalette?:(initialQuery?:string)=>void;filter?:SessionFilter;onFilterChange?:(filter:SessionFilter)=>void;onSessionAction?:(id:string,action:SessionAction,title?:string)=>Promise<void>};

function RunningSessionRing({animate,id,size=42}:{animate:boolean;id:number|string;size?:number}){
 const s=useThemedValue(sTheme),motion=useAppMotion();
 const [turn]=useState(()=>new Animated.Value(0));
 useEffect(()=>{
  if(!animate||!motion)return;
  turn.setValue(0);
  const loop=Animated.loop(Animated.timing(turn,{toValue:1,duration:1600,easing:Easing.linear,useNativeDriver:true,isInteraction:false}));
  loop.start();
  return ()=>loop.stop();
 },[animate,motion,turn]);
 return <Animated.View testID={`session-running-ring-${id}`} pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[s.runningRing,{width:size,height:size,borderRadius:size/2},animate&&motion&&{transform:[{rotate:turn.interpolate({inputRange:[0,1],outputRange:['0deg','360deg']})}]}]}/>;
}

const PinnedAgentTile=memo(function PinnedAgentTile({
 entry,
 current,
 unread,
 animate,
 starting,
 disabled,
 hasActions,
 onPress,
 onOpenActions,
}:{
 entry:AgentRosterEntry;
 current:boolean;
 unread:boolean;
 animate:boolean;
 starting:boolean;
 disabled:boolean;
 hasActions:boolean;
 onPress:(entry:AgentRosterEntry)=>void;
 onOpenActions:(entry:AgentRosterEntry)=>void;
}){
 const s=useThemedValue(sTheme),{colors}=useTheme();
 const actionHint=entry.primarySession
  ?`Pinned. Opens ${entry.name} chat. ${label(entry.status)}.${unread?' New reply.':''}${hasActions?' Long press for agent controls.':''}`
  :`Pinned. Starts a chat with ${entry.name}.${hasActions?' Long press for agent controls.':''}`;
 return <Pressable
  testID={`pinned-agent-${entry.key}`}
  accessibilityRole="button"
  accessibilityLabel={entry.primarySession?`Open chat with ${entry.name}`:`Start chat with ${entry.name}`}
  accessibilityState={{selected:current,disabled,busy:starting}}
  accessibilityHint={actionHint}
  disabled={disabled}
  onPress={()=>{selectionHaptic();onPress(entry);}}
  onLongPress={hasActions?()=>{Keyboard.dismiss();onOpenActions(entry);}:undefined}
  style={[s.pinnedTile,disabled&&{opacity:0.55}]}
 >
  <View testID={`pinned-agent-avatar-${entry.key}`} style={s.pinnedAvatar}>
   <AgentAvatar photo={entry.photo} mascot={entry.mascot} mascotState={mascotStateFromPhase(entry.status)} animateMascot={animate} bob={entry.builtin} size={52}/>
   {entry.status==='working'&&entry.primarySession&&<RunningSessionRing animate={animate} id={entry.primarySession.conversationId} size={58}/>}
   {unread&&<View testID={`pinned-agent-unread-${entry.key}`} accessible={false} style={s.pinnedUnreadDot}/>}
   {starting&&<View style={s.pinnedStartingBadge}><ActivityIndicator size="small" color={colors.accent}/></View>}
  </View>
  <Text typography="ui" numberOfLines={1} style={[s.pinnedName,current&&s.currentTitle]}>{entry.name}</Text>
 </Pressable>;
});

const AgentRosterRow=memo(function AgentRosterRow({
 entry,
 index,
 current,
 unread,
 animate,
 starting,
 disabled,
 scopeKey,
 stackDate,
 hasActions,
 onPress,
 onOpenActions,
}:{
 entry:AgentRosterEntry;
 index:number;
 current:boolean;
 unread:boolean;
 animate:boolean;
 starting:boolean;
 disabled:boolean;
 scopeKey:string;
 stackDate:boolean;
 hasActions:boolean;
 onPress:(entry:AgentRosterEntry)=>void;
 onOpenActions:(entry:AgentRosterEntry)=>void;
}){
 const s=useThemedValue(sTheme),{colors}=useTheme();
 const date=entry.updatedAt?<Text testID={`agent-date-${entry.key}`} typography="ui" style={s.date}>{relativeDate(entry.updatedAt)}</Text>:null;
 const hasMetadata=entry.activeHelpers>0||entry.readOnly||(stackDate&&!!date);
 const actionHint=entry.primarySession
  ?`Opens ${entry.name} chat. ${label(entry.status)}.${unread?' New reply.':''}${entry.activeHelpers?` ${entry.activeHelpers} active ${entry.activeHelpers===1?'helper':'helpers'}.`:''}${hasActions?' Long press for agent controls.':''}`
  :`Starts a chat with ${entry.name}.${hasActions?' Long press for agent controls.':''}`;
 return <View testID={`agent-row-${entry.key}`} style={s.session}>
  {index>0&&<View accessible={false} style={s.rosterDivider}/>}
  <View style={s.rootRow}>
   <Pressable
    accessibilityRole="button"
    accessibilityLabel={entry.primarySession?`Open chat with ${entry.name}`:`Start chat with ${entry.name}`}
    accessibilityState={{selected:current,disabled,busy:starting}}
    disabled={disabled}
    onPress={()=>{selectionHaptic();onPress(entry);}}
    onLongPress={hasActions?()=>{Keyboard.dismiss();onOpenActions(entry);}:undefined}
    accessibilityHint={actionHint}
    style={[s.rosterLink,disabled&&{opacity:0.55}]}
   >
    <View style={s.rosterContent}>
     <View testID={`agent-avatar-${entry.key}`} style={s.rosterAvatar}>
      <AgentAvatar photo={entry.photo} mascot={entry.mascot} mascotState={mascotStateFromPhase(entry.status)} animateMascot={animate} bob={entry.builtin} size={42}/>
      {entry.status==='working'&&entry.primarySession&&<RunningSessionRing animate={animate} id={entry.primarySession.conversationId} size={48}/>}
      {starting&&<View style={s.startingBadge}><ActivityIndicator size="small" color={colors.accent}/></View>}
     </View>
     <View style={s.rootDetails}>
      <View testID={`agent-title-line-${entry.key}`} style={s.titleLine}>
       <Text typography="ui" style={[s.sessionTitle,current&&s.currentTitle]} numberOfLines={1}>{entry.name}</Text>
       {entry.pinned&&<Pin accessibilityLabel="Pinned chat" size={14} color={colors.accent} style={s.pinIcon}/>}
       {!stackDate&&date}
      </View>
      {!!entry.subtitle&&<View style={s.subtitleRow}>
       {entry.hasReply&&<CornerDownRight testID={`agent-reply-icon-${entry.key}`} accessible={false} size={13} color={unread?colors.accent:colors.muted} style={s.replyIcon}/>}
       <Text testID={`agent-subtitle-${entry.key}`} typography="ui" style={[s.rosterSubtitle,unread&&s.rosterSubtitleUnread]} numberOfLines={1}>{entry.subtitle}</Text>
       {unread&&<View testID={`agent-unread-${entry.key}`} accessible={false} style={s.unreadDot}/>}
      </View>}
      {hasMetadata&&<View testID={`agent-metadata-${entry.key}`} style={s.metadata}>
       {entry.activeHelpers>0&&<Text typography="ui" style={s.context}>{`${entry.activeHelpers} ${entry.activeHelpers===1?'helper':'helpers'} active`}</Text>}
       {entry.readOnly&&<Text typography="ui" style={s.context}>Read only</Text>}
       {stackDate&&date}
      </View>}
     </View>
    </View>
   </Pressable>
   {hasActions&&<Pressable accessibilityRole="button" accessibilityLabel={`Agent controls for ${entry.name}`} onPress={()=>{Keyboard.dismiss();onOpenActions(entry);}} style={s.rosterOverflow}><Ellipsis size={18} color={colors.muted}/></Pressable>}
  </View>
 </View>;
});

const AgentSessionRow=memo(function AgentSessionRow({session,index,current,animate,scopeKey,stackDate,hasSessionAction,onOpenSession,onOpenActions}:{session:AgentSession;index:number;current:boolean;animate:boolean;scopeKey:string;stackDate:boolean;hasSessionAction:boolean;onOpenSession:(id:number)=>void;onOpenActions:(session:AgentSession)=>void}){
 const s=useThemedValue(sTheme),{colors}=useTheme();
 const activeHelpers=session.agents.filter(agent=>active(agent.status)).length;
 const owner=session.presentation?.agentName??'Bob';
 const showOwner=owner!=='Bob'&&owner.trim().toLowerCase()!==session.title.trim().toLowerCase();
 const date=session.presentation?.updatedAt?<Text testID={`session-date-${session.conversationId}`} typography="ui" style={s.date}>{relativeDate(session.presentation.updatedAt)}</Text>:null;
 return <View testID={`agent-session-${session.conversationId}`} style={s.session}>
  {index>0&&<View accessible={false} style={s.rowDivider}/>}
  <View style={s.rootRow}>
   <Pressable accessibilityRole="button" accessibilityLabel={`Open ${owner} session ${session.title}`} accessibilityState={{selected:current}} onPress={()=>{selectionHaptic();onOpenSession(session.conversationId);}} onLongPress={hasSessionAction?()=>{Keyboard.dismiss();onOpenActions(session);}:undefined} accessibilityHint={`Session ${session.conversationId}. Opens this conversation. ${label(session.status)}.${activeHelpers?` ${activeHelpers} active ${activeHelpers===1?'helper':'helpers'}.`:''}${hasSessionAction?' Long press for session controls.':''}`} style={s.rootLink}>
    <View style={s.rootContent}><View testID={`session-avatar-${session.conversationId}`} style={s.avatar}><PebbleBob active={animate} phase={active(session.status)?'working':'idle'} scope={`${scopeKey}:${session.conversationId}`} photo={session.presentation?.photo} mascot={session.presentation?.mascot} bob={session.presentation?.builtin===true} size={36}/>{session.status==='working'&&<RunningSessionRing animate={animate} id={session.conversationId}/>}</View><View style={s.rootDetails}><View testID={`session-title-line-${session.conversationId}`} style={s.titleLine}><Text typography="ui" style={[s.sessionTitle,current&&s.currentTitle]} numberOfLines={2}>{session.title}</Text>{session.pinned&&<Pin accessibilityLabel="Pinned session" size={14} color={colors.accent} style={s.pinIcon}/>}{!stackDate&&date}</View>{showOwner&&<Text testID={`session-owner-${session.conversationId}`} typography="ui" style={s.support} numberOfLines={1}>{owner}</Text>}
    <View testID={`session-metadata-${session.conversationId}`} style={s.metadata}>{activeHelpers>0&&<Text typography="ui" style={s.context}>{`${activeHelpers} ${activeHelpers===1?'helper':'helpers'} active`}</Text>}{session.readOnly&&<Text typography="ui" style={s.context}>Read only</Text>}{stackDate&&date}</View></View></View>
   </Pressable>
   {hasSessionAction&&<Pressable accessibilityRole="button" accessibilityLabel={`Session controls for ${session.title}`} onPress={()=>{Keyboard.dismiss();onOpenActions(session);}} style={s.overflow}><Ellipsis size={18} color={colors.muted}/></Pressable>}
  </View>
 </View>;
});

const sessionKeyExtractor=(session:AgentSession)=>String(session.conversationId);
const rosterKeyExtractor=(entry:AgentRosterEntry)=>entry.key;

/** Agent-first singular chat roster in Active mode; session history list in
 * Archived/Trash filters or when profile management is unavailable. */
function AgentsScreenContent({topInset=0,agentProfiles,scopeKey='standalone',menu,updateIndicator,codex,agy,messageSearch,workstation,sessions,currentSessionId,hasUnreadReply,selected,onOpenSession,onBack,children,visible=true,bottomInset=0,loading=false,hydrating=false,error,onRetry,hasMore,onLoadMore,newBusy=false,onSchedules,onOpenPalette,filter='all',onFilterChange,onSessionAction}:Props){
 const s=useThemedValue(sTheme),{colors}=useTheme(),chatTheme=useChatTheme();
 const {width,height:windowHeight,fontScale}=useWindowDimensions(),stackDate=width<380||fontScale>=1.25;
 const rosterMode=!!agentProfiles&&filter==='all';
 const {
  profiles,
  bobPhoto,
  bobMascot,
  bobEditable,
  error:profilesError,
  busy:profilesBusy,
  startingId,
  reload:reloadProfiles,
  startProfile,
  startBob,
 }=useAgentProfiles(agentProfiles,visible,newBusy);
 const [profilePanel,setProfilePanel]=useState<string>();
 const profilePanelCloseRef=useRef<(()=>void)|undefined>(undefined);
 const [actionSession,setActionSession]=useState<AgentSession>();
 const [actionEntry,setActionEntry]=useState<AgentRosterEntry>();
 const [messageSearchOpen,setMessageSearchOpen]=useState(false),[messageSearchQuery,setMessageSearchQuery]=useState(''),[messageSearchLaunchToken,setMessageSearchLaunchToken]=useState(0);
 useEffect(()=>{
  if(!visible){
   setActionSession(undefined);
   setActionEntry(undefined);
   setProfilePanel(undefined);
   setMessageSearchOpen(false);
  }
  if(selected||!messageSearch)setMessageSearchOpen(false);
 },[visible,selected,messageSearch]);
 useEffect(()=>{setMessageSearchOpen(false);},[messageSearch?.scope]);
 useEffect(()=>{
  setActionSession(undefined);
  setActionEntry(undefined);
 },[filter]);

 // The host already owns safe areas and IME overlap. Measure whole chrome
 // stacks (including wrapped quota controls and toolbar rows), not guessed
 // individual controls. Content-size measurements remain natural even when a
 // short host caps the two independently scrollable chrome shelves; measuring
 // their capped layouts instead would make compact mode oscillate.
 const [topHeight,setTopHeight]=useState(codex||agy?60:44),[bottomHeight,setBottomHeight]=useState(64);
 const [hostHeight,setHostHeight]=useState<number>();
 const availableHeight=hostHeight??Math.max(0,windowHeight-bottomInset);
 const rowBand=Math.min(120*fontScale,availableHeight*.4);
 const compact=!selected&&topHeight+bottomHeight+rowBand>availableHeight;
 const shelfCap=Math.max(0,(availableHeight-rowBand)/2);
 const topClearance=compact?Math.min(topHeight,shelfCap):topHeight;
 const bottomClearance=compact?Math.min(bottomHeight,shelfCap):bottomHeight;
 const topScroll=useRef<React.ElementRef<typeof ScrollView>>(null),bottomScroll=useRef<React.ElementRef<typeof ScrollView>>(null);
 // Keep the end of each compact shelf reachable: search sits below the rail,
 // and toolbar actions stay exposed. Native shelves retain their drag contract.
 useEffect(()=>{
  if(compact){topScroll.current?.scrollToEnd({animated:false});bottomScroll.current?.scrollToEnd({animated:false});}
  else{topScroll.current?.scrollTo({y:0,animated:false});bottomScroll.current?.scrollTo({y:0,animated:false});}
 },[compact]);
 // Content can stay unchanged while a compact shelf gets shorter. Align only
 // after its native viewport height changes, not on unrelated screen renders.
 const shelfHeights=useRef<{top?:number;bottom?:number}>({});
 const alignShelf=(event:LayoutChangeEvent,edge:'top'|'bottom')=>{
  const height=event.nativeEvent.layout.height;
  if(!Number.isFinite(height)||height<=0||shelfHeights.current[edge]===height)return;
  shelfHeights.current[edge]=height;
  if(compact)(edge==='top'?topScroll:bottomScroll).current?.scrollToEnd({animated:false});
 };
 const measureHost=(event:LayoutChangeEvent)=>{const height=event.nativeEvent.layout.height;if(Number.isFinite(height)&&height>0)setHostHeight(height);};
 const measureTop=(_width:number,height:number)=>{if(!selected&&Number.isFinite(height)&&height>=0)setTopHeight(height);if(compact)topScroll.current?.scrollToEnd({animated:false});};
 const measureBottom=(_width:number,height:number)=>{if(!selected&&Number.isFinite(height)&&height>=0)setBottomHeight(height);if(compact)bottomScroll.current?.scrollToEnd({animated:false});};
 const [query,setQuery]=useState(''),[searchOpen,setSearchOpen]=useState(false);
 const searchInput=useRef<React.ComponentRef<typeof TextInput>>(null);
 // Focus only on explicit opening, never on IME/compact remeasurement: native
 // Back must be free to dismiss the keyboard without immediately reopening it.
 useEffect(()=>{if(searchOpen)searchInput.current?.focus();},[searchOpen]);
 const closeSearch=()=>{setQuery('');setSearchOpen(false);Keyboard.dismiss();};

 const sessionRows=useMemo(()=>{
  const term=query.trim().toLowerCase();
  return sessions.filter(session=>!term||session.title.toLowerCase().includes(term)||String(session.conversationId).includes(term)||(session.presentation?.agentName??'Bob').toLowerCase().includes(term))
   .sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||Number(active(b.status)||b.agents.some(agent=>active(agent.status)))-Number(active(a.status)||a.agents.some(agent=>active(agent.status))));
 },[sessions,query]);

 const rosterLoadingEmpty=rosterMode&&loading&&!sessions.length&&!profiles.length;
 const allRosterEntries=useMemo(
  ()=>rosterMode&&!rosterLoadingEmpty?buildAgentRoster(sessions,profiles,bobPhoto,bobEditable,bobMascot):[],
  [rosterMode,rosterLoadingEmpty,sessions,profiles,bobPhoto,bobEditable,bobMascot],
 );
 const rosterRows=useMemo(
  ()=>rosterMode?filterAgentRoster(allRosterEntries,query):[],
  [rosterMode,allRosterEntries,query],
 );
 const showPinnedStrip=rosterMode&&!query.trim();
 const pinnedRosterEntries=useMemo(
  ()=>showPinnedStrip?rosterRows.filter(entry=>entry.pinned):[],
  [showPinnedStrip,rosterRows],
 );
 const listRosterRows=useMemo(
  ()=>showPinnedStrip&&pinnedRosterEntries.length?rosterRows.filter(entry=>!entry.pinned):rosterRows,
  [showPinnedStrip,pinnedRosterEntries.length,rosterRows],
 );

 const [viewableKeys,setViewableKeys]=useState<string[]>([]);
 const onViewableItemsChanged=useRef(({viewableItems}:{viewableItems:ListViewToken[]})=>{
  const keys=viewableItems.filter(token=>token.isViewable).slice(0,MAX_ANIMATED_SESSION_ROWS).map(token=>{
   const item=token.item as AgentRosterEntry|AgentSession;
   return 'key' in item?item.key:String(item.conversationId);
  });
  setViewableKeys(previous=>previous.length===keys.length&&previous.every((k,index)=>k===keys[index])?previous:keys);
 }).current;
 const viewabilityConfig=useRef({itemVisiblePercentThreshold:1,waitForInteraction:false,minimumViewTime:0}).current;
 const animateRows=visible&&!selected&&!actionSession&&!actionEntry&&!profilePanel&&!messageSearchOpen;
 // FlatList is pure: the first native viewability report must repaint its rows.
 const rowState=useMemo(()=>({currentSessionId,viewableKeys,animateRows,startingId,profilesBusy,newBusy,hasUnreadReply}),[currentSessionId,viewableKeys,animateRows,startingId,profilesBusy,newBusy,hasUnreadReply]);
 const viewableSet=useMemo(()=>new Set(viewableKeys),[viewableKeys]);

 const openSessionRef=useRef(onOpenSession);openSessionRef.current=onOpenSession;
 const handleOpenSession=useCallback((id:number)=>openSessionRef.current(id),[]);
 const hasSessionAction=!!onSessionAction;
 const actionDisabled=profilesBusy||newBusy;

 const openProfilePanel=useCallback((panel:string)=>{
  if(profilesBusy||newBusy)return;
  Keyboard.dismiss();
  setProfilePanel(panel);
 },[profilesBusy,newBusy]);

 const closeProfilePanel=useCallback(()=>{
  setProfilePanel(undefined);
  void reloadProfiles(true);
 },[reloadProfiles]);

 const handleRosterPress=useCallback((entry:AgentRosterEntry)=>{
  if(entry.primarySession){
   openSessionRef.current(entry.primarySession.conversationId);
   return;
  }
  if(entry.builtin){
   startBob();
   return;
  }
  if(entry.profileId){
   void startProfile(entry.profileId);
  }
 },[startBob,startProfile]);

 const renderRosterItem=useCallback(({item:entry,index}:{item:AgentRosterEntry;index:number})=>{
  const isCurrent=currentSessionId!==undefined&&(entry.primarySession?.conversationId===currentSessionId||entry.otherSessions.some(s=>s.conversationId===currentSessionId));
  const isUnread=!!hasUnreadReply?.(entry.primarySession?.conversationId,entry.replyUpdatedAt);
  const hasEntryActions=entry.editable||!entry.archivedProfile||(!!entry.primarySession&&hasSessionAction)||entry.otherSessions.length>0;
  return <AgentRosterRow
   entry={entry}
   index={index}
   current={isCurrent}
   unread={isUnread}
   animate={animateRows&&viewableSet.has(entry.key)}
   starting={startingId===entry.key||(entry.builtin&&newBusy&&!entry.primarySession)}
   disabled={actionDisabled&&!entry.primarySession}
   scopeKey={scopeKey}
   stackDate={stackDate}
   hasActions={hasEntryActions}
   onPress={handleRosterPress}
   onOpenActions={setActionEntry}
  />;
 },[currentSessionId,hasUnreadReply,animateRows,viewableSet,startingId,newBusy,actionDisabled,scopeKey,stackDate,hasSessionAction,handleRosterPress]);

 const renderSessionItem=useCallback(({item:session,index}:{item:AgentSession;index:number})=>(
  <AgentSessionRow session={session} index={index} current={currentSessionId===session.conversationId} animate={animateRows&&viewableSet.has(String(session.conversationId))} scopeKey={scopeKey} stackDate={stackDate} hasSessionAction={hasSessionAction} onOpenSession={handleOpenSession} onOpenActions={setActionSession}/>
 ),[currentSessionId,animateRows,viewableSet,scopeKey,stackDate,hasSessionAction,handleOpenSession]);

 const action=(name:string,text:string,onPress:()=>void,disabled=false,primary=false)=><Pressable accessibilityRole="button" accessibilityLabel={name} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[s.action,primary&&s.primary,disabled&&{opacity:.45}]}>{primary&&<Plus size={19} color={colors.onAccent}/>}<Text typography="ui" style={[s.actionText,primary&&s.primaryText]}>{text}</Text></Pressable>;
 const hydratingEmpty=hydrating&&!sessions.length&&(!rosterMode||!profiles.length);
 const {prefs:trackerPrefs}=useUsageTrackerPrefs();
 const showCodex=trackerPrefs.enabled&&!trackerPrefs.hideCodex&&!!codex;
 const showAgy=trackerPrefs.enabled&&!trackerPrefs.hideAgy&&!!agy;
 const summary=<View testID="sessions-status-controls" pointerEvents="box-none" style={s.statusControls}>
  {!rosterMode&&<Text testID="sessions-count" typography="ui" accessibilityLiveRegion="polite" style={s.count}>{hydratingEmpty?' ':sessionRows.length}{hydratingEmpty?'':' '}{hydratingEmpty?'':sessionRows.length===1?'session':'sessions'}</Text>}
  <View pointerEvents="box-none" style={s.topRightControls}>
   {visible&&(showCodex||showAgy)&&<View testID="sessions-quota-controls" pointerEvents="box-none" style={s.quotaControls}>{showCodex&&<CodexLimitsButton key={codex.scope} scope={codex.scope} workstation={workstation} autoHideMissing={codex.autoHideMissing??trackerPrefs.autoHideMissing} request={codex.request}/>}{showAgy&&<AgyUsageButton scope={agy.scope} workstation={workstation} autoHideMissing={agy.autoHideMissing??trackerPrefs.autoHideMissing} request={agy.request}/>}</View>}
  </View>
 </View>;

 const listHeader=(!hydratingEmpty&&((!sessions.length&&(error||loading))||(rosterMode&&!!profilesError)))
  ?<View style={s.listHeading}>
   {!!error&&!sessions.length&&<View style={s.notice}><Text typography="ui" accessibilityLiveRegion="polite" style={s.context}>{error}</Text>{onRetry&&action('Retry agent overview','Retry',onRetry)}</View>}
   {rosterMode&&!!profilesError&&<View style={s.notice}><Text typography="ui" accessibilityLiveRegion="polite" style={s.context}>{profilesError}</Text>{action('Reload agents','Retry',()=>void reloadProfiles(false))}</View>}
   {loading&&!sessions.length&&<ActivityIndicator accessibilityLabel="Refreshing agents" size="small" color={colors.accent}/>}
  </View>
  :undefined;

 const pinnedHeader=pinnedRosterEntries.length>0
  ?<View testID="pinned-agents-strip" style={s.pinnedStrip}>
   <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.pinnedStripContent}>
    {pinnedRosterEntries.map((entry,idx)=>{
     const isCurrent=currentSessionId!==undefined&&(entry.primarySession?.conversationId===currentSessionId||entry.otherSessions.some(item=>item.conversationId===currentSessionId));
     const isUnread=!!hasUnreadReply?.(entry.primarySession?.conversationId,entry.replyUpdatedAt);
     const hasEntryActions=entry.editable||!entry.archivedProfile||(!!entry.primarySession&&hasSessionAction)||entry.otherSessions.length>0;
     return <PinnedAgentTile
      key={entry.key}
      entry={entry}
      current={isCurrent}
      unread={isUnread}
      animate={animateRows&&idx<MAX_ANIMATED_SESSION_ROWS}
      starting={startingId===entry.key||(entry.builtin&&newBusy&&!entry.primarySession)}
      disabled={actionDisabled&&!entry.primarySession}
      hasActions={hasEntryActions}
      onPress={handleRosterPress}
      onOpenActions={setActionEntry}
     />;
    })}
   </ScrollView>
   {listRosterRows.length>0&&<View accessible={false} style={s.pinnedDivider}/>}
  </View>
  :null;

 const rosterListHeader=listHeader||pinnedHeader?<View>{listHeader}{pinnedHeader}</View>:undefined;

 return <PersistentMotionSurface active={visible} testID="agents-screen" pointerEvents={visible?'auto':'none'} accessibilityElementsHidden={!visible} importantForAccessibility={visible?'auto':'no-hide-descendants'} style={[s.screen,{opacity:visible?1:0,bottom:bottomInset}]}>
  <View testID="agent-screen-content" onLayout={measureHost} style={s.body} accessibilityElementsHidden={!!actionSession||!!actionEntry||!!profilePanel||messageSearchOpen} importantForAccessibility={actionSession||actionEntry||profilePanel||messageSearchOpen?'no-hide-descendants':'auto'}>
   <View testID="sessions-top-chrome" pointerEvents="box-none" style={!selected?[s.topChrome,compact&&{maxHeight:shelfCap}]:undefined}>
   <ScrollView ref={topScroll} testID="sessions-top-chrome-scroll" pointerEvents={compact?'auto':'box-none'} onLayout={event=>alignShelf(event,'top')} scrollEnabled={compact} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={compact} onContentSizeChange={measureTop} style={[s.chromeScroll,compact&&{maxHeight:shelfCap}]} contentContainerStyle={s.chromeContent}>
   {selected?<View testID="sessions-heading" pointerEvents="box-none" style={s.heading}><Text typography="ui" accessibilityRole="header" style={s.headingText}>{selected.agent.name}</Text><Text typography="ui" style={s.context}>{`${selected.title} · View only`}</Text></View>:<View testID="sessions-heading" pointerEvents="box-none" style={[s.listHeadingRow,{paddingTop:topInset+10}]}>{summary}</View>}
   {searchOpen&&<View testID="sessions-search-and-filters" pointerEvents="box-none" style={[s.tools,selected&&{display:'none'}]}>
    <PageSearch inputRef={searchInput} label="Search sessions" hint={rosterMode?'Searches agent names, purposes and recent chats':'Searches loaded session titles, IDs and owners'} placeholder={rosterMode?'Search agents…':'Search sessions…'} value={query} onChangeText={setQuery} trailing={<Pressable accessibilityRole="button" accessibilityLabel="Close session search" accessibilityHint="Clears the search and shows all loaded chats" onPress={closeSearch} style={s.utility}><X size={22} color={colors.foreground}/></Pressable>}/>
    {messageSearch&&!!query.trim()&&<Pressable testID="sessions-search-messages-trigger" accessibilityRole="button" accessibilityLabel="Search messages across sessions" accessibilityHint="Scans visible messages in listed main sessions in small batches" onPress={()=>{const term=query.trim();Keyboard.dismiss();setMessageSearchQuery(term);setMessageSearchLaunchToken(token=>token+1);setMessageSearchOpen(true);}} style={s.searchHandoff}><MessagesSquare size={16} color={colors.accent}/><Text typography="ui" numberOfLines={2} style={s.searchHandoffText}>{`Search messages across chats for “${query.trim()}”`}</Text></Pressable>}
    {onOpenPalette&&!!query.trim()&&<Pressable testID="sessions-search-palette-handoff" accessibilityRole="button" accessibilityLabel="Search screens and settings" onPress={()=>{const term=query.trim();closeSearch();onOpenPalette(term);}} style={s.searchHandoff}><Compass size={16} color={colors.muted}/><Text typography="ui" style={s.searchHandoffText}>{`Jump to “${query.trim()}” in screens & settings`}</Text></Pressable>}
   </View>}
   </ScrollView></View>
   <View style={s.body}>
    <View testID="sessions-list-content" pointerEvents={selected?'none':'auto'} accessibilityElementsHidden={!!selected} importantForAccessibility={selected?'no-hide-descendants':'auto'} style={[s.body,{opacity:selected?0:1}]}>
     <View testID="sessions-scroll-region" style={s.body}>
     {rosterMode?<FlatList
      testID="session-list"
      data={listRosterRows}
      extraData={rowState}
      onViewableItemsChanged={onViewableItemsChanged}
      viewabilityConfig={viewabilityConfig}
      keyExtractor={rosterKeyExtractor}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      style={s.body}
      contentContainerStyle={[s.list,{paddingTop:topClearance+12,paddingBottom:bottomClearance+24}]}
      ListHeaderComponent={rosterListHeader}
      ListEmptyComponent={hydratingEmpty||pinnedRosterEntries.length>0?undefined:<EmptyState icon={MessagesSquare} title={loading?'Loading agents…':error?'Agents could not be loaded':query?'No matching agents':'No agents yet'} description={error?'Check your connection and try Retry.':loading?'Fetching this list…':query?'Try another agent name or recent topic.':'Create an agent or start a chat with Bob.'}/>}
      renderItem={renderRosterItem}
     />:<FlatList
      testID="session-list"
      data={sessionRows}
      extraData={rowState}
      onViewableItemsChanged={onViewableItemsChanged}
      viewabilityConfig={viewabilityConfig}
      keyExtractor={sessionKeyExtractor}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      style={s.body}
      contentContainerStyle={[s.list,{paddingTop:topClearance+12,paddingBottom:bottomClearance+24}]}
      ListHeaderComponent={listHeader}
      ListEmptyComponent={hydratingEmpty?undefined:<EmptyState icon={MessagesSquare} title={loading?'Loading sessions…':error?'Sessions could not be loaded':query?'No matching conversations':filter==='trash'?'Trash is empty':filter==='archived'?'No archived sessions':'No sessions yet'} description={error?'Check your connection and try Retry.':loading?'Fetching this list…':query?'Try another session title, ID or owner.':filter==='all'?'Start a new session with Bob.':'Sessions you move here will appear in this list.'}/>}
      ListFooterComponent={hasMore&&onLoadMore?action('Load more agent sessions','More sessions',onLoadMore,loading):undefined}
      renderItem={renderSessionItem}
     />}
     </View>
    </View>
    {!!selected&&<View style={s.viewer}><View style={[s.body,{backgroundColor:chatTheme.colors.background}]}><ChatTheme>{typeof children==='function'?children(0):children}</ChatTheme></View></View>}
   </View>
   <View testID="sessions-bottom-chrome" pointerEvents="box-none" style={!selected?[s.bottomChrome,compact&&{maxHeight:shelfCap}]:undefined}>
   <ScrollView ref={bottomScroll} testID="sessions-bottom-chrome-scroll" pointerEvents={compact?'auto':'box-none'} onLayout={event=>alignShelf(event,'bottom')} scrollEnabled={compact} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={compact} onContentSizeChange={measureBottom} style={[s.chromeScroll,compact&&{maxHeight:shelfCap}]} contentContainerStyle={s.chromeContent}>
   <View testID="sessions-bottom-bar" pointerEvents="box-none" style={[s.bottomBar,selected&&{backgroundColor:colors.background}]}>
    {visible&&!selected&&updateIndicator&&<View testID="sessions-build-status" pointerEvents="box-none" style={s.buildStatus}>{updateIndicator}</View>}
    <View testID="sessions-action-dock" pointerEvents={selected?'box-none':'auto'} style={!selected?s.dock:undefined}>
    {selected?<SectionActions overlay={false} compact={false} menu={menu} leading={<RoundAction label="Back to agent list" icon={ArrowLeft} onPress={onBack}/>}/>:<View testID="section-footer" style={s.dockRow}>
     <Pressable accessibilityRole="button" accessibilityLabel="Open session search" accessibilityHint={rosterMode?'Show search for agents and chats':'Show search for loaded session titles, IDs and owners'} accessibilityState={{expanded:searchOpen}} onPress={()=>{if(searchOpen)searchInput.current?.focus();else setSearchOpen(true);}} style={s.dockAction}>
      <Search size={20} color={colors.foreground}/>
      <Text typography="ui" accessible={false} numberOfLines={1} style={s.dockLabel}>Search</Text>
     </Pressable>
     {onSchedules&&<Pressable accessibilityRole="button" accessibilityLabel="Schedules" onPress={onSchedules} style={s.dockAction}>
      <Clock3 size={20} color={colors.foreground}/>
      <Text typography="ui" accessible={false} numberOfLines={1} style={s.dockLabel}>Schedules</Text>
     </Pressable>}
     {agentProfiles&&<Pressable accessibilityRole="button" accessibilityLabel="Create agent" disabled={actionDisabled} onPress={()=>openProfilePanel('create')} style={[s.dockAction,actionDisabled&&{opacity:.5}]}>
      <Plus size={20} color={colors.foreground}/>
      <Text typography="ui" accessible={false} numberOfLines={1} style={s.dockLabel}>New</Text>
     </Pressable>}
     {agentProfiles&&<Pressable accessibilityRole="button" accessibilityLabel="Archived agents" disabled={actionDisabled} onPress={()=>openProfilePanel('archived')} style={[s.dockAction,actionDisabled&&{opacity:.5}]}>
      <Archive size={19} color={colors.foreground}/>
      <Text typography="ui" accessible={false} numberOfLines={1} style={s.dockLabel}>Archived</Text>
     </Pressable>}
     {!!menu&&<View testID="section-footer-menu" style={s.dockMenuSlot}>{menu}</View>}
    </View>}</View></View>
   </ScrollView></View>
  </View>
  {messageSearch&&<CrossSessionSearchSheet open={visible&&!selected&&messageSearchOpen} backendId={messageSearch.backendId} scope={messageSearch.scope} filter={filter} workstation={workstation} sessions={sessions} hasMoreSessions={!!hasMore} initialQuery={messageSearchQuery} launchToken={messageSearchLaunchToken} requestHistory={messageSearch.requestHistory} onOpenSession={handleOpenSession} onClose={()=>setMessageSearchOpen(false)}/>}
  {visible&&actionSession&&onSessionAction&&<SessionActions key={actionSession.conversationId} scopeKey={scopeKey} session={actionSession} onClose={()=>setActionSession(undefined)} onAction={onSessionAction}/>}
  {visible&&actionEntry&&<AgentRosterActions
   key={actionEntry.key}
   scopeKey={scopeKey}
   entry={actionEntry}
   onClose={()=>setActionEntry(undefined)}
   onEdit={actionEntry.editable?()=>openProfilePanel(actionEntry.builtin?'bob':actionEntry.profileId!):undefined}
   onNewChat={!actionEntry.archivedProfile?()=>{if(actionEntry.builtin)startBob();else if(actionEntry.profileId)void startProfile(actionEntry.profileId);}:undefined}
   onOpenSession={handleOpenSession}
   onSessionAction={onSessionAction}
   formatDate={relativeDate}
  />}
  {visible&&agentProfiles&&profilePanel&&<Modal visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={()=>profilePanelCloseRef.current?.()}>
   <SafeAreaView edges={['bottom']} style={{flex:1,backgroundColor:colors.background}}>
    <View style={{flex:1}}>
     <AgentProfilesScreen
      key={agentProfiles.scopeKey+':'+profilePanel}
      scopeKey={agentProfiles.scopeKey}
      request={agentProfiles.request}
      onBack={closeProfilePanel}
      requestCloseRef={profilePanelCloseRef}
      onDone={closeProfilePanel}
      initialEditor={profilePanel==='archived'?undefined:profilePanel}
      archivedOnly={profilePanel==='archived'}
      onStart={agentProfiles.onStart}
      onNewBob={agentProfiles.onNewBob}
      bottomInset={bottomInset}
     />
    </View>
   </SafeAreaView>
  </Modal>}
 </PersistentMotionSurface>;
}
const sTheme=themed(({colors,shadows})=>StyleSheet.create({
 chromeScroll:{flexGrow:0,flexShrink:1},chromeContent:{flexGrow:0},
 topChrome:{position:'absolute',top:0,left:0,right:0,zIndex:1},bottomChrome:{position:'absolute',bottom:0,left:0,right:0,zIndex:2},
 screen:{position:'absolute',top:0,bottom:0,left:0,right:0,backgroundColor:colors.background,zIndex:25},body:{flex:1,minHeight:0},
 heading:{paddingHorizontal:16,paddingTop:SECTION_HEADING_TOP,paddingBottom:8},listHeadingRow:{paddingHorizontal:16,paddingBottom:6,flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:8},statusControls:{flex:1,flexDirection:'row',flexWrap:'wrap',maxWidth:'100%',alignItems:'center',justifyContent:'space-between',flexShrink:1,columnGap:12,rowGap:6},topRightControls:{flexDirection:'row',flexWrap:'wrap',maxWidth:'100%',alignItems:'center',gap:8,marginLeft:'auto'},count:{color:colors.muted,fontSize:13,lineHeight:20,fontWeight:'500',paddingVertical:8},quotaControls:{flexDirection:'row',flexWrap:'wrap',maxWidth:'100%',alignItems:'center',gap:8},searchHandoff:{minHeight:48,paddingHorizontal:12,paddingVertical:10,borderRadius:12,backgroundColor:colors.surface,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,flexDirection:'row',alignItems:'center',gap:8},searchHandoffText:{color:colors.foreground,fontSize:14,lineHeight:20,flex:1,flexShrink:1},headingText:{flexShrink:1,color:colors.foreground,fontSize:26,lineHeight:34,fontWeight:'600'},context:{color:colors.muted,fontSize:13,lineHeight:20},tools:{paddingHorizontal:16,gap:8,paddingBottom:8},
 utility:{width:48,height:48,minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center'},
 dockRow:{flexDirection:'row',alignItems:'stretch',justifyContent:'space-evenly',paddingHorizontal:6,paddingVertical:4},
 dockAction:{flex:1,minWidth:48,minHeight:54,paddingHorizontal:2,paddingVertical:6,alignItems:'center',justifyContent:'center',gap:3},
 dockMenuSlot:{flex:1,minWidth:48,minHeight:54,alignItems:'center',justifyContent:'center'},
 dockLabel:{color:colors.muted,fontSize:11,lineHeight:14,fontWeight:'500',textAlign:'center'},
 list:{paddingHorizontal:16,paddingTop:12,paddingBottom:24},listHeading:{paddingTop:4,paddingBottom:8,gap:8},
 session:{position:'relative'},rowDivider:{height:StyleSheet.hairlineWidth,backgroundColor:`${colors.border}44`,marginLeft:48},rosterDivider:{height:StyleSheet.hairlineWidth,backgroundColor:`${colors.border}44`,marginLeft:56},rootRow:{flexDirection:'row'},
 rootContent:{flexDirection:'row',alignItems:'flex-start',gap:12},rosterContent:{flexDirection:'row',alignItems:'center',gap:14},avatar:{width:36,height:36,marginTop:2,justifyContent:'center',alignItems:'center'},rosterAvatar:{width:42,height:42,justifyContent:'center',alignItems:'center'},startingBadge:{position:'absolute',top:0,left:0,right:0,bottom:0,borderRadius:21,backgroundColor:`${colors.background}bb`,alignItems:'center',justifyContent:'center'},runningRing:{position:'absolute',top:-3,left:-3,borderWidth:2,borderColor:colors.border,borderTopColor:colors.accent,borderRightColor:colors.accent},currentTitle:{color:colors.accent},rootDetails:{flex:1,minWidth:0,gap:3},date:{color:colors.muted,fontSize:12,lineHeight:20,paddingTop:1,flexShrink:0},pinIcon:{marginTop:4,flexShrink:0},support:{color:colors.muted,fontSize:12,lineHeight:18},subtitleRow:{flexDirection:'row',alignItems:'center',gap:5,minWidth:0},replyIcon:{flexShrink:0},rosterSubtitle:{flex:1,minWidth:0,color:colors.muted,fontSize:14,lineHeight:20},rosterSubtitleUnread:{color:colors.foreground,fontWeight:'500'},unreadDot:{width:8,height:8,borderRadius:4,backgroundColor:colors.accent,flexShrink:0},pinnedStrip:{paddingBottom:6},pinnedStripContent:{flexDirection:'row',alignItems:'flex-start',gap:14,paddingVertical:6,paddingHorizontal:2},pinnedTile:{minWidth:68,maxWidth:84,minHeight:78,alignItems:'center',justifyContent:'flex-start',gap:6,paddingVertical:4,paddingHorizontal:2},pinnedAvatar:{width:56,height:56,justifyContent:'center',alignItems:'center'},pinnedName:{fontSize:12,lineHeight:16,fontWeight:'600',color:colors.foreground,textAlign:'center',maxWidth:80},pinnedUnreadDot:{position:'absolute',top:0,right:0,width:12,height:12,borderRadius:6,backgroundColor:colors.accent,borderWidth:2,borderColor:colors.background},pinnedStartingBadge:{position:'absolute',top:0,left:0,right:0,bottom:0,borderRadius:28,backgroundColor:`${colors.background}bb`,alignItems:'center',justifyContent:'center'},pinnedDivider:{height:StyleSheet.hairlineWidth,backgroundColor:`${colors.border}55`,marginTop:6,marginBottom:4},rootLink:{flex:1,minWidth:0,minHeight:56,paddingVertical:9,justifyContent:'flex-start'},rosterLink:{flex:1,minWidth:0,minHeight:64,paddingVertical:10,justifyContent:'center'},titleLine:{flexDirection:'row',alignItems:'center',gap:8},sessionTitle:{flex:1,minWidth:0,fontSize:16,lineHeight:22,fontWeight:'600',color:colors.foreground},metadata:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',columnGap:8},state:{flexDirection:'row',alignItems:'center',flexShrink:1,minWidth:0,gap:5},dot:{width:6,height:6,borderRadius:3,flexShrink:0},statusText:{fontSize:12,lineHeight:18,color:colors.muted,flexShrink:1},overflow:{width:48,minWidth:48,minHeight:48,paddingTop:11,alignSelf:'flex-start',alignItems:'center',justifyContent:'flex-start'},rosterOverflow:{width:48,minWidth:48,minHeight:64,alignSelf:'center',alignItems:'center',justifyContent:'center'},
 action:{...menuButtonChrome({colors,shadows}).pill,minHeight:48,minWidth:48,maxWidth:'100%',paddingHorizontal:16,paddingVertical:10,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8},primary:{...menuButtonChrome({colors,shadows}).primary},primaryText:{...menuButtonChrome({colors,shadows}).primaryLabel},actionText:{...menuButtonChrome({colors,shadows}).label,flexShrink:1,fontSize:15,lineHeight:22,fontWeight:'600',color:colors.foreground},bottomBar:{flexShrink:0},dock:{marginHorizontal:12,marginBottom:8,borderRadius:28,backgroundColor:colors.surface,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border},buildStatus:{minWidth:0,paddingHorizontal:20,paddingTop:8,paddingBottom:8,alignItems:'flex-start'},empty:{paddingVertical:32,gap:8},emptyTitle:{fontSize:17,lineHeight:25,color:colors.foreground},notice:{gap:8},viewer:{position:'absolute',top:0,bottom:0,left:0,right:0,backgroundColor:colors.background},connectionStatus:{color:colors.muted,fontSize:12,lineHeight:18,paddingHorizontal:16,paddingVertical:4},
}));

const ThemedAgentsScreen=withMenuTheme(AgentsScreenContent);
/** The unopened session list has no background responsibility (the overview
 * poll lives in SessionMain). Avoid its hidden native tree on chat startup and
 * typing. Once visited, retain the same list/search and visibility fences. */
export const AgentsScreen=memo(function AgentsScreen(props:Props){
 const visited=useRef(false);
 if(props.visible!==false)visited.current=true;
 return visited.current?<ThemedAgentsScreen key={props.scopeKey} {...props}/>:null;
},(prev,next)=>prev.visible===false&&next.visible===false&&prev.scopeKey===next.scopeKey);
