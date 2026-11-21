import {menuThemes} from '../menu-theme';
import {PageSearch} from '../components/page-search';
jest.mock('@react-native-async-storage/async-storage',()=>({getItem:jest.fn(async()=>null),setItem:jest.fn(async()=>{}),removeItem:jest.fn(async()=>{})}));
jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {View,StyleSheet,Modal} from 'react-native';
import {AgentsScreen} from '../components/agents-screen';
import {AgentWisp} from '../components/agent-wisp';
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
 expect(text(tree)).not.toMatch(/\d+ helpers?/);
};
const branch=(tree:Renderer.ReactTestRenderer,parent:number,child:number,last:boolean)=>{
 const row=tree.root.findByProps({testID:`agent-row-${parent}-${child}`}),connector=row.findByProps({testID:'agent-tree-connector'});
 expect(connector.props).toMatchObject({pointerEvents:'none',accessibilityElementsHidden:true,importantForAccessibility:'no-hide-descendants'});
 expect(StyleSheet.flatten(connector.props.style)).toMatchObject({position:'absolute',top:0,bottom:0,left:0,right:0});
 expect(StyleSheet.flatten(row.findByProps({testID:'agent-tree-stem'}).props.style)).toMatchObject({left:22,top:0,bottom:last?'50%':0,width:1});
 expect(StyleSheet.flatten(row.findByProps({testID:'agent-tree-arm'}).props.style)).toMatchObject({left:22,top:'50%',height:1});
 return row;
};
test('small conversation trees show every loaded helper, including completed helpers under their own parent',async()=>{
 const p=props();let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p}>{null}</AgentsScreen>);});
 try{
  expect(tree.root.findByProps({testID:'sessions-heading'}).findAll(n=>n.props.children==='Sessions')).not.toHaveLength(0);
  expect(StyleSheet.flatten(tree.root.findByProps({testID:'sessions-heading'}).props.style).paddingTop).toBe(28);
  expect(text(tree)).not.toContain('Work PC');expect(text(tree)).not.toContain('No working helpers');
  const list=tree.root.findByProps({testID:'agent-session-tree'});
  expect(list.props.data.map((row:any)=>list.props.keyExtractor(row))).toEqual(['session:7','agent:7:8','agent:7:9','session:20','agent:20:21']);
  expect(list.props.data.filter((row:any)=>row.kind==='session').map((row:any)=>row.first)).toEqual([true,false]);
  noHelperToggles(tree);branch(tree,7,8,false);branch(tree,7,9,true);branch(tree,20,21,true);
  const workers=tree.root.findAll(n=>n.props.accessibilityLabel==='View agent Worker'&&typeof n.props.onPress==='function');expect(workers).toHaveLength(2);
  act(()=>workers[0].props.onPress());expect(p.onSelect).toHaveBeenLastCalledWith(7,8);
  act(()=>workers[1].props.onPress());expect(p.onSelect).toHaveBeenLastCalledWith(20,21);
  expect(workers[1].props.accessibilityHint).toContain('Under Research trip, session 20.');
  act(()=>button(tree,'View agent Reviewer').props.onPress());expect(p.onSelect).toHaveBeenLastCalledWith(7,9);
  act(()=>button(tree,'Open Bob session Build the app').props.onPress());expect(p.onOpenSession).toHaveBeenCalledWith(7);
  expect(StyleSheet.flatten(workers[0].props.style).minHeight).toBeGreaterThanOrEqual(48);
  const title=button(tree,'Open Bob session Build the app').findAll(n=>n.props.children==='Build the app')[0];expect(StyleSheet.flatten(title.props.style)).toMatchObject({fontSize:16,lineHeight:23,fontWeight:'600'});
 }finally{await act(async()=>tree.unmount());}
});
test('search keeps only matching branches, recalculates endpoints and shows no chevron for small groups',async()=>{
 const p=props();let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p}>{null}</AgentsScreen>);});
 try{
  const search=tree.root.findByProps({accessibilityLabel:'Search agents and sessions'}),list=tree.root.findByProps({testID:'agent-session-tree'});
  const keys=()=>list.props.data.map((row:any)=>list.props.keyExtractor(row));
  for(const history of [false,true]){
   await act(async()=>tree.update(<AgentsScreen {...p} history={history}>{null}</AgentsScreen>));
   act(()=>search.props.onChangeText('  wOrKeR  '));expect(keys()).toEqual(['session:7','agent:7:8','session:20','agent:20:21']);
   branch(tree,7,8,true);branch(tree,20,21,true);expect(button(tree,'View agent Reviewer')).toBeUndefined();noHelperToggles(tree);
   act(()=>search.props.onChangeText('Reviewer'));expect(keys()).toEqual(['session:7','agent:7:9']);branch(tree,7,9,true);
   expect(button(tree,'Open Bob session Research trip')).toBeUndefined();noHelperToggles(tree);
   act(()=>search.props.onChangeText('Build the app'));expect(keys()).toEqual(['session:7','agent:7:8','agent:7:9']);branch(tree,7,8,false);branch(tree,7,9,true);
   act(()=>search.props.onChangeText('20'));expect(keys()).toEqual(['session:20','agent:20:21']);branch(tree,20,21,true);
   act(()=>search.props.onChangeText('missing helper'));expect(keys()).toEqual([]);expect(text(tree)).toContain('No matching conversations');
   act(()=>search.props.onChangeText(''));expect(keys()).toHaveLength(5);noHelperToggles(tree);
   expect(tree.root.findByProps({accessibilityLabel:'Search agents and sessions'})).toBe(search);expect(tree.root.findByProps({testID:'agent-session-tree'})).toBe(list);
  }
  expect(p.onHistoryChange).not.toHaveBeenCalled();expect(p.onSelect).not.toHaveBeenCalled();expect(p.onOpenSession).not.toHaveBeenCalled();
 }finally{await act(async()=>tree.unmount());}
});
test('opened helper retains list and transcript identity with an in-flow Back bar',async()=>{
 const p=props(),selected={parentId:7,agent:sessions[0].agents[0],title:sessions[0].title};let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} selected={selected}><View testID="retained-agent-transcript"/></AgentsScreen>);});
 const transcript=tree.root.findByProps({testID:'retained-agent-transcript'}),list=tree.root.findByProps({testID:'agent-session-tree'});
 expect(text(tree)).toContain('View only');act(()=>button(tree,'Back to agent list').props.onPress());expect(p.onBack).toHaveBeenCalled();
 await act(async()=>tree.update(<AgentsScreen {...p} selected={selected} visible={false}><View testID="retained-agent-transcript"/></AgentsScreen>));
 expect(tree.root.findByProps({testID:'agents-screen'}).props.pointerEvents).toBe('none');expect(tree.root.findByProps({testID:'retained-agent-transcript'})).toBe(transcript);expect(tree.root.findByProps({testID:'agent-session-tree'})).toBe(list);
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
 expect(footer.findAllByProps({accessibilityLabel:'Search agents and sessions'})).toHaveLength(0);
 expect(tree.root.findByProps({testID:'sessions-search-and-filters'}).findByProps({accessibilityLabel:'Search agents and sessions'})).toBeDefined();
 expect(StyleSheet.flatten(tree.root.findByProps({testID:'sessions-bottom-bar'}).props.style)).toMatchObject({flexShrink:0});
 expect(StyleSheet.flatten(footer.findByProps({testID:'section-footer'}).props.style).backgroundColor).not.toBe('transparent');
 expect(StyleSheet.flatten(footer.findByProps({testID:'section-footer'}).props.style).borderTopWidth).toBe(0);
 const fades=tree.root.findByProps({testID:'sessions-scroll-region'}).findAllByType(EdgeFade);expect(fades.map(node=>[node.props.edge,node.props.height])).toEqual([['top',16],['bottom',24]]);
 expect(tree.root.findAllByProps({testID:'section-footer-overlay'})).toHaveLength(0);expect(button(tree,'New session')).toBeDefined();expect(button(tree,'Agent history')).toBeUndefined();
 expect(StyleSheet.flatten(tree.root.findByProps({testID:'agent-session-tree'}).props.contentContainerStyle).paddingBottom).toBe(24);
 await act(async()=>tree.unmount());
});
test('large branches give each helper an independently virtualized row with stable parent-scoped identity',async()=>{
 const p=props(),many:AgentSession={...sessions[0],agents:Array.from({length:1000},(_,index)=>({name:'Helper '+index,conversationId:index+100,status:'idle'}))};let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...p} sessions={[many]}>{null}</AgentsScreen>);});
 const list=tree.root.findByProps({testID:'agent-session-tree'});
 expect(list.props.data).toHaveLength(5);
 expect(list.props.data[4].last).toBe(true);
 act(()=>button(tree,'Show 996 more helpers for Build the app').props.onPress());
 expect(list.props.data).toHaveLength(1001);
 expect(list.props.data[0].kind).toBe('session');expect(list.props.data[1].kind).toBe('agent');
 expect(list.props.keyExtractor(list.props.data[1])).toBe('agent:7:100');
 expect(list.props.data[1].last).toBe(false);expect(list.props.data[1000].last).toBe(true);
 expect(new Set(list.props.data.map((row:any)=>list.props.keyExtractor(row))).size).toBe(1001);
 expect(list.props.getItemLayout).toBeUndefined();
 const rendered=tree.root.findAll(node=>typeof node.props.testID==='string'&&node.props.testID.startsWith('agent-row-'));
 expect(rendered.length).toBeGreaterThan(0);expect(rendered.length).toBeLessThan(1000);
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
 expect(tree.root.findByProps({testID:'agent-session-tree'}).props.data[0].session.conversationId).toBe(20);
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
 expect(tree.root.findByProps({testID:'agent-session-tree'}).props.data).toHaveLength(1);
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
 const search=tree.root.findByProps({accessibilityLabel:'Search agents and sessions'}),list=tree.root.findByProps({testID:'agent-session-tree'});
 act(()=>search.props.onChangeText('preserved query'));
 await act(async()=>tree.update(<AgentsScreen {...p} filter="trash" bottomInset={280} sessions={[]} error="Offline" onRetry={jest.fn()}>{null}</AgentsScreen>));
 expect(tree.root.findByProps({accessibilityLabel:'Search agents and sessions'})).toBe(search);expect(search.props.value).toBe('preserved query');expect(tree.root.findByProps({testID:'agent-session-tree'})).toBe(list);
 expect(StyleSheet.flatten(tree.root.findByProps({testID:'agents-screen'}).props.style).bottom).toBe(280);
 expect(text(tree)).toContain('Sessions could not be loaded');expect(text(tree)).not.toContain('Trash is empty');
 await act(async()=>tree.unmount());
});

test('one filter selector replaces permanent filter tabs and preserves the list through radio choices',async()=>{
 const p=props(),change=jest.fn();let tree!:Renderer.ReactTestRenderer;
 const render=(filter:'all'|'archived'|'trash')=><AgentsScreen {...p} filter={filter} onFilterChange={change} onNew={()=>{}} onSchedules={()=>{}}>{null}</AgentsScreen>;
 await act(async()=>{tree=Renderer.create(render('all'));});
 try{
  const list=tree.root.findByProps({testID:'agent-session-tree'}),field=tree.root.findByProps({accessibilityLabel:'Search agents and sessions'}),footer=tree.root.findByProps({testID:'sessions-bottom-bar'}),header=tree.root.findByProps({testID:'sessions-search-and-filters'});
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
   expect(tree.root.findByProps({testID:'agent-session-tree'})===list).toBe(true);expect(tree.root.findByProps({accessibilityLabel:'Search agents and sessions'})===field).toBe(true);
  }
  expect(StyleSheet.flatten(footer.props.style).position).toBeUndefined();
 }finally{await act(async()=>tree.unmount());}
});

test('filter cancellation, native Back and hiding the page never change membership or remount the list',async()=>{
 const p=props(),change=jest.fn();let tree!:Renderer.ReactTestRenderer;
 const render=(visible=true)=><AgentsScreen {...p} visible={visible} filter="archived" onFilterChange={change} onNew={()=>{}} onSchedules={()=>{}}>{null}</AgentsScreen>;
 await act(async()=>{tree=Renderer.create(render());});
 try{
  const list=tree.root.findByProps({testID:'agent-session-tree'}),field=tree.root.findByProps({accessibilityLabel:'Search agents and sessions'});
  act(()=>field.props.onChangeText('kept query'));
  for(const dismiss of ['Close session filters','Dismiss session filters','native Back']){
   act(()=>button(tree,'Session filter: Archived').props.onPress());expect(button(tree,'Archived').props.accessibilityState.checked).toBe(true);
   if(dismiss==='native Back')act(()=>tree.root.findByType(Modal).props.onRequestClose());else act(()=>button(tree,dismiss).props.onPress());
   expect(tree.root.findAllByType(Modal)).toHaveLength(0);expect(change).not.toHaveBeenCalled();
   expect(tree.root.findByProps({testID:'agent-session-tree'})===list).toBe(true);expect(field.props.value).toBe('kept query');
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

test('helper rows retain parent-scoped identities and selection through fresh overview/status updates and visibility cycles',async()=>{
 const p=props();let tree!:Renderer.ReactTestRenderer;
 const selected={parentId:20,agent:sessions[1].agents[0],title:sessions[1].title};
 const render=(rows:AgentSession[],visible=true)=><AgentsScreen {...p} sessions={rows} visible={visible} selected={selected}><View testID="stable-child-transcript"/></AgentsScreen>;
 await act(async()=>{tree=Renderer.create(render(sessions));});
 try{
  const list=tree.root.findByProps({testID:'agent-session-tree'}),search=tree.root.findByProps({accessibilityLabel:'Search agents and sessions'}),transcript=tree.root.findByProps({testID:'stable-child-transcript'});
  const children=sessions.flatMap(session=>session.agents.map(agent=>({id:`agent-row-${session.conversationId}-${agent.conversationId}`,node:tree.root.findByProps({testID:`agent-row-${session.conversationId}-${agent.conversationId}`})})));
  const rows=sessions.map(session=>({...session,status:'idle' as const,agents:session.agents.map(agent=>({...agent,status:'idle' as const}))})).reverse();
  for(const visible of [true,false,true]){
   await act(async()=>tree.update(render(rows,visible)));
   expect(tree.root.findByProps({testID:'agent-session-tree'})).toBe(list);expect(tree.root.findByProps({accessibilityLabel:'Search agents and sessions'})).toBe(search);expect(tree.root.findByProps({testID:'stable-child-transcript'})).toBe(transcript);
   for(const {id,node} of children)expect(tree.root.findByProps({testID:id})).toBe(node);
   expect(tree.root.findByProps({testID:'agent-row-20-21'}).findAll(node=>node.props.accessibilityLabel==='View agent Worker'&&typeof node.props.onPress==='function')[0].props.accessibilityState.selected).toBe(true);
   expect(tree.root.findByProps({testID:'agent-row-7-8'}).findAll(node=>node.props.accessibilityLabel==='View agent Worker'&&typeof node.props.onPress==='function')[0].props.accessibilityState.selected).toBe(false);
   noHelperToggles(tree);
  }
 }finally{await act(async()=>tree.unmount());}
});

test.each(['light','dark'] as const)('inbox rows retain selection, meaningful state and accessible identity in %s mode',async(scheme)=>{
 const p=props();let tree!:Renderer.ReactTestRenderer;
 const rows:AgentSession[]=[{...sessions[0],presentation:{agentName:'Bob',wisp:{variant:'classic',palette:'sage'},preview:'A long preview that should occupy its own lane',updatedAt:Date.now()}},sessions[1]];
 await act(async()=>{tree=Renderer.create(<ThemeContext.Provider value={tokens[scheme]}><AgentsScreen {...p} sessions={rows} currentSessionId={7} onSessionAction={async()=>{}}>{null}</AgentsScreen></ThemeContext.Provider>);});
 try{
  const open=button(tree,'Open Bob session Build the app'),idle=button(tree,'Open Bob session Research trip');
  expect(open.props.accessibilityHint).toContain('Session 7.');expect(idle.props.accessibilityHint).toContain('Idle');
  expect(text(tree)).not.toMatch(/#7|#20|Idle/);expect(text(tree)).toContain('Running');expect(text(tree)).toContain('Stopping');
  expect(open.findByProps({testID:'session-preview-7'}).props.numberOfLines).toBe(1);
  expect(open.findAll(n=>n.props.children==='Build the app')[0].props.numberOfLines).toBe(2);
  expect(StyleSheet.flatten(tree.root.findByProps({testID:'session-avatar-7'}).props.style)).toMatchObject({width:44,height:44,overflow:'hidden',borderColor:menuThemes[scheme].colors.accent});
  expect(StyleSheet.flatten(button(tree,'View agent Worker').props.style).minHeight).toBeGreaterThanOrEqual(48);
  branch(tree,7,8,false);branch(tree,7,9,true);
 }finally{await act(async()=>tree.unmount());}
});

test('only long branches get a fourth-row chevron; expands, collapses and searches independently by parent',async()=>{
 const make=(session:AgentSession,count:number)=>({...session,agents:Array.from({length:count},(_,i)=>({name:`${session.conversationId} ${i===count-1?'Needle':'Helper'} ${i}`,conversationId:50+i,status:'idle' as const}))});
 const data=[make(sessions[0],6),make(sessions[1],5),make({...sessions[1],conversationId:35,title:'Exactly four'},4)];
 const p=props();let tree!:Renderer.ReactTestRenderer;
 const render=(scopeKey:string)=><AgentsScreen {...p} scopeKey={scopeKey} sessions={data}>{null}</AgentsScreen>;
 await act(async()=>{tree=Renderer.create(render('a'));});
 try{
  const rows=()=>tree.root.findByProps({testID:'agent-session-tree'}).props.data as {agent?:{conversationId:number};session:AgentSession;last?:boolean}[];
  const children=(parent:number)=>rows().filter(row=>row.agent&&row.session.conversationId===parent).map(row=>row.agent!.conversationId);
  expect(children(7)).toEqual([50,51,52,53]);expect(children(20)).toHaveLength(4);expect(children(35)).toHaveLength(4);
  const fourth=branch(tree,7,53,true);
  const expand=button(tree,'Show 2 more helpers for Build the app');
  expect(fourth.findAll(n=>n===expand)).toHaveLength(1);
  expect(expand.props.accessibilityState.expanded).toBe(false);
  expect(StyleSheet.flatten(expand.props.style).minHeight).toBeGreaterThanOrEqual(48);
  expect(fourth.findAll(n=>n.props.accessibilityLabel==='View agent 7 Helper 3')[0]!.findAll(n=>n===expand)).toHaveLength(0);
  expect(button(tree,'Show 1 more helper for Research trip')).toBeDefined();
  expect(tree.root.findAll(n=>String(n.props.accessibilityLabel).includes('more helpers for Exactly four'))).toHaveLength(0);
  act(()=>expand.props.onPress());
  expect(children(7)).toEqual([50,51,52,53,54,55]);expect(children(20)).toHaveLength(4);
  branch(tree,7,53,false);
  const collapse=button(tree,'Show fewer helpers for Build the app');
  expect(collapse.props.accessibilityState.expanded).toBe(true);expect(p.onSelect).not.toHaveBeenCalled();
  act(()=>collapse.props.onPress());expect(children(7)).toHaveLength(4);
  const search=tree.root.findByProps({accessibilityLabel:'Search agents and sessions'});
  act(()=>search.props.onChangeText('7 needle'));
  expect(children(7)).toEqual([55]);branch(tree,7,55,true);
  act(()=>button(tree,'View agent 7 Needle 5').props.onPress());expect(p.onSelect).toHaveBeenCalledWith(7,55);
  act(()=>search.props.onChangeText(''));act(()=>button(tree,'Show 2 more helpers for Build the app').props.onPress());
  await act(async()=>tree.update(render('b')));expect(children(7)).toHaveLength(4);
 }finally{await act(async()=>tree.unmount());}
});

test('session rows render server presentation and leave legacy dates and previews absent',async()=>{
 const data:AgentSession[]=[{...sessions[0],presentation:{agentName:'Reviewer',wisp:{variant:'spark',palette:'rose'},updatedAt:Date.now()-86400000,preview:'Found a problem'}},sessions[1]];let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgentsScreen {...props()} sessions={data}>{null}</AgentsScreen>);});
 const rich=tree.root.findByProps({testID:'agent-session-7'}),legacy=tree.root.findByProps({testID:'agent-session-20'});
 expect(rich.findByType(AgentWisp).props.value).toEqual(data[0].presentation!.wisp);expect(rich.findByProps({testID:'session-preview-7'}).props.children).toBe('Found a problem');expect(rich.findByProps({testID:'session-date-7'}).props.children).toBe('Yesterday');expect(button(tree,'Open Reviewer session Build the app')).toBeDefined();
 expect(legacy.findByType(AgentWisp).props.value).toBeUndefined();expect(legacy.findAllByProps({testID:'session-date-20'})).toHaveLength(0);expect(legacy.findAllByProps({testID:'session-preview-20'})).toHaveLength(0);expect(button(tree,'Open Bob session Research trip')).toBeDefined();await act(async()=>tree.unmount());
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
