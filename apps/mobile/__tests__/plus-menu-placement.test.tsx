import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {Animated,ScrollView,StyleSheet,View} from 'react-native';
import {PlusMenuPlacement,plusMenuPlacement} from '../components/plus-menu-placement';
import {PlusMenu} from '../components/plus-menu';
import {useAppMotion} from '../app-motion';

jest.mock('../components/keyboard-layout',()=>({nativeKeyboardLayout:true}));
jest.mock('../app-motion',()=>({...jest.requireActual('../app-motion'),useAppMotion:jest.fn(()=>true)}));
jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-reanimated',()=>({
 __esModule:true,default:{View:require('react-native').View},
 useSharedValue:(value:any)=>require('react').useRef({value}).current,
 useAnimatedRef:()=>{const holder=require('react').useRef(null);return require('react').useMemo(()=>{const ref:any=(value:any)=>{holder.current=value;};Object.defineProperty(ref,'current',{get:()=>holder.current});return ref;},[]);},
 measure:(ref:any)=>{let result=null;ref.current?.measureInWindow?.((_x:number,pageY:number,_width:number,height:number)=>{result={pageY,height};});return result;},
 useFrameCallback:jest.fn(),
 useAnimatedStyle:(read:any)=>new Proxy({},{get:(_target,key)=>read()[key],ownKeys:()=>Reflect.ownKeys(read()),getOwnPropertyDescriptor:()=>({enumerable:true,configurable:true})}),
}));
import {useFrameCallback} from 'react-native-reanimated';
const actions={onCamera:jest.fn(),onGallery:jest.fn(),onFiles:jest.fn(),onDrawing:jest.fn(),onNavigate:jest.fn()};
afterEach(()=>jest.restoreAllMocks());

test.each([
 [0,900,552,{bottom:354,maxHeight:538}],
 [0,620,552,{bottom:74,maxHeight:538}], // actual Android resize, no second IME subtraction
 [24,360,224,{bottom:166,maxHeight:186}], // short keyboard-open viewport, including host origin
 [0,100,10,{bottom:96,maxHeight:0}], // no artificial minimum that clips outside the viewport
 [0,600,800,{bottom:6,maxHeight:586}],
] as const)('placement uses host (%s, %s) and real anchor %s', (y,height,anchor,expected)=>{
 expect(plusMenuPlacement(y,height,anchor)).toEqual(expected);
});
test('unavailable measurements never become popup coordinates',()=>{
 for(const args of [[NaN,600,200],[0,Infinity,200],[0,0,200],[0,600,NaN]])expect(plusMenuPlacement(...args as [number,number,number])).toBeNull();
});

test.each([true,false])('native placement follows composer on UI frames without rerenders or entrance replay (motion: %s)',async(motion)=>{
 jest.mocked(useAppMotion).mockReturnValue(motion);
 let tick!:()=>void,enabled=false,anchorY=224,hostHeight=360,renders=0;
 jest.mocked(useFrameCallback).mockImplementation((callback:any)=>{tick=callback;return React.useRef({setActive:(value:boolean)=>{enabled=value;}}).current as any;});
 jest.spyOn((View as any).prototype,'measureInWindow').mockImplementation(function(this:any,callback:any){if(this.props.testID==='plus-menu-viewport')callback(0,24,400,hostHeight);});
 const anchor={current:{measureInWindow:(callback:any)=>callback(0,anchorY,400,100)} as any};
 const timing=jest.spyOn(Animated,'timing').mockReturnValue({start:jest.fn(),stop:jest.fn(),reset:jest.fn()});
 function Rows(){renders++;return <PlusMenu anchored disabled {...actions}/>;}
 const render=(revision:number)=><PlusMenuPlacement anchor={anchor} revision={revision}><Rows/></PlusMenuPlacement>;
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(render(280));});
 const placement=()=>tree.root.findAllByProps({testID:'plus-menu-placement'}).at(-1)!;
 const row=tree.root.findAll(node=>node.props.accessibilityLabel==='Notes'&&typeof node.props.onPress==='function')[0];
 expect(enabled).toBe(true);expect(timing).toHaveBeenCalledTimes(motion?1:0);
 expect(StyleSheet.flatten(placement().props.style)).toMatchObject({maxHeight:0,opacity:0});
 const count=renders;
 for(const nextY of [224,200,180,192,224]){
  anchorY=nextY;act(()=>tick());
  expect(StyleSheet.flatten(placement().props.style)).toMatchObject(plusMenuPlacement(24,hostHeight,nextY)!);
  expect(renders).toBe(count);expect(tree.root.findAll(node=>node.props.accessibilityLabel==='Notes'&&typeof node.props.onPress==='function')[0]).toBe(row);
 }
 // Large-text rows are not truncated or pinned outside the measured viewport:
 // the bounded scroll container retains the final, always-enabled Notes shortcut.
 const scroll=tree.root.findByType(ScrollView);
 expect(scroll.props).toMatchObject({keyboardShouldPersistTaps:'always',keyboardDismissMode:'none',showsVerticalScrollIndicator:true});
 act(()=>row.props.onPress());expect(actions.onNavigate).toHaveBeenCalledWith('Notes');
 expect(StyleSheet.flatten(placement().props.style).maxHeight).toBe(186);
 hostHeight=220;act(()=>tick());expect(StyleSheet.flatten(placement().props.style)).toMatchObject({bottom:26,maxHeight:186});
 await act(async()=>tree.update(render(0))); // settled JS keyboard event, no actual movement
 expect(timing).toHaveBeenCalledTimes(motion?1:0);
 jest.mocked(useAppMotion).mockReturnValue(false);await act(async()=>tree.update(render(1)));
 jest.mocked(useAppMotion).mockReturnValue(true);await act(async()=>tree.update(render(2)));
 expect(timing).toHaveBeenCalledTimes(motion?1:0);
 await act(async()=>tree.unmount());expect(enabled).toBe(false);
});
