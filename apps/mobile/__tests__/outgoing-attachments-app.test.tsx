jest.mock('react-native-reanimated',()=>({__esModule:true,default:{View:require('react-native').View,createAnimatedComponent:(component:any)=>component},LinearTransition:{duration:(duration:number)=>({reduceMotion:(reduceMotion:string)=>({duration,reduceMotion})})},ReduceMotion:{System:'system'},cancelAnimation:jest.fn(),useSharedValue:(value:any)=>require('react').useRef({value}).current,useDerivedValue:(fn:any)=>({get value(){return fn();}}),useFrameCallback:()=>require('react').useRef({setActive:jest.fn()}).current,useAnimatedProps:(fn:any)=>fn(),withSpring:(value:any)=>value,withTiming:(value:any)=>value,Easing:{out:(value:any)=>value,cubic:jest.fn()}}));
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {Alert,AppState,DeviceEventEmitter,NativeModules,PermissionsAndroid,Platform,StyleSheet,View,Modal} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import App from '../App';
import {OutgoingAttachments} from '../components/outgoing-attachments';
import {writeOutbox} from '../outbox-storage';
import type {OutgoingMessage} from '../message-outbox';

// Mock platform boundaries only: App, shell, runtime, histories and delivery are real.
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
jest.mock('react-native-keychain',()=>({getGenericPassword:jest.fn(async()=>false),setGenericPassword:jest.fn(async()=>({service:'synthetic-service'})),ACCESSIBLE:{WHEN_UNLOCKED_THIS_DEVICE_ONLY:'synthetic-device-only'}}));
jest.mock('@react-native-async-storage/async-storage',()=>{const values=new Map();return{getItem:jest.fn(async(key:string)=>values.get(key)??null),setItem:jest.fn(async(key:string,value:string)=>{values.set(key,value);}),removeItem:jest.fn(async(key:string)=>{values.delete(key);}),getMany:jest.fn(async(keys:string[])=>Object.fromEntries(keys.map(key=>[key,values.get(key)??null]))),setMany:jest.fn(async(items:Record<string,string>)=>{for(const [key,value] of Object.entries(items))values.set(key,value);}),removeMany:jest.fn(async(keys:string[])=>{for(const key of keys)values.delete(key);}),getAllKeys:jest.fn(async()=>Array.from(values.keys())),clear:jest.fn(async()=>values.clear())};});

const backend={backendId:'11111111-1111-4111-8111-111111111111',endpoint:'https://fixture.test.ts.net',name:'Fixture'};
const photo={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'drawing.png',mime:'image/png',uri:'file:///private/draft'};
const doc={id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',name:'notes.pdf',mime:'application/pdf',uri:'file:///private/pdf'};
const make=(id:string,localId:number,files:OutgoingMessage['files'],scope=`${backend.backendId}:7`):OutgoingMessage=>({id,scope,backend,chat:7,localId,afterEntryId:1,files,rejected:true,lastError:'Synthetic offline failure',foregroundUnsent:true,message:{requestId:id,text:`Message ${id}`,mode:'steer',allowSubagents:true}});
const nativeNames=['BobPlatform','BobNotifications','BobFiles','BobOutbox','BobPhoneTools','BobConnection','BobPhoneLocation'];
let previousNative:Map<string,unknown>;
beforeEach(async()=>{
 previousNative=new Map(nativeNames.map(name=>[name,NativeModules[name]]));
 await AsyncStorage.clear();jest.clearAllMocks();jest.replaceProperty(Platform,'OS','android');
});
afterEach(()=>{jest.restoreAllMocks();for(const [name,value] of previousNative){if(value===undefined)delete NativeModules[name];else NativeModules[name]=value;}});
test('real transcript shows separate ordered optimistic mixed-file bubbles, preserves recovery, and drops previews as remote artifacts/messages reconcile',async()=>{
 await AsyncStorage.setItem('backends',JSON.stringify([backend]));
 await AsyncStorage.setItem('selection',JSON.stringify({backendId:backend.backendId,chat:7}));
 const first=make('first',-1,[photo,doc]),second=make('second',-2,[{...doc,id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',name:'audio.m4a',mime:'audio/mp4'}]);
 await writeOutbox([first,second,make('other',-3,[photo],`${backend.backendId}:8`)]);
 (Keychain.getGenericPassword as jest.Mock).mockResolvedValue({username:'device',password:'secret'});
 NativeModules.BobPlatform={takeNotificationTarget:jest.fn(async()=>null),addListener:jest.fn(),removeListeners:jest.fn()};
 NativeModules.BobNotifications={setAppContext:jest.fn(),setReplyNotifications:jest.fn(),setSessionLabels:jest.fn(async()=>{})};
 NativeModules.BobFiles={versionCode:1,versionName:'1.0'};delete NativeModules.BobOutbox;delete NativeModules.BobPhoneLocation;
 NativeModules.BobPhoneTools={enabled:jest.fn(async()=>false),setEnabled:jest.fn(async()=>false)};
 NativeModules.BobConnection={select:jest.fn(async()=>{}),start:jest.fn(async()=>{}),stop:jest.fn(async()=>{}),state:jest.fn(async()=>JSON.stringify({enabled:false,running:false,status:'off',batteryRestricted:false}))};
 jest.spyOn(PermissionsAndroid,'check').mockResolvedValue(true);
 let publish!:(event:{data:string})=>void;
 require('react-native-sse').mockImplementation(()=>({close:jest.fn(),removeAllEventListeners:jest.fn(),addEventListener:(event:string,fn:any)=>{if(event==='snapshot')publish=fn;}}));
 const base={id:1,kind:'pi.assistant',model:[{role:'assistant',content:'Earlier reply'}]};
 jest.spyOn(globalThis,'fetch').mockImplementation(async(input:any)=>{
  const url=String(input);const data=url.includes('/history')?{backendId:backend.backendId,conversationId:7,coverage:'stored-entries',items:[base]}
   :url.endsWith('/chats')?{items:[{id:7,meta:{title:'Fixture'}}]}:url.endsWith('/configure')?{instructions:null,cwd:'/fixture'}:url.endsWith('/updates')?{enabled:false}:url.endsWith('/peers')?{inbound:[],outbound:[]}:[];
  return {ok:true,status:200,json:async()=>data} as Response;
 });
 let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<App/>);});
  const send=async(items:unknown[])=>act(async()=>publish({data:JSON.stringify({backendId:backend.backendId,conversationId:7,view:{entries:items,docs:{},work:[]}})}));
  await send([base]);
  const history=()=>tree.root.findAll(node=>node.props.testID==='chat-history-list'&&typeof node.instance?.scrollToOffset==='function')[0];
  expect(history().props.data.map((entry:any)=>entry.id)).toEqual([-2,-1,1]);
  // Drive native viewport and cells instead of weakening production virtualization.
  await act(async()=>{
   history().props.onLayout({nativeEvent:{layout:{width:400,height:1000}}});
   history().props.onContentSizeChange(400,1000);
  });
  const previews=()=>tree.root.findAllByType(OutgoingAttachments);
  expect(previews().map(node=>node.props.item.id).sort()).toEqual(['first','second']);
  expect(tree.root.findAll(node=>node.props.label==='Retry sending').length).toBeGreaterThan(0);
  const artifact={id:photo.id,conversationId:7,name:photo.name,mime:photo.mime,size:20,sha256:'a'.repeat(64)};
  await send([base,{id:2,kind:'bob.artifact',data:artifact}]);
  expect(previews().find(node=>node.props.item.id==='first')!.props.remoteArtifactIds).toContain(photo.id);
  // A user receipt removes only its original local row; the other stays failed.
  await send([base,{id:2,kind:'bob.artifact',data:artifact},{id:3,kind:'bob.user',data:{requestId:'first',text:'Message first'}}]);
  expect(history().props.data.some((entry:any)=>entry.id===-1)).toBe(false);
  expect(history().props.data.some((entry:any)=>entry.id===-2)).toBe(true);
  expect(previews().map(node=>node.props.item.id)).toEqual(['second']);
 }finally{await act(async()=>tree?.unmount());}
});
