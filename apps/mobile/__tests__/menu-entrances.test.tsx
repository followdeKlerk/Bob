import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {Animated,Modal,StyleSheet} from 'react-native';
import {SkillPicker} from '../components/skill-picker';
import {SideDrawer} from '../components/side-drawer';
import {MotionSurface} from '../components/motion-surface';
import {useAppMotion} from '../app-motion';
jest.mock('../app-motion',()=>({...jest.requireActual('../app-motion'),useAppMotion:jest.fn(()=>true)}));
jest.mock('../keyboard-inset',()=>({useKeyboardInset:()=>0}));
jest.mock('react-native-safe-area-context',()=>({useSafeAreaInsets:()=>({top:24,bottom:20,left:0,right:0})}));
jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
afterEach(()=>jest.restoreAllMocks());

test.each([true,false])('command menu entrance respects motion=%s and never replays on query, loading or IME layout',async motion=>{
 jest.mocked(useAppMotion).mockReturnValue(motion);
 const stop=jest.fn(),timing=jest.spyOn(Animated,'timing').mockReturnValue({start:jest.fn(),stop,reset:jest.fn()});
 const onSelect=jest.fn(),props={scope:'backend:1',query:'',loadLibrary:async()=>({skills:{example:{enabled:true,description:'Example'}}}),bottom:100,maxHeight:240,onSelect,onDismiss:jest.fn()};
 let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<SkillPicker {...props}/>);});
  expect(timing).toHaveBeenCalledTimes(Number(motion));
  if(motion)expect(timing).toHaveBeenLastCalledWith(expect.anything(),expect.objectContaining({duration:180,useNativeDriver:true,isInteraction:false}));
  const row=tree.root.findByProps({accessibilityLabel:'Use skill example'});
  await act(async()=>tree.update(<SkillPicker {...props} query="exam" bottom={320}/>));
  expect(timing).toHaveBeenCalledTimes(Number(motion));
  expect(tree.root.findByProps({accessibilityLabel:'Use skill example'})).toBe(row);
  const popup=tree.root.findAll(node=>node.type!==MotionSurface&&node.props.testID==='skill-picker')[0];
  expect(StyleSheet.flatten(popup.props.style)).toMatchObject({bottom:320,maxHeight:240});
  act(()=>row.props.onPress());expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({name:'example'}));
  expect(tree.root.findAllByType(Modal)).toHaveLength(0);
 }finally{if(tree)await act(async()=>tree.unmount());}
 if(motion)expect(stop).toHaveBeenCalled();
});

test.each([true,false])('compact session controls use only an entrance (motion=%s), with immediate dismissal',async motion=>{
 jest.mocked(useAppMotion).mockReturnValue(motion);
 const timing=jest.spyOn(Animated,'timing').mockReturnValue({start:jest.fn(),stop:jest.fn(),reset:jest.fn()});
 let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<SideDrawer embedded visible navigation={[]} workspaces={[]} conversations={[{id:'1',label:'Example session',onPress:jest.fn()}]} onClose={jest.fn()} onNew={jest.fn()} onSettings={jest.fn()} disabled={false} pairing={null} onSessionAction={async()=>{}}/>);});
  const before=timing.mock.calls.length;
  act(()=>tree.root.findAll(node=>node.props.accessibilityLabel==='Session controls for Example session'&&typeof node.props.onPress==='function')[0].props.onPress({nativeEvent:{pageY:220}}));
  expect(tree.root.findAllByType(MotionSurface).some(node=>node.props.testID==='session-controls-menu')).toBe(true);
  expect(timing).toHaveBeenCalledTimes(before+Number(motion));
  act(()=>tree.root.findByProps({accessibilityLabel:'Dismiss session controls'}).props.onPress());
  expect(tree.root.findAllByType(MotionSurface).some(node=>node.props.testID==='session-controls-menu')).toBe(false);
  expect(timing).toHaveBeenCalledTimes(before+Number(motion));
 }finally{if(tree)await act(async()=>tree.unmount());}
});
