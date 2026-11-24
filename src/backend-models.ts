import {createModels} from '@earendil-works/pi-ai/models';
import {anthropicProvider} from '@earendil-works/pi-ai/providers/anthropic';
import {bobOpenAIProvider} from './openai-provider.js';
import {providerCredentials} from './provider-auth.js';
import type {State} from './state.js';
import {catalogStore,withRemoteCatalog,type CatalogOptions} from './remote-model-catalog.js';
import type {CatalogueHandoffFence} from './agent-catalogue-fence.js';
import {localModelProvider,readLocalModels} from './local-models.js';

export function createBackendModels(state:State,options:CatalogOptions={},fence?:CatalogueHandoffFence){
  const models=createModels({modelsStore:catalogStore(state),credentials:providerCredentials(state),authContext:{
    env:async name=>name==='OPENAI_API_KEY'?state.get<string>('openaiKey'):name==='ANTHROPIC_API_KEY'?state.get<string>('anthropicKey'):undefined,
    fileExists:async()=>false,
  }});
  for(const provider of [bobOpenAIProvider(),anthropicProvider()]){
    const configured=withRemoteCatalog(provider,state.get('remoteModelCatalog.v1.'+provider.id),options);
    models.setProvider(fence?fence.wrap(configured):configured);
  }
  for(const entry of readLocalModels(state.dir)){
    const provider=localModelProvider(entry);
    models.setProvider(fence?fence.wrap(provider):provider);
  }
  let closed=false,running:Promise<unknown>|undefined,timer:ReturnType<typeof setInterval>|undefined;
  const controller=new AbortController();
  const refreshCatalog=()=>{
    if(closed)return Promise.resolve();
    return running??=(models.refresh({signal:controller.signal}).finally(()=>{running=undefined;}));
  };
  return Object.assign(models,{
    refreshCatalog,
    startCatalog(){if(closed||timer)return;void refreshCatalog();timer=setInterval(()=>{void refreshCatalog();},60000);timer.unref();},
    async closeCatalog(){closed=true;if(timer)clearInterval(timer);controller.abort();await running;},
  });
}
