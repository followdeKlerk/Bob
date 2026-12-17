jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-reanimated',()=>({
 __esModule:true,default:{createAnimatedComponent:(component:any)=>component},
 useSharedValue:(value:any)=>require('react').useRef({value}).current,
 useDerivedValue:(fn:any)=>({get value(){return fn();}}),
 useAnimatedProps:(fn:any)=>({get current(){return fn();}}),
 useFrameCallback:jest.fn((callback:any)=>{
  const React=require('react');const ref=React.useRef(null);
  if(!ref.current)ref.current={active:false,setActive:jest.fn((active:boolean)=>{ref.current.active=active;})};
  ref.current.callback=callback;return ref.current;
 }),
}));
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {Animated,StyleSheet} from 'react-native';
import {PebblePresence} from '../components/pebble-presence';
import {PebbleBob} from '../components/pebble-bob';
import {AgentAvatar} from '../components/agent-avatar';
import {helperPortraits} from '../components/helper-satellites';
import {WISP_FAMILIES} from '../components/wisp-geometry';
import {composerActivity} from '../composer-activity';
import {MotionSurface} from '../components/motion-surface';
import {useAppMotion} from '../app-motion';
import {ThemeContext,tokens} from '../theme-context';
import type {ComposerActivity} from '../composer-activity';
jest.mock('../app-motion',()=>({...jest.requireActual('../app-motion'),useAppMotion:jest.fn(()=>true)}));
const activity=(phase:ComposerActivity['phase']='thinking',text='Thinking…'):ComposerActivity=>({phase,text,animate:true});
const render=(phase:ComposerActivity['phase']='thinking',scope='one',active=true,text='Thinking…')=><PebblePresence active={active} scope={scope} activity={activity(phase,text)}/>;
beforeEach(()=>{
 jest.useFakeTimers({doNotFake:['setImmediate','nextTick','queueMicrotask']});
 jest.mocked(useAppMotion).mockReturnValue(true);
 jest.spyOn(Animated,'timing').mockReturnValue({start:jest.fn(),stop:jest.fn(),reset:jest.fn()});
 jest.spyOn(Animated,'loop').mockReturnValue({start:jest.fn(),stop:jest.fn(),reset:jest.fn()});
});
afterEach(()=>{jest.restoreAllMocks();jest.useRealTimers();});
const label=(tree:Renderer.ReactTestRenderer)=>tree.root.findAllByProps({testID:'pebble-status-text'})[0];
const flatten=(value:any):string=>typeof value==='string'?value:Array.isArray(value)?value.map(flatten).join(''):value?.children?flatten(value.children):'';
const factual=(tree:Renderer.ReactTestRenderer,text:string)=>{
 expect(label(tree).props.children).toBe(text);expect(flatten(tree.toJSON())).toBe(text);
 const status=tree.root.findAllByProps({accessibilityLabel:text})[0];
 expect(status.props).toMatchObject({accessible:true,accessibilityRole:'text',accessibilityLiveRegion:'polite'});
 expect(StyleSheet.flatten(status.props.style)).toEqual({paddingHorizontal:12,paddingVertical:9});
 expect(status.children).toHaveLength(1);
 expect(tree.root.findAllByProps({testID:'pebble-quip'})).toHaveLength(0);
 expect(jest.getTimerCount()).toBe(0);
};

test('hideSpeech suppresses duplicate status text when the work pill owns the row',async()=>{
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<PebblePresence active scope="one" activity={activity('waiting','Waiting for model…')} hideSpeech/>);});
 expect(tree.root.findAllByType(PebbleBob)).toHaveLength(1);
 expect(tree.root.findAllByProps({testID:'pebble-speech'})).toHaveLength(0);
 await act(async()=>tree.update(<PebblePresence active scope="one" activity={activity('connection','Reconnecting…')} hideSpeech={false}/>));
 factual(tree,'Reconnecting…');
 await act(async()=>tree.unmount());
});

test('only the factual label remains after prolonged work; no filler timers are ever scheduled',async()=>{
 const timeout=jest.spyOn(globalThis,'setTimeout'),interval=jest.spyOn(globalThis,'setInterval');
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(render());});
 factual(tree,'Thinking…');
 for(const elapsed of [6500,7200,32000,300000]){
  await act(async()=>jest.advanceTimersByTime(elapsed));factual(tree,'Thinking…');
 }
 expect(timeout).not.toHaveBeenCalled();expect(interval).not.toHaveBeenCalled();
 await act(async()=>tree.unmount());expect(jest.getTimerCount()).toBe(0);
});

test('phase and scope changes show the latest literal immediately without remounting the avatar',async()=>{
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(render());});
 const avatar=tree.root.findByProps({testID:'pebble-bob'}),speech=tree.root.findByType(MotionSurface);
 for(const [phase,scope,text] of [
  ['preparing','one','Preparing tools…'],['working','one','Running tools…'],
  ['writing','two','Writing response…'],['question','two','Waiting for your answer'],
  ['stopping','one','Stopping…'],['connection','one','Connection needs attention • pair again'],
  ['compaction','one','Retrying summary…'],
 ] as const){
  await act(async()=>tree.update(render(phase,scope,true,text)));factual(tree,text);
  expect(tree.root.findByType(MotionSurface)===speech).toBe(true);
  expect(speech.props.transitionKey).toBe(`${scope}:${phase}`);
  expect(tree.root.findByProps({testID:'pebble-bob'})===avatar).toBe(true);
  expect(tree.root.findByType(PebbleBob).props).toMatchObject({active:true,phase,scope});
 }
 await act(async()=>tree.unmount());expect(jest.getTimerCount()).toBe(0);
});

test('a same-phase label correction does not restart the speech entrance',async()=>{
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(render('compaction','one',true,'Condensing conversation…'));});
 const calls=jest.mocked(Animated.timing).mock.calls.length;
 await act(async()=>tree.update(render('compaction','one',true,'Retrying summary…')));
 factual(tree,'Retrying summary…');expect(jest.mocked(Animated.timing)).toHaveBeenCalledTimes(calls);
 expect(tree.root.findByType(MotionSurface).props.transitionKey).toBe('one:compaction');
 await act(async()=>tree.unmount());
});

test.each(['idle','connecting','sending'] as const)('%s remains silent with the same reserved avatar lane',async phase=>{
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(render(phase));});
 expect(tree.root.findAllByProps({testID:'pebble-speech'})).toHaveLength(0);
 expect(StyleSheet.flatten(tree.root.findByProps({testID:'pebble-presence'}).props.style).height).toBe(76);
 expect(jest.getTimerCount()).toBe(0);await act(async()=>tree.unmount());
});

test('hidden/foreground and reduced-motion/screen-reader gates never replace or replay factual state',async()=>{
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(render('working','one',true,'Running tools…'));});
 const avatar=tree.root.findByProps({testID:'pebble-bob'});
 await act(async()=>tree.update(render('writing','two',false,'Writing response…')));
 expect(tree.root.findAllByProps({testID:'pebble-speech'})).toHaveLength(0);expect(jest.getTimerCount()).toBe(0);
 jest.mocked(useAppMotion).mockReturnValue(false);
 await act(async()=>tree.update(render('writing','two',true,'Writing response…')));factual(tree,'Writing response…');
 expect(tree.root.findByProps({testID:'pebble-bob'})===avatar).toBe(true);
 const calls=jest.mocked(Animated.timing).mock.calls.length;
 await act(async()=>tree.update(render('question','two',true,'Waiting for your answer')));factual(tree,'Waiting for your answer');
 expect(jest.mocked(Animated.timing)).toHaveBeenCalledTimes(calls);
 jest.mocked(useAppMotion).mockReturnValue(true);
 await act(async()=>tree.update(render('question','two',true,'Waiting for your answer')));factual(tree,'Waiting for your answer');
 await act(async()=>jest.advanceTimersByTime(60000));factual(tree,'Waiting for your answer');
 await act(async()=>tree.unmount());expect(jest.getTimerCount()).toBe(0);
});

test('both themes retain foreground status ink and scalable overlay geometry without moving the avatar',async()=>{
 const text='A longer factual label that wraps over several lines at accessibility text sizes';
 const themed=(scheme:'light'|'dark')=><ThemeContext.Provider value={tokens[scheme]}>{render('question','one',true,text)}</ThemeContext.Provider>;
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(themed('light'));});
 const avatar=tree.root.findByProps({testID:'pebble-bob'});
 for(const scheme of ['light','dark'] as const){
  await act(async()=>tree.update(themed(scheme)));factual(tree,text);
  expect(tree.root.findByProps({testID:'pebble-bob'})===avatar).toBe(true);
  expect(StyleSheet.flatten(tree.root.findByProps({testID:'pebble-presence'}).props.style)).toMatchObject({height:76,overflow:'visible'});
  expect(StyleSheet.flatten(tree.root.findByType(MotionSurface).props.style)).toMatchObject({position:'absolute',left:78,right:3,bottom:18});
  expect(StyleSheet.flatten(tree.root.findByType(MotionSurface).props.style).height).toBeUndefined();
  expect(StyleSheet.flatten(label(tree).props.style)).toMatchObject({fontSize:13,lineHeight:19,color:tokens[scheme].colors.foreground});
  expect(label(tree).props.numberOfLines).toBeUndefined();expect(label(tree).props.allowFontScaling).not.toBe(false);
 }
 await act(async()=>tree.unmount());
});

test('real observed activities drive ribbon families, including silent idle and animate:false questions',async()=>{
 const inputs=[
  [{connection:'Connected',hasConversation:true},'idle','idle'],
  [{connection:'Connected',hasConversation:true,live:{run:{},generation:{}}},'waiting','think'],
  [{connection:'Connected',hasConversation:true,live:{run:{},generation:{message:{content:[{type:'thinking',thinking:'private'}]}}}},'thinking','think'],
  [{connection:'Connected',hasConversation:true,live:{run:{},generation:{message:{content:[{type:'text',text:'Hello'}]}}}},'writing','writing'],
  [{connection:'Connected',hasConversation:true,live:{run:{},tools:[{status:'running'}]}},'working','tools'],
  [{connection:'Connected',hasConversation:true,waitingForAnswer:true},'question','idle'],
  [{connection:'Connected',hasConversation:true,live:{run:{},generation:{retry:{}}}},'retry','think'],
 ] as const;
 let tree!:Renderer.ReactTestRenderer;
 for(const [input,phase,screen] of inputs){
  const observed=composerActivity(input);

  await act(async()=>{
   const element=<PebblePresence active scope="real" activity={observed}/>;
   if(tree)tree.update(element);else tree=Renderer.create(element);
  });
  expect(observed.phase).toBe(phase);
  expect(tree.root.findByType(PebbleBob).props).toMatchObject({active:true,phase,scope:'real'});
  expect(WISP_FAMILIES[observed.phase]).toBe(screen);
  expect(tree.root.findByProps({testID:"agent-avatar"})).toBeDefined();
  expect(jest.mocked(Animated.loop)).not.toHaveBeenCalled();
  if(phase!=='idle')factual(tree,observed.text);
 }
 await act(async()=>tree.unmount());
});

const helpers=Array.from({length:6},(_,index)=>({name:`Helper ${index+1}`,conversationId:index+8,status:index===1?'stopping' as const:'working' as const}));
const minis=(tree:Renderer.ReactTestRenderer)=>tree.root.findAll(node=>typeof node.type==='string'&&node.props.testID==='helper-mini-avatar');

test.each([1,2,3,4])('%i circular helper portraits have a compact stable footprint, no touch targets and no motion',async count=>{
 const element=(items=helpers.slice(0,count),active=true)=><PebblePresence active={active} scope="fan" activity={activity('idle','')} helpers={items}/>;
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(element());});
 const portrait=tree.root.findByProps({testID:'pebble-bob'});
 const fan=tree.root.findByProps({testID:'helper-satellites'});
 expect(fan.props).toMatchObject({pointerEvents:'none',accessible:true,accessibilityRole:'text'});
 expect(fan.props.accessibilityLabel).toContain('Helper 1, helper, working');
 if(count>1)expect(fan.props.accessibilityLabel).toContain('Helper 2, helper, stopping');
 const slots=minis(tree).map(mini=>StyleSheet.flatten(mini.props.style));
 expect(slots).toHaveLength(count);
 for(const slot of slots){
  expect(slot.width).toBe(24);expect(slot.height).toBe(24);
  expect(slot.left).toBeGreaterThanOrEqual(0);expect(slot.left+24).toBeLessThanOrEqual(91);
  expect(slot.top).toBeGreaterThanOrEqual(0);expect(slot.top+24).toBeLessThanOrEqual(69);
  const mainGap=Math.hypot(slot.left+12-39,slot.top+12-57)-36;
  expect(mainGap).toBeGreaterThanOrEqual(3);expect(mainGap).toBeLessThanOrEqual(4);
  for(const other of slots.filter(other=>other!==slot))expect(Math.hypot(slot.left-other.left,slot.top-other.top)).toBeGreaterThan(24);
 }
 for(const mini of minis(tree)){
  expect(mini.props.onPress).toBeUndefined();expect(mini.props.accessible).toBe(false);
  expect(mini.findByType(AgentAvatar).props).toMatchObject({size:24});
  expect(StyleSheet.flatten(mini.findByProps({testID:'agent-avatar'}).props.style)).toMatchObject({width:24,height:24,borderRadius:12,overflow:'hidden'});
 }
 expect(StyleSheet.flatten(tree.root.findByProps({testID:'pebble-presence'}).props.style)).toMatchObject({height:98,paddingTop:25,paddingBottom:9});
 expect(tree.root.findAllByProps({testID:'pebble-speech'})).toHaveLength(0);
 expect(Animated.loop).not.toHaveBeenCalled();expect(jest.getTimerCount()).toBe(0);
 await act(async()=>tree.update(element([])));
 expect(tree.root.findAllByProps({testID:'helper-satellites'})).toHaveLength(0);
 expect(tree.root.findByProps({testID:'pebble-bob'})).toBe(portrait);
 expect(StyleSheet.flatten(tree.root.findByProps({testID:'pebble-presence'}).props.style)).toMatchObject({height:76,paddingTop:3,paddingBottom:9});
 await act(async()=>tree.update(element(helpers.slice(0,count),false)));
 expect(tree.root.findAllByProps({testID:'helper-satellites'})).toHaveLength(0);
 await act(async()=>tree.unmount());
});

test('static portraits survive motion denial, scope replacement and removal without timers or independent bouncing',async()=>{
 const element=(scope='one',active=true)=><PebblePresence active={active} scope={scope} activity={activity('idle','')} helpers={helpers.slice(0,1)}/>;
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(element());});
 const old=minis(tree)[0];
 jest.mocked(useAppMotion).mockReturnValue(false);
 await act(async()=>tree.update(element()));expect(minis(tree)[0]).toBe(old);
 await act(async()=>tree.update(element('two')));expect(minis(tree)[0]).not.toBe(old);
 await act(async()=>tree.update(element('two',false)));expect(minis(tree)).toHaveLength(0);
 expect(Animated.loop).not.toHaveBeenCalled();expect(Animated.timing).not.toHaveBeenCalled();
 await act(async()=>tree.unmount());expect(jest.getTimerCount()).toBe(0);
});

test('uploaded photos use AgentAvatar validation, neutral fallbacks, image error recovery, no letter/overflow tiles',async()=>{
 const photo='data:image/png;base64,iVBORw0KGgo=';
 const items=[{...helpers[0],photo},{...helpers[1],photo:'https://bad.test/photo.png'},{...helpers[2],photo:'file:///private.png'},helpers[3],helpers[4]];
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(<PebblePresence active scope="photos" activity={activity('idle','')} helpers={items}/>);});
 const slots=minis(tree);expect(slots).toHaveLength(4);
 expect(slots[0].findByProps({testID:'agent-picture'}).props.source).toEqual({uri:photo});
 for(const slot of slots.slice(1))expect(slot.findByProps({testID:'agent-picture-fallback'})).toBeDefined();
 await act(async()=>slots[0].findByProps({testID:'agent-picture'}).props.onError());
 expect(slots[0].findByProps({testID:'agent-picture-fallback'})).toBeDefined();
 expect(flatten(tree.toJSON())).toBe('');
 expect(tree.root.findByProps({testID:'helper-satellites'}).props.accessibilityLabel).not.toContain('Helper 5');
 await act(async()=>tree.unmount());
});

test('one to four helpers keep the main portrait, original slots, footprint, normal HUD ink and narrow-screen text budget',async()=>{
 const identity={builtin:false,agentName:'Saved main',photo:'saved-photo-value'};
 let tree!:Renderer.ReactTestRenderer;
 const element=(count:number,scheme:'light'|'dark'='light')=><ThemeContext.Provider value={tokens[scheme]}><PebblePresence active scope="stable" identity={identity} activity={activity('working','Running tools…')} helpers={helpers.slice(0,count)}/></ThemeContext.Provider>;
 await act(async()=>{tree=Renderer.create(element(1));});
 const portrait=tree.root.findByProps({testID:'pebble-bob'});
 let previous:any[]=[];
 for(const scheme of ['light','dark'] as const)for(const count of [1,2,3,4]){
  await act(async()=>tree.update(element(count,scheme)));
  const slots=minis(tree).map(node=>{const {left,top}=StyleSheet.flatten(node.props.style);return {left,top};});
  if(count>1)expect(slots.slice(0,count-1)).toEqual(previous);
  previous=slots;
  expect(tree.root.findByProps({testID:'pebble-bob'})).toBe(portrait);
  expect(tree.root.findByType(PebbleBob).props).toMatchObject({photo:identity.photo,bob:false});
  expect(StyleSheet.flatten(tree.root.findByProps({testID:'pebble-presence'}).props.style)).toMatchObject({height:98,paddingTop:25,paddingBottom:9});
  const speech=StyleSheet.flatten(tree.root.findByType(MotionSurface).props.style);
  expect(speech).toMatchObject({left:94,right:3,bottom:18});expect(speech.height).toBeUndefined();
  // 320dp screen minus 24dp side insets, 48dp back control, 8dp gap, 4dp heading padding, status offsets
  // and text padding still leaves 115dp; no truncation or disabled font scaling.
  expect(320-24-48-8-4-speech.left-speech.right-24).toBe(115);
  expect(label(tree).props.numberOfLines).toBeUndefined();expect(label(tree).props.allowFontScaling).not.toBe(false);
  expect(StyleSheet.flatten(label(tree).props.style)).toMatchObject({fontSize:13,lineHeight:19,color:tokens[scheme].colors.foreground});
 }
 await act(async()=>tree.unmount());
});

test('portrait contract rejects unsupported/malformed/terminal entries and caps unique active IDs at four',()=>{
 expect(helperPortraits(undefined)).toEqual([]);expect(helperPortraits({agents:helpers})).toEqual([]);
 expect(helperPortraits([null,{}, {...helpers[0],status:'idle'},{...helpers[0],status:'finished'}, {...helpers[0],conversationId:-1},{...helpers[0],name:''}])).toEqual([]);
 expect(helperPortraits([helpers[0],helpers[0],...helpers.slice(1)])).toEqual(helpers.slice(0,4));
});
