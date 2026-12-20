// Native wisp motion is exercised by pebble-bob/agents-screen focused tests.
jest.mock('../components/pebble-bob',()=>({PebbleBob:()=>null}));
jest.mock('react-native-svg',()=>{const React=require('react');const comp=(name:string)=>(props:any)=>React.createElement(name,props,props.children);return{__esModule:true,default:comp('Svg'),Rect:comp('Rect')};});
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {AgentProfilesScreen} from '../components/agent-profiles-screen';
import {AgentsScreen} from '../components/agents-screen';
import {ThemeContext,tokens} from '../theme-context';
jest.mock('uuid',()=>({v4:()=> '00000000-0000-4000-8000-000000000001'}));
jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
const storage:Record<string,string>={};
jest.mock('@react-native-async-storage/async-storage',()=>({getItem:jest.fn(async(key:string)=>storage[key]??null),setItem:jest.fn(async(key:string,value:string)=>{storage[key]=value;}),removeItem:jest.fn(async(key:string)=>{delete storage[key];})}));
const press=(tree:Renderer.ReactTestRenderer,label:string)=>tree.root.findAll(n=>n.props.accessibilityLabel===label&&typeof n.props.onPress==='function')[0].props.onPress();
const input=(tree:Renderer.ReactTestRenderer,label:string,value:string)=>tree.root.findAll(n=>n.props.accessibilityLabel===label&&typeof n.props.onChangeText==='function')[0].props.onChangeText(value);
const wrap=(node:React.ReactNode)=><ThemeContext.Provider value={{scheme:'dark',colors:tokens.dark.colors,shadows:tokens.dark.shadows} as any}>{node}</ThemeContext.Provider>;
test('Sessions opens the carousel create editor and Back retains its session list',async()=>{
 let tree!:Renderer.ReactTestRenderer;
 const request=jest.fn(async(_path:string,_method:string)=>({profiles:[]}));
 await act(async()=>{tree=Renderer.create(wrap(<AgentsScreen sessions={[]} onSelect={()=>{}} onOpenSession={()=>{}} onBack={()=>{}} onHistoryChange={()=>{}} status="" agentProfiles={{scopeKey:'carousel-editor',request,onStart:jest.fn(),onNewBob:jest.fn()}}>{null}</AgentsScreen>));});
 try{
  const list=tree.root.findByProps({testID:'session-list'});
  expect(tree.root.findAll(n=>n.props.accessibilityLabel==='Agents')).toHaveLength(0);
  await act(async()=>press(tree,'Create agent'));
  expect(tree.root.findAll(n=>n.props.accessibilityLabel==='Name'&&typeof n.props.onChangeText==='function').length).toBeGreaterThan(0);
  act(()=>input(tree,'Name','Unsaved draft'));
  const alert=jest.spyOn(require('react-native').Alert,'alert').mockImplementation((_title:any,_message:any,buttons:any)=>buttons[1].onPress());
  try{await act(async()=>press(tree,'Cancel'));}finally{alert.mockRestore();}
  expect(tree.root.findAllByProps({testID:'agent-profiles-screen'})).toHaveLength(0);
  expect(tree.root.findByProps({testID:'session-list'})).toBe(list);
  expect(request.mock.calls.every(call=>call.length===2&&call[0]==='agent-profiles?photos=1'&&call[1]==='GET')).toBe(true);
 }finally{await act(async()=>tree.unmount());}
});
test('create, edit and retry an uncertain start with the same request ID',async()=>{let profile:any;let starts=0;const request=jest.fn(async(path:string,method:string,body?:any)=>{if(path==='agent-profiles?photos=1'&&method==='GET')return {profiles:[]};if(path==='agent-profiles'&&method==='POST'){profile={...body,id:'agent-1',revision:1,archived:false,updatedAt:1};return {profile};}if(method==='PATCH'){profile={...profile,...body.value,revision:2};return {profile};}if(path.endsWith('/start')){if(++starts===1)throw Error('offline');return {conversationId:42};}throw Error(path);});let tree!:Renderer.ReactTestRenderer;const started=jest.fn();await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="test-workstation" request={request} onBack={()=>{}} onStart={started} onNewBob={()=>{}}/>));});act(()=>press(tree,'Create agent'));act(()=>{input(tree,'Name','Reviewer');input(tree,'Purpose','Review code');});await act(async()=>press(tree,'Save'));expect(request).toHaveBeenCalledWith('agent-profiles','POST',expect.objectContaining({name:'Reviewer',purpose:'Review code'}));act(()=>press(tree,'Edit Reviewer'));act(()=>input(tree,'Purpose','Find bugs'));await act(async()=>press(tree,'Save'));expect(request).toHaveBeenCalledWith('agent-profiles/agent-1','PATCH',expect.objectContaining({expectedRevision:1,value:expect.objectContaining({purpose:'Find bugs'})}));await act(async()=>press(tree,'Start chat with Reviewer'));await act(async()=>press(tree,'Start chat with Reviewer'));const calls=request.mock.calls.filter(c=>c[0].endsWith('/start'));expect(calls).toHaveLength(2);expect(calls[0][2].requestId).toBe(calls[1][2].requestId);expect(started).toHaveBeenCalledWith(42);await act(async()=>tree.unmount());});
test('old server shows an actionable error',async()=>{let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="old" request={async()=>{throw Object.assign(Error('Not found'),{httpStatus:404});}} onBack={()=>{}} onStart={()=>{}} onNewBob={()=>{}}/>));});expect(tree.root.findAll(n=>typeof n.props.children==='string'&&n.props.children.includes('Update Bob on this workstation')).length).toBeGreaterThan(0);await act(async()=>tree.unmount());});
test('a late start cannot navigate a departed visit and keeps its receipt',async()=>{let resolve!:(value:any)=>void;const pending=new Promise<any>(r=>{resolve=r;});const p={id:'late',revision:1,archived:false,updatedAt:1,name:'Late',purpose:'Test',instructions:'',wisp:{variant:'classic',palette:'sage'}};const request=jest.fn(async(path:string)=>path.endsWith('/start')?pending:{profiles:[p]});const started=jest.fn();let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="late-workstation" request={request} onBack={()=>{}} onStart={started} onNewBob={()=>{}}/>));});await act(async()=>{press(tree,'Start chat with Late');await Promise.resolve();});await act(async()=>tree.unmount());await act(async()=>resolve({conversationId:99}));expect(started).not.toHaveBeenCalled();expect(storage['agent-start:v1:late-workstation:late']).toBeTruthy();});
test('archive and restore use the latest profile revision',async()=>{const {Alert}=require('react-native');let p:any={id:'arch',revision:4,archived:false,updatedAt:1,name:'Archivist',purpose:'Keep records',instructions:'',wisp:{variant:'classic',palette:'sage'}};const request=jest.fn(async(path:string,method:string,body?:any)=>{if(method==='GET')return {profiles:[p]};p={...p,archived:body.archived,revision:p.revision+1};return {profile:p};});let tree!:Renderer.ReactTestRenderer;const alert=jest.spyOn(Alert,'alert').mockImplementation((_title:any,_message:any,buttons:any)=>buttons[1].onPress());await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="archive" request={request} onBack={()=>{}} onStart={()=>{}} onNewBob={()=>{}}/>));});act(()=>press(tree,'Edit Archivist'));await act(async()=>press(tree,'Archive agent'));expect(request).toHaveBeenCalledWith('agent-profiles/arch/archive','POST',{expectedRevision:4,archived:true});act(()=>press(tree,'Show archived agents'));await act(async()=>press(tree,'Restore Archivist'));expect(request).toHaveBeenCalledWith('agent-profiles/arch/archive','POST',{expectedRevision:5,archived:false});act(()=>press(tree,'Show active agents'));expect(tree.root.findAll(n=>n.props.accessibilityLabel==='Start chat with Archivist').length).toBeGreaterThan(0);alert.mockRestore();await act(async()=>tree.unmount());});
test('a list read started before a successful mutation cannot erase the result',async()=>{let resolve!:(value:any)=>void;const pending=new Promise<any>(r=>{resolve=r;});let reads=0;const request=jest.fn(async(_path:string,method:string,body?:any)=>{if(method==='GET')return ++reads===1?{profiles:[]}:pending;return {profile:{...body,id:'new',revision:1,archived:false,updatedAt:1}};});let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="stale-list" request={request} onBack={()=>{}} onStart={()=>{}} onNewBob={()=>{}}/>));});await act(async()=>{tree.root.findByType(require('react-native').RefreshControl).props.onRefresh();});act(()=>press(tree,'Create agent'));act(()=>{input(tree,'Name','New agent');input(tree,'Purpose','New purpose');});await act(async()=>press(tree,'Save'));await act(async()=>resolve({profiles:[]}));expect(tree.root.findAll(n=>n.props.accessibilityLabel==='Start chat with New agent').length).toBeGreaterThan(0);await act(async()=>tree.unmount());});
test('receipt storage failures never send an unrecorded request; failed removal reuses the successful receipt',async()=>{const store=require('@react-native-async-storage/async-storage');const p={id:'storage',revision:1,archived:false,updatedAt:1,name:'Storage',purpose:'Test',instructions:'',wisp:{variant:'classic',palette:'sage'}};const request=jest.fn(async(path:string)=>path.endsWith('/start')?{conversationId:51}:{profiles:[p]});let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="storage" request={request} onBack={()=>{}} onStart={()=>{}} onNewBob={()=>{}}/>));});store.getItem.mockRejectedValueOnce(Error('read failed'));await act(async()=>press(tree,'Start chat with Storage'));store.setItem.mockRejectedValueOnce(Error('write failed'));await act(async()=>press(tree,'Start chat with Storage'));expect(request.mock.calls.filter((c:any)=>c[0].endsWith('/start'))).toHaveLength(0);store.removeItem.mockRejectedValueOnce(Error('remove failed'));await act(async()=>press(tree,'Start chat with Storage'));await act(async()=>press(tree,'Start chat with Storage'));const calls=request.mock.calls.filter((c:any)=>c[0].endsWith('/start'));expect(calls).toHaveLength(2);expect((calls[0] as any)[2].requestId).toBe((calls[1] as any)[2].requestId);await act(async()=>tree.unmount());});
test('changing endpoint for the same workstation fences the old visit and scopes receipts',async()=>{let finish!:(value:any)=>void;const pending=new Promise<any>(r=>{finish=r;});const p={id:'endpoint-agent',revision:1,archived:false,updatedAt:1,name:'Endpoint',purpose:'Test',instructions:'',wisp:{variant:'classic',palette:'sage'}};const started=jest.fn();const oldRequest=jest.fn(async(path:string)=>path.endsWith('/start')?pending:{profiles:[p]});const newRequest=jest.fn(async(path:string)=>path.endsWith('/start')?{conversationId:73}:{profiles:[p]});let tree!:Renderer.ReactTestRenderer;const screen=(endpoint:string,request:any)=>wrap(<AgentProfilesScreen key={endpoint} scopeKey={`workstation\0${endpoint}`} request={request} onBack={()=>{}} onStart={started} onNewBob={()=>{}}/>);await act(async()=>{tree=Renderer.create(screen('https://old',oldRequest));});await act(async()=>{press(tree,'Start chat with Endpoint');await Promise.resolve();});await act(async()=>tree.update(screen('https://new',newRequest)));await act(async()=>finish({conversationId:72}));expect(started).not.toHaveBeenCalled();await act(async()=>press(tree,'Start chat with Endpoint'));expect(started).toHaveBeenCalledWith(73);expect(storage['agent-start:v1:workstation\0https://old:endpoint-agent']).toBeTruthy();expect(oldRequest).toHaveBeenCalledWith('agent-profiles/endpoint-agent/start','POST',expect.anything());expect(newRequest).toHaveBeenCalledWith('agent-profiles/endpoint-agent/start','POST',expect.anything());await act(async()=>tree.unmount());});
test('after an unknown start a receipt read failure blocks retry until the same id can be recovered',async()=>{const store=require('@react-native-async-storage/async-storage');let count=0;const p={id:'unknown',revision:1,archived:false,updatedAt:1,name:'Unknown',purpose:'Test',instructions:'',wisp:{variant:'classic',palette:'sage'}};const request=jest.fn(async(path:string)=>{if(!path.endsWith('/start'))return {profiles:[p]};if(++count===1)throw Error('lost response');return {conversationId:80};});let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="unknown-storage" request={request} onBack={()=>{}} onStart={()=>{}} onNewBob={()=>{}}/>));});await act(async()=>press(tree,'Start chat with Unknown'));store.getItem.mockRejectedValueOnce(Error('read failed'));await act(async()=>press(tree,'Start chat with Unknown'));expect(count).toBe(1);await act(async()=>press(tree,'Start chat with Unknown'));const calls=request.mock.calls.filter((c:any)=>c[0].endsWith('/start'));expect((calls[0] as any)[2].requestId).toBe((calls[1] as any)[2].requestId);await act(async()=>tree.unmount());});
test('Bob remains available on an old workstation without creating a profile',async()=>{const request=jest.fn(async()=>{throw Object.assign(Error('Not found'),{httpStatus:404});});const bob=jest.fn();let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="old-bob" request={request} onBack={()=>{}} onStart={()=>{}} onNewBob={bob}/>));});expect(tree.root.findAll(n=>n.props.children==='Default agent').length).toBeGreaterThan(0);expect(tree.root.findAll(n=>typeof n.props.children==='string'&&n.props.children.includes('No agents yet')).length).toBe(0);act(()=>press(tree,'Start chat with Bob'));expect(bob).toHaveBeenCalledTimes(1);expect(request).toHaveBeenCalledTimes(1);await act(async()=>tree.unmount());});
test('create 404 preserves the draft and warns only when the profile route is unverified',async()=>{const request=jest.fn(async(_path:string,method:string)=>{if(method==='GET')throw Error('offline');throw Object.assign(Error('Not found'),{httpStatus:404});});let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="draft" request={request} onBack={()=>{}} onStart={()=>{}} onNewBob={()=>{}}/>));});act(()=>press(tree,'Create agent'));act(()=>{input(tree,'Name','Writer');input(tree,'Purpose','Write');input(tree,'Instructions','private draft');});await act(async()=>press(tree,'Save'));expect(tree.root.findAll(n=>typeof n.props.children==='string'&&n.props.children.includes('may need a Bob update')).length).toBeGreaterThan(0);expect(tree.root.findAll(n=>n.props.accessibilityLabel==='Instructions'&&n.props.value==='private draft').length).toBeGreaterThan(0);expect(request.mock.calls.filter(c=>c[1]==='POST')).toHaveLength(1);await act(async()=>tree.unmount());});
test('a 404 on a known profile route retains the actual error',async()=>{const request=jest.fn(async(_path:string,method:string)=>{if(method==='GET')return {profiles:[]};throw Object.assign(Error('Model not found'),{httpStatus:404});});let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="known" request={request} onBack={()=>{}} onStart={()=>{}} onNewBob={()=>{}}/>));});act(()=>press(tree,'Create agent'));act(()=>{input(tree,'Name','Writer');input(tree,'Purpose','Write');});await act(async()=>press(tree,'Save'));expect(tree.root.findAll(n=>n.props.children==='Model not found').length).toBeGreaterThan(0);expect(tree.root.findAll(n=>typeof n.props.children==='string'&&n.props.children.includes('Bob update')).length).toBe(0);await act(async()=>tree.unmount());});

test('empty list offers one create action and a discoverable refresh; loading errors can retry',async()=>{let reads=0;const request=jest.fn(async()=>{if(++reads===1)throw Error('offline');return {profiles:[]};});let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="retry" request={request} onBack={()=>{}} onStart={()=>{}} onNewBob={()=>{}}/>));});await act(async()=>press(tree,'Retry loading agents'));expect(reads).toBe(2);expect(tree.root.findAll(n=>n.props.children==='No saved agents yet.').length).toBeGreaterThan(0);expect(tree.root.findAllByType(require('react-native').RefreshControl).some(n=>typeof n.props.onRefresh==='function')).toBe(true);expect(tree.root.findAllByType(require('../components/section-ui').SectionAction).filter(n=>n.props.label==='Create agent')).toHaveLength(1);await act(async()=>tree.unmount());});

test('the editor uses the host keyboard overlap once and keeps Save outside the form scroll',async()=>{
 let tree!:Renderer.ReactTestRenderer;
 const request=async()=>({profiles:[]});
 const render=(bottomInset:number)=>wrap(<AgentProfilesScreen scopeKey="keyboard" bottomInset={bottomInset} request={request} onBack={()=>{}} onStart={()=>{}} onNewBob={()=>{}}/>);
 await act(async()=>{tree=Renderer.create(render(0));});
 try{
  act(()=>press(tree,'Create agent'));
  act(()=>input(tree,'Name','Draft stays put'));
  await act(async()=>tree.update(render(260)));
  const {StyleSheet,ScrollView}=require('react-native');
  expect(StyleSheet.flatten(tree.root.findByProps({testID:'agent-profiles-screen'}).props.style).bottom).toBe(260);
  const fields=tree.root.findByType(ScrollView);
  expect(fields.findAll(n=>n.props.accessibilityLabel==='Name'&&n.props.value==='Draft stays put').length).toBeGreaterThan(0);
  expect(fields.findAll(n=>n.props.accessibilityLabel==='Save')).toHaveLength(0);
  expect(tree.root.findAll(n=>n.props.accessibilityLabel==='Save').length).toBeGreaterThan(0);
 }finally{await act(async()=>tree.unmount());}
});

test('Bob picture picker saves the chosen picture without changing profile data',async()=>{
 const {NativeModules}=require('react-native');const prior=NativeModules.BobFiles;
 const photo='data:image/png;base64,iVBORw0KGgo=';
 NativeModules.BobFiles={chooseAgentPhoto:jest.fn(async()=>photo)};
 const request=jest.fn(async(path:string,method:string)=>method==='GET'?{profiles:[],bobPhoto:{revision:2,photo:null}}:{bobPhoto:{revision:3,photo}});
 let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="bob-photo" request={request} onBack={()=>{}} onStart={()=>{}} onNewBob={()=>{}}/>));});
  act(()=>press(tree,'Edit Bob picture'));
  await act(async()=>press(tree,'Change picture'));
  await act(async()=>press(tree,'Save'));
  expect(request).toHaveBeenCalledWith('agent-profiles/bob-photo','PATCH',{expectedRevision:2,photo});
  expect(tree.root.findAll(n=>n.props.accessibilityLabel==='Start chat with Bob').length).toBeGreaterThan(0);
 }finally{if(tree)await act(async()=>tree.unmount());NativeModules.BobFiles=prior;}
});

test('Bob editor displays and saves soul.md without the picture-sizing paragraph',async()=>{
 const hash='a'.repeat(64),nextHash='b'.repeat(64);
 const request=jest.fn(async(path:string,method:string)=>method==='GET'?{profiles:[],bobPhoto:{revision:2,photo:null},bobSoul:{text:'Original soul instructions',hash,file:'soul.md'}}:{bobSoul:{text:'Updated soul instructions',hash:nextHash,file:'soul.md'}});
 let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="bob-soul" initialEditor="bob" request={request} onBack={()=>{}} onStart={()=>{}} onNewBob={()=>{}}/>));});
  const allText=tree.root.findAll(n=>typeof n.props.children==='string').map(n=>n.props.children).join(' ');
  expect(allText).not.toContain('Choose a picture up to 10 MB');
  const soulField=tree.root.findByProps({accessibilityLabel:'Instructions (soul.md)'});
  expect(soulField.props.value).toBe('Original soul instructions');
  act(()=>input(tree,'Instructions (soul.md)','Updated soul instructions'));
  await act(async()=>press(tree,'Save'));
  expect(request).toHaveBeenCalledWith('agent-profiles/bob-soul','PATCH',{expectedHash:hash,text:'Updated soul instructions'});
  expect(request).not.toHaveBeenCalledWith('agent-profiles/bob-photo',expect.anything(),expect.anything());
 }finally{if(tree)await act(async()=>tree.unmount());}
});

const routeProfile={id:'route-agent',revision:4,archived:false,updatedAt:1,name:'Route agent',purpose:'Review code',instructions:'Keep this draft',wisp:{variant:'classic',palette:'sage'},route:{provider:'openai',model:'saved-model',reasoning:'medium'}};
const routeCatalog=[{provider:'openai',modelId:'saved-model',name:'Saved model',available:true,thinkingLevels:['low','medium','high']},{provider:'other',modelId:'new-model',name:'New model',available:true,thinkingLevels:['off','high']},{provider:'locked',modelId:'locked-model',name:'Locked model',available:false,thinkingLevels:['off']}];
const control=(tree:Renderer.ReactTestRenderer,label:string)=>tree.root.findAll(n=>n.props.accessibilityLabel===label&&typeof n.props.onPress==='function')[0];
const screenText=(tree:Renderer.ReactTestRenderer)=>tree.root.findAll(n=>typeof n.props.children==='string').map(n=>n.props.children).join(' ');

test('carousel saved-editor Model and Thinking dropdowns stay in one native Modal, save the route and reset to workstation default',async()=>{
 const {AgentCarousel}=require('../components/agent-carousel');const {Modal,StyleSheet}=require('react-native');
 let persisted={...routeProfile};
 const request=jest.fn(async(path:string,method:string,body?:any)=>{if(path==='models')return routeCatalog;if(method==='PATCH'){persisted={...persisted,...body.value,revision:persisted.revision+1};return {profile:persisted};}return {profiles:[persisted]};});
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(wrap(<AgentCarousel visible scopeKey="route-carousel" request={request} onStart={()=>{}} onNewBob={()=>{}}/>));});
 try{
  await act(async()=>control(tree,'Start new session with Route agent').props.onLongPress());
  expect(tree.root.findAllByType(Modal)).toHaveLength(1);
  await act(async()=>press(tree,'Advanced'));
  expect(request).toHaveBeenCalledWith('models','GET');
  expect(screenText(tree)).toContain('Saved model (openai)');expect(screenText(tree)).toContain('Medium');
  act(()=>press(tree,'Agent model'));expect(control(tree,'Agent model').props.accessibilityState.expanded).toBe(true);
  const alert=jest.spyOn(require('react-native').Alert,'alert');
  try{act(()=>tree.root.findByType(Modal).props.onRequestClose());expect(control(tree,'Agent model').props.accessibilityState.expanded).toBe(false);expect(alert).not.toHaveBeenCalled();}finally{alert.mockRestore();}
  act(()=>press(tree,'Agent model'));
  expect(control(tree,'Saved model (openai) · saved-model').props.accessibilityState.checked).toBe(true);
  expect(control(tree,'Locked model (locked) · locked-model')).toBeUndefined();
  act(()=>input(tree,'Search agent models','other'));expect(control(tree,'Saved model (openai) · saved-model')).toBeUndefined();
  act(()=>press(tree,'New model (other) · new-model'));
  expect(screenText(tree)).toContain('Model default');
  act(()=>press(tree,'Agent thinking'));
  expect(control(tree,'Medium thinking')).toBeUndefined();
  const high=control(tree,'High thinking');expect(StyleSheet.flatten(high.props.style).minHeight).toBe(48);
  act(()=>press(tree,'High thinking'));expect(tree.root.findAllByType(Modal)).toHaveLength(1);
  await act(async()=>press(tree,'Save'));
  expect(request).toHaveBeenCalledWith('agent-profiles/route-agent','PATCH',{expectedRevision:4,value:expect.objectContaining({route:{provider:'other',model:'new-model',reasoning:'high'},instructions:'Keep this draft'})});
  await act(async()=>control(tree,'Start new session with Route agent').props.onLongPress());await act(async()=>press(tree,'Advanced'));
  act(()=>press(tree,'Use workstation default'));await act(async()=>press(tree,'Save'));
  const resets=request.mock.calls.filter(call=>call[1]==='PATCH');
  expect(resets[1]).toEqual(['agent-profiles/route-agent','PATCH',{expectedRevision:5,value:expect.objectContaining({route:undefined})}]);
  expect(JSON.stringify(resets[1][2])).not.toContain('"route"');
 }finally{await act(async()=>tree.unmount());}
});

test('catalog failure, malformed retry and unavailable saved route preserve the editor draft',async()=>{
 let reads=0;const request=jest.fn(async(path:string,method:string,body?:any)=>{if(path==='models'){if(++reads===1)throw Error('catalog offline');if(reads===2)return {models:routeCatalog};return [routeCatalog[1]];}if(method==='PATCH')return {profile:{...routeProfile,...body.value}};return {profiles:[routeProfile]};});
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="route-errors" initialEditor="route-agent" request={request} onBack={()=>{}} onStart={()=>{}} onNewBob={()=>{}}/>));});
 try{
  act(()=>input(tree,'Instructions','Draft survives catalog errors'));await act(async()=>press(tree,'Advanced'));
  expect(screenText(tree)).toContain('catalog offline');expect(control(tree,'Agent model').props.disabled).toBe(true);
  await act(async()=>press(tree,'Retry loading models'));expect(screenText(tree)).toContain('Invalid model catalog response');
  await act(async()=>press(tree,'Retry loading models'));expect(screenText(tree)).toContain('Saved model is unavailable');
  await act(async()=>press(tree,'Save'));
  expect(request).toHaveBeenLastCalledWith('agent-profiles/route-agent','PATCH',{expectedRevision:4,value:expect.objectContaining({route:routeProfile.route,instructions:'Draft survives catalog errors'})});
 }finally{await act(async()=>tree.unmount());}
});

test('loading catalog cannot mutate a reset draft and a response from a closed selector is ignored',async()=>{
 let finish!:(value:unknown)=>void;const pending=new Promise(resolve=>{finish=resolve;});
 const request=jest.fn(async(path:string,method:string,body?:any)=>path==='models'?pending:method==='PATCH'?{profile:{...routeProfile,...body.value}}:{profiles:[routeProfile]});
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="route-loading" initialEditor="route-agent" request={request} onBack={()=>{}} onStart={()=>{}} onNewBob={()=>{}}/>));});
 try{
  await act(async()=>press(tree,'Advanced'));expect(tree.root.findAllByProps({accessibilityLabel:'Loading agent models'}).length).toBeGreaterThan(0);
  expect(control(tree,'Agent model').props.disabled).toBe(true);
  act(()=>press(tree,'Use workstation default'));act(()=>press(tree,'Hide advanced'));
  await act(async()=>finish(routeCatalog));await act(async()=>press(tree,'Save'));
  expect(request).toHaveBeenLastCalledWith('agent-profiles/route-agent','PATCH',{expectedRevision:4,value:expect.objectContaining({route:undefined})});
 }finally{await act(async()=>tree.unmount());}
});


test('empty authenticated catalog offers retry and keeps workstation default explicit',async()=>{
 let reads=0;const request=jest.fn(async(path:string)=>path==='models'?(++reads===1?[]:routeCatalog):{profiles:[]});
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="route-empty" initialEditor="create" request={request} onBack={()=>{}} onStart={()=>{}} onNewBob={()=>{}}/>));});
 try{
  await act(async()=>press(tree,'Advanced'));expect(screenText(tree)).toContain('No available models');expect(control(tree,'Agent thinking').props.disabled).toBe(true);
  await act(async()=>press(tree,'Reload available models'));act(()=>press(tree,'Agent model'));
  expect(control(tree,'Workstation default').props.accessibilityState.checked).toBe(true);
  act(()=>press(tree,'Saved model (openai) · saved-model'));act(()=>press(tree,'Agent thinking'));act(()=>press(tree,'High thinking'));
  act(()=>press(tree,'Agent thinking'));act(()=>press(tree,'Model default'));expect(screenText(tree)).toContain('Model default');
  act(()=>press(tree,'Agent model'));act(()=>press(tree,'Workstation default'));expect(control(tree,'Agent thinking').props.disabled).toBe(true);
 }finally{await act(async()=>tree.unmount());}
});

test('creating and editing an agent with a pixel mascot supports preview states, shuffle and saving mascot payload',async()=>{
 let savedProfile:any;
 const request=jest.fn(async(path:string,method:string,body?:any)=>{
  if(path==='agent-profiles?photos=1'&&method==='GET')return {profiles:savedProfile?[savedProfile]:[]};
  if(path==='agent-profiles'&&method==='POST'){savedProfile={...body,id:'mascot-1',revision:1,archived:false,updatedAt:1};return {profile:savedProfile};}
  if(path==='agent-profiles/mascot-1'&&method==='PATCH'){savedProfile={...savedProfile,...body.value,revision:2};return {profile:savedProfile};}
  throw Error(`${method} ${path}`);
 });
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="mascot-agent" request={request} onBack={()=>{}} onStart={()=>{}} onNewBob={()=>{}}/>));});
 try{
  act(()=>press(tree,'Create agent'));
  act(()=>{input(tree,'Name','Pixel Pal');input(tree,'Purpose','Help with pixel art');});
  act(()=>press(tree,'Pixel mascot'));
  expect(tree.root.findByProps({testID:'mascot-customizer'})).toBeDefined();
  // Switch preview state
  act(()=>press(tree,'Preview state: Working'));
  expect(control(tree,'Preview state: Working').props.accessibilityState.selected).toBe(true);
  // Shuffle
  act(()=>press(tree,'Shuffle mascot'));
  // Pick explicit attributes
  act(()=>press(tree,'Character: Bot'));
  act(()=>press(tree,'Eyes: Visor'));
  act(()=>press(tree,'Accessory: Crown'));
  act(()=>press(tree,'Palette: Cobalt'));
  await act(async()=>press(tree,'Save'));
  expect(request).toHaveBeenCalledWith('agent-profiles','POST',expect.objectContaining({
   name:'Pixel Pal',
   purpose:'Help with pixel art',
   photo:null,
   mascot:{body:'bot',eyes:'visor',hat:'crown',palette:'cobalt'},
  }));
  // Edit saved agent mascot
  act(()=>press(tree,'Edit Pixel Pal'));
  expect(tree.root.findByProps({testID:'mascot-customizer'})).toBeDefined();
  act(()=>press(tree,'Character: Owl'));
  act(()=>press(tree,'Palette: Ink'));
  await act(async()=>press(tree,'Save'));
  expect(request).toHaveBeenCalledWith('agent-profiles/mascot-1','PATCH',{
   expectedRevision:1,
   value:expect.objectContaining({
    photo:null,
    mascot:{body:'owl',eyes:'visor',hat:'crown',palette:'ink'},
   }),
  });
 }finally{await act(async()=>tree.unmount());}
});

test('Bob editor saves a custom pixel mascot via bob-photo PATCH',async()=>{
 const request=jest.fn(async(path:string,method:string,body?:any)=>{
  if(method==='GET')return {profiles:[],bobPhoto:{revision:5,photo:null,mascot:null}};
  if(path==='agent-profiles/bob-photo'&&method==='PATCH')return {bobPhoto:{revision:6,photo:body.photo,mascot:body.mascot}};
  throw Error(`${method} ${path}`);
 });
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(wrap(<AgentProfilesScreen scopeKey="bob-mascot" request={request} onBack={()=>{}} onStart={()=>{}} onNewBob={()=>{}}/>));});
 try{
  act(()=>press(tree,'Edit Bob picture'));
  act(()=>press(tree,'Pixel mascot'));
  act(()=>press(tree,'Character: Ghost'));
  act(()=>press(tree,'Eyes: Glasses'));
  act(()=>press(tree,'Accessory: Wizard'));
  act(()=>press(tree,'Palette: Plum'));
  await act(async()=>press(tree,'Save'));
  expect(request).toHaveBeenCalledWith('agent-profiles/bob-photo','PATCH',{
   expectedRevision:5,
   photo:null,
   mascot:{body:'ghost',eyes:'glasses',hat:'wizard',palette:'plum'},
  });
 }finally{await act(async()=>tree.unmount());}
});
