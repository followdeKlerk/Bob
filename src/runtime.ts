import {createManagedAgy} from './managed-agy.js';
import {createChatRuntime,type ChatRuntimeOptions} from './chat-runtime.js';
import {createLearning} from './learning.js';
import {createRetiredChatFence,excludeRetiredModels} from './retired-chat-profile.js';
import {createReplyPresentation} from './reply-presentation.js';
import {createPush} from './push.js';
import {watchPushMaintenance} from './push-maintenance.js';
import {watchMaintenanceReports} from './maintenance-reports.js';
import {pruneUnusedAgentPhotos} from './agent-profile-start.js';
import {createEmailRead} from './email-read.js';
import {createSchedules} from './schedules.js';
import {withDelegationPeerPolicy} from './peer-policy.js';
import {createDelegation} from './delegation.js';
import {recoverDelegationCommands} from './delegation-command.js';
import {createPhoneTools} from './phone-tools.js';
import {createDiagnosticExtension} from './app-diagnostics.js';
import {defineExtension} from '@earendil-works/pi-durable';
import {agentSendFile,agentOwnerSurfaceWrappers} from './agent-owner-surfaces.js';
import {backendMemory} from './memory.js';
import {agentPhoneLocation} from './phone-location.js';
import {createAgentDispatch} from './agent-dispatch.js';
import {createAgentMailbox} from './agent-mailbox.js';
import {createLocalMcpBridge} from './local-mcp-bridge.js';
import {notesOperation} from './notes-agent.js';
import {searchHistory} from './history-search.js';
import {currentContextEntry} from './history-page.js';
import { join } from "node:path";
import {maintenancePort} from './maintenance-port.js';
import {hostname} from "node:os";
import {conversationOperation} from "./conversation-network.js";
import { chmodSync } from "node:fs";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import type { Models } from "@earendil-works/pi-ai/models";
import {
  Harness,
  createRegistry,
  type ConversationId,
  type TaskId,
} from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import {createCodingWithCodemode} from './codemode.js';
import {createResources,createSoulReader} from "@bob-local/resources";
import { State } from "./state.js";
import {acquireOwner} from "./ownership.js";
import {readControlFloor,prepareFreshPi15Floor,prepareFreshPi151Floor,prepareFreshPi110Floor,installedDurableVersion,assertRuntimeFloor,pi151Fingerprint,pi110Fingerprint} from './maintenance-migration.js';
import { ChatMeta, Library, Todos, Questions } from "./documents.js";
import {createWebTools} from "./web-tools.js";
import {createInteractive} from "./interactive.js";
import {registerModules} from './modules.js';
import {createPeerTools} from '@bob-local/peers';
import {listPeers,requestPeer} from './peer-config.js';
import {loadCustomModules} from './custom-modules.js';
import {createBackendModels} from './backend-models.js';
import {createCatalogueHandoffFence} from './agent-catalogue-fence.js';
import {createAgentCatalogueExtension} from './agent-catalogue.js';
import {createAgentProfileExtension} from './agent-profile-tool.js';
import {ownerRootCatalogueAuthority} from './agent-catalogue-authority.js';
import {ownerInputProof} from './owner-input-proof.js';
export { ctx };
export {createBackendModels} from './backend-models.js';

/** Compose host capabilities into the validated resources module without changing
 * its persisted identity. Callers must supply only independently authorized
 * extensions; composition does not grant their tools any authority. */
export function composeResources(base:import('@earendil-works/pi-durable').Extension, additions:readonly import('@earendil-works/pi-durable').Extension[]){
  const all=[base,...additions];
  return defineExtension({...base,
    tools:all.flatMap(extension=>extension.tools??[]),
    sections:all.flatMap(extension=>extension.sections??[]),
    tasks:all.flatMap(extension=>extension.tasks??[]),
    hooks:all.flatMap(extension=>extension.hooks??[]),
    wraps:all.flatMap(extension=>extension.wraps??[]),
  });
}
export async function openRuntime(state: State, testModels?: Models, testMcpTransport?: Parameters<typeof createInteractive>[1], options:{resume?:boolean;agyTransport?:NonNullable<Parameters<typeof createManagedAgy>[2]>['transport'];agyMaxReviews?:number;runtimeTransport?:ChatRuntimeOptions['transport'];runtimeExecutables?:ChatRuntimeOptions['executables'];runtimeWarmPool?:ChatRuntimeOptions['warmPool']}={}) {
  const releaseOwner=acquireOwner(state.dir);
  let disposeCustom=()=>{};
  let closeCatalog=async()=>{};
  let closeMemory=async()=>{};
  let closeLearning=async()=>{};
  let closePush=async()=>{};
  let closeMaintenanceReports=async()=>{};
  let closeCodemode=async()=>{};
  let closeManagedAgy=async()=>{};
  let closeChatRuntime=async()=>{};
  let closeMailboxBridge=async()=>{};
  let closeWeb=async()=>{};
  let closeReplyPresentation=()=>{};
  let disposeInteractive=()=>{};
  let openedHarness:import('@earendil-works/pi-durable').Harness|undefined;
  let closing:Promise<void>|undefined;
  const close=()=>closing??=(async()=>{
    const errors:unknown[]=[];
    // Join native invocations before destroying the VM host. Attempt every cleanup,
    // even on startup failure or when another resource's close throws.
    for(const dispose of [closeChatRuntime,closeMailboxBridge,closeManagedAgy,closeCatalog,disposeInteractive,closeMaintenanceReports,closePush,closeLearning,closeMemory,closeReplyPresentation,()=>openedHarness?.close(ctx),closeCodemode,closeWeb,disposeCustom,releaseOwner]){
      try {await dispose();} catch(error){errors.push(error);}
    }
    if(errors.length)throw new AggregateError(errors,'Runtime cleanup failed');
  })();
  try {
    // This barrier is independent of resume: native storage may migrate on open.
    // Under the owner lock, only an absent native DB may establish a fresh origin.
    let floor=readControlFloor(state.dir,true);
    const durableVersion=installedDurableVersion();
    if(durableVersion==='1.10.0'&&(floor.kind==='legacy'||floor.kind==='pi15-fresh'||(floor.kind==='pi151'&&floor.origin==='fresh'))){
      floor=prepareFreshPi110Floor(state.dir,{id:'fresh-bootstrap',cli:new URL('./cli.js',import.meta.url).pathname,durableVersion,compatibility:pi110Fingerprint});
    }else if(durableVersion==='1.5.1'&&(floor.kind==='legacy'||floor.kind==='pi15-fresh')){
      floor=prepareFreshPi151Floor(state.dir,{id:'fresh-bootstrap',cli:new URL('./cli.js',import.meta.url).pathname,durableVersion,compatibility:pi151Fingerprint});
    }else if(durableVersion==='1.5.0'&&floor.kind==='legacy'){
      prepareFreshPi15Floor(state.dir);floor=readControlFloor(state.dir,true);
    }
    assertRuntimeFloor(floor,durableVersion);
    const catalogueHandoffFence=createCatalogueHandoffFence(state);
    const catalog=testModels?undefined:createBackendModels(state,{},catalogueHandoffFence);
    const baseModels = testModels ?? catalog!;
    if(testModels){
      const mutable=testModels as Models&{setProvider?:(provider:import('@earendil-works/pi-ai/models').Provider)=>void};
      if(mutable.setProvider)for(const provider of testModels.getProviders())mutable.setProvider(catalogueHandoffFence.wrap(provider));
    }
    if(catalog)closeCatalog=()=>catalog.closeCatalog();
    const registry = createRegistry();
    const memory=backendMemory(state);
    const web=createWebTools(state.get<string>("browserExecutable")??"/usr/bin/chromium");closeWeb=()=>web.close();
    const interactive = createInteractive(state, testMcpTransport);disposeInteractive=()=>interactive.dispose();
    const coding=await createCodingWithCodemode();closeCodemode=coding.close;
    let libraryId: ConversationId;
    const soul=createSoulReader(join(state.dir,'soul.md'));
    const delegation=createDelegation(state,baseModels,registry,()=>libraryId,()=>modules,soul,catalogueHandoffFence.wrap);
    const retired=createRetiredChatFence(state,registry);
    const models=excludeRetiredModels(delegation.models);
    const agentDispatch=createAgentDispatch({state,models,getHarness:()=>harness,getLibraryId:()=>libraryId});
    const agentMailbox=createAgentMailbox({state,models,getHarness:()=>harness,getLibraryId:()=>libraryId,getChatRuntime:()=>chatRuntime});
    const mailboxBridge=createLocalMcpBridge({tools:agentMailbox.mcpTools,callTool:agentMailbox.callMcpTool});closeMailboxBridge=()=>mailboxBridge.close();
    const resources = createResources(()=>libraryId,async(source,input,context)=>{
     if(input.entryId!==undefined){
       if(!Number.isSafeInteger(input.entryId)||input.entryId<1)throw Error('Invalid entryId');
       if(input.conversationId!==undefined&&input.conversationId!==Number(source))throw Error('entryId can only be read from this conversation');
       const chat=await harness.conversation(source,context);if(!chat)throw Error('Conversation not found');
       const item=currentContextEntry((await chat.context(context)).entries,input.entryId);
       if(!item)return {conversationId:Number(source),entryId:input.entryId,available:false,reason:'outside-current-context'};
       return {conversationId:Number(source),entryId:input.entryId,available:true,coverage:'current-context-entry',item};
     }
     if(input.mode==='search')return searchHistory({harness,library:{id:libraryId},models} as Runtime,state,{...input,originConversationId:Number(source)});
      if(input.mode==='page'&&input.conversationId===undefined)throw Error('Specify conversationId for page mode.');
      const {mode: _mode,...request}=input;
      if(input.conversationId===undefined&&!input.cursor&&!input.query){const result=await conversationOperation(state,{harness,models,library:{id:libraryId}},{originBackendId:state.id,name:hostname(),allConversations:true,read:[],message:[]},'conversations',{...request,destinationBackendId:state.id,originConversationId:source});return {...result,readOnly:true};}
      if(input.conversationId===undefined&&!input.cursor&&input.query)return searchHistory({harness,library:{id:libraryId},models} as Runtime,state,{...input,originConversationId:Number(source)});
      if(input.conversationId===undefined)throw Error('Specify conversationId for page mode. Use search mode to discover matching conversations first.');
      const result=await conversationOperation(state,{harness,models,library:{id:libraryId}},{originBackendId:state.id,name:hostname(),allConversations:true,read:[],message:[]},'history',{...request,destinationBackendId:state.id,originConversationId:source});
      return {...result,readOnly:true};
    },maintenancePort(state),async(input,taskId,source,context)=>{
      const library=await harness.conversation(libraryId,context);if(!library)throw Error('Notes library is unavailable');
      return notesOperation(state,library,source,taskId,input,context);
    },async(input,taskId,source,context)=>{
      const library=await harness.conversation(libraryId,context);
      if(!library)throw Error('Location library is unavailable');
      return agentPhoneLocation(state,harness,library,source,Number(taskId) as TaskId,input,context,agentDispatch.authorizeOrigin);
    },async(input,taskId,source,context)=>{
      return agentSendFile(state,harness,source,Number(taskId) as TaskId,input,context,agentDispatch.authorizeOrigin);
    },soul);
    const peers=withDelegationPeerPolicy(createPeerTools({list:()=>[{id:state.id,name:hostname(),local:true,allConversations:true,enabled:true},...listPeers(state).outbound],request:(id,action,request,signal)=>id===state.id
      ?conversationOperation(state,{harness,models,library:{id:libraryId}},{originBackendId:state.id,name:hostname(),allConversations:true,read:[],message:[]},action,{...request,destinationBackendId:state.id})
      :requestPeer(state,id,action,request,signal)}));
    const custom=await loadCustomModules(state);disposeCustom=custom.dispose;
    const scheduling=createSchedules(()=>harness,()=>libraryId);
    const learning=createLearning(()=>harness,()=>libraryId);
    const email=createEmailRead(()=>harness);
    const phone=createPhoneTools(state,async(id,context)=>{const library=await harness.conversation(libraryId,context),chat=await harness.conversation(id,context);return library&&chat?{h:harness,library,chat}:undefined;},agentDispatch.authorizeOrigin);
    const managedAgy=createManagedAgy(state,()=>harness,{transport:options.agyTransport,maxReviews:options.agyMaxReviews});closeManagedAgy=()=>managedAgy.close();
    const chatRuntime=createChatRuntime(state,()=>harness,{transport:options.runtimeTransport,executables:options.runtimeExecutables,warmPool:options.runtimeWarmPool,mailboxBridge,memory,learning,models,catalogueFence:catalogueHandoffFence});closeChatRuntime=()=>chatRuntime.close();
    const diagnostics=createDiagnosticExtension(state,async(id,context)=>(await harness.conversation(id as ConversationId,context))??undefined,agentDispatch.authorizeOrigin);
    // Host-composed custom extension: existing resources selections gain the tool,
    // without changing persisted module identities or any existing task definition.
    const diagnosticResources=composeResources(resources,[
      managedAgy.extension,
      {name:diagnostics.name,tools:diagnostics.tools,sections:diagnostics.sections},
      {name:phone.name,tools:phone.tools,sections:phone.sections},
      {name:scheduling.extension.name,tools:scheduling.extension.tools,sections:scheduling.extension.sections,tasks:scheduling.extension.tasks},
      {name:email.name,tools:email.tools,sections:email.sections},
      learning.extension,
      agentDispatch.extension,
      agentMailbox.extension,
      agentOwnerSurfaceWrappers(resources,state,agentDispatch.authorizeOrigin),
      createAgentCatalogueExtension(()=>harness,()=>libraryId,ownerRootCatalogueAuthority(ownerInputProof(state)),catalogueHandoffFence,ownerInputProof(state),agentDispatch.catalogueWitnesses),
      createAgentProfileExtension(()=>harness,()=>libraryId,ownerRootCatalogueAuthority(ownerInputProof(state),'agent_profile'),models),
    ]);
    const modules:Record<string,import('@earendil-works/pi-durable').Extension>={coding:coding.extension,resources:diagnosticResources,subagents:delegation.extension,web:web.extension,interactive:interactive.extension,peers,memory:memory.extension,...custom.instances};
    // An explicit owner-managed config provisions this newly bundled module once.
    if(memory.config.enabled&&!state.get<boolean>('hindsightProvisioned')){
      const selected=state.get<{installed:string[];defaults:string[]}>('modules');
      if(selected)state.set('modules',{installed:[...new Set([...selected.installed,'memory'])],defaults:[...new Set([...selected.defaults,'memory'])]});
      state.set('hindsightProvisioned',true);
    }
    const defaultExtensions=registerModules(state,registry,modules);
    const storage=await openNodeSqliteStorage(join(state.dir, "durable.sqlite"));
    const harness = await Harness.open(
      storage,
      {
        models,
        registry,
        env: ({ cwd }) =>
          new NodeExecutionEnv({
            cwd: cwd ?? state.get<string>("cwd") ?? process.cwd(),
          }),
        settings: { extensions: defaultExtensions },
        conversationCreated: async (tx, c) => {
          await tx.doc(ChatMeta, c.id);
          await tx.doc(Todos, c.id);
          await tx.doc(Questions, c.id);
          if(!await retired.created(tx,c))await delegation.created(tx,c);
        },
      },
      ctx
    );
    openedHarness=harness;
    const replyPresentation=createReplyPresentation(storage,harness);closeReplyPresentation=()=>replyPresentation.close();
    chmodSync(join(state.dir, "durable.sqlite"), 0o600);
    const library = await harness.root(ctx);
    libraryId = library.id;
    await library.commit(async (tx) => {
      await tx.doc(Library, library.id);
    }, ctx);
    // Reinstall persisted, immutable schema/provider aliases before any durable task resumes.
    const retiredIds=new Set(await retired.restore(harness));
    const retiredWorkers=await scheduling.retireSources(retiredIds);
    if(retiredWorkers.length)for(const id of await retired.restore(harness,retiredWorkers))retiredIds.add(id);
    const retiring=await retired.abortPending(harness,retiredIds);
    await delegation.restore(harness);
    await managedAgy.recover();
    await chatRuntime.recover();
    await recoverDelegationCommands(state,harness,delegation);
    if(options.resume!==false&&registry.snapshot().extension(memory.extension.name)){
      const attached=await memory.attach(harness,storage,state.id,{selectExisting:true});closeMemory=attached.close;
    }
    let learningAttached:Awaited<ReturnType<typeof learning.attach>>|undefined;
    if(options.resume!==false&&registry.snapshot().extension('bob.resources')){
      learningAttached=await learning.attach(storage);closeLearning=learningAttached.close;
    }
    const push=await createPush(state,harness);
    closePush=()=>push.close();
    const stopPushMaintenance=push.enabled?watchPushMaintenance(state,key=>push.attention(key,'update')):()=>{};
    closePush=async()=>{stopPushMaintenance();await push.close();};
    if(options.resume!==false){
      // All obsolete work was durably abort-marked while scheduling was paused.
      await scheduling.recover();harness.resume();
      await Promise.all(retiring.map(id=>harness.waitForTask(id,ctx)));
      closeMaintenanceReports=watchMaintenanceReports(state,harness).close;
      void pruneUnusedAgentPhotos(harness,library.id).catch(()=>{});
    }
    // Cache is restored synchronously; public-catalog IO never gates runtime startup.
    catalog?.startCatalog();
    return {
      harness,
      agentDispatch,
      agentMailbox,
      managedAgy,
      chatRuntime,
      catalogueHandoffFence,
      replyPresentation,
      push,
      scheduling,
      learning:{...learning,flush:async()=>{await learningAttached?.flush();}},
      library,
      interactive,
      delegation,
      models,
      registry,
      modules,
      close,
    };
  } catch (e) {
    await close().catch(()=>{}); // Preserve the startup error, after all cleanup was attempted.
    throw e;
  }
}
export type Runtime = Awaited<ReturnType<typeof openRuntime>>;
