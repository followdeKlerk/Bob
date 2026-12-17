jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('@react-native-async-storage/async-storage',()=>({getItem:jest.fn(async()=>null),setItem:jest.fn(async()=>{}),removeItem:jest.fn(async()=>{})}));
jest.mock('react-native-safe-area-context',()=>({
 SafeAreaView:({children,...props}:any)=>{const {View}=require('react-native');return <View {...props}>{children}</View>;},
 useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0}),
}));

import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {buildConversationContextDisplay,formatTokenCount} from '../context-usage';
import {WorkQueueSheet} from '../components/work-queue-sheet';
import {buildWorkQueueSnapshot} from '../work-status';
import {composerActivity} from '../composer-activity';
import {ThemeContext,tokens} from '../theme-context';

const idleWork=buildWorkQueueSnapshot({
 scope:'b:1',
 entries:[],
 outgoing:[],
 activity:composerActivity({connection:'Connected',hasConversation:true}),
 busy:false,
 waitingForAnswer:false,
 ordinaryChat:true,
 agents:[],
});

function renderText(node:Renderer.ReactTestInstance):string{
 return node.findAll(n=>typeof n.props.children==='string'||typeof n.props.children==='number').map(n=>String(n.props.children)).join(' ');
}

test('formatTokenCount formats compact human-readable token counts safely',()=>{
 expect(formatTokenCount(0)).toBe('0');
 expect(formatTokenCount(850)).toBe('850');
 expect(formatTokenCount(12_400)).toBe('12.4k');
 expect(formatTokenCount(200_000)).toBe('200k');
 expect(formatTokenCount(1_000_000)).toBe('1M');
 expect(formatTokenCount(Number.NaN)).toBe('0');
 expect(formatTokenCount(-10)).toBe('0');
});

test('buildConversationContextDisplay formats verified same-model usage with window and explicit last-recorded label',()=>{
 const display=buildConversationContextDisplay({
  docs:{
   'bob.context':{
    currentModel:{provider:'anthropic',modelId:'claude-sonnet-4-5-20250929',contextWindow:200_000},
    compacted:false,
    compacting:false,
    awaitingPostCompactionTurn:false,
    lastRecorded:{
     entryId:14,
     provider:'anthropic',
     modelId:'claude-sonnet-4-5-20250929',
     promptTokens:41_200,
     contextTokens:42_000,
     inputTokens:1_200,
     cacheReadTokens:38_000,
     cacheWriteTokens:2_000,
     outputTokens:800,
     matchesCurrentModel:true,
     contextWindow:200_000,
    },
   },
  },
 });

 expect(display.status).toBe('measured');
 expect(display.badge).toBe('Last recorded');
 expect(display.headline).toBe('42k / 200k tokens (21%)');
 expect(display.detail).toBe('Prompt 41.2k (38k cached, 2k cache write) · Output 800');
 expect(display.footnote).toContain('Last recorded turn, not live');
 expect(display.footnote).toContain('Separate from provider quota');
 expect(display.ratio).toBeCloseTo(0.21,4);
});

test('buildConversationContextDisplay handles model change, compaction, empty, and malformed/stale payloads honestly',()=>{
 // Model changed: never fabricate percentage against new model window.
 const changed=buildConversationContextDisplay({
  docs:{
   'bob.context':{
    currentModel:{provider:'openai',modelId:'gpt-5',contextWindow:400_000},
    compacted:false,
    compacting:false,
    awaitingPostCompactionTurn:false,
    lastRecorded:{
     entryId:8,
     provider:'anthropic',
     modelId:'claude-sonnet-4-5',
     promptTokens:50_000,
     contextTokens:50_500,
     inputTokens:50_000,
     cacheReadTokens:0,
     cacheWriteTokens:0,
     outputTokens:500,
     matchesCurrentModel:false,
    },
   },
  },
 });
 expect(changed.status).toBe('model-changed');
 expect(changed.badge).toBe('Model changed');
 expect(changed.ratio).toBeUndefined();
 expect(changed.modelNote).toContain('Switched to gpt-5 (400k token window)');

 // Compacted awaiting next turn: hides pre-compaction usage.
 const compacted=buildConversationContextDisplay({
  docs:{
   'bob.context':{
    currentModel:{provider:'anthropic',modelId:'claude-sonnet-4-5',contextWindow:200_000},
    compacted:true,
    compacting:false,
    awaitingPostCompactionTurn:true,
   },
  },
 });
 expect(compacted.status).toBe('compacted');
 expect(compacted.badge).toBe('Compacted');
 expect(compacted.headline).toBe('No model turn recorded since compaction');
 expect(compacted.ratio).toBeUndefined();

 // Empty conversation: no fabricated numbers.
 const empty=buildConversationContextDisplay({
  docs:{
   'bob.context':{
    compacted:false,
    compacting:false,
    awaitingPostCompactionTurn:false,
   },
  },
 });
 expect(empty.status).toBe('empty');
 expect(empty.headline).toBe('No recorded model usage yet');
 expect(empty.ratio).toBeUndefined();

 // Malformed payload: refuses to render NaN/negative/untrusted numbers.
 const malformed=buildConversationContextDisplay({
  docs:{
   'bob.context':{
    compacted:false,
    compacting:false,
    awaitingPostCompactionTurn:false,
    lastRecorded:{
     entryId:1,
     promptTokens:-5,
     contextTokens:Number.NaN,
     inputTokens:0,
     cacheReadTokens:0,
     cacheWriteTokens:0,
     outputTokens:0,
     matchesCurrentModel:true,
     contextWindow:200_000,
    },
   },
  },
 });
 expect(malformed.status).toBe('unavailable');
 expect(malformed.headline).toBe('Context usage unavailable');
 expect(malformed.ratio).toBeUndefined();

 // Server claims matchesCurrentModel=true despite provider mismatch: client refuses window comparison.
 const mismatchedClaim=buildConversationContextDisplay({
  docs:{
   'bob.context':{
    currentModel:{provider:'openai',modelId:'gpt-5',contextWindow:400_000},
    compacted:false,
    compacting:false,
    awaitingPostCompactionTurn:false,
    lastRecorded:{
     entryId:3,
     provider:'anthropic',
     modelId:'claude-sonnet-4-5',
     promptTokens:10_000,
     contextTokens:10_500,
     inputTokens:10_000,
     cacheReadTokens:0,
     cacheWriteTokens:0,
     outputTokens:500,
     matchesCurrentModel:true,
     contextWindow:400_000,
    },
   },
  },
 });
 expect(mismatchedClaim.status).toBe('model-changed');
 expect(mismatchedClaim.ratio).toBeUndefined();
});

test('buildConversationContextDisplay falls back safely to entries when bob.context is absent',()=>{
 const fallback=buildConversationContextDisplay({
  docs:{'pi.agent':{model:{provider:'openai',modelId:'gpt-5'}},'pi.live':{}},
  entries:[
   {id:1,head:1,model:[{role:'user',content:[{type:'text',text:'Summary'}]}]},
   {id:2,model:[{role:'assistant',provider:'openai',model:'gpt-5',stopReason:'stop',usage:{input:4000,output:200,cacheRead:6000,cacheWrite:0,totalTokens:10_200}}]},
  ],
 });
 expect(fallback.status).toBe('measured');
 expect(fallback.headline).toBe('10.2k tokens');
 expect(fallback.ratio).toBeUndefined();
 expect(fallback.modelNote).toContain('Context window unavailable');
});

test('WorkQueueSheet renders read-only context usage card with progress bar only when verified',async()=>{
 const measured=buildConversationContextDisplay({
  docs:{
   'bob.context':{
    currentModel:{provider:'anthropic',modelId:'claude-sonnet-4-5',contextWindow:200_000},
    compacted:false,
    compacting:false,
    awaitingPostCompactionTurn:false,
    lastRecorded:{
     entryId:5,
     provider:'anthropic',
     modelId:'claude-sonnet-4-5',
     promptTokens:24_000,
     contextTokens:25_000,
     inputTokens:4_000,
     cacheReadTokens:20_000,
     cacheWriteTokens:0,
     outputTokens:1_000,
     matchesCurrentModel:true,
     contextWindow:200_000,
    },
   },
  },
 });

 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{
  tree=Renderer.create(
   <ThemeContext.Provider value={tokens.light}>
    <WorkQueueSheet open workstation="desk" conversationTitle="Roadmap" snapshot={idleWork} contextUsage={measured} ordinaryChat onRetryOutgoing={jest.fn()} onStop={jest.fn()} onClose={jest.fn()}/>
   </ThemeContext.Provider>
  );
 });
 const card=tree.root.findByProps({testID:'work-queue-context-usage'});
 expect(renderText(card)).toContain('Context usage');
 expect(renderText(card)).toContain('Last recorded');
 expect(renderText(card)).toContain('25k / 200k tokens (13%)');
 expect(renderText(card)).toContain('Last recorded turn, not live');
 expect(tree.root.findByProps({testID:'work-queue-context-bar'})).toBeDefined();

 const compacted=buildConversationContextDisplay({
  docs:{'bob.context':{compacted:true,compacting:false,awaitingPostCompactionTurn:true}},
 });
 await act(async()=>{
  tree.update(
   <ThemeContext.Provider value={tokens.light}>
    <WorkQueueSheet open workstation="desk" conversationTitle="Roadmap" snapshot={idleWork} contextUsage={compacted} ordinaryChat={false} onRetryOutgoing={jest.fn()} onStop={jest.fn()} onClose={jest.fn()}/>
   </ThemeContext.Provider>
  );
 });
 const updatedCard=tree.root.findByProps({testID:'work-queue-context-usage'});
 expect(renderText(updatedCard)).toContain('No model turn recorded since compaction');
 expect(tree.root.findAllByProps({testID:'work-queue-context-bar'}).length).toBe(0);

 await act(async()=>{tree.unmount();});
});
