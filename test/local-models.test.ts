import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {State} from '../src/state.js';
import {createBackendModels} from '../src/backend-models.js';
import {readLocalModels} from '../src/local-models.js';

const fixture=(port=12345)=>({id:'sample',name:'Sample local',model:'sample-model',baseUrl:`http://127.0.0.1:${port}/v1`,contextWindow:32768,maxTokens:1024});
test('local configuration rejects unsafe destinations and invalid metadata',()=>{
 const dir=mkdtempSync(join(process.env.TMPDIR!,'local-model-'));try{
  assert.deepEqual(readLocalModels(dir),[]);
  for(const patch of [{baseUrl:'http://10.1.1.1:9000/v1'},{baseUrl:'http://localhost:9000/v1'},{baseUrl:'http://127.0.0.1:9000/v1?x=1'},{baseUrl:'http://a:pw@127.0.0.1:9000/v1'},{id:'../bad'},{maxTokens:40000}]){
   writeFileSync(join(dir,'local-models.json'),JSON.stringify([{...fixture(),...patch}]));assert.throws(()=>readLocalModels(dir));
  }
  writeFileSync(join(dir,'local-models.json'),JSON.stringify([fixture(),fixture()]));assert.throws(()=>readLocalModels(dir));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('configured local model enters regular registry and streams through Pi adapter',async()=>{
 let completionsHandled=0;
 const server=createServer((req,res)=>{
  if(req.method!=='POST'||req.url!=='/v1/chat/completions'){res.writeHead(404);res.end();return;}
  let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{
   completionsHandled++;
   assert.equal(JSON.parse(body).model,'sample-model');res.writeHead(200,{'content-type':'text/event-stream'});
   res.write('data: '+JSON.stringify({id:'x',object:'chat.completion.chunk',created:1,model:'sample-model',choices:[{index:0,delta:{role:'assistant',content:'READY'},finish_reason:null}]})+'\n\n');
   res.end('data: '+JSON.stringify({id:'x',object:'chat.completion.chunk',created:1,model:'sample-model',choices:[{index:0,delta:{},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');
  });
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const port=(server.address() as {port:number}).port;
 const dir=mkdtempSync(join(process.env.TMPDIR!,'local-model-'));writeFileSync(join(dir,'local-models.json'),JSON.stringify([fixture(port)]));const state=new State(dir),models=createBackendModels(state);
 try{
  const model=models.getModel('bob-local-sample','sample-model');assert.ok(model);assert.ok((await models.getAvailable()).some(m=>m.provider===model.provider&&m.id===model.id));
  const result=await models.completeSimple(model,{messages:[{role:'user',content:'test',timestamp:Date.now()}]},{maxTokens:10});
  assert.equal(completionsHandled,1);
  assert.equal(result.stopReason,'stop',result.errorMessage);assert.ok(result.content.some(c=>c.type==='text'&&c.text==='READY'));
 }finally{await models.closeCatalog();state.close();await new Promise<void>(resolve=>server.close(()=>resolve()));rmSync(dir,{recursive:true,force:true});}
});
