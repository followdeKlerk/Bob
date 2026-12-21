jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native/Libraries/AppState/AppState',()=>({__esModule:true,default:{currentState:'active',addEventListener:jest.fn(()=>({remove:jest.fn()}))}}));
jest.mock('react-native-safe-area-context',()=>({SafeAreaView:require('react-native').View}));
jest.mock('../app-motion',()=>({useAppMotion:()=>mockMotion,APP_MOTION:{enter:180,distance:8}}));
jest.mock('../components/overlay-host',()=>({useOverlayHost:jest.fn(()=>false)}));
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {AppState,FlatList,Modal,StyleSheet,Text,View} from 'react-native';
import {ThemeContext,tokens} from '../theme-context';
import {TurnActivityRow,TurnActivitySheet} from '../components/turn-activity';
import {buildTurnActivities,type TurnActivity} from '../turn-activity';

let mockMotion=false;
const start=1700000000000;
const sample:TurnActivity={id:'a',running:true,startedAt:start,steps:[{id:'one',kind:'update',text:'Checking the package',detail:'Public verification summary'},{id:'two',kind:'tool',text:'Checked signature',status:'completed'},{id:'three',kind:'agent',text:'Build helper',status:'waiting'},{id:'four',kind:'tool',text:'Metadata unavailable',status:'failed'}]};
const text=(tree:Renderer.ReactTestRenderer)=>tree.root.findAllByType(Text).map(node=>React.Children.toArray(node.props.children).filter(value=>typeof value==='string'||typeof value==='number').join('')).join(' ');
const find=(tree:Renderer.ReactTestRenderer,id:string)=>tree.root.findByProps({testID:id});
const button=(tree:Renderer.ReactTestRenderer,label:string)=>tree.root.findAll(node=>node.props.accessibilityLabel===label&&typeof node.props.onPress==='function')[0];
let trees:Renderer.ReactTestRenderer[]=[];
const mount=(node:React.ReactElement,scrollToEnd=jest.fn())=>{let tree!:Renderer.ReactTestRenderer;act(()=>{tree=Renderer.create(node,{createNodeMock:element=>element.type===('RCTScrollView' as any)?{scrollToEnd}:null});});trees.push(tree);return tree;};
beforeEach(()=>{jest.useFakeTimers();jest.setSystemTime(start+5000);mockMotion=false;});
afterEach(()=>{act(()=>trees.forEach(tree=>tree.unmount()));trees=[];jest.useRealTimers();jest.restoreAllMocks();});

test('ACP plans have a separate expandable view and keep reported pending items pending after settlement',()=>{
 const plan={entries:[{text:'Inspect the fixture',status:'completed' as const},{text:'Verify result',status:'pending' as const}],truncated:false};
 const source={id:'omp-plan',status:'running' as const,startedAt:start,progress:'Oh My Pi working…',plan};
 const active=buildTurnActivities([],new Map(),undefined,source).live!;
 const sheet=mount(<TurnActivitySheet activity={active} onClose={()=>{}}/>);
 expect(text(sheet)).not.toContain('Verify result');
 const toggle=button(sheet,'Show agent plan');
 expect(toggle).toBeTruthy();
 act(()=>toggle.props.onPress());
 expect(text(sheet)).toContain('Inspect the fixture');
 expect(text(sheet)).toContain('Verify result');
 expect(text(sheet)).toContain('Pending');
 const final=buildTurnActivities([{id:7,kind:'bob.runtime-assistant',data:{runId:'omp-plan',startedAt:start,status:'completed',plan}}],new Map()).byAnswer.get(7)!;
 expect(final.steps).toEqual([]);
 act(()=>sheet.update(<TurnActivitySheet activity={final} onClose={()=>{}}/>));
 expect(text(sheet)).toContain('Verify result');
 expect(text(sheet)).toContain('Pending');
 expect(text(sheet)).not.toContain('2 steps');
});

test('live sheet updates elapsed, preserves expanded details on completion, and stops its clock',()=>{
 const intervals=jest.spyOn(globalThis,'setInterval'),clear=jest.spyOn(globalThis,'clearInterval');
 const close=jest.fn(),tree=mount(<TurnActivitySheet activity={sample} onClose={close}/>);
 expect(text(tree)).toContain('In progress · 5s · 4 steps');
 expect(find(tree,'turn-activity-live')).toBeTruthy();
 act(()=>button(tree,'Show step details').props.onPress());
 expect(text(tree)).toContain('Public verification summary');
 act(()=>jest.advanceTimersByTime(2000));
 expect(text(tree)).toContain('In progress · 7s');
 expect(intervals).toHaveBeenCalledTimes(1);
 act(()=>tree.update(<TurnActivitySheet activity={{...sample,running:false,endedAt:start+9000}} onClose={close}/>));
 expect(text(tree)).toContain('Finished · 9s · 4 steps');
 expect(text(tree)).toContain('Public verification summary');
 expect(tree.root.findAllByProps({testID:'turn-activity-live'})).toHaveLength(0);
 expect(clear).toHaveBeenCalledTimes(1);
 act(()=>jest.advanceTimersByTime(10000));
 expect(text(tree)).toContain('Finished · 9s');
 act(()=>button(tree,'Hide step details').props.onPress());
 expect(text(tree)).not.toContain('Public verification summary');
});

test('compact trigger has no timers, completed duration summary and live public status',()=>{
 const intervals=jest.spyOn(globalThis,'setInterval'),onPress=jest.fn();
 const tree=mount(<TurnActivityRow activity={{...sample,running:false,endedAt:start+65000}} onPress={onPress}/>);
 expect(text(tree)).toContain('Worked for 1m 5s · 4 steps');
 act(()=>find(tree,'turn-activity-row').props.onPress());expect(onPress).toHaveBeenCalledTimes(1);
 act(()=>tree.update(<TurnActivityRow activity={{...sample,running:false,endedAt:undefined}} onPress={onPress}/>));
 expect(text(tree)).toContain('Activity · 4 steps');
 expect(text(tree)).not.toContain('Worked for');
 act(()=>tree.update(<TurnActivityRow activity={sample} onPress={onPress}/>));
 expect(text(tree)).toContain('Metadata unavailable · 4 steps');
 expect(intervals).not.toHaveBeenCalled();
});

test('running TurnActivityRow renders the pixel mascot when provided instead of the green dot',()=>{
 const mascot={body:'bot',eyes:'glasses',hat:'antenna',palette:'amber'} as const;
 const tree=mount(<TurnActivityRow activity={sample} mascot={mascot} animate={false} onPress={()=>{}}/>);
 expect(find(tree,'turn-activity-mascot')).toBeTruthy();
 act(()=>tree.update(<TurnActivityRow activity={{...sample,running:false,endedAt:start+5000}} mascot={mascot} animate={false} onPress={()=>{}}/>));
 expect(tree.root.findAllByProps({testID:'turn-activity-mascot'})).toHaveLength(0);
});

test('missing or invalid time is never invented and partial coverage is explicit',()=>{
 const intervals=jest.spyOn(globalThis,'setInterval');
 const tree=mount(<TurnActivitySheet activity={{...sample,startedAt:undefined,partial:true}} onClose={()=>{}}/>);
 expect(text(tree)).toContain('In progress · 4 steps · Partial activity');
 expect(intervals).not.toHaveBeenCalled();
 act(()=>tree.update(<TurnActivitySheet activity={{...sample,running:false,endedAt:undefined}} onClose={()=>{}}/>));
 expect(text(tree)).toContain('Finished · 4 steps');
 act(()=>tree.update(<TurnActivitySheet activity={{...sample,running:false,endedAt:start-1000}} onClose={()=>{}}/>));
 expect(text(tree)).toContain('Finished · 4 steps');
});

test('close button, backdrop, native back, accessibility escape and undefined close the sheet',()=>{
 const clear=jest.spyOn(globalThis,'clearInterval');
 const close=jest.fn(),tree=mount(<TurnActivitySheet activity={sample} onClose={close}/>);
 act(()=>button(tree,'Close activity').props.onPress());
 act(()=>button(tree,'Dismiss activity').props.onPress());
 act(()=>tree.root.findByType(Modal).props.onRequestClose());
 act(()=>find(tree,'turn-activity-sheet').props.onAccessibilityEscape());
 expect(close).toHaveBeenCalledTimes(4);
 act(()=>tree.update(<TurnActivitySheet onClose={close}/>));
 expect(tree.root.findByType(Modal).props.visible).toBe(false);
 expect(tree.root.findAllByProps({testID:'turn-activity-sheet'})).toHaveLength(0);
 expect(clear).toHaveBeenCalledTimes(1);
});

const scrollEvent=(offset:number)=>({nativeEvent:{contentSize:{height:1200},contentOffset:{y:offset},layoutMeasurement:{height:400}}});
test.each([false,true])('follow never steals a reader’s scroll; latest respects motion=%s',motion=>{
 mockMotion=motion;
 const tree=mount(<TurnActivitySheet activity={sample} onClose={()=>{}}/>);
 const list=tree.root.findByType(FlatList),scrollToEnd=jest.spyOn(list.instance,'scrollToEnd').mockImplementation(()=>{});
 act(()=>list.props.onContentSizeChange(300,1200));
 expect(scrollToEnd).toHaveBeenLastCalledWith({animated:false});
 scrollToEnd.mockClear();
 act(()=>{list.props.onScrollBeginDrag();list.props.onScroll(scrollEvent(100));list.props.onScrollEndDrag();});
 act(()=>tree.update(<TurnActivitySheet activity={{...sample,steps:[...sample.steps,{id:'five',kind:'update',text:'New public update'}]}} onClose={()=>{}}/>));
 act(()=>list.props.onContentSizeChange(300,1300));
 expect(scrollToEnd).not.toHaveBeenCalled();
 expect(find(tree,'turn-activity-latest')).toBeTruthy();
 act(()=>button(tree,'Go to latest activity').props.onPress());
 expect(scrollToEnd).toHaveBeenLastCalledWith({animated:motion});
 expect(tree.root.findAllByProps({testID:'turn-activity-latest'})).toHaveLength(0);
 act(()=>list.props.onContentSizeChange(300,1400));
 expect(scrollToEnd).toHaveBeenLastCalledWith({animated:false});
 // Expanding a detail also preserves reading context when content reflows.
 scrollToEnd.mockClear();
 act(()=>button(tree,'Show step details').props.onPress());
 act(()=>list.props.onContentSizeChange(300,1500));
 expect(scrollToEnd).not.toHaveBeenCalled();
});

test.each(['light','dark'] as const)('%s layout leaves room at 337px / large fonts; unknown/agent/failure remain distinct',scheme=>{
 jest.spyOn(require('react-native'),'useWindowDimensions').mockReturnValue({width:337,height:720,scale:1,fontScale:2});
 const tree=mount(<ThemeContext.Provider value={tokens[scheme]}><TurnActivitySheet activity={{...sample,steps:[...sample.steps,{id:'unknown',kind:'tool',text:'Unconfirmed check',status:'unknown'}]}} onClose={()=>{}}/></ThemeContext.Provider>);
 expect(text(tree)).toContain('Agent · waiting');expect(text(tree)).toContain('failed');expect(text(tree)).toContain('Status unknown');
 const sheet=StyleSheet.flatten(find(tree,'turn-activity-sheet').props.style);
 expect(sheet.width).toBe('100%');expect(sheet.height).toBe('90%');
 const body=find(tree,'turn-step-one').findAllByType(View).find(node=>StyleSheet.flatten(node.props.style)?.minWidth===0)!;
 expect(StyleSheet.flatten(body.props.style).flex).toBe(1);
 // No fixed line heights / font scale caps: text wraps in the remaining 337-40-32=265px.
 for(const node of tree.root.findAllByType(Text)){
  expect(node.props.allowFontScaling).not.toBe(false);
  expect(node.props.maxFontSizeMultiplier).toBeUndefined();
  expect(StyleSheet.flatten(node.props.style)?.height).toBeUndefined();
 }
});

test('switching activity resets expanded state; empty completed timeline starts at the top',()=>{
 const tree=mount(<TurnActivitySheet activity={sample} onClose={()=>{}}/>);
 act(()=>button(tree,'Show step details').props.onPress());
 act(()=>tree.update(<TurnActivitySheet activity={{...sample,id:'b',running:false,steps:[]}} onClose={()=>{}}/>));
 expect(text(tree)).not.toContain('Public verification summary');
 expect(text(tree)).toContain('No public activity steps available.');
 const list=tree.root.findByType(FlatList),scrollToEnd=jest.spyOn(list.instance,'scrollToEnd').mockImplementation(()=>{});
 act(()=>list.props.onContentSizeChange(300,1200));expect(scrollToEnd).not.toHaveBeenCalled();
});

test('foreground-only clock pauses in background and resumes from actual epoch time',()=>{
 const intervals=jest.spyOn(globalThis,'setInterval'),clear=jest.spyOn(globalThis,'clearInterval');
 const tree=mount(<TurnActivitySheet activity={sample} onClose={()=>{}}/>);
 const listener=(AppState.addEventListener as jest.Mock).mock.calls.at(-1)[1];
 act(()=>listener('background'));expect(clear).toHaveBeenCalledTimes(1);
 act(()=>jest.advanceTimersByTime(60000));expect(text(tree)).toContain('In progress · 5s');
 act(()=>listener('active'));expect(intervals).toHaveBeenCalledTimes(2);
 expect(text(tree)).toContain('In progress · 1m 5s');
});

test('detail reflow near the bottom cannot re-enable follow; short completed content has no latest button',()=>{
 const tree=mount(<TurnActivitySheet activity={sample} onClose={()=>{}}/>);
 const list=tree.root.findByType(FlatList),scrollToEnd=jest.spyOn(list.instance,'scrollToEnd').mockImplementation(()=>{});
 act(()=>button(tree,'Show step details').props.onPress());
 act(()=>list.props.onScroll(scrollEvent(800))); // Native reflow, not an owner's gesture.
 act(()=>list.props.onContentSizeChange(300,1300));expect(scrollToEnd).not.toHaveBeenCalled();
 expect(find(tree,'turn-activity-latest')).toBeTruthy();
 act(()=>tree.update(<TurnActivitySheet activity={{...sample,id:'short',running:false,steps:[]}} onClose={()=>{}}/>));
 const short=tree.root.findByType(FlatList);
 act(()=>{short.props.onLayout({nativeEvent:{layout:{height:400}}});short.props.onContentSizeChange(300,100);});
 expect(tree.root.findAllByProps({testID:'turn-activity-latest'})).toHaveLength(0);
});

test('stopped, failed, and ended live rows and sheet use accurate labels, exclude status inflation, and preserve partial state',()=>{
 const stopped:TurnActivity={
  id:'turn:first:20',running:false,label:'Stopped',partial:true,
  steps:[
   {id:'tool:read-1',kind:'tool',text:'Read file',status:'unknown'},
   {id:'turn:first:20:status:run',kind:'update',text:'Stopped. This run was cancelled before it answered.',status:'cancelled'},
  ],
 };
 const row=mount(<TurnActivityRow activity={stopped} onPress={()=>{}}/>);
 expect(text(row)).toBe('Stopped · 1 step · Partial');
 expect(text(row)).not.toMatch(/Activity|Worked for|2 steps/);

 const sheet=mount(<TurnActivitySheet activity={stopped} onClose={()=>{}}/>);
 expect(text(sheet)).toContain('Stopped · 1 step · Partial activity');
 expect(text(sheet)).not.toMatch(/Finished|2 steps/);
 expect(text(sheet)).toContain('Stopped. This run was cancelled before it answered.');

 const failedOnlyStatus:TurnActivity={
  id:'turn:first:21',running:false,label:'Failed',
  steps:[{id:'turn:first:21:status:run',kind:'update',text:'Response failed. The model could not complete an answer.',status:'failed'}],
 };
 act(()=>row.update(<TurnActivityRow activity={failedOnlyStatus} onPress={()=>{}}/>));
 expect(text(row)).toBe('Failed');
 act(()=>sheet.update(<TurnActivitySheet activity={failedOnlyStatus} onClose={()=>{}}/>));
 expect(text(sheet)).toContain('Failed');
 expect(text(sheet)).not.toMatch(/Finished|1 step|0 steps/);

 const retrying:TurnActivity={
  id:'turn:first:22',running:true,label:'Working',startedAt:start,
  steps:[
   {id:'tool:read-1',kind:'tool',text:'Read file',status:'running'},
   {id:'turn:first:22:status:generation',kind:'update',text:'Retrying the response…',status:'waiting'},
   {id:'turn:first:22:status:compaction',kind:'update',text:'Compacting conversation context…',status:'waiting'},
  ],
 };
 act(()=>row.update(<TurnActivityRow activity={retrying} onPress={()=>{}}/>));
 expect(text(row)).toBe('Working · 1 step');
 act(()=>sheet.update(<TurnActivitySheet activity={retrying} onClose={()=>{}}/>));
 expect(text(sheet)).toContain('In progress · 5s · 1 step');
 expect(text(sheet)).toContain('Retrying the response…');

 const partialWorked:TurnActivity={
  id:'turn:first:23',running:false,startedAt:start,endedAt:start+8000,partial:true,
  steps:[{id:'tool:read-1',kind:'tool',text:'Read file',status:'unknown'}],
 };
 act(()=>row.update(<TurnActivityRow activity={partialWorked} onPress={()=>{}}/>));
 expect(text(row)).toBe('Worked for 8s · 1 step · Partial');
});

test('live trigger shows active step and subtitle without duplicating suffixes, and sheet renders reasoning and subtitles',()=>{
 const runningCmd:TurnActivity={
  id:'turn:first:30',running:true,startedAt:start,
  steps:[
   {id:'reasoning:1:0',kind:'reasoning',text:'Reasoning',subtitle:'Check git status first',detail:'Check git status first before building.',status:'completed'},
   {id:'tool:bash-1',kind:'tool',text:'Run git',subtitle:'git diff --stat',detail:'git diff --stat\n\n3 files changed',status:'running'},
  ],
 };
 const row=mount(<TurnActivityRow activity={runningCmd} onPress={()=>{}}/>);
 expect(text(row)).toBe('Run git · git diff --stat · 1 step');

 const runningRead:TurnActivity={
  id:'turn:first:31',running:true,startedAt:start,
  steps:[{id:'tool:read-1',kind:'tool',text:'Read report.txt',subtitle:'report.txt',status:'running'}],
 };
 act(()=>row.update(<TurnActivityRow activity={runningRead} onPress={()=>{}}/>));
 expect(text(row)).toBe('Read report.txt · 1 step');

 const sheet=mount(<TurnActivitySheet activity={runningCmd} onClose={()=>{}}/>);
 expect(text(sheet)).toContain('Reasoning');
 expect(text(sheet)).toContain('Check git status first');
 expect(text(sheet)).toContain('Run git');
 expect(text(sheet)).toContain('git diff --stat');
 expect(text(sheet)).not.toContain('3 files changed');
 const detailButtons=sheet.root.findAll(node=>node.props.accessibilityLabel==='Show step details'&&typeof node.props.onPress==='function');
 expect(detailButtons).toHaveLength(2);
 act(()=>detailButtons[0].props.onPress());
 expect(text(sheet)).toContain('Check git status first before building.');
 act(()=>detailButtons[1].props.onPress());
 expect(text(sheet)).toContain('3 files changed');
});

test('a partial ACP turn keeps context metadata in the sheet and out of the collapsed row',()=>{
 const activity=buildTurnActivities([{id:7,kind:'bob.runtime-assistant',data:{runId:'limit',runtime:'omp',status:'partial',stopReason:'max_tokens',startedAt:start,sessionOrigin:'resumed',context:{used:1500,size:200000,sessionId:'s',runtime:'omp'}}} as any],new Map()).byAnswer.get(7)!;
 const row=mount(<TurnActivityRow activity={activity} onPress={()=>{}}/>);
 expect(text(row)).toContain('Partial · output limit');
 expect(text(row)).not.toContain('Resumed session');
 expect(text(row)).not.toContain('Last reported context');
 expect(text(row)).not.toContain('Not provider quota');
 expect(text(row)).not.toMatch(/quota limit|USD|cost/i);
 const sheet=mount(<TurnActivitySheet activity={activity} onClose={()=>{}}/>);
 expect(text(sheet)).not.toContain('Recovered from handoff');
 expect(text(sheet)).toContain('Partial · output limit');
 expect(text(sheet)).not.toContain('Resumed session');
 expect(text(sheet)).toContain('Last reported context: 1.5k / 200k');
 expect(text(sheet)).toContain('Not provider quota');
});

test('live AGY and OMP rows prioritize useful progress and omit runtime names, session origin, and context captions',()=>{
 const agy=buildTurnActivities([],new Map(),undefined,{
  id:'agy-live',runtime:'agy',status:'running',startedAt:start,progress:'AGY working...',sessionOrigin:'resumed',
  context:{used:22000,size:1000000,sessionId:'s',runtime:'agy',modelId:'gemini-4-neon'},
  activity:[{id:1,kind:'reasoning',text:'Reasoning',status:'running'}],
 }).live!;
 const row=mount(<TurnActivityRow activity={agy} onPress={()=>{}}/>);
 expect(text(row)).toBe('Thinking…');
 expect(text(row)).not.toMatch(/AGY|Resumed session|Reported context|gemini-4-neon|Not provider quota/i);

 const ompPlan=buildTurnActivities([],new Map(),undefined,{
  id:'omp-plan',runtime:'omp',status:'running',startedAt:start,progress:'OMP working…',sessionOrigin:'new',
  context:{used:12000,size:200000,sessionId:'s2',runtime:'omp',modelId:'gpt-5'},
  plan:{entries:[{text:'Inspect turn activity row',status:'in_progress'},{text:'Run tests',status:'pending'}],truncated:false},
 }).live!;
 act(()=>row.update(<TurnActivityRow activity={ompPlan} onPress={()=>{}}/>));
 expect(text(row)).toBe('Inspect turn activity row');
 expect(text(row)).not.toMatch(/OMP|New session|Reported context|gpt-5/i);

 const sheet=mount(<TurnActivitySheet activity={ompPlan} onClose={()=>{}}/>);
 expect(text(sheet)).toContain('New session');
 expect(text(sheet)).toContain('Reported context: 12k / 200k · gpt-5 · Not provider quota');
});
