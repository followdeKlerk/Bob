jest.mock('react-native-reanimated',()=>({__esModule:true,default:{View:require('react-native').View,createAnimatedComponent:(component:any)=>component},LinearTransition:{duration:(duration:number)=>({reduceMotion:(reduceMotion:string)=>({duration,reduceMotion})})},ReduceMotion:{System:'system'},cancelAnimation:jest.fn(),useSharedValue:(value:any)=>require('react').useRef({value}).current,useDerivedValue:(fn:any)=>({get value(){return fn();}}),useFrameCallback:()=>require('react').useRef({setActive:jest.fn()}).current,useAnimatedProps:(fn:any)=>fn(),withSpring:(value:any)=>value,withTiming:(value:any)=>value,Easing:{out:(value:any)=>value,cubic:jest.fn()}}));
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {NativeModules,Text,View} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import App from '../App';
import {ChatNavigation} from '../components/chat-navigation';
import {SideDrawer} from '../components/side-drawer';
jest.mock('react-native-get-random-values',()=>({}));
jest.mock('react-native/Libraries/AppState/AppState',()=>({__esModule:true,default:{currentState:'active',addEventListener:jest.fn(()=>({remove:jest.fn()}))}}));
jest.mock('../global.css',()=>({}));
jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-svg',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-sse',()=>jest.fn(()=>({addEventListener:jest.fn(),close:jest.fn(),open:jest.fn()})));
jest.mock('uuid',()=>({v4:()=> '5aaee20e-e260-4403-80da-b97ce80664a1'}));
jest.mock('../components/ui/button',()=>({Button:require('react-native').Pressable}));
jest.mock('../components/ui/text',()=>({Text:require('react-native').Text,TextClassContext:require('react').createContext(undefined)}));
jest.mock('react-native-safe-area-context',()=>({SafeAreaProvider:require('react-native').View,SafeAreaView:require('react-native').View,useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})}));
jest.mock('react-native-keychain',()=>({getGenericPassword:jest.fn(async()=>false)}));
jest.mock('@react-native-async-storage/async-storage',()=>{const values=new Map();return{getItem:jest.fn(async(key:string)=>values.get(key)??null),setItem:jest.fn(async(key:string,value:string)=>{values.set(key,value);}),removeItem:jest.fn(async(key:string)=>{values.delete(key);}),getMany:jest.fn(async(keys:string[])=>Object.fromEntries(keys.map(key=>[key,values.get(key)??null]))),setMany:jest.fn(async(items:Record<string,string>)=>{for(const [key,value] of Object.entries(items))values.set(key,value);}),removeMany:jest.fn(async(keys:string[])=>{for(const key of keys)values.delete(key);}),getAllKeys:jest.fn(async()=>Array.from(values.keys())),clear:jest.fn(async()=>values.clear())};});

// Exercise the real App/shell/runtime with two independently failed peer reads.
const backends=[
 {backendId:'11111111-1111-4111-8111-111111111111',endpoint:'https://settings-a.test.ts.net',name:'Settings A'},
 {backendId:'22222222-2222-4222-8222-222222222222',endpoint:'https://settings-b.test.ts.net',name:'Settings B'},
];
function activeRoot(tree:Renderer.ReactTestRenderer){return tree.root.findAll(node=>node.type===View&&typeof node.props.testID==='string'&&node.props.testID.startsWith('session-host:')&&node.props.pointerEvents==='auto')[0];}
function button(root:Renderer.ReactTestInstance,label:string){const found=root.findAll(node=>node.props.accessibilityLabel===label&&typeof node.props.onPress==='function');expect(found.length).toBeGreaterThan(0);return found[0];}
async function navigate(tree:Renderer.ReactTestRenderer,destination:string){
 let menu=activeRoot(tree).findAllByType(ChatNavigation).find(node=>node.props.showTrigger!==false);
 while(!menu){await act(async()=>button(activeRoot(tree),'Back to previous menu').props.onPress());menu=activeRoot(tree).findAllByType(ChatNavigation).find(node=>node.props.showTrigger!==false);}
 await act(async()=>menu!.props.onSelect(destination));
}
const nativeNames=['BobPlatform','BobNotifications','BobFiles','BobOutbox'];
let previousNative:Map<string,unknown>;
beforeEach(async()=>{
 await AsyncStorage.clear();jest.clearAllMocks();
 previousNative=new Map(nativeNames.map(name=>[name,NativeModules[name]]));
 (Keychain.getGenericPassword as jest.Mock).mockResolvedValue({username:'settings-device',password:'settings-token'});
 NativeModules.BobPlatform={takeNotificationTarget:jest.fn(async()=>null),addListener:jest.fn(),removeListeners:jest.fn()};
 NativeModules.BobNotifications={};NativeModules.BobFiles={};delete NativeModules.BobOutbox;
});
afterEach(()=>{
 jest.restoreAllMocks();
 for(const [name,value] of previousNative){if(value===undefined)delete NativeModules[name];else NativeModules[name]=value;}
});
test('Settings omits the generic link banner for multiple failed links without changing settings, connection or workstation management',async()=>{
 await AsyncStorage.setItem('backends',JSON.stringify(backends));
 await AsyncStorage.setItem('selection',JSON.stringify({backendId:backends[0].backendId}));
 const peerReads:string[]=[];
 jest.spyOn(globalThis,'fetch').mockImplementation(async(input:any)=>{
  const url=String(input);
  if(url.endsWith('/peers')){peerReads.push(url);throw Error('Synthetic peer unavailable');}
  const data=url.endsWith('/chats')?{items:[]}:url.endsWith('/updates')?{enabled:false}:[];
  return {ok:true,status:200,json:async()=>data} as Response;
 });
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<App/>);});
 try{
  expect(peerReads.sort()).toEqual(backends.map(backend=>`${backend.endpoint}/v1/peers`).sort());
  await navigate(tree,'Settings');
  const text=()=>tree.root.findAllByType(Text).map(node=>node.props.children).flat(Infinity).join(' ');
  const expectNoBanner=()=>{
   expect(text()).not.toContain('Workstation links');
   expect(text()).not.toContain('offline or backend update required');
   expect(text()).not.toContain('link unavailable; both backends');
  };
  expectNoBanner();expect(text()).toContain('Preferences');expect(text()).toContain('App & workstation');
  for(const label of ['Appearance','Notifications','Voice','Reminders & recurring checks','Phone & location','Connection','Storage & cache','App & updates'])expect(button(activeRoot(tree),label)).toBeDefined();
  expect(activeRoot(tree).findAllByProps({accessibilityLabel:'Skills'})).toHaveLength(0);
  await act(async()=>button(activeRoot(tree),'Connection').props.onPress());
  expect(text()).toContain('Keep connected');expectNoBanner();
  await navigate(tree,'Workstations');
  const drawer=activeRoot(tree).findByType(SideDrawer);
  expect(drawer.props.workspaces.map((row:any)=>({id:row.id,label:row.label,selected:row.selected}))).toEqual(backends.map((backend,index)=>({id:backend.backendId,label:backend.name,selected:index===0})));
  for(const backend of backends){expect(button(activeRoot(tree),backend.name)).toBeDefined();expect(button(activeRoot(tree),`Edit alias for ${backend.name}`)).toBeDefined();}
  await act(async()=>button(activeRoot(tree),'Add workstation').props.onPress());
  expect(button(activeRoot(tree),'Scan pairing QR')).toBeDefined();
  expect(activeRoot(tree).findByProps({accessibilityLabel:'Pairing invitation'})).toBeDefined();
  expect(button(activeRoot(tree),'Pair this backend')).toBeDefined();expectNoBanner();
  expect(JSON.parse((await AsyncStorage.getItem('backends'))!)).toEqual(backends);
 }finally{await act(async()=>tree.unmount());}
});
