import type {AgentMascot} from './agent-mascot';
/** Never hand arbitrary backend values to Image: especially HTTP/file/content URIs. */
export function safeAgentPhoto(value:unknown):value is string {
 return typeof value==='string'&&value.length<=213358&&/^data:image\/png;base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)&&value.startsWith('data:image/png;base64,iVBORw0KGgo');
}
export type AgentIdentity={agentName?:string;profileId?:string;photo?:string|null;mascot?:AgentMascot|null};
