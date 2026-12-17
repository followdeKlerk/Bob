import {spawn,type ChildProcessByStdio} from 'node:child_process';
import type {Readable} from 'node:stream';
import {homedir} from 'node:os';
import {access} from 'node:fs/promises';
import {constants} from 'node:fs';
import {delimiter,join} from 'node:path';
import {agyEnvironment} from './agy-env.js';

export type AgyGroup={name:string;buckets:{id:string;name:string;window:'weekly'|'5h';remaining:number;resetsAt?:string}[]};
export type AgyUsage={status:'ok';groups:AgyGroup[]}|{status:'missing'|'unavailable'|'busy'};
const record=(v:unknown):Record<string,unknown>|undefined=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:undefined;
// Only quota fields cross this boundary. Never expose account, token usage, stderr or CLI errors.
export function agyUsage(value:unknown):AgyUsage{
 const root=record(value),command=record(root?.command),groups=record(command?.data)?.groups;
 if(root?.status!=='SUCCESS'||command?.name!=='usage'||!Array.isArray(groups)||!groups.length||groups.length>16)return {status:'unavailable'};
 const clean:AgyGroup[]=[];
 const text=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=100&&!/[\x00-\x1f\x7f]/.test(v);
 const isoReset=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v));
 for(const raw of groups){
  const group=record(raw);
  if(!text(group?.name)||!Array.isArray(group.buckets)||!group.buckets.length||group.buckets.length>16)return {status:'unavailable'};
  const buckets:AgyGroup['buckets']=[];
  for(const rawBucket of group.buckets){
   const b=record(rawBucket);
   // Disabled quota windows may omit their reset time and have no reading to display.
   if(b?.disabled===true)continue;
   const fraction=b?.remaining_fraction,reset=b?.reset_time;
   if(!text(b?.id)||!text(b.name)||(b.window!=='weekly'&&b.window!=='5h')||typeof fraction!=='number'||!Number.isFinite(fraction)||fraction<0||fraction>1)return {status:'unavailable'};
   if(reset===undefined){
    // Untouched 100% windows may omit reset_time until usage starts the window.
    if(fraction!==1)return {status:'unavailable'};
    buckets.push({id:b.id,name:b.name,window:b.window,remaining:100});
    continue;
   }
   if(!isoReset(reset))return {status:'unavailable'};
   buckets.push({id:b.id,name:b.name,window:b.window,remaining:fraction*100,resetsAt:new Date(reset).toISOString()});
  }
  if(buckets.length)clean.push({name:group.name,buckets});
 }
 return clean.length?{status:'ok',groups:clean}:{status:'unavailable'};
}
export const agyArgs=['--print','/usage','--output-format','json','--print-timeout','8s'] as const;
export async function findAgy(home=homedir(),path=process.env.PATH??''):Promise<string|undefined>{
 for(const dir of [join(home,'.local','bin'),...path.split(delimiter).filter(p=>p.startsWith('/'))]){
  const file=join(dir,'agy');try{await access(file,constants.X_OK);return file;}catch{/* Optional CLI. */}
 }
 return undefined;
}
type Child=ChildProcessByStdio<null,Readable,null>;
async function startAgy():Promise<Child|undefined>{
 const executable=await findAgy();if(!executable)return undefined;
 return spawn(executable,[...agyArgs],{cwd:homedir(),env:agyEnvironment(),stdio:['ignore','pipe','ignore'],windowsHide:true,detached:true});
}
export async function readAgyUsage(start:()=>Promise<Child|undefined>=startAgy,timeoutMs=10_000):Promise<AgyUsage>{
 let child:Child|undefined;try{child=await start();}catch{return {status:'unavailable'};}
 if(!child)return {status:'missing'};
 const running=child;
 return new Promise(resolve=>{
  let done=false,bytes=0,output='';
  const finish=(result:AgyUsage)=>{if(done)return;done=true;clearTimeout(timer);running.stdout.destroy();
   // The external CLI may spawn helpers. Kill its isolated process group too.
   if(running.pid){try{process.kill(-running.pid,'SIGKILL');}catch{/* Injected/non-group child or already exited. */}}
   running.kill('SIGKILL');resolve(result);};
  const unavailable=()=>finish({status:'unavailable'}),timer=setTimeout(unavailable,timeoutMs);
  running.on('error',unavailable);running.stdout.on('error',unavailable);
  running.stdout.setEncoding('utf8').on('data',(chunk:string)=>{bytes+=Buffer.byteLength(chunk);if(bytes>128*1024){unavailable();return;}output+=chunk;});
  running.on('close',code=>{if(done)return;if(code!==0){unavailable();return;}try{finish(agyUsage(JSON.parse(output)));}catch{unavailable();}});
 });
}
export function createAgyUsage(read=readAgyUsage,now=Date.now){
 let pending:Promise<AgyUsage>|undefined,next=-Infinity;
 return ():Promise<AgyUsage>=>{
  if(pending)return pending;
  if(now()<next)return Promise.resolve({status:'busy'});
  next=now()+3000;
  // No backend quota cache: CLI login can change outside Bob.
  pending=Promise.resolve().then(()=>read()).catch(():AgyUsage=>({status:'unavailable'})).finally(()=>{pending=undefined;});return pending;
 };
}
