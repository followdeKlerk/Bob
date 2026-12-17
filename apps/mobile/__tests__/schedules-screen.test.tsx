import {menuThemes} from '../menu-theme';
const menuTheme=menuThemes.dark;
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {AppState,StyleSheet,View,Text as NativeText} from 'react-native';
import {SectionHeading,SectionActions,RoundAction,SectionSegments,SectionAction} from '../components/section-ui';
import {menuChrome} from '../theme';
import {APP_FONT_FAMILY,APP_UI_FONT_FAMILY} from '../typography';
import {SchedulesScreen,ScheduleReceipt,ScheduleAlert,scheduleFrequency,type ScheduleJob} from '../components/schedules-screen';
jest.mock('uuid',()=>({v4:()=> '11111111-1111-4111-8111-111111111111'}));
jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
const job:ScheduleJob={id:'a'.repeat(32),revision:3,conversationId:9,title:'Check release notes',kind:'check',text:'Only report a new stable release.',timezone:'Europe/Warsaw',firstRunAt:1800000000000,nextRunAt:1800000000000,intervalMs:172800000,maxRuns:20,stopOnMatch:true,state:'active',runs:1,history:[{number:1,dueAt:1799900000000,startedAt:1799900000000,finishedAt:1799900000100,outcome:'no_change',lateByMs:0}]};
const text=(tree:Renderer.ReactTestRenderer)=>tree.root.findAll(n=>n.props.children!=null).map(n=>React.Children.toArray(n.props.children).filter(c=>typeof c==='string'||typeof c==='number').join('')).join(' ');
const press=(tree:Renderer.ReactTestRenderer,label:string)=>tree.root.findAll(n=>n.props.accessibilityLabel===label&&typeof n.props.onPress==='function')[0].props.onPress();
beforeEach(()=>{jest.spyOn(AppState,'addEventListener').mockReturnValue({remove:jest.fn()});});
afterEach(()=>jest.restoreAllMocks());

test('a stalled read expires independently of transport and permits retry without late overwrite',async()=>{
 jest.useFakeTimers();let release!:(value:unknown)=>void,signal!:AbortSignal;
 const request=jest.fn().mockImplementationOnce((_path,_method,_body,s)=>{signal=s;return new Promise(resolve=>{release=resolve;});}).mockResolvedValue({jobs:[{...job,title:'Fresh schedule'}]});let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<SchedulesScreen visible request={request} onCompose={()=>{}} onOpenChat={()=>{}}/>);});
  await act(async()=>press(tree,'Refresh schedules'));expect(request).toHaveBeenCalledTimes(1);
  await act(async()=>jest.advanceTimersByTime(15000));expect(signal.aborted).toBe(true);
  expect(tree.root.findAllByProps({accessibilityLabel:'Loading schedules'})).toHaveLength(0);expect(text(tree)).toContain('Schedule read timed out');
  await act(async()=>press(tree,'Refresh saved state'));expect(request).toHaveBeenCalledTimes(2);expect(text(tree)).toContain('Fresh schedule');
  await act(async()=>release({jobs:[{...job,title:'Obsolete schedule'}]}));expect(text(tree)).not.toContain('Obsolete schedule');expect(text(tree)).toContain('Fresh schedule');
  expect(request.mock.calls.every(args=>args[1]!=='POST')).toBe(true);
 }finally{await act(async()=>tree?.unmount());jest.useRealTimers();}
});
test('schedule list is a full overlay, shows honest timing, details, direct pause and source navigation',async()=>{
 let current=job;const request=jest.fn(async(_path:string,method?:string,body?:any)=>{if(method==='POST'){expect(body.operation).toEqual({action:'pause',id:job.id,expectedRevision:3});current={...job,state:'paused',revision:4,nextRunAt:undefined};return{persisted:true,...current};}return {jobs:[current]};});
 const compose=jest.fn(),open=jest.fn();let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<SchedulesScreen visible request={request} onCompose={compose} onOpenChat={open}/>);});
 expect(StyleSheet.flatten(tree.root.findByProps({testID:'schedules-screen'}).props.style)).toMatchObject({position:'absolute',top:0,bottom:0,zIndex:25});
 const pauseLabel=tree.root.findAllByType(NativeText).find(node=>node.props.children==='Pause')!;expect(StyleSheet.flatten(pauseLabel.props.style).fontFamily).toBe(APP_UI_FONT_FAMILY);
 expect(text(tree)).toContain('Next:');expect(text(tree)).not.toContain('Every 2 days (elapsed)');
 await act(async()=>press(tree,'Check release notes, active. Show details'));
 expect(text(tree)).toContain('Every 2 days (elapsed)');expect(text(tree)).toContain('Last run: no change');
 expect(text(tree)).toContain('delivery is not confirmed here');
 await act(async()=>press(tree,'Open source chat'));expect(open).toHaveBeenCalledWith(9);
 await act(async()=>press(tree,'Edit in chat'));expect(compose.mock.calls[0][0]).toContain(job.id);
 await act(async()=>press(tree,'Pause'));
 expect(request.mock.calls.filter(([,method])=>method==='POST')).toHaveLength(1);
 await act(async()=>tree.root.findAll(n=>n.props.accessibilityRole==='tab'&&typeof n.props.onPress==='function')[1].props.onPress());
 expect(text(tree)).toContain('paused');expect(tree.root.findAll(n=>n.props.accessibilityLabel==='Resume'&&typeof n.props.onPress==='function').length).toBeGreaterThan(0);
 await act(async()=>tree.unmount());
});

test('errors offer refresh and never retry an uncertain mutation automatically',async()=>{
 const request=jest.fn(async(_path:string,method?:string)=>{if(method==='POST')throw Error('Connection lost');return {jobs:[job]};});let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<SchedulesScreen visible request={request} onCompose={()=>{}} onOpenChat={()=>{}}/>);});
 await act(async()=>press(tree,'Pause'));expect(text(tree)).toContain('Refresh to check the saved state');
 expect(request.mock.calls.filter(([,method])=>method==='POST')).toHaveLength(1);
 await act(async()=>press(tree,'Refresh saved state'));expect(request.mock.calls.filter(([,method])=>method==='POST')).toHaveLength(1);
 await act(async()=>tree.unmount());
});

test('receipt and alert are readable without an interactive web surface',async()=>{
 const open=jest.fn();let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ScheduleReceipt job={job} onOpen={open}/>);});expect(text(tree)).toContain('Check release notes');expect(text(tree)).toContain('Next:');
 expect(tree.root.findAllByType(NativeText).every(node=>StyleSheet.flatten(node.props.style).fontFamily===APP_FONT_FAMILY)).toBe(true);
 act(()=>press(tree,'View schedule Check release notes'));expect(open).toHaveBeenCalledTimes(1);
 await act(async()=>tree.update(<ScheduleAlert data={{title:'Reminder',text:'Leave for the appointment'}} onOpen={open}/>));expect(text(tree)).toContain('Leave for the appointment');
 await act(async()=>tree.unmount());
 expect(scheduleFrequency({...job,intervalMs:3600000})).toBe('Every 1 hour (elapsed)');
});

test('backend switch/unmount discards a late schedule response',async()=>{
 let resolve!:(value:unknown)=>void;const request=()=>new Promise(r=>{resolve=r;});let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<SchedulesScreen visible request={request} onCompose={()=>{}} onOpenChat={()=>{}}/>);});
 await act(async()=>tree.unmount());await act(async()=>resolve({jobs:[job]}));
});

test('hide/reopen cancels the old read and starts a fresh scoped read without waiting for its response',async()=>{
 let firstSignal:AbortSignal|undefined;
 const request=jest.fn().mockImplementationOnce((_path:string,_method?:string,_body?:unknown,signal?:AbortSignal)=>{firstSignal=signal;return new Promise(()=>{});}).mockResolvedValue({jobs:[job]});let tree!:Renderer.ReactTestRenderer;
 const props={request,onCompose:()=>{},onOpenChat:()=>{}};
 await act(async()=>{tree=Renderer.create(<SchedulesScreen visible {...props}/>);});
 await act(async()=>tree.update(<SchedulesScreen visible={false} {...props}/>));expect(firstSignal?.aborted).toBe(true);
 await act(async()=>tree.update(<SchedulesScreen visible {...props}/>));expect(request).toHaveBeenCalledTimes(2);expect(text(tree)).toContain(job.title);
 await act(async()=>tree.unmount());
});


test('schedule footer has return left and Refresh/Create right below a separate heading; cards and controls share menu chrome',async()=>{
 const back=jest.fn(),compose=jest.fn(),request=jest.fn(async()=>({jobs:[job]}));let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<SchedulesScreen menu={<View testID="schedules-menu-control"/>} visible request={request} onBack={back} onCompose={compose} onOpenChat={()=>{}}/>);});
 try{
  const heading=tree.root.findByType(SectionHeading);
  expect(heading.props).toMatchObject({title:'Schedules'});
  expect(heading.findAllByType(RoundAction)).toHaveLength(0);
  const footer=tree.root.findByType(SectionActions);expect(footer.props.onBack).toBe(back);
  const host=heading.parent!.findByProps({testID:'section-scroll-host'}),body=host.children[0] as Renderer.ReactTestInstance;
  expect(StyleSheet.flatten(body.props.style)).toMatchObject({flex:1,minHeight:0});
  expect(StyleSheet.flatten(body.findByType(require('react-native').FlatList).props.style)).toMatchObject({flex:1,minHeight:0});
  expect(body.findByType(require('react-native').FlatList).findAllByType(SectionActions)).toHaveLength(0);
  expect(footer.parent!.props.testID).toBe('section-footer-overlay');
  const list=tree.root.findByType(require('react-native').FlatList),overlay=tree.root.findByProps({testID:'section-footer-overlay'});
  act(()=>overlay.props.onLayout({nativeEvent:{layout:{height:176}}}));
  expect(StyleSheet.flatten(list.props.contentContainerStyle).paddingBottom).toBe(220);
  expect(tree.root.findByType(require('react-native').FlatList)===list).toBe(true);
  expect(StyleSheet.flatten(footer.findByProps({testID:'section-footer'}).props.style)).toMatchObject({backgroundColor:'transparent',borderTopWidth:0});

  expect(StyleSheet.flatten(footer.parent!.props.style)).toMatchObject({position:'absolute',bottom:0});
  expect(footer.findByProps({testID:'section-footer-menu'}).findAllByProps({testID:'schedules-menu-control'}).length).toBeGreaterThan(0);
  expect(footer.findAllByType(RoundAction).map(node=>node.props.label)).toEqual(['Back to previous menu','Refresh schedules']);
  const actions=footer.findByProps({testID:'section-footer-actions'});
  expect(actions.findAllByType(RoundAction).map(node=>node.props.label)).toEqual(['Refresh schedules']);
  expect(actions.findByType(SectionAction).props.primary).toBe(true);
  act(()=>press(tree,'Back to previous menu'));expect(back).toHaveBeenCalledTimes(1);
  await act(async()=>press(tree,'Refresh schedules'));expect(request).toHaveBeenCalledTimes(2);
  act(()=>press(tree,'Create a schedule in chat'));expect(compose).toHaveBeenCalledWith('Create a schedule: ');
  const pause=tree.root.findAll(node=>node.props.accessibilityLabel==='Pause'&&typeof node.props.onPress==='function')[0];
  expect(StyleSheet.flatten(pause.props.style)).toMatchObject({borderRadius:12,borderWidth:StyleSheet.hairlineWidth,borderColor:menuTheme.colors.border});
  expect(tree.root.findAllByType(View).some(node=>{const style=StyleSheet.flatten(node.props.style);return style?.backgroundColor===menuTheme.colors.panel&&style?.borderRadius===menuChrome.card.borderRadius;})).toBe(true);
  await act(async()=>tree.update(<ScheduleReceipt job={job} onOpen={()=>{}}/>));
  const receipt=tree.root.findAll(node=>node.props.accessibilityLabel==='View schedule Check release notes'&&typeof node.props.onPress==='function')[0];
  expect(StyleSheet.flatten(receipt.props.style)).toMatchObject(menuChrome.card);
 }finally{await act(async()=>tree.unmount());}
});

test('schedules uses the same asset-backed filter component as Sessions and changes only the view',async()=>{
 const request=jest.fn(async(_path:string,_method?:string)=>({jobs:[job]}));let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<SchedulesScreen visible request={request} onCompose={()=>{}} onOpenChat={()=>{}}/>);});
 try{
  const filters=tree.root.findByType(SectionSegments);expect(filters.props.label).toBe('Schedule filters');expect(filters.props.options.map((option:any)=>option.label)).toEqual(['Active','Paused','Finished']);
  for(const label of ['Paused','Finished','Active']){await act(async()=>press(tree,label));expect(filters.props.value).toBe(label.toLowerCase());}
  expect(request).toHaveBeenCalledTimes(1);expect(request.mock.calls.every(args=>args[1]!=='POST')).toBe(true);
 }finally{await act(async()=>tree.unmount());}
});

test('every empty filter retains exactly one prominent Create and reachable refresh without duplicate empty actions',async()=>{
 const compose=jest.fn(),request=jest.fn(async()=>({jobs:[]}));let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<SchedulesScreen visible request={request} onCompose={compose} onOpenChat={()=>{}}/>);});
 try{
  for(const label of ['Active','Paused','Finished']){
   await act(async()=>press(tree,label));
   expect(tree.root.findAllByType(SectionAction).map(node=>node.props.label)).toEqual(['Create a schedule in chat']);
   expect(tree.root.findByProps({testID:'empty-state'}).findAll(node=>typeof node.props.onPress==='function')).toHaveLength(0);
   expect(text(tree)).not.toContain('Saved schedules and their next run appear here.');
   expect(tree.root.findAllByType(RoundAction).map(node=>node.props.label)).toContain('Refresh schedules');
  }
  act(()=>press(tree,'Create a schedule in chat'));expect(compose).toHaveBeenCalledWith('Create a schedule: ');
 }finally{await act(async()=>tree.unmount());}
});

test('schedule filters opt into intrinsic wrapping while shared segments keep the compact default',async()=>{
 const request=jest.fn(async()=>({jobs:[job]}));let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<SchedulesScreen visible request={request} onCompose={()=>{}} onOpenChat={()=>{}}/>);});
 try{
  expect(tree.root.findByType(SectionSegments).props.wrap).toBe(true);
  const list=tree.root.findAll(node=>node.props.accessibilityRole==='tablist')[0];
  expect(StyleSheet.flatten(list.props.style)).toMatchObject({height:'auto',flexWrap:'wrap'});
  for(const label of ['Active','Paused','Finished']){
   const tab=tree.root.findAll(node=>node.props.accessibilityLabel===label&&typeof node.props.onPress==='function')[0];
   expect(StyleSheet.flatten(tab.props.style)).toMatchObject({flex:0,flexGrow:1,flexShrink:0,flexBasis:'auto',minHeight:48,maxWidth:'100%'});
   const text=tab.findAllByType(NativeText)[0];
   expect(text.props.allowFontScaling).not.toBe(false);expect(text.props.numberOfLines).toBeUndefined();expect(text.props.adjustsFontSizeToFit).not.toBe(true);
   await act(async()=>tab.props.onPress());
   expect(tree.root.findByType(SectionSegments).props.value).toBe(label.toLowerCase());
  }
  expect(request).toHaveBeenCalledTimes(1);
  await act(async()=>tree.update(<SectionSegments label="Default segments" options={[{value:'one',label:'One'},{value:'two',label:'Two'}]} value="one" onChange={()=>{}}/>));
  const defaultList=tree.root.findAll(node=>node.props.accessibilityRole==='tablist')[0];
  expect(StyleSheet.flatten(defaultList.props.style).flexWrap).toBeUndefined();
  const defaultTab=tree.root.findAll(node=>node.props.accessibilityRole==='tab'&&typeof node.props.onPress==='function')[0];
  expect(StyleSheet.flatten(defaultTab.props.style)).toMatchObject({flex:1,paddingHorizontal:6});
  expect(StyleSheet.flatten(defaultTab.props.style).flexBasis).toBeUndefined();
 }finally{await act(async()=>tree.unmount());}
});

test('cron frequency formatting, Run now action, and native Create sheet work cleanly',async()=>{
 expect(scheduleFrequency({...job,intervalMs:undefined,cron:'0 9 * * *'})).toBe('Daily at 09:00');
 expect(scheduleFrequency({...job,intervalMs:undefined,cron:'30 8 * * 1-5'})).toBe('Weekdays at 08:30');
 expect(scheduleFrequency({...job,intervalMs:undefined,cron:'0 9 * * 1'})).toBe('Mon at 09:00');
 const posts:any[]=[];
 const request=jest.fn(async(_path:string,method?:string,body?:any)=>{
  if(method==='POST'){posts.push(body);return {persisted:true};}
  return {jobs:[job]};
 });
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<SchedulesScreen visible conversationId={9} request={request} onCompose={()=>{}} onOpenChat={()=>{}}/>);});
 try{
  await act(async()=>press(tree,'Run now'));
  expect(posts[0].operation).toEqual({action:'run_now',id:job.id,expectedRevision:job.revision});
  await act(async()=>press(tree,'Create a schedule in chat'));
  expect(tree.root.findByProps({testID:'schedule-editor-sheet'})).toBeDefined();
  const titleInput=tree.root.findByProps({accessibilityLabel:'Schedule title'});
  const instructionsInput=tree.root.findByProps({accessibilityLabel:'Schedule instructions'});
  await act(async()=>{titleInput.props.onChangeText('Morning digest');instructionsInput.props.onChangeText('Summarize inbox');});
  await act(async()=>press(tree,'Save schedule'));
  expect(posts[1]).toMatchObject({conversationId:9,operation:{action:'create',title:'Morning digest',kind:'reminder',text:'Summarize inbox',cron:'0 9 * * *'}});
 }finally{await act(async()=>tree.unmount());}
});

test('collapsed schedule cards show compact next and last run summaries from actual data with 48dp summary targets',async()=>{
 const pausedJob:ScheduleJob={...job,id:'b'.repeat(32),title:'Paused check',state:'paused',nextRunAt:undefined,history:[]};
 const request=jest.fn(async()=>({jobs:[job,pausedJob]}));
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<SchedulesScreen visible request={request} onCompose={()=>{}} onOpenChat={()=>{}}/>);});
 try{
  const activeText=text(tree);
  expect(activeText).toContain('Next:');
  expect(activeText).toContain('Last: no change ·');
  const summaryButton=tree.root.findAll(n=>n.props.accessibilityLabel==='Check release notes, active. Show details')[0];
  expect(StyleSheet.flatten(summaryButton.props.style).minHeight).toBeGreaterThanOrEqual(48);
  await act(async()=>press(tree,'Paused'));
  const pausedText=text(tree);
  expect(pausedText).toContain('Next: Paused');
  expect(pausedText).toContain('Last: Not run yet');
 }finally{await act(async()=>tree.unmount());}
});
