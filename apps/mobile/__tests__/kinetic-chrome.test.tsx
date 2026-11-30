import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {View} from 'react-native';
import {AppMotionProvider} from '../app-motion';
import {ThemeContext,tokens} from '../theme-context';
import {IconBadge,KineticProgressBar,KineticStatusBadge} from '../components/kinetic-chrome';

jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));

test('KineticProgressBar renders when active and hides when inactive',async()=>{
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{
  tree=Renderer.create(
   <ThemeContext.Provider value={tokens.dark}>
    <AppMotionProvider active={false}>
     <KineticProgressBar testID="bar" active={false}/>
    </AppMotionProvider>
   </ThemeContext.Provider>
  );
 });
 expect(tree.toJSON()).toBeNull();
 await act(async()=>{
  tree.update(
   <ThemeContext.Provider value={tokens.dark}>
    <AppMotionProvider active={false}>
     <KineticProgressBar testID="bar" active={true}/>
    </AppMotionProvider>
   </ThemeContext.Provider>
  );
 });
 expect(tree.toJSON()).not.toBeNull();
 await act(async()=>tree.unmount());
});

test('KineticProgressBar, KineticStatusBadge, and IconBadge render cleanly across themes',async()=>{
 for(const scheme of ['light','dark'] as const){
  let tree!:Renderer.ReactTestRenderer;
  await act(async()=>{
   tree=Renderer.create(
    <ThemeContext.Provider value={tokens[scheme]}>
     <AppMotionProvider active={false}>
      <View>
       <KineticProgressBar testID="static-bar" active/>
       <KineticStatusBadge testID="badge-working" mode="working"/>
       <KineticStatusBadge testID="badge-done" mode="done"/>
       <KineticStatusBadge testID="badge-attention" mode="attention"/>
       <IconBadge active><View testID="child"/></IconBadge>
       <IconBadge danger><View testID="danger-child"/></IconBadge>
      </View>
     </AppMotionProvider>
    </ThemeContext.Provider>
   );
  });
  expect(tree.root.findByProps({testID:'static-bar'})).toBeDefined();
  expect(tree.root.findByProps({testID:'badge-working'})).toBeDefined();
  expect(tree.root.findByProps({testID:'badge-done'})).toBeDefined();
  expect(tree.root.findByProps({testID:'badge-attention'})).toBeDefined();
  expect(tree.root.findByProps({testID:'child'})).toBeDefined();
  expect(tree.root.findByProps({testID:'danger-child'})).toBeDefined();
  await act(async()=>tree.unmount());
 }
});
