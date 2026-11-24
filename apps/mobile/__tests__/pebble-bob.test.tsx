jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {StyleSheet} from 'react-native';
import {PebbleBob} from '../components/pebble-bob';

test('Bob uses a circular bundled picture without an animated wisp',async()=>{
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<PebbleBob active phase="idle" scope="one" bob/>);});
 const root=tree.root.findByProps({testID:'pebble-bob'});
 expect(root.props).toMatchObject({pointerEvents:'none',accessible:false});
 expect(StyleSheet.flatten(root.props.style)).toMatchObject({width:78,height:64});
 const avatar=tree.root.findByProps({testID:'agent-avatar'});
 expect(StyleSheet.flatten(avatar.props.style)).toMatchObject({width:48,height:48,borderRadius:24,overflow:'hidden'});
 expect(tree.root.findByProps({testID:'agent-picture'})).toBeDefined();
 expect(tree.root.findAllByProps({testID:'wisp-main'})).toHaveLength(0);
 await act(async()=>tree.unmount());
});

test('an agent without a picture has a neutral circular placeholder',async()=>{
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<PebbleBob active phase="working" scope="one" bob={false} size={36}/>);});
 expect(tree.root.findByProps({testID:'agent-picture-fallback'})).toBeDefined();
 expect(StyleSheet.flatten(tree.root.findByProps({testID:'agent-avatar'}).props.style)).toMatchObject({width:36,height:36,borderRadius:18});
 await act(async()=>tree.unmount());
});
