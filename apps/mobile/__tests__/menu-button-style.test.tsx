import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {StyleSheet,Text as NativeText} from 'react-native';
import {Plus} from 'lucide-react-native';
import {ThemeContext,tokens} from '../theme-context';
import {menuButtonChrome} from '../menu-button-style';
import {RoundAction,SectionAction} from '../components/section-ui';
import {SettingsHome} from '../components/settings-home';
import {SETTINGS_PAGES} from '../settings-routes';
import {menuRadii} from '../theme-tokens';
import {PreferenceContext} from '../theme-context';
import {Button} from '../components/ui/button';
import {TouchTarget} from '../components/touch-target';

jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
const control=(tree:Renderer.ReactTestRenderer,label:string)=>tree.root.findAll(node=>node.props?.accessibilityLabel===label&&typeof node.props?.onPress==='function')[0];
test.each(['light','dark'] as const)('%s flat controls distinguish the primary action with accessible shared field geometry',async scheme=>{
 const theme=tokens[scheme],chrome=menuButtonChrome(theme),press=jest.fn();let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ThemeContext.Provider value={theme}><RoundAction label="Return" icon={Plus} onPress={press}/><SectionAction label="Save long settings" text="A long label that must wrap at larger text sizes" primary onPress={press}/><SectionAction label="Unavailable" disabled onPress={press}/></ThemeContext.Provider>);});
 try{
  const round=StyleSheet.flatten(control(tree,'Return').props.style),pill=StyleSheet.flatten(control(tree,'Save long settings').props.style);
  expect(round).toMatchObject({...chrome.circle});expect(pill).toMatchObject({borderRadius:menuRadii.control,minHeight:48,backgroundColor:theme.colors.accent,borderWidth:StyleSheet.hairlineWidth,borderColor:theme.colors.accent,height:'auto'});expect(pill.boxShadow).toBeUndefined();
  expect(pill.maxHeight).toBeUndefined();expect(pill.maxWidth).toBe('100%');expect(theme.menuChrome.control.borderRadius).toBe(menuRadii.control);
  const label=tree.root.findAllByType(NativeText).find(node=>node.props.children==='A long label that must wrap at larger text sizes')!;
  expect(label.props.numberOfLines).toBeUndefined();expect(label.props.allowFontScaling).not.toBe(false);expect(StyleSheet.flatten(label.props.style)).toMatchObject({color:theme.colors.onAccent,textAlign:'center',textAlignVertical:'center',includeFontPadding:false});
  expect(control(tree,'Unavailable').props.disabled).toBe(true);act(()=>control(tree,'Return').props.onPress());expect(press).toHaveBeenCalledTimes(1);
 }finally{await act(async()=>tree.unmount());}
});
test.each([false,true])('Settings index contains navigation only, with read-only boundaries retained (%s)',async readOnly=>{
 const open=jest.fn();let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(<SettingsHome readOnly={readOnly} onOpen={open}/>);});
 try{
  for(const label of ['Conversation settings','Instructions & templates'])expect(control(tree,label)).toBeUndefined();
  const routes=[...SETTINGS_PAGES.filter(name=>!readOnly||!['Phone & location','Advanced','Skills'].includes(name)),'Schedules'];
  for(const route of routes){const label=route==='Schedules'?'Reminders & recurring checks':route;act(()=>control(tree,label).props.onPress());expect(open).toHaveBeenLastCalledWith(route);}
  expect(tree.root.findAll(node=>node.props?.accessibilityRole==='switch')).toHaveLength(0);
  expect(tree.root.findAll(node=>node.props?.accessibilityLabel==='Provider API key')).toHaveLength(0);
  expect(tree.root.findAll(node=>node.props?.accessibilityLabel==='Phone & location'&&typeof node.props?.onPress==='function').length>0).toBe(!readOnly);
 }finally{await act(async()=>tree.unmount());}
});


test.each(['light','dark'] as const)('%s Settings index uses concise route labels and actual appearance, retaining read-only knowledge boundaries',async scheme=>{
 const open=jest.fn();let tree!:Renderer.ReactTestRenderer;
 const render=(readOnly:boolean)=><ThemeContext.Provider value={tokens[scheme]}><PreferenceContext.Provider value={{preference:scheme,setPreference:async()=>{},storageError:''}}><SettingsHome readOnly={readOnly} onOpen={open}/></PreferenceContext.Provider></ThemeContext.Provider>;
 await act(async()=>{tree=Renderer.create(render(false));});
 try{
  const appearance=control(tree,'Appearance');
  expect(appearance.props.accessibilityValue).toEqual({text:scheme==='dark'?'Dark':'Light'});
  const labels=tree.root.findAllByType(NativeText).map(node=>node.props.children);
  expect(labels).not.toContain('Reply alerts and Android permissions');expect(labels).not.toContain('Downloaded copies, offline limits and cleanup');
  expect(control(tree,'Skills')).toBeUndefined();
  await act(async()=>tree.update(render(true)));
  expect(control(tree,'Appearance')).toBe(appearance);
  for(const label of ['Skills','Phone & location','Advanced'])expect(control(tree,label)).toBeUndefined();
 }finally{await act(async()=>tree.unmount());}
});

test.each(['default','sm','lg','icon'] as const)('Reusables %s controls retain 48-point targets without fixed text heights',async size=>{
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ThemeContext.Provider value={tokens.dark}><Button size={size} accessibilityLabel="Target" onPress={()=>{}}/></ThemeContext.Provider>);});
 try{
  const style=StyleSheet.flatten(tree.root.findByType(TouchTarget).props.style);
  expect(style.minHeight).toBe(48);expect(style.borderRadius).toBe(size==='icon'?24:menuRadii.control);
  if(size==='icon'){expect(style.width).toBe(48);expect(style.height).toBe(48);}
  else expect(style.height).toBeUndefined();
 }finally{await act(async()=>tree.unmount());}
});
