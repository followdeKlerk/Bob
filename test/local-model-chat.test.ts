import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {State} from '../src/state.js';
import {openRuntime,ctx} from '../src/runtime.js';
import {serve} from '../src/server.js';

test('normal model picker and chat API can send to configured local model',{timeout:30000},async()=>{
 const stub=createServer((req,res)=>{req.resume();req.on('end',()=>{res.writeHead(200,{'content-type':'text/event-stream'});res.write('data: '+JSON.stringify({id:'test',object:'chat.completion.chunk',created:1,model:'test-model',choices:[{index:0,delta:{role:'assistant',content:'MODEL-ANSWER'},finish_reason:null}]})+'\n\n');res.end('data: '+JSON.stringify({id:'test',object:'chat.completion.chunk',created:1,model:'test-model',choices:[{index:0,delta:{},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n');});});
 await new Promise<void>(resolve=>stub.listen(0,'127.0.0.1',resolve));const dir=mkdtempSync(join(process.env.TMPDIR!,'bob-local-chat-'));const port=(stub.address() as {port:number}).port;
 writeFileSync(join(dir,'local-models.json'),JSON.stringify([{id:'test',name:'Test',model:'test-model',baseUrl:`http://127.0.0.1:${port}/v1`,contextWindow:32768,maxTokens:1024}]));const state=new State(dir);state.set('cwd',dir);let app:Awaited<ReturnType<typeof serve>>|undefined;
 try{
  const runtime=await openRuntime(state);app=await serve(state,{port:0,runtime});const device=state.pair(state.invite().token,'Fixture');const base=`http://127.0.0.1:${(app.server.address() as {port:number}).port}/v1`,headers={authorization:'Bearer '+device.credential,'x-bob-backend':state.id,'content-type':'application/json'};
  const req=(path:string,method='GET',data?:unknown)=>fetch(base+path,{method,headers,body:data===undefined?undefined:JSON.stringify(data)});
  const models=await(await req('/models')).json() as any[];assert.ok(models.some(m=>m.provider==='bob-local-test'&&m.modelId==='test-model'&&m.available));
  let response=await req('/chats','POST',{title:'Fixture',model:{provider:'bob-local-test',modelId:'test-model'}});assert.equal(response.status,201);const id=(await response.json() as {id:number}).id;
  response=await req(`/chats/${id}/messages`,'POST',{requestId:randomUUID(),text:'hello',mode:'followUp'});assert.equal(response.status,202);const chat=(await runtime.harness.conversation(id as any,ctx))!;
  let found=false;for(let i=0;i<100;i++){await new Promise(r=>setTimeout(r,100));const rows=(await chat.entries({order:'ascending'},100,undefined,ctx)).items;if(rows.some(row=>row.kind==='pi.assistant'&&JSON.stringify(row.model).includes('MODEL-ANSWER'))){found=true;break;}}assert.ok(found,'assistant answer persisted');
 }finally{if(app)await app.close();state.close();await new Promise<void>(resolve=>stub.close(()=>resolve()));rmSync(dir,{recursive:true,force:true});}
});
