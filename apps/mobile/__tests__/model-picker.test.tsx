import React from 'react';
jest.mock('react-native-reanimated',()=>({__esModule:true,default:{View:require('react-native').View}}));
import Renderer,{act} from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {FlatList,Modal,StyleSheet,Platform,KeyboardAvoidingView} from 'react-native';
import {SectionHeading,SectionActions,RoundAction,SectionAction} from '../components/section-ui';
import {menuThemes} from '../menu-theme';
const menuTheme=menuThemes.dark;
const {colors}=menuTheme;
import {ModelPicker,type ModelOption} from '../components/model-picker';
jest.mock('../components/ui/button',()=>({Button:require('react-native').Pressable}));
jest.mock('@react-native-async-storage/async-storage',()=>{const values=new Map();return{getItem:jest.fn(async(key:string)=>values.get(key)??null),setItem:jest.fn(async(key:string,value:string)=>{values.set(key,value);}),clear:jest.fn(async()=>values.clear())};});
jest.mock('react-native-safe-area-context',()=>({SafeAreaView:require('react-native').View}));
jest.mock('lucide-react-native',()=>({Check:()=>null,ChevronDown:()=>null,ChevronUp:()=>null,Search:()=>null,Star:()=>null,X:()=>null}));
const models:ModelOption[]=[{provider:'openai',modelId:'alpha',name:'Alpha',thinkingLevels:['off','medium']},{provider:'other',modelId:'soul',name:'Soul',thinkingLevels:['medium','high']}];
const current={model:{provider:'openai',modelId:'alpha'},thinkingLevel:'medium'};
const find=(tree:Renderer.ReactTestRenderer,label:string)=>tree.root.findAll(n=>n.props.accessibilityLabel===label&&typeof n.props.onPress==='function')[0];
const radios=(tree:Renderer.ReactTestRenderer)=>tree.root.findAll(n=>n.props.accessibilityRole==='radio'&&n.props.accessibilityLabel?.startsWith('Select ')&&typeof n.props.onPress==='function');
const openProviders=async(tree:Renderer.ReactTestRenderer)=>{await act(async()=>find(tree,'Filter by provider').props.onPress());};
const openEffort=async(tree:Renderer.ReactTestRenderer)=>{await act(async()=>find(tree,'Thinking effort').props.onPress());};
beforeEach(async()=>{await AsyncStorage.clear();});
test('current model is highlighted in its row without duplicate summaries and all providers are visible initially',async()=>{
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(<ModelPicker visible models={models} current={current} onClose={()=>{}} onApply={jest.fn()}/>);});
 expect(tree.root.findAll(n=>typeof n.props.children==='string').map(n=>n.props.children).join(' ')).not.toContain('Current model');expect(StyleSheet.flatten(tree.root.findByProps({testID:'model-row-openai-alpha'}).props.style).backgroundColor).toBe(colors.selectedSurface);expect(find(tree,'Select Alpha (openai)').props.accessibilityState.checked).toBe(true);expect(find(tree,'Select Alpha (openai)').props.accessibilityHint).toBe('Currently applied model');expect(radios(tree).map(n=>n.props.accessibilityLabel)).toEqual(['Select Alpha (openai)','Select Soul (other)']);
 await act(async()=>tree.unmount());
});
test('favourite is saved, pinned before alphabetical models, and restored after remount',async()=>{
 let tree!:Renderer.ReactTestRenderer;const props={visible:true,models,current,onClose:()=>{},onApply:jest.fn()};
 await act(async()=>{tree=Renderer.create(<ModelPicker {...props}/>);});
 await act(async()=>find(tree,'Favourite Soul (other)').props.onPress());
 expect(radios(tree)[0].props.accessibilityLabel).toBe('Select Soul (other)');
 expect(await AsyncStorage.getItem('model-favorites:v1')).toContain('soul');
 await act(async()=>tree.unmount());await act(async()=>{tree=Renderer.create(<ModelPicker {...props}/>);});
 expect(radios(tree)[0].props.accessibilityLabel).toBe('Select Soul (other)');
 await act(async()=>find(tree,'Unfavourite Soul (other)').props.onPress());
 expect(radios(tree)[0].props.accessibilityLabel).toBe('Select Alpha (openai)');
 await act(async()=>tree.unmount());
});
test('selection preserves supported thinking and applies exact model identity',async()=>{
 const apply=jest.fn(async()=>{});let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ModelPicker visible models={models} current={current} onClose={()=>{}} onApply={apply}/>);});
 await act(async()=>find(tree,'Select Soul (other)').props.onPress());await openEffort(tree);await act(async()=>find(tree,'High thinking').props.onPress());await act(async()=>find(tree,'Apply model selection').props.onPress());
 expect(apply).toHaveBeenCalledWith({model:{provider:'other',modelId:'soul'},thinkingLevel:'high'});await act(async()=>tree.unmount());
});
test('failed favourite save is reported without pinning an unsaved choice',async()=>{
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(<ModelPicker visible models={models} current={current} onClose={()=>{}} onApply={jest.fn()}/>);});
 const original=(AsyncStorage.setItem as jest.Mock).getMockImplementation()!;
 const fail=(AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(Error('Disk full'));
 await act(async()=>find(tree,'Favourite Soul (other)').props.onPress());expect(radios(tree)[0].props.accessibilityLabel).toBe('Select Alpha (openai)');expect(tree.root.findAll(n=>typeof n.props.children==='string').map(n=>n.props.children).join(' ')).toContain('Could not save favourites');fail.mockImplementation(original);await act(async()=>tree.unmount());
});
test('favourites obey provider filter and global search across providers without losing saved identity',async()=>{
 await AsyncStorage.setItem('model-favorites:v1',JSON.stringify([JSON.stringify(['other','soul'])]));
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(<ModelPicker visible models={models} current={current} onClose={()=>{}} onApply={jest.fn()}/>);});
 await openProviders(tree);
 await act(async()=>find(tree,'openai').props.onPress());expect(radios(tree).map(n=>n.props.accessibilityLabel)).toEqual(['Select Alpha (openai)']);
 // Search spans all providers even while a provider filter is active.
 await act(async()=>tree.root.findAll(n=>n.props.accessibilityLabel==='Search models'&&typeof n.props.onChangeText==='function')[0].props.onChangeText('soul'));
 expect(tree.root.findByProps({testID:'global-search-hint'})).toBeDefined();
 expect(find(tree,'Filter by provider')).toBeUndefined();
 expect(radios(tree).map(n=>n.props.accessibilityLabel)).toEqual(['Select Soul (other)']);
 await act(async()=>tree.root.findAll(n=>n.props.accessibilityLabel==='Search models'&&typeof n.props.onChangeText==='function')[0].props.onChangeText(''));
 expect(radios(tree).map(n=>n.props.accessibilityLabel)).toEqual(['Select Alpha (openai)']);
 await openProviders(tree);
 await act(async()=>find(tree,'All providers').props.onPress());
 expect(radios(tree).map(n=>n.props.accessibilityLabel)).toEqual(['Select Soul (other)','Select Alpha (openai)']);
 expect(await AsyncStorage.getItem('model-favorites:v1')).toContain('soul');await act(async()=>tree.unmount());
});

// Read text once from the native leaves, including mixed provider/status captions.
const textContent=(node:Renderer.ReactTestInstance):string=>node.children.map(child=>typeof child==='string'?child:textContent(child)).join(' ');

test('thinking effort and provider selectors stay compact and bounded while Apply stays in a persistent bottom footer, never in the catalog footer',async()=>{
 const catalog=[...models,...Array.from({length:80},(_,i)=>({provider:`provider-${i%12}`,modelId:`extra-${i}`,name:`Extra ${i}`,thinkingLevels:['medium']}))];
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ModelPicker visible models={catalog} current={current} onClose={()=>{}} onApply={jest.fn()}/>);});
 const list=tree.root.findByType(FlatList);
 const panel=tree.root.findByProps({testID:'selected-model-panel'});
 const controls=tree.root.findByProps({testID:'selected-model-controls'});
 const effortTrigger=tree.root.findByProps({testID:'thinking-effort-trigger'});
 expect(effortTrigger.props.accessibilityValue).toEqual({text:'Medium'});
 expect(list.props.data).toHaveLength(catalog.length);
 expect(StyleSheet.flatten(list.props.style)).toMatchObject({flex:1,minHeight:0});
 expect(tree.root.findByType(SectionHeading).props.children).toBeUndefined();
 expect(StyleSheet.flatten(tree.root.findByType(SectionActions).parent!.props.style)).toMatchObject({position:'absolute',bottom:0});
 expect(list.parent!.props.testID).toBe('section-scroll-host');
 expect(list.findAllByProps({testID:'section-footer'})).toHaveLength(0);
 expect(list.props.ListFooterComponent).toBeUndefined();
 expect(list.findAll(n=>n.props.testID==='selected-model-panel')).toHaveLength(0);
 expect(textContent(controls)).not.toContain('Selected model');
 expect(textContent(controls)).not.toContain('Alpha');
 expect(textContent(controls)).toContain('Thinking effort');
 expect(panel.findAll(n=>n.props.accessibilityLabel==='Apply model selection')).toHaveLength(0);
 expect(tree.root.findByType(SectionActions).findByProps({testID:'section-footer-actions'}).findAll(n=>n.props.accessibilityLabel==='Apply model selection').length).toBeGreaterThan(0);
 // The bounded panel can shrink with the keyboard; its controls scroll while Apply stays outside that scroll.
 expect(StyleSheet.flatten(panel.props.style)).toMatchObject({maxHeight:'70%',flexShrink:1,minHeight:0});
 expect(StyleSheet.flatten(controls.props.style)).toMatchObject({flexShrink:1});
 expect(controls.props.keyboardShouldPersistTaps).toBe('handled');
 expect(controls.findAll(n=>n.props.accessibilityLabel==='Apply model selection')).toHaveLength(0);
 const overlay=tree.root.findByProps({testID:'section-footer-overlay'});
 act(()=>overlay.props.onLayout({nativeEvent:{layout:{height:176}}}));
 expect(StyleSheet.flatten(controls.props.contentContainerStyle).paddingBottom).toBe(196);
 expect(tree.root.findByType(FlatList)===list).toBe(true);
 expect(tree.root.findByProps({testID:'selected-model-controls'})===controls).toBe(true);
 expect(textContent(controls)).not.toContain('Alpha');
 expect(StyleSheet.flatten(tree.root.findByProps({testID:'section-footer'}).props.style)).toMatchObject({backgroundColor:'transparent',borderTopWidth:0});

 // Expanded provider list is bounded in height and scrollable so many providers never displace catalog/footer.
 await openProviders(tree);
 const providerList=tree.root.findByProps({testID:'provider-selector-list'});
 const providerListStyle=StyleSheet.flatten(providerList.props.style);
 expect(typeof providerListStyle.maxHeight).toBe('number');
 expect(providerListStyle.maxHeight).toBeGreaterThanOrEqual(120);
 expect(providerListStyle.maxHeight).toBeLessThanOrEqual(240);
 expect(tree.root.findByProps({testID:'provider-selector-scroll'}).props.keyboardShouldPersistTaps).toBe('handled');
 expect(StyleSheet.flatten(find(tree,'All providers').props.style).minHeight).toBeGreaterThanOrEqual(48);
 expect(StyleSheet.flatten(find(tree,'openai').props.style).minHeight).toBeGreaterThanOrEqual(48);
 await openEffort(tree);
 expect(tree.root.findAllByProps({testID:'provider-selector-list'})).toHaveLength(0);
 expect(StyleSheet.flatten(find(tree,'Off thinking').props.style).minHeight).toBeGreaterThanOrEqual(48);
 expect(StyleSheet.flatten(find(tree,'Medium thinking').props.style).minHeight).toBeGreaterThanOrEqual(48);
 expect(StyleSheet.flatten(find(tree,'Apply model selection').props.style)).toMatchObject({height:'auto',minHeight:48});
 await act(async()=>tree.unmount());
});

test('staged model and effort stay reachable through an empty search without changing current until Apply',async()=>{
 const apply=jest.fn(async()=>{});let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ModelPicker visible models={models} current={current} onClose={()=>{}} onApply={apply}/>);});
 await act(async()=>find(tree,'Select Soul (other)').props.onPress());
 await openEffort(tree);
 await act(async()=>find(tree,'High thinking').props.onPress());
 expect(find(tree,'Select Alpha (openai)').props.accessibilityState.checked).toBe(false);
 expect(find(tree,'Select Soul (other)').props.accessibilityState.checked).toBe(true);
 expect(find(tree,'Thinking effort').props.accessibilityValue).toEqual({text:'High'});
 expect(tree.root.findByType(ModelPicker).props.current).toEqual(current);
 expect(find(tree,'Select Alpha (openai)').props.accessibilityHint).toBe('Currently applied model');
 const controls=tree.root.findByProps({testID:'selected-model-controls'});
 expect(textContent(controls)).not.toContain('Changes not applied');
 await act(async()=>tree.root.findAll(n=>n.props.accessibilityLabel==='Search models'&&typeof n.props.onChangeText==='function')[0].props.onChangeText('no matching model'));
 expect(radios(tree)).toHaveLength(0);
 expect(textContent(tree.root.findByProps({testID:'filtered-model-selection'}))).toContain('Soul');
 expect(find(tree,'Thinking effort').props.accessibilityValue).toEqual({text:'High'});
 expect(find(tree,'Apply model selection').props.disabled).toBe(false);
 expect(apply).not.toHaveBeenCalled();
 await act(async()=>find(tree,'Apply model selection').props.onPress());
 expect(apply).toHaveBeenCalledTimes(1);
 expect(apply).toHaveBeenCalledWith({model:{provider:'other',modelId:'soul'},thinkingLevel:'high'});
 // Resolving the callback alone must not invent a new authoritative current model.
 expect(tree.root.findByType(ModelPicker).props.current).toEqual(current);
 await act(async()=>tree.update(<ModelPicker visible models={models} current={{model:{provider:'other',modelId:'soul'},thinkingLevel:'high'}} onClose={()=>{}} onApply={apply}/>));
 expect(find(tree,'Select Soul (other)').props.accessibilityHint).toBe('Currently applied model');
 expect(tree.root.findAllByProps({testID:'current-model-summary'})).toHaveLength(0);
 await act(async()=>tree.unmount());
});

test('closing without Apply discards staged changes on reopen',async()=>{
 const apply=jest.fn(async()=>{}),close=jest.fn();let tree!:Renderer.ReactTestRenderer;
 const props={models,current,onClose:close,onApply:apply};
 await act(async()=>{tree=Renderer.create(<ModelPicker visible {...props}/>);});
 await act(async()=>find(tree,'Select Soul (other)').props.onPress());
 await openEffort(tree);
 await act(async()=>find(tree,'High thinking').props.onPress());
 await act(async()=>tree.root.findByType(Modal).props.onRequestClose());
 expect(close).toHaveBeenCalledTimes(1);
 expect(apply).not.toHaveBeenCalled();
 await act(async()=>tree.update(<ModelPicker visible={false} {...props}/>));
 await act(async()=>tree.update(<ModelPicker visible {...props}/>));
 expect(find(tree,'Select Alpha (openai)').props.accessibilityState.checked).toBe(true);
 expect(find(tree,'Thinking effort').props.accessibilityValue).toEqual({text:'Medium'});
 expect(tree.root.findAllByProps({testID:'current-model-summary'})).toHaveLength(0);
 await act(async()=>tree.unmount());
});

test('effort-only edits are staged and unsupported effort resets when choosing another model',async()=>{
 let tree!:Renderer.ReactTestRenderer;const apply=jest.fn(async()=>{});
 await act(async()=>{tree=Renderer.create(<ModelPicker visible models={models} current={current} onClose={()=>{}} onApply={apply}/>);});
 await openEffort(tree);
 await act(async()=>find(tree,'Off thinking').props.onPress());
 expect(find(tree,'Thinking effort').props.accessibilityValue).toEqual({text:'Off'});
 await act(async()=>find(tree,'Select Soul (other)').props.onPress());
 expect(find(tree,'Thinking effort').props.accessibilityValue).toEqual({text:'Medium'});
 await openEffort(tree);
 expect(tree.root.findAll(n=>n.props.accessibilityLabel==='Off thinking')).toHaveLength(0);
 expect(find(tree,'Medium thinking').props.accessibilityState.checked).toBe(true);
 expect(apply).not.toHaveBeenCalled();
 await act(async()=>tree.unmount());
});

test('failed Apply retains the staged choice and allows retrying from Apply',async()=>{
 const apply=jest.fn().mockRejectedValueOnce(Error('Server rejected selection')).mockResolvedValueOnce(undefined);
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ModelPicker visible models={models} current={current} onClose={()=>{}} onApply={apply}/>);});
 await act(async()=>find(tree,'Select Soul (other)').props.onPress());
 await openEffort(tree);
 await act(async()=>find(tree,'High thinking').props.onPress());
 await act(async()=>find(tree,'Apply model selection').props.onPress());
 expect(textContent(tree.root.findByProps({testID:'selected-model-controls'}))).toContain('Server rejected selection');
 expect(tree.root.findByType(ModelPicker).props.current).toEqual(current);
 expect(find(tree,'Thinking effort').props.accessibilityValue).toEqual({text:'High'});
 expect(find(tree,'Apply model selection').props.disabled).toBe(false);
 await act(async()=>find(tree,'Apply model selection').props.onPress());
 expect(apply).toHaveBeenCalledTimes(2);
 expect(apply).toHaveBeenLastCalledWith({model:{provider:'other',modelId:'soul'},thinkingLevel:'high'});
 await act(async()=>tree.unmount());
});

test('Apply locks editing and dismissal while the authoritative callback is pending',async()=>{
 let finish!:()=>void;const apply=jest.fn(()=>new Promise<void>(resolve=>{finish=resolve;})),close=jest.fn();
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ModelPicker visible models={models} current={current} onClose={close} onApply={apply}/>);});
 await act(async()=>find(tree,'Apply model selection').props.onPress());
 for(const label of ['Apply model selection','Thinking effort','Select Soul (other)','Filter by provider'])expect(find(tree,label).props.disabled).toBe(true);
 await act(async()=>tree.root.findByType(Modal).props.onRequestClose());
 expect(close).not.toHaveBeenCalled();
 await act(async()=>finish());
 expect(find(tree,'Apply model selection').props.disabled).toBe(false);
 await act(async()=>tree.unmount());
});


test('model modal keeps Cancel left and Apply right with a persistent search, compact selectors and flat rows',async()=>{
 const close=jest.fn();let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ModelPicker visible models={models} current={current} onClose={close} onApply={jest.fn()}/>);});
 try{
  const heading=tree.root.findByType(SectionHeading);
  expect(heading.props.title).toBe('Model & thinking');
  expect(heading.props.onBack).toBeUndefined();
  expect(heading.findAllByType(RoundAction)).toHaveLength(0);
  const footer=tree.root.findByType(SectionActions);
  const leading=footer.findByProps({testID:'section-footer-leading'});
  expect(leading.findAllByType(SectionAction).map(node=>[node.props.label,node.props.text])).toEqual([['Close model selection','Cancel']]);
  expect(footer.findByProps({testID:'section-footer-actions'}).findAll(node=>node.props.accessibilityLabel==='Apply model selection').length).toBeGreaterThan(0);
  const searchHeader=tree.root.findByProps({testID:'model-search-header'});
  expect(searchHeader.findAll(node=>node.props.accessibilityLabel==='Search models').length).toBeGreaterThan(0);
  expect(tree.root.findByType(FlatList).findAllByProps({testID:'model-search-header'})).toHaveLength(0);
  expect(searchHeader.findAllByProps({testID:'current-model-summary'})).toHaveLength(0);
  expect(tree.root.findAllByProps({testID:'current-model-summary'})).toHaveLength(0);
  expect(StyleSheet.flatten(tree.root.findByProps({testID:'model-row-openai-alpha'}).props.style).backgroundColor).toBe(colors.selectedSurface);
  expect(StyleSheet.flatten(find(tree,'Filter by provider').props.style)).toMatchObject({borderRadius:12,minHeight:48});
  expect(StyleSheet.flatten(find(tree,'Thinking effort').props.style)).toMatchObject({borderRadius:12,minHeight:48});
  expect(StyleSheet.flatten(find(tree,'Apply model selection').props.style)).toMatchObject({borderRadius:12,borderColor:colors.accent,backgroundColor:colors.accent});
  const plainRow=tree.root.findByProps({testID:'model-row-other-soul'});
  expect(StyleSheet.flatten(plainRow.props.style).borderWidth).toBeUndefined();
  await act(async()=>find(tree,'Close model selection').props.onPress());expect(close).toHaveBeenCalledTimes(1);
 }finally{await act(async()=>tree.unmount());}
});


test.each(['android','ios'])('model dialog measures keyboard overlap without duplicating Activity inset padding (%s)',async os=>{
 const originalOS=Object.getOwnPropertyDescriptor(Platform,'OS')!;
 Object.defineProperty(Platform,'OS',{configurable:true,value:os});
 let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<ModelPicker visible models={models} current={current} onClose={()=>{}} onApply={jest.fn()}/>);});
  const modal=tree.root.findByType(Modal),avoidance=tree.root.findByType(KeyboardAvoidingView);
  expect(modal.props.animationType).toBe('none'); // Motion is gated until accessibility preferences are known.
  expect(modal.props.statusBarTranslucent).not.toBe(true);
  expect(modal.props.navigationBarTranslucent).not.toBe(true);
  expect(avoidance.props.enabled).toBe(true);
  expect(avoidance.props.behavior).toBe(os==='ios'?'padding':'height');
  expect(StyleSheet.flatten(avoidance.props.style).paddingBottom).toBeUndefined();
 }finally{
  if(tree)await act(async()=>tree.unmount());
  Object.defineProperty(Platform,'OS',originalOS);
 }
});

test('model search stays next to its heading and does not remount or lose a draft selection after filtering',async()=>{
 const {Text:AppText,TextInput:AppTextInput}=require('../components/app-text');
 let tree!:Renderer.ReactTestRenderer;const apply=jest.fn();
 await act(async()=>{tree=Renderer.create(<ModelPicker visible models={models} current={current} onClose={()=>{}} onApply={apply}/>);});
 const header=tree.root.findByProps({testID:'model-search-header'}),input=header.findByType(AppTextInput);
 await act(async()=>find(tree,'Select Soul (other)').props.onPress());
 act(()=>input.props.onChangeText('nothing matches'));
 expect(header.findByType(AppTextInput)).toBe(input);
 expect(input.props.value).toBe('nothing matches');expect(input.props.typography).toBe('ui');
 expect(radios(tree)).toHaveLength(0);
 expect(textContent(tree.root.findByProps({testID:'filtered-model-selection'}))).toContain('Soul');
 expect(find(tree,'Thinking effort').props.accessibilityValue).toEqual({text:'Medium'});
 expect(tree.root.findAllByType(AppText).every(node=>node.props.typography==='ui')).toBe(true);
 expect(apply).not.toHaveBeenCalled();
 await act(async()=>tree.unmount());
});

test('the applied model stays marked while a different model is staged, and effort selector shows the chosen level',async()=>{
 let tree!:Renderer.ReactTestRenderer;const apply=jest.fn();
 await act(async()=>{tree=Renderer.create(<ModelPicker visible models={models} current={current} onClose={()=>{}} onApply={apply}/>);});
 try{
  const list=tree.root.findByType(FlatList);
  expect(find(tree,'Thinking effort').props.accessibilityValue).toEqual({text:'Medium'});
  await openEffort(tree);
  await act(async()=>find(tree,'Off thinking').props.onPress());
  expect(find(tree,'Thinking effort').props.accessibilityValue).toEqual({text:'Off'});
  await act(async()=>find(tree,'Select Soul (other)').props.onPress());
  expect(tree.root.findByProps({testID:'model-applied-openai-alpha'})).toBeDefined();
  expect(find(tree,'Select Alpha (openai)').props.accessibilityState.checked).toBe(false);expect(find(tree,'Select Soul (other)').props.accessibilityState.checked).toBe(true);
  expect(find(tree,'Select Alpha (openai)').props.accessibilityHint).toBe('Currently applied model');
  expect(find(tree,'Thinking effort').props.accessibilityValue).toEqual({text:'Medium'});
  expect(tree.root.findByType(FlatList)===list).toBe(true);expect(apply).not.toHaveBeenCalled();
 }finally{await act(async()=>tree.unmount());}
});

test.each(['light','dark'] as const)('%s catalog groups keep inset dividers, independent current/selection/favourite states and wrapping titles',async scheme=>{
 const {ThemeContext,tokens}=require('../theme-context'),menuTheme=menuThemes[scheme];
 const {Text:AppText}=require('../components/app-text');
 const longName='Zeta model with an intentionally long readable catalog title';
 const catalog=[...models,{provider:'openai',modelId:'zeta',name:longName,thinkingLevels:['medium']},{provider:'hidden',modelId:'no-key',name:'Unavailable provider model',available:false,thinkingLevels:['medium']}];
 await AsyncStorage.setItem('model-favorites:v1',JSON.stringify([JSON.stringify(['other','soul'])]));
 const apply=jest.fn();let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ThemeContext.Provider value={tokens[scheme]}><ModelPicker visible models={catalog} current={current} onClose={()=>{}} onApply={apply}/></ThemeContext.Provider>);});
 try{
  const row=(id:string)=>StyleSheet.flatten(tree.root.findByProps({testID:`model-row-${id}`}).props.style);
  expect(row('other-soul')).toMatchObject({backgroundColor:menuTheme.colors.panel,borderTopLeftRadius:16,borderBottomLeftRadius:16});
  expect(row('openai-alpha').borderTopLeftRadius).toBe(16);expect(row('openai-alpha').borderBottomLeftRadius).toBeUndefined();
  expect(row('openai-zeta').borderBottomLeftRadius).toBe(16);expect(row('openai-zeta').borderTopLeftRadius).toBeUndefined();
  const dividers=tree.root.findAll(node=>node.props.testID==='model-row-separator'&&typeof node.type==='string');expect(dividers).toHaveLength(1);
  expect(StyleSheet.flatten(dividers[0].props.style)).toMatchObject({left:14,right:14,height:StyleSheet.hairlineWidth});
  expect(find(tree,'Select Unavailable provider model (hidden)')).toBeUndefined();
  expect(StyleSheet.flatten(find(tree,'Unfavourite Soul (other)').props.style)).toMatchObject({minWidth:48,minHeight:48});
  expect(StyleSheet.flatten(find(tree,'Unfavourite Soul (other)').props.style).borderWidth).toBeUndefined();
  await act(async()=>find(tree,`Select ${longName} (openai)`).props.onPress());
  expect(find(tree,`Select ${longName} (openai)`).props.accessibilityState.checked).toBe(true);
  expect(row('openai-zeta').backgroundColor).toBe(menuTheme.colors.selectedSurface);
  expect(tree.root.findByProps({testID:'model-applied-openai-alpha'})).toBeDefined();
  expect(find(tree,'Select Alpha (openai)').props.accessibilityHint).toBe('Currently applied model');
  expect(find(tree,'Unfavourite Soul (other)').props.accessibilityState.selected).toBe(true);
  const title=tree.root.findAllByType(AppText).find(node=>node.props.children===longName)!;
  expect(title.props.numberOfLines).toBeUndefined();expect(title.props.allowFontScaling).not.toBe(false);
  expect(StyleSheet.flatten(title.props.style)).toMatchObject({fontSize:15,lineHeight:22,flexShrink:1});
  expect(apply).not.toHaveBeenCalled();
 }finally{await act(async()=>tree.unmount());}
});

test('model picker shows provider counts, search result count, and one-tap Clear search recovery',async()=>{
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ModelPicker visible models={models} current={current} onClose={()=>{}} onApply={jest.fn()}/>);});
 try{
  await openProviders(tree);
  expect(textContent(tree.root.findByProps({testID:'provider-selector-list'}))).toContain('All providers 2');
  expect(textContent(tree.root.findByProps({testID:'provider-selector-list'}))).toContain('openai 1');
  await openProviders(tree);

  const search=tree.root.findAll(n=>n.props.accessibilityLabel==='Search models'&&typeof n.props.onChangeText==='function')[0];
  await act(async()=>search.props.onChangeText('soul'));
  expect(textContent(tree.root.findByProps({testID:'model-search-count'}))).toBe('1 model');

  await act(async()=>search.props.onChangeText('no-such-model'));
  expect(radios(tree)).toHaveLength(0);
  const clearBtn=find(tree,'Clear model search');
  expect(clearBtn).toBeDefined();
  expect(StyleSheet.flatten(clearBtn.props.style).minHeight).toBeGreaterThanOrEqual(48);
  await act(async()=>clearBtn.props.onPress());
  expect(radios(tree)).toHaveLength(2);
 }finally{await act(async()=>tree.unmount());}
});

test('external runtime model picker supports opaque IDs, custom thinking labels, zero-effort models, CLI default, and error retry',async()=>{
 const externalModels=[
  {provider:'agy',modelId:'__default__',name:'CLI default',available:true,thinkingLevels:[],isDefaultOption:true},
  {provider:'agy',modelId:'gemini-4-neon',name:'Gemini 4 Neon',available:true,thinkingLevels:['low','medium','high','xhigh'],thinkingLabels:{low:'Low',medium:'Medium',high:'High',xhigh:'Extra'},defaultThinkingLevel:'high'},
  {provider:'agy',modelId:'gemini-pro-orchestrator-neon',name:'Orchestrator (Neon)',available:true,thinkingLevels:[]},
 ];
 const apply=jest.fn(async()=>{});
 const close=jest.fn();
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{
  tree=Renderer.create(
   <ModelPicker
    visible
    title="AGY model"
    showFavorites={false}
    models={externalModels}
    current={{model:{provider:'agy',modelId:'__default__'}}}
    onClose={close}
    onApply={apply}
   />,
  );
 });
 try{
  // Selecting Gemini 4 Neon picks its model-specific default (high) and exposes AGY's Extra label
  await act(async()=>find(tree,'Select Gemini 4 Neon (agy)').props.onPress());
  expect(find(tree,'Thinking effort').props.accessibilityValue).toEqual({text:'High'});
  await openEffort(tree);
  await act(async()=>find(tree,'Extra thinking').props.onPress());
  expect(find(tree,'Thinking effort').props.accessibilityValue).toEqual({text:'Extra'});
  await act(async()=>find(tree,'Apply model selection').props.onPress());
  expect(apply).toHaveBeenCalledWith({model:{provider:'agy',modelId:'gemini-4-neon'},thinkingLevel:'xhigh'});

  // Selecting Orchestrator (no thinking levels) hides thinking selector and keeps Apply enabled
  apply.mockClear();
  await act(async()=>find(tree,'Select Orchestrator (Neon) (agy)').props.onPress());
  expect(find(tree,'Thinking effort')).toBeUndefined();
  expect(find(tree,'Apply model selection').props.disabled).toBe(false);
  await act(async()=>find(tree,'Apply model selection').props.onPress());
  expect(apply).toHaveBeenCalledWith({model:{provider:'agy',modelId:'gemini-pro-orchestrator-neon'}});

  // Selecting CLI default resets model/thinking to undefined
  apply.mockClear();
  await act(async()=>find(tree,'Select CLI default').props.onPress());
  await act(async()=>find(tree,'Apply model selection').props.onPress());
  expect(apply).toHaveBeenCalledWith({model:undefined,thinkingLevel:undefined});

  // Cancel leaves selection intact and calls onClose
  apply.mockClear();
  await act(async()=>find(tree,'Close model selection').props.onPress());
  expect(close).toHaveBeenCalledTimes(1);
  expect(apply).not.toHaveBeenCalled();

  // Error + Retry state when external catalog fails to load
  const retry=jest.fn();
  await act(async()=>{
   tree.update(
    <ModelPicker
     visible
     title="AGY model"
     showFavorites={false}
     models={[]}
     loadError="Could not read AGY models"
     onRetry={retry}
     current={{}}
     onClose={close}
     onApply={apply}
    />,
   );
  });
  expect(textContent(tree.root)).toContain('Could not read AGY models');
  await act(async()=>find(tree,'Retry loading models').props.onPress());
  expect(retry).toHaveBeenCalledTimes(1);
 }finally{await act(async()=>tree.unmount());}
});
