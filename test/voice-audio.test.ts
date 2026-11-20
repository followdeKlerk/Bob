import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync,writeFileSync,chmodSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {createModels} from '@earendil-works/pi-ai/models';
import {fauxProvider,fauxAssistantMessage} from '@earendil-works/pi-ai/providers/faux';
import {State} from '../src/state.js';
import {MaintenanceStore} from '../src/maintenance.js';
import {serve} from '../src/server.js';
import {openRuntime,ctx} from '../src/runtime.js';
import {voiceAnswer,readSpeechKey,realtimeVoiceProvider,createVoiceAudio,type VoiceSocket,type VoiceProvider} from '../src/voice-audio.js';

const receipt={type:'input',status:'done',id:1,entry:2,answer:3,conversationId:4,requestId:'device:fixture:op'} as any;
const entry={id:3,conversationId:4,kind:'pi.assistant',model:[{role:'assistant',stopReason:'stop',content:[{type:'thinking',thinking:'HIDDEN'},{type:'text',text:' exact '},{type:'text',text:'answer\n'}]}]} as any;
test('voice answer uses only the exact terminal receipt and canonical untruncated public text',()=>{
 assert.equal(voiceAnswer(receipt,entry,4,receipt.requestId),' exact \nanswer\n');
 for(const changed of [{status:'unanswered'},{status:'placed'},{type:'continue'},{conversationId:5},{requestId:'device:other:op'},{answer:9}])assert.throws(()=>voiceAnswer({...receipt,...changed},entry,4,receipt.requestId));
 for(const changed of [{conversationId:9},{kind:'bob.user'},{model:[{role:'assistant',stopReason:'error',content:[]}]},{model:[{role:'assistant',stopReason:'stop',content:[{type:'toolCall',name:'bash'}]}]},{model:[{role:'assistant',stopReason:'stop',content:[{type:'text',text:'x'.repeat(12001)}]}]}])assert.throws(()=>voiceAnswer(receipt,{...entry,...changed},4,receipt.requestId));
});
test('speech secret parser reads only synthetic regular owned 0600 literals or a single inert assignment',()=>{
 const dir=mkdtempSync(join(tmpdir(),'bob-speech-key-')),path=join(dir,'key'),key='sk-synthetic_test_key_never_used';
 try{
  for(const value of [key,`OPENAI_API_KEY='${key}'`,`OPENAI_SPEECH_KEY="${key}"`]){writeFileSync(path,value,{mode:0o600});assert.equal(readSpeechKey(path),key);}
  for(const value of [`OPENAI_API_KEY=$(echo ${key})`,`OPENAI_API_KEY=${key}\nOTHER=value`,'bad']){writeFileSync(path,value);assert.throws(()=>readSpeechKey(path));}
  writeFileSync(path,key);chmodSync(path,0o644);assert.throws(()=>readSpeechKey(path));chmodSync(path,0o600);
  symlinkSync(path,join(dir,'link'));assert.throws(()=>readSpeechKey(join(dir,'link')));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
class Socket extends EventEmitter implements VoiceSocket{
 sent:any[]=[];terminated=0;
 send(raw:string){this.sent.push(JSON.parse(raw));}
 terminate(){this.terminated++;}
 event(value:unknown){this.emit('message',Buffer.from(JSON.stringify(value)));}
}
async function providerFixture(){
 const socket=new Socket(),controller=new AbortController();
 const provider=realtimeVoiceProvider({key:()=> 'synthetic-key',connect:key=>{assert.equal(key,'synthetic-key');return socket;}});
 const pending=provider('EXACT PUBLIC TEXT',controller.signal);socket.emit('open');socket.event({type:'session.updated'});
 return {socket,controller,source:await pending};
}
test('mocked official Realtime schema fixes Ash, 1.2x, PCM24k and out-of-band exact text, never sends microphone data',async()=>{
 const {socket,source}=await providerFixture();
 assert.deepEqual(socket.sent[0],{type:'session.update',session:{type:'realtime',model:'gpt-realtime-2.1-mini',output_modalities:['audio'],tools:[],audio:{input:{turn_detection:null},output:{format:{type:'audio/pcm',rate:24000},voice:'ash',speed:1.2}}}});
 assert.equal(socket.sent[1].response.max_output_tokens,4096);
 assert.equal(socket.sent[1].response.conversation,'none');assert.deepEqual(socket.sent[1].response.input,[{type:'message',role:'user',content:[{type:'input_text',text:'EXACT PUBLIC TEXT'}]}]);
 socket.event({type:'response.output_audio.delta',delta:Buffer.from([1,2,3,4]).toString('base64')});socket.event({type:'response.output_audio.done'});socket.event({type:'response.done',response:{status:'completed'}});
 const chunks=[];for await(const chunk of source.audio)chunks.push(chunk);assert.deepEqual(Buffer.concat(chunks),Buffer.from([1,2,3,4]));assert.ok(socket.terminated);source.close();
});
for(const failure of ['eof','error','odd','oversize','queue','incomplete','cancel'] as const)test(`mocked provider rejects ${failure} and closes socket`,async()=>{
 const {socket,source,controller}=await providerFixture();
 if(failure==='eof')socket.emit('close');
 if(failure==='error')socket.event({type:'error',error:{message:'DO NOT LOG'}});
 if(failure==='odd')socket.event({type:'response.output_audio.delta',delta:'AQ=='});
 if(failure==='oversize')socket.event({type:'response.output_audio.delta',delta:Buffer.alloc(65538).toString('base64')});
 if(failure==='queue')for(let i=0;i<5;i++)socket.event({type:'response.output_audio.delta',delta:Buffer.alloc(65536).toString('base64')});
 if(failure==='incomplete')socket.event({type:'response.done',response:{status:'failed'}});
 if(failure==='cancel')controller.abort();
 await assert.rejects(async()=>{for await(const _ of source.audio){}});source.close();assert.ok(socket.terminated);
});
test('provider startup failure is pre-stream, sanitized and terminates',async()=>{
 const socket=new Socket(),provider=realtimeVoiceProvider({key:()=> 'synthetic',connect:()=>socket});
 const pending=provider('text',new AbortController().signal);socket.emit('error',Error('SECRET'));await assert.rejects(pending,/Voice provider unavailable/);assert.ok(socket.terminated);
});

test('real paired route scopes exact input receipt to device/chat, streams framing, and persists no-replay claim',{timeout:20000},async t=>{
 const dir=mkdtempSync(join(tmpdir(),'bob-voice-http-')),state=new State(dir),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);faux.setResponses([fauxAssistantMessage('Exact canonical answer.'),fauxAssistantMessage('Second exact answer.')]);
 const texts:string[]=[];let closed=0,cancelMode=false,providerSignal:AbortSignal|undefined;
 const provider:VoiceProvider=async(text,signal)=>{texts.push(text);providerSignal=signal;return {audio:(async function*(){yield Buffer.from([1,0,2,0]);if(cancelMode){await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}));signal.throwIfAborted();}})(),close(){closed++;}};};
 const runtime=await openRuntime(state,models,undefined,{resume:false}),app=await serve(state,{port:0,runtime,voiceProvider:provider});
 const device=state.pair(state.invite().token,'Synthetic voice'),other=state.pair(state.invite().token,'Synthetic other'),op=randomUUID();
 const base=`http://127.0.0.1:${(app.server.address() as any).port}/v1/`;
 const call=(path:string,method='GET',body?:unknown,credential=device.credential,backend=state.id)=>fetch(base+path,{method,headers:{authorization:`Bearer ${credential}`,'x-bob-backend':backend,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 try{
  const created=await call('chats','POST',{title:'Synthetic voice',model:{provider:'faux',modelId:'faux-1'}}),{id}=await created.json() as any;
  const path=`chats/${id}/operations/${op}/voice-audio`;
  assert.equal((await call(path,'POST')).status,409);
  assert.equal((await call(`chats/${id}/messages`,'POST',{requestId:op,text:'Question',mode:'followUp',allowSubagents:false})).status,202);
  await (await runtime.harness.conversation(id,ctx))!.waitForIdle(ctx);
  const status=await (await call(`chats/${id}/operations/${op}`)).json() as any;assert.equal(status.admission.status,'done');assert.equal(status.reply.text,'Exact canonical answer.');
  assert.equal((await call(path,'POST',undefined,'invalid')).status,401);
  assert.equal((await call(path,'POST',undefined,device.credential,'wrong')).status,409);
  assert.equal((await call(path,'POST',undefined,other.credential)).status,409);
  const another=await (await call('chats','POST',{title:'Other'})).json() as any;assert.equal((await call(`chats/${another.id}/operations/${op}/voice-audio`,'POST')).status,409);
  assert.equal((await call(path,'POST',{text:'injected'})).status,400);assert.deepEqual(texts,[]);
  // Begin draining after receipt lookup has yielded, not at the initial request fence.
  const maintenanceHome=join(dir,'synthetic-maintenance'),maintenance=new MaintenanceStore(maintenanceHome);
  writeFileSync(join(maintenanceHome,'config.json'),JSON.stringify({backendId:state.id,stateDir:state.dir}));
  state.set('maintenanceHome',maintenanceHome);maintenance.set('draining',false);
  const commit=runtime.harness.commit.bind(runtime.harness);let armed=true;
  const mocked=t.mock.method(runtime.harness,'commit',async(...args:any[])=>{
   const result=await (commit as any)(...args);
   if(armed&&result?.kind==='pi.assistant'){armed=false;maintenance.set('draining',true);}
   return result;
  });
  try{
   const blocked=await call(path,'POST');assert.equal(blocked.status,503);assert.equal(armed,false,'draining starts during exact answer lookup');
   assert.deepEqual(texts,[],'maintenance recheck prevents any provider call');
   assert.equal(state.get(`voiceAudio:${state.authenticate(device.credential)!.id}:${id}:${op}`),undefined,'blocked request does not consume a paid-attempt claim');
  }finally{mocked.mock.restore();maintenance.set('draining',false);maintenance.close();}
  const response=await call(path,'POST');assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'application/vnd.bob.voice-pcm');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),Buffer.from([1,0,0,0,4,1,0,2,0,2,0,0,0,0]));assert.deepEqual(texts,['Exact canonical answer.']);assert.equal(closed,1);
  assert.equal((await call(path,'POST')).status,409);assert.equal(texts.length,1);
  const cancelOp=randomUUID();cancelMode=true;
  assert.equal((await call(`chats/${id}/messages`,'POST',{requestId:cancelOp,text:'Second question',mode:'followUp',allowSubagents:false})).status,202);
  await (await runtime.harness.conversation(id,ctx))!.waitForIdle(ctx);
  const cancelled=await call(`chats/${id}/operations/${cancelOp}/voice-audio`,'POST');assert.equal(cancelled.status,200);
  const reader=cancelled.body!.getReader();assert.ok((await reader.read()).value?.length);await reader.cancel();
  for(let i=0;i<100&&!providerSignal?.aborted;i++)await delay(5);
  assert.equal(providerSignal?.aborted,true);assert.equal(closed,2);
  assert.equal((await call(`chats/${id}/operations/${cancelOp}/voice-audio`,'POST')).status,409);
 }finally{await app.close();state.close();rmSync(dir,{recursive:true,force:true});}
});

class Response extends EventEmitter{
 headersSent=false;destroyed=false;frames:Buffer[]=[];backpressure=false;
 writeHead(){this.headersSent=true;}
 write(data:Buffer){this.frames.push(data);this.emit('frame');return !this.backpressure;}
 end(data?:Buffer){if(data)this.frames.push(data);this.destroyed=true;this.emit('close');}
}
for(const outcome of ['cancel','revoke','backpressure','failure'] as const)test(`stream manager ${outcome} bounds active work and never retries`,{timeout:5000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'bob-voice-manager-')),state=new State(dir),response=new Response();let authorized=true,closed=0,signal:AbortSignal|undefined,produced=0;
 const manager=createVoiceAudio(state,async(_text,s)=>{signal=s;return{close(){closed++;},audio:(async function*(){produced++;yield Buffer.from([0,0]);if(outcome==='failure')throw Error('private error');await new Promise<void>(resolve=>s.addEventListener('abort',()=>resolve(),{once:true}));s.throwIfAborted();})()};});
 try{
  response.backpressure=outcome==='backpressure';
  const work=manager.stream(response as any,'device',1,'op','exact',()=>authorized);
  await delay(10);assert.equal(manager.activeCount(),outcome==='failure'?0:1);
  if(outcome!=='failure'){
   await assert.rejects(manager.stream(new Response() as any,'device',1,'other','exact',()=>true),/already active/);
   if(outcome==='revoke')authorized=false;else response.end();
  }
  await work;assert.equal(signal?.aborted,true);assert.equal(closed,1);assert.equal(manager.activeCount(),0);assert.equal(produced,1);
  if(outcome==='failure')assert.equal(response.frames.at(-1)?.[0],3);
  await assert.rejects(manager.stream(new Response() as any,'device',1,'op','exact',()=>true),/already attempted/);
 }finally{manager.close();state.close();rmSync(dir,{recursive:true,force:true});}
});
