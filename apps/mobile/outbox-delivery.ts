import {attachmentMessageProblem} from '../../src/contracts';
import {MessageOutbox,editableUnsentAttachments,type OutgoingMessage} from './message-outbox';
import {retryDelay,retryableError} from './network-policy';
type Backend=OutgoingMessage['backend'];
type Port={
 background?(item:OutgoingMessage):Promise<import('./background-outbox').BackgroundReceipt|undefined>;
 backends():Backend[];
 deviceId(backend:Backend):Promise<string|undefined>;
 request(path:string,method:string,body:unknown,backend:Backend,deviceId:string):Promise<any>;
 upload(item:OutgoingMessage,backend:Backend):Promise<void>;
 cleanup(item:OutgoingMessage):Promise<void>;
 watch(item:OutgoingMessage,backend:Backend):Promise<void>;
};
/** Check the credential actually used by a request, not a separate preflight read. */
export function requireDeliveryDevice(expected:string,actual:string|undefined){
 if(!expected||expected!==actual)throw deliveryUnconfirmed('Pairing changed or unavailable; original delivery identity must be restored');
}
function deliveryUnconfirmed(message:string){return Object.assign(Error(message),{httpStatus:409,deliveryUnconfirmed:true});}
/** One ordered writer per backend. An unreachable machine cannot stall another.
 * Only this queue owns message retries; unrelated mutations are never replayed. */
export class OutboxDelivery {
 private running=new Map<string,Promise<void>>();
 constructor(private box:MessageOutbox,private port:Port){}
 async drain(options:{forceBackendId?:string;force?:boolean;scope?:string}={}){
  await this.box.saved();
  const ids=[...new Set(this.box.items.filter(item=>!item.rejected&&!(item.admitted&&item.entry!==undefined)).map(item=>item.backend.backendId))];
  await Promise.all(ids.map(id=>{
   const existing=this.running.get(id);if(existing)return existing;
   const backend=this.port.backends().find(value=>value.backendId===id);if(!backend)return;
   const job=this.deliver(backend,options).finally(()=>{this.running.delete(id);});this.running.set(id,job);return job;
  }));
 }
 private async deliver(backend:Backend,options:{forceBackendId?:string;force?:boolean;scope?:string}){
  const blocked=new Set<string>();
  const items=this.box.items.filter(item=>item.backend.backendId===backend.backendId&&!item.rejected&&!(item.admitted&&item.entry!==undefined))
   .sort((a,b)=>Number(b.scope===options.scope)-Number(a.scope===options.scope));
  for(const original of items){
   // A new message may have arrived while another backend was awaiting I/O.
   // Save this iteration too; the initial drain snapshot is not a write barrier
   // for messages added later.
   await this.box.saved();
   let item=this.box.items.find(value=>value.id===original.id);
   if(!item||item.rejected||blocked.has(item.scope)||(item.admitted&&item.entry!==undefined))continue;
   const now=Date.now(),force=options.force||options.forceBackendId===backend.backendId;
   if((item.retryAfterAt??0)>now||(!force&&(item.retryAt??0)>now)){blocked.add(item.scope);continue;}
   try{
    // A timeout is not evidence of rejection. Always recover a receipt before
    // attempting the exact same request identity again.
    const background=this.port.background?await this.port.background(item):undefined;
    if(item.notificationReply&&!background)throw Error('Native notification reply receipt unavailable; reconcile this same request in Bob');
    if(background?.state==='rejected'){
     await this.box.update(item.id,{rejected:true,uncertain:background.uncertain===true,lastError:background.error??'Message could not be sent',retryAt:undefined});blocked.add(item.scope);continue;
    }
    if(background?.state==='pending'){blocked.add(item.scope);continue;}
    let admission=background?.admission;
    if(!background){
     if(!item.foregroundDeviceId){
      if(!item.foregroundUnsent||item.uncertain||item.admitted)throw deliveryUnconfirmed('Original pairing identity is unknown; delivery cannot be confirmed safely');
      const deviceId=await this.port.deviceId(backend);
      if(!deviceId)throw Error('Waiting for device identity; pair again if the credential is missing');
      // No foreground request (including receipt lookup) precedes this write.
      await this.box.update(item.id,{foregroundDeviceId:deviceId,foregroundUnsent:undefined,messagePost:'never'});
      item={...item,foregroundDeviceId:deviceId,foregroundUnsent:undefined,messagePost:'never'};
     }
     admission=(await this.port.request(`chats/${item.chat}/operations/${item.id}`,'GET',undefined,backend,item.foregroundDeviceId!)).admission;
    }
    if(!background&&!admission&&!item.admitted){
     const problem=attachmentMessageProblem(item.message.text,item.files.length);
     if(problem){
      if(!editableUnsentAttachments(item))throw deliveryUnconfirmed('An earlier POST may still be in flight. Attachments cannot be edited without positive never-sent or definitive rejection evidence. Keep checking the original delivery.');
      // A negative lookup alone proves nothing about delayed POSTs. Only
      // durable positive evidence permits edits; reconciliation still wins.
      await this.box.update(item.id,{rejected:true,uncertain:false,attachmentRecovery:true,lastError:problem,retryAt:undefined,retryAfterAt:undefined});blocked.add(item.scope);continue;
     }
     if(item.files.length)await this.port.upload(item,backend);
     const priorSafe=editableUnsentAttachments(item);
     // Write-ahead fence: a crash/lost response is forever possibly admitted
     // until a receipt or an unambiguous rejection of the ONLY attempt exists.
     await this.box.update(item.id,{messagePost:'possible',attachmentRecovery:undefined});
     item={...item,messagePost:'possible',attachmentRecovery:undefined};
     try{admission=await this.port.request(`chats/${item.chat}/messages`,'POST',item.message,backend,item.foregroundDeviceId!);}
     catch(error){
      // A later rejected retry cannot rule out a delayed earlier POST. Never
      // infer this from an error string, a timeout, or an old attempts counter.
      const status=(error as {httpStatus?:number}).httpStatus;
      if(priorSafe&&status!==undefined&&[400,403,404,409,410,412,413,415,422].includes(status)&&!(error as {deliveryUnconfirmed?:boolean}).deliveryUnconfirmed)await this.box.update(item.id,{messagePost:'rejected'});
      throw error;
     }
    }
    if(admission){
     if(typeof admission!=='object'||typeof admission.status!=='string'||(admission.entry!==undefined&&(!Number.isSafeInteger(admission.entry)||admission.entry<=0)))throw Error('Invalid delivery receipt');
     if(admission.status==='unanswered'&&admission.reason==='aborted'&&admission.entry===undefined){
      await this.box.remove(item.id);
      await this.port.cleanup(item).catch(()=>{});
      continue;
     }
     await this.box.update(item.id,{admitted:true,uncertain:false,entry:admission.entry,attempts:0,retryAt:admission.entry===undefined?Date.now()+5000:undefined,retryAfterAt:undefined,lastError:undefined});
     await this.port.cleanup(item).catch(()=>{});
     if(!item.admitted)await this.port.watch(item,backend).catch(()=>{});
    }else{
     // An admitted request must never be reposted if a receipt is temporarily
     // unavailable. Poll the receipt later without discarding the local bubble.
     await this.defer(item,Error('Waiting for delivery receipt'));
     blocked.add(item.scope);
    }
   }catch(error){
    if(this.box.storageError)throw error;
    if(!retryableError(error))await this.box.update(item.id,{rejected:true,...((error as {deliveryUnconfirmed?:boolean}).deliveryUnconfirmed?{uncertain:true}:{}),lastError:String((error as Error).message??error),retryAt:undefined,retryAfterAt:undefined});
    else await this.defer(item,error);
    blocked.add(item.scope);
   }
  }
 }
 private async defer(item:OutgoingMessage,error:unknown){
  const attempts=(item.attempts??0)+1;
  const detail=error as {retryAfterMs?:number;userInfo?:{retryAfterMs?:number}};
  const serverDelay=detail?.retryAfterMs??detail?.userInfo?.retryAfterMs??0;
  const retryAfterAt=Number.isFinite(serverDelay)&&serverDelay>0?Date.now()+serverDelay:undefined;
  await this.box.update(item.id,{attempts,retryAt:Math.max(Date.now()+retryDelay(attempts),retryAfterAt??0),retryAfterAt,lastError:String((error as Error).message??error)});
 }
}
