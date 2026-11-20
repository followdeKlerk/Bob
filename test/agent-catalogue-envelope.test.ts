import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {createModels} from '@earendil-works/pi-ai/models';
import {fauxProvider,fauxAssistantMessage} from '@earendil-works/pi-ai/providers/faux';
import {LiveDoc,ProviderDoc,type Tx,type ConversationId,type TaskId} from '@earendil-works/pi-durable';
import {OwnerInputReceipts} from '../src/owner-input-proof.js';
import {State,hash} from '../src/state.js';
import {createCatalogueHandoffFence} from '../src/agent-catalogue-fence.js';

test('sealed results only hydrate for matching canonical result and provider session',async()=>{
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-envelope-'))),device=state.pair(state.invite().token,'owner'),fence=createCatalogueHandoffFence(state);
 const pairing=hash(String(state.db.prepare('SELECT hash FROM devices WHERE id=?').get(device.deviceId)!.hash));
 const tx={doc:async(token:unknown)=>token===LiveDoc?{run:{inputs:[1]}}:token===ProviderDoc?{sessionId:'session-A'}:token===OwnerInputReceipts?{items:[{submissionId:1,deviceId:device.deviceId,pairing}]}:undefined} as unknown as Tx;
 const envelope=await fence.seal(tx,1 as ConversationId,2 as TaskId,'call-A',[{id:'id',name:'SECRET_NAME',purpose:'SECRET_PURPOSE'}]);
 assert.doesNotMatch(envelope,/SECRET_NAME|SECRET_PURPOSE|session-A/);
 const faux=fauxProvider({tokensPerSecond:100000}),models=createModels();models.setProvider(fence.wrap(faux.provider));
 async function request(content:string,role:'toolResult'|'user',session='session-A',call='call-A',name='agent_catalogue',grant=true){
  let seen='';faux.setResponses([context=>{seen=JSON.stringify(context.messages);return fauxAssistantMessage('ok');}]);
  const message=role==='user'?{role:'user' as const,content,timestamp:Date.now()}:{role:'toolResult' as const,toolCallId:call,toolName:name,content:[{type:'text' as const,text:content}],isError:false,timestamp:Date.now()};
  if(grant)fence.authorize([message],session,[{deviceId:device.deviceId,pairing}]);
  await models.streamSimple(faux.getModel(),{messages:[message]},{sessionId:session}).result();return seen;
 }
 try{
  assert.match(await request(envelope,'toolResult'),/SECRET_NAME/);
  assert.doesNotMatch(await request(envelope,'toolResult','session-A','call-A','agent_catalogue',false),/SECRET_NAME/);
  assert.doesNotMatch(await request(envelope,'toolResult','session-B'),/SECRET_NAME/);
  assert.doesNotMatch(await request(envelope,'toolResult','session-A','call-B'),/SECRET_NAME/);
  assert.doesNotMatch(await request(envelope,'toolResult','session-A','call-A','other'),/SECRET_NAME/);
  assert.doesNotMatch(await request(envelope,'user'),/SECRET_NAME/);
  assert.doesNotMatch(await request(envelope.slice(0,-2)+'AA','toolResult'),/SECRET_NAME/);
  assert.doesNotMatch(await request('bob.catalogue.sealed.v1.fake.fake.fake','toolResult'),/SECRET_NAME/);
  const fresh=createCatalogueHandoffFence(state),other=createModels();other.setProvider(fresh.wrap(faux.provider));let old='';faux.setResponses([context=>{old=JSON.stringify(context.messages);return fauxAssistantMessage('ok');}]);
  await other.streamSimple(faux.getModel(),{messages:[{role:'toolResult',toolCallId:'call-A',toolName:'agent_catalogue',content:[{type:'text',text:envelope}],isError:false,timestamp:Date.now()}]},{sessionId:'session-A'}).result();
  assert.doesNotMatch(old,/SECRET_NAME/);
 }finally{state.close();}
});
