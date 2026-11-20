import type {ConversationId,TaskId,Tx} from '@earendil-works/pi-durable';

/** Runtime-owned authority, never derived from model arguments or an inherited device ID.
 * null means ordinary chat; a marked but invalid child MUST throw. A child result
 * requires proof of its actual running tool, owned lineage, live root epoch,
 * authenticated root input and current pairing. Call again in every admission or
 * claim transaction. The control-database pairing check is not atomic with Durable. */
export type AgentToolOriginResolver=(tx:Tx,source:ConversationId,tool:TaskId)=>Promise<null|{origin:ConversationId;deviceId:string}>;

export async function assertAgentToolOrigin(tx:Tx,resolver:AgentToolOriginResolver,source:ConversationId,tool:TaskId,expected:{origin:ConversationId;deviceId:string}){
 const actual=await resolver(tx,source,tool);
 if(!actual||actual.origin!==expected.origin||actual.deviceId!==expected.deviceId||!actual.deviceId)throw Error('Agent tool origin denied');
}

/** Durable handoff tag. Its fields are identifiers, not authority. */
export type AgentOriginTag={source:ConversationId;tool:TaskId;origin:ConversationId;deviceId:string};
export async function verifyAgentOrigin(tx:Tx,tag:AgentOriginTag,resolver?:AgentToolOriginResolver):Promise<boolean>{
 if(!resolver)return false;
 try{await assertAgentToolOrigin(tx,resolver,tag.source,tag.tool,tag);return true;}catch{return false;}
}
