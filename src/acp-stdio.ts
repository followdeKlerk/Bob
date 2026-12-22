import {spawn,type ChildProcess} from 'node:child_process';
import {once} from 'node:events';
import {agyEnvironment} from './agy-env.js';

export type RpcId=string|number;
export type AcpMessage={jsonrpc?:string;id?:RpcId;method?:string;params?:any;result?:any;error?:unknown};
// A separate process-group leader owns the ACP CLI. Backend death closes stdin, which
// terminates the group rather than leaving a permission-waiting agent orphaned.
// This is lifecycle supervision, NOT containment against deliberately escaping commands.
const supervisor=`
 const {spawn}=await import('node:child_process');
 const [command,...args]=JSON.parse(process.argv[1]);
 let stopping=false;
 const stop=()=>{if(stopping)return;stopping=true;
  try{process.kill(-process.pid,'SIGTERM');}catch{}
  setTimeout(()=>{try{process.kill(-process.pid,'SIGKILL');}catch{}},1500);
 };
 process.on('SIGTERM',stop);process.on('SIGINT',stop);
 const child=spawn(command,args,{stdio:['pipe','pipe','pipe']});
 child.on('error',stop);
 child.on('exit',()=>{setTimeout(stop,250).unref();});
 child.on('close',stop);
 child.stdin.on('error',stop);
 process.stdin.pipe(child.stdin);
 child.stdout.pipe(process.stdout,{end:false});
 child.stderr.pipe(process.stderr,{end:false});
 process.stdin.on('end',stop);process.stdin.on('error',stop);process.stdout.on('error',stop);process.stderr.on('error',stop);
`;
// Only opaque tool progress can use the larger envelope. Never truncate RPCs,
// permission requests, configuration, or text at a byte boundary.
const controlBytes=128*1024, progressBytes=8*1024*1024, maxBackpressureBytes=progressBytes+262144, stderrTailBytes=2048;
class FrameLimit extends Error {}
export type RpcOptions={idleTimeoutMs?:number;isActive?:()=>boolean|Promise<boolean>};
/** Shared stdio transport for AGY and OMP. Not an OS sandbox, and not an AGY-only client. */
export class AcpStdio {
 private process:ChildProcess;
 private pending=new Map<number,{resolve:(v:any)=>void;reject:(e:Error)=>void;timer:NodeJS.Timeout;idleTimer?:NodeJS.Timeout;idleTimeoutMs?:number;isActive?:()=>boolean|Promise<boolean>;settled?:(result?:any)=>void}>();
 private timedOut=new Set<number>();
 private sequence=0;private failed?:Error;private closing?:Promise<void>;
 private stderrTail='';
 constructor(cwd:string,receive:(message:AcpMessage)=>void,onDeath:(error:Error)=>void,command='agy',args=['acp','--disable-telemetry','--log-file','/dev/null']){
  this.process=spawn(process.execPath,['--input-type=module','-e',supervisor,JSON.stringify([command,...args])],{cwd,env:agyEnvironment(),stdio:['pipe','pipe','pipe'],detached:true});
  // Geometric growth avoids re-copying and re-scanning the entire partial line
  // for every pipe read. Release large allocations after each frame.
  let partial=Buffer.alloc(0),used=0;
  const fail=(error:Error)=>{if(this.failed)return;this.failed=error;partial=Buffer.alloc(0);for(const p of this.pending.values()){clearTimeout(p.timer);if(p.idleTimer)clearTimeout(p.idleTimer);p.reject(error);}this.pending.clear();onDeath(error);};
  this.process.stderr?.on('data',(chunk:Buffer)=>{
   if(this.failed)return;
   const next=this.stderrTail+chunk.toString('utf8');
   this.stderrTail=next.length>stderrTailBytes?next.slice(-stderrTailBytes):next;
  });
  this.process.on('error',()=>fail(new Error('ACP process could not start')));
  this.process.on('close',()=>{
   const tail=this.stderrTail.replace(/\s+/g,' ').trim().slice(-240);
   fail(new Error(tail?`ACP process exited (${tail}); effects may be unknown. No automatic replay.`:'ACP process exited; effects may be unknown. No automatic replay.'));
  });
  this.process.stdin!.on('error',()=>fail(new Error('ACP input disconnected')));
  this.process.stdout!.on('data',(chunk:Buffer)=>{
   if(this.failed)return;
   try{
    for(let start=0;start<chunk.length;){
     const end=chunk.indexOf(10,start),part=chunk.subarray(start,end<0?chunk.length:end);
     const size=used+part.length;
     if(size>progressBytes)throw new FrameLimit('incoming frame exceeds 8 MiB');
     if(size>partial.length){
      const next=Buffer.allocUnsafe(Math.min(progressBytes,Math.max(size,partial.length*2,4096)));
      partial.copy(next,0,0,used);partial=next;
     }
     part.copy(partial,used);used=size;
     if(end<0)break;
     start=end+1;
     if(!used)continue;
     const line=partial.subarray(0,used);used=0;
     if(partial.length>controlBytes)partial=Buffer.alloc(0);
     const m=JSON.parse(line.toString('utf8')) as AcpMessage;
     if(!m||typeof m!=='object'||Array.isArray(m)||m.jsonrpc!=='2.0'||(m.id!==undefined&&!(typeof m.id==='string'&&m.id.length<=128||typeof m.id==='number'&&Number.isSafeInteger(m.id))))throw Error('Invalid ACP protocol message');
     const hasResult=Object.hasOwn(m,'result'),hasError=Object.hasOwn(m,'error');
     if(line.length>controlBytes){
      const update=m.params?.update;
      const kind=update?.sessionUpdate;
      if(m.method!=='session/update'||m.id!==undefined||hasResult||hasError||typeof m.params?.sessionId!=='string'||(kind!=='tool_call'&&kind!=='tool_call_update'))throw new FrameLimit('control frame exceeds 128 KiB');
      // Pass bounded progress metadata without retaining raw tool results.
      const meta:Record<string,unknown>={sessionUpdate:kind};
      if(typeof update.toolCallId==='string'&&update.toolCallId.length<=256)meta.toolCallId=update.toolCallId;
      if(typeof update.title==='string'&&update.title.trim())meta.title=update.title.trim().slice(0,480);
      if(typeof update.name==='string'&&update.name.trim())meta.name=update.name.trim().slice(0,128);
      if(typeof update.status==='string'&&['pending','in_progress','completed','failed','cancelled'].includes(update.status))meta.status=update.status;
      this.touch();
      receive({jsonrpc:'2.0',method:m.method,params:{sessionId:m.params.sessionId,update:meta}});continue;
     }
     if(Object.hasOwn(m,'method')){
      if(typeof m.method!=='string'||!m.method||hasResult||hasError)throw Error('Invalid ACP request/notification');
      this.touch();
      receive(m);continue;
     }
     // Responses require exactly one outcome, including for unknown/late IDs.
     if(!Object.hasOwn(m,'id')||hasResult===hasError)throw Error('Invalid ACP response outcome');
     if(hasError){const error=m.error as {code?:unknown;message?:unknown}|null;if(!error||typeof error!=='object'||!Number.isSafeInteger(error.code)||typeof error.message!=='string')throw Error('Invalid ACP RPC error');}
     // Server request IDs never enter this client-response map.
     if(typeof m.id!=='number')throw Error('Unknown ACP response ID');
     const p=this.pending.get(m.id);
     if(!p){
      if(this.timedOut.delete(m.id))continue;
      throw Error('Unknown ACP response ID');
     }
     this.pending.delete(m.id);clearTimeout(p.timer);if(p.idleTimer)clearTimeout(p.idleTimer);p.settled?.(m.result);
     if(hasError){
      const err=m.error as {code:number;message:string};
      const detail=err.message.replace(/\s+/g,' ').trim().slice(0,240);
      p.reject(new Error(detail?`ACP RPC failed (${err.code}): ${detail}`:`ACP RPC failed (${err.code}); effects may be unknown`));
     }else{
      p.resolve(m.result);
     }
    }
   }catch(e){
    const reason=e instanceof FrameLimit?e.message:e instanceof SyntaxError?'malformed JSON':'invalid RPC envelope, response ID or handler failure';
    fail(new Error('ACP protocol/output failure: '+reason));void this.close();
   }
  });
 }
 /** Reset idle timeouts for in-flight RPCs when live progress or tool work is observed. */
 touch(){
  for(const [id,p] of this.pending){
   if(!p.idleTimeoutMs)continue;
   this.armIdle(id,p.idleTimeoutMs);
  }
 }
 private armIdle(id:number,ms:number){
  const p=this.pending.get(id);
  if(!p)return;
  if(p.idleTimer)clearTimeout(p.idleTimer);
  const timer=setTimeout(()=>this.considerIdle(id,timer),ms);
  p.idleTimer=timer;
 }
 /** Timers run before I/O. A stalled loop must not treat already-buffered CLI progress as silence. */
 private considerIdle(id:number,timer:NodeJS.Timeout){
  const p=this.pending.get(id);
  if(!p||p.idleTimer!==timer)return;
  setImmediate(()=>{
   void (async()=>{
    const current=this.pending.get(id);
    if(!current||current.idleTimer!==timer)return;
    if(current.isActive){
     let active=false;
     try{active=Boolean(await current.isActive());}catch{active=false;}
     const latest=this.pending.get(id);
     if(!latest||latest.idleTimer!==timer)return;
     if(active&&latest.idleTimeoutMs){
      this.armIdle(id,latest.idleTimeoutMs);
      return;
     }
    }
    this.timeoutRpc(id,'ACP RPC idle timeout; no activity received. Effects may be unknown. No automatic replay.');
   })();
  });
 }
 private timeoutRpc(id:number,message:string){
  const p=this.pending.get(id);
  if(!p)return;
  this.pending.delete(id);
  clearTimeout(p.timer);
  if(p.idleTimer)clearTimeout(p.idleTimer);
  this.timedOut.add(id);
  if(this.timedOut.size>1024){
   const oldest=this.timedOut.values().next().value;
   if(oldest!==undefined)this.timedOut.delete(oldest);
  }
  p.reject(new Error(message));
 }
 private send(message:AcpMessage){
  if(this.failed)throw this.failed;
  const data=JSON.stringify(message)+'\n';
  const size=Buffer.byteLength(data);
  if(size>controlBytes){
   // Only the image payloads may exceed the normal control budget, not text,
   // configuration, permission traffic or other fields sharing the frame.
   const blocks=message.params?.prompt;
   if(size>progressBytes||message.method!=='session/prompt'||!Array.isArray(blocks))throw Error('ACP outgoing frame limit exceeded');
   let control=size;
   for(const block of blocks){
    if(block?.type==='image'&&typeof block.data==='string'&&/^image\/(jpeg|png|gif)$/.test(block.mimeType)&&/^[A-Za-z0-9+/]+={0,2}$/.test(block.data))control-=block.data.length;
   }
   if(control>controlBytes)throw Error('ACP outgoing frame limit exceeded');
  }
  if((this.process.stdin!.writableLength??0)>maxBackpressureBytes)throw Error('ACP input backpressure limit exceeded');
  this.process.stdin!.write(data);
 }
 rpc(method:string,params:unknown,timeout=45000,settled?:(result?:any)=>void,options?:RpcOptions):Promise<any>{
  const id=++this.sequence;return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>this.timeoutRpc(id,'ACP RPC timed out; effects may be unknown. No automatic replay.'),timeout);
   const idleTimeoutMs=options?.idleTimeoutMs&&options.idleTimeoutMs<timeout?options.idleTimeoutMs:undefined;
   this.pending.set(id,{resolve,reject,timer,idleTimeoutMs,isActive:options?.isActive,settled});
   if(idleTimeoutMs)this.armIdle(id,idleTimeoutMs);
   try{this.send({jsonrpc:'2.0',id,method,params});}catch(e){const pending=this.pending.get(id);clearTimeout(timer);if(pending?.idleTimer)clearTimeout(pending.idleTimer);this.pending.delete(id);reject(e);}
  });
 }
 notify(method:string,params:unknown){this.send({jsonrpc:'2.0',method,params});}
 reply(id:RpcId,result:unknown){this.send({jsonrpc:'2.0',id,result});}
 unsupported(id:RpcId){this.send({jsonrpc:'2.0',id,error:{code:-32601,message:'Client capability unavailable'}});}
 close(){return this.closing??=(async()=>{
  const p=this.process;if(!p.pid)return;
  const kill=(signal:NodeJS.Signals)=>{try{process.kill(-p.pid!,signal);}catch(e){if((e as NodeJS.ErrnoException).code!=='ESRCH')throw e;}};
  // Terminate the isolated process group, including command descendants. Never other groups.
  const exited=once(p,'close').catch(()=>{});kill('SIGTERM');
  let timer:NodeJS.Timeout|undefined;await Promise.race([exited,new Promise<void>(r=>{timer=setTimeout(r,1500);})]);if(timer)clearTimeout(timer);
  kill('SIGKILL'); // Also reap descendants if the ACP leader already exited.
  if(p.exitCode===null&&p.signalCode===null){let t:NodeJS.Timeout|undefined;await Promise.race([exited,new Promise<void>(r=>{t=setTimeout(r,1500);})]);if(t)clearTimeout(t);}
 })();}
}

export function verifyConfig(result:any,id:string,value:string){
 const matches=Array.isArray(result?.configOptions)?result.configOptions.filter((o:any)=>o?.id===id):[];
 const option=matches[0];
 if(matches.length!==1||option?.currentValue!==value||!Array.isArray(option.options)||!option.options.some((o:any)=>o?.value===value))throw Error('AGY did not verify requested '+id);
}
export function offeredOptions(raw:unknown):{optionId:string;name:string;kind:string}[]{
 if(!Array.isArray(raw)||!raw.length||raw.length>12)throw Error('Invalid ACP permission choices');
 const seen=new Set<string>();return raw.map(o=>{if(!o||typeof o.optionId!=='string'||!o.optionId||o.optionId.length>128||seen.has(o.optionId)||typeof o.name!=='string'||o.name.length>240||!['allow_once','reject_once','allow_always','reject_always'].includes(o.kind))throw Error('Invalid ACP permission choice');seen.add(o.optionId);return {optionId:o.optionId,name:o.name,kind:o.kind};});
}

/** Only recognized ACP terminal results can finish a managed turn. */
export function verifyPromptResult(result:unknown):{stopReason:string}{
 if(!result||typeof result!=='object'||Array.isArray(result)||!['end_turn','max_tokens','max_turn_requests','refusal','cancelled'].includes((result as any).stopReason))throw Error('Invalid or unknown ACP prompt result; effects may be unknown');
 return {stopReason:(result as any).stopReason};
}
