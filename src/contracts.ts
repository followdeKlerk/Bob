export * from "@bob-local/core/contracts";
import {z} from 'zod';
import {CreateChat as CoreCreateChat,Message as CoreMessage,TransferLimits as CoreTransferLimits} from '@bob-local/core/contracts';
/** Reject removed profiles rather than silently creating an unrestricted chat. */
export const CreateChat=CoreCreateChat.extend({profile:z.literal('normal').optional()});

/** Bob's additive attachment association. Omitted by legacy/text-only clients. */
export const MAX_MESSAGE_ATTACHMENTS=32;
export function attachmentMessageProblem(text:string,count:number):string|undefined{
 if(count>MAX_MESSAGE_ATTACHMENTS)return `A message can include at most ${MAX_MESSAGE_ATTACHMENTS} attachments. Remove some attachments before sending.`;
 if(count&&/^\/delegation(?:\s|$)/i.test(text.trim()))return '/delegation commands are text-only. Remove attachments before sending the command.';
}
export const AttachmentIds=z.array(z.string().uuid()).max(MAX_MESSAGE_ATTACHMENTS).refine(ids=>new Set(ids).size===ids.length,'Duplicate attachment IDs');
export const Message=CoreMessage.extend({attachmentIds:AttachmentIds.optional()});
/** Opt-in capability response: the ordinary transfer-limits shape stays unchanged. */
export const AttachmentTransferLimits=CoreTransferLimits.extend({messageAttachments:z.literal(1).optional()});
