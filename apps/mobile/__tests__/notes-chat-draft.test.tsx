jest.mock('react-native-reanimated',()=>({__esModule:true,default:{View:require('react-native').View,createAnimatedComponent:(component:any)=>component},LinearTransition:{duration:(duration:number)=>({reduceMotion:(reduceMotion:string)=>({duration,reduceMotion})})},ReduceMotion:{System:'system'},cancelAnimation:jest.fn(),useSharedValue:(value:any)=>require('react').useRef({value}).current,useDerivedValue:(fn:any)=>({get value(){return fn();}}),useFrameCallback:()=>require('react').useRef({setActive:jest.fn()}).current,useAnimatedProps:(fn:any)=>fn(),withSpring:(value:any)=>value,withTiming:(value:any)=>value,Easing:{out:(value:any)=>value,cubic:jest.fn()}}));
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {AppState,NativeModules,Platform,View} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import App from '../App';
import {AgentsScreen} from '../components/agents-screen';
import {DrawingEditor} from '../components/drawing-editor';
import {ChatNavigation} from '../components/chat-navigation';

jest.mock('react-native-get-random-values',()=>({}));
jest.mock('react-native/Libraries/AppState/AppState',()=>({__esModule:true,default:{currentState:'active',addEventListener:jest.fn(()=>({remove:jest.fn()}))}}));
jest.mock('../global.css',()=>({}));
jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-svg',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-sse',()=>jest.fn());
jest.mock('uuid',()=>({v4:jest.fn()}));
jest.mock('../components/ui/button',()=>({Button:require('react-native').Pressable}));
jest.mock('../components/ui/text',()=>({Text:require('react-native').Text,TextClassContext:require('react').createContext(undefined)}));
jest.mock('react-native-safe-area-context',()=>({SafeAreaProvider:require('react-native').View,SafeAreaView:require('react-native').View,useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})}));
jest.mock('react-native-keychain',()=>({getGenericPassword:jest.fn(async()=>false)}));
jest.mock('@react-native-async-storage/async-storage',()=>{const values=new Map();return{getItem:jest.fn(async(key:string)=>values.get(key)??null),setItem:jest.fn(async(key:string,value:string)=>{values.set(key,value);}),removeItem:jest.fn(async(key:string)=>{values.delete(key);}),getMany:jest.fn(async(keys:string[])=>Object.fromEntries(keys.map(key=>[key,values.get(key)??null]))),setMany:jest.fn(async(items:Record<string,string>)=>{for(const [key,value] of Object.entries(items))values.set(key,value);}),removeMany:jest.fn(async(keys:string[])=>{for(const key of keys)values.delete(key);}),getAllKeys:jest.fn(async()=>Array.from(values.keys())),clear:jest.fn(async()=>values.clear())};});

const backendA={backendId:'11111111-1111-4111-8111-111111111111',endpoint:'https://workstation-a.example.invalid',name:'Workstation A'};
const flush=async()=>{for(let i=0;i<50;i++)await Promise.resolve();};
const activeSession=(tree:Renderer.ReactTestRenderer)=>tree.root.findAll(node=>node.type===View&&typeof node.props.testID==='string'&&node.props.testID.startsWith('session-host:')&&node.props.pointerEvents==='auto')[0];
const activeNotes=(tree:Renderer.ReactTestRenderer,id:string)=>tree.root.findByProps({testID:`workspace-notes:${id}`});

let tree:Renderer.ReactTestRenderer|undefined;
let sentMessages:any[];

beforeEach(async()=>{
 await AsyncStorage.clear();jest.clearAllMocks();jest.replaceProperty(Platform,'OS','android');(AppState as any).currentState='active';
 let seq=0;require('uuid').v4.mockImplementation(()=>`44444444-4444-4444-8444-${String(++seq).padStart(12,'0')}`);
 (Keychain.getGenericPassword as jest.Mock).mockResolvedValue({username:'device-a',password:'token-a'});
 NativeModules.BobPlatform={takeNotificationTarget:jest.fn(async()=>null),addListener:jest.fn(),removeListeners:jest.fn()};
 NativeModules.BobNotifications={watch:jest.fn(async()=>{})};
 delete NativeModules.BobOutbox;
 NativeModules.BobFiles={stageDataUri:jest.fn(async()=>({id:'file-1',uri:'file:///draft-drawing',name:'sketch.png',mime:'image/png'})),removeAttachment:jest.fn(async()=>{})};
 sentMessages=[];
 require('react-native-sse').mockImplementation(()=>({addEventListener:jest.fn(),close:jest.fn(),open:jest.fn()}));
 jest.spyOn(globalThis,'fetch').mockImplementation(async(input:any,options:any)=>{
  const url=String(input);
  if(url.endsWith('/messages')){sentMessages.push(JSON.parse(options.body));return{ok:true,status:200,json:async()=>({status:'placed'})} as Response;}
  if(url.includes('/notes'))return{ok:true,status:200,json:async()=>({backendId:backendA.backendId,version:1,categories:[],notes:[{id:'55555555-5555-4555-8555-555555555551',title:'Deploy checklist',body:'Verify canary first',categoryIds:[],pinned:false,trashed:false,color:'neutral',revision:1,updatedAt:500,changeSeq:1}]})} as Response;
  if(url.endsWith('/chats'))return{ok:true,status:200,json:async()=>({items:[{id:7,meta:{title:'Main chat'}},{id:8,meta:{title:'Retired chat',profile:{id:'restricted-local',readOnly:true,retired:true}}}]})} as Response;
  if(url.includes('/chats/7/configure'))return{ok:true,status:200,json:async()=>({})} as Response;
  if(url.includes('/chats/8/configure'))return{ok:true,status:200,json:async()=>({profile:{id:'restricted-local',readOnly:true,retired:true}})} as Response;
  if(url.includes('/history'))return{ok:true,status:200,json:async()=>({backendId:backendA.backendId,conversationId:7,coverage:'stored-entries',items:[]})} as Response;
  if(url.endsWith('/updates'))return{ok:true,status:200,json:async()=>({enabled:false})} as Response;
  if(url.endsWith('/transfer-limits'))return{ok:true,status:200,json:async()=>({uploadLimit:1024})} as Response;
  return{ok:true,status:200,json:async()=>[]} as Response;
 });
 await AsyncStorage.setItem('backends',JSON.stringify([backendA]));
 await AsyncStorage.setItem('selection',JSON.stringify({backendId:backendA.backendId,chat:7}));
});

afterEach(async()=>{
 if(tree)await act(async()=>tree!.unmount());
 tree=undefined;
 jest.restoreAllMocks();
});

test('Notes Add to chat draft appends viewed note text to current writable main chat without overwriting draft/files or auto-sending, and is hidden for read-only chat',async()=>{
 await act(async()=>{tree=Renderer.create(<App/>);await flush();});
 // Open main writable chat 7, type existing draft and attach a drawing.
 await act(async()=>{activeSession(tree!).findByType(AgentsScreen).props.onOpenSession(7);await flush();});
 const draftInput=activeSession(tree!).findByProps({accessibilityLabel:'Message draft'});
 await act(async()=>{
  draftInput.props.onChangeText('Existing draft text');
  await activeSession(tree!).findByType(DrawingEditor).props.onAdd('data:image/png;base64,fixture');
  await flush();
 });
 expect(activeSession(tree!).findAllByProps({accessibilityLabel:'Remove sketch.png'}).length).toBeGreaterThan(0);

 // Navigate to Sessions -> Notes and open the note reader.
 const backToSessions=activeSession(tree!).findAll(n=>n.props.accessibilityLabel==='Back to Sessions'&&typeof n.props.onPress==='function')[0];
 await act(async()=>{backToSessions.props.onPress();await flush();});
 await act(async()=>{activeSession(tree!).findByType(ChatNavigation).props.onSelect('Notes');await flush();});
 const notesPlane=activeNotes(tree!,backendA.backendId);
 expect(notesPlane.props.pointerEvents).toBe('auto');
 const openNoteBtn=notesPlane.findAll(n=>n.props.accessibilityLabel==='Open note Deploy checklist'&&typeof n.props.onPress==='function')[0];
 await act(async()=>{openNoteBtn.props.onPress();await flush();});

 // Tap explicit Add to chat draft.
 const addBtn=tree!.root.findAll(n=>n.props.accessibilityLabel==='Add to chat draft'&&typeof n.props.onPress==='function')[0];
 expect(addBtn).toBeDefined();
 await act(async()=>{addBtn.props.onPress();await flush();});

 // Back in Chat: existing draft + note text preserved, attachment preserved, zero auto-send.
 expect(sentMessages).toHaveLength(0);
 expect(activeNotes(tree!,backendA.backendId).props.pointerEvents).toBe('none');
 expect(activeSession(tree!).findByProps({accessibilityLabel:'Message draft'}).props.value).toBe('Existing draft text\n\nDeploy checklist\n\nVerify canary first');
 expect(activeSession(tree!).findAllByProps({accessibilityLabel:'Remove sketch.png'}).length).toBeGreaterThan(0);
 expect(await AsyncStorage.getItem(`draft:${backendA.backendId}:7`)).toBe('Existing draft text\n\nDeploy checklist\n\nVerify canary first');

 // Switch to read-only chat 8 -> Add to chat draft must NOT be offered in Notes.
 const backAgain=activeSession(tree!).findAll(n=>n.props.accessibilityLabel==='Back to Sessions'&&typeof n.props.onPress==='function')[0];
 await act(async()=>{backAgain.props.onPress();await flush();});
 await act(async()=>{activeSession(tree!).findByType(AgentsScreen).props.onOpenSession(8);await flush();});
 const backFromReadOnly=activeSession(tree!).findAll(n=>n.props.accessibilityLabel==='Back to Sessions'&&typeof n.props.onPress==='function')[0];
 await act(async()=>{backFromReadOnly.props.onPress();await flush();});
 await act(async()=>{activeSession(tree!).findByType(ChatNavigation).props.onSelect('Notes');await flush();});
 const openNoteAgain=activeNotes(tree!,backendA.backendId).findAll(n=>n.props.accessibilityLabel==='Open note Deploy checklist'&&typeof n.props.onPress==='function')[0];
 await act(async()=>{openNoteAgain.props.onPress();await flush();});
 expect(tree!.root.findAll(n=>n.props.accessibilityLabel==='Add to chat draft')).toHaveLength(0);
});
