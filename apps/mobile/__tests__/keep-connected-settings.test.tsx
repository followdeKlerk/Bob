import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {Text} from 'react-native';
import {KeepConnectedSettings} from '../components/keep-connected-settings';
import type {KeepConnectedState} from '../keep-connected';
jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-reanimated',()=>({__esModule:true,default:{View:require('react-native').View},LinearTransition:{duration:()=>({reduceMotion:()=>({})})},ReduceMotion:{System:'system'}}));
let tree:Renderer.ReactTestRenderer|undefined;
const state=(patch:Partial<KeepConnectedState>={}):KeepConnectedState=>({enabled:false,running:false,status:'off',batteryRestricted:true,busy:false,error:'',supported:true,canEnable:true,toggle:jest.fn(async()=>{}),refresh:jest.fn(async()=>{}),openBatterySettings:jest.fn(async()=>{}),...patch});
const control=(label:string)=>tree!.root.findAll(node=>node.props.accessibilityLabel===label&&typeof node.props.onPress==='function')[0];
const text=()=>tree!.root.findAllByType(Text).map(node=>node.props.children).filter(value=>typeof value==='string').join(' ');
async function mount(value:KeepConnectedState){await act(async()=>{tree=Renderer.create(<KeepConnectedSettings state={value}/>);});}
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;});
test('accessible opt-in has normal-flow battery and refresh controls and honest locked-phone boundaries',async()=>{
 const value=state();await mount(value);expect(control('Enable keep connected').props.accessibilityRole).toBe('switch');expect(control('Enable keep connected').props.accessibilityState.checked).toBe(false);
 await act(async()=>{control('Enable keep connected').props.onPress();control('Keep connected battery settings').props.onPress();control('Refresh connection status').props.onPress();});expect(value.toggle).toHaveBeenCalledTimes(1);expect(value.openBatterySettings).toHaveBeenCalledTimes(1);expect(value.refresh).toHaveBeenCalledTimes(1);
 const notice=[
  'Keeps the selected chat streaming in the background or while locked.',
  'Requires a persistent Android notification',
  'uses more battery to keep the CPU awake.',
  'Phone tools still require Bob in the foreground.',
 ];
 const details=[
  'Returning to Bob uses the stream already running, without a deliberate disconnect or fresh chat reload.',
  'The screen can still turn off.',
  'allow unrestricted background use for Bob and, if you use Tailscale, Tailscale too.',
  'Phone makers may have additional battery restrictions.',
  'Android, force-stop, a lost network or a stopped VPN can interrupt the stream.',
  'Real interruptions reconnect automatically.',
  'Reopen Bob if Android stops its process.',
 ];
 for(const copy of notice)expect(text()).toContain(copy);
 expect(text()).toContain('Battery restrictions may apply');
 expect(control('Connection help').props.accessibilityRole).toBe('button');
 expect(control('Connection help').props.accessibilityState.expanded).toBe(false);
 for(const copy of details)expect(text()).not.toContain(copy);
 await act(async()=>{control('Connection help').props.onPress();});
 expect(control('Connection help').props.accessibilityState.expanded).toBe(true);
 for(const copy of [...notice,...details])expect(text()).toContain(copy);
 await act(async()=>{control('Connection help').props.onPress();});
 expect(control('Connection help').props.accessibilityState.expanded).toBe(false);
 for(const copy of notice)expect(text()).toContain(copy);
 for(const copy of details)expect(text()).not.toContain(copy);
 expect(value.toggle).toHaveBeenCalledTimes(1);expect(value.openBatterySettings).toHaveBeenCalledTimes(1);expect(value.refresh).toHaveBeenCalledTimes(1);
});
test('enabled connection and errors are announced, with busy controls disabled',async()=>{
 await mount(state({enabled:true,running:true,status:'reconnecting',busy:true,error:'Pair this phone again.'}));expect(control('Disable keep connected').props.accessibilityState).toMatchObject({checked:true,disabled:true,busy:true});expect(text()).toContain('Offline · reconnecting');expect(control('Refresh connection status').props.disabled).toBe(true);
 expect(tree!.root.findAllByType(Text).some(node=>node.props.children==='Pair this phone again.'&&node.props.accessibilityLiveRegion==='polite')).toBe(true);
});
test('no conversation cannot enable but existing opt-in remains possible to turn off',async()=>{
 await mount(state({canEnable:false}));expect(control('Enable keep connected').props.disabled).toBe(true);expect(text()).toContain('open a conversation before enabling');await act(async()=>tree!.update(<KeepConnectedSettings state={state({canEnable:false,enabled:true})}/>));expect(control('Disable keep connected').props.disabled).toBe(false);expect(text()).toContain('Paused · open a conversation');
});
test('unsupported app explains the Android requirement and has no battery/refresh actions',async()=>{
 await mount(state({supported:false}));expect(control('Enable keep connected').props.disabled).toBe(true);expect(text()).toContain('updated Android app');expect(control('Keep connected battery settings')).toBeUndefined();expect(control('Refresh connection status')).toBeUndefined();
});

test('accepted launch shows Connecting before Android publishes the foreground service',async()=>{
 await mount(state({enabled:true,running:false,status:'connecting'}));expect(text()).toContain('Connecting');expect(text()).not.toContain('Paused ·');
});

test('shows workstation connection summary and opt-in safe diagnostic details when provided',async()=>{
 await act(async()=>{
  tree=Renderer.create(<KeepConnectedSettings state={state()} workstation={{name:'Home PC',health:{tone:'warning',badge:'Offline',rowDetail:'Selected · backend unreachable',summary:'Bob cannot reach this workstation right now.',nextStep:'Check Tailscale on both devices.',safeDetail:'Backend HTTPS stream unreachable'}}}/>);
 });
 expect(tree!.root.findByProps({testID:'workstation-connection-card'})).toBeDefined();
 expect(text()).toContain('Home PC');
 expect(text()).toContain('Offline');
 expect(text()).toContain('Check Tailscale on both devices.');
 expect(text()).not.toContain('60020–60027');
 const toggle=control('Connection diagnostic details');
 expect(toggle.props.accessibilityState.expanded).toBe(false);
 await act(async()=>{toggle.props.onPress();});
 expect(control('Connection diagnostic details').props.accessibilityState.expanded).toBe(true);
 expect(text()).toContain('Backend HTTPS stream unreachable');
 expect(text()).toContain('60020–60027');
});
