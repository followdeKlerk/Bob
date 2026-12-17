import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {State} from '../src/state.js';
import {openRuntime,ctx} from '../src/runtime.js';
import {serve} from '../src/server.js';
import {
 chainOriginAgentKey,
 frameIncomingMailboxMessage,
 makePreview,
 resolveReplyMessageId,
 type MailboxMessage,
} from '../src/agent-mailbox.js';

test('mailbox pure helpers: preview, cycle-safe chain origin, reply resolution, and framing',()=>{
 assert.equal(makePreview('  hello   world  '), 'hello world');
 assert.equal(makePreview('a'.repeat(20), 10), 'aaaaaaaaa…');

 const messages:Record<string,MailboxMessage>={
  m1:{id:'m1',senderAgentKey:'bob',senderName:'Bob',senderConversationId:1,recipientAgentKeys:['r1'],text:'hi',replyToMessageId:null,expectsReply:true,createdAt:1},
  m2:{id:'m2',senderAgentKey:'r1',senderName:'Researcher',senderConversationId:2,recipientAgentKeys:['bob'],text:'done',replyToMessageId:'m1',expectsReply:false,createdAt:2},
  // Synthetic cycle
  c1:{id:'c1',senderAgentKey:'a',senderName:'A',senderConversationId:1,recipientAgentKeys:['b'],text:'x',replyToMessageId:'c2',expectsReply:true,createdAt:3},
  c2:{id:'c2',senderAgentKey:'b',senderName:'B',senderConversationId:2,recipientAgentKeys:['a'],text:'y',replyToMessageId:'c1',expectsReply:true,createdAt:4},
 };
 assert.equal(chainOriginAgentKey(messages,'m2'),'bob');
 assert.equal(chainOriginAgentKey(messages,'m1'),'bob');
 assert.ok(['a','b'].includes(chainOriginAgentKey(messages,'c1')!));

 const doc={
  messages,
  deliveries:{
   d1:{id:'d1',messageId:'m1',senderAgentKey:'bob',senderName:'Bob',senderConversationId:1,recipientAgentKey:'r1',recipientName:'Researcher',recipientConversationId:2,expectsReply:true,state:'asked' as const,createdAt:1,updatedAt:1},
  },
  idempotency:{},
  dismissedByChat:{},
 };
 assert.equal(resolveReplyMessageId(doc,'m1'),'m1');
 assert.equal(resolveReplyMessageId(doc,'d1'),'m1');
 assert.equal(resolveReplyMessageId(doc,'missing'),null);

 const reqFrame=frameIncomingMailboxMessage({senderName:'Bob',senderAgentKey:'bob',messageId:'m1',replyToMessageId:null,expectsReply:true,text:'Check logs'});
 assert.match(reqFrame,/messageId: m1/);
 assert.match(reqFrame,/expectsReply=false/);

 const updFrame=frameIncomingMailboxMessage({senderName:'Researcher',senderAgentKey:'r1',messageId:'m2',replyToMessageId:'m1',expectsReply:false,text:'All clear'});
 assert.match(updFrame,/Replying to message: m1/);
 assert.match(updFrame,/needs no reply/i);
});

test('agent mailbox sends to singular persistent chats, deduplicates, tracks awaiting replies, and dismisses settled rows',{timeout:30000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'bob-mailbox-'));
 const state=new State(dir);
 // resume:false keeps durable execution paused so we test mailbox persistence & API deterministically without live model calls
 const runtime=await openRuntime(state,undefined,undefined,{resume:false});
 const app=await serve(state,{port:0,runtime});
 const device=state.pair(state.invite().token,'owner');
 const call=async(path:string,method='GET',body?:unknown)=>{
  const response=await fetch(`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1/${path}`,{
   method,
   headers:{authorization:`Bearer ${device.credential}`,'x-bob-backend':state.id,'content-type':'application/json'},
   body:body===undefined?undefined:JSON.stringify(body),
  });
  return {status:response.status,body:await response.json() as any};
 };

 try{
  const bobChat=await call('chats','POST',{title:'Bob'});
  assert.equal(bobChat.status,201);
  const bobId=bobChat.body.id as number;

  const created=await call('agent-profiles','POST',{
   name:'Researcher',
   purpose:'Investigate codebases',
   instructions:'Be thorough',
   wisp:{variant:'classic',palette:'sage'},
  });
  assert.equal(created.status,201);
  const researcherId=created.body.profile.id as string;

  const listed=await runtime.agentMailbox.listAgents(ctx);
  assert.equal(listed.length,2);
  assert.equal(listed[0].agentId,'bob');
  assert.equal(listed[0].conversationId,bobId);
  assert.equal(listed[1].agentId,researcherId);
  assert.equal(listed[1].conversationId,null);

  // Send from Bob -> Researcher (creates Researcher's singular persistent chat on demand)
  const sent=await call(`chats/${bobId}/mailbox-send`,'POST',{
   recipientAgentIds:[researcherId],
   text:'Inspect OpenBot mobile markers',
   expectsReply:true,
   idempotencyKey:'req-1',
  });
  assert.equal(sent.status,200);
  assert.equal(sent.body.deduplicated,false);
  assert.equal(sent.body.deliveries.length,1);
  const msgId=sent.body.messageId as string;
  const researcherChatId=sent.body.deliveries[0].conversationId as number;
  assert.notEqual(researcherChatId,bobId);

  // Duplicate send with same idempotencyKey deduplicates cleanly
  const dup=await call(`chats/${bobId}/mailbox-send`,'POST',{
   recipientAgentIds:[researcherId],
   text:'Inspect OpenBot mobile markers',
   expectsReply:true,
   idempotencyKey:'req-1',
  });
  assert.equal(dup.status,200);
  assert.equal(dup.body.deduplicated,true);
  assert.equal(dup.body.messageId,msgId);

  // Second message reuses the exact same singular persistent chat for Researcher
  const second=await call(`chats/${bobId}/mailbox-send`,'POST',{
   recipientAgentIds:[researcherId],
   text:'Also check awaiting replies sheet',
   expectsReply:false,
  });
  assert.equal(second.status,200);
  assert.equal(second.body.deliveries[0].conversationId,researcherChatId);

  // Bob's timeline has 2 outgoing bob.agent-exchange entries (deduped req-1 + second)
  const bobConv=(await runtime.harness.conversation(bobId,ctx))!;
  const bobEntries=(await bobConv.entries({order:'descending'},10,undefined,ctx)).items;
  const outgoing=bobEntries.filter(e=>e.kind==='bob.agent-exchange'&&(e.data as any)?.direction==='outgoing');
  assert.equal(outgoing.length,2);
  assert.equal((outgoing[0].data as any).direction,'outgoing');
  assert.equal((outgoing[0].data as any).expectsReply,false);
  assert.equal((outgoing[1].data as any).expectsReply,true);

  // Awaiting replies endpoint shows 1 tracked row for Researcher
  const awaiting1=await call(`chats/${bobId}/awaiting-replies`);
  assert.equal(awaiting1.status,200);
  assert.equal(awaiting1.body.rows.length,1);
  assert.equal(awaiting1.body.rows[0].agentKey,researcherId);
  assert.ok(['asked','working','failed'].includes(awaiting1.body.rows[0].state));

  // Self-send is rejected
  await assert.rejects(
   ()=>runtime.agentMailbox.sendMessage({senderConversationId:bobId,recipientAgentIds:['bob'],text:'loop'},ctx),
   /yourself/i,
  );

  // Explicit reply from Researcher -> Bob settles the awaiting row
  const reply=await call(`chats/${researcherChatId}/mailbox-send`,'POST',{
   recipientAgentIds:['bob'],
   text:'Found chat-exchange-marker.tsx and awaiting-replies-section.tsx',
   replyToMessageId:msgId,
   expectsReply:false,
  });
  assert.equal(reply.status,200);
  assert.equal(reply.body.deliveries[0].conversationId,bobId);

  const awaiting2=await call(`chats/${bobId}/awaiting-replies`);
  assert.equal(awaiting2.status,200);
  assert.equal(awaiting2.body.rows.length,1);
  assert.equal(awaiting2.body.rows[0].state,'replied');
  assert.match(awaiting2.body.rows[0].preview,/chat-exchange-marker/);

  // Dismiss hides settled rows
  const dismissed=await call(`chats/${bobId}/awaiting-replies/dismiss`,'POST',{});
  assert.equal(dismissed.status,200);
  const awaiting3=await call(`chats/${bobId}/awaiting-replies`);
  assert.equal(awaiting3.status,200);
  assert.equal(awaiting3.body.rows.length,0);
 }finally{
  await app.close();
  state.close();
  rmSync(dir,{recursive:true,force:true});
 }
});

test('MCP send reauthorizes inside the native effect transaction, before recording or creating recipients',{timeout:8000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'bob-mailbox-authorization-')),state=new State(dir);
 const runtime=await openRuntime(state,undefined,undefined,{resume:false});
 try{
  const {createAgentProfile}=await import('../src/agent-profiles.js');
  const profile=await createAgentProfile(runtime.library,{name:'Inert recipient',purpose:'fixture',instructions:'fixture',wisp:{variant:'classic',palette:'sage'}});
  const sender=await runtime.harness.createConversation({ownership:{kind:'ownerless'}},ctx);
  const before=await runtime.harness.commit(tx=>tx.scanConversations({},100),ctx);
  let checks=0;
  await assert.rejects(runtime.agentMailbox.callMcpTool(sender.id,'send_agent_message',{recipientAgentIds:[profile.id],text:'Must not be admitted'},new AbortController().signal,async()=>{
   if(++checks===2)throw Error('Fixture owner revoked before effect');
  }),/owner revoked before effect/);
  assert.equal(checks,2,'Transport call admission alone must not authorize the effect');
  const {AgentMailbox}=await import('../src/agent-mailbox.js');
  const mailbox=await runtime.harness.snapshot(AgentMailbox,runtime.library.id,ctx);
  assert.deepEqual(mailbox?.messages??{},{});assert.deepEqual(mailbox?.deliveries??{},{});
  assert.deepEqual((await runtime.harness.commit(tx=>tx.scanConversations({},100),ctx)).items.map(c=>c.id),before.items.map(c=>c.id));
  assert.deepEqual((await sender.entries({},100,undefined,ctx)).items,[]);
 }finally{await runtime.close();state.close();rmSync(dir,{recursive:true,force:true});}
});
