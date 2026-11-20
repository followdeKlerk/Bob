import {readBackendCredential,backendCredentialGeneration} from './backend-credential';

type Backend={backendId:string;endpoint:string};
type Credential=Awaited<ReturnType<typeof readBackendCredential>>;
// Mutations, delivery and unrelated reads retain their fresh credential checks.
export const startupCredentialPath=(path:string)=>path==='chats'||/^chats\/[0-9]+\/(?:configure|history)(?:\?|$)/.test(path);
export const STARTUP_CREDENTIAL_WINDOW_MS=15000;
/** Explicit shell-owned initialization, never a global credential cache or a
 * server authorization verdict. One bounded startup window; after expiry or
 * rejection this owner performs fresh reads, not rolling secret retention. */
export class StartupCredential {

 private expired=false;
 private flight?:Promise<Credential>;
 private generation?:object;
 private revision=0;
 private timer?:ReturnType<typeof setTimeout>;
 private expires=0;
 constructor(readonly backend:Backend,private readonly now=()=>Date.now()){}
 matches(backend?:Backend){return !!backend&&backend.backendId===this.backend.backendId&&backend.endpoint===this.backend.endpoint;}
 private clear(invalidate=true){if(invalidate)this.revision++;this.flight=undefined;this.generation=undefined;if(this.timer)clearTimeout(this.timer);this.timer=undefined;}
 invalidate(){this.expired=true;this.clear();}
 // Detach reuse, not a retained observer's independent read authority. Existing
 // callers still have their own scope/foreground guards; pairing and explicit
 // authorization rejection remain the separate fail-closed boundaries.
 retire(){this.expired=true;this.clear(false);}
 private check(revision:number,generation:object){
  if(revision!==this.revision||backendCredentialGeneration(this.backend.backendId)!==generation)throw Error('Startup connection changed');
 }
 async read():Promise<Credential>{
  const generation=backendCredentialGeneration(this.backend.backendId);
  if(this.flight&&(this.generation!==generation||this.now()>=this.expires))this.invalidate();
  const revision=this.revision;
  if(this.expired){
   const value=await readBackendCredential(this.backend.backendId);this.check(revision,generation);return value;
  }
  if(!this.flight){
   this.generation=generation;this.expires=this.now()+STARTUP_CREDENTIAL_WINDOW_MS;
   const flight=readBackendCredential(this.backend.backendId).then(value=>{
    this.check(revision,generation);
    // Missing/failed initialization is retryable, never retained as success.
    if(!value)this.clear();
    return value;
   },error=>{if(this.flight===flight)this.clear();throw error;});
   this.flight=flight;
   this.timer=setTimeout(()=>this.invalidate(),STARTUP_CREDENTIAL_WINDOW_MS);
  }
  const value=await this.flight;
  // A missing credential deliberately cleared the reusable flight above.
  if(value)this.check(revision,generation);
  else if(backendCredentialGeneration(this.backend.backendId)!==generation)throw Error('Startup connection changed');
  return value;
 }
}
