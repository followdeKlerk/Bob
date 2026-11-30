import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {once} from 'node:events';
import {AgyAcp} from '../src/agy-acp.js';
const temp=()=>mkdtempSync(join(process.env.TMPDIR!,'bob-acp-'));
const running=(pid:number)=>{try{return !readFileSync(`/proc/${pid}/stat`,'utf8').split(') ')[1].startsWith('Z');}catch{return false;}};
async function waitGone(pid:number){for(let i=0;i<150;i++){if(!running(pid))return;await new Promise(r=>setTimeout(r,20));}assert.fail('Owned fixture process survived: '+pid);}
test('bidirectional numeric ID collision is routed to permission handler, not client RPC',{timeout:8000},async()=>{
 let received:any,client!:AgyAcp;
 const script=`let buffer='';process.stdin.on('data',d=>{buffer+=d;while(buffer.includes('\\n')){const p=buffer.indexOf('\\n'),m=JSON.parse(buffer.slice(0,p));buffer=buffer.slice(p+1);if(m.method)process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,method:'session/request_permission',params:{synthetic:true}})+'\\n');else process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{ok:true}})+'\\n');}});`;
 client=new AgyAcp(temp(),m=>{received=m;client.reply(m.id!,{outcome:{outcome:'cancelled'}});},()=>{},process.execPath,['-e',script]);
 try{assert.deepEqual(await client.rpc('fixture',{}),{ok:true});assert.equal(received.method,'session/request_permission');assert.equal(typeof received.id,'number');}finally{await client.close();await client.close();}
});
test('oversized partial frames fail closed and reject pending RPCs',{timeout:8000},async()=>{
 let death:Error|undefined;const client=new AgyAcp(temp(),()=>{},e=>{death=e;},process.execPath,['-e',`process.stdout.write('x'.repeat(140000));setInterval(()=>{},1000);`]);
 try{await assert.rejects(client.rpc('fixture',{}),/protocol\/output/);assert.ok(death);}finally{await client.close();}
});
test('abrupt backend death closes supervisor stdin and terminates AGY group',{timeout:10000},async()=>{
 const cwd=temp(),module=new URL('../src/agy-acp.ts',import.meta.url).href,fixture=new URL('./fixtures/managed-agy-agent.mjs',import.meta.url).pathname;
 const code=`import {AgyAcp} from ${JSON.stringify(module)};const c=new AgyAcp(${JSON.stringify(cwd)},()=>{},()=>{},process.execPath,[${JSON.stringify(fixture)}]);await c.rpc('initialize',{});console.log(JSON.stringify({group:c.process.pid}));setInterval(()=>{},1000);`;
 const backend=spawn(process.execPath,['--import','tsx','--input-type=module','-e',code],{cwd:process.cwd(),stdio:['ignore','pipe','pipe']});let group:number|undefined;
 try{
  const data=await Promise.race([once(backend.stdout!,'data'),new Promise<never>((_,reject)=>setTimeout(()=>reject(Error('Fixture backend did not start')),5000).unref())]);
  group=JSON.parse(String(data[0])).group;const agent=Number(readFileSync(join(cwd,'agent.pid'),'utf8'));assert.ok(running(agent));
  backend.kill('SIGKILL');await once(backend,'exit');await waitGone(agent);await waitGone(group!);
 }finally{backend.kill('SIGKILL');if(group&&running(group))try{process.kill(-group,'SIGKILL');}catch{}}
});

for(const response of [{id:1},{id:1,result:{},error:{code:-1,message:'error'}},{id:1,error:null},{id:1,error:{}},{id:999,result:{}},{id:1,method:'unexpected',result:{}}])test(`malformed/unknown response fails closed: ${JSON.stringify(response)}`,{timeout:8000},async()=>{
 const script=`process.stdin.once('data',()=>process.stdout.write(JSON.stringify(${JSON.stringify({jsonrpc:'2.0',...response})})+'\\n'));setInterval(()=>{},1000);`;
 const client=new AgyAcp(temp(),()=>{},()=>{},process.execPath,['-e',script]);try{await assert.rejects(client.rpc('fixture',{}),/protocol\/output/);}finally{await client.close();}
});
