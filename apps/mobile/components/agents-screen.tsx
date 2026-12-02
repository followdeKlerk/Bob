import {useModalTransition} from './modal-transition';
import {useOverlayHost} from './overlay-host';
import {MenuTheme,withMenuTheme,ChatTheme,useChatTheme} from '../menu-theme';
import {selectionHaptic} from '../haptics';
import {PersistentMotionSurface} from './motion-surface';
import {PageSearch} from './page-search';
import {EmptyState} from './empty-state';
import {menuButtonChrome} from '../menu-button-style';
import React,{memo,useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Animated,View,FlatList,Pressable,StyleSheet,ActivityIndicator,Keyboard,Modal,ScrollView,useWindowDimensions,type LayoutChangeEvent,type ListViewToken} from 'react-native';
import {ChevronDown,ArrowLeft,Pin,Plus,Ellipsis,Clock3,Check,MessagesSquare,Search,X,Archive} from 'lucide-react-native';
import {Text,TextInput} from './app-text';
import {themed,useTheme,useThemedValue} from '../theme';
import {EdgeFade} from './edge-fade';
import {SectionActions,RoundAction,SECTION_HEADING_TOP} from './section-ui';
import {SheetDragHandle,useSheetDrag} from './sheet-drag-handle';
import {AgyUsageButton} from './agy-usage';
import {CodexLimitsButton} from './codex-limits';
import {SessionActions} from './session-actions';
import {AgentCarousel,type AgentCarouselProps} from './agent-carousel';
import {PebbleBob} from './pebble-bob';
import {SafeAreaView} from 'react-native-safe-area-context';
// Cap work even on unusually tall viewports. Only native-reported visible rows
// own clocks; the initial report does not require a scroll/interaction.
const MAX_ANIMATED_SESSION_WISPS=8;
const FILTERS=[{value:'all',text:'Active'},{value:'archived',text:'Archived'},{value:'trash',text:'Trash'}] as const;
import type {SessionAction} from './side-drawer';
import type {AgentSession,AgentStatus,OverviewAgent,SessionFilter} from '../use-agent-overview';
const calendarDay=(date:Date)=>Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000;
const relativeDate=(timestamp:number)=>{const date=new Date(timestamp),now=new Date(),days=calendarDay(now)-calendarDay(date);if(days===0)return 'Today';if(days===1)return 'Yesterday';if(days>1&&days<7)return `${days} days ago`;return date.toLocaleDateString(undefined,{day:'numeric',month:'short',...(date.getFullYear()!==now.getFullYear()?{year:'numeric'}:{})});};
const distinctPreview=(title:string,preview?:string)=>{
 const p=preview?.trim();if(!p)return undefined;
 const norm=(v:string)=>v.toLowerCase().replace(/(?:\.{3}|…)+$/,'').replace(/\s+/g,' ').trim();
 const nt=norm(title),np=norm(p);
 if(!np||nt===np||(np.length>=12&&nt.startsWith(np))||(nt.length>=12&&np.startsWith(nt)))return undefined;
 return p;
};
const active=(status:AgentStatus)=>status==='working'||status==='stopping';
const label=(status:AgentStatus)=>({working:'Running',stopping:'Stopping',idle:'Idle',unknown:'Status unavailable'}[status]);
type Props={agentProfiles?:Omit<AgentCarouselProps,'visible'|'bottomInset'|'newBusy'|'floating'|'showUtilityControls'|'openPanelRef'>;scopeKey?:string;menu?:React.ReactNode;updateIndicator?:React.ReactNode;agy?:{scope:string;request:(signal:AbortSignal)=>Promise<unknown>};codex?:{scope:string;request:(signal:AbortSignal)=>Promise<unknown>};sessions:AgentSession[];currentSessionId?:number;selected?:{parentId:number;agent:OverviewAgent;title:string};onSelect:(parentId:number,id:number)=>void;onOpenSession:(id:number)=>void;onBack:()=>void;status:string;children:React.ReactNode|((clearance:number)=>React.ReactNode);visible?:boolean;bottomInset?:number;history?:boolean;onHistoryChange:(value:boolean)=>void;workstation?:string;loading?:boolean;error?:string;onRetry?:()=>void;hasMore?:boolean;onLoadMore?:()=>void;onNew?:()=>void;newBusy?:boolean;onSchedules?:()=>void;onProfiles?:()=>void;filter?:SessionFilter;onFilterChange?:(filter:SessionFilter)=>void;onSessionAction?:(id:string,action:SessionAction,title?:string)=>Promise<void>};
const AgentSessionRow=memo(function AgentSessionRow({session,index,current,animate,scopeKey,stackDate,hasSessionAction,onOpenSession,onOpenActions}:{session:AgentSession;index:number;current:boolean;animate:boolean;scopeKey:string;stackDate:boolean;hasSessionAction:boolean;onOpenSession:(id:number)=>void;onOpenActions:(session:AgentSession)=>void}){
 const s=useThemedValue(sTheme),{colors}=useTheme();
 const activeHelpers=session.agents.filter(agent=>active(agent.status)).length;
 const owner=session.presentation?.agentName??'Bob';
 const showOwner=owner!=='Bob'&&owner.trim().toLowerCase()!==session.title.trim().toLowerCase();
 const preview=distinctPreview(session.title,session.presentation?.preview);
 const date=session.presentation?.updatedAt?<Text testID={`session-date-${session.conversationId}`} typography="ui" style={s.date}>{relativeDate(session.presentation.updatedAt)}</Text>:null;
 return <View testID={`agent-session-${session.conversationId}`} style={s.session}>
  {index>0&&<View accessible={false} style={s.rowDivider}/>}
  <View style={s.rootRow}>
   <Pressable accessibilityRole="button" accessibilityLabel={`Open ${owner} session ${session.title}`} accessibilityState={{selected:current}} onPress={()=>{selectionHaptic();onOpenSession(session.conversationId);}} onLongPress={hasSessionAction?()=>{Keyboard.dismiss();onOpenActions(session);}:undefined} accessibilityHint={`Session ${session.conversationId}. Opens this conversation. ${label(session.status)}.${activeHelpers?` ${activeHelpers} active ${activeHelpers===1?'helper':'helpers'}.`:''}${hasSessionAction?' Long press for session controls.':''}`} style={s.rootLink}>
    <View style={s.rootContent}><View testID={`session-avatar-${session.conversationId}`} style={s.avatar}><PebbleBob active={animate} phase={active(session.status)?'working':'idle'} scope={`${scopeKey}:${session.conversationId}`} photo={session.presentation?.photo} bob={session.presentation?.builtin===true} size={36}/></View><View style={s.rootDetails}><View testID={`session-title-line-${session.conversationId}`} style={s.titleLine}><Text typography="ui" style={[s.sessionTitle,current&&s.currentTitle]} numberOfLines={2}>{session.title}</Text>{session.pinned&&<Pin accessibilityLabel="Pinned session" size={14} color={colors.accent} style={s.pinIcon}/>}{!stackDate&&date}</View>{showOwner&&<Text testID={`session-owner-${session.conversationId}`} typography="ui" style={s.support} numberOfLines={1}>{owner}</Text>}{preview&&<Text testID={`session-preview-${session.conversationId}`} typography="ui" style={s.preview} numberOfLines={1}>{preview}</Text>}
    <View testID={`session-metadata-${session.conversationId}`} style={s.metadata}>{activeHelpers>0&&<Text typography="ui" style={s.context}>{`${activeHelpers} ${activeHelpers===1?'helper':'helpers'} active`}</Text>}{session.readOnly&&<Text typography="ui" style={s.context}>Read only</Text>}{stackDate&&date}</View></View></View>
   </Pressable>
   {hasSessionAction&&<Pressable accessibilityRole="button" accessibilityLabel={`Session controls for ${session.title}`} onPress={()=>{Keyboard.dismiss();onOpenActions(session);}} style={s.overflow}><Ellipsis size={18} color={colors.muted}/></Pressable>}
  </View>
 </View>;
});
const sessionKeyExtractor=(session:AgentSession)=>String(session.conversationId);
/** Conversation-first presentation only. Membership/status remain server-authoritative. */
function AgentsScreenContent({agentProfiles,scopeKey='standalone',menu,updateIndicator,codex,agy,workstation,sessions,currentSessionId,selected,onOpenSession,onBack,status,children,visible=true,bottomInset=0,loading=false,error,onRetry,hasMore,onLoadMore,newBusy=false,onSchedules,filter='all',onFilterChange,onSessionAction}:Props){
 const s=useThemedValue(sTheme),{colors}=useTheme(),chatTheme=useChatTheme();
 const {width,height:windowHeight,fontScale}=useWindowDimensions(),stackDate=width<350||fontScale>=1.4;
 const openAgentPanel=useRef<((panel:'create'|'archived')=>void)|undefined>(undefined);
 const [actionSession,setActionSession]=useState<AgentSession>(),[filterOpen,setFilterOpen]=useState(false);
 const filterTransition=useModalTransition(visible&&filterOpen&&!!onFilterChange,visible);
 const filterDrag=useSheetDrag(()=>setFilterOpen(false),visible&&filterOpen&&!!onFilterChange);
 useEffect(()=>{if(!visible){setActionSession(undefined);setFilterOpen(false);}if(selected||!onFilterChange)setFilterOpen(false);},[visible,selected,onFilterChange]);
 // The host already owns safe areas and IME overlap. Measure whole chrome
 // stacks (including wrapped quota controls, carousel errors and toolbar rows),
 // not guessed individual controls. Content-size measurements remain natural
 // even when a short host caps the two independently scrollable chrome shelves;
 // measuring their capped layouts instead would make compact mode oscillate.
 const [topHeight,setTopHeight]=useState(codex||agy?60:44),[bottomHeight,setBottomHeight]=useState(agentProfiles?164:64);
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
 const rows=useMemo(()=>{
  const term=query.trim().toLowerCase();
  return sessions.filter(session=>!term||session.title.toLowerCase().includes(term)||String(session.conversationId).includes(term)||(session.presentation?.agentName??'Bob').toLowerCase().includes(term))
   .sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||Number(active(b.status)||b.agents.some(agent=>active(agent.status)))-Number(active(a.status)||a.agents.some(agent=>active(agent.status))));
 },[sessions,query]);
 const [viewableIds,setViewableIds]=useState<number[]>([]);
 const onViewableItemsChanged=useRef(({viewableItems}:{viewableItems:ListViewToken[]})=>{
  const ids=viewableItems.filter(token=>token.isViewable).slice(0,MAX_ANIMATED_SESSION_WISPS).map(token=>token.item.conversationId);
  setViewableIds(previous=>previous.length===ids.length&&previous.every((id,index)=>id===ids[index])?previous:ids);
 }).current;
 const viewabilityConfig=useRef({itemVisiblePercentThreshold:1,waitForInteraction:false,minimumViewTime:0}).current;
 const animateRows=visible&&!selected&&!actionSession&&!filterTransition.mounted;
 // FlatList is pure: the first native viewability report must repaint its rows.
 const rowState=useMemo(()=>({currentSessionId,viewableIds,animateRows}),[currentSessionId,viewableIds,animateRows]);
 const viewableSet=useMemo(()=>new Set(viewableIds),[viewableIds]);
 const openSessionRef=useRef(onOpenSession);openSessionRef.current=onOpenSession;
 const handleOpenSession=useCallback((id:number)=>openSessionRef.current(id),[]);
 const hasSessionAction=!!onSessionAction;
 const renderSessionItem=useCallback(({item:session,index}:{item:AgentSession;index:number})=>(
  <AgentSessionRow session={session} index={index} current={currentSessionId===session.conversationId} animate={animateRows&&viewableSet.has(session.conversationId)} scopeKey={scopeKey} stackDate={stackDate} hasSessionAction={hasSessionAction} onOpenSession={handleOpenSession} onOpenActions={setActionSession}/>
 ),[currentSessionId,animateRows,viewableSet,scopeKey,stackDate,hasSessionAction,handleOpenSession]);
 const action=(name:string,text:string,onPress:()=>void,disabled=false,primary=false)=><Pressable accessibilityRole="button" accessibilityLabel={name} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[s.action,primary&&s.primary,disabled&&{opacity:.45}]}>{primary&&<Plus size={19} color={colors.foreground}/>}<Text typography="ui" style={[s.actionText,primary&&{fontWeight:'600'}]}>{text}</Text></Pressable>;
 const filterOverlay=onFilterChange?<MenuTheme><SafeAreaView pointerEvents={filterOpen?'auto':'none'} accessibilityElementsHidden={!filterOpen} importantForAccessibility={filterOpen?'auto':'no-hide-descendants'} style={s.filterOverlay}><Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:'#00000055'},filterTransition.backdrop]}/><Pressable accessibilityRole="button" accessibilityLabel="Dismiss session filters" onPress={()=>setFilterOpen(false)} style={StyleSheet.absoluteFill}/>
    <Animated.View testID="session-filter-picker" accessibilityViewIsModal onAccessibilityEscape={()=>setFilterOpen(false)} style={[s.filterSheet,filterTransition.panel,filterDrag.dragStyle]}>
     <SheetDragHandle panHandlers={filterDrag.panHandlers}/>
     <ScrollView style={s.filterScroll} keyboardShouldPersistTaps="handled" contentContainerStyle={s.filterOptions}><Text typography="ui" accessibilityRole="header" style={s.filterTitle}>Show sessions</Text>
      {FILTERS.map(option=><Pressable key={option.value} accessibilityRole="radio" accessibilityLabel={option.text} accessibilityState={{checked:filter===option.value}} accessibilityHint={option.value==='all'?'All sessions not archived or in Trash':undefined} onPress={()=>{setFilterOpen(false);onFilterChange(option.value);}} style={s.filterOption}><Text typography="ui" style={s.filterOptionText}>{option.text}</Text>{filter===option.value&&<Check size={20} color={colors.foreground}/>}</Pressable>)}
     </ScrollView><SectionActions leading={<RoundAction label="Close session filters" icon={ArrowLeft} onPress={()=>setFilterOpen(false)}/>}/>
    </Animated.View>
   </SafeAreaView></MenuTheme>:null;
 const summary=<View testID="sessions-status-controls" pointerEvents="box-none" style={s.statusControls}>
  <Text testID="sessions-count" typography="ui" accessibilityLiveRegion="polite" style={s.count}>{rows.length} {rows.length===1?'session':'sessions'}</Text>
  {visible&&(codex||agy)&&<View testID="sessions-quota-controls" pointerEvents="box-none" style={s.quotaControls}>{codex&&<CodexLimitsButton key={codex.scope} scope={codex.scope} workstation={workstation} request={codex.request}/>}{agy&&<AgyUsageButton scope={agy.scope} workstation={workstation} request={agy.request}/>}</View>}
 </View>;
 const hostedFilter=useOverlayHost(visible&&filterOpen&&!!onFilterChange,filterTransition.mounted&&visible&&!!onFilterChange,filterOverlay,()=>{if(filterOpen)setFilterOpen(false);});
 return <PersistentMotionSurface active={visible} testID="agents-screen" pointerEvents={visible?'auto':'none'} accessibilityElementsHidden={!visible} importantForAccessibility={visible?'auto':'no-hide-descendants'} style={[s.screen,{opacity:visible?1:0,bottom:bottomInset}]}>
  <View testID="agent-screen-content" onLayout={measureHost} style={s.body} accessibilityElementsHidden={!!actionSession||filterOpen} importantForAccessibility={actionSession||filterOpen?'no-hide-descendants':'auto'}>
   <View testID="sessions-top-chrome" pointerEvents="box-none" style={!selected?[s.topChrome,compact&&{maxHeight:shelfCap}]:undefined}>
   <ScrollView ref={topScroll} testID="sessions-top-chrome-scroll" pointerEvents={compact?'auto':'box-none'} onLayout={event=>alignShelf(event,'top')} scrollEnabled={compact} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={compact} onContentSizeChange={measureTop} style={[s.chromeScroll,compact&&{maxHeight:shelfCap}]} contentContainerStyle={s.chromeContent}>
   {selected?<View testID="sessions-heading" pointerEvents="box-none" style={s.heading}><Text typography="ui" accessibilityRole="header" style={s.headingText}>{selected.agent.name}</Text><Text typography="ui" style={s.context}>{`${selected.title} · View only`}</Text></View>:<View testID="sessions-heading" pointerEvents="box-none" style={s.listHeadingRow}>{summary}</View>}
   {searchOpen&&<View testID="sessions-search-and-filters" pointerEvents="box-none" style={[s.tools,selected&&{display:'none'}]}>
    <PageSearch inputRef={searchInput} label="Search sessions" hint="Searches loaded session titles, IDs and owners" placeholder="Search sessions…" value={query} onChangeText={setQuery} trailing={<Pressable accessibilityRole="button" accessibilityLabel="Close session search" accessibilityHint="Clears the search and shows all loaded sessions" onPress={closeSearch} style={s.utility}><X size={22} color={colors.foreground}/></Pressable>}/>
   </View>}
   </ScrollView></View>
   <View style={s.body}>
    <View testID="sessions-list-content" pointerEvents={selected?'none':'auto'} accessibilityElementsHidden={!!selected} importantForAccessibility={selected?'no-hide-descendants':'auto'} style={[s.body,{opacity:selected?0:1}]}>
     <View testID="sessions-scroll-region" style={s.body}>
     <FlatList testID="session-list" data={rows} extraData={rowState} onViewableItemsChanged={onViewableItemsChanged} viewabilityConfig={viewabilityConfig} keyExtractor={sessionKeyExtractor} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" style={s.body} contentContainerStyle={[s.list,{paddingTop:topClearance+12,paddingBottom:bottomClearance+24}]}
      ListHeaderComponent={!sessions.length&&(error||loading)?<View style={s.listHeading}>{!!error&&!sessions.length&&<View style={s.notice}><Text typography="ui" accessibilityLiveRegion="polite" style={s.context}>{error}</Text>{onRetry&&action('Retry agent overview','Retry',onRetry)}</View>}{loading&&!sessions.length&&<ActivityIndicator accessibilityLabel="Refreshing agents" size="small" color={colors.accent}/>}</View>:undefined}
      ListEmptyComponent={<EmptyState icon={MessagesSquare} title={loading?'Loading sessions…':error?'Sessions could not be loaded':query?'No matching conversations':filter==='trash'?'Trash is empty':filter==='archived'?'No archived sessions':'No sessions yet'} description={error?'Check your connection and try Retry.':loading?'Fetching this list…':query?'Try another session title, ID or owner.':filter==='all'?'Start a new session with Bob.':'Sessions you move here will appear in this list.'}/>}
      ListFooterComponent={hasMore&&onLoadMore?action('Load more agent sessions','More sessions',onLoadMore,loading):undefined}
      renderItem={renderSessionItem}/>
     <View testID="sessions-chrome-fades" pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}><EdgeFade edge="top" height={topClearance+16}/><EdgeFade edge="bottom" height={bottomClearance+24}/></View>
     </View>
    </View>
    {!!selected&&<View style={s.viewer}><View style={[s.body,{backgroundColor:chatTheme.colors.background}]}><ChatTheme>{typeof children==='function'?children(0):children}</ChatTheme></View></View>}
   </View>
   <View testID="sessions-bottom-chrome" pointerEvents="box-none" style={!selected?[s.bottomChrome,compact&&{maxHeight:shelfCap}]:undefined}>
   <ScrollView ref={bottomScroll} testID="sessions-bottom-chrome-scroll" pointerEvents={compact?'auto':'box-none'} onLayout={event=>alignShelf(event,'bottom')} scrollEnabled={compact} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={compact} onContentSizeChange={measureBottom} style={[s.chromeScroll,compact&&{maxHeight:shelfCap}]} contentContainerStyle={s.chromeContent}>
   <View testID="sessions-bottom-bar" pointerEvents="box-none" style={[s.bottomBar,selected&&{backgroundColor:colors.background}]}>
    {visible&&!selected&&updateIndicator&&<View testID="sessions-build-status" pointerEvents="box-none" style={s.buildStatus}>{updateIndicator}</View>}
    {agentProfiles&&!selected&&<AgentCarousel floating showUtilityControls={false} openPanelRef={openAgentPanel} key={agentProfiles.scopeKey} {...agentProfiles} visible={visible} newBusy={newBusy} bottomInset={bottomInset}/>}
    <View testID="sessions-action-dock" pointerEvents={selected?'box-none':'auto'} style={!selected?s.dock:undefined}>
    <SectionActions overlay={!selected} compact={!selected} menu={menu} leading={selected?<RoundAction label="Back to agent list" icon={ArrowLeft} onPress={onBack}/>:onFilterChange?<Pressable accessibilityRole="button" accessibilityLabel={`Session filter: ${FILTERS.find(option=>option.value===filter)?.text??'Active'}`} accessibilityHint="Choose Active, Archived or Trash" accessibilityState={{expanded:filterOpen}} onPress={()=>{Keyboard.dismiss();setFilterOpen(true);}} style={s.filterTrigger}><Text typography="ui" style={s.filterText}>{FILTERS.find(option=>option.value===filter)?.text??'Active'}</Text><ChevronDown size={16} color={colors.muted}/></Pressable>:undefined}>
    {!selected&&<Pressable accessibilityRole="button" accessibilityLabel="Open session search" accessibilityHint="Show search for loaded session titles, IDs and owners" accessibilityState={{expanded:searchOpen}} onPress={()=>{if(searchOpen)searchInput.current?.focus();else setSearchOpen(true);}} style={s.utility}><Search size={20} color={colors.foreground}/></Pressable>}
    {!selected&&onSchedules&&<Pressable accessibilityRole="button" accessibilityLabel="Schedules" onPress={onSchedules} style={s.utilityCompact}><Clock3 size={20} color={colors.foreground}/></Pressable>}
    {!selected&&agentProfiles&&<Pressable accessibilityRole="button" accessibilityLabel="Create agent" disabled={newBusy} onPress={()=>openAgentPanel.current?.('create')} style={[s.utilityCompact,newBusy&&{opacity:.5}]}><Plus size={20} color={colors.foreground}/></Pressable>}
    {!selected&&agentProfiles&&<Pressable accessibilityRole="button" accessibilityLabel="Archived agents" disabled={newBusy} onPress={()=>openAgentPanel.current?.('archived')} style={[s.utilityCompact,newBusy&&{opacity:.5}]}><Archive size={18} color={colors.muted}/></Pressable>}
   </SectionActions></View></View>
   </ScrollView></View>
  </View>
  {!hostedFilter&&visible&&filterOpen&&onFilterChange&&<Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={()=>setFilterOpen(false)}>{filterOverlay}</Modal>}
  {visible&&actionSession&&onSessionAction&&<SessionActions key={actionSession.conversationId} scopeKey={scopeKey} session={actionSession} onClose={()=>setActionSession(undefined)} onAction={onSessionAction}/>}
 </PersistentMotionSurface>;
}
const sTheme=themed(({colors,shadows})=>StyleSheet.create({
 chromeScroll:{flexGrow:0,flexShrink:1},chromeContent:{flexGrow:0},
 topChrome:{position:'absolute',top:0,left:0,right:0,zIndex:1},bottomChrome:{position:'absolute',bottom:0,left:0,right:0,zIndex:2},
 screen:{position:'absolute',top:0,bottom:0,left:0,right:0,backgroundColor:colors.background,zIndex:25},body:{flex:1,minHeight:0},
 heading:{paddingHorizontal:16,paddingTop:SECTION_HEADING_TOP,paddingBottom:8},listHeadingRow:{paddingHorizontal:16,paddingTop:10,paddingBottom:6,flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:8},statusControls:{flex:1,flexDirection:'row',flexWrap:'wrap',maxWidth:'100%',alignItems:'center',justifyContent:'space-between',flexShrink:1,columnGap:12},count:{color:colors.muted,fontSize:13,lineHeight:20,fontWeight:'500',paddingVertical:8},quotaControls:{flexDirection:'row',flexWrap:'wrap',maxWidth:'100%',alignItems:'center',gap:8,marginLeft:'auto'},headingText:{flexShrink:1,color:colors.foreground,fontSize:26,lineHeight:34,fontWeight:'600'},context:{color:colors.muted,fontSize:13,lineHeight:20},tools:{paddingHorizontal:16,gap:8,paddingBottom:8},
 utility:{width:48,height:48,minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center'},utilityCompact:{width:42,height:48,minWidth:42,minHeight:48,alignItems:'center',justifyContent:'center'},filterTrigger:{minHeight:48,minWidth:48,maxWidth:'100%',flexDirection:'row',alignItems:'center',gap:4,paddingHorizontal:6},filterText:{color:colors.foreground,fontSize:14,lineHeight:22,flexShrink:1},
 filterOverlay:{flex:1,justifyContent:'flex-end'},filterSheet:{maxHeight:'80%',flexShrink:1,backgroundColor:colors.background,borderTopLeftRadius:20,borderTopRightRadius:20},filterScroll:{flexGrow:0,flexShrink:1,minHeight:0},filterOptions:{padding:16,gap:4},filterTitle:{fontSize:16,lineHeight:24,fontWeight:'600',color:colors.foreground,paddingBottom:8},filterOption:{minHeight:48,paddingVertical:12,paddingHorizontal:8,flexDirection:'row',alignItems:'center',gap:12},filterOptionText:{flex:1,fontSize:16,lineHeight:24,color:colors.foreground},
 list:{paddingHorizontal:16,paddingTop:12,paddingBottom:24},listHeading:{paddingTop:4,paddingBottom:8,gap:8},
 session:{position:'relative'},rowDivider:{height:StyleSheet.hairlineWidth,backgroundColor:`${colors.border}44`,marginLeft:48},rootRow:{flexDirection:'row'},
 rootContent:{flexDirection:'row',alignItems:'flex-start',gap:12},avatar:{width:36,height:36,marginTop:2,justifyContent:'center',alignItems:'center'},currentTitle:{color:colors.accent},rootDetails:{flex:1,minWidth:0,gap:4},date:{color:colors.muted,fontSize:12,lineHeight:22,paddingTop:1,flexShrink:0},pinIcon:{marginTop:4,flexShrink:0},support:{color:colors.muted,fontSize:12,lineHeight:18},preview:{color:colors.muted,fontSize:14,lineHeight:20},rootLink:{flex:1,minWidth:0,minHeight:64,paddingVertical:9,justifyContent:'flex-start'},titleLine:{flexDirection:'row',alignItems:'flex-start',gap:14},sessionTitle:{flex:1,minWidth:0,fontSize:16,lineHeight:22,fontWeight:'600',color:colors.foreground},metadata:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',columnGap:8},state:{flexDirection:'row',alignItems:'center',flexShrink:1,minWidth:0,gap:5},dot:{width:6,height:6,borderRadius:3,flexShrink:0},statusText:{fontSize:12,lineHeight:18,color:colors.muted,flexShrink:1},overflow:{width:48,minWidth:48,minHeight:48,paddingTop:11,alignSelf:'flex-start',alignItems:'center',justifyContent:'flex-start'},
 action:{...menuButtonChrome({colors,shadows}).pill,minHeight:48,minWidth:48,maxWidth:'100%',paddingHorizontal:16,paddingVertical:12,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8,borderRadius:999},primary:{...menuButtonChrome({colors,shadows}).primary},actionText:{...menuButtonChrome({colors,shadows}).label,flexShrink:1,fontSize:15,lineHeight:22,fontWeight:'600',color:colors.foreground},bottomBar:{flexShrink:0},dock:{marginHorizontal:12,marginBottom:8,borderRadius:28,backgroundColor:colors.surface,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,...shadows.floating},buildStatus:{minWidth:0,paddingHorizontal:20,paddingTop:8,paddingBottom:8,alignItems:'flex-start'},empty:{paddingVertical:32,gap:8},emptyTitle:{fontSize:17,lineHeight:25,color:colors.foreground},notice:{gap:8},viewer:{position:'absolute',top:0,bottom:0,left:0,right:0,backgroundColor:colors.background},connectionStatus:{color:colors.muted,fontSize:12,lineHeight:18,paddingHorizontal:16,paddingVertical:4},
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
