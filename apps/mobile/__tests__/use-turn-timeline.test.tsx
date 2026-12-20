import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {Keyboard} from 'react-native';
import type {ReplyEntry} from '../chat-replies';
import type {LinkedResult} from '../tool-results';
import * as turnActivity from '../turn-activity';
import {projectTimelineLive,useTurnTimeline} from '../use-turn-timeline';

const assoc=(first=1,answer=4)=>({version:1,first,answer});
const user:ReplyEntry={id:1,kind:'bob.user',model:[{role:'user',content:'Check file',timestamp:1700000000000} as any]};
const call:ReplyEntry={id:2,kind:'pi.assistant',byTaskId:99,model:[{role:'assistant',content:[{type:'toolCall',id:'read-1',name:'read',arguments:{path:'/secret'}}],timestamp:1700000001000} as any]};
const result:ReplyEntry={id:3,kind:'pi.tool-result',byTaskId:99,model:[{role:'toolResult',toolCallId:'read-1',toolName:'read',content:'PRIVATE_OUTPUT'}]};
const answer:ReplyEntry={id:4,kind:'pi.assistant',byTaskId:99,mobileReply:assoc(),model:[{role:'assistant',content:[{type:'text',text:'Checked.'}],timestamp:1700000005000} as any]};

function mountHook(initial:{scope:string;visible:boolean;entries:readonly ReplyEntry[];results:ReadonlyMap<string,LinkedResult>;live:any;runtime?:turnActivity.RuntimeActivitySource}){
 let latest!:ReturnType<typeof useTurnTimeline>;
 function Harness(props:typeof initial){
  latest=useTurnTimeline(props.scope,props.visible,props.entries,props.results,props.live,props.runtime);
  return null;
 }
 let tree!:Renderer.ReactTestRenderer;
 act(()=>{tree=Renderer.create(<Harness {...initial}/>);});
 return {
  get current(){return latest;},
  update(next:typeof initial){act(()=>{tree.update(<Harness {...next}/>);});},
  unmount(){act(()=>{tree.unmount();});},
 };
}

afterEach(()=>{jest.useRealTimers();jest.restoreAllMocks();});

test('an open ACP activity follows tool updates and stays selected when the reply commits',()=>{
 const runtime:turnActivity.RuntimeActivitySource={id:'run-a',status:'running',startedAt:1700000000000,progress:'OMP working…',activity:[
  {id:1,kind:'tool',text:'Read index.ts',status:'running'},
 ]};
 const initial={scope:'b1:7',visible:true,entries:[user],results:new Map<string,LinkedResult>(),live:undefined,runtime};
 const hook=mountHook(initial);
 try{
  act(()=>hook.current.openTurn(hook.current.live!.id));
  expect(hook.current.selected?.steps[0]).toMatchObject({text:'Read index.ts',status:'running'});
  const settled={...runtime,status:'completed',activity:[{...runtime.activity![0],status:'completed'}]};
  const stored:ReplyEntry={...answer,kind:'bob.runtime-assistant',data:{...settled,runId:runtime.id}};
  hook.update({...initial,entries:[user,stored]});
  expect(hook.current.live).toBeUndefined();
  expect(hook.current.selected).toBe(hook.current.byAnswer.get(stored.id));
  expect(hook.current.selected?.steps[0]).toMatchObject({id:'acp-step:1',status:'completed'});
 }finally{hook.unmount();}
});

test('projectTimelineLive strips streaming prose, thinking, secrets, and tool payloads while keeping worker contract fields',()=>{
 const base={
  run:{first:1,taskId:99,afterRun:false,yield:false,extra:'ignored'},
  generation:{
   retry:false,
   deferred:true,
   timestamp:12345,
   message:{role:'assistant',content:[
    {type:'thinking',thinking:'SECRET_THINKING'},
    {type:'text',text:'Streaming token 1'},
    {type:'toolCall',id:'read-1',name:'read',arguments:{apiKey:'SECRET_KEY'}},
   ]},
  },
  tools:[{callId:'read-1',name:'read',status:'running',taskId:50,output:'SECRET_OUTPUT',arguments:{path:'/etc/passwd'}}],
  nestedTools:[{callId:'child-1',taskId:51,parentCallId:'read-1',parentTaskId:50,name:'bash',status:'done',summary:{isError:true,error:'SECRET_ERR'},arguments:{cmd:'secret'}}],
  compactions:[{id:'c1',retry:true,detail:'SECRET_COMPACT'}],
 };
 const projected=projectTimelineLive(base);
 expect(JSON.stringify(projected)).not.toMatch(/SECRET|Streaming token|etc\/passwd|ignored|12345/);
 expect(projected).toEqual({
  run:{first:1,taskId:99,afterRun:undefined,yield:undefined},
  runFailure:undefined,
  generation:{retry:undefined,deferred:true,message:{content:[{type:'toolCall',id:'read-1',name:'read'}]}},
  tools:[{callId:'read-1',name:'read',status:'running',taskId:50}],
  nestedTools:[{callId:'child-1',taskId:51,parentCallId:'read-1',parentTaskId:50,name:'bash',status:'done',summary:{isError:true}}],
  compactions:[{retry:true}],
  compactionFailure:undefined,
 });
});

test('unrelated streaming tokens do not rebuild timeline or churn references, while meaningful live changes do',()=>{
 const spy=jest.spyOn(turnActivity,'buildTurnActivities');
 const entries=[user,call],results=new Map<string,LinkedResult>();
 const liveA={
  run:{first:1,taskId:99},
  generation:{message:{role:'assistant',content:[{type:'thinking',thinking:'Step 1'},{type:'text',text:'Here'}]}},
  tools:[{callId:'read-1',name:'read',status:'running',output:'chunk 1'}],
 };
 const hook=mountHook({scope:'b1:7',visible:true,entries,results,live:liveA});
 try{
  expect(spy).toHaveBeenCalledTimes(1);
  act(()=>hook.current.openTurn(hook.current.live!.id));
  const firstLive=hook.current.live,firstByAnswer=hook.current.byAnswer,firstSelected=hook.current.selected;
  expect(firstSelected?.id).toBe('turn:first:1');

  // Stream more prose, thinking, and tool output without changing timeline contract fields.
  hook.update({
   scope:'b1:7',visible:true,entries,results,
   live:{
    run:{first:1,taskId:99},
    generation:{message:{role:'assistant',content:[{type:'thinking',thinking:'Step 1... more private thought'},{type:'text',text:'Here is the full streamed answer'}]}},
    tools:[{callId:'read-1',name:'read',status:'running',output:'chunk 1 + chunk 2'}],
   },
  });
  expect(spy).toHaveBeenCalledTimes(1);
  expect(hook.current.live).toBe(firstLive);
  expect(hook.current.byAnswer).toBe(firstByAnswer);
  expect(hook.current.selected).toBe(firstSelected);

  // Meaningful live change (e.g. a new live tool slot or status) rebuilds timeline.
  hook.update({
   scope:'b1:7',visible:true,entries,results,
   live:{
    run:{first:1,taskId:99},
    tools:[{callId:'read-1',name:'read',status:'running'},{callId:'read-2',name:'bash',status:'running'}],
   },
  });
  expect(spy).toHaveBeenCalledTimes(2);
  expect(hook.current.selected?.steps.map(s=>[s.id,s.status])).toEqual([['tool:read-1','unknown'],['tool:read-2','running']]);
 }finally{hook.unmount();}
});

test('selection follows live turn into matching completed answer and clears across scope or visibility switches',()=>{
 const dismiss=jest.spyOn(Keyboard,'dismiss').mockImplementation(()=>{});
 const entries=[user,call],results=new Map<string,LinkedResult>();
 const live={run:{first:1,taskId:99},tools:[{callId:'read-1',name:'read',status:'running'}]};
 const hook=mountHook({scope:'b1:7',visible:true,entries,results,live});
 try{
  const id=hook.current.live!.id;
  act(()=>hook.current.openTurn(id));
  expect(dismiss).toHaveBeenCalledTimes(1);
  expect(hook.current.selected).toMatchObject({id,running:true});

  // Live completes into recorded answer.
  const doneResults=new Map<string,LinkedResult>([['read-1',{content:'ok',status:'done'}]]);
  hook.update({scope:'b1:7',visible:true,entries:[user,call,result,answer],results:doneResults,live:{}});
  expect(hook.current.live).toBeUndefined();
  expect(hook.current.selected).toMatchObject({id,running:false});

  // Visibility switch clears selection and does not reopen when visible again.
  hook.update({scope:'b1:7',visible:false,entries:[user,call,result,answer],results:doneResults,live:{}});
  expect(hook.current.selected).toBeUndefined();
  act(()=>hook.current.openTurn(id));
  expect(dismiss).toHaveBeenCalledTimes(1);
  hook.update({scope:'b1:7',visible:true,entries:[user,call,result,answer],results:doneResults,live:{}});
  expect(hook.current.selected).toBeUndefined();

  // Reopen, then switch scope (backend/chat change): selection clears and stays closed on return.
  act(()=>hook.current.openTurn(id));
  expect(hook.current.selected).toMatchObject({id,running:false});
  hook.update({scope:'b2:7',visible:true,entries:[user,call,result,answer],results:doneResults,live:{}});
  expect(hook.current.selected).toBeUndefined();
  hook.update({scope:'b1:7',visible:true,entries:[user,call,result,answer],results:doneResults,live:{}});
  expect(hook.current.selected).toBeUndefined();
 }finally{hook.unmount();}
});

test('brief live-to-recorded gap holds timeline briefly, then drops selection without spontaneous reopen',()=>{
 jest.useFakeTimers();
 const entries=[user,call],results=new Map<string,LinkedResult>();
 const live={run:{first:1,taskId:99},tools:[{callId:'read-1',name:'read',status:'running'}]};
 const doneResults=new Map<string,LinkedResult>([['read-1',{content:'ok',status:'done'}]]);
 const hook=mountHook({scope:'b1:7',visible:true,entries,results,live});
 try{
  const id=hook.current.live!.id;
  act(()=>hook.current.openTurn(id));
  const held=hook.current.selected!;
  expect(held).toMatchObject({id,running:true});

  // Live disappears briefly before recorded answer arrives: keep previous public timeline briefly.
  hook.update({scope:'b1:7',visible:true,entries,results,live:{}});
  expect(hook.current.selected).toBe(held);

  // Recorded answer arrives within grace window: smoothly transitions without closing.
  act(()=>jest.advanceTimersByTime(500));
  hook.update({scope:'b1:7',visible:true,entries:[user,call,result,answer],results:doneResults,live:{}});
  expect(hook.current.selected).toMatchObject({id,running:false});

  // Re-test missing gap exceeding grace window: drops selection and never spontaneously reopens later.
  hook.update({scope:'b1:7',visible:true,entries,results,live});
  act(()=>hook.current.openTurn(id));
  expect(hook.current.selected).toMatchObject({id,running:true});
  hook.update({scope:'b1:7',visible:true,entries,results,live:{}});
  expect(hook.current.selected).toMatchObject({id,running:true});
  act(()=>jest.advanceTimersByTime(2000));
  expect(hook.current.selected).toBeUndefined();

  // Answer arrives later: must NOT spontaneously reopen.
  hook.update({scope:'b1:7',visible:true,entries:[user,call,result,answer],results:doneResults,live:{}});
  expect(hook.current.selected).toBeUndefined();
 }finally{hook.unmount();}
});

test('explicit close, scope change, visibility change, and missing completed turn clear synchronously without reopening',()=>{
 jest.useFakeTimers();
 const entries=[user,call],results=new Map<string,LinkedResult>();
 const live={run:{first:1,taskId:99},tools:[{callId:'read-1',name:'read',status:'running'}]};
 const doneResults=new Map<string,LinkedResult>([['read-1',{content:'ok',status:'done'}]]);
 const hook=mountHook({scope:'b1:7',visible:true,entries,results,live});
 try{
  const id=hook.current.live!.id;
  // Close during sync gap clears synchronously and stays closed when answer arrives.
  act(()=>hook.current.openTurn(id));
  hook.update({scope:'b1:7',visible:true,entries,results,live:{}});
  expect(hook.current.selected).toMatchObject({id,running:true});
  act(()=>hook.current.closeTurn());
  expect(hook.current.selected).toBeUndefined();
  hook.update({scope:'b1:7',visible:true,entries:[user,call,result,answer],results:doneResults,live:{}});
  expect(hook.current.selected).toBeUndefined();

  // Completed turn disappearing drops immediately and does not reopen if it reappears.
  act(()=>hook.current.openTurn(id));
  expect(hook.current.selected).toMatchObject({id,running:false});
  hook.update({scope:'b1:7',visible:true,entries:[],results:new Map(),live:{}});
  expect(hook.current.selected).toBeUndefined();
  hook.update({scope:'b1:7',visible:true,entries:[user,call,result,answer],results:doneResults,live:{}});
  expect(hook.current.selected).toBeUndefined();

  // Scope change during sync gap clears synchronously and stays closed on return.
  hook.update({scope:'b1:7',visible:true,entries,results,live});
  act(()=>hook.current.openTurn(id));
  hook.update({scope:'b1:7',visible:true,entries,results,live:{}});
  expect(hook.current.selected).toMatchObject({id,running:true});
  hook.update({scope:'b2:7',visible:true,entries,results,live:{}});
  expect(hook.current.selected).toBeUndefined();
  hook.update({scope:'b1:7',visible:true,entries:[user,call,result,answer],results:doneResults,live:{}});
  expect(hook.current.selected).toBeUndefined();
 }finally{hook.unmount();}
});

test('follows confirmed unique taskId into task-only completed answer, but never falls back across tasks or conflicting first IDs',()=>{
 jest.useFakeTimers();
 const entries=[user,call],results=new Map<string,LinkedResult>();
 const live={run:{first:1,taskId:99},tools:[{callId:'read-1',name:'read',status:'running'}]};
 const doneResults=new Map<string,LinkedResult>([['read-1',{content:'ok',status:'done'}]]);
 const taskOnlyAnswer:ReplyEntry={...answer,mobileReply:undefined};
 const hook=mountHook({scope:'b1:7',visible:true,entries,results,live});
 try{
  act(()=>hook.current.openTurn(hook.current.live!.id));
  expect(hook.current.selected).toMatchObject({id:'turn:first:1',taskId:99,running:true});

  // Task-only completed answer (no mobileReply) in same scope with confirmed unique taskId=99.
  hook.update({scope:'b1:7',visible:true,entries:[user,call,result,taskOnlyAnswer],results:doneResults,live:{}});
  expect(hook.current.selected).toMatchObject({id:'turn:task:99',taskId:99,running:false,partial:true});

  // Different live task must NOT cross-task fallback; drops selection immediately.
  hook.update({scope:'b1:7',visible:true,entries,results,live});
  act(()=>hook.current.openTurn('turn:first:1'));
  expect(hook.current.selected).toMatchObject({id:'turn:first:1',running:true});
  const otherUser:ReplyEntry={id:10,kind:'bob.user',model:[{role:'user',content:'Other'} as any]};
  hook.update({scope:'b1:7',visible:true,entries:[user,call,otherUser],results,live:{run:{first:10,taskId:100}}});
  expect(hook.current.selected).toBeUndefined();

  // Conflicting first ID even with same taskId must NOT match (and drops after grace).
  hook.update({scope:'b1:7',visible:true,entries,results,live});
  act(()=>hook.current.openTurn('turn:first:1'));
  const conflictingAnswer:ReplyEntry={id:14,kind:'pi.assistant',byTaskId:99,mobileReply:{version:1,first:10,answer:14},model:[{role:'assistant',content:[{type:'text',text:'Other turn.'}]} as any]};
  hook.update({scope:'b1:7',visible:true,entries:[otherUser,conflictingAnswer],results:new Map(),live:{}});
  expect(hook.current.selected?.id).not.toBe('turn:first:10');
  act(()=>jest.advanceTimersByTime(2000));
  expect(hook.current.selected).toBeUndefined();
 }finally{hook.unmount();}
});

test('an open ACP activity follows a later context report for the same session',()=>{
 const runtime:turnActivity.RuntimeActivitySource={id:'run-a',status:'running',startedAt:1700000000000,runtime:'omp',progress:'OMP thinking…',context:{used:10,size:100,sessionId:'s',runtime:'omp'}};
 const initial={scope:'b1:7',visible:true,entries:[user],results:new Map<string,LinkedResult>(),live:undefined,runtime};
 const hook=mountHook(initial);
 try{
  expect(hook.current.live?.contextCaption).toBe('Reported context: 10 / 100 · Not provider quota');
  hook.update({...initial,runtime:{...runtime,context:{used:40,size:100,sessionId:'s',runtime:'omp'}}});
  expect(hook.current.live?.contextCaption).toBe('Reported context: 40 / 100 · Not provider quota');
  expect(hook.current.live?.contextCaption).not.toContain('10 / 100');
 }finally{hook.unmount();}
});
