import {menuThemes} from '../menu-theme';
import {PageSearch} from '../components/page-search';
import {BuildUpdateIndicator} from '../components/build-card';
import {ChatNavigation} from '../components/chat-navigation';
import {AgentProfilesScreen} from '../components/agent-profiles-screen';
jest.mock('@react-native-async-storage/async-storage',()=>({getItem:jest.fn(async()=>null),setItem:jest.fn(async()=>{}),removeItem:jest.fn(async()=>{})}));
jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-reanimated',()=>({
 __esModule:true,default:{createAnimatedComponent:(component:any)=>component},
 useSharedValue:(value:any)=>require('react').useRef({value}).current,
 useDerivedValue:(fn:any)=>({get value(){return fn();}}),
 useAnimatedProps:(fn:any)=>({get current(){return fn();}}),
 useFrameCallback:jest.fn((callback:any)=>{
  const ref=require('react').useRef(null);
  if(!ref.current)ref.current={active:false,setActive:jest.fn((active:boolean)=>{ref.current.active=active;})};
  ref.current.callback=callback;return ref.current;
 }),
}));
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {Animated,View,StyleSheet,Modal,AccessibilityInfo,AppState} from 'react-native';
import {AppMotionProvider} from '../app-motion';
import {AgentsScreen} from '../components/agents-screen';
import {PebbleBob} from '../components/pebble-bob';
import {ThemeContext,tokens} from '../theme-context';
import {EdgeFade} from '../components/edge-fade';
import {SectionActions} from '../components/section-ui';
import type {AgentSession} from '../use-agent-overview';
const text=(tree:Renderer.ReactTestRenderer)=>tree.root.findAll(n=>typeof n.props.children==='string').map(n=>n.props.children).join(' ');
const button=(tree:Renderer.ReactTestRenderer,label:string)=>tree.root.findAll(n=>n.props.accessibilityLabel===label&&typeof n.props.onPress==='function')[0];
const sessions:AgentSession[]=[{conversationId:7,title:'Build the app',status:'working',agents:[{name:'Worker',conversationId:8,status:'working'},{name:'Reviewer',conversationId:9,status:'idle'}]},{conversationId:20,title:'Research trip',status:'idle',agents:[{name:'Worker',conversationId:21,status:'stopping'}]}];
const carousel=(onNewBob=jest.fn())=>({scopeKey:'test-workstation',request:jest.fn(async()=>({profiles:[]})),onStart:jest.fn(),onNewBob});
const props=()=>({sessions,onSelect:jest.fn(),onOpenSession:jest.fn(),onBack:jest.fn(),onHistoryChange:jest.fn(),status:'Connected',workstation:'Work PC'});
const noHelperToggles=(tree:Renderer.ReactTestRenderer)=>{
 expect(tree.root.findAll(node=>typeof node.props.accessibilityLabel==='string'&&/^(Expand|Collapse) agents/.test(node.props.accessibilityLabel))).toHaveLength(0);
 expect(tree.root.findAll(node=>typeof node.props.onPress==='function'&&node.props.accessibilityState?.expanded!==undefined&&node.props.accessibilityLabel?.includes('agents'))).toHaveLength(0);

};
test('opened helper retains list and transcript identity with an in-flow Back bar',async()=>{
 const p=props(),selected={parentId:7,agent:sessions[0].agents[0],title:sessions[0].title};let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} selected={selected}><View testID="retained-agent-transcript"/></AgentsScreen>);});
 const transcript=tree.root.findByProps({testID:'retained-agent-transcript'}),list=tree.root.findByProps({testID:'session-list'});
 expect(text(tree)).toContain('View only');act(()=>button(tree,'Back to agent list').props.onPress());expect(p.onBack).toHaveBeenCalled();
 await act(async()=>tree.update(<AgentsScreen {...p} selected={selected} visible={false}><View testID="retained-agent-transcript"/></AgentsScreen>));
 expect(tree.root.findByProps({testID:'agents-screen'}).props.pointerEvents).toBe('none');expect(tree.root.findByProps({testID:'retained-agent-transcript'})).toBe(transcript);expect(tree.root.findByProps({testID:'session-list'})).toBe(list);
 await act(async()=>tree.unmount());
});
test('empty, refresh failure, loading, retry and continuation remain actionable',async()=>{
 const p=props(),retry=jest.fn(),more=jest.fn();let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} sessions={[]} loading>{null}</AgentsScreen>);});expect(text(tree)).toContain('Loading sessions…');
 await act(async()=>tree.update(<AgentsScreen {...p} sessions={[]} error="Offline; status unknown" onRetry={retry} hasMore onLoadMore={more}>{null}</AgentsScreen>));
 expect(text(tree)).toContain('Sessions could not be loaded');expect(text(tree)).toContain('Offline; status unknown');act(()=>button(tree,'Retry agent overview').props.onPress());expect(retry).toHaveBeenCalled();
 act(()=>button(tree,'Load more agent sessions').props.onPress());expect(more).toHaveBeenCalled();await act(async()=>tree.unmount());
});
test('full-height list scrolls beneath fixed search and transparent toolbar with measured clearance',async()=>{
 const p=props();let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} agentProfiles={carousel()} onSchedules={jest.fn()} menu={<View testID="agents-menu-control"/>}>{null}</AgentsScreen>);});
 try{
 act(()=>button(tree,'Open session search').props.onPress());
 const footer=tree.root.findByType(SectionActions);expect(footer.props.overlay).toBe(true);
 expect(footer.findByProps({testID:'section-footer-menu'}).findByProps({testID:'agents-menu-control'})).toBeDefined();
 expect(footer.findAllByProps({accessibilityLabel:'Search sessions'})).toHaveLength(0);
 expect(tree.root.findByProps({testID:'sessions-search-and-filters'}).findByProps({accessibilityLabel:'Search sessions'})).toBeDefined();
 expect(StyleSheet.flatten(tree.root.findByProps({testID:'sessions-bottom-bar'}).props.style)).toMatchObject({flexShrink:0});
 expect(StyleSheet.flatten(footer.findByProps({testID:'section-footer'}).props.style).backgroundColor).toBe('transparent');
 expect(StyleSheet.flatten(footer.findByProps({testID:'section-footer'}).props.style).borderTopWidth).toBe(0);
 const top=tree.root.findByProps({testID:'sessions-top-chrome'}),bottom=tree.root.findByProps({testID:'sessions-bottom-chrome'}),list=tree.root.findByProps({testID:'session-list'}),search=tree.root.findByProps({accessibilityLabel:'Search sessions'});
 expect(StyleSheet.flatten(top.props.style)).toMatchObject({position:'absolute',top:0,left:0,right:0});
 expect(StyleSheet.flatten(bottom.props.style)).toMatchObject({position:'absolute',bottom:0,left:0,right:0});
 expect(top.props.pointerEvents).toBe('box-none');expect(bottom.props.pointerEvents).toBe('box-none');
 expect(tree.root.findAllByProps({testID:'session-agent-carousel'})).toHaveLength(0);
 expect(StyleSheet.flatten(tree.root.findByProps({testID:'sessions-scroll-region'}).props.style)).toMatchObject({flex:1,minHeight:0});
 expect(StyleSheet.flatten(list.props.style)).toMatchObject({flex:1,minHeight:0});
 expect(StyleSheet.flatten(list.props.contentContainerStyle)).toMatchObject({paddingTop:56,paddingBottom:88});
 act(()=>{tree.root.findByProps({testID:'sessions-top-chrome-scroll'}).props.onContentSizeChange(320,168);tree.root.findByProps({testID:'sessions-bottom-chrome-scroll'}).props.onContentSizeChange(320,236);});
 expect(tree.root.findByProps({testID:'session-list'})).toBe(list);expect(tree.root.findByProps({accessibilityLabel:'Search sessions'})).toBe(search);
 expect(StyleSheet.flatten(list.props.contentContainerStyle)).toMatchObject({paddingTop:180,paddingBottom:260,paddingHorizontal:16});
 expect(tree.root.findByProps({testID:'agent-screen-content'}).findAllByType(EdgeFade)).toHaveLength(0);
 expect(tree.root.findAllByProps({testID:'sessions-chrome-fades'})).toHaveLength(0);
 for(const layer of [top,bottom,tree.root.findByProps({testID:'sessions-scroll-region'}),list]){
  const style=StyleSheet.flatten(layer.props.style);expect(style.backgroundColor).toBeUndefined();expect(style.overflow).toBeUndefined();
 }
 act(()=>{tree.root.findByProps({testID:'sessions-top-chrome-scroll'}).props.onContentSizeChange(320,NaN);tree.root.findByProps({testID:'sessions-bottom-chrome-scroll'}).props.onContentSizeChange(320,-1);});
 expect(StyleSheet.flatten(list.props.contentContainerStyle)).toMatchObject({paddingTop:180,paddingBottom:260});
 expect(tree.root.findAllByProps({testID:'section-footer-overlay'})).toHaveLength(0);expect(button(tree,'New session')).toBeUndefined();expect(button(tree,'Open chat with Bob')).toBeDefined();expect(button(tree,'Agent history')).toBeUndefined();
 expect(StyleSheet.flatten(tree.root.findByProps({testID:'session-list'}).props.contentContainerStyle).paddingBottom).toBe(260);
 }finally{await act(async()=>tree.unmount());}
});
test('agent roster controls are sibling targets in the tree, with inline filters, older chats and new chat action',async()=>{
 const p=props(),onSessionAction=jest.fn(async()=>{}),onFilterChange=jest.fn(),onNew=jest.fn(),onSchedules=jest.fn();let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} onSessionAction={onSessionAction} onFilterChange={onFilterChange} agentProfiles={carousel(onNew)} onSchedules={onSchedules}>{null}</AgentsScreen>);});
 try{
 expect(button(tree,'Manage sessions')).toBeUndefined();
 const root=button(tree,'Open chat with Bob'),controls=button(tree,'Agent controls for Bob');
 expect(root.findAllByProps({accessibilityLabel:'Agent controls for Bob'})).toHaveLength(0);
 act(()=>controls.props.onPress());expect(p.onOpenSession).not.toHaveBeenCalled();expect(p.onSelect).not.toHaveBeenCalled();
 // Older Bob session is reachable from the action sheet without cluttering the roster
 expect(button(tree,'Open older chat Research trip')).toBeDefined();
 await act(async()=>button(tree,'Pin to top').props.onPress());expect(onSessionAction).toHaveBeenLastCalledWith('7','pin');
 expect(tree.root.findAllByProps({testID:'inline-agent-actions'})).toHaveLength(0);
 act(()=>root.props.onLongPress());act(()=>button(tree,'New chat').props.onPress());expect(onNew).toHaveBeenCalledTimes(1);
 act(()=>root.props.onPress());expect(p.onOpenSession).toHaveBeenCalledWith(7);
 act(()=>button(tree,'Schedules').props.onPress());expect(onSchedules).toHaveBeenCalled();
 act(()=>button(tree,'Session filter: Active').props.onPress());act(()=>button(tree,'Trash').props.onPress());expect(onFilterChange).toHaveBeenCalledWith('trash');
 }finally{await act(async()=>tree.unmount());}
});
test('archived and trash rows expose reversal actions; pinned sessions sort first',async()=>{
 const p=props(),onSessionAction=jest.fn(async()=>{});let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} sessions={[sessions[0],{...sessions[1],pinned:true,archived:true}]} onSessionAction={onSessionAction}>{null}</AgentsScreen>);});
 expect(tree.root.findByProps({testID:'session-list'}).props.data[0].conversationId).toBe(20);
 act(()=>button(tree,'Session controls for Research trip').props.onPress());expect(button(tree,'Unpin')).toBeDefined();await act(async()=>button(tree,'Unarchive').props.onPress());expect(onSessionAction).toHaveBeenLastCalledWith('20','unarchive',undefined);
 await act(async()=>tree.update(<AgentsScreen {...p} sessions={[{...sessions[1],trashed:true}]} filter="trash" onSessionAction={onSessionAction}>{null}</AgentsScreen>));
 act(()=>button(tree,'Session controls for Research trip').props.onPress());expect(button(tree,'Delete')).toBeUndefined();await act(async()=>button(tree,'Restore conversation').props.onPress());expect(onSessionAction).toHaveBeenLastCalledWith('20','restore',undefined);
 await act(async()=>tree.unmount());
});
test('pending session mutations cannot double-submit and errors preserve the current chat',async()=>{
 const p=props();let reject!:(error:Error)=>void;const onSessionAction=jest.fn(()=>new Promise<void>((_resolve,fail)=>{reject=fail;}));let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} onSessionAction={onSessionAction}>{null}</AgentsScreen>);});
 act(()=>button(tree,'Session controls for Build the app').props.onPress());const pin=button(tree,'Pin to top');act(()=>{pin.props.onPress();pin.props.onPress();});expect(onSessionAction).toHaveBeenCalledTimes(1);
 await act(async()=>reject(Error('Connection lost; check before trying again.')));expect(text(tree)).toContain('Connection lost');expect(p.onOpenSession).not.toHaveBeenCalled();
 act(()=>button(tree,'Close session controls').props.onPress());expect(tree.root.findAllByProps({testID:'inline-session-actions'})).toHaveLength(0);
 await act(async()=>tree.unmount());
});
test('zero-helper rows stay compact and unknown execution is not fabricated as waiting or failed',async()=>{
 const p=props(),onFilterChange=jest.fn();let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} sessions={[{conversationId:90,title:'A descriptive conversation title',status:'unknown',agents:[]}]} currentSessionId={90} onFilterChange={onFilterChange} agentProfiles={carousel()}>{null}</AgentsScreen>);});
 try{
 const row=button(tree,'Open chat with Bob');expect(row.props.accessibilityState.selected).toBe(true);
 expect(tree.root.findByProps({testID:'session-list'}).props.data).toHaveLength(1);
 expect(tree.root.findByProps({testID:'agent-avatar-bob'})).toBeDefined();
 expect(tree.root.findAllByProps({testID:'session-tree-stem-90'})).toHaveLength(0);
 expect(tree.root.findAllByProps({testID:'agent-tree-connector'})).toHaveLength(0);
 expect(tree.root.findAll(node=>typeof node.props.accessibilityLabel==='string'&&/^(Expand|Collapse) agents/.test(node.props.accessibilityLabel))).toHaveLength(0);
 expect(text(tree)).not.toMatch(/No (working )?helpers|Waiting|Failed|History|Work PC|Status unavailable/);
 expect(StyleSheet.flatten(row.props.style)).toMatchObject({minHeight:64,paddingVertical:10,justifyContent:'center'});
 expect(tree.root.findByProps({testID:'session-list'}).props.ListHeaderComponent).toBeUndefined();
 expect(button(tree,'New session')).toBeUndefined();
 act(()=>button(tree,'Session filter: Active').props.onPress());act(()=>button(tree,'Active').props.onPress());expect(onFilterChange).toHaveBeenCalledWith('all');
 }finally{await act(async()=>tree.unmount());}
});
test('keyboard inset and filter updates retain search and list; initial failures never claim an empty Trash',async()=>{
 const p=props();let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} onFilterChange={jest.fn()}>{null}</AgentsScreen>);});
 act(()=>button(tree,'Open session search').props.onPress());
 const search=tree.root.findByProps({accessibilityLabel:'Search sessions'}),list=tree.root.findByProps({testID:'session-list'});
 act(()=>search.props.onChangeText('preserved query'));
 await act(async()=>tree.update(<AgentsScreen {...p} filter="trash" bottomInset={280} sessions={[]} error="Offline" onRetry={jest.fn()}>{null}</AgentsScreen>));
 expect(tree.root.findByProps({accessibilityLabel:'Search sessions'})).toBe(search);expect(search.props.value).toBe('preserved query');expect(tree.root.findByProps({testID:'session-list'})).toBe(list);
 expect(StyleSheet.flatten(tree.root.findByProps({testID:'agents-screen'}).props.style).bottom).toBe(280);
 expect(text(tree)).toContain('Sessions could not be loaded');expect(text(tree)).not.toContain('Trash is empty');
 await act(async()=>tree.unmount());
});

test('one filter selector replaces permanent filter tabs and preserves the list through radio choices',async()=>{
 const p=props(),change=jest.fn();let tree!:Renderer.ReactTestRenderer;
 const render=(filter:'all'|'archived'|'trash')=><AgentsScreen {...p} filter={filter} onFilterChange={change} onNew={()=>{}} onSchedules={()=>{}}>{null}</AgentsScreen>;
 await act(async()=>{tree=Renderer.create(render('all'));});
 try{
  act(()=>button(tree,'Open session search').props.onPress());
  const list=tree.root.findByProps({testID:'session-list'}),field=tree.root.findByProps({accessibilityLabel:'Search sessions'}),footer=tree.root.findByProps({testID:'sessions-bottom-bar'}),header=tree.root.findByProps({testID:'sessions-search-and-filters'});
  expect(header.findAllByProps({accessibilityRole:'tablist'})).toHaveLength(0);expect(header.findAllByType(PageSearch)).toHaveLength(1);
  expect(list.findAllByProps({testID:'sessions-footer-filters'})).toHaveLength(0);
  for(const [filter,label] of [['all','Active'],['archived','Archived'],['trash','Trash']] as const){
   await act(async()=>tree.update(render(filter)));
   const selector=button(tree,`Session filter: ${label}`);
   expect(footer.findAll(node=>node.props.accessibilityLabel===`Session filter: ${label}`&&typeof node.props.onPress==='function')).toHaveLength(1);
   expect(button(tree,label)).toBeUndefined();act(()=>selector.props.onPress());
   const tab=button(tree,label);expect(tab.props.accessibilityState.checked).toBe(true);
   expect(tree.root.findByProps({testID:'agent-screen-content'}).props.importantForAccessibility).toBe('no-hide-descendants');
   act(()=>tab.props.onPress());expect(change).toHaveBeenLastCalledWith(filter);expect(tree.root.findAllByType(Modal)).toHaveLength(0);
   expect(tree.root.findByProps({testID:'session-list'})===list).toBe(true);expect(tree.root.findByProps({accessibilityLabel:'Search sessions'})===field).toBe(true);
  }
  expect(StyleSheet.flatten(footer.props.style).position).toBeUndefined();
 }finally{await act(async()=>tree.unmount());}
});

test('filter cancellation, native Back and hiding the page never change membership or remount the list',async()=>{
 const p=props(),change=jest.fn();let tree!:Renderer.ReactTestRenderer;
 const render=(visible=true)=><AgentsScreen {...p} visible={visible} filter="archived" onFilterChange={change} onNew={()=>{}} onSchedules={()=>{}}>{null}</AgentsScreen>;
 await act(async()=>{tree=Renderer.create(render());});
 try{
  act(()=>button(tree,'Open session search').props.onPress());
  const list=tree.root.findByProps({testID:'session-list'}),field=tree.root.findByProps({accessibilityLabel:'Search sessions'});
  act(()=>field.props.onChangeText('kept query'));
  for(const dismiss of ['Close session filters','Dismiss session filters','native Back']){
   act(()=>button(tree,'Session filter: Archived').props.onPress());expect(button(tree,'Archived').props.accessibilityState.checked).toBe(true);
   if(dismiss==='native Back')act(()=>tree.root.findByType(Modal).props.onRequestClose());else act(()=>button(tree,dismiss).props.onPress());
   expect(tree.root.findAllByType(Modal)).toHaveLength(0);expect(change).not.toHaveBeenCalled();
   expect(tree.root.findByProps({testID:'session-list'})===list).toBe(true);expect(field.props.value).toBe('kept query');
   expect(tree.root.findByProps({testID:'agent-screen-content'}).props.importantForAccessibility).toBe('auto');
  }
  act(()=>button(tree,'Session filter: Archived').props.onPress());await act(async()=>tree.update(render(false)));
  expect(tree.root.findAllByType(Modal)).toHaveLength(0);await act(async()=>tree.update(render()));expect(tree.root.findAllByType(Modal)).toHaveLength(0);
  expect(change).not.toHaveBeenCalled();expect(p.onSelect).not.toHaveBeenCalled();expect(p.onOpenSession).not.toHaveBeenCalled();
 }finally{await act(async()=>tree.unmount());}
});

test('flat roots keep ellipses separate from opening targets and the single toolbar uses compact accessible icons',async()=>{
 const p=props();let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} onSessionAction={async()=>{}} onFilterChange={()=>{}} agentProfiles={carousel()} onSchedules={()=>{}}>{null}</AgentsScreen>);});
 try{
  const open=button(tree,'Open chat with Bob'),overflow=button(tree,'Agent controls for Bob');
  noHelperToggles(tree);
  expect(open.findByProps({testID:'agent-metadata-bob'})).toBeDefined();
  expect(open.findAllByProps({accessibilityLabel:'Agent controls for Bob'})).toHaveLength(0);
  for(const item of [overflow,button(tree,'Schedules'),button(tree,'Session filter: Active')]){
   const style=StyleSheet.flatten(item.props.style);expect(style.minHeight).toBeGreaterThanOrEqual(48);
   for(const key of ['backgroundColor','borderWidth','borderRadius','boxShadow'])expect(style[key]).toBeUndefined();
  }
  expect(button(tree,'New session')).toBeUndefined();
  expect(tree.root.findAllByProps({testID:'sessions-footer-filters'})).toHaveLength(0);expect(tree.root.findAllByType(SectionActions)).toHaveLength(1);
  for(const view of tree.root.findAllByType(View))expect(view.children.filter(child=>typeof child==='string')).toEqual([]);
 }finally{await act(async()=>tree.unmount());}
});

test.each(['light','dark'] as const)('inbox rows retain selection, meaningful state and accessible identity in %s mode',async(scheme)=>{
 const p=props();let tree!:Renderer.ReactTestRenderer;
 const rows:AgentSession[]=[{...sessions[0],presentation:{agentName:'Bob',wisp:{variant:'classic',palette:'sage'},preview:'A recent message that should stay inside the conversation',updatedAt:Date.now()}},sessions[1]];
 await act(async()=>{tree=Renderer.create(<ThemeContext.Provider value={tokens[scheme]}><AgentsScreen {...p} sessions={rows} currentSessionId={7} onSessionAction={async()=>{}}>{null}</AgentsScreen></ThemeContext.Provider>);});
 try{
  const open=button(tree,'Open Bob session Build the app'),idle=button(tree,'Open Bob session Research trip');
  expect(open.props.accessibilityHint).toContain('Session 7.');expect(idle.props.accessibilityHint).toContain('Idle');
  expect(text(tree)).not.toMatch(/#7|#20|Idle|Running|Status unavailable/);expect(text(tree)).toContain('1 helper active');
  expect(open.findAllByProps({testID:'session-preview-7'})).toHaveLength(0);
  expect(open.findAll(n=>n.props.children==='Build the app')[0].props.numberOfLines).toBe(2);
  const avatar=StyleSheet.flatten(tree.root.findByProps({testID:'session-avatar-7'}).props.style);
  expect(avatar).toMatchObject({width:36,height:36});
  for(const key of ['backgroundColor','borderRadius','overflow','borderWidth','borderColor'])expect(avatar[key]).toBeUndefined();
  expect(StyleSheet.flatten(open.findAll(n=>n.props.children==='Build the app')[0].props.style).color).toBe(menuThemes[scheme].colors.accent);
  expect(open.props.accessibilityState.selected).toBe(true);
  expect(button(tree,'View agent Worker')).toBeUndefined();
 }finally{await act(async()=>tree.unmount());}
});

test('session rows keep dates and agent identity but do not display message previews',async()=>{
 const data:AgentSession[]=[{...sessions[0],presentation:{agentName:'Reviewer',wisp:{variant:'spark',palette:'rose'},updatedAt:Date.now()-86400000,preview:'Found a problem'}},sessions[1]];let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...props()} sessions={data}>{null}</AgentsScreen>);});
 const rich=tree.root.findByProps({testID:'agent-session-7'}),legacy=tree.root.findByProps({testID:'agent-session-20'});
 expect(rich.findByType(PebbleBob).props.bob).toBe(false);expect(rich.findAllByProps({testID:'session-preview-7'})).toHaveLength(0);expect(text(tree)).not.toContain('Found a problem');expect(rich.findByProps({testID:'session-date-7'}).props.children).toBe('Yesterday');expect(button(tree,'Open Reviewer session Build the app')).toBeDefined();
 expect(text(tree)).not.toContain('No messages yet');expect(legacy.findByType(PebbleBob).props.appearance).toBeUndefined();expect(legacy.findAllByProps({testID:'session-date-20'})).toHaveLength(0);expect(legacy.findAllByProps({testID:'session-preview-20'})).toHaveLength(0);expect(button(tree,'Open Bob session Research trip')).toBeDefined();await act(async()=>tree.unmount());
});

test.each([{width:480,fontScale:1,stacked:false},{width:390,fontScale:1,stacked:false},{width:337,fontScale:1,stacked:true},{width:337,fontScale:2,stacked:true},{width:480,fontScale:1.6,stacked:true}])('date reflows without narrowing the title at $width dp / $fontScale×',async({width,fontScale,stacked})=>{
 const dimensions=jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width,height:800,scale:1,fontScale});
 const row:AgentSession={...sessions[1],presentation:{agentName:'Bob',wisp:{variant:'classic',palette:'sage'},updatedAt:Date.now(),preview:'A useful preview'},agents:[]};let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<AgentsScreen {...props()} sessions={[row]} onSessionAction={async()=>{}}>{null}</AgentsScreen>);});
  const open=button(tree,'Open Bob session Research trip'),metadata=open.findByProps({testID:'session-metadata-20'}),date=tree.root.findByProps({testID:'session-date-20'});
  expect(metadata.findAll(n=>n===date).length).toBe(stacked?1:0);
  expect(open.findByProps({testID:'session-title-line-20'}).findAll(n=>n===date).length).toBe(stacked?0:1);
  expect(open.findAllByProps({testID:'session-preview-20'})).toHaveLength(0);
  expect(StyleSheet.flatten(button(tree,'Session controls for Research trip').props.style).minHeight).toBeGreaterThanOrEqual(48);
 }finally{if(tree)await act(async()=>tree.unmount());dimensions.mockRestore();}
});

test.each([false,true])('only visible running sessions spin and reduced motion (%s) keeps the ring static',async(reduceMotion)=>{
 const previous=AppState.currentState;AppState.currentState='active';
 const reduced=jest.spyOn(AccessibilityInfo,'isReduceMotionEnabled').mockResolvedValue(reduceMotion);
 const reader=jest.spyOn(AccessibilityInfo,'isScreenReaderEnabled').mockResolvedValue(false);
 const animation={start:jest.fn(),stop:jest.fn(),reset:jest.fn()};
 const loop=jest.spyOn(Animated,'loop').mockReturnValue(animation);
 const p=props();let tree!:Renderer.ReactTestRenderer;
 const render=(rows=sessions)=><AppMotionProvider active><AgentsScreen {...p} sessions={rows}>{null}</AgentsScreen></AppMotionProvider>;
 const ring=(id:number)=>tree.root.findAllByProps({testID:`session-running-ring-${id}`});
 try{
  await act(async()=>{tree=Renderer.create(render());});
  expect(ring(7).length).toBeGreaterThan(0);expect(ring(20)).toHaveLength(0);
  expect(animation.start).not.toHaveBeenCalled();
  const list=tree.root.findByProps({testID:'session-list'});
  await act(async()=>list.props.onViewableItemsChanged({viewableItems:sessions.map(item=>({item,isViewable:true}))}));
  expect(animation.start).toHaveBeenCalledTimes(reduceMotion?0:1);
  await act(async()=>list.props.onViewableItemsChanged({viewableItems:[]}));
  expect(animation.stop).toHaveBeenCalledTimes(reduceMotion?0:1);
  await act(async()=>tree.update(render([{...sessions[0],status:'idle'},sessions[1]])));
  expect(ring(7)).toHaveLength(0);
 }finally{if(tree)await act(async()=>tree.unmount());loop.mockRestore();reader.mockRestore();reduced.mockRestore();AppState.currentState=previous;}
});

 test('flat root search never matches hidden helpers, regardless of branch size or history mode',async()=>{
 const p=props(),data=[{...sessions[0],agents:Array.from({length:1000},(_,i)=>({name:'Hidden needle '+i,conversationId:100+i,status:'idle' as const}))},sessions[1]];
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} sessions={data}>{null}</AgentsScreen>);});
 try{
  act(()=>button(tree,'Open session search').props.onPress());
  const list=tree.root.findByProps({testID:'session-list'}),search=tree.root.findByProps({accessibilityLabel:'Search sessions'});
  const ids=()=>list.props.data.map((row:AgentSession)=>row.conversationId);
  expect(ids()).toEqual([7,20]);expect(list.props.data.map(list.props.keyExtractor)).toEqual(['7','20']);
  expect(text(tree)).not.toMatch(/Hidden needle|Reviewer|Worker/);
  expect(tree.root.findAll(n=>String(n.props.testID).startsWith('agent-row-')||n.props.testID==='agent-tree-connector')).toHaveLength(0);
  for(const history of [false,true]){
   await act(async()=>tree.update(<AgentsScreen {...p} sessions={data} history={history}>{null}</AgentsScreen>));
   for(const query of ['Hidden needle','Worker','Reviewer']){act(()=>search.props.onChangeText(query));expect(ids()).toEqual([]);}
   act(()=>search.props.onChangeText('bob'));expect(ids()).toEqual([7,20]);
   act(()=>search.props.onChangeText(' BUILD '));expect(ids()).toEqual([7]);
   act(()=>search.props.onChangeText('20'));expect(ids()).toEqual([20]);
   act(()=>search.props.onChangeText(''));expect(ids()).toEqual([7,20]);
  }
  expect(p.onSelect).not.toHaveBeenCalled();expect(data[0].agents).toHaveLength(1000);
 }finally{await act(async()=>tree.unmount());}
 });
 test('agent roster rows open existing chats or start new chats for unstarted profiles',async()=>{
 const p=props(),onStart=jest.fn(),onNewBob=jest.fn();let tree!:Renderer.ReactTestRenderer;
 const profile={id:'reviewer',name:'Reviewer',revision:1,archived:false,updatedAt:1,purpose:'Review',instructions:'',wisp:{variant:'classic',palette:'sage'}};
 const request=jest.fn(async(_path:string,method:string)=>method==='GET'?{profiles:[profile,{...profile,id:'archived',name:'Archived reviewer',archived:true}]}:{conversationId:42});
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} agentProfiles={{scopeKey:'carousel-controls',request,onStart,onNewBob}}>{null}</AgentsScreen>);});
 try{
  expect(button(tree,'Agents')).toBeUndefined();
  expect(tree.root.findAllByProps({testID:'session-agent-carousel'})).toHaveLength(0);
  const dock=tree.root.findByProps({testID:'sessions-action-dock'});
  for(const label of ['Open chat with Bob','Start chat with Reviewer']){
   const control=button(tree,label),style=StyleSheet.flatten(control.props.style);
   expect(control.props.accessibilityRole).toBe('button');expect(style.minHeight).toBeGreaterThanOrEqual(48);
  }
  for(const label of ['Create agent','Archived agents']){
   const control=button(tree,label),style=StyleSheet.flatten(control.props.style);
   expect(dock.findAll(node=>node===control)).toHaveLength(1);
   expect(control.props.accessibilityRole).toBe('button');expect(style.minHeight).toBeGreaterThanOrEqual(48);
  }
  expect(button(tree,'Start chat with Archived reviewer')).toBeUndefined();
  expect(button(tree,'Open chat with Bob').props.accessibilityHint).toContain('Long press for agent controls');
  // Tapping Bob opens his existing primary session (7) instead of creating a duplicate
  act(()=>button(tree,'Open chat with Bob').props.onPress());expect(p.onOpenSession).toHaveBeenCalledWith(7);expect(onNewBob).not.toHaveBeenCalled();
  // Tapping Reviewer (no session yet) starts its first chat
  await act(async()=>button(tree,'Start chat with Reviewer').props.onPress());
  expect(request).toHaveBeenCalledWith('agent-profiles/reviewer/start','POST',{requestId:expect.stringMatching(/^[0-9a-f-]{36}$/)});
  expect(onStart).toHaveBeenCalledWith(42);expect(p.onSelect).not.toHaveBeenCalled();
 }finally{await act(async()=>tree.unmount());}
 });


test('session pictures use explicit identity, not the agent name or old wisp',async()=>{
 const data:AgentSession[]=[
  {...sessions[0],presentation:{agentName:'Bob',wisp:{variant:'classic',palette:'sage'},profileId:'saved-bob'}},
  {...sessions[1],presentation:{agentName:'Bob',wisp:{variant:'classic',palette:'sage'},builtin:true}},
 ];
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...props()} sessions={data}>{null}</AgentsScreen>);});
 try{
  expect(tree.root.findByProps({testID:`agent-session-${data[0].conversationId}`}).findByType(PebbleBob).props.bob).toBe(false);
  expect(tree.root.findByProps({testID:`agent-session-${data[1].conversationId}`}).findByType(PebbleBob).props.bob).toBe(true);
  expect(tree.root.findAllByProps({testID:'wisp-main'})).toHaveLength(0);
 }finally{await act(async()=>tree.unmount());}
});

test('update status lives in the Sessions bottom bar only on the visible Sessions menu',async()=>{
 const p=props(),codex={scope:'menu-workstation',request:jest.fn(async()=>({status:'busy'}))};
 const indicator=<View testID="menu-update-status"/>;let tree!:Renderer.ReactTestRenderer;
 const render=(visible=true,selected?:{parentId:number;agent:typeof sessions[0]['agents'][0];title:string})=><AgentsScreen {...p} visible={visible} selected={selected} codex={codex} updateIndicator={indicator}>{null}</AgentsScreen>;
 await act(async()=>{tree=Renderer.create(render());});
 try{
  const controls=tree.root.findByProps({testID:'sessions-status-controls'});
  const bottomBar=tree.root.findByProps({testID:'sessions-bottom-bar'});
  expect(controls.findAllByProps({testID:'menu-update-status'})).toHaveLength(0);
  expect(bottomBar.findByProps({testID:'menu-update-status'})).toBeDefined();
  expect(button(tree,'Codex usage limits')).toBeDefined();
  expect(StyleSheet.flatten(controls.props.style)).toMatchObject({flexDirection:'row',flexShrink:1});
  await act(async()=>tree.update(render(false)));expect(tree.root.findAllByProps({testID:'menu-update-status'})).toHaveLength(0);
  await act(async()=>tree.update(render(true,{parentId:7,agent:sessions[0].agents[0],title:sessions[0].title})));expect(tree.root.findAllByProps({testID:'menu-update-status'})).toHaveLength(0);
 }finally{await act(async()=>tree.unmount());}
});
test('AGY is adjacent to Codex, wraps the heading on narrow screens, and runs only while Sessions is focused',async()=>{
 const p=props(),agy=jest.fn(async()=>({status:'missing'})),codex=jest.fn(async()=>({status:'missing'}));let tree!:Renderer.ReactTestRenderer;
 const render=(visible:boolean)=><AgentsScreen {...p} topInset={36} visible={visible} agy={{scope:'agy-focus',request:agy}} codex={{scope:'codex-focus',request:codex}}>{null}</AgentsScreen>;
 await act(async()=>{tree=Renderer.create(render(false));});expect(agy).not.toHaveBeenCalled();
 await act(async()=>tree.update(render(true)));expect(agy).toHaveBeenCalledTimes(1);expect(codex).toHaveBeenCalledTimes(1);
 const controls=tree.root.findByProps({testID:'sessions-status-controls'});expect(controls.findAll(n=>n.props.accessibilityLabel==='AGY usage limits').length).toBeGreaterThan(0);expect(controls.findAll(n=>n.props.accessibilityLabel==='Codex usage limits').length).toBeGreaterThan(0);
 expect(StyleSheet.flatten(tree.root.findByProps({testID:'sessions-heading'}).props.style)).toMatchObject({flexWrap:'wrap',paddingTop:46});
 await act(async()=>tree.update(render(false)));expect(button(tree,'AGY usage limits')).toBeUndefined();
 await act(async()=>tree.unmount());
});

test('count and quota controls share a compact wrapping strip without offsets or shrinking 48dp targets',async()=>{
 const p=props(),agy=jest.fn(async()=>({status:'missing'})),codex=jest.fn(async()=>({status:'missing'}));
 const indicator=<View testID="menu-update-status"/>;let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} visible agy={{scope:'agy-layout',request:agy}} codex={{scope:'codex-layout',request:codex}} updateIndicator={indicator}>{null}</AgentsScreen>);});
 try{
  const statusControls=tree.root.findByProps({testID:'sessions-status-controls'});
  const quotaControls=statusControls.findByProps({testID:'sessions-quota-controls'});
  const bottomBar=tree.root.findByProps({testID:'sessions-bottom-bar'});
  expect(StyleSheet.flatten(quotaControls.props.style)).toMatchObject({flexDirection:'row',alignItems:'center',gap:8});
  expect(StyleSheet.flatten(statusControls.props.style).transform).toBeUndefined();
  expect(StyleSheet.flatten(quotaControls.props.style).transform).toBeUndefined();
  expect(statusControls.findByProps({testID:'sessions-count'}).props.children).toEqual([2,' ','sessions']);
  expect(tree.root.findByProps({testID:'session-list'}).findAllByProps({testID:'sessions-count'})).toHaveLength(0);
  expect(quotaControls.findAllByProps({testID:'menu-update-status'})).toHaveLength(0);
  expect(statusControls.findAllByProps({testID:'menu-update-status'})).toHaveLength(0);
  expect(bottomBar.findByProps({testID:'menu-update-status'})).toBeDefined();
  const codexBtn=button(tree,'Codex usage limits'),agyBtn=button(tree,'AGY usage limits');
  expect(StyleSheet.flatten(codexBtn.props.style)).toMatchObject({width:48,height:48,minWidth:48,minHeight:48});
  expect(StyleSheet.flatten(agyBtn.props.style)).toMatchObject({width:48,height:48,minWidth:48,minHeight:48});
  expect(codexBtn.findAll(n=>n.props.testID==='quota-provider-icon-openai').length).toBeGreaterThan(0);
  expect(agyBtn.findAll(n=>n.props.testID==='quota-provider-icon-google').length).toBeGreaterThan(0);
 }finally{await act(async()=>tree.unmount());}
});


test('large-text chrome remeasurement and IME changes keep one list; helper viewer keeps its in-flow frame',async()=>{
 const dimensions=jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:320,height:800,scale:1,fontScale:1.6});
 const p=props(),profiles=carousel(),selected={parentId:7,agent:sessions[0].agents[0],title:sessions[0].title};let tree!:Renderer.ReactTestRenderer;
 const render=(bottomInset=0,helper=false,visible=true)=><AgentsScreen {...p} agentProfiles={profiles} bottomInset={bottomInset} selected={helper?selected:undefined} visible={visible} onFilterChange={()=>{}} onSchedules={()=>{}}>{clearance=><View testID="helper-clearance" style={{paddingBottom:clearance}}/>}</AgentsScreen>;
 try{
  await act(async()=>{tree=Renderer.create(render());});
  act(()=>button(tree,'Open session search').props.onPress());
  const list=tree.root.findByProps({testID:'session-list'}),search=tree.root.findByProps({accessibilityLabel:'Search sessions'}),top=tree.root.findByProps({testID:'sessions-top-chrome'}),bottom=tree.root.findByProps({testID:'sessions-bottom-chrome'});
  act(()=>{search.props.onChangeText('Build');tree.root.findByProps({testID:'sessions-top-chrome-scroll'}).props.onContentSizeChange(320,224);tree.root.findByProps({testID:'sessions-bottom-chrome-scroll'}).props.onContentSizeChange(320,276);});
  await act(async()=>tree.update(render(280)));
  act(()=>tree.root.findByProps({testID:'agent-screen-content'}).props.onLayout({nativeEvent:{layout:{height:520}}}));
  expect(StyleSheet.flatten(tree.root.findByProps({testID:'agents-screen'}).props.style).bottom).toBe(280);
  // The measured 520dp host, not another subtraction of the IME, owns caps.
  expect(StyleSheet.flatten(list.props.contentContainerStyle)).toMatchObject({paddingTop:176,paddingBottom:188});
  act(()=>{tree.root.findByProps({testID:'sessions-top-chrome-scroll'}).props.onContentSizeChange(320,248);tree.root.findByProps({testID:'sessions-bottom-chrome-scroll'}).props.onContentSizeChange(320,308);});
  expect(StyleSheet.flatten(list.props.contentContainerStyle)).toMatchObject({paddingTop:176,paddingBottom:188});
  await act(async()=>tree.update(render(280,true)));
  expect(top.props.style).toBeUndefined();expect(bottom.props.style).toBeUndefined();expect(tree.root.findByType(SectionActions).props.overlay).toBe(false);
  expect(StyleSheet.flatten(tree.root.findByProps({testID:'sessions-search-and-filters'}).props.style).display).toBe('none');
  expect(tree.root.findByProps({testID:'helper-clearance'}).props.style.paddingBottom).toBe(0);
  // The selected header/footer must not overwrite remembered list measurements.
  act(()=>{tree.root.findByProps({testID:'sessions-top-chrome-scroll'}).props.onContentSizeChange(320,80);tree.root.findByProps({testID:'sessions-bottom-chrome-scroll'}).props.onContentSizeChange(320,64);});
  await act(async()=>tree.update(render(0,false,false)));await act(async()=>tree.update(render()));
  act(()=>tree.root.findByProps({testID:'agent-screen-content'}).props.onLayout({nativeEvent:{layout:{height:800}}}));
  expect(tree.root.findByProps({testID:'session-list'})).toBe(list);expect(tree.root.findByProps({accessibilityLabel:'Search sessions'})).toBe(search);expect(search.props.value).toBe('Build');
  expect(StyleSheet.flatten(list.props.contentContainerStyle)).toMatchObject({paddingTop:260,paddingBottom:332});
 }finally{if(tree)await act(async()=>tree.unmount());dimensions.mockRestore();}
});


test.each([{host:520,inset:280},{host:360,inset:0},{host:120,inset:0}])('measured $host dp host preserves a row band and reachable chrome (inset $inset)',async({host,inset})=>{
 const dimensions=jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:320,height:800,scale:1,fontScale:1.6});
 const p=props(),profiles=carousel(),schedules=jest.fn(),change=jest.fn();let tree!:Renderer.ReactTestRenderer;
 const render=(bottomInset=inset)=><AgentsScreen {...p} agentProfiles={profiles} bottomInset={bottomInset} onSchedules={schedules} onFilterChange={change}>{null}</AgentsScreen>;
 try{
  await act(async()=>{tree=Renderer.create(render());});
  act(()=>button(tree,'Open session search').props.onPress());
  const list=tree.root.findByProps({testID:'session-list'}),search=tree.root.findByProps({accessibilityLabel:'Search sessions'}),frame=tree.root.findByProps({testID:'agent-screen-content'});
  const top=tree.root.findByProps({testID:'sessions-top-chrome'}),bottom=tree.root.findByProps({testID:'sessions-bottom-chrome'}),topScroll=tree.root.findByProps({testID:'sessions-top-chrome-scroll'}),bottomScroll=tree.root.findByProps({testID:'sessions-bottom-chrome-scroll'});
  act(()=>{search.props.onChangeText('Build');frame.props.onLayout({nativeEvent:{layout:{height:host}}});topScroll.props.onContentSizeChange(320,248);bottomScroll.props.onContentSizeChange(320,308);});
  const band=Math.min(192,host*.4),cap=(host-band)/2;
  for(const shelf of [top,bottom,topScroll,bottomScroll])expect(StyleSheet.flatten(shelf.props.style).maxHeight).toBe(cap);
  expect(topScroll.props.scrollEnabled).toBe(true);expect(bottomScroll.props.scrollEnabled).toBe(true);
  expect(host-StyleSheet.flatten(top.props.style).maxHeight-StyleSheet.flatten(bottom.props.style).maxHeight).toBeGreaterThanOrEqual(band);
  expect(StyleSheet.flatten(list.props.contentContainerStyle)).toMatchObject({paddingTop:cap+12,paddingBottom:cap+24});
  expect(tree.root.findByProps({testID:'session-list'})).toBe(list);expect(tree.root.findByProps({accessibilityLabel:'Search sessions'})).toBe(search);
  // Repeated natural content measurements cannot switch to uncapped layout.
  for(let i=0;i<3;i++)act(()=>{topScroll.props.onContentSizeChange(320,248);bottomScroll.props.onContentSizeChange(320,308);});
  expect(topScroll.props.scrollEnabled).toBe(true);expect(StyleSheet.flatten(top.props.style).maxHeight).toBe(cap);
  // No control is removed from accessibility, even on an extremely short host.
  for(const control of [search,button(tree,'Schedules'),button(tree,'Session filter: Active'),button(tree,'Open chat with Bob')]){
   expect(control).toBeDefined();expect(control.props.accessibilityElementsHidden).not.toBe(true);expect(control.props.importantForAccessibility).not.toBe('no-hide-descendants');
  }
  act(()=>button(tree,'Schedules').props.onPress());expect(schedules).toHaveBeenCalledTimes(1);
  act(()=>button(tree,'Session filter: Active').props.onPress());act(()=>button(tree,'Archived').props.onPress());expect(change).toHaveBeenCalledWith('archived');
  // Grow the real host, without replacing the input/list or keeping stale caps.
  await act(async()=>tree.update(render(0)));
  act(()=>frame.props.onLayout({nativeEvent:{layout:{height:800}}}));
  expect(topScroll.props.scrollEnabled).toBe(false);expect(bottomScroll.props.scrollEnabled).toBe(false);
  expect(StyleSheet.flatten(top.props.style).maxHeight).toBeUndefined();expect(StyleSheet.flatten(bottom.props.style).maxHeight).toBeUndefined();
  expect(StyleSheet.flatten(top.props.style).position).toBe('absolute');expect(StyleSheet.flatten(bottom.props.style).position).toBe('absolute');
  expect(StyleSheet.flatten(list.props.contentContainerStyle)).toMatchObject({paddingTop:260,paddingBottom:332});
  expect(search.props.value).toBe('Build');expect(tree.root.findByProps({testID:'session-list'})).toBe(list);expect(tree.root.findByProps({accessibilityLabel:'Search sessions'})).toBe(search);
  // Content can also shrink (font/width changes) while the host stays short.
  act(()=>{frame.props.onLayout({nativeEvent:{layout:{height:520}}});topScroll.props.onContentSizeChange(390,100);bottomScroll.props.onContentSizeChange(390,100);});
  expect(topScroll.props.scrollEnabled).toBe(false);expect(StyleSheet.flatten(list.props.contentContainerStyle)).toMatchObject({paddingTop:112,paddingBottom:124});
 }finally{if(tree)await act(async()=>tree.unmount());dimensions.mockRestore();}
});


test('compact shelves accept Android drags and realign after 164→108 viewport shrink with stable content',async()=>{
 const dimensions=jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:320,height:800,scale:1,fontScale:1.6});
 const p=props(),profiles=carousel();let tree!:Renderer.ReactTestRenderer;
 const render=(status='Connected')=><AgentsScreen {...p} status={status} agentProfiles={profiles} onSchedules={()=>{}}>{null}</AgentsScreen>;
 const layout=(height:number)=>({nativeEvent:{layout:{height}}});
 try{
  await act(async()=>{tree=Renderer.create(render());});
  const host=tree.root.findByProps({testID:'agent-screen-content'}),top=tree.root.findByProps({testID:'sessions-top-chrome-scroll'}),bottom=tree.root.findByProps({testID:'sessions-bottom-chrome-scroll'});
  const topEnd=jest.fn(),bottomEnd=jest.fn();top.instance.scrollToEnd=topEnd;bottom.instance.scrollToEnd=bottomEnd;
  for(const shelf of [top,bottom]){expect(shelf.props.pointerEvents).toBe('box-none');expect(shelf.props.scrollEnabled).toBe(false);}
  act(()=>button(tree,'Open session search').props.onPress());
  act(()=>{host.props.onLayout(layout(520));top.props.onContentSizeChange(320,248);bottom.props.onContentSizeChange(320,308);});
  act(()=>{top.props.onLayout(layout(164));bottom.props.onLayout(layout(164));});
  for(const shelf of [top,bottom]){expect(shelf.props.pointerEvents).toBe('auto');expect(shelf.props.scrollEnabled).toBe(true);expect(StyleSheet.flatten(shelf.props.style).maxHeight).toBe(164);}
  for(const id of ['sessions-top-chrome','sessions-bottom-chrome'])expect(tree.root.findByProps({testID:id}).props.pointerEvents).toBe('box-none');
  topEnd.mockClear();bottomEnd.mockClear();
  // Stable content: only the host and then settled shelf layout change.
  act(()=>host.props.onLayout(layout(360)));
  expect(topEnd).not.toHaveBeenCalled();expect(bottomEnd).not.toHaveBeenCalled();
  act(()=>{top.props.onLayout(layout(108));bottom.props.onLayout(layout(108));});
  for(const align of [topEnd,bottomEnd]){expect(align).toHaveBeenCalledTimes(1);expect(align).toHaveBeenLastCalledWith({animated:false});}
  for(const shelf of [top,bottom])expect(StyleSheet.flatten(shelf.props.style).maxHeight).toBe(108);
  await act(async()=>tree.update(render('Reconnected')));
  // A repeated layout report or unrelated status/search update is not a reset.
  act(()=>{top.props.onLayout(layout(108));bottom.props.onLayout(layout(108));tree.root.findByProps({accessibilityLabel:'Search sessions'}).props.onChangeText('Build');});
  expect(topEnd).toHaveBeenCalledTimes(1);expect(bottomEnd).toHaveBeenCalledTimes(1);
  act(()=>host.props.onLayout(layout(800)));
  act(()=>{top.props.onLayout(layout(248));bottom.props.onLayout(layout(308));});
  for(const shelf of [top,bottom]){expect(shelf.props.pointerEvents).toBe('box-none');expect(shelf.props.scrollEnabled).toBe(false);}
  expect(topEnd).toHaveBeenCalledTimes(1);expect(bottomEnd).toHaveBeenCalledTimes(1);
 }finally{if(tree)await act(async()=>tree.unmount());dimensions.mockRestore();}
});

test('Sessions starts with the top rail, not a title or field; toolbar search focuses, filters agents and closes cleanly',async()=>{
 const p=props(),profiles=carousel(),dismiss=jest.spyOn(require('react-native').Keyboard,'dismiss');let tree!:Renderer.ReactTestRenderer;
 const render=(bottomInset=0)=><AgentsScreen {...p} agentProfiles={profiles} bottomInset={bottomInset} onFilterChange={()=>{}} onSchedules={()=>{}} menu={<View testID="search-test-menu"/>} sessions={[sessions[0],{...sessions[1],presentation:{agentName:'Travel planner',profileId:'travel',wisp:{variant:'classic',palette:'sage'}}}]}>{null}</AgentsScreen>;
 try{
  await act(async()=>{tree=Renderer.create(render());});
  const list=tree.root.findByProps({testID:'session-list'}),top=tree.root.findByProps({testID:'sessions-top-chrome-scroll'}),footer=tree.root.findByType(SectionActions);
  expect(tree.root.findAllByType(PageSearch)).toHaveLength(0);
  expect(tree.root.findAll(n=>n.props.children==='Sessions')).toHaveLength(0);
  expect(tree.root.findAllByProps({testID:'session-agent-carousel'})).toHaveLength(0);
  expect(top.findAllByProps({accessibilityRole:'header'})).toHaveLength(0);
  const trigger=button(tree,'Open session search');
  expect(footer.findAll(n=>n===trigger)).toHaveLength(1);
  expect(trigger.props.accessibilityState.expanded).toBe(false);
  expect(StyleSheet.flatten(trigger.props.style)).toMatchObject({width:48,height:48,minWidth:48,minHeight:48});
  expect(footer.findByProps({testID:'section-footer-actions'}).findAll(n=>n.props.accessibilityRole==='button'&&typeof n.props.onPress==='function').map(n=>n.props.accessibilityLabel)).toEqual(['Open session search','Schedules','Create agent','Archived agents']);
  expect(button(tree,'Session filter: Active')).toBeDefined();expect(footer.findByProps({testID:'search-test-menu'})).toBeDefined();
  // Observe the actual native field ref exposed by PageSearch, not a replacement
  // input implementation. The repeated toolbar tap also restores keyboard focus.
  act(()=>trigger.props.onPress());
  const search=tree.root.findByType(PageSearch),field=tree.root.findByProps({accessibilityLabel:'Search sessions'});
  const focus=jest.spyOn(search.props.inputRef.current,'focus');focus.mockClear();
  act(()=>trigger.props.onPress());expect(focus).toHaveBeenCalledTimes(1);
  expect(trigger.props.accessibilityState.expanded).toBe(true);
  const keys=()=>list.props.data.map((row:{key:string})=>row.key);
  for(const [query,expected] of [[' BUILD ',['bob']],['20',['travel']],['travel planner',['travel']],['Worker',[]]] as const){
   act(()=>field.props.onChangeText(query));expect(keys()).toEqual(expected);
  }
  // IME changes cannot steal Back ownership by refocusing the field.
  await act(async()=>tree.update(render(600)));await act(async()=>tree.update(render()));expect(focus).toHaveBeenCalledTimes(1);
  const close=button(tree,'Close session search');expect(StyleSheet.flatten(close.props.style)).toMatchObject({minWidth:48,minHeight:48});
  dismiss.mockClear();act(()=>close.props.onPress());expect(dismiss).toHaveBeenCalledTimes(1);
  expect(tree.root.findAllByType(PageSearch)).toHaveLength(0);expect(trigger.props.accessibilityState.expanded).toBe(false);
  expect(keys()).toEqual(['bob','travel']);expect(tree.root.findByProps({testID:'session-list'})).toBe(list);
  focus.mockClear();act(()=>trigger.props.onPress());expect(focus).toHaveBeenCalledTimes(1);expect(tree.root.findByProps({accessibilityLabel:'Search sessions'}).props.value).toBe('');
  expect(tree.root.findByProps({testID:'session-list'})).toBe(list);
 }finally{if(tree)await act(async()=>tree.unmount());dismiss.mockRestore();}
});

test('closing the only top control accepts a zero-height measurement without stale list clearance',async()=>{
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...props()}>{null}</AgentsScreen>);});
 try{
  const list=tree.root.findByProps({testID:'session-list'}),top=tree.root.findByProps({testID:'sessions-top-chrome-scroll'});
  act(()=>button(tree,'Open session search').props.onPress());act(()=>top.props.onContentSizeChange(320,60));
  expect(StyleSheet.flatten(list.props.contentContainerStyle).paddingTop).toBe(72);
  act(()=>button(tree,'Close session search').props.onPress());act(()=>top.props.onContentSizeChange(320,0));
  expect(StyleSheet.flatten(list.props.contentContainerStyle).paddingTop).toBe(12);
 }finally{await act(async()=>tree.unmount());}
});

test.each([120,360])('search opens at the reachable end of a %s dp compact shelf with large fonts',async(height)=>{
 const dimensions=jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:320,height:800,scale:1,fontScale:1.6});
 let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<AgentsScreen {...props()} agentProfiles={carousel()} onSchedules={()=>{}}>{null}</AgentsScreen>);});
  const list=tree.root.findByProps({testID:'session-list'}),top=tree.root.findByProps({testID:'sessions-top-chrome-scroll'}),bottom=tree.root.findByProps({testID:'sessions-bottom-chrome-scroll'});
  act(()=>{tree.root.findByProps({testID:'agent-screen-content'}).props.onLayout({nativeEvent:{layout:{height}}});top.props.onContentSizeChange(320,220);bottom.props.onContentSizeChange(320,120);});
  const end=jest.spyOn(top.instance,'scrollToEnd');end.mockClear();
  expect(top.props.pointerEvents).toBe('auto');expect(bottom.props.pointerEvents).toBe('auto');
  expect(top.props.scrollEnabled).toBe(true);expect(bottom.props.scrollEnabled).toBe(true);
  act(()=>button(tree,'Open session search').props.onPress());
  act(()=>top.props.onContentSizeChange(320,284));expect(end).toHaveBeenLastCalledWith({animated:false});
  const field=tree.root.findByProps({accessibilityLabel:'Search sessions'});
  expect(top.findAll(n=>n===field)).toHaveLength(1);
  act(()=>field.props.onChangeText('Build'));expect(list.props.data).toHaveLength(1);
  expect(StyleSheet.flatten(button(tree,'Close session search').props.style)).toMatchObject({minWidth:48,minHeight:48});
  act(()=>button(tree,'Close session search').props.onPress());expect(list.props.data).toHaveLength(1);expect(tree.root.findByProps({testID:'session-list'})).toBe(list);
 }finally{if(tree)await act(async()=>tree.unmount());dimensions.mockRestore();}
});


test.each((['light','dark'] as const).flatMap(scheme=>[{width:337,fontScale:1},{width:337,fontScale:2},{width:480,fontScale:1}].map(size=>({...size,scheme}))))('production dock and rail keep separate opaque controls, status and pass-through edges in $scheme at $width dp / $fontScale×',async({width,fontScale,scheme})=>{
 const dimensions=jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width,height:900,scale:1,fontScale});
 const openMenu=jest.fn(),openUpdate=jest.fn(),schedules=jest.fn();let tree!:Renderer.ReactTestRenderer;
 const render=(indicator=true)=><ThemeContext.Provider value={tokens[scheme]}><AgentsScreen {...props()} agentProfiles={carousel()} hasMore onLoadMore={jest.fn()} onFilterChange={()=>{}} onSchedules={schedules} menu={<ChatNavigation selected="Agents" open={false} onOpen={openMenu} onClose={()=>{}} onSelect={()=>{}}/>} updateIndicator={indicator?<BuildUpdateIndicator state={{visible:true,working:false,installed:false,attention:true,status:'Update failed',expanded:false,onOpen:openUpdate}}/>:undefined}>{null}</AgentsScreen></ThemeContext.Provider>;
 try{
  await act(async()=>{tree=Renderer.create(render());});
  const dock=tree.root.findByProps({testID:'sessions-action-dock'}),bar=tree.root.findByProps({testID:'sessions-bottom-bar'}),build=tree.root.findByProps({testID:'sessions-build-status'}),topChrome=tree.root.findByProps({testID:'sessions-top-chrome'});
  expect(StyleSheet.flatten(dock.props.style)).toMatchObject({backgroundColor:menuThemes[scheme].colors.surface,borderWidth:StyleSheet.hairlineWidth,borderRadius:28,marginHorizontal:12});
  expect(dock.props.pointerEvents).toBe('auto');
  for(const name of ['Session filter: Active','Open session search','Schedules','Create agent','Archived agents','Menu']){
   const control=button(tree,name);expect(dock.findAll(n=>n===control)).toHaveLength(1);
   expect(StyleSheet.flatten(control.props.style).minHeight).toBeGreaterThanOrEqual(48);
  }
  expect(build.findByType(BuildUpdateIndicator)).toBeDefined();expect(dock.findAllByType(BuildUpdateIndicator)).toHaveLength(0);
  expect(StyleSheet.flatten(build.props.style)).toMatchObject({paddingHorizontal:20,paddingTop:8,paddingBottom:8,alignItems:'flex-start'});
  expect(tree.root.findByType(SectionActions).props.center).toBeUndefined();
  expect(text(tree)).toContain('Update issue');expect(text(tree)).not.toContain('Sessions');
  act(()=>{button(tree,'Menu').props.onPress();button(tree,'App update status').props.onPress();button(tree,'Schedules').props.onPress();});
  expect(openMenu).toHaveBeenCalledTimes(1);expect(openUpdate).toHaveBeenCalledTimes(1);expect(schedules).toHaveBeenCalledTimes(1);
  expect(topChrome.findAllByProps({testID:'sessions-count'})).toHaveLength(0);
  expect(button(tree,'Load older chats')).toBeUndefined();
  expect(bar.findAllByProps({testID:'session-agent-carousel'})).toHaveLength(0);
  const dockStyle=StyleSheet.flatten(dock.props.style);
  expect(dockStyle.shadowOpacity??0).toBe(0);expect(dockStyle.elevation??0).toBe(0);
  const list=tree.root.findByProps({testID:'session-list'});
  act(()=>{tree.root.findByProps({testID:'sessions-top-chrome-scroll'}).props.onContentSizeChange(width,248);tree.root.findByProps({testID:'sessions-bottom-chrome-scroll'}).props.onContentSizeChange(width,176);});
  expect(StyleSheet.flatten(list.props.contentContainerStyle)).toMatchObject({paddingTop:260,paddingBottom:200});
  expect(bar.findByProps({testID:'sessions-build-status'})).toBe(build);
  await act(async()=>tree.update(render(false)));expect(tree.root.findAllByProps({testID:'sessions-build-status'})).toHaveLength(0);expect(tree.root.findByProps({testID:'session-list'})).toBe(list);
 }finally{if(tree)await act(async()=>tree.unmount());dimensions.mockRestore();}
});

test('roster utilities retain edit, create, archive and retry paths',async()=>{
 const profile={id:'reviewer',name:'Reviewer',revision:1,archived:false,updatedAt:1,purpose:'Review',instructions:'',wisp:{variant:'classic',palette:'sage'}};
 const request=jest.fn(async()=>({profiles:[profile],bobPhoto:{photo:null}}));let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...props()} agentProfiles={{scopeKey:'utility-actions',request,onStart:jest.fn(),onNewBob:jest.fn()}}>{null}</AgentsScreen>);});
 try{
  // Edit Reviewer via agent action sheet
  act(()=>button(tree,'Agent controls for Reviewer').props.onPress());
  await act(async()=>button(tree,'Edit Reviewer').props.onPress());
  let panel=tree.root.findByType(AgentProfilesScreen);expect(panel.props.initialEditor).toBe('reviewer');expect(panel.props.archivedOnly).toBe(false);
  await act(async()=>panel.props.onBack());
  // Edit Bob via long-press -> agent action sheet
  act(()=>button(tree,'Open chat with Bob').props.onLongPress());
  await act(async()=>button(tree,'Edit Bob').props.onPress());
  panel=tree.root.findByType(AgentProfilesScreen);expect(panel.props.initialEditor).toBe('bob');expect(panel.props.archivedOnly).toBe(false);
  await act(async()=>panel.props.onBack());
  // Create & Archived via dock buttons
  for(const [name,editor] of [['Create agent','create'],['Archived agents',undefined]] as const){
   await act(async()=>button(tree,name).props.onPress());
   panel=tree.root.findByType(AgentProfilesScreen);expect(panel.props.initialEditor).toBe(editor);expect(panel.props.archivedOnly).toBe(name==='Archived agents');
   await act(async()=>panel.props.onBack());
  }
 }finally{await act(async()=>tree.unmount());}
 const retry=jest.fn().mockRejectedValueOnce(Error('Agents offline')).mockResolvedValue({profiles:[]});
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...props()} agentProfiles={{scopeKey:'utility-retry',request:retry,onStart:jest.fn(),onNewBob:jest.fn()}}>{null}</AgentsScreen>);});
 try{expect(text(tree)).toContain('Agents offline');await act(async()=>button(tree,'Reload agents').props.onPress());expect(retry).toHaveBeenCalledTimes(2);expect(text(tree)).not.toContain('Agents offline');}finally{await act(async()=>tree.unmount());}
 // Background refresh on menu switch keeps already-loaded agents without flashing a transient network error.
 const flaky=jest.fn().mockResolvedValueOnce({profiles:[{id:'reviewer',revision:1,archived:false,updatedAt:1,name:'Reviewer',purpose:'Review',instructions:'',wisp:{variant:'classic',palette:'sage'}}]}).mockRejectedValueOnce(Error('Network request failed'));
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...props()} visible agentProfiles={{scopeKey:'menu-switch',request:flaky,onStart:jest.fn(),onNewBob:jest.fn()}}>{null}</AgentsScreen>);});
 try{
  expect(text(tree)).toContain('Reviewer');
  await act(async()=>{tree.update(<AgentsScreen {...props()} visible={false} agentProfiles={{scopeKey:'menu-switch',request:flaky,onStart:jest.fn(),onNewBob:jest.fn()}}>{null}</AgentsScreen>);});
  await act(async()=>{tree.update(<AgentsScreen {...props()} visible agentProfiles={{scopeKey:'menu-switch',request:flaky,onStart:jest.fn(),onNewBob:jest.fn()}}>{null}</AgentsScreen>);});
  expect(flaky).toHaveBeenCalledTimes(2);
  expect(text(tree)).toContain('Reviewer');
  expect(text(tree)).not.toContain('Network request failed');
 }finally{await act(async()=>tree.unmount());}
});
