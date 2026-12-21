import {defineTask,LiveDoc,type ConversationId,type TaskId,type SubmissionId,type Tx} from '@earendil-works/pi-durable';
import {authorizeAgentRunDelivery,prepareAgentRunResult,agentRunHasActiveDescendants} from './agent-run-ledger.js';

/** Preserve the same background ownership boundary as legacy helpers. The
 * completed anchor keeps its native ownership edge; the reporter does the work. */
export const AgentRunAnchor=defineTask<null,{phase:'hold'},null>({
 name:'bob.agent-run-anchor',version:1,initial:()=>({phase:'hold'}),
 phases:{hold:async(_task,runtime,context)=>runtime.commit(()=>({status:'terminal',outcome:{status:'completed',result:null}}),context)},
 abort:async(_task,runtime,context)=>runtime.commit(()=>({status:'terminal',outcome:{status:'aborted'}}),context),
});
type Input={root:ConversationId;rootTask:TaskId;edge:string;child:ConversationId;message:string};
type Checkpoint={phase:'deliver'}|{phase:'wait';submission:SubmissionId};
/** All scope reads precede native transactional admission. The invocation-bound handle
 * tags the input/report with this reporter's native byTaskId. Replays use request IDs. */
export function createAgentRunReporter(prove:(tx:Tx,root:ConversationId)=>Promise<unknown>){return defineTask<Input,Checkpoint,null>({
 name:'bob.agent-run-reporter',version:1,initial:()=>({phase:'deliver'}),
 phases:{
  deliver:async(reporter,runtime,context)=>{
   const child=await runtime.conversation(reporter.input.child,context);if(!child)throw Error('Missing Agent child');
   await runtime.commit(async tx=>{
    const route=await authorizeAgentRunDelivery(tx,reporter.input.root,reporter.input.rootTask,reporter.input.edge,reporter.id,runtime.now());
    await prove(tx,reporter.input.root);
    if(route.child!==child.id)throw Error('Agent child mismatch');
    if(await tx.submissionByRequest(child.id,`agent-run-child:${reporter.id}`))throw Error('Agent child request collision');
    const submission=await child.admit(tx,{type:'input',content:reporter.input.message,whenBusy:'followUp',requestId:`agent-run-child:${reporter.id}`});
    return {status:'running',checkpoint:{phase:'wait',submission}};
   },context);
  },
  wait:async(reporter,runtime,context)=>{
   const parent=await runtime.conversation(runtime.conversationId,context);if(!parent)throw Error('Missing Agent parent');
   await runtime.commit(async tx=>{
    const route=await authorizeAgentRunDelivery(tx,reporter.input.root,reporter.input.rootTask,reporter.input.edge,reporter.id,runtime.now());
    await prove(tx,reporter.input.root);
    const receipt=await tx.submission(reporter.state.checkpoint.submission);
    if(!receipt||receipt.conversationId!==route.child||receipt.requestId!==`agent-run-child:${reporter.id}`||receipt.type!=='input')throw Error('Agent child receipt mismatch');
    if(receipt.status==='queued'||receipt.status==='placed')return {status:'sleeping',until:runtime.now()+25,checkpoint:reporter.state.checkpoint};
    if(receipt.status!=='done'){
     const failure=(await tx.doc(LiveDoc,route.child)).runFailure;
     const detail=[failure?.reason,failure?.detail?.trim()].filter(Boolean).join(': ');
     throw Error(detail?`Agent child did not complete: ${detail.slice(0,240)}`:`Agent child did not complete (${receipt.status})`);
    }
    if(await agentRunHasActiveDescendants(tx,reporter.input.root,reporter.input.rootTask,reporter.input.edge,reporter.id,runtime.now()))return {status:'sleeping',until:runtime.now()+25,checkpoint:reporter.state.checkpoint};
    if(await tx.submissionByRequest(parent.id,`agent-run-report:${reporter.id}`))throw Error('Agent report request collision');
    const result=await prepareAgentRunResult(tx,reporter.input.root,reporter.input.rootTask,reporter.input.edge,reporter.id,runtime.now());
    if(result.parent!==parent.id)throw Error('Agent parent mismatch');
    const entry={kind:'bob.agent-run-report',data:{root:reporter.input.root,edge:reporter.input.edge,reporter:reporter.id,child:route.child,answer:result.answer,text:result.text},...(result.passive?{model:[{role:'user' as const,content:`[agent ${result.profile} answered] ${result.text}`,timestamp:runtime.now()}]}:{})};
    await parent.admit(tx,result.passive?{type:'write',requestId:`agent-run-report:${reporter.id}`,entry}:{type:'input',content:`[agent ${result.profile} answered] ${result.text}`,whenBusy:'followUp',requestId:`agent-run-report:${reporter.id}`,entry});
    return {status:'terminal',outcome:{status:'completed',result:null}};
   },context);
  },
 },
 abort:async(_task,runtime,context)=>runtime.commit(()=>({status:'terminal',outcome:{status:'aborted'}}),context),
});}
// Legacy fixture reporter, not suitable for authenticated production dispatch.
export const AgentRunReporter=createAgentRunReporter(async()=>{});
