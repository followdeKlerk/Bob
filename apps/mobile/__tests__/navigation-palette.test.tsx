jest.mock('react-native-reanimated',()=>({__esModule:true,default:{View:require('react-native').View,createAnimatedComponent:(component:any)=>component},LinearTransition:{duration:(duration:number)=>({reduceMotion:(reduceMotion:string)=>({duration,reduceMotion})})},ReduceMotion:{System:'system'},cancelAnimation:jest.fn(),useSharedValue:(value:any)=>require('react').useRef({value}).current,useDerivedValue:(fn:any)=>({get value(){return fn();}}),useFrameCallback:()=>require('react').useRef({setActive:jest.fn()}).current,useAnimatedProps:(fn:any)=>fn(),useAnimatedRef:()=>{const ref=require('react').useRef(null);return require('react').useMemo(()=>{const callback:any=(value:any)=>{ref.current=value;};Object.defineProperty(callback,'current',{get:()=>ref.current});return callback;},[]);},measure:()=>null,useAnimatedStyle:(read:any)=>new Proxy({},{get:(_target,key)=>read()[key],ownKeys:()=>Reflect.ownKeys(read()),getOwnPropertyDescriptor:()=>({enumerable:true,configurable:true})}),withSpring:(value:any)=>value,withTiming:(value:any)=>value,Easing:{out:(value:any)=>value,cubic:jest.fn()}}));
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

import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {Keyboard,Modal,NativeModules,StyleSheet,Text,View} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import {filterSettingsRoutes,resolveNavigationActions,SETTINGS_ROUTES,type NavigationContext} from '../navigation-catalog';
import {SETTINGS_PAGES} from '../settings-routes';
import {SettingsHome} from '../components/settings-home';
import {CommandPalette} from '../components/command-palette';
import {AgentsScreen} from '../components/agents-screen';
import {ToolsScreen} from '../components/tools-screen';
import {ThemeContext,PreferenceContext,tokens} from '../theme-context';
import App from '../App';

const activeRoot=(tree:Renderer.ReactTestRenderer)=>tree.root.findAll(node=>node.type===View&&typeof node.props.testID==='string'&&node.props.testID.startsWith('session-host:')&&node.props.pointerEvents==='auto')[0]??tree.root;
const button=(root:Renderer.ReactTestInstance,label:string)=>root.findAll(node=>node.props?.accessibilityLabel===label&&typeof node.props?.onPress==='function')[0];
const allText=(root:Renderer.ReactTestInstance)=>root.findAllByType(Text).map(node=>React.Children.toArray(node.props.children).filter(child=>typeof child==='string'||typeof child==='number').join('')).join(' ');

const writableContext:NavigationContext={
 hasBackend:true,
 hasChat:true,
 readOnly:false,
 ordinaryChat:true,
 terminalSupported:true,
 skillsAllowed:true,
 currentScreen:'Agents',
};

beforeEach(async()=>{await AsyncStorage.clear();});
afterEach(()=>jest.restoreAllMocks());

test('shared catalog aligns with SETTINGS_PAGES and enforces disabled and read-only boundaries',()=>{
 for(const page of SETTINGS_PAGES){
  expect(SETTINGS_ROUTES.some(route=>route.id===page)).toBe(true);
 }
 expect(filterSettingsRoutes('theme',false).map(r=>r.id)).toEqual(['Appearance']);
 expect(filterSettingsRoutes('gps',false).map(r=>r.id)).toEqual(['Phone & location']);
 expect(filterSettingsRoutes('gps',true)).toEqual([]);

 const readOnlyActions=resolveNavigationActions({...writableContext,readOnly:true,ordinaryChat:false,terminalSupported:false,skillsAllowed:false});
 expect(readOnlyActions.some(a=>a.id==='Phone & location')).toBe(false);
 expect(readOnlyActions.find(a=>a.id==='Terminal')).toMatchObject({disabled:true,disabledReason:'Read-only conversation'});
 expect(readOnlyActions.find(a=>a.id==='Skills')).toMatchObject({disabled:true,disabledReason:'Read-only conversation'});

 const offlineActions=resolveNavigationActions({...writableContext,hasBackend:false,hasChat:false,terminalSupported:false});
 expect(offlineActions.find(a=>a.id==='Notes')).toMatchObject({disabled:true,disabledReason:'Connect a workstation first'});
 expect(offlineActions.find(a=>a.id==='Workstations')).toMatchObject({disabled:false});
 expect(offlineActions.find(a=>a.id==='Settings')).toMatchObject({disabled:false});
});

test.each(['light','dark'] as const)('%s SettingsHome search filters shared routes, honors read-only, and opens without mutating',async scheme=>{
 const open=jest.fn();
 let tree!:Renderer.ReactTestRenderer;
 const render=(readOnly:boolean)=>(
  <ThemeContext.Provider value={tokens[scheme]}>
   <PreferenceContext.Provider value={{preference:scheme,setPreference:async()=>{},storageError:''}}>
    <SettingsHome readOnly={readOnly} onOpen={open}/>
   </PreferenceContext.Provider>
  </ThemeContext.Provider>
 );
 await act(async()=>{tree=Renderer.create(render(false));});
 try{
  const field=tree.root.findByProps({accessibilityLabel:'Search settings'});
  act(()=>field.props.onChangeText('cache'));
  expect(button(tree.root,'Storage & cache')).toBeDefined();
  expect(button(tree.root,'Appearance')).toBeUndefined();
  const clear=button(tree.root,'Clear settings search');
  expect(StyleSheet.flatten(clear.props.style)).toMatchObject({minWidth:48,minHeight:48});
  act(()=>button(tree.root,'Storage & cache').props.onPress());
  expect(open).toHaveBeenCalledWith('Storage & cache');

  act(()=>field.props.onChangeText('gps'));
  expect(button(tree.root,'Phone & location')).toBeDefined();
  await act(async()=>tree.update(render(true)));
  expect(button(tree.root,'Phone & location')).toBeUndefined();
  expect(allText(tree.root)).toContain('No matching settings');

  act(()=>button(tree.root,'Clear settings search').props.onPress());
  expect(button(tree.root,'Appearance')).toBeDefined();
  expect(button(tree.root,'Phone & location')).toBeUndefined();
 }finally{await act(async()=>tree.unmount());}
});

test.each(['light','dark'] as const)('%s CommandPalette filters, blocks disabled actions, and supports keyboard/Back dismiss',async scheme=>{
 const onClose=jest.fn(),onSelect=jest.fn();
 const dismiss=jest.spyOn(Keyboard,'dismiss').mockImplementation(()=>{});
 let tree!:Renderer.ReactTestRenderer;
 const readOnlyCtx:NavigationContext={...writableContext,readOnly:true,ordinaryChat:false,terminalSupported:false,terminalDisabledReason:'Read-only conversation',skillsAllowed:false};
 await act(async()=>{
  tree=Renderer.create(
   <ThemeContext.Provider value={tokens[scheme]}>
    <CommandPalette open initialQuery="term" context={readOnlyCtx} onClose={onClose} onSelect={onSelect}/>
   </ThemeContext.Provider>
  );
 });
 try{
  const sheet=tree.root.findByProps({testID:'command-palette-sheet'});
  expect(sheet.props.accessibilityViewIsModal).toBe(true);
  const field=tree.root.findByProps({accessibilityLabel:'Search destinations and settings'});
  expect(field.props.value).toBe('term');

  const terminalRow=tree.root.findByProps({testID:'palette-action-Terminal'});
  expect(terminalRow.props.disabled).toBe(true);
  expect(terminalRow.props.accessibilityState).toMatchObject({disabled:true});
  expect(StyleSheet.flatten(terminalRow.props.style).minHeight).toBeGreaterThanOrEqual(48);
  expect(allText(terminalRow)).toContain('Read-only conversation');
  act(()=>terminalRow.props.onPress());
  expect(onSelect).not.toHaveBeenCalled();

  act(()=>field.props.onChangeText('location'));
  expect(tree.root.findAllByProps({testID:'palette-action-Phone & location'})).toHaveLength(0);
  expect(allText(sheet)).toContain('No matching destinations');

  act(()=>field.props.onChangeText('voice'));
  const voiceRow=tree.root.findByProps({testID:'palette-action-Voice'});
  expect(voiceRow.props.disabled).toBe(false);
  expect(voiceRow.findAllByType(Text).every(t=>!t.props.numberOfLines&&t.props.allowFontScaling!==false)).toBe(true);
  act(()=>voiceRow.props.onPress());
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onSelect).toHaveBeenCalledWith('Voice');

  const modal=tree.root.findByType(Modal);
  act(()=>modal.props.onRequestClose());
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(dismiss).toHaveBeenCalled();
 }finally{await act(async()=>tree.unmount());}
});

test('real App navigation from Sessions CommandPalette reaches Settings subpages and Tools MCP without writes',async()=>{
 const backend={backendId:'33333333-3333-4333-8333-333333333333',endpoint:'https://test.ts.net',name:'Palette workstation'};
 await AsyncStorage.setItem('backends',JSON.stringify([backend]));
 await AsyncStorage.setItem('selection',JSON.stringify({backendId:backend.backendId,chat:7}));
 (Keychain.getGenericPassword as jest.Mock).mockResolvedValue({username:'test-device',password:'test-token'});
 NativeModules.BobPlatform={takeNotificationTarget:jest.fn(async()=>null),addListener:jest.fn(),removeListeners:jest.fn()};
 NativeModules.BobNotifications={};NativeModules.BobFiles={};delete NativeModules.BobOutbox;
 const fetcher=jest.spyOn(globalThis,'fetch').mockImplementation(async(input:any)=>{
  const url=String(input);
  const data=url.endsWith('/modules')?[{id:'coding',name:'coding-tools',packageName:'@bob-local/coding',version:'0.1.0',durable:'1.5.1',dependencies:{},requires:[],available:true,installed:true,registered:true,defaultSelected:true,selected:true}]
   :url.endsWith('/mcp-connections')?[{id:'docs',endpoint:'https://docs.example/mcp',allowedTools:['read_doc'],enabled:false}]
   :url.endsWith('/configure')?{profile:'ordinary'}
   :url.includes('/history')?{backendId:backend.backendId,conversationId:7,coverage:'stored-entries',items:[]}
   :url.endsWith('/chats')?{items:[{id:7,meta:{title:'Palette chat'}}]}
   :url.endsWith('/updates')?{enabled:false}
   :[];
  return {ok:true,status:200,json:async()=>data} as Response;
 });
 let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<App/>);});
  // Ensure we are on Sessions.
  const backToSessions=button(activeRoot(tree),'Back to Sessions');
  if(backToSessions)await act(async()=>backToSessions.props.onPress());
  expect(activeRoot(tree).findByType(AgentsScreen).props.visible).toBe(true);

  // 1. Open Command Palette from the Menu and route directly to Voice settings.
  expect(activeRoot(tree).findAllByProps({testID:'sessions-command-palette-trigger'})).toHaveLength(0);
  await act(async()=>button(activeRoot(tree),'Menu').props.onPress());
  await act(async()=>button(tree.root,'Search destinations').props.onPress());
  const overlay=()=>tree.root.findByProps({testID:'overlay-active'});
  const paletteField=overlay().findByProps({accessibilityLabel:'Search destinations and settings'});
  await act(async()=>paletteField.props.onChangeText('voice'));
  await act(async()=>overlay().findByProps({testID:'palette-action-Voice'}).props.onPress());
  expect(allText(activeRoot(tree))).toContain('Voice & speed');

  // Back returns to Sessions.
  await act(async()=>button(activeRoot(tree),'Back to previous menu').props.onPress());
  expect(activeRoot(tree).findByType(AgentsScreen).props.visible).toBe(true);

  // 2. Preserve Sessions title search, then hand off query to Command Palette for MCP servers.
  await act(async()=>button(activeRoot(tree),'Open session search').props.onPress());
  const sessionSearch=activeRoot(tree).findByProps({accessibilityLabel:'Search sessions'});
  await act(async()=>sessionSearch.props.onChangeText('mcp'));
  await act(async()=>button(activeRoot(tree),'Search screens and settings').props.onPress());
  const handoffField=overlay().findByProps({accessibilityLabel:'Search destinations and settings'});
  expect(handoffField.props.value).toBe('mcp');
  await act(async()=>overlay().findByProps({testID:'palette-action-MCP'}).props.onPress());
  const tools=activeRoot(tree).findByType(ToolsScreen);
  expect(tools.props.page).toBe('connections');

  // Zero write requests were issued during navigation.
  expect(fetcher.mock.calls.filter(([,init])=>init?.method&&init.method!=='GET')).toHaveLength(0);
 }finally{if(tree)await act(async()=>tree.unmount());}
});
