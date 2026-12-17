import {AttachmentCleanup} from './attachment-cleanup';
import {useCallback,useEffect,useRef,useState} from 'react';
import {SessionDrafts} from './session-drafts';
import {ConversationSettingsDrafts} from './conversation-settings-draft';
import {type DraftAttachment} from './components/attachment-thumbnail';
import {noteLoadedEntries} from './stream-diagnostics';
import {AppState,DeviceEventEmitter,NativeModules,Platform} from 'react-native';
import * as Keychain from 'react-native-keychain';
import {readBackendCredential} from './backend-credential';
import type {StartupVisit} from './startup-diagnostics';
import {startupCredentialPath,type StartupCredential} from './startup-credential';
import {MessageOutbox,type OutgoingMessage} from './message-outbox';
import {OutboxDelivery,requireDeliveryDevice} from './outbox-delivery';
import {attachmentProgress,cancelAttachmentUploads,uploadWithProgress} from './attachment-upload-progress';
import {BackgroundOutbox,type BackgroundPort} from './background-outbox';
import {recoverBackgroundOutbox,notificationReplyBarriers} from './recover-background-outbox';
import {syncConnectedNetwork} from './connected-network';
import {responseData} from './network-policy';
import {useUpdateNotifications} from './use-update-notifications';
import {AttachmentTransferLimits} from '../../src/contracts';
export type Backend={backendId:string;endpoint:string;name:string;alias?:string;deviceId?:string};
export async function requestBackend(
    path: string,
    method = 'GET',
    body?: unknown,
    b?:Backend,
    signal?:AbortSignal,
    deliveryDeviceId?:string,
    diagnostic?:StartupVisit,
    startup?:StartupCredential,
  ) {
    if (!b) throw Error('Select a backend');
    const phases=method!=='GET'?undefined:path==='chats'?['list-credential','list-http'] as const:/^chats\/[0-9]+\/history(?:\?|$)/.test(path)?['history-credential','history-http'] as const:/^chats\/[0-9]+\/configure$/.test(path)?['configure-credential','configure-http'] as const:undefined;
    const credentialTiming=phases?diagnostic?.begin(phases[0]):undefined;
    let credential;
    const initialization=method==='GET'&&startupCredentialPath(path)&&startup?.matches(b)?startup:undefined;
    try{credential=await (initialization?initialization.read():method==='GET'?readBackendCredential(b.backendId):Keychain.getGenericPassword({service:`bob.${b.backendId}`}));credentialTiming?.(credential?'ok':'error');}catch(error){credentialTiming?.('error');throw error;}
    if(deliveryDeviceId!==undefined)requireDeliveryDevice(deliveryDeviceId,credential?credential.username:undefined);
    if (!credential) throw Object.assign(Error('Pair again: device credential missing'),{httpStatus:401});
    const deadline=signal?undefined:new AbortController();
    const timeout=deadline?setTimeout(()=>deadline.abort(),20000):undefined;
    const httpTiming=phases?diagnostic?.begin(phases[1]):undefined;
    const isTransientGetError=(error:unknown)=>method==='GET'&&!signal?.aborted&&!deadline?.signal.aborted&&(error instanceof TypeError||(error instanceof Error&&/network request failed/i.test(error.message)))&&(error as {name?:string}).name!=='AbortError';
    const send=()=>fetch(b.endpoint + '/v1/' + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + credential.password,
        'x-bob-backend': b.backendId,
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal:signal??deadline?.signal,
    });
    try {
    let r:Response;
    try{r=await send();}catch(error){if(!isTransientGetError(error))throw error;r=await send();}
    if((r.status===401||r.status===403)&&startup?.matches(b))startup.invalidate();
    const result=await responseData(r);httpTiming?.();return result;
    }catch(error){httpTiming?.('error');throw error;}finally{if(timeout)clearTimeout(timeout);}
  }

/** One process-level owner for delivery and native queue recovery. Retained
 * session views subscribe to this owner; mounting a second view cannot create
 * a second sender, notification registration or network-sync loop. */
export function useMobileRuntime(backends:Backend[],activeScope:string,activeBackendId:string){
  const identity=useRef(activeScope);identity.current=activeScope;
  const selectedBackend=useRef(activeBackendId);selectedBackend.current=activeBackendId;
  const [networkErrors,setNetworkErrors]=useState<string[]>([]);
  const [drafts]=useState(()=>new SessionDrafts());
  const [settingsDrafts]=useState(()=>new ConversationSettingsDrafts());
  const [draftAttachments,setDraftAttachments]=useState<Record<string,DraftAttachment[]>>({});
  const loaded=useRef(new Map<string,number>());
  const reportLoaded=useCallback((scope:string,count?:number)=>{
    if(count===undefined)loaded.current.delete(scope);else loaded.current.set(scope,count);
    noteLoadedEntries([...loaded.current.values()].reduce((sum,value)=>sum+value,0));
  },[]);
  const [outbox]=useState(()=>new MessageOutbox());
  const draftFiles=useRef(draftAttachments);draftFiles.current=draftAttachments;
  const [attachmentCleanup]=useState(()=>new AttachmentCleanup(outbox,()=>Object.values(draftFiles.current).flat().map(file=>file.id),id=>NativeModules.BobFiles.removeAttachment(id)));
  useEffect(()=>{void attachmentCleanup.drain().catch(()=>{});},[attachmentCleanup,draftAttachments]);
  useEffect(()=>()=>{cancelAttachmentUploads();attachmentProgress.retain([]);},[]);
  const [backgroundOutbox]=useState(()=>NativeModules.BobOutbox?new BackgroundOutbox(NativeModules.BobOutbox as BackgroundPort,async id=>{const value=await readBackendCredential(id);return value?value.password:undefined;}):undefined);
  const [outgoing,setOutgoing]=useState(outbox.items),[outboxError,setOutboxError]=useState<string>();
  const [backgroundReady,setBackgroundReady]=useState<string[]>([]);
  useEffect(()=>{if(!backgroundOutbox)return;let current=true;setBackgroundReady([]);for(const b of backends)void backgroundOutbox.prepare(b.backendId).then(()=>{if(!current)return;if(backgroundOutbox.ready(b.backendId))setBackgroundReady(ids=>[...ids,b.backendId]);else if(selectedBackend.current===b.backendId)setOutboxError('Pair again: device credential missing');}).catch(()=>{if(current&&selectedBackend.current===b.backendId)setOutboxError('Pair again: device credential unavailable');});return()=>{current=false;};},[backgroundOutbox,backends]);
  useEffect(()=>{
    if(!backgroundOutbox)return;let current=true,running=false,again=false;
    const recover=async()=>{if(!current)return;if(running){again=true;return;}running=true;
      try{do{again=false;await recoverBackgroundOutbox(outbox,backgroundOutbox,()=>current);}while(current&&again);}
      catch{if(current)setOutboxError('Unable to recover background message queue');}
      finally{running=false;}
    };
    void recover();
    const state=AppState.addEventListener('change',value=>{if(value==='active')void recover();});
    const focus=Platform.OS==='android'?AppState.addEventListener('focus',()=>{void recover();}):undefined;
    const changes=DeviceEventEmitter.addListener('BobOutboxChanged',()=>{void recover();});
    return()=>{current=false;state.remove();focus?.remove();changes.remove();};
  },[backgroundOutbox,outbox]);
  useEffect(()=>{const sync=()=>{attachmentProgress.retain(outbox.items);setOutgoing(outbox.items);setOutboxError(outbox.storageError);};sync();return outbox.subscribe(sync);},[outbox]);
  useEffect(()=>{
    const native=NativeModules.BobOutbox;if(!native?.setNotificationReplyBarriers)return;
    let current=true;
    const sync=()=>{if(!current||!outbox.isReady)return;for(const value of backends){
      // Invoke in the outbox publication callback, before its asynchronous JS persistence.
      void native.setNotificationReplyBarriers(value.backendId,notificationReplyBarriers(outbox.items,value.backendId))
        .catch(()=>{if(current)setOutboxError('Notification replies are waiting for foreground queue recovery');});
    }};
    const unsubscribe=outbox.subscribe(sync);
    void outbox.whenReady().then(sync).catch(()=>{});
    return()=>{current=false;unsubscribe();};
  },[outbox,backends]);
  useUpdateNotifications(backends,async backendId=>{
    await outbox.whenReady();
    if(NativeModules.BobOutbox?.setNotificationReplyBarriers)await NativeModules.BobOutbox.setNotificationReplyBarriers(backendId,notificationReplyBarriers(outbox.items,backendId));
  });
  const transport=useRef({request:requestBackend,backends});transport.current={request:requestBackend,backends};
  const [delivery]=useState(()=>new OutboxDelivery(outbox,{
    ...(backgroundOutbox?{background:(item:OutgoingMessage)=>{
      const preceding=outbox.items.slice(0,outbox.items.findIndex(value=>value.id===item.id));
      if(!item.notificationReply&&preceding.some(value=>value.scope===item.scope&&!value.rejected&&!value.admitted&&(value.files.length>0||value.foregroundOnly)))return Promise.resolve({state:'pending' as const});
      // Foreground ownership survives remounts and the later availability of native delivery.
      if(item.foregroundUnsent||item.foregroundDeviceId)return Promise.resolve(undefined);
      return backgroundOutbox.deliver(item);
    }}:{}),
    backends:()=>transport.current.backends,
    deviceId:async b=>{const credential=await Keychain.getGenericPassword({service:`bob.${b.backendId}`});return credential?credential.username:undefined;},
    request:(path,method,body,b,deviceId)=>transport.current.request(path,method,body,b,undefined,deviceId),
    async upload(item,b){
      const limits=AttachmentTransferLimits.parse(await transport.current.request('transfer-limits?messageAttachments=1','GET',undefined,b,undefined,item.foregroundDeviceId!));
      for(const file of item.files){
        await NativeModules.BobFiles.restoreAttachment(file.id,file.uri,file.name,file.mime);
        const credential=await Keychain.getGenericPassword({service:`bob.${b.backendId}`});
        requireDeliveryDevice(item.foregroundDeviceId!,credential?credential.username:undefined);
        if(!credential)throw Error('Device credential unavailable');
        await uploadWithProgress(item,file,`${b.endpoint}/v1/chats/${item.chat}/artifacts?uploadId=${file.id}`,credential.password,limits.uploadLimit);
      }
      // Old servers ignore the opt-in query and return the old shape. Never send
      // an unknown strict field to them, even after a server downgrade/retry.
      const {attachmentIds:_,...legacy}=item.message;
      const message={...legacy,...(limits.messageAttachments===1?{attachmentIds:item.files.map(file=>file.id)}:{})};
      await outbox.update(item.id,{message});item.message=message;
    },
    async cleanup(item){for(const file of item.files)await NativeModules.BobFiles.removeAttachment(file.id).catch(()=>{});},
    async watch(item,b){
      const credential=await Keychain.getGenericPassword({service:`bob.${b.backendId}`});
      if(credential)await NativeModules.BobNotifications.watch(b.endpoint,b.backendId,credential.password,item.chat,item.id);
    },
  }));
  async function drainOutbox(force=false,forceBackendId?:string){
    if(AppState.currentState==='background'||AppState.currentState==='inactive')return;
    await delivery.drain({force:force&&!forceBackendId,forceBackendId,scope:identity.current}).catch(()=>{});
    await attachmentCleanup.drain().catch(()=>{});
  }
  const drainLatest=useRef(drainOutbox);drainLatest.current=drainOutbox;
  const hasPendingOutbox=outgoing.some(item=>!item.rejected&&!(item.admitted&&item.entry!==undefined));
  useEffect(()=>{
    void drainLatest.current(true);
    const listener=AppState.addEventListener('change',state=>{if(state==='active')void drainLatest.current(true);});
    return()=>{listener.remove();};
  },[backends]);
  useEffect(()=>{
    if(!hasPendingOutbox)return;
    const timer=setInterval(()=>{if(AppState.currentState==='active')void drainLatest.current();},1000);
    return()=>{clearInterval(timer);};
  },[backends,hasPendingOutbox]);
  useEffect(()=>{
    if(backends.length<2){setNetworkErrors([]);return;}
    const lifetime=new AbortController();let busy=false;
    const sync=async()=>{
      if(busy||lifetime.signal.aborted)return;busy=true;
      try{
        const result=await syncConnectedNetwork(backends,async(path,method,value,b,signal)=>{
          const requestAbort=new AbortController();
          const abort=()=>requestAbort.abort();signal?.addEventListener('abort',abort);
          if(signal?.aborted)requestAbort.abort();
          const deadline=setTimeout(abort,20000);
          try{return await requestBackend(path,method,value,b,requestAbort.signal);}
          finally{clearTimeout(deadline);signal?.removeEventListener('abort',abort);}
        },lifetime.signal);
        if(!lifetime.signal.aborted)setNetworkErrors(result.errors);
      }finally{busy=false;}
    };
    void sync();
    const interval=setInterval(()=>{if(AppState.currentState==='active')void sync();},60000);
    const listener=AppState.addEventListener('change',state=>{if(state==='active')void sync();});
    return()=>{lifetime.abort();clearInterval(interval);listener.remove();};
  },[backends]);
  return {outbox,attachmentCleanup,backgroundOutbox,outgoing,outboxError,backgroundReady,networkErrors,drainOutbox,drainLatest,drafts,settingsDrafts,draftAttachments,setDraftAttachments,reportLoaded};
}
export type MobileRuntime=ReturnType<typeof useMobileRuntime>;
