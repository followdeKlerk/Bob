import AsyncStorage from '@react-native-async-storage/async-storage';

/** Session views may be evicted only when another conversation takes a retained
 * slot. Their admitted draft writes must still precede a later mount's read.
 * Keep the latest in-process text even if disk storage fails; it is not a cache
 * that transcript cleanup or connection settings may discard.
 * Rapid edits while a write is in flight coalesce into a single follow-up write
 * so typing never queues one disk transaction per character. */
export class SessionDrafts {
  private tails=new Map<string,Promise<void>>();
  private latest=new Map<string,{value:string;saved:boolean}>();
  private queued=new Map<string,{entry:{value:string;saved:boolean};resolvers:{resolve:()=>void;reject:(error:unknown)=>void}[]}>();
  async read(scope:string):Promise<{value:string;saved:boolean}>{
    while(this.tails.has(scope))await this.tails.get(scope)?.catch(()=>{});
    const current=this.latest.get(scope);if(current)return current;
    const value=await AsyncStorage.getItem(`draft:${scope}`);
    // A write admitted while storage was reading is newer than that read.
    while(this.tails.has(scope))await this.tails.get(scope)?.catch(()=>{});
    return this.latest.get(scope)??{value:value??'',saved:true};
  }
  private run(scope:string,entry:{value:string;saved:boolean},resolvers:{resolve:()=>void;reject:(error:unknown)=>void}[]){
    const job=AsyncStorage.setItem(`draft:${scope}`,entry.value).then(()=>{
      entry.saved=true;
      for(const r of resolvers)r.resolve();
    },error=>{
      for(const r of resolvers)r.reject(error);
    }).finally(()=>{
      const next=this.queued.get(scope);
      if(next){
        this.queued.delete(scope);
        this.run(scope,next.entry,next.resolvers);
      }else if(this.tails.get(scope)===job){
        this.tails.delete(scope);
      }
    });
    this.tails.set(scope,job);
  }
  write(scope:string,value:string):Promise<void>{
    const entry={value,saved:false};this.latest.set(scope,entry);
    return new Promise<void>((resolve,reject)=>{
      if(this.tails.has(scope)){
        const pending=this.queued.get(scope);
        if(pending){
          pending.entry=entry;
          pending.resolvers.push({resolve,reject});
        }else{
          this.queued.set(scope,{entry,resolvers:[{resolve,reject}]});
        }
        return;
      }
      this.run(scope,entry,[{resolve,reject}]);
    });
  }
}
