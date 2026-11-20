import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {createModels} from '@earendil-works/pi-ai/models';
import {fauxAssistantMessage,fauxProvider} from '@earendil-works/pi-ai/providers/faux';
import {State,hash} from '../src/state.js';
import {createCatalogueHandoffFence} from '../src/agent-catalogue-fence.js';

for(const method of ['stream','streamSimple'] as const)for(const order of ['revoke','change-pairing','handoff'] as const)test(`${method} checks pairing after async auth: ${order}`,async()=>{
 const state=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-catalogue-handoff-')));
 const device=state.pair(state.invite().token,'owner');
 const pairing=hash(String(state.db.prepare('SELECT hash FROM devices WHERE id=?').get(device.deviceId)!.hash));
 const entered=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
 const faux=fauxProvider({tokensPerSecond:100000}),fence=createCatalogueHandoffFence(),models=createModels();
 const provider={...faux.provider,auth:{apiKey:{name:'delayed',resolve:async()=>{entered.resolve();await release.promise;return {auth:{}};}}}};
 let handed=0;
 const wrapped=fence.wrap({...provider,stream(...args){handed++;return provider.stream(...args);},streamSimple(...args){handed++;return provider.streamSimple(...args);}});
 models.setProvider(wrapped);faux.setResponses([fauxAssistantMessage('ok')]);
 const controller=new AbortController();
 fence.bind(controller.signal,()=>{
  const row=state.db.prepare('SELECT hash FROM devices WHERE id=? AND revoked=0').get(device.deviceId);
  if(!row||hash(String(row.hash))!==pairing)throw Error('Catalogue owner authority not proven');
 });
 try{
  const result=models[method](faux.getModel(),{messages:[{role:'user',content:'CATALOGUE_BYTES',timestamp:Date.now()}]},{signal:controller.signal}).result();
  await entered.promise;
  if(order==='revoke')state.revoke(device.deviceId);
  if(order==='change-pairing')state.db.prepare('UPDATE devices SET hash=? WHERE id=?').run('different',device.deviceId);
  release.resolve();
  const answer=await result;
  if(order!=='handoff'){assert.equal(handed,0);assert.match(answer.errorMessage??'',/not proven/);}
  else{assert.equal(handed,1);assert.equal(answer.stopReason,'stop');state.revoke(device.deviceId);}
 }finally{release.resolve();state.close();}
});

test('unbound ordinary request is not blocked',async()=>{
 const fence=createCatalogueHandoffFence(),models=createModels(),faux=fauxProvider({tokensPerSecond:100000});
 models.setProvider(fence.wrap(faux.provider));faux.setResponses([fauxAssistantMessage('ok')]);
 const result=await models.streamSimple(faux.getModel(),{messages:[{role:'user',content:'ordinary',timestamp:Date.now()}]},{signal:new AbortController().signal}).result();
 assert.equal(result.stopReason,'stop');
});
