import {spawn,type ChildProcess} from 'node:child_process';
import {once} from 'node:events';
import {agyEnvironment} from './agy-env.js';

export type RpcId=string|number;
export type AcpMessage={jsonrpc?:string;id?:RpcId;method?:string;params?:any;result?:any;error?:unknown};
// A separate process-group leader owns AGY. Backend death closes stdin, which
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
 const child=spawn(command,args,{stdio:['pipe','pipe','ignore']});
 child.on('error',stop);child.on('exit',stop);child.stdin.on('error',stop);
 process.stdin.pipe(child.stdin);child.stdout.pipe(process.stdout);
 process.stdin.on('end',stop);process.stdin.on('error',stop);process.stdout.on('error',stop);
`;
/** Workstation stdio transport, not an OS sandbox. No wire/stderr logging or credentials access. */
export class AgyAcp {
 private process:ChildProcess;
 private pending=new Map<number,{resolve:(v:any)=>void;reject:(e:Error)=>void;timer:NodeJS.Timeout;settled?:(result?:any)=>void}>();
 private sequence=0;private buffer=Buffer.alloc(0);private failed?:Error;private closing?:Promise<void>;
 constructor(cwd:string,receive:(message:AcpMessage)=>void,onDeath:(error:Error)=>void,command='agy',args=['acp','--disable-telemetry','--log-file','/dev/null']){
  this.process=spawn(process.execPath,['--input-type=module','-e',supervisor,JSON.stringify([command,...args])],{cwd,env:agyEnvironment(),stdio:['pipe','pipe','ignore'],detached:true});
  const fail=(error:Error)=>{if(this.failed)return;this.failed=error;this.buffer=Buffer.alloc(0);for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(error);}this.pending.clear();onDeath(error);};
  this.process.on('error',()=>fail(new Error('AGY process could not start')));
  this.process.on('exit',()=>fail(new Error('AGY process exited; effects may be unknown. No automatic replay.')));
  this.process.stdin!.on('error',()=>fail(new Error('AGY input disconnected')));
  this.process.stdout!.on('data',(chunk:Buffer)=>{
   if(this.failed)return;
   try{
    this.buffer=Buffer.concat([this.buffer,chunk]);
    // Bound both retained partial frames and individual complete messages.
    while(true){const end=this.buffer.indexOf(10);if(end<0)break;if(end>131072)throw Error('AGY frame limit exceeded');const line=this.buffer.subarray(0,end);this.buffer=this.buffer.subarray(end+1);if(!line.length)continue;
     const m=JSON.parse(line.toString('utf8')) as AcpMessage;
     if(!m||typeof m!=='object'||Array.isArray(m)||m.jsonrpc!=='2.0'||(m.id!==undefined&&!(typeof m.id==='string'&&m.id.length<=128||typeof m.id==='number'&&Number.isSafeInteger(m.id))))throw Error('Invalid AGY protocol message');
     const hasResult=Object.hasOwn(m,'result'),hasError=Object.hasOwn(m,'error');
     if(Object.hasOwn(m,'method')){
      if(typeof m.method!=='string'||!m.method||hasResult||hasError)throw Error('Invalid AGY request/notification');
      receive(m);continue;
     }
     // Responses require exactly one outcome, including for unknown/late IDs.
     if(!Object.hasOwn(m,'id')||hasResult===hasError)throw Error('Invalid AGY response outcome');
     if(hasError){const error=m.error as {code?:unknown;message?:unknown}|null;if(!error||typeof error!=='object'||!Number.isSafeInteger(error.code)||typeof error.message!=='string')throw Error('Invalid AGY RPC error');}
     // Server request IDs never enter this client-response map.
     if(typeof m.id!=='number')throw Error('Unknown AGY response ID');const p=this.pending.get(m.id);if(!p)throw Error('Unknown AGY response ID');
     this.pending.delete(m.id);clearTimeout(p.timer);p.settled?.(m.result);hasError?p.reject(new Error('AGY RPC failed; effects may be unknown')):p.resolve(m.result);
    }
    if(this.buffer.length>131072)throw Error('AGY partial frame limit exceeded');
   }catch{fail(new Error('AGY protocol/output limit failure'));void this.close();}
  });
 }
 private send(message:AcpMessage){if(this.failed)throw this.failed;const data=JSON.stringify(message)+'\n';if(Buffer.byteLength(data)>131072)throw Error('AGY outgoing frame limit exceeded');if((this.process.stdin!.writableLength??0)>262144)throw Error('AGY input backpressure limit exceeded');this.process.stdin!.write(data);}
 rpc(method:string,params:unknown,timeout=45000,settled?:(result?:any)=>void):Promise<any>{
  const id=++this.sequence;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error('AGY RPC timed out; effects may be unknown. No automatic replay.'));},timeout);this.pending.set(id,{resolve,reject,timer,settled});try{this.send({jsonrpc:'2.0',id,method,params});}catch(e){clearTimeout(timer);this.pending.delete(id);reject(e);}});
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
 if(!Array.isArray(raw)||!raw.length||raw.length>12)throw Error('Invalid AGY permission choices');
 const seen=new Set<string>();return raw.map(o=>{if(!o||typeof o.optionId!=='string'||!o.optionId||o.optionId.length>128||seen.has(o.optionId)||typeof o.name!=='string'||o.name.length>240||!['allow_once','reject_once','allow_always','reject_always'].includes(o.kind))throw Error('Invalid AGY permission choice');seen.add(o.optionId);return {optionId:o.optionId,name:o.name,kind:o.kind};});
}

/** Only recognized ACP terminal results can finish a managed turn. */
export function verifyPromptResult(result:unknown):{stopReason:string}{
 if(!result||typeof result!=='object'||Array.isArray(result)||!['end_turn','max_tokens','max_turn_requests','refusal','cancelled'].includes((result as any).stopReason))throw Error('Invalid or unknown AGY prompt result; effects may be unknown');
 return {stopReason:(result as any).stopReason};
}
