import {z} from 'zod';

export const MASCOT_BODIES=['blob','bot','cat','ghost','sprout','owl','frog','egg','mailbot'] as const;
export const MASCOT_EYES=['dots','visor','happy','glasses','sleepy','focused'] as const;
export const MASCOT_HATS=['none','antenna','beanie','leaf','headphones','crown','wizard','hardhat','envelope'] as const;
export const MASCOT_PALETTES=['terracotta','sage','cobalt','amber','plum','silver','ink'] as const;

export const AgentMascot=z.object({
 body:z.enum(MASCOT_BODIES),
 eyes:z.enum(MASCOT_EYES),
 hat:z.enum(MASCOT_HATS),
 palette:z.enum(MASCOT_PALETTES),
}).strict();

export type AgentMascot=z.infer<typeof AgentMascot>;

export function safeAgentMascot(value:unknown):AgentMascot|undefined{
 const parsed=AgentMascot.safeParse(value);
 return parsed.success?parsed.data:undefined;
}
