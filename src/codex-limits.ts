import {spawn,type ChildProcessByStdio} from 'node:child_process';
import type {Readable,Writable} from 'node:stream';
import {homedir} from 'node:os';

export type CodexWindow={minutes:number;remaining:number;resetsAt?:number};
export type CodexLimits={status:'ok';windows:CodexWindow[]}|{status:'missing'|'signed-out'|'not-subscription'|'busy'|'unavailable'};
type RpcChild=ChildProcessByStdio<Writable,Readable,null>;
const record=(x:unknown):Record<string,unknown>|undefined=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:undefined;

// Prefer the included Codex bucket. Do not mix in model-specific quota or credits.
export function codexWindows(result:unknown):CodexWindow[]{
 const reply=record(result),bucket=record(record(reply?.rateLimitsByLimitId)?.codex??reply?.rateLimits);
 if(!bucket||(bucket.limitId!=null&&bucket.limitId!=='codex'))return [];
 return [bucket.primary,bucket.secondary].flatMap(value=>{
  const w=record(value),used=w?.usedPercent,minutes=w?.windowDurationMins,reset=w?.resetsAt;
  if(typeof used!=='number'||!Number.isFinite(used)||used<0||used>100||typeof minutes!=='number'||!Number.isSafeInteger(minutes)||minutes<1)return [];
  return [{minutes,remaining:100-used,...(typeof reset==='number'&&Number.isSafeInteger(reset)&&reset>0&&reset<=8.64e12?{resetsAt:reset}:{})}];
 });
}

function startCodex():RpcChild{
 // Use the workstation user's existing CLI login, not Bob provider secrets or
 // environment API keys. The subprocess only receives selected runtime settings.
 const env:NodeJS.ProcessEnv={};
 for(const key of ['PATH','HOME','USERPROFILE','SystemRoot','WINDIR','CODEX_HOME','XDG_CONFIG_HOME','XDG_DATA_HOME','XDG_RUNTIME_DIR','LANG','LC_ALL','TMPDIR','TEMP','TMP','HTTP_PROXY','HTTPS_PROXY','NO_PROXY','http_proxy','https_proxy','no_proxy','SSL_CERT_FILE','SSL_CERT_DIR'] as const){
  if(process.env[key]!==undefined)env[key]=process.env[key];
 }
 return spawn('codex',['app-server'],{cwd:homedir(),env,stdio:['pipe','pipe','ignore'],windowsHide:true});
}

// Documented Codex app-server v2 JSON-RPC methods, over private stdio only.
export function readCodexLimits(start:()=>RpcChild=startCodex,timeoutMs=10_000):Promise<CodexLimits>{
 return new Promise(resolve=>{
  let child:RpcChild;
  try{child=start();}catch{resolve({status:'unavailable'});return;}
  let done=false,phase=1,bytes=0,buffer='';
  const finish=(value:CodexLimits)=>{if(done)return;done=true;clearTimeout(timer);child.stdin.destroy();child.stdout.destroy();child.kill('SIGKILL');resolve(value);};
  const unavailable=()=>finish({status:'unavailable'});
  const timer=setTimeout(unavailable,timeoutMs);
  const send=(message:object)=>child.stdin.write(JSON.stringify(message)+'\n');
  child.on('error',(error:NodeJS.ErrnoException)=>finish({status:error.code==='ENOENT'?'missing':'unavailable'}));
  child.on('exit',unavailable);
  child.stdin.on('error',unavailable);
  child.stdout.on('error',unavailable);
  child.stdout.setEncoding('utf8').on('data',(chunk:string)=>{
   if(done)return;
   bytes+=Buffer.byteLength(chunk);
   if(bytes>128*1024){unavailable();return;}
   buffer+=chunk;
   for(let newline=buffer.indexOf('\n');!done&&newline>=0;newline=buffer.indexOf('\n')){
    const line=buffer.slice(0,newline).trim();buffer=buffer.slice(newline+1);
    if(!line)continue;
    let msg:Record<string,unknown>|undefined;
    try{msg=record(JSON.parse(line));}catch{unavailable();return;}
    if(!msg||msg.id!==phase)continue; // Ignore notifications and unrelated messages.
    const reply=record(msg.result);
    if(msg.error!=null||!reply){unavailable();return;}
    if(phase===1){
     phase=2;send({method:'initialized'});send({id:phase,method:'account/read',params:{refreshToken:false}});
    }else if(phase===2){
     if(reply.account===null){finish({status:'signed-out'});return;}
     const type=record(reply.account)?.type;
     if(type!=='chatgpt'){finish({status:typeof type==='string'?'not-subscription':'unavailable'});return;}
     phase=3;send({id:phase,method:'account/rateLimits/read'});
    }else{
     const windows=codexWindows(reply);
     finish(windows.length?{status:'ok',windows}:{status:'unavailable'});
    }
   }
  });
  // Wait for spawn so ENOENT is not misclassified as an stdin failure.
  child.once('spawn',()=>{if(!done)send({id:phase,method:'initialize',params:{clientInfo:{name:'bob',title:'Bob',version:'1'}}});});
 });
}

export function createCodexLimits(read=readCodexLimits,now=Date.now){
 let pending:Promise<CodexLimits>|undefined,nextRead=-Infinity;
 return ():Promise<CodexLimits>=>{
  if(pending)return pending;
  if(now()<nextRead)return Promise.resolve({status:'busy'});
  nextRead=now()+3000;
  // No retained quota: a CLI account can change outside Bob.
  pending=Promise.resolve().then(()=>read()).catch(():CodexLimits=>({status:'unavailable'})).finally(()=>{pending=undefined;});
  return pending;
 };
}
