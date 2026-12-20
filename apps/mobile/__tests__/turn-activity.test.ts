import {actionStepCount,buildTurnActivities} from '../turn-activity';
import type {ReplyEntry} from '../chat-replies';
import {linkToolResults,type LinkedResult} from '../tool-results';

const assoc=(first=10,answer=15)=>({version:1,first,answer});
const user=(id=10):ReplyEntry=>({id,kind:'bob.user',model:[{role:'user',content:'Check the build',timestamp:1700000000000} as any]});
const call=(id=11,callId='read-1',task=40):ReplyEntry=>({id,kind:'pi.assistant',byTaskId:task,model:[{role:'assistant',content:[{type:'text',text:'I’ll check the release report.'},{type:'thinking',thinking:'PRIVATE reasoning'},{type:'toolCall',id:callId,name:'read',arguments:{path:'/private/secret'}}],timestamp:1700000001000} as any]});
const answer=(id=15,first=10,task=41):ReplyEntry=>({id,kind:'pi.assistant',byTaskId:task,mobileReply:assoc(first,id),model:[{role:'assistant',content:'The package is ready.',timestamp:1700000005000} as any]});
const recorded=():ReplyEntry[]=>[user(),{...call(),mobileReply:assoc()},{id:12,kind:'pi.tool-result',mobileReply:assoc(),model:[{role:'toolResult',toolCallId:'read-1',toolName:'read',content:'PRIVATE output'}]},answer()];
const build=(entries:ReplyEntry[],live?:any)=>buildTurnActivities(entries,linkToolResults(entries,live).results,live);

test('realistic native tool round → answer: rich tool/reasoning steps, epoch times, stable identity, no mutation',()=>{
 const entries=recorded(),before=JSON.stringify(entries);
 const result=build(entries).byAnswer.get(15)!;
 expect(result).toMatchObject({id:'turn:first:10',running:false,startedAt:1700000000000,endedAt:1700000005000});
 expect(result.steps.map(s=>[s.kind,s.text,s.status])).toEqual([['update','I’ll check the release report.','completed'],['reasoning','Reasoning','completed'],['tool','Read secret','completed']]);
 expect(result.steps[2].subtitle).toBe('/private/secret');
 expect(result.steps[2].detail).toContain('PRIVATE output');
 expect(JSON.stringify(result)).not.toContain('package is ready');
 expect(JSON.stringify(entries)).toBe(before);
});
test('live first survives generation task handoff and recorded replay without duplicated calls',()=>{
 const entries=[user(),call()];
 const live={run:{first:10,taskId:41,inputs:[1],turns:1},generation:{message:{content:[{type:'thinking',thinking:'PRIVATE'},{type:'toolCall',id:'read-1',name:'read'}]}},tools:[{callId:'read-1',name:'read',taskId:55,status:'running'}]};
 const active=build(entries,live).live!;
 const done=build(recorded()).byAnswer.get(15)!;
 expect(active.id).toBe(done.id);
 expect(active.steps.filter(s=>s.kind==='tool')).toHaveLength(1);
 expect(active.steps.find(s=>s.kind==='tool')?.id).toBe(done.steps.find(s=>s.kind==='tool')?.id);
 expect(active.steps.find(s=>s.kind==='tool')?.status).toBe('running');
});
test('native boundaries prevent spill, including conflicting metadata and old slots',()=>{
 const entries=[...recorded(),user(20),{...call(21,'second',60),mobileReply:assoc(20,25)},{...call(22,'wrong',60),mobileReply:assoc(10,25)},answer(25,20,61)];
 const projected=build(entries,{run:{first:30,taskId:70},tools:[]});
 expect(projected.byAnswer.get(15)?.steps.filter(s=>s.kind==='tool').map(s=>s.id)).toEqual(['tool:read-1']);
 expect(projected.byAnswer.get(25)?.steps.filter(s=>s.kind==='tool').map(s=>s.id)).toEqual(['tool:second']);
 expect(projected.live?.steps).toEqual([]);
});
test('partial loaded ranges retain known steps, do not invent start time or tool success',()=>{
 const result=build([{...call(),mobileReply:assoc()},answer()]).byAnswer.get(15)!;
 expect(result.partial).toBe(true);expect(result.startedAt).toBeUndefined();
 expect(result.steps.find(s=>s.kind==='tool')?.status).toBe('unknown');
});
test('same name different IDs are separate; repeated identity is deduplicated in encounter order',()=>{
 const a={...call(),mobileReply:assoc()},b={...call(13,'read-2'),mobileReply:assoc()};
 const result=build([user(),a,a,b,answer()]).byAnswer.get(15)!;
 expect(result.steps.map(s=>s.id)).toEqual(['update:11:0','reasoning:11:0','tool:read-1','update:13:0','reasoning:13:0','tool:read-2']);
});
test('unknown legacy text does not claim surrounding tools; exact task fallback stays partial',()=>{
 const legacy={...answer(),mobileReply:undefined};
 expect(build([call(),legacy]).byAnswer.get(15)?.steps).toEqual([]);
 const result=build([{...call(),byTaskId:41},legacy]).byAnswer.get(15)!;
 expect(result.id).toBe('turn:task:41');expect(result.partial).toBe(true);
 expect(result.steps.some(s=>s.id==='tool:read-1')).toBe(true);
 expect(build([call()],{run:{taskId:41}}).live?.steps).toEqual([]);
});
test('recorded result failure wins; historical running is unknown and cancellation is not failure',()=>{
 const results=new Map<string,LinkedResult>([['read-1',{content:'failure body',status:'done',isError:true}]]);
 expect(buildTurnActivities(recorded(),results).byAnswer.get(15)?.steps.find(s=>s.id==='tool:read-1')?.status).toBe('failed');
 results.set('read-1',{content:'',status:'running'});
 expect(buildTurnActivities(recorded(),results).byAnswer.get(15)?.steps.find(s=>s.id==='tool:read-1')?.status).toBe('unknown');
 results.set('read-1',{content:'',status:'cancelled',isError:true});
 expect(buildTurnActivities(recorded(),results).byAnswer.get(15)?.steps.find(s=>s.id==='tool:read-1')?.status).toBe('cancelled');
});
test('run failure/cancellation remains separate from the previous answer and omits raw failure detail',()=>{
 const result=build([...recorded(),user(20),call(21,'new')],{runFailure:{first:20,taskId:50,reason:'aborted',detail:'RAW_FAILURE_DETAIL'}});
 expect(result.live).toMatchObject({id:'turn:first:20',running:false,label:'Stopped'});
 expect(result.live?.steps.at(-1)).toMatchObject({status:'cancelled',text:expect.stringMatching(/cancelled/)});
 expect(result.byAnswer.get(15)?.steps).toHaveLength(3);
 expect(JSON.stringify(result.live)).not.toContain('RAW_FAILURE_DETAIL');
});
test('safe lifecycle progress uses public constants, not provider errors or partial answer tokens',()=>{
 const live={run:{first:10,taskId:41},generation:{retry:{error:'PRIVATE'},message:{content:[{type:'text',text:'streamed answer'},{type:'thinking',thinking:'PRIVATE'}]}}};
 const result=build([user()],live).live!;
 expect(result.steps).toEqual([{id:'turn:first:10:status:generation',kind:'update',text:'Retrying the response…',status:'waiting'}]);
 expect(build([user()],{...live,generation:{deferred:{pollAt:20}}}).live?.steps[0].text).toMatch(/Waiting/);
});
test('helper report includes helper name inside native range and ignores unassociated legacy entries',()=>{
 const report:ReplyEntry={id:13,kind:'bob.subagent-report',data:{name:'Researcher',conversationId:100},model:[{role:'user',content:'report body'}]};
 const result=build([user(),report,answer()]).byAnswer.get(15)!;
 expect(result.steps).toEqual([{id:'agent:report:13',kind:'agent',text:'Agent report · Researcher',status:'completed',at:undefined}]);
 expect(build([report,{...answer(),mobileReply:undefined}]).byAnswer.get(15)?.steps).toEqual([]);
});
test('nested calls require exact parent task proof and surface useful command context',()=>{
 const live={run:{first:10,taskId:41},tools:[{callId:'root',taskId:50,name:'codemode',status:'running'}],nestedTools:[
  {callId:'child',taskId:51,parentCallId:'root',parentTaskId:50,name:'bash',status:'running',arguments:{command:'git status'}},
  {callId:'grandchild',taskId:52,parentCallId:'child',parentTaskId:51,name:'read',status:'done',summary:{isError:true}},
  {callId:'stale',taskId:53,parentCallId:'root',parentTaskId:999,name:'read',status:'done'},
  {callId:'unproven',taskId:60,name:'read',status:'done'},
  {callId:'child',taskId:61,parentCallId:'root',parentTaskId:50,name:'read',status:'done'},
  {callId:'missing-outcome',taskId:54,parentCallId:'root',parentTaskId:50,name:'read',status:'done'},
 ]};
 const result=build([user()],live).live!;
 expect(result.steps.map(s=>[s.id,s.status])).toEqual([['tool:root','running'],['tool:child','running'],['tool:grandchild','failed'],['tool:missing-outcome','unknown']]);
 expect(result.steps[1]).toMatchObject({text:'Run git',subtitle:'git status'});
});
test('audit metadata includes duration and preview; local audit ID is scoped to parent call',()=>{
 const result:LinkedResult={content:'done',status:'done',nested:{source:'audit',total:2,rows:[{id:'0',name:'read',depth:0,status:'ok',args:'{"path":"a.ts"}',preview:'line 1',durationMs:42},{id:'1',name:'read',depth:0,status:'cancelled',durationMs:NaN}]}};
 const projected=buildTurnActivities(recorded(),new Map([['read-1',result]])).byAnswer.get(15)!;
 expect(projected.steps.slice(3)).toMatchObject([{id:'tool:read-1:nested:audit:0',kind:'tool',text:'Read a.ts',subtitle:'a.ts',status:'completed'},{id:'tool:read-1:nested:audit:1',kind:'tool',text:'Read file',status:'cancelled',detail:undefined}]);
 expect(projected.steps[3].detail).toContain('Duration: 42 ms');
});
test('missing/invalid/backwards timings are not fabricated; helper timestamps follow message timestamp',()=>{
 const a={...answer(),model:[{role:'assistant',content:'Done'}]};
 const result=build([user(),a]).byAnswer.get(15)!;expect(result.endedAt).toBeUndefined();
 const bad={...answer(),createdAt:'not a date',timestamp:1699999999999} as ReplyEntry;
 expect(build([user(),bad]).byAnswer.get(15)?.endedAt).toBeUndefined();
 expect(build([answer()]).byAnswer.get(15)?.startedAt).toBeUndefined();
});
test('credential-bearing text and arguments are omitted from activity steps',()=>{
 const unsafe={...call(),mobileReply:assoc(),model:[{role:'assistant',content:[{type:'text',text:'API_KEY=SECRET_TOKEN'},{type:'thinking',thinking:'Bearer SECRET_TOKEN'},{type:'toolCall',id:'x',name:'custom_tool',arguments:{password:'SECRET_TOKEN'}}]}]};
 const result=build([user(),unsafe,answer()]).byAnswer.get(15)!;
 expect(JSON.stringify(result)).not.toContain('SECRET_TOKEN');
});
test('afterRun/yield does not duplicate a recorded answer; ambiguous overlaps fail closed',()=>{
 expect(build(recorded(),{run:{first:10,taskId:41,afterRun:{tasks:[100]}}}).live).toBeUndefined();
 expect(build(recorded(),{run:{first:10,taskId:41,yield:{answer:15,tasks:[100]}}}).live).toBeUndefined();
 expect(build([answer(),answer(18,12,42)]).byAnswer.size).toBe(0);
 expect(build([],undefined)).toEqual({byAnswer:new Map(),ownedEntryIds:new Set()});
});
test('ACP replying status takes over from completed reasoning and tool steps without runtime prefixes',()=>{
 const live=buildTurnActivities([],new Map(),undefined,{
  id:'agy-run',status:'running',startedAt:1700000000000,progress:'AGY replying…',
  activity:[{id:1,kind:'reasoning',text:'Reasoning',status:'completed'},{id:2,kind:'tool',text:'Read index.ts',status:'completed'}],
 }).live;
 expect(live?.label).toBe('Replying…');
 expect(live?.steps.map(step=>step.text)).toEqual(['Reasoning','Read index.ts']);
 const omp=buildTurnActivities([],new Map(),undefined,{
  id:'omp-run',status:'running',startedAt:1700000000000,progress:'OMP thinking…',
 }).live;
 expect(omp?.label).toBe('Thinking…');
 const connecting=buildTurnActivities([],new Map(),undefined,{
  id:'agy-connect',status:'running',startedAt:1700000000000,progress:'Connecting to AGY…',
 }).live;
 expect(connecting?.label).toBe('Connecting…');
 const compacting=buildTurnActivities([],new Map(),undefined,{
  id:'omp-compact',status:'running',startedAt:1700000000000,progress:'Oh My Pi is compacting context…',
 }).live;
 expect(compacting?.label).toBe('Compacting context…');
});

test('failure reasons map to accurate labels and status/reasoning steps do not inflate action counts',()=>{
 const failed=build([user(20),call(21,'new',50)],{runFailure:{first:20,taskId:50,reason:'model_error',detail:'PRIVATE'}}).live!;
 expect(failed).toMatchObject({id:'turn:first:20',taskId:50,running:false,label:'Failed'});
 expect(actionStepCount(failed.steps)).toBe(2);
 expect(failed.steps.length).toBe(4);

 const ended=build([user(20)],{runFailure:{first:20,taskId:50,reason:'turn_limit'}}).live!;
 expect(ended).toMatchObject({id:'turn:first:20',running:false,label:'Run ended'});
 expect(actionStepCount(ended.steps)).toBe(0);

 const retrying=build([user(),call()],{run:{first:10,taskId:41},generation:{retry:true},compactions:[{retry:false}],tools:[{callId:'read-1',name:'read',status:'running'}]}).live!;
 expect(retrying.steps.some(s=>s.id.endsWith(':status:generation'))).toBe(true);
 expect(retrying.steps.some(s=>s.id.endsWith(':status:compaction'))).toBe(true);
 expect(actionStepCount(retrying.steps)).toBe(2);
});

test('ACP context counts stay visible as a report and ignore malformed, foreign, or other-model counts',()=>{
 const entry=(data:Record<string,unknown>)=>({id:31,kind:'bob.runtime-assistant',data:{runId:'run-ctx',runtime:'omp',status:'completed',startedAt:1700000000000,...data}} as ReplyEntry);
 const reported=buildTurnActivities([entry({context:{used:1500,size:200000,sessionId:'s',runtime:'omp'}})],new Map()).byAnswer.get(31)!;
 expect(reported.contextCaption).toMatch(/Last reported context: 1\.5k \/ 200k/);
 expect(reported.contextCaption).toMatch(/Not provider quota/);
 expect(JSON.stringify(reported)).not.toMatch(/USD|cost/i);
 expect(actionStepCount(reported.steps)).toBe(0);
 const live=buildTurnActivities([],new Map(),undefined,{id:'run-ctx',runtime:'omp',status:'running',startedAt:1,progress:'OMP thinking…',context:{used:10,size:100,sessionId:'s',runtime:'omp'}}).live!;
 expect(live.contextCaption).toBe('Reported context: 10 / 100 · Not provider quota');
 const malformed=buildTurnActivities([entry({context:{used:1.5,size:100,sessionId:'s',runtime:'omp'}})],new Map()).byAnswer.get(31);
 expect(malformed?.contextCaption).toBeUndefined();
 const foreign=buildTurnActivities([entry({runtime:'agy',context:{used:1500,size:200000,sessionId:'s',runtime:'omp'}})],new Map()).byAnswer.get(31);
 expect(foreign?.contextCaption).toBeUndefined();
 const otherModel=buildTurnActivities([entry({modelId:'luna',context:{used:1500,size:200000,sessionId:'s',runtime:'omp',modelId:'astra'}})],new Map()).byAnswer.get(31);
 expect(otherModel?.contextCaption).toBeUndefined();
});

test('limit and refusal outcomes stay labeled with no tools, while an ordinary end stays unlabeled',()=>{
 const turn=(id:number,data:Record<string,unknown>)=>buildTurnActivities([{id,kind:'bob.runtime-assistant',data:{runId:`run-${id}`,startedAt:1,...data}} as ReplyEntry],new Map()).byAnswer.get(id);
 expect(turn(32,{status:'partial',stopReason:'max_tokens'})!.label).toBe('Partial · output limit');
 expect(turn(33,{status:'partial',stopReason:'max_turn_requests'})!.label).toBe('Partial · turn request limit');
 expect(turn(34,{status:'partial'})!.label).toBe('Partial');
 expect(turn(35,{status:'refused',stopReason:'refusal'})!.label).toBe('Refused');
 expect(turn(36,{status:'completed',stopReason:'end_turn'})).toBeUndefined();
});

test('new and recovered sessions are shown, but routine resumption and unknown origins are silent',()=>{
 const turn=(origin:string)=>buildTurnActivities([{id:40,kind:'bob.runtime-assistant',data:{runId:'origin',status:'completed',startedAt:1,sessionOrigin:origin}} as ReplyEntry],new Map()).byAnswer.get(40);
 expect(turn('new')!.steps.map(step=>step.text)).toContain('New session');
 expect(turn('resumed')).toBeUndefined();
 expect(turn('recovered-from-handoff')!.steps.map(step=>step.text)).toContain('Recovered from handoff');
 const reason='Measured AGY context is 1600/2000 of the reported window for session agy-1 and model gemini-4-neon, at or above the 80% rollover line.';
 const rolled=buildTurnActivities([{id:41,kind:'bob.runtime-assistant',data:{runId:'roll',status:'completed',startedAt:1,sessionOrigin:'recovered-from-handoff',rolloverReason:reason}} as ReplyEntry],new Map()).byAnswer.get(41);
 expect(rolled!.steps.map(step=>step.text)).toContain(reason);
 const omp=buildTurnActivities([{id:42,kind:'bob.runtime-assistant',data:{runId:'omp',status:'completed',startedAt:1,nativeCompaction:'finished'}} as ReplyEntry],new Map()).byAnswer.get(42);
 expect(omp!.steps.map(step=>step.text)).toContain('OMP reported compaction finished');
 expect(JSON.stringify(turn('recovered-from-handoff'))).not.toMatch(/watermark|expired|resume failed/);
 expect(turn('expired')).toBeUndefined();
});

test('stale Pi runFailure is suppressed once a newer ACP runtime turn completes',()=>{
 const runtimeAnswer={id:25,kind:'bob.runtime-assistant',data:{runId:'agy-after-pi',runtime:'agy',status:'completed',startedAt:100}} as ReplyEntry;
 const suppressed=build([user(20),call(24,'self-update-1',50),runtimeAnswer],{runFailure:{first:20,taskId:50,reason:'model_error'}});
 expect(suppressed.live).toBeUndefined();

 // A newer Pi failure after an older ACP turn still displays normally.
 const olderRuntime={id:10,kind:'bob.runtime-assistant',data:{runId:'agy-before-pi',runtime:'agy',status:'completed',startedAt:50}} as ReplyEntry;
 const activeFailure=build([olderRuntime,user(20),call(21,'new',50)],{runFailure:{first:20,taskId:50,reason:'model_error'}});
 expect(activeFailure.live).toMatchObject({id:'turn:first:20',running:false,label:'Failed'});
});
