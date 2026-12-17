jest.mock('@react-native-async-storage/async-storage',()=>{
 const store=new Map<string,string>();
 return {
  getItem:jest.fn(async(k:string)=>store.get(k)??null),
  setItem:jest.fn(async(k:string,v:string)=>{store.set(k,v);}),
  removeItem:jest.fn(async(k:string)=>{store.delete(k);}),
  clear:jest.fn(async()=>{store.clear();}),
 };
});
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {StyleSheet} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {CodexLimitsButton,codexCacheKey} from '../components/codex-limits';
import {ThemeContext,tokens} from '../theme-context';

const ok=(fiveHour=84,weekly=61)=>({status:'ok',windows:[{minutes:300,remaining:fiveHour,resetsAt:1900000000},{minutes:10080,remaining:weekly,resetsAt:1900500000}]});
const button=(tree:Renderer.ReactTestRenderer,label:string)=>tree.root.findAll(n=>n.props.accessibilityLabel===label&&typeof n.props.onPress==='function')[0];
const text=(tree:Renderer.ReactTestRenderer)=>tree.root.findAll(n=>n.props.children!==undefined).map(n=>React.Children.toArray(n.props.children).filter(c=>typeof c==='string'||typeof c==='number').join('')).join(' ');

beforeEach(async()=>{await AsyncStorage.clear();});

test('Codex limits distinguish subscription quota from conversation context and show truthful session-local refresh time',async()=>{
 const request=jest.fn(async()=>ok(72.5,48));let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<CodexLimitsButton scope="session-fresh" workstation="Dev Box" request={request}/>);});
 try{
  expect(button(tree,'Codex usage limits').props.accessibilityValue.text).toBe('5-hour 72.5% left, Weekly 48% left');
  await act(async()=>button(tree,'Codex usage limits').props.onPress());
  const content=text(tree);
  expect(content).toContain('Codex CLI account · Dev Box');
  expect(content).toContain('Subscription quota remaining — separate from conversation context window.');
  expect(content).toContain('Outer ring: Weekly · Inner ring: 5-hour');
  expect(content).toContain('Last checked');
  expect(content).toContain('This session');
  expect(StyleSheet.flatten(button(tree,'Refresh Codex limits').props.style).minHeight).toBe(48);
  expect(StyleSheet.flatten(button(tree,'Close Codex limits').props.style).minHeight).toBe(48);
 }finally{await act(async()=>tree.unmount());}
});

test('transient failure preserves stale reading only within same workstation, labels it stale, and makes no false sign-out assumption',async()=>{
 let fail=false;
 const request=jest.fn(async()=>fail?{status:'unavailable'}:ok(88,52));
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<CodexLimitsButton scope="ws-a" workstation="Box A" request={request}/>);});
 try{
  await act(async()=>button(tree,'Codex usage limits').props.onPress());
  fail=true;
  await act(async()=>button(tree,'Refresh Codex limits').props.onPress());
  const staleContent=text(tree);
  expect(staleContent).toContain('Stale reading · Showing last successful refresh for this workstation');
  expect(staleContent).toContain('88% left');
  expect(staleContent).toContain('Could not read limits from Codex CLI on this workstation.');
  expect(staleContent).toContain('Check the workstation connection or Codex CLI, then retry.');
  expect(staleContent.toLowerCase()).not.toContain('signed out');
  expect(button(tree,'Codex usage limits').props.accessibilityValue.text).toBe('5-hour 88% left, Weekly 52% left (stale)');
  expect(tree.root.findByProps({testID:'codex-error-notice'}).props.accessibilityLiveRegion).toBe('polite');
  expect(StyleSheet.flatten(button(tree,'Retry Codex limits').props.style).minHeight).toBe(48);
  // Switching workstation without external key must never carry over Box A's stale reading.
  const otherRequest=jest.fn(async()=>({status:'unavailable'}));
  await act(async()=>{tree.update(<CodexLimitsButton scope="ws-b" workstation="Box B" request={otherRequest}/>);});
  expect(button(tree,'Codex usage limits').props.accessibilityValue.text).toBe('No quota reading yet');
  await act(async()=>button(tree,'Codex usage limits').props.onPress());
  expect(text(tree)).not.toContain('88% left');
  expect(text(tree)).not.toContain('Stale reading');
 }finally{await act(async()=>tree.unmount());}
});

test('explicit signed-out clears cached reading while hydrated cache distinguishes earlier session from current session',async()=>{
 const scope='cached-then-signout',key=codexCacheKey(scope);
 await AsyncStorage.setItem(key,JSON.stringify({checkedAt:Date.now()-120_000,windows:[{minutes:300,remaining:64},{minutes:10080,remaining:30}]}));
 let resolve!:((v:unknown)=>void);
 const request=jest.fn(()=>new Promise(r=>{resolve=r;}));
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<CodexLimitsButton scope={scope} workstation="Studio" request={request}/>);});
 try{
  await act(async()=>button(tree,'Codex usage limits').props.onPress());
  expect(text(tree)).toContain('Saved from earlier session');
  expect(text(tree)).toContain('Refreshing…');
  await act(async()=>resolve({status:'signed-out'}));
  expect(text(tree)).toContain('Codex CLI is signed out on this workstation.');
  expect(text(tree)).toContain('Sign in to Codex CLI on this workstation, then retry.');
  expect(text(tree)).not.toContain('64% left');
  expect(await AsyncStorage.getItem(key)).toBeNull();
 }finally{await act(async()=>tree.unmount());}
});

test.each(['light','dark'] as const)('Codex timeout shows actionable next step and preserves 48dp targets in %s theme',async(scheme)=>{
 jest.useFakeTimers();
 const request=jest.fn(()=>new Promise(()=>{}));
 let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<ThemeContext.Provider value={tokens[scheme]}><CodexLimitsButton scope={`timeout-${scheme}`} request={request}/></ThemeContext.Provider>);});
  await act(async()=>button(tree,'Codex usage limits').props.onPress());
  await act(async()=>jest.advanceTimersByTime(15000));
  const content=text(tree);
  expect(content).toContain('Checking Codex limits timed out.');
  expect(content).toContain('Check that this workstation is reachable, then retry.');
  expect(StyleSheet.flatten(button(tree,'Retry Codex limits').props.style).minHeight).toBe(48);
 }finally{await act(async()=>tree?.unmount());jest.useRealTimers();}
});
