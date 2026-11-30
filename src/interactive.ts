import {createInteractive as createRecordedInteractive,McpConnection,validateMcpEndpoint,type McpConnectionConfig} from '@bob-local/interactive';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/client';
import {defineExtension,type ConversationId,type Harness,type Conversation} from '@earendil-works/pi-durable';
import {BACKGROUND_CONTEXT as ctx} from '@earendil-works/chord/context';
import {AgentRunOrigin} from './agent-run-ledger.js';
import {isRetired} from './retired-chat-profile.js';
import {createMcpAuthProvider} from './mcp-oauth.js';

/** Give the owner a link to the real child surface. Never copy the app, its
 * allowlist, or a capability to another conversation. The existing open/call
 * routes continue to validate the child conversation and the paired device. */
async function savedSurfaceChats(h:Harness,chat:Conversation){
 if(await isRetired(h,chat.id))return [];
 const marker=await h.snapshot(AgentRunOrigin,chat.id,ctx),root=marker?.root??chat.id;
 const result:Conversation[]=[];
 const pending:{id:ConversationId;depth:number}[]=[{id:chat.id,depth:0}];
 let remaining=64;
 while(pending.length&&remaining>0){
  const {id,depth}=pending.shift()!;
  const children=await h.commit(async tx=>{
   const page=await tx.scanConversations({ownerConversationId:id,order:'descending'},remaining);
   const eligible:ConversationId[]=[];
   for(const record of page.items){
    const anchor=record.owner&&await tx.task(record.owner.taskId);
    if(anchor?.kind==='bob.agent-run-anchor'&&anchor.version===1&&anchor.conversationId===id&&anchor.background&&anchor.owner===undefined)eligible.push(record.id);
   }
   return {eligible,count:page.items.length};
  },ctx);
  remaining-=children.count;
  for(const child of children.eligible){
   const stored=await h.snapshot(AgentRunOrigin,child,ctx);
   if(stored?.root!==root||!stored.edge||await isRetired(h,child))continue;
   const owned=await h.conversation(child,ctx);if(!owned)continue;
   result.push(owned);if(depth===0&&!marker?.root)pending.push({id:child,depth:1});
  }
 }
 return result;
}
import {readVisualData,visualDataSection,visualDataTool} from './visual-data.js';
import {createMcpTool,mcpToolsSection} from './mcp-tools.js';
import {nestedSurfaceWraps} from './nested-surfaces.js';
import {withVisualActions,readVisualActions,visualActionsSection} from './visual-actions.js';
export * from '@bob-local/interactive';

/** Add the data channel at the host boundary. The original surface document and
 * native MCP tasks stay byte-for-byte compatible with existing releases. */
export function createInteractive(...args:Parameters<typeof createRecordedInteractive>){
 const [state,testTransport]=args;
 const oauthAwareTransport=testTransport??(async(id:string)=>{
  const found=(state.get<McpConnectionConfig[]>('mcpConnections')??[]).find(c=>c.id===id&&c.enabled);
  if(!found)throw Error('MCP connection is not explicitly enabled');
  const configured=McpConnection.parse(found);
  const authProvider=createMcpAuthProvider(state,id,configured.endpoint);
  return new StreamableHTTPClientTransport(validateMcpEndpoint(configured.endpoint),{
   requestInit:{redirect:'error'},
   ...(authProvider?{authProvider}:{}),
  });
 });
 const recorded=createRecordedInteractive(state,oauthAwareTransport);
 const extension=defineExtension({...recorded.extension,tools:(recorded.extension.tools??[]).map(tool=>tool.name==='render_visual'?withVisualActions(tool):tool)});
 return {...recorded,
  async list(h:Harness,chat:Conversation){
   const local=await recorded.list(h,chat);
   const children=await savedSurfaceChats(h,chat);
   return [...local,...(await Promise.all(children.map(child=>recorded.list(h,child)))).flat()];
  },
  extension:defineExtension({...extension,wraps:[...extension.wraps??[],...nestedSurfaceWraps(extension)],tools:[...extension.tools??[],visualDataTool,createMcpTool(...args)],sections:[...extension.sections??[],visualDataSection,mcpToolsSection,visualActionsSection]}),
  async open(...input:Parameters<typeof recorded.open>){
   const opened=await recorded.open(...input);
   return opened.kind==='visual'?{...opened,visualData:await readVisualData(input[0],input[1],input[2]),actions:await readVisualActions(input[0],input[1],input[2])}:opened;
  },
  data:readVisualData,
 };
}
