import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {AccessibilityInfo,AppState,StyleSheet} from 'react-native';
import {useFrameCallback,useSharedValue} from 'react-native-reanimated';
import {LinearGradient,Stop} from 'react-native-svg';
// Exercise the installed native extractor; use its packaged declaration for typing.
const extractGradient:typeof import('react-native-svg/lib/typescript/lib/extract/extractGradient').default=require('react-native-svg/lib/commonjs/lib/extract/extractGradient').default;
import {ThemeContext,tokens} from '../theme-context';
import {PebbleBob} from '../components/pebble-bob';
import {AppMotionProvider,useAppMotion} from '../app-motion';
import {WISP_FAMILIES,WISP_PRESETS,wispPath} from '../components/wisp-geometry';
import type {ComposerActivity} from '../composer-activity';
jest.mock('../app-motion',()=>({...jest.requireActual('../app-motion'),useAppMotion:jest.fn(()=>true)}));
jest.mock('react-native-reanimated',()=>({
 __esModule:true,default:{createAnimatedComponent:(component:any)=>component},
 useSharedValue:jest.fn((value:any)=>require('react').useRef({value}).current),
 useDerivedValue:(fn:any)=>({get value(){return fn();}}),
 useAnimatedProps:(fn:any)=>({get current(){return fn();}}),
 useFrameCallback:jest.fn((callback:any)=>{
  const React=require('react');const ref=React.useRef(null);
  if(!ref.current)ref.current={active:false,setActive:jest.fn((active:boolean)=>{ref.current.active=active;})};
  ref.current.callback=callback;return ref.current;
 }),
}));
type Driver={active:boolean;setActive:jest.Mock;callback:(info:any)=>void};
const driver=()=>jest.mocked(useFrameCallback).mock.results.at(-1)!.value as unknown as Driver;
const render=(phase:ComposerActivity['phase']='idle',scope='one',active=true)=><PebbleBob active={active} phase={phase} scope={scope}/>;
const path=(tree:Renderer.ReactTestRenderer)=>tree.root.findByProps({testID:'wisp-main'}).props.animatedProps.current.d;
beforeEach(()=>{jest.mocked(useAppMotion).mockReturnValue(true);jest.mocked(useFrameCallback).mockClear();});
afterEach(()=>jest.restoreAllMocks());

test('decorative ribbon preserves the lane, has no casing or face, and idle advances without React frames',async()=>{
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(render());});
 const root=tree.root.findByProps({testID:'pebble-bob'});
 expect(root.props).toMatchObject({pointerEvents:'none',accessible:false,accessibilityElementsHidden:true,importantForAccessibility:'no-hide-descendants'});
 expect(StyleSheet.flatten(root.props.style)).toMatchObject({width:78,height:64});
 expect(tree.root.findByProps({testID:'wisp-ribbon'}).props).toMatchObject({width:76,height:42,viewBox:'0 0 76 42'});
 expect(tree.root.findAllByProps({testID:'pebble-casing'})).toHaveLength(0);
 expect(driver().active).toBe(true);const first=path(tree),calls=jest.mocked(useFrameCallback).mock.calls.length;
 for(let i=0;i<60;i++)driver().callback({timeSincePreviousFrame:16});
 expect(path(tree)).not.toBe(first);expect(jest.mocked(useFrameCallback)).toHaveBeenCalledTimes(calls);
 await act(async()=>tree.unmount());expect(driver().active).toBe(false);
});

test('every lifecycle and repeated toggles preserve current geometry and clock, scope alone resets',async()=>{
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(render());});
 const ribbon=tree.root.findByProps({testID:'wisp-ribbon'}),tick=driver().callback;
 for(let i=0;i<3;i++)for(const phase of Object.keys(WISP_FAMILIES) as ComposerActivity['phase'][]){
  driver().callback({timeSincePreviousFrame:16});const before=path(tree),calls=driver().setActive.mock.calls.length;
  await act(async()=>tree.update(render(phase)));
  expect(path(tree)).toBe(before);expect(driver().setActive).toHaveBeenCalledTimes(calls);
  expect(driver().callback).toBe(tick);
  expect(tree.root.findByProps({testID:'wisp-ribbon'})).toBe(ribbon);
 }
 await act(async()=>tree.update(render('writing','two')));
 expect(path(tree)).toBe(wispPath({...WISP_PRESETS.writing,phase:0}));
 await act(async()=>tree.unmount());
});

test('inactive and motion policy stop callbacks and leave a graceful static ribbon across label changes',async()=>{
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(render('working'));});
 await act(async()=>tree.update(render('working','one',false)));expect(driver().active).toBe(false);
 jest.mocked(useAppMotion).mockReturnValue(false);
 await act(async()=>tree.update(render('writing','two')));expect(driver().active).toBe(false);
 const before=path(tree);await act(async()=>tree.update(render('question','two')));
 expect(path(tree)).toBe(before);expect(path(tree)).not.toMatch(/NaN|Infinity/);
 jest.mocked(useAppMotion).mockReturnValue(true);
 await act(async()=>tree.update(render('question','two')));expect(driver().active).toBe(true);
 await act(async()=>tree.unmount());expect(driver().active).toBe(false);
});

test('real policy waits for preferences, stops in background/reduced motion/reader, and ignores stale preference resolution',async()=>{
 jest.mocked(useAppMotion).mockImplementation(jest.requireActual('../app-motion').useAppMotion);
 const originalState=Object.getOwnPropertyDescriptor(AppState,'currentState');
 Object.defineProperty(AppState,'currentState',{configurable:true,value:'active'});
 let appChange!:(state:any)=>void;
 const events:Record<string,(value:boolean)=>void>={};
 jest.spyOn(AppState,'addEventListener').mockImplementation((_name,callback)=>{appChange=callback;return {remove:jest.fn()};});
 jest.spyOn(AccessibilityInfo,'addEventListener').mockImplementation((name,callback)=>{events[name]=callback;return {remove:jest.fn()};});
 let resolve!:(value:boolean)=>void;
 jest.spyOn(AccessibilityInfo,'isReduceMotionEnabled').mockReturnValue(new Promise(done=>{resolve=done;}));
 jest.spyOn(AccessibilityInfo,'isScreenReaderEnabled').mockResolvedValue(false);
 let tree!:Renderer.ReactTestRenderer;
 const wrapped=()=> <AppMotionProvider active>{render()}</AppMotionProvider>;
 try{
  await act(async()=>{tree=Renderer.create(wrapped());});expect(driver().active).toBe(false);
  await act(async()=>events.reduceMotionChanged(true));
  await act(async()=>resolve(false));expect(driver().active).toBe(false);
  await act(async()=>events.reduceMotionChanged(false));expect(driver().active).toBe(true);
  await act(async()=>events.screenReaderChanged(true));expect(driver().active).toBe(false);
  await act(async()=>events.screenReaderChanged(false));expect(driver().active).toBe(true);
  await act(async()=>appChange('background'));expect(driver().active).toBe(false);
  jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockReturnValue(new Promise(done=>{resolve=done;}));
  await act(async()=>appChange('active'));expect(driver().active).toBe(false);
  await act(async()=>tree.unmount());
  await act(async()=>resolve(false));expect(driver().active).toBe(false);
 }finally{if(originalState)Object.defineProperty(AppState,'currentState',originalState);}
});


test('native SVG gradient extraction retains distinct interior offsets without warnings',async()=>{
 const warn=jest.spyOn(console,'warn');
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(render());});
 const gradient=tree.root.findByType(LinearGradient);
 const native=extractGradient(gradient.props,null);
 expect(native!.gradient.filter((_value:number,index:number)=>index%2===0)).toEqual([0,.2,.5,.8,1]);
 expect(warn).not.toHaveBeenCalled();
 await act(async()=>tree.unmount());
});

test('scope plus activity reset uses latest JS preset without reading an asynchronous shared target',async()=>{
 const reads=jest.fn(()=>WISP_PRESETS.idle),queued:any[]=[];
 // Emulate an unflushed native queue: writes do not change the JS-visible value.
 const delayedTarget={get value(){return reads();},set value(value){queued.push(value);}};
 jest.mocked(useSharedValue).mockImplementationOnce(()=>React.useRef(delayedTarget).current as any);
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(render());});
 await act(async()=>tree.update(render('writing','two')));
 expect(path(tree)).toBe(wispPath({...WISP_PRESETS.writing,phase:0}));
 expect(queued.at(-1)).toBe(WISP_PRESETS.writing);
 const before=path(tree),calls=driver().setActive.mock.calls.length;
 await act(async()=>tree.update(render('working','two')));
 expect(path(tree)).toBe(before);expect(driver().setActive).toHaveBeenCalledTimes(calls);
 await act(async()=>tree.update(render('working','three')));
 expect(path(tree)).toBe(wispPath({...WISP_PRESETS.tools,phase:0}));
 expect(queued.at(-1)).toBe(WISP_PRESETS.tools);
 expect(reads).not.toHaveBeenCalled();
 await act(async()=>tree.unmount());
});

test.each([
 {variant:'classic',palette:'sand',family:'idle'},
 {variant:'spark',palette:'rose',family:'think'},
 {variant:'orbit',palette:'blue',family:'writing'},
] as const)('compact saved $variant / $palette retains identity while the genuine UI-thread renderer advances',async({variant,palette,family})=>{
 const appearance={variant,palette};let tree!:Renderer.ReactTestRenderer;
 const saved=(active=true)=><PebbleBob active={active} phase="working" scope="saved" size={36} appearance={appearance}/>;
 await act(async()=>{tree=Renderer.create(saved());});
 try{
  expect(driver().active).toBe(true);
  expect(path(tree)).toBe(wispPath({...WISP_PRESETS[family],phase:0}));
  expect(tree.root.findByProps({testID:'wisp-ribbon'}).props).toMatchObject({width:36,height:36*42/76,viewBox:'0 0 76 42'});
  const first=path(tree),calls=jest.mocked(useFrameCallback).mock.calls.length;
  for(let index=0;index<60;index++)driver().callback({timeSincePreviousFrame:16});
  expect(path(tree)).not.toBe(first);expect(jest.mocked(useFrameCallback)).toHaveBeenCalledTimes(calls);
  await act(async()=>tree.update(saved(false)));expect(driver().active).toBe(false);
  expect(path(tree)).toBe(first);
 }finally{await act(async()=>tree.unmount());}
});


test.each(['light','dark'] as const)('unchanged chat defaults retain the exact %s gradient, lane and transparent renderer',async(scheme)=>{
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ThemeContext.Provider value={tokens[scheme]}>{render()}</ThemeContext.Provider>);});
 try{
  const edge=scheme==='light'?'#398F86':'#8BD9CA',core=scheme==='light'?'#94D6C7':'#D9FFF0';
  expect(tree.root.findAllByType(Stop).map(stop=>[stop.props.offset,stop.props.stopColor,stop.props.stopOpacity])).toEqual([[0,edge,0],[.2,edge,.7],[.5,core,undefined],[.8,edge,.7],[1,edge,0]]);
  const style=StyleSheet.flatten(tree.root.findByProps({testID:'pebble-bob'}).props.style);
  expect(style).toMatchObject({width:78,height:64});
  for(const key of ['backgroundColor','borderRadius','overflow','borderWidth'])expect(style[key]).toBeUndefined();
 }finally{await act(async()=>tree.unmount());}
});
