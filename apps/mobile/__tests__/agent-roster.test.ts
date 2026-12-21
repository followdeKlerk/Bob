import {buildAgentRoster,filterAgentRoster} from '../agent-roster';
import type {CachedCarouselProfile} from '../sessions-cache';
import type {AgentSession} from '../use-agent-overview';

const wisp={variant:'classic',palette:'sage'} as const;

describe('agent-roster',()=>{
 test('deduplicates multiple sessions per agent, picks active/pinned/latest as primary, and preserves older sessions',()=>{
  const profiles:CachedCarouselProfile[]=[
   {id:'worker',name:'Worker',purpose:'Runs code tasks',archived:false},
   {id:'researcher',name:'Researcher',purpose:'Deep web research',archived:false},
   {id:'archived-agent',name:'Old Bot',purpose:'Retired',archived:true},
  ];
  const sessions:AgentSession[]=[
   {conversationId:10,title:'Hi',status:'idle',agents:[],presentation:{agentName:'Bob',builtin:true,wisp,updatedAt:1000,preview:'Hi'}},
   {conversationId:12,title:'Use AGY and ask...',status:'idle',agents:[],presentation:{agentName:'Bob',builtin:true,wisp,updatedAt:3000,preview:'Ask Anthropic model'}},
   {conversationId:11,title:'Jump menu',status:'idle',agents:[],presentation:{agentName:'Bob',builtin:true,wisp,updatedAt:2000}},
   {conversationId:20,title:'Build fix',status:'working',agents:[],presentation:{agentName:'Worker',profileId:'worker',wisp,updatedAt:1500,preview:'Fixing tests'}},
   {conversationId:21,title:'Older build',status:'idle',agents:[],presentation:{agentName:'Worker',profileId:'worker',wisp,updatedAt:2500}},
  ];

  const roster=buildAgentRoster(sessions,profiles,'data:image/png;base64,bob',true);
  // Active working Worker floats above idle Bob; Researcher (no session yet) sits at the bottom.
  expect(roster.map(r=>r.key)).toEqual(['worker','bob','researcher']);

  const worker=roster[0]!;
  expect(worker.primarySession?.conversationId).toBe(20);
  expect(worker.otherSessions.map(s=>s.conversationId)).toEqual([21]);
  expect(worker.subtitle).toBe('Fixing tests');

  const bob=roster[1]!;
  expect(bob.primarySession?.conversationId).toBe(12);
  expect(bob.otherSessions.map(s=>s.conversationId)).toEqual([11,10]);
  expect(bob.photo).toBe('data:image/png;base64,bob');
  expect(bob.editable).toBe(true);
  expect(bob.subtitle).toBe('Ask Anthropic model');

  const researcher=roster[2]!;
  expect(researcher.primarySession).toBeUndefined();
  expect(researcher.subtitle).toBe('Deep web research');
  expect(researcher.editable).toBe(true);
 });

 test('pinned primary session floats above working agents and archived-profile active sessions are never dropped',()=>{
  const profiles:CachedCarouselProfile[]=[
   {id:'email',name:'Email',purpose:'Inbox triage',archived:true},
  ];
  const sessions:AgentSession[]=[
   {conversationId:3,title:'Bob chat',status:'working',agents:[],presentation:{agentName:'Bob',builtin:true,wisp,updatedAt:5000}},
   {conversationId:4,title:'Email',status:'idle',pinned:true,agents:[],presentation:{agentName:'Email',profileId:'email',wisp,updatedAt:1000}},
  ];

  const roster=buildAgentRoster(sessions,profiles,undefined,false);
  expect(roster.map(r=>r.key)).toEqual(['email','bob']);
  expect(roster[0]!.archivedProfile).toBe(true);
  expect(roster[0]!.editable).toBe(false);
  expect(roster[0]!.pinned).toBe(true);
 });

 test('filterAgentRoster matches agent name, purpose, preview, and older session titles',()=>{
  const profiles:CachedCarouselProfile[]=[
   {id:'worker',name:'Worker',purpose:'Fixes builds',archived:false},
  ];
  const sessions:AgentSession[]=[
   {conversationId:12,title:'Latest',status:'idle',agents:[],presentation:{agentName:'Bob',builtin:true,wisp,updatedAt:3000}},
   {conversationId:10,title:'Jump menu cleanup',status:'idle',agents:[],presentation:{agentName:'Bob',builtin:true,wisp,updatedAt:1000}},
  ];
  const roster=buildAgentRoster(sessions,profiles,undefined,false);
  expect(filterAgentRoster(roster,'builds').map(r=>r.key)).toEqual(['worker']);
  expect(filterAgentRoster(roster,'jump menu').map(r=>r.key)).toEqual(['bob']);
  expect(filterAgentRoster(roster,'10').map(r=>r.key)).toEqual(['bob']);
  expect(filterAgentRoster(roster,'nonexistent')).toEqual([]);
 });

 test('prefers assistant replyPreview over owner preview and purpose, exposing hasReply and replyUpdatedAt',()=>{
  const profiles:CachedCarouselProfile[]=[
   {id:'eggbot',name:'Dr. Eggbot',purpose:'Design focused bots',archived:false},
  ];
  const sessions:AgentSession[]=[
   {conversationId:50,title:'Eggbot',status:'idle',agents:[],presentation:{agentName:'Dr. Eggbot',profileId:'eggbot',wisp,updatedAt:9000,preview:'Owner question',replyPreview:'Lab coat starched and ready!',replyUpdatedAt:9000}},
  ];
  const roster=buildAgentRoster(sessions,profiles,undefined,false);
  const eggbot=roster.find(r=>r.key==='eggbot')!;
  expect(eggbot.subtitle).toBe('Lab coat starched and ready!');
  expect(eggbot.hasReply).toBe(true);
  expect(eggbot.replyUpdatedAt).toBe(9000);
  expect(filterAgentRoster(roster,'starched').map(r=>r.key)).toEqual(['eggbot']);
 });
});
