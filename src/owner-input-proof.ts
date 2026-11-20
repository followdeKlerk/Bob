import {defineDoc,type Conversation,type SubmissionDraft,type SubmissionId,type Tx} from '@earendil-works/pi-durable';
import {hash,type State} from './state.js';
import {HttpError} from './errors.js';
import type {OwnerAdmissionProof} from './agent-catalogue-authority.js';

// Additive v1 document; never infer receipts for admissions made before it existed.
// FIFO eviction bounds storage. Evicted inputs fail closed, including very long
// queued/steered runs; it does not reject ordinary message admissions.
const MAX_RECEIPTS=4096;
type Receipt={submissionId:SubmissionId;requestId:string;clientRequestId:string;deviceId:string;pairing:string};
export const OwnerInputReceipts=defineDoc<{items:Receipt[]}>({kind:'bob.owner-input-receipts',version:1,scope:'conversation',history:'latest',fork:'initial',checkpointWhen:()=>true,initial:()=>({items:[]})});

/** Caller has already validated the HTTP request. Native admission and its exact
 * submission ID are committed atomically; dedup never creates a new receipt. */
export async function admitOwnerInput(tx:Tx,chat:Conversation,state:State,token:string,deviceId:string,clientRequestId:string,draft:SubmissionDraft){
 const requestId=`device:${deviceId}:${clientRequestId}`;
 if(draft.type!=='input'||draft.requestId!==requestId||draft.entry?.kind!=='bob.user'||(draft.entry.data as {requestId?:unknown}|undefined)?.requestId!==clientRequestId)throw Error('Invalid owner admission draft');
 const existing=await tx.submissionByRequest(chat.id,requestId);
 if(existing)return {id:existing.id,existing:true};
 const device=state.authenticate(token);
 if(!device||String(device.id)!==deviceId)throw new HttpError(401,'Device authorization required');
 const receipts=await tx.doc(OwnerInputReceipts,chat.id);
 const id=await chat.submit(tx,draft);
 // State is a separate SQLite database: this is a last synchronous check, not a
 // cross-database atomic revocation fence. Authorization checks it again at use.
 if(String(state.authenticate(token)?.id??'')!==deviceId)throw new HttpError(401,'Device authorization required');
 receipts.items=[...receipts.items.slice(-(MAX_RECEIPTS-1)),{submissionId:id,requestId,clientRequestId,deviceId,pairing:hash(hash(token))}];
 return {id,existing:false};
}

/** Reads the authenticated admission receipt and current pairing. The control DB
 * is external to Durable's transaction: a concurrent revocation/credential change
 * may happen immediately after this synchronous check. No linearizable cross-DB
 * revocation is claimed; integration must review that window before registration. */
export function ownerInputProof(state:State):OwnerAdmissionProof{
 return async(tx,p)=>{
  const receipts=await tx.doc(OwnerInputReceipts,p.conversationId);
  const receipt=receipts.items.find(x=>x.submissionId===p.submissionId);
  if(!receipt||receipt.requestId!==p.requestId||receipt.clientRequestId!==p.clientRequestId||receipt.deviceId!==p.deviceId)return false;
  const device=state.db.prepare('SELECT hash FROM devices WHERE id=? AND revoked=0').get(p.deviceId);
  return !!device&&hash(String(device.hash))===receipt.pairing;
 };
}
