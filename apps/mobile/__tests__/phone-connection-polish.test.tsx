import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {Text} from 'react-native';
import {PhoneToolsSettings} from '../components/phone-tools-settings';
import {KeepConnectedSettings} from '../components/keep-connected-settings';
import type {PhoneToolsState} from '../phone-tools';
import type {KeepConnectedState} from '../keep-connected';
jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-reanimated',()=>({__esModule:true,default:{View:require('react-native').View},LinearTransition:{duration:()=>({reduceMotion:()=>({})})},ReduceMotion:{System:'system'}}));
let tree:Renderer.ReactTestRenderer;
const phone=(patch:Partial<PhoneToolsState>={}):PhoneToolsState=>({enabled:false,busy:false,error:'',supported:true,permissions:'Not checked',toggle:jest.fn(async()=>{}),refresh:jest.fn(async()=>{}),requestPermissions:jest.fn(async()=>{}),...patch});
const connection=(patch:Partial<KeepConnectedState>={}):KeepConnectedState=>({enabled:false,running:false,status:'off',batteryRestricted:true,busy:false,error:'',supported:true,canEnable:true,toggle:jest.fn(async()=>{}),refresh:jest.fn(async()=>{}),openBatterySettings:jest.fn(async()=>{}),...patch});
async function mount(element:React.ReactElement){await act(async()=>{tree=Renderer.create(element);});}
const control=(label:string)=>tree.root.findAll(node=>node.props.accessibilityLabel===label&&typeof node.props.onPress==='function')[0];
const text=()=>tree.root.findAllByType(Text).map(node=>node.props.children).flat(Infinity).filter(value=>typeof value==='string').join(' ');
afterEach(async()=>{if(tree)await act(async()=>tree.unmount());});
test('phone consent facts remain visible while optional explanation is disclosed independently',async()=>{
 const value=phone();await mount(<PhoneToolsSettings state={value}/>);
 for(const fact of ['Off · foreground only','without asking for each command','calendar, contacts and camera','connected workstation','configured model','chat history','Denied permissions'])expect(text()).toContain(fact);
 expect(text()).not.toContain('Some actions open');expect(control('About phone tools').props.accessibilityState.expanded).toBe(false);
 await act(async()=>control('About phone tools').props.onPress());expect(text()).toContain('Some actions open');expect(control('About phone tools').props.accessibilityState.expanded).toBe(true);
 expect(value.toggle).not.toHaveBeenCalled();
 await act(async()=>control('About phone tools').props.onPress());expect(text()).not.toContain('Some actions open');
});
test('connection keeps notification, battery cost, foreground boundary and battery action visible before enabling',async()=>{
 const value=connection();await mount(<KeepConnectedSettings state={value}/>);
 for(const fact of ['persistent Android notification','uses more battery','CPU awake','Phone tools still require Bob in the foreground','Battery restrictions may apply'])expect(text()).toContain(fact);
 expect(text()).not.toContain('force-stop');expect(control('Connection help').props.accessibilityState.expanded).toBe(false);
 await act(async()=>{control('Keep connected battery settings').props.onPress();control('Refresh connection status').props.onPress();control('Enable keep connected').props.onPress();});
 expect(value.openBatterySettings).toHaveBeenCalledTimes(1);expect(value.refresh).toHaveBeenCalledTimes(1);expect(value.toggle).toHaveBeenCalledTimes(1);
 await act(async()=>control('Connection help').props.onPress());expect(text()).toContain('Tailscale');expect(text()).toContain('force-stop');expect(text()).toContain('Reopen Bob');expect(control('Connection help').props.accessibilityState.expanded).toBe(true);
});
test.each(['connecting','connected','reconnecting','attention','off'] as const)('enabled connection status %s remains a live announcement with Disable available',async status=>{
 await mount(<KeepConnectedSettings state={connection({enabled:true,canEnable:false,status})}/>);
 const expected={connecting:'Connecting',connected:'Connected',reconnecting:'Offline · reconnecting',attention:'Needs attention',off:'Paused · open a conversation to resume'}[status];
 expect(tree.root.findAllByType(Text).some(node=>node.props.children===expected&&node.props.accessibilityLiveRegion==='polite')).toBe(true);
 expect(control('Disable keep connected').props.accessibilityState).toMatchObject({checked:true,disabled:false});
});
test('connection preserves enable guards, errors, busy state and unsupported explanation',async()=>{
 await mount(<KeepConnectedSettings state={connection({canEnable:false,error:'Pair this phone again.'})}/>);
 expect(control('Enable keep connected').props.disabled).toBe(true);expect(text()).toContain('Select a workstation');
 expect(tree.root.findAllByType(Text).some(node=>node.props.children==='Pair this phone again.'&&node.props.accessibilityLiveRegion==='polite')).toBe(true);
 await act(async()=>tree.update(<KeepConnectedSettings state={connection({enabled:true,busy:true})}/>));
 expect(control('Disable keep connected').props.accessibilityState).toMatchObject({checked:true,busy:true,disabled:true});expect(control('Refresh connection status').props.disabled).toBe(true);
 await act(async()=>tree.update(<KeepConnectedSettings state={connection({supported:false})}/>));
 expect(control('Enable keep connected').props.disabled).toBe(true);expect(text()).toContain('requires the updated Android app');expect(control('Keep connected battery settings')).toBeUndefined();
});
