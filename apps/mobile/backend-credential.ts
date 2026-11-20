import * as Keychain from 'react-native-keychain';

type Credential=Awaited<ReturnType<typeof Keychain.getGenericPassword>>;
const pending=new Map<string,Promise<Credential>>(),writing=new Set<string>();
const generations=new Map<string,object>();
export function backendCredentialGeneration(backendId:string):object{
 if(writing.has(backendId))throw Error('Pairing is changing');
 let generation=generations.get(backendId);if(!generation){generation={};generations.set(backendId,generation);}return generation;
}
// Retirement drops single-flight reuse, not a different observer's authority.
// Pairing replacement below is the separate credential-generation boundary.
export function retireBackendCredentialRead(backendId:string,expected?:Promise<Credential>){if(expected===undefined||pending.get(backendId)===expected)pending.delete(backendId);}
/** Share only an unfinished secure-store read. Never cache a settled credential:
 * later operations still consult Keychain, and the server still authenticates
 * every request. Android serializes decryptions across services; independent
 * startup readers must not enqueue the same hardware operation many times. */
export function readBackendCredential(backendId:string):Promise<Credential>{
 if(writing.has(backendId))return Promise.reject(Error('Pairing is changing'));
 const current=pending.get(backendId);if(current)return current;
 const generation=generations.get(backendId)??{};generations.set(backendId,generation);
 let read:Promise<Credential>;
 read=Promise.resolve().then(()=>Keychain.getGenericPassword({service:`bob.${backendId}`})).then(value=>{
  if(generations.get(backendId)!==generation)throw Error('Pairing changed during credential read');
  return value;
 }).finally(()=>{if(pending.get(backendId)===read)pending.delete(backendId);});
 pending.set(backendId,read);return read;
}
/** Invalidate before/after pairing IO (also on failure). Pending old-device
 * reads and reads admitted during replacement must fail closed. */
export async function replaceBackendCredential<T>(backendId:string,write:()=>Promise<T>):Promise<T>{
 if(writing.has(backendId))throw Error('Pairing is already changing');
 writing.add(backendId);pending.delete(backendId);generations.set(backendId,{});
 try{return await write();}finally{pending.delete(backendId);writing.delete(backendId);}
}
