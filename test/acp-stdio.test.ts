import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,utimesSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {AcpStdio} from '../src/acp-stdio.js';
import {hasRecentAgySubagentActivity} from '../src/acp-session-driver.js';
const temp=()=>mkdtempSync(join(process.env.TMPDIR!,'bob-acp-'));
const running=(pid:number)=>{try{return !readFileSync(`/proc/${pid}/stat`,'utf8').split(') ')[1].startsWith('Z');}catch{return false;}};
async function waitGone(pid:number){for(let i=0;i<150;i++){if(!running(pid))return;await new Promise(r=>setTimeout(r,20));}assert.fail('Owned fixture process survived: '+pid);}
test('bidirectional numeric ID collision is routed to permission handler, not client RPC',{timeout:8000},async()=>{
 let received:any,client!:AcpStdio;
 const script=`let buffer='';process.stdin.on('data',d=>{buffer+=d;while(buffer.includes('\\n')){const p=buffer.indexOf('\\n'),m=JSON.parse(buffer.slice(0,p));buffer=buffer.slice(p+1);if(m.method)process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,method:'session/request_permission',params:{synthetic:true}})+'\\n');else process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{ok:true}})+'\\n');}});`;
 client=new AcpStdio(temp(),m=>{received=m;client.reply(m.id!,{outcome:{outcome:'cancelled'}});},()=>{},process.execPath,['-e',script]);
 try{assert.deepEqual(await client.rpc('fixture',{}),{ok:true});assert.equal(received.method,'session/request_permission');assert.equal(typeof received.id,'number');}finally{await client.close();await client.close();}
});
test('oversized partial frames fail closed and reject pending RPCs',{timeout:8000},async()=>{
 let death:Error|undefined;const client=new AcpStdio(temp(),()=>{},e=>{death=e;},process.execPath,['-e',`process.stdout.write('x'.repeat(8*1024*1024+1));setInterval(()=>{},1000);`]);
 try{await assert.rejects(client.rpc('fixture',{}),/protocol\/output/);assert.match(death!.message,/8 MiB/);}finally{await client.close();}
});
test('abrupt backend death closes supervisor stdin and terminates the ACP process group',{timeout:10000},async()=>{
 const cwd=temp(),module=new URL('../src/acp-stdio.ts',import.meta.url).href,fixture=new URL('./fixtures/managed-agy-agent.mjs',import.meta.url).pathname;
 const code=`import {AcpStdio} from ${JSON.stringify(module)};const c=new AcpStdio(${JSON.stringify(cwd)},()=>{},()=>{},process.execPath,[${JSON.stringify(fixture)}]);await c.rpc('initialize',{});console.log(JSON.stringify({group:c.process.pid}));setInterval(()=>{},1000);`;
 const backend=spawn(process.execPath,['--import','tsx','--input-type=module','-e',code],{cwd:process.cwd(),stdio:['ignore','pipe','pipe']});let group:number|undefined;
 try{
  const data=await Promise.race([once(backend.stdout!,'data'),new Promise<never>((_,reject)=>setTimeout(()=>reject(Error('Fixture backend did not start')),5000).unref())]);
  group=JSON.parse(String(data[0])).group;const agent=Number(readFileSync(join(cwd,'agent.pid'),'utf8'));assert.ok(running(agent));
  backend.kill('SIGKILL');await once(backend,'exit');await waitGone(agent);await waitGone(group!);
 }finally{backend.kill('SIGKILL');if(group&&running(group))try{process.kill(-group,'SIGKILL');}catch{}}
});

for(const response of [{id:1},{id:1,result:{},error:{code:-1,message:'error'}},{id:1,error:null},{id:1,error:{}},{id:999,result:{}},{id:1,method:'unexpected',result:{}}])test(`malformed/unknown response fails closed: ${JSON.stringify(response)}`,{timeout:8000},async()=>{
 const script=`process.stdin.once('data',()=>process.stdout.write(JSON.stringify(${JSON.stringify({jsonrpc:'2.0',...response})})+'\\n'));setInterval(()=>{},1000);`;
 const client=new AcpStdio(temp(),()=>{},()=>{},process.execPath,['-e',script]);try{await assert.rejects(client.rpc('fixture',{}),/protocol\/output/);}finally{await client.close();}
});

test('large split tool progress is reduced to metadata and following RPC survives',{timeout:8000},async()=>{
 const script=`process.stdin.once('data',()=>{const line=JSON.stringify({jsonrpc:'2.0',method:'session/update',params:{sessionId:'s',update:{sessionUpdate:'tool_call_update',rawOutput:'🟢'.repeat(200000)}}});const bytes=Buffer.from(line);process.stdout.write(bytes.subarray(0,131071));process.stdout.write(bytes.subarray(131071));process.stdout.write('\\n{"jsonrpc":"2.0","id":1,"result":true}\\n');});setInterval(()=>{},1000);`;
 const seen:unknown[]=[];const client=new AcpStdio(temp(),m=>seen.push(m.params),()=>{},process.execPath,['-e',script]);
 try{assert.equal(await client.rpc('fixture',{}),true);assert.deepEqual(seen,[{sessionId:'s',update:{sessionUpdate:'tool_call_update'}}]);}finally{await client.close();}
});
for(const method of ['session/request_permission','session/update'])test('large control messages fail closed: '+method,{timeout:8000},async()=>{
 const script=`process.stdin.once('data',()=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',method:'${method}',params:{sessionId:'s',update:{sessionUpdate:'config_option_update',data:'x'.repeat(140000)}}})+'\\n'));setInterval(()=>{},1000);`;
 let delivered=false;const client=new AcpStdio(temp(),()=>{delivered=true;},()=>{},process.execPath,['-e',script]);
 try{await assert.rejects(client.rpc('fixture',{}),/control frame exceeds 128 KiB/);assert.equal(delivered,false);}finally{await client.close();}
});

test('large outbound image prompts cross stdio without relaxing the text or control limit',async()=>{
 const script=`require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result:m.params.prompt[1].data.length}));});`;
 const c=new AcpStdio(temp(),()=>{},()=>{},process.execPath,['-e',script]);
 try{
  const image={type:'image',mimeType:'image/jpeg',data:Buffer.alloc(200000).toString('base64')};
  const prompt=[{type:'text',text:'hello'},image];
  assert.equal(await c.rpc('session/prompt',{sessionId:'s',prompt}),image.data.length);
  await assert.rejects(c.rpc('initialize',{prompt}),/frame limit/);
  await assert.rejects(c.rpc('session/prompt',{prompt:[{type:'text',text:'x'.repeat(140000)},image]}),/frame limit/);
 }finally{await c.close();}
});

test('late response to timed-out RPC is ignored without killing the live process',{timeout:8000},async()=>{
 const script=`require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.method==='slow'){setTimeout(()=>console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{late:true}})),120);}else{console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{ok:true}}));}});`;
 let death:Error|undefined;
 const c=new AcpStdio(temp(),()=>{},e=>{death=e;},process.execPath,['-e',script]);
 try{
  await assert.rejects(c.rpc('slow',{},40),/timed out/);
  await new Promise(r=>setTimeout(r,200));
  assert.equal(death,undefined);
  assert.deepEqual(await c.rpc('fast',{},2000),{ok:true});
 }finally{await c.close();}
});

test('oversized tool_call_update preserves bounded metadata while stripping raw payload',{timeout:8000},async()=>{
 const script=`process.stdin.once('data',()=>{const line=JSON.stringify({jsonrpc:'2.0',method:'session/update',params:{sessionId:'s',update:{sessionUpdate:'tool_call_update',toolCallId:'call-1',title:'Read large file',name:'read_file',status:'completed',rawOutput:'x'.repeat(200000)}}});process.stdout.write(line+'\\n{"jsonrpc":"2.0","id":1,"result":true}\\n');});setInterval(()=>{},1000);`;
 const seen:unknown[]=[];
 const c=new AcpStdio(temp(),m=>seen.push(m.params),()=>{},process.execPath,['-e',script]);
 try{
  assert.equal(await c.rpc('fixture',{}),true);
  assert.deepEqual(seen,[{sessionId:'s',update:{sessionUpdate:'tool_call_update',toolCallId:'call-1',title:'Read large file',name:'read_file',status:'completed'}}]);
 }finally{await c.close();}
});

test('RPC error responses surface code and message and process exit includes stderr tail',{timeout:15000},async()=>{
 const errScript=`require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,error:{code:-32001,message:'Quota exceeded'}}));});`;
 const c1=new AcpStdio(temp(),()=>{},()=>{},process.execPath,['-e',errScript]);
 try{
  await assert.rejects(c1.rpc('fixture',{},10000),/ACP RPC failed \(-32001\): Quota exceeded/);
 }finally{await c1.close();}

 let death:Error|undefined;
 const crashScript=`process.stderr.write('fatal: auth expired\\n',()=>process.exit(1));`;
 const c2=new AcpStdio(temp(),()=>{},e=>{death=e;},process.execPath,['-e',crashScript]);
 try{
  await assert.rejects(c2.rpc('fixture',{},10000),/fatal: auth expired/);
  assert.match(death?.message??'',/fatal: auth expired/);
 }finally{await c2.close();}
});

test('idle timeout resets on live session/update activity and fires on silence',{timeout:8000},async()=>{
 // Total stream is longer than one idle window, so completion proves a reset. Warm up the child
 // process first so Node cold-start latency under full-suite CPU load cannot trip the 250ms idle timer.
 const script=`require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.method==='ready'){console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{ok:true}}));return;}if(m.method==='active'){let n=0;const iv=setInterval(()=>{console.log(JSON.stringify({jsonrpc:'2.0',method:'session/update',params:{sessionId:'s',update:{sessionUpdate:'agent_thought_chunk',content:{type:'text',text:'step'}}}}));if(++n===8){clearInterval(iv);console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{stopReason:'end_turn'}}));}},40);}});`;
 const c=new AcpStdio(temp(),()=>{},()=>{},process.execPath,['-e',script]);
 try{
  assert.deepEqual(await c.rpc('ready',{},4000),{ok:true});
  assert.deepEqual(await c.rpc('active',{},2000,undefined,{idleTimeoutMs:250}),{stopReason:'end_turn'});
  await assert.rejects(c.rpc('silent',{},2000,undefined,{idleTimeoutMs:80}),/idle timeout/);
 }finally{await c.close();}
});

test('idle timeout defers while isActive reports live background work and fails once inactive',{timeout:8000},async()=>{
 const script=`require('node:readline').createInterface({input:process.stdin}).on('line',line=>{const m=JSON.parse(line);if(m.method==='ready'){console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{ok:true}}));return;}if(m.method==='subagent'){setTimeout(()=>console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{stopReason:'end_turn'}})),240);}});`;
 const c=new AcpStdio(temp(),()=>{},()=>{},process.execPath,['-e',script]);
 try{
  assert.deepEqual(await c.rpc('ready',{},4000),{ok:true});
  let checks=0;
  assert.deepEqual(await c.rpc('subagent',{},2000,undefined,{idleTimeoutMs:80,isActive:()=>{checks++;return true;}}),{stopReason:'end_turn'});
  assert.ok(checks>=2,'expected idle timer to check isActive and re-arm');
  await assert.rejects(c.rpc('hung',{},2000,undefined,{idleTimeoutMs:80,isActive:()=>false}),/idle timeout/);
 }finally{await c.close();}
});

test('hasRecentAgySubagentActivity detects live subagent transcripts and rejects stale ones',async()=>{
 const root=temp();
 const now=Date.now();
 const parentDir=join(root,'parent-session','.system_generated','logs');
 const subDir=join(root,'subagent-1','.system_generated','logs');
 mkdirSync(parentDir,{recursive:true});
 mkdirSync(subDir,{recursive:true});
 const parentFile=join(parentDir,'transcript.jsonl');
 const subFile=join(subDir,'transcript.jsonl');
 writeFileSync(subFile,'{"step_index":1}\n');
 writeFileSync(parentFile,JSON.stringify({logAbsoluteUri:pathToFileURL(subFile).href})+'\n');
 const stale=new Date(now-600_000);
 const fresh=new Date(now-15_000);
 utimesSync(parentFile,stale,stale);
 utimesSync(subFile,fresh,fresh);
 assert.equal(await hasRecentAgySubagentActivity('parent-session',300_000,root,now),true);
 utimesSync(subFile,stale,stale);
 assert.equal(await hasRecentAgySubagentActivity('parent-session',300_000,root,now),false);
 assert.equal(await hasRecentAgySubagentActivity('../escape',300_000,root,now),false);
});
