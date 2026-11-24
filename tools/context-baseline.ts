#!/usr/bin/env -S node --import tsx
/** Offline serialized first-request probe. Never point this at an existing State. */
import {createServer} from 'node:http';
import {mkdtempSync, rmSync, readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {tmpdir, hostname} from 'node:os';
import {join, resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createModels, createProvider} from '@earendil-works/pi-ai/models';
import {openAICompletionsApi} from '@earendil-works/pi-ai/api/openai-completions.lazy';
import {State} from '../src/state.js';
import {openRuntime, ctx} from '../src/runtime.js';

export const measure = (text:string) => ({bytes:Buffer.byteLength(text,'utf8'),
  // Not a tokenizer: report both deliberately crude heuristics, never provider usage.
  estimatedTokensUtf8BytesDiv4:Math.ceil(Buffer.byteLength(text,'utf8')/4),
  estimatedTokensCharactersDiv4:Math.ceil([...text].length/4)});
const sha256 = (text:string) => createHash('sha256').update(text).digest('hex');

/** Partition complete rendered content, retaining wrappers and inter-section whitespace. */
export function sections(text:string){
  const rows:{name:string;text:string}[]=[];
  const pattern=/<([a-zA-Z][\w-]*)>([\s\S]*?)<\/\1>/g;
  let cursor=0;
  for(const match of text.matchAll(pattern)){
    if(match.index!>cursor)rows.push({name:'unwrapped',text:text.slice(cursor,match.index)});
    rows.push({name:match[1],text:match[0]});cursor=match.index!+match[0].length;
  }
  if(cursor<text.length)rows.push({name:'unwrapped',text:text.slice(cursor)});
  return rows;
}

export async function captureBaseline(){
  const directory=mkdtempSync(join(tmpdir(),'bob-context-baseline-'));
  const captured:string[]=[];
  const stub=createServer((request,response)=>{
    const chunks:Buffer[]=[];
    request.on('data',chunk=>chunks.push(Buffer.from(chunk)));
    request.on('end',()=>{
      if(request.method!=='POST'||request.url!=='/v1/chat/completions'){
        response.writeHead(400);response.end('Unexpected synthetic request');return;
      }
      captured.push(Buffer.concat(chunks).toString('utf8'));
      response.writeHead(200,{'content-type':'text/event-stream'});
      const chunk={id:'synthetic',object:'chat.completion.chunk',created:1,model:'context-baseline',
        choices:[{index:0,delta:{role:'assistant',content:'SYNTHETIC_OK'},finish_reason:null}]};
      response.write('data: '+JSON.stringify(chunk)+'\n\n');
      const stop={...chunk,choices:[{index:0,delta:{},finish_reason:'stop'}]};
      response.end('data: '+JSON.stringify(stop)+'\n\ndata: [DONE]\n\n');
    });
  });
  let state:State|undefined;
  let runtime:Awaited<ReturnType<typeof openRuntime>>|undefined;
  const originalFetch=globalThis.fetch;
  try{
    await new Promise<void>(done=>stub.listen(0,'127.0.0.1',done));
    const baseUrl=`http://127.0.0.1:${(stub.address() as {port:number}).port}/v1`;
    // Fail closed on fetch attempts outside this exact inert transport; no real catalog/provider.
    globalThis.fetch=((input:any,init:any)=>{
      const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;
      if(url!==baseUrl+'/chat/completions')throw Error('Offline baseline blocked unexpected fetch');
      return originalFetch(input,init);
    }) as typeof fetch;
    state=new State(directory);
    state.set('cwd',directory);
    const models=createModels();
    models.setProvider(createProvider({id:'context-baseline',name:'Synthetic inert transport',baseUrl,
      models:[{id:'context-baseline',name:'Synthetic',provider:'context-baseline',api:'openai-completions',baseUrl,
        reasoning:false,input:['text'],contextWindow:200000,maxTokens:128,
        cost:{input:0,output:0,cacheRead:0,cacheWrite:0},
        compat:{supportsStore:false,supportsDeveloperRole:false,supportsReasoningEffort:false}}],
      auth:{apiKey:{name:'Synthetic only',async check(){return {type:'api_key'};},async resolve(){return {auth:{apiKey:'synthetic-not-a-secret'}};}}},
      api:openAICompletionsApi()}));
    runtime=await openRuntime(state,models);
    const chat=await runtime.harness.createConversation({ownership:{kind:'ownerless'},
      agent:{model:{provider:'context-baseline',modelId:'context-baseline'}}},ctx);
    await chat.submit({type:'input',content:'Hello. Reply SYNTHETIC_OK without using tools.'},ctx);
    await chat.waitForIdle(ctx);
    if(captured.length!==1)throw Error(`Expected one serialized request, captured ${captured.length}`);
    const raw=captured[0];
    // Normalize only the exact fresh-state local peer record in its rendered section.
    // A hostname such as "read" must never rewrite schemas, policies or other text.
    const capturedRequest=JSON.parse(raw);
    const localPeer={id:state.id,name:hostname(),local:true,allConversations:true,enabled:true};
    const expectedPeers='Available machines: '+JSON.stringify([localPeer])+'.';
    const syntheticPeers='Available machines: '+JSON.stringify([{...localPeer,name:'synthetic-host'}])+'.';
    let peerReplacements=0;
    for(const message of capturedRequest.messages){
      if(!['system','developer'].includes(message.role)||typeof message.content!=='string')continue;
      message.content=message.content.replace(/<bob-peer-authority>[\s\S]*?<\/bob-peer-authority>/g,(section:string)=>{
        if(section.split(expectedPeers).length!==2)throw Error('Unexpected synthetic local-peer prompt shape');
        peerReplacements++;
        return section.replace(expectedPeers,syntheticPeers);
      });
    }
    // Fail closed rather than saving an unrecognized prompt containing a host identity.
    if(peerReplacements!==1)throw Error('Expected exactly one synthetic local-peer prompt');
    const replacements:[string,string][]=[[directory,'/synthetic/context-baseline'],[state.id,'00000000-0000-4000-8000-000000000001']];
    let normalized=JSON.stringify(capturedRequest);
    for(const [from,to] of replacements)normalized=normalized.split(from).join(to);
    const request=JSON.parse(normalized);
    const systemMessages=request.messages.filter((m:any)=>m.role==='system'||m.role==='developer');
    const systemSections=systemMessages.flatMap((message:any,index:number)=>{
      if(typeof message.content!=='string')throw Error('Unsupported non-text system message');
      return sections(message.content).map((section,part)=>({message:index,part,name:section.name,...measure(section.text),sha256:sha256(section.text)}));
    });
    const tools=(request.tools??[]).map((tool:any)=>({name:tool.function?.name??tool.name,type:tool.type,...measure(JSON.stringify(tool)),sha256:sha256(JSON.stringify(tool))}));
    const codemodeText=systemMessages.flatMap((m:any)=>sections(m.content)).find((s:{name:string})=>s.name==='codemode')?.text??'';
    const codemodeDeclarations=[...codemodeText.matchAll(/^### `([^`]+)`\n[\s\S]*?(?=^### `|(?![\s\S]))/gm)]
      .map(match=>({name:match[1],...measure(match[0])}));
    const withoutTools={...request};delete withoutTools.tools;
    const noMessages={...withoutTools};delete noMessages.messages;
    const systemText=systemMessages.map((m:any)=>m.content).join('');
    const report={formatVersion:1,scenario:'fresh-default-ownerless-first-request',
      transport:'Real Pi AI OpenAI-completions serialization -> loopback inert SSE HTTP server; no inference',
      tokenizer:{kind:'heuristics-only',realTokenizer:false,warning:'Not model token counts or billed usage. No tokenizer dependency added; bytes are authoritative. Neither heuristic includes model chat/template overhead.'},
      normalization:'Raw wire body captured in memory; parsed JSON preserves field order. Hostname replaced only in the exact fresh-state local-peer record inside bob-peer-authority (unexpected shape fails closed); fixture state directory and generated backend ID replaced in saved request. No other rewriting.',
      configuration:{model:'context-baseline/context-baseline',modules:Object.keys(runtime.modules),
        personalResources:'none; fresh disposable State, bundled default soul, empty library, no owner soul/skills/notes/history or optional integrations',
        durable:JSON.parse(readFileSync(new URL('../node_modules/@earendil-works/pi-durable/package.json',import.meta.url),'utf8')).version},
      provenance:{node:process.version,files:Object.fromEntries([
        'src/runtime.ts','src/codemode.ts','src/modules.ts','package-lock.json','packages/resources/soul.default.md',
        ...Object.keys(runtime.modules).map(name=>`packages/${name}/dist/index.js`),
      ].map(path=>[path,sha256(readFileSync(new URL('../'+path,import.meta.url),'utf8'))]))},
      requestCount:captured.length,rawWire:measure(raw),normalizedWire:{...measure(normalized),sha256:sha256(normalized)},
      components:{systemText:measure(systemText),systemMessagesJson:measure(JSON.stringify(systemMessages)),
        toolsArrayJson:measure(JSON.stringify(request.tools??[])),messagesArrayJson:measure(JSON.stringify(request.messages)),
        otherRequestFieldsJson:measure(JSON.stringify(noMessages)),
        toolsFieldWireDeltaBytes:Buffer.byteLength(normalized)-Buffer.byteLength(JSON.stringify(withoutTools))},
      systemSections,codemodeDeclarations,tools:tools.sort((a:any,b:any)=>b.bytes-a.bytes),
      limits:['OpenAI-completions synthetic model only; other adapters may render differently.',
        'Ownerless native harness input, not an authenticated mobile owner/delegation envelope.',
        'Optional memory, MCP, custom modules and owner resources are deliberately absent.',
        'Tool removal delta is an accounting counterfactual, not a functional deferred-tool implementation or latency/quality result.',
        'Workspace packages resolve through their installed dist exports; record/rebuild them before comparing source revisions.']};
    return {request:normalized,report};
  } finally {
    try{await runtime?.close();}finally{
      state?.close();globalThis.fetch=originalFetch;
      await new Promise<void>((done,reject)=>stub.close(error=>error?reject(error):done()));
      rmSync(directory,{recursive:true,force:true});
    }
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const output=process.argv[2];
  if(!output)throw Error('Usage: node --import tsx tools/context-baseline.ts OUTPUT_DIRECTORY');
  const result=await captureBaseline();
  mkdirSync(output,{recursive:true});
  writeFileSync(join(output,'request.json'),result.request+'\n');
  writeFileSync(join(output,'report.json'),JSON.stringify(result.report,null,2)+'\n');
  console.log(JSON.stringify(result.report,null,2));
}
