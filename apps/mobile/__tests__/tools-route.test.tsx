jest.mock('react-native-reanimated',()=>({__esModule:true,default:{View:require('react-native').View,createAnimatedComponent:(component:any)=>component},LinearTransition:{duration:(duration:number)=>({reduceMotion:(reduceMotion:string)=>({duration,reduceMotion})})},ReduceMotion:{System:'system'},cancelAnimation:jest.fn(),useSharedValue:(value:any)=>require('react').useRef({value}).current,useDerivedValue:(fn:any)=>({get value(){return fn();}}),useFrameCallback:()=>require('react').useRef({setActive:jest.fn()}).current,useAnimatedProps:(fn:any)=>fn(),useAnimatedRef:()=>{const ref=require('react').useRef(null);return require('react').useMemo(()=>{const callback:any=(value:any)=>{ref.current=value;};Object.defineProperty(callback,'current',{get:()=>ref.current});return callback;},[]);},measure:()=>null,useAnimatedStyle:(read:any)=>new Proxy({},{get:(_target,key)=>read()[key],ownKeys:()=>Reflect.ownKeys(read()),getOwnPropertyDescriptor:()=>({enumerable:true,configurable:true})}),withSpring:(value:any)=>value,withTiming:(value:any)=>value,Easing:{out:(value:any)=>value,cubic:jest.fn()}}));
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {AppState,NativeModules,Text,View} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import {AgentsScreen} from '../components/agents-screen';
import {ChatNavigation} from '../components/chat-navigation';
import {ToolsScreen} from '../components/tools-screen';
import App from '../App';

jest.mock('react-native-get-random-values',()=>({}));
jest.mock('react-native/Libraries/AppState/AppState',()=>({__esModule:true,default:{currentState:'active',addEventListener:jest.fn(()=>({remove:jest.fn()}))}}));
jest.mock('../global.css',()=>({}));
jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-svg',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-sse',()=>jest.fn(()=>({addEventListener:jest.fn(),close:jest.fn(),open:jest.fn()})));
jest.mock('uuid',()=>({v4:()=>'5aaee20e-e260-4403-80da-b97ce80664a1'}));
jest.mock('../components/ui/button',()=>({Button:require('react-native').Pressable}));
jest.mock('../components/ui/text',()=>({Text:require('react-native').Text,TextClassContext:require('react').createContext(undefined)}));
jest.mock('react-native-safe-area-context',()=>({SafeAreaProvider:require('react-native').View,SafeAreaView:require('react-native').View,useSafeAreaInsets:jest.fn(()=>({top:0,bottom:0,left:0,right:0}))}));
jest.mock('react-native-keychain',()=>({getGenericPassword:jest.fn(async()=>false)}));
jest.mock('@react-native-async-storage/async-storage',()=>{const values=new Map();return{getItem:jest.fn(async(key:string)=>values.get(key)??null),setItem:jest.fn(async(key:string,value:string)=>{values.set(key,value);}),removeItem:jest.fn(async(key:string)=>{values.delete(key);}),getMany:jest.fn(async(keys:string[])=>Object.fromEntries(keys.map(key=>[key,values.get(key)??null]))),setMany:jest.fn(async(items:Record<string,string>)=>{for(const [key,value] of Object.entries(items))values.set(key,value);}),removeMany:jest.fn(async(keys:string[])=>{for(const key of keys)values.delete(key);}),getAllKeys:jest.fn(async()=>Array.from(values.keys())),clear:jest.fn(async()=>values.clear())};});

const activeRoot=(tree:Renderer.ReactTestRenderer)=>tree.root.findAll(node=>node.type===View&&typeof node.props.testID==='string'&&node.props.testID.startsWith('session-host:')&&node.props.pointerEvents==='auto')[0]??tree.root;
const openTools=async(tree:Renderer.ReactTestRenderer)=>{
 const agents=activeRoot(tree).findAllByType(AgentsScreen).find(node=>node.props.visible);
 if(agents?.props.currentSessionId)await act(async()=>agents.props.onOpenSession(agents.props.currentSessionId));
 await act(async()=>activeRoot(tree).findByProps({accessibilityLabel:'Back to Sessions'}).props.onPress());
 const nav=activeRoot(tree).findAllByType(ChatNavigation).find(node=>node.props.showTrigger!==false)!;
 if(!nav.props.open)await act(async()=>activeRoot(tree).findByProps({accessibilityLabel:'Menu'}).props.onPress());
 await act(async()=>tree.root.findByProps({testID:'overlay-active'}).findAllByProps({testID:'chat-navigation-sheet'}).at(-1)!.findAll(node=>node.props.accessibilityLabel==='Tools'&&typeof node.props.onPress==='function')[0].props.onPress());
};
const press=(root:Renderer.ReactTestInstance,label:string)=>act(async()=>root.findAll(node=>node.props.accessibilityLabel===label&&typeof node.props.onPress==='function')[0].props.onPress());
const allText=(root:Renderer.ReactTestInstance)=>root.findAllByType(Text).map(node=>React.Children.toArray(node.props.children).filter(child=>typeof child==='string'||typeof child==='number').join('')).join(' ');

beforeEach(async()=>{await AsyncStorage.clear();});
afterEach(()=>jest.restoreAllMocks());

test('actual App Tools route exposes Extensions and MCP tabs and auto-detects dynamic backend entries on foreground return without writes',async()=>{
 const listeners=new Set<(state:string)=>void>();
 (AppState.addEventListener as jest.Mock).mockImplementation((event:string,cb:(state:string)=>void)=>{
  if(event==='change')listeners.add(cb);
  return {remove:()=>{listeners.delete(cb);}};
 });
 (AppState as {currentState:string}).currentState='active';
 const backend={backendId:'11111111-1111-4111-8111-111111111111',endpoint:'https://test.ts.net',name:'Test workstation'};
 await AsyncStorage.setItem('backends',JSON.stringify([backend]));
 await AsyncStorage.setItem('selection',JSON.stringify({backendId:backend.backendId,chat:7}));
 (Keychain.getGenericPassword as jest.Mock).mockResolvedValue({username:'test-device',password:'test-token'});
 NativeModules.BobPlatform={takeNotificationTarget:jest.fn(async()=>null),addListener:jest.fn(),removeListeners:jest.fn()};
 NativeModules.BobNotifications={};NativeModules.BobFiles={};delete NativeModules.BobOutbox;
 let modules=[{id:'coding',name:'coding-tools',packageName:'@bob-local/coding',version:'0.1.0',durable:'1.5.1',dependencies:{},requires:[],available:true,installed:true,registered:true,defaultSelected:true,selected:true}];
 let connections=[{id:'docs',endpoint:'https://docs.example/mcp',allowedTools:['read_doc'],enabled:false}];
 const fetcher=jest.spyOn(globalThis,'fetch').mockImplementation(async(input:any)=>{
  const url=String(input);
  const data=url.endsWith('/modules')?modules:url.endsWith('/mcp-connections')?connections:url.includes('/history')?{backendId:backend.backendId,conversationId:7,coverage:'stored-entries',items:[]}:url.endsWith('/chats')?{items:[{id:7,meta:{title:'Tools route chat'}}]}:url.endsWith('/updates')?{enabled:false}:[];
  return {ok:true,status:200,json:async()=>data} as Response;
 });
 let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<App/>);});
  await openTools(tree);
  const tools=()=>activeRoot(tree).findByType(ToolsScreen);
  expect(tools().findAllByProps({accessibilityLabel:'Extensions'}).length).toBeGreaterThan(0);
  expect(tools().findAllByProps({accessibilityLabel:'MCP'}).length).toBeGreaterThan(0);
  expect(tools().findAllByProps({accessibilityLabel:'Details for Coding'}).length).toBeGreaterThan(0);
  // Add a dynamic unknown custom extension and MCP server on the backend while Tools is open.
  modules=[...modules,{id:'custom-weather',name:'acme.weather',packageName:'bob-weather',version:'0.2.0',durable:'1.5.1',dependencies:{},requires:[],available:true,installed:true,registered:true,defaultSelected:false,selected:false}];
  connections=[...connections,{id:'github-mcp',endpoint:'https://github.example/mcp',allowedTools:['get_issue'],enabled:false}];
  await act(async()=>{(AppState as {currentState:string}).currentState='background';for(const cb of listeners)cb('background');});
  await act(async()=>{(AppState as {currentState:string}).currentState='active';for(const cb of listeners)cb('active');});
  expect(tools().findAllByProps({accessibilityLabel:'Details for Acme weather'}).length).toBeGreaterThan(0);
  expect(allText(tools())).toContain('Off in this chat');
  await press(tools(),'MCP');
  expect(tools().findAllByProps({accessibilityLabel:'Details for MCP server github-mcp'}).length).toBeGreaterThan(0);
  expect(allText(tools())).toContain('Disabled · 1 allowed tool');
  expect(fetcher.mock.calls.filter(([,init])=>init?.method&&init.method!=='GET')).toHaveLength(0);
 }finally{if(tree)await act(async()=>tree.unmount());}
});
