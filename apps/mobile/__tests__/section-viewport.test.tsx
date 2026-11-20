import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {StyleSheet,Text,TextInput,View} from 'react-native';
import {SectionViewport,SectionHeading,SectionBody,SectionActions} from '../components/section-ui';
import {EdgeFade} from '../components/edge-fade';
jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
// Model the native SafeAreaView edge modes, not an extra JS inset implementation.
// Real cutout geometry still needs device acceptance.
jest.mock('react-native-safe-area-context',()=>({SafeAreaView:({edges,style,...props}:any)=>{
 const {View,StyleSheet}=require('react-native'),flat=StyleSheet.flatten(style),insets=mockInsets;
 const padding:any={};
 for(const edge of ['top','bottom','left','right']){
  const name=`padding${edge[0].toUpperCase()}${edge.slice(1)}`,base=flat?.[name]??0;
  padding[name]=edges[edge]==='maximum'?Math.max(base,insets[edge]):edges[edge]==='additive'?base+insets[edge]:base;
 }
 return <View {...props} edges={edges} style={[style,padding]}/>;
}}));
let mockInsets:Record<string,number>={top:0,bottom:24,left:0,right:0};
const viewport=(tree:Renderer.ReactTestRenderer)=>tree.root.findAllByType(View).filter(node=>node.props.testID==='section-viewport');
test.each([0,64])('section top inset %i is applied once, with retained draft/Back and no second keyboard owner',async top=>{
 mockInsets={top,bottom:24,left:0,right:0};const back=jest.fn();let tree!:Renderer.ReactTestRenderer;
 const render=(keyboard:number)=><SectionViewport><SectionViewport><SectionHeading title="A long heading at large native font sizes"/><SectionBody fadeTop={false} footer={<SectionActions onBack={back}/>}>{clearance=><TextInput testID="draft" defaultValue="Keep me" style={{paddingBottom:clearance+keyboard}}/>}</SectionBody></SectionViewport></SectionViewport>;
 await act(async()=>{tree=Renderer.create(render(0));});
 try{
  const [outer,inner]=viewport(tree),input=tree.root.findByProps({testID:'draft'});
  expect(outer.props.edges).toEqual({top:'additive'});expect(inner.props.edges).toEqual({});
  expect(StyleSheet.flatten(outer.props.style)).toMatchObject({paddingTop:top,paddingBottom:0,flex:1,minHeight:0});
  expect(StyleSheet.flatten(inner.props.style).paddingTop).toBe(0);
  expect(StyleSheet.flatten(tree.root.findByProps({testID:'section-heading'}).props.style)).toMatchObject({paddingTop:16,paddingHorizontal:16,flexShrink:0});
  const title=tree.root.findAllByType(Text).find(node=>node.props.accessibilityRole==='header')!;
  for(const prop of ['numberOfLines','maxFontSizeMultiplier'])expect(title.props[prop]).toBeUndefined();expect(title.props.allowFontScaling).not.toBe(false);
  for(const keyboard of [300,0]){
   await act(async()=>tree.update(render(keyboard)));expect(tree.root.findByProps({testID:'draft'})).toBe(input);
   expect(StyleSheet.flatten(viewport(tree)[0].props.style).paddingBottom).toBe(0);
  }
  expect(tree.root.findAllByType(EdgeFade).map(node=>node.props.edge)).toEqual(['bottom']);
  act(()=>tree.root.findByType(SectionActions).props.onBack());expect(back).toHaveBeenCalledTimes(1);
 }finally{await act(async()=>tree.unmount());}
});
test.each([0,300])('full-window overlay reserves max(nav, IME overlap %i), not both',async keyboard=>{
 mockInsets={top:64,bottom:24,left:8,right:8};let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<SectionViewport edges={['top','left','right','bottom']} style={{paddingBottom:keyboard}}><SectionHeading title="Add files"/></SectionViewport>);});
 try{
  expect(viewport(tree)[0].props.edges).toEqual({top:'additive',left:'additive',right:'additive',bottom:'maximum'});
  expect(StyleSheet.flatten(viewport(tree)[0].props.style)).toMatchObject({paddingTop:64,paddingBottom:Math.max(24,keyboard),paddingLeft:8,paddingRight:8});
 }finally{await act(async()=>tree.unmount());}
});
