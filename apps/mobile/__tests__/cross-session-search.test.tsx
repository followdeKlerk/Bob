jest.mock('react-native-reanimated',()=>({__esModule:true,default:{View:require('react-native').View,createAnimatedComponent:(component:any)=>component},LinearTransition:{duration:(duration:number)=>({reduceMotion:(reduceMotion:string)=>({duration,reduceMotion})})},ReduceMotion:{System:'system'},cancelAnimation:jest.fn(),useSharedValue:(value:any)=>require('react').useRef({value}).current,useDerivedValue:(fn:any)=>({get value(){return fn();}}),useFrameCallback:()=>require('react').useRef({setActive:jest.fn()}).current,useAnimatedProps:(fn:any)=>fn(),useAnimatedRef:()=>{const ref=require('react').useRef(null);return require('react').useMemo(()=>{const callback:any=(value:any)=>{ref.current=value;};Object.defineProperty(callback,'current',{get:()=>ref.current});return callback;},[]);},measure:()=>null,useAnimatedStyle:(read:any)=>new Proxy({},{get:(_target,key)=>read()[key],ownKeys:()=>Reflect.ownKeys(read()),getOwnPropertyDescriptor:()=>({enumerable:true,configurable:true})}),withSpring:(value:any)=>value,withTiming:(value:any)=>value,Easing:{out:(value:any)=>value,cubic:jest.fn()}}));
jest.mock('react-native-get-random-values',()=>({}));
jest.mock('react-native/Libraries/AppState/AppState',()=>({__esModule:true,default:{currentState:'active',addEventListener:jest.fn(()=>({remove:jest.fn()}))}}));
jest.mock('../global.css',()=>({}));
jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-svg',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-sse',()=>jest.fn(()=>({addEventListener:jest.fn(),close:jest.fn(),open:jest.fn()})));
jest.mock('uuid',()=>({v4:()=>'5aaee20e-e260-4403-80da-b97ce80664a1'}));
jest.mock('../components/ui/button',()=>({Button:require('react-native').Pressable}));
jest.mock('../components/ui/text',()=>({Text:require('react-native').Text,TextClassContext:require('react').createContext(undefined)}));
jest.mock('react-native-safe-area-context',()=>({SafeAreaProvider:require('react-native').View,SafeAreaView:require('react-native').View,useSafeAreaInsets:jest.fn(()=>({top:0,bottom:0,left:0,right:0}))}));
jest.mock('react-native-keychain',()=>({getGenericPassword:jest.fn(async()=>false)}));
jest.mock('@react-native-async-storage/async-storage',()=>{const values=new Map();return{getItem:jest.fn(async(key:string)=>values.get(key)??null),setItem:jest.fn(async(key:string,value:string)=>{values.set(key,value);}),removeItem:jest.fn(async(key:string)=>{values.delete(key);}),getMany:jest.fn(async(keys:string[])=>Object.fromEntries(keys.map(key=>[key,values.get(key)??null]))),setMany:jest.fn(async(items:Record<string,string>)=>{for(const [key,value] of Object.entries(items))values.set(key,value);}),removeMany:jest.fn(async(keys:string[])=>{for(const key of keys)values.delete(key);}),getAllKeys:jest.fn(async()=>Array.from(values.keys())),clear:jest.fn(async()=>values.clear())};});

import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {Text,TextInput} from 'react-native';
import {
 CROSS_SESSION_MAX_RESULTS,
 CROSS_SESSION_MAX_TOTAL_ATTEMPTS,
 CROSS_SESSION_PAGE_LIMIT,
 createCrossSessionSearch,
 runCrossSessionSearchBatch,
 selectEligibleMainSessions,
 summarizeCrossSessionCoverage,
} from '../cross-session-search';
import {MAX_EXTRACTED_TEXT_CHARS} from '../message-search';
import {CrossSessionSearchSheet} from '../components/cross-session-search-sheet';
import {AgentsScreen} from '../components/agents-screen';
import {ThemeContext,tokens} from '../theme-context';
import type {AgentSession} from '../use-agent-overview';

const allText=(root:Renderer.ReactTestInstance)=>root.findAllByType(Text).map(node=>React.Children.toArray(node.props.children).filter(child=>typeof child==='string'||typeof child==='number').join('')).join(' ');
const buttonByLabel=(root:Renderer.ReactTestInstance,label:string)=>root.findAll(node=>node.props?.accessibilityLabel===label&&typeof node.props?.onPress==='function')[0];
const byTestId=(root:Renderer.ReactTestInstance,testID:string)=>root.findAll(node=>node.props?.testID===testID)[0];

const BACKEND_ID='11111111-1111-4111-8111-111111111111';
const OTHER_BACKEND_ID='22222222-2222-4222-8222-222222222222';

function makeSession(id:number,title:string,overrides:Partial<AgentSession>={}):AgentSession{
 return {
  conversationId:id,
  title,
  status:'idle',
  agents:[],
  presentation:{agentName:'Bob',wisp:{variant:'classic',palette:'sage'},updatedAt:1700000000000+id*1000},
  ...overrides,
 };
}

function makeHistoryPage(backendId:string,conversationId:number,items:any[],next?:string){
 return {
  backendId,
  conversationId,
  coverage:'stored-entries' as const,
  items,
  ...(next?{next}:{}),
 };
}

test('selectEligibleMainSessions keeps only eligible main sessions per filter and excludes children/hidden/trash',()=>{
 const mixed:AgentSession[]=[
  makeSession(1,'Active chat',{agents:[{name:'Helper',conversationId:999,status:'working'}]}),
  makeSession(2,'Archived chat',{archived:true}),
  makeSession(3,'Trashed chat',{trashed:true}),
  makeSession(4,'Pinned active',{pinned:true}),
  makeSession(1,'Duplicate active'),
  makeSession(0,'Invalid zero'),
 ];

 expect(selectEligibleMainSessions(mixed,'all').map(s=>s.conversationId)).toEqual([4,1]);
 expect(selectEligibleMainSessions(mixed,'archived').map(s=>s.conversationId)).toEqual([2]);
 expect(selectEligibleMainSessions(mixed,'trash').map(s=>s.conversationId)).toEqual([3]);
});

test('runCrossSessionSearchBatch paginates empty pages with cursor, extracts only visible text, and guards repeated cursors',async()=>{
 const sessions=[makeSession(10,'Release notes')];
 const paths:string[]=[];
 const request=jest.fn(async(path:string)=>{
  paths.push(path);
  if(path===`chats/10/history?limit=${CROSS_SESSION_PAGE_LIMIT}`){
   // Empty items page WITH next cursor must still paginate!
   return makeHistoryPage(BACKEND_ID,10,[],'cursor-2');
  }
  if(path===`chats/10/history?limit=${CROSS_SESSION_PAGE_LIMIT}&cursor=cursor-2`){
   return makeHistoryPage(BACKEND_ID,10,[
    {id:101,kind:'pi.assistant',model:[
     {role:'assistant',timestamp:1700000500000,content:[
      {type:'thinking',thinking:'secret deploy token'},
      {type:'toolCall',name:'bash',arguments:{cmd:'deploy-secret'}},
      {type:'text',text:'Deploy checklist verified for Android release.'},
     ]},
     {role:'toolResult',toolCallId:'t1',content:'raw tool output deploy-secret'},
    ]},
    {id:102,kind:'bob.user',data:{text:'Please confirm deploy checklist before tagging'}},
   ],'cursor-3');
  }
  if(path===`chats/10/history?limit=${CROSS_SESSION_PAGE_LIMIT}&cursor=cursor-3`){
   // Repeated cursor must stop with error instead of looping forever.
   return makeHistoryPage(BACKEND_ID,10,[],'cursor-2');
  }
  throw new Error('Unexpected path '+path);
 });

 const initial=createCrossSessionSearch({
  backendId:BACKEND_ID,
  scope:`${BACKEND_ID}\0https://b1.ts.net`,
  filter:'all',
  query:'deploy checklist',
  sessions,
  hasMoreSessions:false,
 });

 // Batch 1 (batchSize=1): hits empty page with cursor-2 -> NOT exhausted, canContinue=true
 const step1=await runCrossSessionSearchBatch(initial,request,{batchSize:1});
 expect(paths[0]).toBe(`chats/10/history?limit=${CROSS_SESSION_PAGE_LIMIT}`);
 expect(paths[0]).not.toContain('query=');
 expect(step1.matches).toEqual([]);
 const cov1=summarizeCrossSessionCoverage(step1);
 expect(cov1.canContinue).toBe(true);
 expect(cov1.sessionsWithOlderHistory).toBe(1);
 expect(cov1.caveats.join(' ')).toContain('Older messages not yet searched');

 // Batch 2 (batchSize=1): finds both visible matches, skips thinking/tool payloads
 const step2=await runCrossSessionSearchBatch(step1,request,{batchSize:1});
 expect(step2.matches.map(m=>({conversationId:m.conversationId,entryId:m.entryId,role:m.role}))).toEqual([
  {conversationId:10,entryId:101,role:'assistant'},
  {conversationId:10,entryId:102,role:'user'},
 ]);

 // Verify thinking/toolCall/toolResult text is never matched
 const secretSearch=createCrossSessionSearch({
  backendId:BACKEND_ID,
  scope:`${BACKEND_ID}\0https://b1.ts.net`,
  filter:'all',
  query:'deploy-secret',
  sessions,
  hasMoreSessions:false,
 });
 const secretResult=await runCrossSessionSearchBatch(secretSearch,async path=>{
  if(!path.includes('cursor='))return makeHistoryPage(BACKEND_ID,10,[
   {id:201,kind:'pi.assistant',model:[
    {role:'assistant',content:[{type:'thinking',thinking:'deploy-secret'},{type:'toolCall',name:'bash',arguments:{cmd:'deploy-secret'}},{type:'text',text:'Clean reply.'}]},
    {role:'toolResult',toolCallId:'t2',content:'deploy-secret'},
   ]},
  ]);
  return makeHistoryPage(BACKEND_ID,10,[]);
 });
 expect(secretResult.matches).toEqual([]);

 // Batch 3 (batchSize=1): repeated cursor guard triggers cleanly without losing step2 matches
 const step3=await runCrossSessionSearchBatch(step2,request,{batchSize:1});
 expect(step3.matches).toHaveLength(2);
 expect(step3.sessions[0].error).toBe('Repeated history cursor');
 expect(summarizeCrossSessionCoverage(step3).canContinue).toBe(false);
});

test('runCrossSessionSearchBatch performs round-robin bounded batches, guards backend/chat mismatch, and enforces result cap',async()=>{
 const sessions=[
  makeSession(1,'Alpha'),
  makeSession(2,'Beta'),
  makeSession(3,'Gamma'),
  makeSession(4,'Delta'),
 ];
 const requestedIds:number[]=[];
 const request=jest.fn(async(path:string)=>{
  const match=path.match(/^chats\/(\d+)\/history/);
  const id=Number(match?.[1]);
  requestedIds.push(id);
  if(id===2){
   // Wrong backendId -> must be rejected without leaking entries!
   return makeHistoryPage(OTHER_BACKEND_ID,2,[{id:20,kind:'bob.user',data:{text:'needle leaked'}}]);
  }
  if(id===3){
   // Secret-bearing network failure on one session -> must never leak raw error string, other sessions still succeed
   throw new Error('Network unreachable https://workstation.ts.net/chats/3?token=sk-secret-999 Bearer eyJ-secret');
  }
  if(!path.includes('cursor=')){
   return makeHistoryPage(BACKEND_ID,id,[{id:id*10,kind:'bob.user',data:{text:`needle in session ${id} page 1`}}],`c-${id}-2`);
  }
  return makeHistoryPage(BACKEND_ID,id,[{id:id*10+1,kind:'bob.user',data:{text:`needle in session ${id} page 2`}}]);
 });

 const initial=createCrossSessionSearch({
  backendId:BACKEND_ID,
  scope:`${BACKEND_ID}\0https://b1.ts.net`,
  filter:'all',
  query:'needle',
  sessions,
  hasMoreSessions:true,
 });

 // Batch 1 of size 2 -> scans only first 2 sessions (4 and 3? sorted by updatedAt desc: 4, 3, 2, 1)
 const batch1=await runCrossSessionSearchBatch(initial,request,{batchSize:2});
 expect(requestedIds).toEqual([4,3]);
 expect(batch1.matches.map(m=>m.conversationId)).toEqual([4]);
 const cov1=summarizeCrossSessionCoverage(batch1);
 expect(cov1.unscannedSessions).toBe(2);
 expect(cov1.failedSessions).toBe(1);
 expect(cov1.hasMoreSessions).toBe(true);
 expect(cov1.canContinue).toBe(true);
 expect(cov1.caveats.join(' ')).toContain('More sessions on this workstation are not loaded yet');
 expect(cov1.caveats.join(' ')).toContain('2 listed sessions are not searched yet');

 // Batch 2 of size 2 -> scans remaining 2 sessions (2 fails mismatch, 1 succeeds)
 const batch2=await runCrossSessionSearchBatch(batch1,request,{batchSize:2});
 expect(requestedIds).toEqual([4,3,2,1]);
 expect(batch2.matches.map(m=>m.conversationId)).toEqual([4,1]);
 expect(batch2.sessions.find(s=>s.session.conversationId===2)?.errorCode).toBe('identity_mismatch');
 expect(batch2.sessions.find(s=>s.session.conversationId===2)?.error).toBe('History identity mismatch');
 expect(batch2.sessions.find(s=>s.session.conversationId===3)?.errorCode).toBe('network');
 expect(batch2.sessions.find(s=>s.session.conversationId===3)?.error).toBe('Workstation unreachable');
 expect(JSON.stringify(batch2)).not.toContain('sk-secret-999');
 expect(JSON.stringify(batch2)).not.toContain('eyJ-secret');
 expect(JSON.stringify(batch2)).not.toContain('workstation.ts.net');
 expect(summarizeCrossSessionCoverage(batch2).errorNextStep).toContain('try Search again');

 // Batch 3 -> round-robins to page 2 of sessions 4 and 1
 const batch3=await runCrossSessionSearchBatch(batch2,request,{batchSize:2});
 expect(requestedIds).toEqual([4,3,2,1,4,1]);
 expect(batch3.matches.map(m=>m.entryId)).toEqual([40,10,41,11]);
 expect(summarizeCrossSessionCoverage(batch3).canContinue).toBe(false);

 // Result cap check
 const manyItems=Array.from({length:CROSS_SESSION_MAX_RESULTS+5},(_,idx)=>({
  id:idx+1,
  kind:'bob.user',
  data:{text:`cap-needle item ${idx+1}`},
 }));
 const capped=await runCrossSessionSearchBatch(
  createCrossSessionSearch({backendId:BACKEND_ID,scope:`${BACKEND_ID}\0e`,filter:'all',query:'cap-needle',sessions:[makeSession(9,'Huge')],hasMoreSessions:false}),
  async()=>makeHistoryPage(BACKEND_ID,9,manyItems,'more-cursor'),
 );
 expect(capped.matches).toHaveLength(CROSS_SESSION_MAX_RESULTS);
 expect(capped.resultCapReached).toBe(true);
 expect(summarizeCrossSessionCoverage(capped).canContinue).toBe(false);
});

test('runCrossSessionSearchBatch respects AbortSignal cancellation cleanly',async()=>{
 const controller=new AbortController();
 const sessions=[makeSession(1,'One'),makeSession(2,'Two')];
 const request=jest.fn(async(path:string,signal?:AbortSignal)=>{
  if(path.includes('chats/2/')){
   return makeHistoryPage(BACKEND_ID,2,[{id:1,kind:'bob.user',data:{text:'hello match'}}]);
  }
  return await new Promise((_,reject)=>{
   signal?.addEventListener('abort',()=>reject(new Error('Aborted')));
  });
 });

 const initial=createCrossSessionSearch({backendId:BACKEND_ID,scope:`${BACKEND_ID}\0e`,filter:'all',query:'hello',sessions,hasMoreSessions:false});
 const pending=runCrossSessionSearchBatch(initial,request,{
  signal:controller.signal,
  onProgress:state=>{
   if(state.pagesFetched===1)controller.abort();
  },
 });
 const result=await pending;
 expect(result.status).toBe('cancelled');
 expect(result.matches).toHaveLength(1);
 // Interrupted session must NOT be marked as failed.
 expect(result.sessions.find(s=>s.session.conversationId===1)?.error).toBeUndefined();
});

test.each(['light','dark'] as const)('%s AgentsScreen cross-session search: zero keystroke network, explicit scan, Continue, truthful Open chat, and scope reset',async scheme=>{
 const sessions=[
  makeSession(11,'Payments refactor'),
  makeSession(12,'Android polish'),
  makeSession(13,'Docs cleanup'),
  makeSession(14,'Voice fixes'),
 ];
 const onOpenSession=jest.fn();
 const requestHistory=jest.fn(async(path:string)=>{
  if(path===`chats/14/history?limit=${CROSS_SESSION_PAGE_LIMIT}`){
   return makeHistoryPage(BACKEND_ID,14,[{id:140,kind:'bob.user',data:{text:'unrelated voice note'}}],'older-14');
  }
  if(path===`chats/13/history?limit=${CROSS_SESSION_PAGE_LIMIT}`){
   return makeHistoryPage(BACKEND_ID,13,[{id:130,kind:'bob.user',data:{text:'unrelated docs note'}}],'older-13');
  }
  if(path===`chats/12/history?limit=${CROSS_SESSION_PAGE_LIMIT}`){
   return makeHistoryPage(BACKEND_ID,12,[
    {id:50,kind:'pi.assistant',model:[{role:'assistant',timestamp:1700000900000,content:[{type:'text',text:'We verified the invoice webhook retry logic.'}]}]},
   ],'older-12');
  }
  if(path===`chats/11/history?limit=${CROSS_SESSION_PAGE_LIMIT}`){
   return makeHistoryPage(BACKEND_ID,11,[
    {id:60,kind:'bob.user',data:{text:'Check invoice webhook timeout settings.'}},
   ],'older-11');
  }
  if(path===`chats/14/history?limit=${CROSS_SESSION_PAGE_LIMIT}&cursor=older-14`){
   return makeHistoryPage(BACKEND_ID,14,[]);
  }
  if(path===`chats/13/history?limit=${CROSS_SESSION_PAGE_LIMIT}&cursor=older-13`){
   return makeHistoryPage(BACKEND_ID,13,[]);
  }
  if(path===`chats/12/history?limit=${CROSS_SESSION_PAGE_LIMIT}&cursor=older-12`){
   return makeHistoryPage(BACKEND_ID,12,[
    {id:40,kind:'bob.user',data:{text:'Earlier invoice webhook note from last week.'}},
   ]);
  }
  if(path===`chats/11/history?limit=${CROSS_SESSION_PAGE_LIMIT}&cursor=older-11`){
   return makeHistoryPage(BACKEND_ID,11,[]);
  }
  throw new Error('Unexpected '+path);
 });

 let tree!:Renderer.ReactTestRenderer;
 const render=(props?:Partial<React.ComponentProps<typeof AgentsScreen>>)=>(
  <ThemeContext.Provider value={tokens[scheme]}>
   <AgentsScreen
    scopeKey={BACKEND_ID}
    workstation="Work PC"
    sessions={sessions}
    hasMore
    filter="all"
    status="idle"
    onSelect={jest.fn()}
    onOpenSession={onOpenSession}
    onBack={jest.fn()}
    onHistoryChange={jest.fn()}
    messageSearch={{backendId:BACKEND_ID,scope:`${BACKEND_ID}\0https://b1.ts.net`,requestHistory}}
    {...props}
   >{null}</AgentsScreen>
  </ThemeContext.Provider>
 );

 await act(async()=>{tree=Renderer.create(render());});

 // Open Sessions search and type a query -> MUST NOT call requestHistory on keystrokes!
 await act(async()=>{buttonByLabel(tree.root,'Open session search').props.onPress();});
 const searchInput=tree.root.findAllByType(TextInput).find(input=>input.props.accessibilityLabel==='Search sessions')!;
 await act(async()=>{searchInput.props.onChangeText('invoice webhook');});
 expect(requestHistory).not.toHaveBeenCalled();

 // Normal title search still works (neither session title matches "invoice webhook")
 expect(allText(tree.root)).toContain('No matching conversations');

 // Explicit "Search messages across sessions" button is visible and launches bounded scan
 const trigger=byTestId(tree.root,'sessions-search-messages-trigger');
 expect(trigger).toBeTruthy();
 await act(async()=>{trigger.props.onPress();});

 expect(requestHistory).toHaveBeenCalled();
 const sheet=byTestId(tree.root,'cross-session-search-sheet');
 expect(sheet).toBeTruthy();
 const text=allText(sheet);
 expect(text).toContain('Android polish');
 expect(text).toContain('Payments refactor');
 expect(text).toContain('invoice webhook');
 expect(tree.root.findAll(node=>typeof node.props?.testID==='string'&&node.props.testID.startsWith('cross-session-match-'))[0].props.accessibilityLabel).toContain('Open chat');
 expect(text).toContain('More sessions on this workstation are not loaded yet');
 expect(text).toContain('Older messages not yet searched');
 expect(text).not.toContain('Earlier invoice webhook note from last week.');

 // Explicit Continue scans remaining older pages and surfaces the older match
 const continueButton=buttonByLabel(sheet,'Continue searching more sessions');
 expect(continueButton).toBeTruthy();
 await act(async()=>{continueButton.props.onPress();});
 expect(allText(byTestId(tree.root,'cross-session-search-sheet'))).toContain('Earlier invoice webhook note from last week.');

 // Match row hint truthfully says it does not jump directly to unloaded messages
 const matchRow=byTestId(tree.root,'cross-session-match-12-50');
 expect(matchRow.props.accessibilityHint).toContain('Does not jump directly to unloaded messages');

 // Editing the query inside the sheet does NOT trigger network calls automatically
 const callsBeforeEdit=requestHistory.mock.calls.length;
 const sheetInput=sheet.findAllByType(TextInput).find(input=>input.props.accessibilityLabel==='Search messages across sessions')!;
 await act(async()=>{sheetInput.props.onChangeText('other query');});
 expect(requestHistory).toHaveBeenCalledTimes(callsBeforeEdit);
 // Restore query and tap match -> opens correct session via existing route
 await act(async()=>{sheetInput.props.onChangeText('invoice webhook');});
 await act(async()=>{matchRow.props.onPress();});
 expect(onOpenSession).toHaveBeenCalledWith(12);

 // Scope switch closes/resets cross-session search cleanly
 await act(async()=>{trigger.props.onPress();});
 await act(async()=>{tree.update(render({scopeKey:OTHER_BACKEND_ID,messageSearch:{backendId:OTHER_BACKEND_ID,scope:`${OTHER_BACKEND_ID}\0https://b2.ts.net`,requestHistory}}));});
 expect(byTestId(tree.root,'cross-session-search-sheet')).toBeUndefined();

 await act(async()=>{tree.unmount();});
});

test('runCrossSessionSearchBatch stops immediately on page.next === target.cursor, bounds total attempts including errors, and surfaces long-text caveat',async()=>{
 // 1) Self-repeating cursor (page.next === target.cursor) stops immediately without re-fetching same cursor
 const cursorPaths:string[]=[];
 const selfLoopRequest=jest.fn(async(path:string)=>{
  cursorPaths.push(path);
  if(!path.includes('cursor='))return makeHistoryPage(BACKEND_ID,50,[{id:1,kind:'bob.user',data:{text:'alpha'}}],'same-cursor');
  return makeHistoryPage(BACKEND_ID,50,[],'same-cursor');
 });
 const loopInit=createCrossSessionSearch({backendId:BACKEND_ID,scope:`${BACKEND_ID}\0e`,filter:'all',query:'alpha',sessions:[makeSession(50,'Loop')],hasMoreSessions:false});
 const loopRes=await runCrossSessionSearchBatch(loopInit,selfLoopRequest,{batchSize:6});
 expect(cursorPaths).toEqual([
  `chats/50/history?limit=${CROSS_SESSION_PAGE_LIMIT}`,
  `chats/50/history?limit=${CROSS_SESSION_PAGE_LIMIT}&cursor=same-cursor`,
 ]);
 expect(loopRes.sessions[0].errorCode).toBe('repeated_cursor');
 expect(loopRes.sessions[0].error).toBe('Repeated history cursor');

 // 2) Total attempts cap includes errors and never leaks secret-bearing error strings
 const manySessions=Array.from({length:CROSS_SESSION_MAX_TOTAL_ATTEMPTS+8},(_,i)=>makeSession(100+i,`Fail ${i}`));
 let failingState=createCrossSessionSearch({backendId:BACKEND_ID,scope:`${BACKEND_ID}\0e`,filter:'all',query:'needle',sessions:manySessions,hasMoreSessions:false});
 const failingRequest=jest.fn(async()=>{
  throw Object.assign(new Error('HTTP 502 from https://secret-host.ts.net/?api_key=leak-123'),{status:502});
 });
 for(let round=0;round<12&&summarizeCrossSessionCoverage(failingState).canContinue;round++){
  failingState=await runCrossSessionSearchBatch(failingState,failingRequest,{batchSize:6});
 }
 expect(failingRequest).toHaveBeenCalledTimes(CROSS_SESSION_MAX_TOTAL_ATTEMPTS);
 expect(failingState.totalAttempts).toBe(CROSS_SESSION_MAX_TOTAL_ATTEMPTS);
 expect(failingState.pageCapReached).toBe(true);
 expect(summarizeCrossSessionCoverage(failingState).canContinue).toBe(false);
 expect(JSON.stringify(failingState)).not.toContain('secret-host.ts.net');
 expect(JSON.stringify(failingState)).not.toContain('leak-123');
 expect(failingState.sessions[0].errorCode).toBe('server');

 // 3) Long-text guard sets honest caveat when a message exceeds MAX_EXTRACTED_TEXT_CHARS
 const longText=`${'x'.repeat(MAX_EXTRACTED_TEXT_CHARS+25)} tail-marker`;
 const longInit=createCrossSessionSearch({backendId:BACKEND_ID,scope:`${BACKEND_ID}\0e`,filter:'all',query:'tail-marker',sessions:[makeSession(60,'Long')],hasMoreSessions:false});
 const longRes=await runCrossSessionSearchBatch(longInit,async()=>makeHistoryPage(BACKEND_ID,60,[{id:601,kind:'bob.user',data:{text:longText}}]));
 expect(longRes.matches).toEqual([]);
 expect(longRes.longMessagesTruncated).toBe(1);
 expect(summarizeCrossSessionCoverage(longRes).caveats.join(' ')).toContain('24,000 characters');

 // 4) Hanging request that ignores AbortSignal still settles on timeout cleanly
 const hangInit=createCrossSessionSearch({backendId:BACKEND_ID,scope:`${BACKEND_ID}\0e`,filter:'all',query:'needle',sessions:[makeSession(70,'Hang')],hasMoreSessions:false});
 const hangRes=await runCrossSessionSearchBatch(hangInit,()=>new Promise(()=>{}),{timeoutMs:15});
 expect(hangRes.status).toBe('error');
 expect(hangRes.errorCode).toBe('timeout');
 expect(hangRes.error).toBe('Request timed out');
 expect(hangRes.errorNextStep).toContain('try Search again');
});

test('CrossSessionSearchSheet prunes stale matches on background archive/removal, guards Continue/Open chat, and aborts on filter change',async()=>{
 const s1=makeSession(11,'Active one');
 const s2=makeSession(12,'Will archive');
 const s3=makeSession(13,'Active three');
 const s4=makeSession(14,'Active four');
 const onOpenSession=jest.fn();
 const onClose=jest.fn();
 const fetchedPaths:string[]=[];
 const requestHistory=jest.fn(async(path:string)=>{
  fetchedPaths.push(path);
  if(path===`chats/14/history?limit=${CROSS_SESSION_PAGE_LIMIT}`)return makeHistoryPage(BACKEND_ID,14,[],'older-14');
  if(path===`chats/13/history?limit=${CROSS_SESSION_PAGE_LIMIT}`)return makeHistoryPage(BACKEND_ID,13,[],'older-13');
  if(path===`chats/12/history?limit=${CROSS_SESSION_PAGE_LIMIT}`){
   return makeHistoryPage(BACKEND_ID,12,[{id:120,kind:'bob.user',data:{text:'shared needle in archived-soon'}}],'older-12');
  }
  if(path===`chats/11/history?limit=${CROSS_SESSION_PAGE_LIMIT}`){
   return makeHistoryPage(BACKEND_ID,11,[{id:110,kind:'bob.user',data:{text:'shared needle in active'}}],'older-11');
  }
  if(path===`chats/14/history?limit=${CROSS_SESSION_PAGE_LIMIT}&cursor=older-14`)return makeHistoryPage(BACKEND_ID,14,[]);
  if(path===`chats/13/history?limit=${CROSS_SESSION_PAGE_LIMIT}&cursor=older-13`)return makeHistoryPage(BACKEND_ID,13,[]);
  if(path===`chats/11/history?limit=${CROSS_SESSION_PAGE_LIMIT}&cursor=older-11`)return makeHistoryPage(BACKEND_ID,11,[]);
  throw new Error('Unexpected '+path);
 });

 let tree!:Renderer.ReactTestRenderer;
 const renderSheet=(props?:Partial<React.ComponentProps<typeof CrossSessionSearchSheet>>)=>(
  <ThemeContext.Provider value={tokens.light}>
   <CrossSessionSearchSheet
    open
    backendId={BACKEND_ID}
    scope={`${BACKEND_ID}\0https://b1.ts.net`}
    filter="all"
    workstation="Work PC"
    sessions={[s1,s2,s3,s4]}
    hasMoreSessions={false}
    initialQuery="shared needle"
    launchToken={1}
    requestHistory={requestHistory}
    onOpenSession={onOpenSession}
    onClose={onClose}
    {...props}
   />
  </ThemeContext.Provider>
 );

 await act(async()=>{tree=Renderer.create(renderSheet());});
 expect(byTestId(tree.root,'cross-session-match-12-120')).toBeTruthy();
 expect(byTestId(tree.root,'cross-session-match-11-110')).toBeTruthy();

 // Background refresh archives session 12 -> stale match disappears immediately!
 const archivedS2=makeSession(12,'Will archive',{archived:true});
 await act(async()=>{tree.update(renderSheet({sessions:[s1,archivedS2,s3,s4]}));});
 expect(byTestId(tree.root,'cross-session-match-12-120')).toBeUndefined();
 expect(byTestId(tree.root,'cross-session-match-11-110')).toBeTruthy();

 // Tapping Continue must ONLY scan still-eligible session 11, never archived session 12
 const continueBtn=buttonByLabel(tree.root,'Continue searching more sessions');
 expect(continueBtn).toBeTruthy();
 await act(async()=>{continueBtn.props.onPress();});
 expect(fetchedPaths.some(p=>p.includes('chats/12/')&&p.includes('older-12'))).toBe(false);
 expect(fetchedPaths.some(p=>p.includes('chats/11/')&&p.includes('older-11'))).toBe(true);

 // Changing filter clears results and aborts any active scan
 let abortedOnFilterChange=false;
 const hangingRequest=jest.fn(async(_path:string,signal?:AbortSignal)=>{
  return await new Promise((_resolve,reject)=>{
   signal?.addEventListener('abort',()=>{abortedOnFilterChange=true;reject(new Error('Aborted'));});
  });
 });
 await act(async()=>{tree.update(renderSheet({sessions:[s1],requestHistory:hangingRequest,launchToken:2}));});
 await act(async()=>{tree.update(renderSheet({sessions:[s1,archivedS2],filter:'archived',requestHistory:hangingRequest,launchToken:2}));});
 expect(abortedOnFilterChange).toBe(true);
 expect(byTestId(tree.root,'cross-session-match-11-110')).toBeUndefined();

 await act(async()=>{tree.unmount();});
});
