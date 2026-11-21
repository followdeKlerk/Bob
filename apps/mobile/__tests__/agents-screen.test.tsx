import {menuThemes} from '../menu-theme';
import {PageSearch} from '../components/page-search';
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
import {View,StyleSheet,Modal,AccessibilityInfo,AppState} from 'react-native';
import {useFrameCallback} from 'react-native-reanimated';
import {Stop} from 'react-native-svg';
import {AppMotionProvider} from '../app-motion';
import {AGENT_WISP_PALETTES} from '../components/agent-wisp';
import {WISP_PRESETS,wispPath} from '../components/wisp-geometry';
import {AgentsScreen} from '../components/agents-screen';
import {PebbleBob} from '../components/pebble-bob';
import {ThemeContext,tokens} from '../theme-context';
import {EdgeFade} from '../components/edge-fade';
import {SectionActions} from '../components/section-ui';
import type {AgentSession} from '../use-agent-overview';
const text=(tree:Renderer.ReactTestRenderer)=>tree.root.findAll(n=>typeof n.props.children==='string').map(n=>n.props.children).join(' ');
const button=(tree:Renderer.ReactTestRenderer,label:string)=>tree.root.findAll(n=>n.props.accessibilityLabel===label&&typeof n.props.onPress==='function')[0];
const sessions:AgentSession[]=[{conversationId:7,title:'Build the app',status:'working',agents:[{name:'Worker',conversationId:8,status:'working'},{name:'Reviewer',conversationId:9,status:'idle'}]},{conversationId:20,title:'Research trip',status:'idle',agents:[{name:'Worker',conversationId:21,status:'stopping'}]}];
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
test('search stays above the list while the borderless action bar reserves its own space',async()=>{
 const p=props();let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} onNew={jest.fn()} onSchedules={jest.fn()} menu={<View testID="agents-menu-control"/>}>{null}</AgentsScreen>);});
 const footer=tree.root.findByType(SectionActions);expect(footer.props.overlay).not.toBe(true);
 expect(footer.findByProps({testID:'section-footer-menu'}).findByProps({testID:'agents-menu-control'})).toBeDefined();
 expect(footer.findAllByProps({accessibilityLabel:'Search sessions'})).toHaveLength(0);
 expect(tree.root.findByProps({testID:'sessions-search-and-filters'}).findByProps({accessibilityLabel:'Search sessions'})).toBeDefined();
 expect(StyleSheet.flatten(tree.root.findByProps({testID:'sessions-bottom-bar'}).props.style)).toMatchObject({flexShrink:0});
 expect(StyleSheet.flatten(footer.findByProps({testID:'section-footer'}).props.style).backgroundColor).not.toBe('transparent');
 expect(StyleSheet.flatten(footer.findByProps({testID:'section-footer'}).props.style).borderTopWidth).toBe(0);
 const fades=tree.root.findByProps({testID:'sessions-scroll-region'}).findAllByType(EdgeFade);expect(fades.map(node=>[node.props.edge,node.props.height])).toEqual([['top',16],['bottom',24]]);
 expect(tree.root.findAllByProps({testID:'section-footer-overlay'})).toHaveLength(0);expect(button(tree,'New session')).toBeDefined();expect(button(tree,'Agent history')).toBeUndefined();
 expect(StyleSheet.flatten(tree.root.findByProps({testID:'session-list'}).props.contentContainerStyle).paddingBottom).toBe(24);
 await act(async()=>tree.unmount());
});
test('session controls are sibling targets in the tree, with inline filters and page actions',async()=>{
 const p=props(),onSessionAction=jest.fn(async()=>{}),onFilterChange=jest.fn(),onNew=jest.fn(),onSchedules=jest.fn();let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} onSessionAction={onSessionAction} onFilterChange={onFilterChange} onNew={onNew} onSchedules={onSchedules}>{null}</AgentsScreen>);});
 expect(button(tree,'Manage sessions')).toBeUndefined();
 const root=button(tree,'Open Bob session Build the app'),controls=button(tree,'Session controls for Build the app');
 expect(root.findAllByProps({accessibilityLabel:'Session controls for Build the app'})).toHaveLength(0);
 act(()=>controls.props.onPress());expect(p.onOpenSession).not.toHaveBeenCalled();expect(p.onSelect).not.toHaveBeenCalled();
 act(()=>button(tree,'Rename').props.onPress());act(()=>tree.root.findByProps({accessibilityLabel:'Conversation name'}).props.onChangeText('A better title'));
 await act(async()=>button(tree,'Save conversation name').props.onPress());expect(onSessionAction).toHaveBeenCalledWith('7','rename','A better title');
 expect(tree.root.findAllByProps({testID:'inline-session-actions'})).toHaveLength(0);
 act(()=>root.props.onLongPress());await act(async()=>button(tree,'Pin to top').props.onPress());expect(onSessionAction).toHaveBeenLastCalledWith('7','pin',undefined);
 act(()=>button(tree,'New session').props.onPress());expect(onNew).toHaveBeenCalled();act(()=>button(tree,'Schedules').props.onPress());expect(onSchedules).toHaveBeenCalled();
 act(()=>button(tree,'Session filter: Active').props.onPress());act(()=>button(tree,'Trash').props.onPress());expect(onFilterChange).toHaveBeenCalledWith('trash');
 await act(async()=>tree.unmount());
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
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} sessions={[{conversationId:90,title:'A descriptive conversation title',status:'unknown',agents:[]}]} currentSessionId={90} onFilterChange={onFilterChange} onNew={jest.fn()}>{null}</AgentsScreen>);});
 const row=button(tree,'Open Bob session A descriptive conversation title');expect(row.props.accessibilityState.selected).toBe(true);
 expect(tree.root.findByProps({testID:'session-list'}).props.data).toHaveLength(1);
 expect(tree.root.findByProps({testID:'session-avatar-90'})).toBeDefined();
 expect(tree.root.findAllByProps({testID:'session-tree-stem-90'})).toHaveLength(0);
 expect(tree.root.findAllByProps({testID:'agent-tree-connector'})).toHaveLength(0);
 expect(tree.root.findAll(node=>typeof node.props.accessibilityLabel==='string'&&/^(Expand|Collapse) agents/.test(node.props.accessibilityLabel))).toHaveLength(0);
 expect(text(tree)).not.toMatch(/No (working )?helpers|Waiting|Failed|History|Work PC/);
 expect(tree.root.findByProps({accessibilityLabel:'Session status: Status unavailable'})).toBeDefined();
 expect(StyleSheet.flatten(row.props.style).minHeight).toBe(48);
 expect(button(tree,'New session').findAll(node=>node.props.children==='New session')).toHaveLength(0);expect(StyleSheet.flatten(button(tree,'New session').props.style)).toMatchObject({width:48,height:48});
 act(()=>button(tree,'Session filter: Active').props.onPress());act(()=>button(tree,'Active').props.onPress());expect(onFilterChange).toHaveBeenCalledWith('all');
 await act(async()=>tree.unmount());
});
test('keyboard inset and filter updates retain search and list; initial failures never claim an empty Trash',async()=>{
 const p=props();let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} onFilterChange={jest.fn()}>{null}</AgentsScreen>);});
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
 const p=props();let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} onSessionAction={async()=>{}} onFilterChange={()=>{}} onNew={()=>{}} onSchedules={()=>{}}>{null}</AgentsScreen>);});
 try{
  const open=button(tree,'Open Bob session Build the app'),overflow=button(tree,'Session controls for Build the app');
  noHelperToggles(tree);
  expect(open.findByProps({testID:'session-metadata-7'})).toBeDefined();
  expect(open.findAllByProps({accessibilityLabel:'Session controls for Build the app'})).toHaveLength(0);
  for(const item of [overflow,button(tree,'Schedules'),button(tree,'Session filter: Active')]){
   const style=StyleSheet.flatten(item.props.style);expect(style.minHeight).toBeGreaterThanOrEqual(48);
   for(const key of ['backgroundColor','borderWidth','borderRadius','boxShadow'])expect(style[key]).toBeUndefined();
  }
  expect(StyleSheet.flatten(button(tree,'New session').props.style)).toMatchObject({width:48,height:48});
  expect(tree.root.findAllByProps({testID:'sessions-footer-filters'})).toHaveLength(0);expect(tree.root.findAllByType(SectionActions)).toHaveLength(1);
  for(const view of tree.root.findAllByType(View))expect(view.children.filter(child=>typeof child==='string')).toEqual([]);
 }finally{await act(async()=>tree.unmount());}
});

test.each(['light','dark'] as const)('inbox rows retain selection, meaningful state and accessible identity in %s mode',async(scheme)=>{
 const p=props();let tree!:Renderer.ReactTestRenderer;
 const rows:AgentSession[]=[{...sessions[0],presentation:{agentName:'Bob',wisp:{variant:'classic',palette:'sage'},preview:'A long preview that should occupy its own lane',updatedAt:Date.now()}},sessions[1]];
 await act(async()=>{tree=Renderer.create(<ThemeContext.Provider value={tokens[scheme]}><AgentsScreen {...p} sessions={rows} currentSessionId={7} onSessionAction={async()=>{}}>{null}</AgentsScreen></ThemeContext.Provider>);});
 try{
  const open=button(tree,'Open Bob session Build the app'),idle=button(tree,'Open Bob session Research trip');
  expect(open.props.accessibilityHint).toContain('Session 7.');expect(idle.props.accessibilityHint).toContain('Idle');
  expect(text(tree)).not.toMatch(/#7|#20|Idle/);expect(text(tree)).toContain('Running');expect(text(tree)).toContain('1 helper active');
  expect(open.findByProps({testID:'session-preview-7'}).props.numberOfLines).toBe(1);
  expect(open.findAll(n=>n.props.children==='Build the app')[0].props.numberOfLines).toBe(2);
  const avatar=StyleSheet.flatten(tree.root.findByProps({testID:'session-avatar-7'}).props.style);
  expect(avatar).toMatchObject({width:36,height:36});
  for(const key of ['backgroundColor','borderRadius','overflow','borderWidth','borderColor'])expect(avatar[key]).toBeUndefined();
  expect(StyleSheet.flatten(open.findAll(n=>n.props.children==='Build the app')[0].props.style).color).toBe(menuThemes[scheme].colors.accent);
  expect(open.props.accessibilityState.selected).toBe(true);
  expect(button(tree,'View agent Worker')).toBeUndefined();
 }finally{await act(async()=>tree.unmount());}
});

test('session rows render server presentation and leave legacy dates and previews absent',async()=>{
 const data:AgentSession[]=[{...sessions[0],presentation:{agentName:'Reviewer',wisp:{variant:'spark',palette:'rose'},updatedAt:Date.now()-86400000,preview:'Found a problem'}},sessions[1]];let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...props()} sessions={data}>{null}</AgentsScreen>);});
 const rich=tree.root.findByProps({testID:'agent-session-7'}),legacy=tree.root.findByProps({testID:'agent-session-20'});
 expect(rich.findByType(PebbleBob).props.appearance).toEqual(data[0].presentation!.wisp);expect(rich.findByProps({testID:'session-preview-7'}).props.children).toBe('Found a problem');expect(rich.findByProps({testID:'session-date-7'}).props.children).toBe('Yesterday');expect(button(tree,'Open Reviewer session Build the app')).toBeDefined();
 expect(text(tree)).not.toContain('No messages yet');expect(legacy.findByType(PebbleBob).props.appearance).toBeUndefined();expect(legacy.findAllByProps({testID:'session-date-20'})).toHaveLength(0);expect(legacy.findAllByProps({testID:'session-preview-20'})).toHaveLength(0);expect(button(tree,'Open Bob session Research trip')).toBeDefined();await act(async()=>tree.unmount());
});

test.each([{width:390,fontScale:1,stacked:false},{width:320,fontScale:1,stacked:true},{width:390,fontScale:1.6,stacked:true}])('date reflows without narrowing the preview at $width dp / $fontScale×',async({width,fontScale,stacked})=>{
 const dimensions=jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width,height:800,scale:1,fontScale});
 const row:AgentSession={...sessions[1],presentation:{agentName:'Bob',wisp:{variant:'classic',palette:'sage'},updatedAt:Date.now(),preview:'A useful preview'},agents:[]};let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<AgentsScreen {...props()} sessions={[row]} onSessionAction={async()=>{}}>{null}</AgentsScreen>);});
  const open=button(tree,'Open Bob session Research trip'),metadata=open.findByProps({testID:'session-metadata-20'}),date=tree.root.findByProps({testID:'session-date-20'});
  expect(metadata.findAll(n=>n===date).length).toBe(stacked?1:0);
  expect(open.findByProps({testID:'session-title-line-20'}).findAll(n=>n===date).length).toBe(stacked?0:1);
  expect(open.findByProps({testID:'session-preview-20'}).props.numberOfLines).toBe(1);
  expect(StyleSheet.flatten(button(tree,'Session controls for Research trip').props.style).minHeight).toBeGreaterThanOrEqual(48);
 }finally{if(tree)await act(async()=>tree.unmount());dimensions.mockRestore();}
});

 test('flat root search never matches hidden helpers, regardless of branch size or history mode',async()=>{
 const p=props(),data=[{...sessions[0],agents:Array.from({length:1000},(_,i)=>({name:'Hidden needle '+i,conversationId:100+i,status:'idle' as const}))},sessions[1]];
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} sessions={data}>{null}</AgentsScreen>);});
 try{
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
 test('Agents footer is a compact icon with the exact accessible name and profiles callback',async()=>{
 const p=props(),profiles=jest.fn();let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} onProfiles={profiles}>{null}</AgentsScreen>);});
 try{
  const control=button(tree,'Agents');expect(StyleSheet.flatten(control.props.style)).toMatchObject({width:48,height:48,minWidth:48,minHeight:48});
  expect(control.findAll(n=>n.props.children==='Agents')).toHaveLength(0);
  act(()=>control.props.onPress());expect(profiles).toHaveBeenCalledTimes(1);expect(p.onSelect).not.toHaveBeenCalled();expect(p.onOpenSession).not.toHaveBeenCalled();
 }finally{await act(async()=>tree.unmount());}
 });


test('native initial viewability starts bounded live wisps; offscreen, hidden, overlays and motion policy stop them',async()=>{
 const original=Object.getOwnPropertyDescriptor(AppState,'currentState');
 Object.defineProperty(AppState,'currentState',{configurable:true,value:'active'});
 let appChange!:(state:any)=>void;
 const events:Record<string,(value:boolean)=>void>={};
 jest.spyOn(AppState,'addEventListener').mockImplementation((_name,callback)=>{appChange=callback;return {remove:jest.fn()};});
 jest.spyOn(AccessibilityInfo,'addEventListener').mockImplementation((name,callback)=>{events[name]=callback;return {remove:jest.fn()};});
 jest.spyOn(AccessibilityInfo,'isReduceMotionEnabled').mockResolvedValue(false);
 jest.spyOn(AccessibilityInfo,'isScreenReaderEnabled').mockResolvedValue(false);
 jest.mocked(useFrameCallback).mockClear();
 const data:AgentSession[]=Array.from({length:12},(_,index)=>({conversationId:index+1,title:`Session ${index}`,status:'idle',agents:[]}));
 const render=(visible=true,selected?:any)=><AppMotionProvider active><AgentsScreen {...props()} sessions={data} visible={visible} selected={selected} onFilterChange={()=>{}} onSessionAction={async()=>{}}>{null}</AgentsScreen></AppMotionProvider>;
 const running=()=>[...new Set(jest.mocked(useFrameCallback).mock.results.map(result=>result.value))].filter(driver=>driver.active);
 let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(render());});
  const list=tree.root.findByProps({testID:'session-list'}),report=list.props.onViewableItemsChanged,config=list.props.viewabilityConfig;
  expect(config).toMatchObject({waitForInteraction:false,minimumViewTime:0,itemVisiblePercentThreshold:1});
  expect(running()).toHaveLength(0);
  const initialExtra=list.props.extraData;
  // Simulate the initial native viewport report, without a scroll or interaction.
  await act(async()=>report({viewableItems:data.map(item=>({item,isViewable:true})),changed:[]}));
  expect(list.props.extraData).not.toBe(initialExtra);expect(running()).toHaveLength(8);
  await act(async()=>report({viewableItems:data.slice(8,10).map(item=>({item,isViewable:true})),changed:[]}));
  expect(running()).toHaveLength(2);
  expect(tree.root.findByProps({testID:'agent-session-1'}).findByType(PebbleBob).props.active).toBe(false);
  await act(async()=>tree.update(render(false)));expect(running()).toHaveLength(0);
  await act(async()=>tree.update(render()));expect(running()).toHaveLength(2);
  await act(async()=>tree.update(render(true,{parentId:1,agent:{name:'Helper'},title:'Session'})));expect(running()).toHaveLength(0);
  await act(async()=>tree.update(render()));expect(running()).toHaveLength(2);
  await act(async()=>button(tree,'Session filter: Active').props.onPress());expect(running()).toHaveLength(0);
  // Changing policy also settles the retained filter exit without timers.
  await act(async()=>events.reduceMotionChanged(true));
  await act(async()=>button(tree,'Close session filters').props.onPress());expect(running()).toHaveLength(0);
  await act(async()=>events.reduceMotionChanged(false));expect(running()).toHaveLength(2);
  await act(async()=>button(tree,'Session controls for Session 8').props.onPress());expect(running()).toHaveLength(0);
  await act(async()=>button(tree,'Close session controls').props.onPress());expect(running()).toHaveLength(2);
  await act(async()=>events.screenReaderChanged(true));expect(running()).toHaveLength(0);
  expect(tree.root.findAllByProps({testID:'wisp-main'}).length).toBeGreaterThan(0);
  await act(async()=>events.screenReaderChanged(false));expect(running()).toHaveLength(2);
  await act(async()=>appChange('background'));expect(running()).toHaveLength(0);
  await act(async()=>appChange('active'));expect(running()).toHaveLength(2);
  expect(list.props.onViewableItemsChanged).toBe(report);expect(list.props.viewabilityConfig).toBe(config);
 }finally{
  if(tree)await act(async()=>tree.unmount());
  expect(running()).toHaveLength(0);
  jest.restoreAllMocks();if(original)Object.defineProperty(AppState,'currentState',original);
 }
});

test('named saved-session snapshots keep distinct variants and palettes on the actual animated renderer; Bob uses chat defaults',async()=>{
 const data:AgentSession[]=[
  {...sessions[0],status:'idle',presentation:{agentName:'Reviewer',wisp:{variant:'spark',palette:'rose'}}},
  {...sessions[1],status:'idle',presentation:{agentName:'Planner',wisp:{variant:'orbit',palette:'blue'}}},
  {conversationId:30,title:'Classic',status:'idle',agents:[],presentation:{agentName:'Writer',wisp:{variant:'classic',palette:'sand'}}},
  {conversationId:39,title:'Custom Bob',status:'idle',agents:[],presentation:{agentName:'Bob',wisp:{variant:'spark',palette:'neutral'}}},
  {conversationId:40,title:'Bob',status:'idle',agents:[],presentation:{agentName:'Bob',wisp:{variant:'classic',palette:'sage'}}},
 ];
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...props()} sessions={data}>{null}</AgentsScreen>);});
 try{
  const report=tree.root.findByProps({testID:'session-list'}).props.onViewableItemsChanged;
  await act(async()=>report({viewableItems:data.map(item=>({item,isViewable:true})),changed:[]}));
  for(const [index,family] of ['think','writing','idle','think'].entries()){
   const row=tree.root.findByProps({testID:`agent-session-${data[index].conversationId}`}),appearance=data[index].presentation!.wisp;
   expect(row.findByType(PebbleBob).props).toMatchObject({active:true,size:36,appearance});
   expect(row.findByProps({testID:'wisp-main'}).props.animatedProps.current.d).toBe(wispPath({...WISP_PRESETS[family as keyof typeof WISP_PRESETS],phase:0}));
   expect(row.findAllByType(Stop).map(stop=>stop.props.stopColor)).toEqual(Array(5).fill(AGENT_WISP_PALETTES[appearance.palette]));
  }
  const bob=tree.root.findByProps({testID:'agent-session-40'});
  expect(bob.findByType(PebbleBob).props.appearance).toBeUndefined();
  expect(bob.findAllByType(Stop).map(stop=>stop.props.stopColor)).not.toContain(AGENT_WISP_PALETTES.sage);
 }finally{await act(async()=>tree.unmount());}
});
