jest.mock('@react-native-async-storage/async-storage',()=>({getItem:jest.fn(async()=>null),setItem:jest.fn(async()=>{}),removeItem:jest.fn(async()=>{})}));
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {StyleSheet} from 'react-native';
import Svg,{G,Path} from 'react-native-svg';
import {CodexLimitsButton} from '../components/codex-limits';
import {QUOTA_PROVIDER_ICON_PATHS,QUOTA_PROVIDER_ICON_SIZE,QUOTA_PROVIDER_ICON_VIEWBOX,QuotaProviderIcon} from '../components/quota-provider-icon';
import {ThemeContext,tokens} from '../theme-context';

test('provider icons center genuine OpenAI knot and Google G paths inside the ring interior',()=>{
 const innerRingInnerRadius=11-2.8/2;
 expect(QUOTA_PROVIDER_ICON_SIZE/2).toBeLessThan(innerRingInnerRadius-2);
 for(const provider of ['openai','google'] as const){
  let tree!:Renderer.ReactTestRenderer;
  act(()=>{tree=Renderer.create(<Svg width={38} height={38} viewBox="0 0 40 40"><QuotaProviderIcon provider={provider} color="#123456"/></Svg>);});
  try{
   const group=tree.root.findAll(n=>n.type===G&&n.props.testID===`quota-provider-icon-${provider}`)[0];
   expect(group).toBeDefined();
   expect(group.props.accessible).toBe(false);
   expect(group.props.x).toBe(20-QUOTA_PROVIDER_ICON_SIZE/2);
   expect(group.props.y).toBe(20-QUOTA_PROVIDER_ICON_SIZE/2);
   expect(group.props.scale).toBeCloseTo(QUOTA_PROVIDER_ICON_SIZE/QUOTA_PROVIDER_ICON_VIEWBOX);
   const path=group.findAllByType(Path)[0];
   expect(path.props.d).toBe(QUOTA_PROVIDER_ICON_PATHS[provider]);
   expect(path.props.fill).toBe('#123456');
   expect(path.props.accessible).toBe(false);
  }finally{act(()=>{tree.unmount();});}
 }
});

test.each(['light','dark'] as const)('CodexLimitsButton centers themed OpenAI knot icon inside hidden decorative rings in %s mode',async(scheme)=>{
 const request=jest.fn(async()=>({status:'ok',windows:[{minutes:300,remaining:64},{minutes:10080,remaining:88}]}));
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ThemeContext.Provider value={tokens[scheme]}><CodexLimitsButton scope={`icon-${scheme}`} request={request}/></ThemeContext.Provider>);});
 try{
  const trigger=tree.root.findAll(n=>n.props.accessibilityLabel==='Codex usage limits'&&typeof n.props.onPress==='function')[0];
  expect(trigger).toBeDefined();
  const style=StyleSheet.flatten(trigger.props.style);
  expect(style.width).toBe(48);expect(style.height).toBe(48);
  const decorative=trigger.findAll(n=>n.props.accessibilityElementsHidden===true)[0];
  expect(decorative.props.accessible).toBe(false);
  expect(decorative.props.importantForAccessibility).toBe('no-hide-descendants');
  const icon=decorative.findAll(n=>n.type===G&&n.props.testID==='quota-provider-icon-openai')[0];
  expect(icon).toBeDefined();
  expect(icon.findAllByType(Path)[0].props.d).toBe(QUOTA_PROVIDER_ICON_PATHS.openai);
  expect(icon.findAllByType(Path)[0].props.fill).toBe(tokens[scheme].colors.foreground);
 }finally{await act(async()=>tree.unmount());}
});
