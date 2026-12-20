jest.mock('react-native-reanimated',()=>({__esModule:true,default:{View:require('react-native').View,createAnimatedComponent:(component:any)=>component},LinearTransition:{duration:(duration:number)=>({reduceMotion:(reduceMotion:string)=>({duration,reduceMotion})})},ReduceMotion:{System:'system'},cancelAnimation:jest.fn(),useSharedValue:(value:any)=>require('react').useRef({value}).current,useDerivedValue:(fn:any)=>({get value(){return fn();}}),useFrameCallback:()=>require('react').useRef({setActive:jest.fn()}).current,useAnimatedProps:(fn:any)=>fn(),useAnimatedRef:()=>{const ref=require('react').useRef(null);return require('react').useMemo(()=>{const callback:any=(value:any)=>{ref.current=value;};Object.defineProperty(callback,'current',{get:()=>ref.current});return callback;},[]);},measure:()=>null,useAnimatedStyle:(read:any)=>new Proxy({},{get:(_target,key)=>read()[key],ownKeys:()=>Reflect.ownKeys(read()),getOwnPropertyDescriptor:()=>({enumerable:true,configurable:true})}),withSpring:(value:any)=>value,withTiming:(value:any)=>value,Easing:{out:(value:any)=>value,cubic:jest.fn()}}));
jest.mock('react-native-get-random-values',()=>({}));
jest.mock('react-native/Libraries/AppState/AppState',()=>({__esModule:true,default:{currentState:'active',addEventListener:jest.fn(()=>({remove:jest.fn()}))}}));
jest.mock('../global.css',()=>({}));
jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-svg',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
let mockSseListeners:Record<string,(event:any)=>void>={};
jest.mock('react-native-sse',()=>jest.fn(()=>({
 addEventListener:jest.fn((name:string,cb:(event:any)=>void)=>{mockSseListeners[name]=cb;}),
 close:jest.fn(),
 open:jest.fn(),
})));
jest.mock('uuid',()=>({v4:()=>'5aaee20e-e260-4403-80da-b97ce80664a1'}));
jest.mock('../components/ui/button',()=>({Button:require('react-native').Pressable}));
jest.mock('../components/ui/text',()=>({Text:require('react-native').Text,TextClassContext:require('react').createContext(undefined)}));
jest.mock('react-native-safe-area-context',()=>({SafeAreaProvider:require('react-native').View,SafeAreaView:require('react-native').View,useSafeAreaInsets:jest.fn(()=>({top:0,bottom:0,left:0,right:0}))}));
jest.mock('react-native-keychain',()=>({getGenericPassword:jest.fn(async()=>false)}));
jest.mock('@react-native-async-storage/async-storage',()=>{const values=new Map();return{getItem:jest.fn(async(key:string)=>values.get(key)??null),setItem:jest.fn(async(key:string,value:string)=>{values.set(key,value);}),removeItem:jest.fn(async(key:string)=>{values.delete(key);}),getMany:jest.fn(async(keys:string[])=>Object.fromEntries(keys.map(key=>[key,values.get(key)??null]))),setMany:jest.fn(async(items:Record<string,string>)=>{for(const [key,value] of Object.entries(items))values.set(key,value);}),removeMany:jest.fn(async(keys:string[])=>{for(const key of keys)values.delete(key);}),getAllKeys:jest.fn(async()=>Array.from(values.keys())),clear:jest.fn(async()=>values.clear())};});

import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {FlatList,NativeModules,StyleSheet,Text,View} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import {MAX_EXTRACTED_TEXT_CHARS,searchLoadedMessages,resolveMessageSearchMatchIndex} from '../message-search';
import {MessageSearchSheet} from '../components/message-search-sheet';
import {buildWorkQueueSnapshot} from '../work-status';
import {WorkQueueSheet} from '../components/work-queue-sheet';
import {AgentsScreen} from '../components/agents-screen';
import {composerActivity} from '../composer-activity';
import {ThemeContext,tokens} from '../theme-context';
import type {ImageAttachmentRow} from '../image-attachment-rows';
import type {OutgoingMessage} from '../message-outbox';
import {Message} from '../../../src/contracts';
import App from '../App';

const activeRoot=(tree:Renderer.ReactTestRenderer)=>tree.root.findAll(node=>node.type===View&&typeof node.props.testID==='string'&&node.props.testID.startsWith('session-host:')&&node.props.pointerEvents==='auto')[0]??tree.root;
const button=(root:Renderer.ReactTestInstance,label:string)=>root.findAll(node=>node.props?.accessibilityLabel===label&&typeof node.props?.onPress==='function')[0];
const allText=(root:Renderer.ReactTestInstance)=>root.findAllByType(Text).map(node=>React.Children.toArray(node.props.children).filter(child=>typeof child==='string'||typeof child==='number').join('')).join(' ');

const sampleEntries=[
 {id:30,kind:'pi.assistant',model:[{role:'assistant',timestamp:1700000300000,content:[{type:'thinking',thinking:'internal secret reasoning'},{type:'toolCall',name:'bash',arguments:{cmd:'ls'}},{type:'text',text:'The deployment checklist is ready in docs.'}]}]},
 {id:20,kind:'bob.user',data:{text:'Please check the deployment checklist before Friday'}},
 {id:15,kind:'bob.surface',inlineSurfaceId:'surf-1'},
 {id:10,kind:'pi.assistant',model:[{role:'toolResult',toolCallId:'t1',content:'raw tool output'},{role:'assistant',timestamp:1700000100000,content:[{type:'text',text:'Earlier note about database migration.'}]}]},
] as unknown as ImageAttachmentRow[];

const makeOutgoing=({id,scope,text,mode='steer',...rest}:Partial<OutgoingMessage>&{id:string;scope:string;text:string;mode?:'steer'|'followUp'}):OutgoingMessage=>({
 backend:{backendId:'b1',endpoint:'https://b1.ts.net',name:'Work PC'},
 chat:7,
 localId:-100,
 files:[],
 message:Message.parse({requestId:id,text,mode,allowSubagents:true}),
 ...rest,
 id,
 scope,
});

beforeEach(async()=>{await AsyncStorage.clear();mockSseListeners={};});
afterEach(()=>jest.restoreAllMocks());

test('searchLoadedMessages extracts only displayable user/assistant text and reports honest counts',()=>{
 const empty=searchLoadedMessages(sampleEntries,'');
 expect(empty.searchedCount).toBe(3);
 expect(empty.matches).toEqual([]);

 const found=searchLoadedMessages(sampleEntries,'deployment checklist');
 expect(found.searchedCount).toBe(3);
 expect(found.matches.map(m=>({entryId:m.entryId,index:m.index,role:m.role}))).toEqual([
  {entryId:30,index:0,role:'assistant'},
  {entryId:20,index:1,role:'user'},
 ]);
 expect(found.matches[0].excerpt).toContain('deployment checklist');

 // Thinking blocks and tool outputs are not matched.
 expect(searchLoadedMessages(sampleEntries,'internal secret reasoning').matches).toEqual([]);
 expect(searchLoadedMessages(sampleEntries,'raw tool output').matches).toEqual([]);

 // Truncation is reported honestly when limit is exceeded.
 const capped=searchLoadedMessages(sampleEntries,'deployment',{limit:1});
 expect(capped.matches).toHaveLength(1);
 expect(capped.truncated).toBe(true);

 // Identity re-resolution tracks moved entries even when indices shift.
 const moved=[{id:40,kind:'bob.user',data:{text:'Newest entry'}},...sampleEntries] as unknown as ImageAttachmentRow[];
 expect(resolveMessageSearchMatchIndex(moved,found.matches[1])).toBe(2);

 // Long-text guard reports affected message count honestly.
 const longEntry=[{id:50,kind:'bob.user',data:{text:`${'a'.repeat(MAX_EXTRACTED_TEXT_CHARS+10)} hidden-tail`}}] as unknown as ImageAttachmentRow[];
 const longSearch=searchLoadedMessages(longEntry,'hidden-tail');
 expect(longSearch.matches).toEqual([]);
 expect(longSearch.longMessagesTruncated).toBe(1);
});

test.each(['light','dark'] as const)('%s MessageSearchSheet shows honest coverage, clears on scope change, and jumps to match',async scheme=>{
 const onLoadOlder=jest.fn(),onJump=jest.fn(),onClose=jest.fn();
 let tree!:Renderer.ReactTestRenderer;
 const render=(scope:string,hasOlder:boolean)=>(
  <ThemeContext.Provider value={tokens[scheme]}>
   <MessageSearchSheet open scope={scope} conversationTitle="Release chat" entries={sampleEntries} hasOlder={hasOlder} loadingOlder={false} onLoadOlder={onLoadOlder} onJump={onJump} onClose={onClose}/>
  </ThemeContext.Provider>
 );
 await act(async()=>{tree=Renderer.create(render('b1:7',true));});
 try{
  expect(allText(tree.root)).toContain('Searching 3 loaded messages in Release chat · Older messages not loaded');
  const field=tree.root.findByProps({accessibilityLabel:'Search loaded messages'});
  act(()=>field.props.onChangeText('migration'));
  const matchRow=tree.root.findByProps({testID:'message-search-match-10'});
  expect(StyleSheet.flatten(matchRow.props.style).minHeight).toBeGreaterThanOrEqual(48);
  expect(allText(matchRow)).toContain('database migration');

  act(()=>button(tree.root,'Load older messages').props.onPress());
  expect(onLoadOlder).toHaveBeenCalledTimes(1);

  act(()=>matchRow.props.onPress());
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onJump).toHaveBeenCalledWith(expect.objectContaining({entryId:10,index:3,role:'assistant'}));

  // Switching scope clears query immediately so stale results cannot leak.
  await act(async()=>tree.update(render('b2:9',false)));
  expect(tree.root.findByProps({accessibilityLabel:'Search loaded messages'}).props.value).toBe('');
  expect(allText(tree.root)).not.toContain('Older messages not loaded');
  expect(button(tree.root,'Load older messages')).toBeUndefined();
 }finally{await act(async()=>tree.unmount());}
});

test('workstation follow-ups require explicit load and cancellation confirmation, and reject mismatched receipts',async()=>{
 const id='11111111-1111-4111-8111-111111111111';
 const list={backendId:'b1',conversationId:7,items:[{requestId:id,text:'Waiting for the current turn'}],truncated:false};
 const request=jest.fn().mockResolvedValueOnce(list).mockResolvedValueOnce({backendId:'b2',conversationId:7,status:'cancelled'}).mockResolvedValueOnce(list).mockResolvedValueOnce({backendId:'b1',conversationId:7,status:'cancelled'});
 const onCancelled=jest.fn();
 const snapshot=buildWorkQueueSnapshot({scope:'b1:7',entries:[],outgoing:[],activity:composerActivity({connection:'Connected',hasConversation:true}),busy:false,waitingForAnswer:false,ordinaryChat:true,agents:[]});
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<WorkQueueSheet open ordinaryChat snapshot={snapshot} onRetryOutgoing={jest.fn()} onStop={jest.fn()} onClose={jest.fn()} followUpAccess={{scope:'b1:7',backendId:'b1',conversationId:7,request,onCancelled}}/>);});
 try{
  expect(request).not.toHaveBeenCalled();
  await act(async()=>button(tree.root,'Load queued follow-ups').props.onPress());
  act(()=>button(tree.root,'Cancel queued follow-up: Waiting for the current turn').props.onPress());
  expect(request).toHaveBeenCalledTimes(1);
  await act(async()=>button(tree.root,'Confirm cancellation').props.onPress());
  expect(onCancelled).not.toHaveBeenCalled();
  expect(allText(tree.root)).toContain('Cancellation could not be confirmed');
  await act(async()=>button(tree.root,'Load queued follow-ups').props.onPress());
  act(()=>button(tree.root,'Cancel queued follow-up: Waiting for the current turn').props.onPress());
  await act(async()=>button(tree.root,'Confirm cancellation').props.onPress());
  expect(onCancelled).toHaveBeenCalledWith(id);
  expect(request.mock.calls).toEqual([['GET',undefined],['DELETE',id],['GET',undefined],['DELETE',id]]);
  expect(allText(tree.root)).toContain('Follow-up cancelled.');
 }finally{await act(async()=>tree.unmount());}
});

test('buildWorkQueueSnapshot and WorkQueueSheet separate local, uncertain and accepted items without mutating accepted/uncertain work',async()=>{
 const accepted=makeOutgoing({id:'11111111-1111-4111-8111-111111111111',scope:'b1:7',text:'Queued follow-up',mode:'followUp',admitted:true});
 const uncertain=makeOutgoing({id:'22222222-2222-4222-8222-222222222222',scope:'b1:7',text:'Ambiguous steer',mode:'steer',rejected:true,uncertain:true,foregroundDeviceId:'dev-1',lastError:'Timed out waiting for receipt'});
 const nativeOnly=makeOutgoing({id:'55555555-5555-4555-8555-555555555555',scope:'b1:7',text:'Native reply',mode:'steer',rejected:true,uncertain:true,notificationReply:true});
 const failed=makeOutgoing({id:'33333333-3333-4333-8333-333333333333',scope:'b1:7',text:'Offline message',mode:'followUp',rejected:true,lastError:'Offline'});
 const otherChat=makeOutgoing({id:'44444444-4444-4444-8444-444444444444',scope:'b1:99',text:'Other chat message',admitted:true});

 const idle=buildWorkQueueSnapshot({
  scope:'b1:7',entries:[],outgoing:[otherChat],
  activity:composerActivity({connection:'Connected',hasConversation:true}),
  busy:false,waitingForAnswer:false,ordinaryChat:true,
  agents:[],
 });
 expect(idle.hasInspectableWork).toBe(false);
 expect(idle.pillLabel).toBeUndefined();
 expect(idle.queue).toEqual([]);

 const active=buildWorkQueueSnapshot({
  scope:'b1:7',entries:[],outgoing:[accepted,uncertain,nativeOnly,failed,otherChat],
  activity:composerActivity({connection:'Connected',hasConversation:true,live:{run:{id:'r1'}}}),
  busy:true,waitingForAnswer:false,ordinaryChat:true,backgroundStatusAvailable:false,
  agents:[['Worker',{conversationId:12,status:'working'}],['Reviewer',{conversationId:13,status:'idle'}]],
 });
 expect(active.queue.map(i=>({id:i.id,state:i.state,canRetry:i.canRetry,canCheckDelivery:i.canCheckDelivery}))).toEqual([
  {id:'11111111-1111-4111-8111-111111111111',state:'accepted',canRetry:false,canCheckDelivery:false},
  {id:'22222222-2222-4222-8222-222222222222',state:'uncertain',canRetry:false,canCheckDelivery:true},
  {id:'55555555-5555-4555-8555-555555555555',state:'uncertain',canRetry:false,canCheckDelivery:false},
  {id:'33333333-3333-4333-8333-333333333333',state:'failed',canRetry:true,canCheckDelivery:false},
 ]);
 expect(active.activeHelperCount).toBe(1);
 expect(active.pillLabel).toBe('2 unconfirmed');

 const withBg=buildWorkQueueSnapshot({
  scope:'b1:7',entries:[],outgoing:[nativeOnly],
  activity:composerActivity({connection:'Connected',hasConversation:true}),
  busy:false,waitingForAnswer:false,ordinaryChat:true,backgroundStatusAvailable:true,
  agents:[],
 });
 expect(withBg.queue[0]).toMatchObject({state:'uncertain',canRetry:false,canCheckDelivery:true});

 const onCheckDelivery=jest.fn(),onRetry=jest.fn(),onStop=jest.fn(),onInspectHelper=jest.fn(),onClose=jest.fn();
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{
  tree=Renderer.create(
   <ThemeContext.Provider value={tokens.dark}>
    <WorkQueueSheet
     open
     workstation="Work PC"
     conversationTitle="Main chat"
     snapshot={active}
     ordinaryChat
     deliveryChecks={{'22222222-2222-4222-8222-222222222222':{message:'No delivery receipt found; outcome is still unconfirmed. Nothing was resent.'}}}
     onCheckDelivery={onCheckDelivery}
     onRetryOutgoing={onRetry}
     onStop={onStop}
     onInspectHelper={onInspectHelper}
     onClose={onClose}
    />
   </ThemeContext.Provider>
  );
 });
 try{
  const acceptedCard=tree.root.findByProps({testID:'work-queue-item-11111111-1111-4111-8111-111111111111'});
  expect(allText(acceptedCard)).toContain('Accepted · queued');
  expect(allText(acceptedCard)).toContain('After reply');
  expect(acceptedCard.findAll(n=>typeof n.props?.onPress==='function')).toHaveLength(0);

  const uncertainCard=tree.root.findByProps({testID:'work-queue-item-22222222-2222-4222-8222-222222222222'});
  expect(allText(uncertainCard)).toContain('Delivery unconfirmed');
  expect(allText(uncertainCard)).toContain('No delivery receipt found; outcome is still unconfirmed. Nothing was resent.');
  act(()=>button(uncertainCard,'Check delivery for Ambiguous steer').props.onPress());
  expect(onCheckDelivery).toHaveBeenCalledWith(uncertain);
  expect(onRetry).not.toHaveBeenCalledWith(uncertain);

  const nativeCard=tree.root.findByProps({testID:'work-queue-item-55555555-5555-4555-8555-555555555555'});
  expect(nativeCard.findAll(n=>typeof n.props?.onPress==='function')).toHaveLength(0);

  const failedCard=tree.root.findByProps({testID:'work-queue-item-33333333-3333-4333-8333-333333333333'});
  expect(allText(failedCard)).toContain('Local · not sent');
  act(()=>button(failedCard,'Retry sending Offline message').props.onPress());
  expect(onRetry).toHaveBeenCalledWith(failed);
  expect(onCheckDelivery).not.toHaveBeenCalledWith(failed);

  act(()=>tree.root.findByProps({testID:'work-queue-helper-12'}).props.onPress());
  expect(onInspectHelper).toHaveBeenCalledWith(12);
 }finally{await act(async()=>tree.unmount());}
});

test('real App flow: loaded-message search jumps transcript preserving draft, and busy composer exposes explicit Steer vs Queue after reply',async()=>{
 const backend={backendId:'44444444-4444-4444-8444-444444444444',endpoint:'https://test.ts.net',name:'Flow workstation'};
 await AsyncStorage.setItem('backends',JSON.stringify([backend]));
 await AsyncStorage.setItem('selection',JSON.stringify({backendId:backend.backendId,chat:7}));
 (Keychain.getGenericPassword as jest.Mock).mockResolvedValue({username:'test-device',password:'test-token'});
 NativeModules.BobPlatform={takeNotificationTarget:jest.fn(async()=>null),addListener:jest.fn(),removeListeners:jest.fn()};
 NativeModules.BobNotifications={};NativeModules.BobFiles={};delete NativeModules.BobOutbox;

 const postedBodies:any[]=[];
 const historyItems=[
  {id:1,kind:'bob.user',data:{text:'First alpha topic'}},
  {id:2,kind:'pi.assistant',model:[{role:'assistant',timestamp:1700000100000,content:[{type:'text',text:'Reply about beta architecture'}]}]},
 ];
 jest.spyOn(globalThis,'fetch').mockImplementation(async(input:any,init?:RequestInit)=>{
  const url=String(input);
  if(url.endsWith('/messages')&&init?.method==='POST'){
   postedBodies.push(JSON.parse(String(init.body)));
   return {ok:true,status:200,json:async()=>({accepted:true,entry:99})} as Response;
  }
  const data=url.endsWith('/configure')?{}
   :url.includes('/history')?{backendId:backend.backendId,conversationId:7,coverage:'stored-entries',items:historyItems,next:'cursor-older'}
   :url.endsWith('/chats')?{items:[{id:7,meta:{title:'Architecture chat'}}]}
   :url.endsWith('/updates')?{enabled:false}
   :[];
  return {ok:true,status:200,json:async()=>data} as Response;
 });

 let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<App/>);});
  // Open the saved chat from Sessions.
  const agents=activeRoot(tree).findAllByType(AgentsScreen).find(node=>node.props.visible);
  if(agents?.props.currentSessionId)await act(async()=>agents.props.onOpenSession(agents.props.currentSessionId));

  // Deliver a snapshot with a live running turn so busy controls are active.
  await act(async()=>{
   mockSseListeners.snapshot?.({data:JSON.stringify({backendId:backend.backendId,conversationId:7,view:{entries:historyItems,docs:{'pi.live':{run:{taskId:99,inputs:[]}}},work:[]}})});
  });

  // Type a draft in the composer.
  const draftField=activeRoot(tree).findByProps({accessibilityLabel:'Message draft'});
  await act(async()=>draftField.props.onChangeText('Follow up with tests'));

  // Busy composer exposes unambiguous Steer now, Queue after reply, and BTW pills with >=48dp touch targets.
  for(const id of ['composer-steer-pill','composer-followup-pill','composer-btw-pill']){
   const pill=activeRoot(tree).findByProps({testID:id});
   const flat=StyleSheet.flatten(pill.props.style);
   expect(flat.minHeight).toBeGreaterThanOrEqual(48);
   expect(flat.minWidth).toBeGreaterThanOrEqual(48);
  }
  // Routine work lives in the timeline; header access to Work & queue remains.
  expect(activeRoot(tree).findAllByProps({testID:'composer-work-pill'})).toHaveLength(0);
  const identity=activeRoot(tree).findByProps({testID:'chat-header-identity'});
  expect(activeRoot(tree).findAllByProps({testID:'pebble-speech'})).toHaveLength(0);
  const chatList=activeRoot(tree).findByProps({testID:'chat-history-list'});
  expect(StyleSheet.flatten(chatList.props.ListHeaderComponentStyle).paddingTop).toBeGreaterThan(0);
  await act(async()=>identity.props.onPress());
  expect(allText(tree.root.findByProps({testID:'overlay-active'}))).toContain('Work & queue');
  await act(async()=>button(tree.root.findByProps({testID:'overlay-active'}),'Work & queue').props.onPress());
  expect(allText(tree.root.findByProps({testID:'overlay-active'}))).toContain('Stopping does not undo completed actions.');
  await act(async()=>button(tree.root.findByProps({testID:'overlay-active'}),'Close work and queue').props.onPress());

  // Open search from the header, search, jump to match, and verify draft is preserved.
  const list=activeRoot(tree).findAll(node=>node.props.testID==='chat-history-list'&&typeof node.instance?.scrollToIndex==='function')[0];
  const scrollToIndex=jest.spyOn(list.instance,'scrollToIndex').mockImplementation(()=>{});
  await act(async()=>button(activeRoot(tree),'Search loaded messages').props.onPress());
  const searchOverlay=()=>tree.root.findByProps({testID:'overlay-active'});
  expect(allText(searchOverlay())).toContain('Older messages not loaded');
  await act(async()=>searchOverlay().findByProps({accessibilityLabel:'Search loaded messages'}).props.onChangeText('beta architecture'));
  await act(async()=>searchOverlay().findByProps({testID:'message-search-match-2'}).props.onPress());
  expect(scrollToIndex).toHaveBeenCalledWith(expect.objectContaining({index:0,animated:false}));
  expect(activeRoot(tree).findByProps({accessibilityLabel:'Message draft'}).props.value).toBe('Follow up with tests');
  expect(postedBodies).toHaveLength(0);

  // Now tap explicit Queue after reply and confirm followUp mode is sent.
  await act(async()=>activeRoot(tree).findByProps({testID:'composer-followup-pill'}).props.onPress());
  expect(postedBodies).toHaveLength(1);
  expect(postedBodies[0]).toMatchObject({text:'Follow up with tests',mode:'followUp'});
 }finally{if(tree)await act(async()=>tree.unmount());}
});

test('real App palette from Sessions opens Search loaded messages and Work & queue without closing, jumps by identity, guards uncertain retry, and inspects helper',async()=>{
 const backend={backendId:'55555555-5555-4555-8555-555555555555',endpoint:'https://palette.test.ts.net',name:'Palette workstation'};
 const scope=`${backend.backendId}:7`;
 await AsyncStorage.setItem('backends',JSON.stringify([backend]));
 await AsyncStorage.setItem('selection',JSON.stringify({backendId:backend.backendId,chat:7}));
 // Seed an accepted item and an uncertain rejected item in outbox before mount.
 const acceptedItem=makeOutgoing({id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',scope,backend,chat:7,localId:-10,text:'Already accepted',mode:'followUp',admitted:true,entry:99});
 const uncertainItem=makeOutgoing({id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',scope,backend,chat:7,localId:-11,text:'Uncertain delivery',mode:'steer',rejected:true,uncertain:true,foregroundDeviceId:'old-device',lastError:'Pairing changed'});
 await AsyncStorage.setItem('message-outbox:v1',JSON.stringify([acceptedItem,uncertainItem]));
 (Keychain.getGenericPassword as jest.Mock).mockResolvedValue({username:'test-device',password:'test-token'});
 NativeModules.BobPlatform={takeNotificationTarget:jest.fn(async()=>null),addListener:jest.fn(),removeListeners:jest.fn()};
 NativeModules.BobNotifications={};NativeModules.BobFiles={};delete NativeModules.BobOutbox;

 const messagePosts:any[]=[];
 const historyItems=[
  {id:1,kind:'bob.user',data:{text:'Alpha release notes'}},
  {id:2,kind:'pi.assistant',model:[{role:'assistant',timestamp:1700000100000,content:[{type:'text',text:'Gamma deployment target'}]}]},
 ];
 jest.spyOn(globalThis,'fetch').mockImplementation(async(input:any,init?:RequestInit)=>{
  const url=String(input);
  if(url.endsWith('/messages')&&init?.method==='POST'){
   messagePosts.push(JSON.parse(String(init.body)));
   return {ok:true,status:200,json:async()=>({accepted:true,entry:99})} as Response;
  }
  const data=url.endsWith('/configure')?{}
   :url.includes('/operations/')?{admission:null}
   :url.includes('/history')?{backendId:backend.backendId,conversationId:7,coverage:'stored-entries',items:historyItems}
   :url.endsWith('/chats')?{items:[{id:7,meta:{title:'Release ops'}}]}
   :url.includes('/agents')?{backendId:backend.backendId,sessions:[{conversationId:7,title:'Release ops',status:'working',agents:[]}]}
   :url.endsWith('/updates')?{enabled:false}
   :[];
  return {ok:true,status:200,json:async()=>data} as Response;
 });

 let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<App/>);});
  // Deliver a live snapshot with entries and a live helper while still on Sessions.
  await act(async()=>{
   mockSseListeners.snapshot?.({data:JSON.stringify({backendId:backend.backendId,conversationId:7,view:{entries:historyItems,docs:{'pi.live':{run:{taskId:50,inputs:[]}},'app.subagents':{agents:{Deployer:{conversationId:12,status:'working'}}}},work:[]}})});
  });

  // 1. From Sessions, open Command Palette -> Search loaded messages.
  const agentsScreen=()=>activeRoot(tree).findAllByType(AgentsScreen).find(node=>node.props.visible);
  expect(agentsScreen()).toBeDefined();
  await act(async()=>agentsScreen()!.props.onOpenPalette(''));
  const overlay=()=>tree.root.findByProps({testID:'overlay-active'});
  await act(async()=>overlay().findByProps({testID:'palette-action-SearchMessages'}).props.onPress());

  // MessageSearchSheet must remain open after switching from Sessions to Chat!
  expect(overlay().findByProps({testID:'message-search-sheet'})).toBeDefined();
  const list=activeRoot(tree).findAll(node=>node.props.testID==='chat-history-list'&&typeof node.instance?.scrollToIndex==='function')[0];
  const scrollToIndex=jest.spyOn(list.instance,'scrollToIndex').mockImplementation(()=>{});
  await act(async()=>overlay().findByProps({accessibilityLabel:'Search loaded messages'}).props.onChangeText('Gamma deployment'));
  await act(async()=>overlay().findByProps({testID:'message-search-match-2'}).props.onPress());
  expect(scrollToIndex).toHaveBeenCalledWith(expect.objectContaining({animated:false,viewPosition:0.5}));

  // Return to Sessions.
  await act(async()=>button(activeRoot(tree),'Back to Sessions').props.onPress());
  expect(agentsScreen()).toBeDefined();

  // 2. From Sessions, open Command Palette -> Work & queue.
  await act(async()=>agentsScreen()!.props.onOpenPalette(''));
  await act(async()=>overlay().findByProps({testID:'palette-action-WorkQueue'}).props.onPress());

  // WorkQueueSheet must remain open after switching from Sessions to Chat!
  const workSheet=overlay().findByProps({testID:'work-queue-sheet'});
  expect(workSheet).toBeDefined();
  // Accepted item has no retry button; uncertain item only checks delivery and never POSTs /messages.
  const acceptedCard=workSheet.findByProps({testID:'work-queue-item-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'});
  expect(acceptedCard.findAll(n=>typeof n.props?.onPress==='function')).toHaveLength(0);
  const uncertainCard=workSheet.findByProps({testID:'work-queue-item-bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'});
  await act(async()=>button(uncertainCard,'Check delivery for Uncertain delivery').props.onPress());
  expect(messagePosts).toHaveLength(0);

  // Tapping live helper navigates to Agents with that helper selected even when overview lacked it.
  await act(async()=>workSheet.findByProps({testID:'work-queue-helper-12'}).props.onPress());
  const agentsAfter=agentsScreen();
  expect(agentsAfter).toBeDefined();
  expect(agentsAfter!.props.selected).toMatchObject({parentId:7,agent:{conversationId:12,name:'Deployer'}});
 }finally{if(tree)await act(async()=>tree.unmount());}
});

test('real App Work & queue Check delivery is strictly read-only for matching device: missing receipt, positive receipt, and wrong-scope/stale guards',async()=>{
 const backend={backendId:'66666666-6666-4666-8666-666666666666',endpoint:'https://readonly.test.ts.net',name:'Readonly workstation'};
 const scope=`${backend.backendId}:7`;
 await AsyncStorage.setItem('backends',JSON.stringify([backend]));
 await AsyncStorage.setItem('selection',JSON.stringify({backendId:backend.backendId,chat:7}));
 const missingId='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 const positiveId='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
 const acceptedRejectedId='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
 const nativeUnavailableId='ffffffff-ffff-4fff-8fff-ffffffffffff';
 const missingItem=makeOutgoing({id:missingId,scope,backend,chat:7,localId:-20,text:'Missing receipt check',mode:'steer',rejected:true,uncertain:true,foregroundDeviceId:'test-device',lastError:'Timed out'});
 const positiveItem=makeOutgoing({id:positiveId,scope,backend,chat:7,localId:-21,text:'Positive receipt check',mode:'followUp',rejected:true,uncertain:true,foregroundDeviceId:'test-device',lastError:'Timed out'});
 const acceptedRejectedItem=makeOutgoing({id:acceptedRejectedId,scope,backend,chat:7,localId:-22,text:'Accepted without entry',mode:'followUp',admitted:true,rejected:true,foregroundDeviceId:'test-device'});
 const nativeUnavailableItem=makeOutgoing({id:nativeUnavailableId,scope,backend,chat:7,localId:-23,text:'Native reply without bridge',mode:'steer',rejected:true,uncertain:true,notificationReply:true});
 await AsyncStorage.setItem('message-outbox:v1',JSON.stringify([missingItem,positiveItem,acceptedRejectedItem,nativeUnavailableItem]));
 (Keychain.getGenericPassword as jest.Mock).mockResolvedValue({username:'test-device',password:'test-token'});
 NativeModules.BobPlatform={takeNotificationTarget:jest.fn(async()=>null),addListener:jest.fn(),removeListeners:jest.fn()};
 NativeModules.BobNotifications={};NativeModules.BobFiles={};delete NativeModules.BobOutbox;

 const messagePosts:any[]=[];
 const operationGets:string[]=[];
 const historyItems=[{id:1,kind:'bob.user',data:{text:'Initial message'}}];
 jest.spyOn(globalThis,'fetch').mockImplementation(async(input:any,init?:RequestInit)=>{
  const url=String(input);
  if(url.endsWith('/messages')&&init?.method==='POST'){
   messagePosts.push(JSON.parse(String(init.body)));
   return {ok:true,status:200,json:async()=>({accepted:true,entry:999})} as Response;
  }
  if(url.includes('/operations/')){
   operationGets.push(url);
   if(url.endsWith(`/operations/${positiveId}`))return {ok:true,status:200,json:async()=>({admission:{status:'accepted',entry:42}})} as Response;
   return {ok:true,status:200,json:async()=>({admission:null})} as Response;
  }
  const data=url.endsWith('/configure')?{}
   :url.includes('/history')?{backendId:backend.backendId,conversationId:7,coverage:'stored-entries',items:historyItems}
   :url.endsWith('/chats')?{items:[{id:7,meta:{title:'Delivery audit'}},{id:8,meta:{title:'Other chat'}}]}
   :url.includes('/agents')?{backendId:backend.backendId,sessions:[{conversationId:7,title:'Delivery audit',status:'idle',agents:[]}]}
   :url.endsWith('/updates')?{enabled:false}
   :[];
  return {ok:true,status:200,json:async()=>data} as Response;
 });

 let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<App/>);});
  const agents=activeRoot(tree).findAllByType(AgentsScreen).find(node=>node.props.visible);
  if(agents?.props.currentSessionId)await act(async()=>agents.props.onOpenSession(agents.props.currentSessionId));
  await act(async()=>{
   mockSseListeners.snapshot?.({data:JSON.stringify({backendId:backend.backendId,conversationId:7,view:{entries:historyItems,docs:{},work:[]}})});
  });

  // Open Work & queue via composer work pill.
  await act(async()=>activeRoot(tree).findByProps({testID:'composer-work-pill'}).props.onPress());
  const overlay=()=>tree.root.findByProps({testID:'overlay-active'});
  const workSheet=()=>overlay().findByProps({testID:'work-queue-sheet'});

  // Native-only item has no unsupported Check delivery or Retry button when BobOutbox is unavailable.
  const nativeCard=workSheet().findByProps({testID:`work-queue-item-${nativeUnavailableId}`});
  expect(nativeCard.findAll(n=>typeof n.props?.onPress==='function')).toHaveLength(0);

  // 1. Missing receipt for matching foregroundDeviceId: GET only, zero POSTs, never labeled rejected, no Retry button.
  const missingCard=workSheet().findByProps({testID:`work-queue-item-${missingId}`});
  await act(async()=>button(missingCard,'Check delivery for Missing receipt check').props.onPress());
  expect(operationGets).toContain(`${backend.endpoint}/v1/chats/7/operations/${missingId}`);
  expect(messagePosts).toHaveLength(0);
  const missingCardAfter=workSheet().findByProps({testID:`work-queue-item-${missingId}`});
  expect(allText(missingCardAfter)).toContain('Delivery unconfirmed');
  expect(allText(missingCardAfter)).toContain('No delivery receipt found; outcome is still unconfirmed. Nothing was resent.');
  expect(button(missingCardAfter,'Retry sending Missing receipt check')).toBeUndefined();

  // 2. Missing receipt for accepted-rejected item: stays accepted, zero POSTs.
  const acceptedCard=workSheet().findByProps({testID:`work-queue-item-${acceptedRejectedId}`});
  await act(async()=>button(acceptedCard,'Check delivery for Accepted without entry').props.onPress());
  expect(operationGets).toContain(`${backend.endpoint}/v1/chats/7/operations/${acceptedRejectedId}`);
  expect(messagePosts).toHaveLength(0);
  const acceptedCardAfter=workSheet().findByProps({testID:`work-queue-item-${acceptedRejectedId}`});
  expect(allText(acceptedCardAfter)).toContain('Accepted · queued');
  expect(allText(acceptedCardAfter)).toContain('No receipt returned right now; message was already accepted. Nothing was resent.');

  // 3. Positive receipt for matching foregroundDeviceId: confirms delivery, updates to Accepted · queued, zero POSTs.
  const positiveCard=workSheet().findByProps({testID:`work-queue-item-${positiveId}`});
  await act(async()=>button(positiveCard,'Check delivery for Positive receipt check').props.onPress());
  expect(operationGets).toContain(`${backend.endpoint}/v1/chats/7/operations/${positiveId}`);
  expect(messagePosts).toHaveLength(0);
  const positiveCardAfter=workSheet().findByProps({testID:`work-queue-item-${positiveId}`});
  expect(allText(positiveCardAfter)).toContain('Accepted · queued');
  expect(allText(positiveCardAfter)).toContain('Delivery confirmed (entry 42).');
  expect(button(positiveCardAfter,'Check delivery for Positive receipt check')).toBeUndefined();

  // 4. Stale / wrong-scope callbacks and retry guards against admitted/uncertain items.
  const sheetInstance=activeRoot(tree).findByType(WorkQueueSheet);
  const getsBeforeGuards=operationGets.length;
  await act(async()=>sheetInstance.props.onCheckDelivery({...missingItem,scope:`${backend.backendId}:99`}));
  await act(async()=>sheetInstance.props.onCheckDelivery(nativeUnavailableItem));
  await act(async()=>sheetInstance.props.onCheckDelivery(positiveItem));
  await act(async()=>sheetInstance.props.onRetryOutgoing(missingItem));
  await act(async()=>sheetInstance.props.onRetryOutgoing(acceptedRejectedItem));
  await act(async()=>sheetInstance.props.onRetryOutgoing({...missingItem,scope:`${backend.backendId}:99`,uncertain:false}));
  expect(operationGets).toHaveLength(getsBeforeGuards);
  expect(messagePosts).toHaveLength(0);
 }finally{if(tree)await act(async()=>tree.unmount());}
});

test('real App Work & queue Check delivery for background item reads native status only without enqueue or POST',async()=>{
 const backend={backendId:'77777777-7777-4777-8777-777777777777',endpoint:'https://bg.test.ts.net',name:'Background workstation'};
 const scope=`${backend.backendId}:7`;
 await AsyncStorage.setItem('backends',JSON.stringify([backend]));
 await AsyncStorage.setItem('selection',JSON.stringify({backendId:backend.backendId,chat:7}));
 const bgId='12121212-1212-4121-8121-121212121212';
 const bgItem=makeOutgoing({id:bgId,scope,backend,chat:7,localId:-30,text:'Background uncertain item',mode:'steer',rejected:true,uncertain:true});
 await AsyncStorage.setItem('message-outbox:v1',JSON.stringify([bgItem]));
 (Keychain.getGenericPassword as jest.Mock).mockResolvedValue({username:'test-device',password:'test-token'});
 NativeModules.BobPlatform={takeNotificationTarget:jest.fn(async()=>null),addListener:jest.fn(),removeListeners:jest.fn()};
 NativeModules.BobNotifications={};NativeModules.BobFiles={};
 let nativeStatus:string|null=null;
 const enqueue=jest.fn(async()=>true);
 const status=jest.fn(async()=>nativeStatus);
 NativeModules.BobOutbox={enqueue,status,list:jest.fn(async()=>[]),remove:jest.fn(async()=>true)};

 const messagePosts:any[]=[];
 const historyItems=[{id:1,kind:'bob.user',data:{text:'Initial message'}}];
 jest.spyOn(globalThis,'fetch').mockImplementation(async(input:any,init?:RequestInit)=>{
  const url=String(input);
  if(url.endsWith('/messages')&&init?.method==='POST'){
   messagePosts.push(JSON.parse(String(init.body)));
   return {ok:true,status:200,json:async()=>({accepted:true,entry:999})} as Response;
  }
  const data=url.endsWith('/configure')?{}
   :url.includes('/history')?{backendId:backend.backendId,conversationId:7,coverage:'stored-entries',items:historyItems}
   :url.endsWith('/chats')?{items:[{id:7,meta:{title:'Background audit'}}]}
   :url.includes('/agents')?{backendId:backend.backendId,sessions:[{conversationId:7,title:'Background audit',status:'idle',agents:[]}]}
   :url.endsWith('/updates')?{enabled:false}
   :[];
  return {ok:true,status:200,json:async()=>data} as Response;
 });

 let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<App/>);});
  const agents=activeRoot(tree).findAllByType(AgentsScreen).find(node=>node.props.visible);
  if(agents?.props.currentSessionId)await act(async()=>agents.props.onOpenSession(agents.props.currentSessionId));
  await act(async()=>{
   mockSseListeners.snapshot?.({data:JSON.stringify({backendId:backend.backendId,conversationId:7,view:{entries:historyItems,docs:{},work:[]}})});
  });

  await act(async()=>activeRoot(tree).findByProps({testID:'composer-work-pill'}).props.onPress());
  const workSheet=()=>tree.root.findByProps({testID:'overlay-active'}).findByProps({testID:'work-queue-sheet'});

  // Missing native status: read-only, zero enqueue, zero POST.
  await act(async()=>button(workSheet().findByProps({testID:`work-queue-item-${bgId}`}),'Check delivery for Background uncertain item').props.onPress());
  expect(status).toHaveBeenCalledWith(bgId);
  expect(enqueue).not.toHaveBeenCalled();
  expect(messagePosts).toHaveLength(0);
  expect(allText(workSheet().findByProps({testID:`work-queue-item-${bgId}`}))).toContain('No background delivery receipt found; outcome is still unconfirmed. Nothing was resent.');

  // Positive native status: confirms admission without enqueue or POST.
  nativeStatus=JSON.stringify({state:'admitted',admission:{status:'accepted',entry:55}});
  await act(async()=>button(workSheet().findByProps({testID:`work-queue-item-${bgId}`}),'Check delivery for Background uncertain item').props.onPress());
  expect(enqueue).not.toHaveBeenCalled();
  expect(messagePosts).toHaveLength(0);
  const bgCardAfter=workSheet().findByProps({testID:`work-queue-item-${bgId}`});
  expect(allText(bgCardAfter)).toContain('Accepted · queued');
  expect(allText(bgCardAfter)).toContain('Delivery confirmed (entry 55).');
 }finally{if(tree)await act(async()=>tree.unmount());delete NativeModules.BobOutbox;}
});
