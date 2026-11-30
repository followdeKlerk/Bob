import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {StyleSheet} from 'react-native';
import {Circle,G,Path} from 'react-native-svg';
import {AgyUsageButton,readAgyView} from '../components/agy-usage';
import {QUOTA_PROVIDER_ICON_PATHS} from '../components/quota-provider-icon';
import {ThemeContext,tokens} from '../theme-context';
const quota=(name='Synthetic',remaining=42)=>({status:'ok',groups:[{name,buckets:[{id:'q',name:'Quota',window:'5h',remaining,resetsAt:'2030-01-01T00:00:00Z'}]},{name:'Another actual group',buckets:[{id:'w',name:'Allowance',window:'weekly',remaining:80,resetsAt:'2030-01-02T00:00:00Z'}]}]});
const button=(tree:Renderer.ReactTestRenderer,label:string)=>tree.root.findAll(n=>n.props.accessibilityLabel===label&&typeof n.props.onPress==='function')[0];
const text=(tree:Renderer.ReactTestRenderer)=>tree.root.findAll(n=>n.props.children!==undefined).flatMap(n=>React.Children.toArray(n.props.children).filter(c=>typeof c==='string'||typeof c==='number')).join(' ');
test('AGY view rejects malformed/nonfinite quota rather than drawing invented data',()=>{
 expect(readAgyView(quota())).toHaveLength(2);
 for(const remaining of [NaN,Infinity,-1,101])expect(readAgyView(quota('Synthetic',remaining))).toBeUndefined();
 expect(readAgyView({status:'ok',groups:[]})).toBeUndefined();
});
test('AGY circle names its actual group, details keep groups/windows separate and selection is accessible',async()=>{
 const request=jest.fn(async()=>quota());let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgyUsageButton scope="groups" workstation="Work PC" request={request}/>);});
 expect(request).toHaveBeenCalledTimes(1);expect(button(tree,'AGY usage limits').props.accessibilityValue.text).toContain('Synthetic: 5-hour 42% left');
 await act(async()=>button(tree,'AGY usage limits').props.onPress());
 expect(text(tree)).toContain('Work PC');expect(text(tree)).toContain('Another actual group');expect(text(tree)).toContain('Resets');
 act(()=>button(tree,'Show Another actual group in AGY circle').props.onPress());
 expect(button(tree,'Show Another actual group in AGY circle').props.accessibilityState.checked).toBe(true);
 expect(button(tree,'AGY usage limits').props.accessibilityValue.text).toContain('Another actual group: Weekly 80% left');
 act(()=>button(tree,'Close AGY limits').props.onPress());expect(button(tree,'AGY usage limits').props.accessibilityState.expanded).toBe(false);
 await act(async()=>tree.unmount());
});
test('workstation switch aborts old request and fences its late response',async()=>{
 let resolve!:(value:unknown)=>void;const old=jest.fn((_signal:AbortSignal)=>new Promise(r=>{resolve=r;})),next=jest.fn(async()=>quota('Second workstation',9));let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgyUsageButton scope="switch-old" request={old}/>);});
 const signal=old.mock.calls[0][0] as AbortSignal;
 await act(async()=>tree.update(<AgyUsageButton scope="switch-new" request={next}/>));expect(signal.aborted).toBe(true);
 await act(async()=>resolve(quota('Wrong old account',99)));
 expect(button(tree,'AGY usage limits').props.accessibilityValue.text).toContain('Second workstation');expect(button(tree,'AGY usage limits').props.accessibilityValue.text).not.toContain('Wrong old account');
 await act(async()=>tree.unmount());
});
test('focus remount uses independent scoped last-known cache then refreshes stale quota; unavailable clears rings',async()=>{
 jest.useFakeTimers();let tree!:Renderer.ReactTestRenderer;const request=jest.fn(async()=>quota('Cached AGY',12));
 try{
 await act(async()=>{tree=Renderer.create(<AgyUsageButton scope="focus-cache" request={request}/>);});await act(async()=>tree.unmount());
 await act(async()=>{tree=Renderer.create(<AgyUsageButton scope="focus-cache" request={request}/>);});expect(request).toHaveBeenCalledTimes(1);
 expect(button(tree,'AGY usage limits').props.accessibilityValue.text).toContain('Last checked');
 await act(async()=>tree.unmount());jest.advanceTimersByTime(61000);
 const missing=jest.fn(async()=>({status:'missing'}));
 await act(async()=>{tree=Renderer.create(<AgyUsageButton scope="focus-cache" request={missing}/>);});expect(missing).toHaveBeenCalledTimes(1);
 expect(button(tree,'AGY usage limits').props.accessibilityValue.text).toBe('No quota reading');
 await act(async()=>button(tree,'AGY usage limits').props.onPress());expect(text(tree)).toContain('AGY CLI was not found');
 }finally{await act(async()=>tree.unmount());jest.useRealTimers();}
});
test('hung mobile fetch times out, aborts and ignores late quota',async()=>{
 jest.useFakeTimers();let tree!:Renderer.ReactTestRenderer,resolve!:(value:unknown)=>void;const request=jest.fn((signal:AbortSignal)=>new Promise(r=>{resolve=r;}));
 try{
 await act(async()=>{tree=Renderer.create(<AgyUsageButton scope="timeout" request={request}/>);});
 await act(async()=>jest.advanceTimersByTime(15000));expect(request.mock.calls[0][0].aborted).toBe(true);
 await act(async()=>resolve(quota()));expect(button(tree,'AGY usage limits').props.accessibilityValue.text).toBe('No quota reading');
 }finally{await act(async()=>tree.unmount());jest.useRealTimers();}
});

test.each(['light','dark'] as const)('AGY circle renders centered themed Google icon with hidden decorative wrapper in %s mode',async(scheme)=>{
 const request=jest.fn(async()=>quota());let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ThemeContext.Provider value={tokens[scheme]}><AgyUsageButton scope={`icon-${scheme}`} request={request}/></ThemeContext.Provider>);});
 try{
  const trigger=button(tree,'AGY usage limits');
  const style=StyleSheet.flatten(trigger.props.style);
  expect(style.width).toBe(48);expect(style.height).toBe(48);
  expect(text(tree)).not.toContain('AGY');
  const decorative=trigger.findAll(n=>n.props.accessibilityElementsHidden===true)[0];
  expect(decorative.props.accessible).toBe(false);
  expect(decorative.props.importantForAccessibility).toBe('no-hide-descendants');
  const icon=decorative.findAll(n=>n.type===G&&n.props.testID==='quota-provider-icon-google')[0];
  expect(icon).toBeDefined();
  expect(icon.findAllByType(Path)[0].props.d).toBe(QUOTA_PROVIDER_ICON_PATHS.google);
  expect(icon.findAllByType(Path)[0].props.fill).toBe(tokens[scheme].colors.foreground);
 }finally{await act(async()=>tree.unmount());}
});

test('AGY detail sheet shows themed progress bars, ring legend and distinguishes explicit 0% from unavailable',async()=>{
 const zeroQuota={status:'ok',groups:[{name:'Zero Group',buckets:[{id:'z5',name:'Fast',window:'5h',remaining:0,resetsAt:'2030-01-01T00:00:00Z'},{id:'zw',name:'Weekly Pool',window:'weekly',remaining:55.5,resetsAt:'2030-01-07T00:00:00Z'}]}]};
 const request=jest.fn(async()=>zeroQuota);let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgyUsageButton scope="zero-vs-unavailable" workstation="Lab Box" request={request}/>);});
 try{
  expect(tree.root.findAll(n=>n.type===Circle&&n.props.testID==='agy-ring-5h')).toHaveLength(0);
  expect(tree.root.findAll(n=>n.type===Circle&&n.props.testID==='agy-ring-weekly')).toHaveLength(1);
  expect(button(tree,'AGY usage limits').props.accessibilityValue.text).toContain('Zero Group: 5-hour 0% left, Weekly 55.5% left');
  await act(async()=>button(tree,'AGY usage limits').props.onPress());
  const content=text(tree);
  expect(content).toContain('Lab Box · AGY CLI');
  expect(content).toContain('Outer ring: Weekly · Inner ring: 5-hour');
  expect(content).toContain('Fast · 5-hour');
  expect(content).toContain('0% left');
  expect(content).toContain('Weekly Pool · Weekly');
  expect(content).toContain('55.5% left');
  expect(StyleSheet.flatten(tree.root.findByProps({testID:'agy-bar-fill-0-0'}).props.style).width).toBe('0%');
  expect(StyleSheet.flatten(tree.root.findByProps({testID:'agy-bar-fill-0-1'}).props.style).width).toBe('55.5%');
 }finally{await act(async()=>tree.unmount());}
});

test('AGY does not aggregate or arbitrarily select multiple buckets sharing a window',async()=>{
 const duplicate={status:'ok',groups:[{name:'Multi Bucket',buckets:[{id:'a',name:'Model A',window:'5h',remaining:30,resetsAt:'2030-01-01T01:00:00Z'},{id:'b',name:'Model B',window:'5h',remaining:70,resetsAt:'2030-01-01T02:00:00Z'},{id:'w',name:'Shared Weekly',window:'weekly',remaining:90,resetsAt:'2030-01-07T00:00:00Z'}]}]};
 const request=jest.fn(async()=>duplicate);let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<AgyUsageButton scope="dup-window" request={request}/>);});
 try{
  expect(tree.root.findAll(n=>n.type===Circle&&n.props.testID==='agy-ring-5h')).toHaveLength(0);
  expect(tree.root.findAll(n=>n.type===Circle&&n.props.testID==='agy-ring-weekly')).toHaveLength(1);
  await act(async()=>button(tree,'AGY usage limits').props.onPress());
  const content=text(tree);
  expect(content).toContain('Multiple buckets share a window in this group; rings do not combine them.');
  expect(content).toContain('Model A · 5-hour');expect(content).toContain('30% left');
  expect(content).toContain('Model B · 5-hour');expect(content).toContain('70% left');
  expect(content).toContain('Shared Weekly · Weekly');expect(content).toContain('90% left');
  expect(StyleSheet.flatten(tree.root.findByProps({testID:'agy-bar-fill-0-0'}).props.style).width).toBe('30%');
  expect(StyleSheet.flatten(tree.root.findByProps({testID:'agy-bar-fill-0-1'}).props.style).width).toBe('70%');
  expect(StyleSheet.flatten(tree.root.findByProps({testID:'agy-bar-fill-0-2'}).props.style).width).toBe('90%');
 }finally{await act(async()=>tree.unmount());}
});
