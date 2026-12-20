import React from 'react';
import {StyleSheet} from 'react-native';
jest.mock('react-native-reanimated',()=>({__esModule:true,default:{View:require('react-native').View}}));
import Renderer,{act} from 'react-test-renderer';
import {RuntimePicker,DEFAULT_CHAT_RUNTIMES,type ChatRuntimeOption} from '../components/runtime-picker';

jest.mock('react-native-safe-area-context',()=>({SafeAreaView:require('react-native').View}));
jest.mock('lucide-react-native',()=>({Check:()=>null,ChevronDown:()=>null,ChevronRight:()=>null,ChevronUp:()=>null}));

const findButton=(tree:Renderer.ReactTestRenderer,label:string)=>
 tree.root.findAll(n=>n.props.accessibilityLabel===label&&typeof n.props.onPress==='function')[0];

test('shows Pi Durable, Oh My Pi, and AGY and applies selected runtime',async()=>{
 const onApply=jest.fn(async()=>{});
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{
  tree=Renderer.create(
   <RuntimePicker
    visible
    runtimes={DEFAULT_CHAT_RUNTIMES}
    current="pi"
    onClose={()=>{}}
    onApply={onApply}
   />,
  );
 });

 expect(findButton(tree,'Select Pi Durable').props.accessibilityState.checked).toBe(true);
 expect(findButton(tree,'Select Oh My Pi').props.accessibilityState.checked).toBe(false);
 expect(findButton(tree,'Select AGY').props.accessibilityState.checked).toBe(false);

 await act(async()=>{findButton(tree,'Select Oh My Pi').props.onPress();});
 expect(findButton(tree,'Select Oh My Pi').props.accessibilityState.checked).toBe(true);

 await act(async()=>{findButton(tree,'Apply runtime selection').props.onPress();});
 expect(onApply).toHaveBeenCalledWith('omp');

 await act(async()=>{tree.unmount();});
});

test('disables unavailable runtimes and blocks switching while busy',async()=>{
 const runtimes:ChatRuntimeOption[]=DEFAULT_CHAT_RUNTIMES.map(item=>item.id==='agy'?{...item,available:false}:item);
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{
  tree=Renderer.create(
   <RuntimePicker
    visible
    busy
    runtimes={runtimes}
    current="pi"
    onClose={()=>{}}
    onApply={jest.fn()}
   />,
  );
 });

 expect(findButton(tree,'Select AGY').props.disabled).toBe(true);
 expect(findButton(tree,'Apply runtime selection').props.disabled).toBe(true);
 const text=tree.root.findAll(n=>typeof n.props.children==='string').map(n=>n.props.children).join(' ');
 expect(text).toContain('CLI not installed');
 expect(text).toContain('Stop the active turn before switching runtime.');

 await act(async()=>{tree.unmount();});
});

test('agent options mode switches runtime inline, opens model picker and work queue, and manages model-specific thinking options',async()=>{
 const onApply=jest.fn(async()=>{});
 const onOpenModelPicker=jest.fn();
 const onSelectThinking=jest.fn(async()=>{});
 const onOpenWorkQueue=jest.fn();
 const onRetryModels=jest.fn();
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{
  tree=Renderer.create(
   <RuntimePicker
    visible
    runtimes={DEFAULT_CHAT_RUNTIMES}
    current="agy"
    agentName="Bob"
    subtitle="Workstation · Main chat"
    modelLabel="Gemini 4 Neon"
    thinkingLabel="High"
    thinkingValue="high"
    thinkingOptions={[
     {value:'low',label:'Low'},
     {value:'medium',label:'Medium'},
     {value:'high',label:'High'},
     {value:'xhigh',label:'Extra'},
    ]}
    workSummary="Idle"
    contextSummary="42% context"
    onApply={onApply}
    onOpenModelPicker={onOpenModelPicker}
    onSelectThinking={onSelectThinking}
    onOpenWorkQueue={onOpenWorkQueue}
    onRetryModels={onRetryModels}
    onClose={()=>{}}
   />,
  );
 });

 const screen=StyleSheet.flatten(tree.root.findByProps({testID:'runtime-fullscreen'}).props.style);
 expect(screen.flex).toBe(1);
 expect(screen.maxHeight).toBeUndefined();
 expect(tree.root.findByProps({testID:'agent-options-header'}).findAllByProps({accessibilityLabel:'Close agent options'}).length).toBeGreaterThan(0);
 expect(tree.root.findByProps({testID:'agent-options-header'})).toBeDefined();
 expect(tree.root.findByProps({testID:'agent-options-model-row'}).props.accessibilityValue).toEqual({text:'Gemini 4 Neon'});

 // Tapping another runtime switches inline in Agent Options mode
 await act(async()=>{findButton(tree,'Select Oh My Pi').props.onPress();});
 expect(onApply).toHaveBeenCalledWith('omp');

 // Tapping Model opens shared ModelPicker
 await act(async()=>{tree.root.findByProps({testID:'agent-options-model-row'}).props.onPress();});
 expect(onOpenModelPicker).toHaveBeenCalledTimes(1);

 // Expanding Thinking shows real options and applies inline
 await act(async()=>{tree.root.findByProps({testID:'agent-options-thinking-row'}).props.onPress();});
 expect(tree.root.findByProps({testID:'agent-options-thinking-list'})).toBeDefined();
 await act(async()=>{findButton(tree,'Extra thinking').props.onPress();});
 expect(onSelectThinking).toHaveBeenCalledWith('xhigh');

 // Work & queue stays accessible with context summary
 const workRow=tree.root.findByProps({testID:'agent-options-work-row'});
 expect(workRow.props.accessibilityValue).toEqual({text:'Idle · 42% context'});
 await act(async()=>{workRow.props.onPress();});
 expect(onOpenWorkQueue).toHaveBeenCalledTimes(1);

 // Hides thinking row when model has no thinking levels, and shows Retry on modelError
 await act(async()=>{
  tree.update(
   <RuntimePicker
    visible
    runtimes={DEFAULT_CHAT_RUNTIMES}
    current="agy"
    agentName="Bob"
    modelLabel="Orchestrator (Neon)"
    modelError="Could not read AGY models"
    thinkingOptions={[]}
    onApply={onApply}
    onOpenModelPicker={onOpenModelPicker}
    onSelectThinking={onSelectThinking}
    onOpenWorkQueue={onOpenWorkQueue}
    onRetryModels={onRetryModels}
    onClose={()=>{}}
   />,
  );
 });
 expect(tree.root.findAllByProps({testID:'agent-options-thinking-row'})).toHaveLength(0);
 await act(async()=>{findButton(tree,'Retry loading models').props.onPress();});
 expect(onRetryModels).toHaveBeenCalledTimes(1);

 await act(async()=>{tree.unmount();});
 });

 test('hides manual compact for OMP, keeps Pi compact, and does not describe AGY rotation as Pi summarization',async()=>{
 const render=async(current:'pi'|'omp'|'agy')=>{
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{
  tree=Renderer.create(
   <RuntimePicker
    visible
    runtimes={DEFAULT_CHAT_RUNTIMES}
    current={current}
    onOpenWorkQueue={()=>{}}
    onCompactContext={async()=>{}}
    onResetContext={async()=>{}}
    onClose={()=>{}}
    onApply={async()=>{}}
   />,
  );
 });
 return tree;
 };
 const pi=await render('pi');
 expect(findButton(pi,'Compact context')).toBeTruthy();
 const omp=await render('omp');
 expect(omp.root.findAll(n=>n.props.accessibilityLabel==='Compact context'||n.props.accessibilityLabel==='Rotate AGY session')).toHaveLength(0);
 const agy=await render('agy');
 expect(findButton(agy,'Rotate AGY session').props.accessibilityLabel).toBe('Rotate AGY session');
 const agyText=agy.root.findAll(n=>typeof n.props.children==='string').map(n=>n.props.children).join(' ');
 expect(agyText).toContain('fresh AGY session');
 expect(agyText).not.toContain('Summarize earlier turns');
 await act(async()=>{pi.unmount();omp.unmount();agy.unmount();});
 });
