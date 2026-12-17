import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createModels} from '@earendil-works/pi-ai/models';
import {fauxProvider} from '@earendil-works/pi-ai/providers/faux';
import {parseHistoryAfter,searchHistory} from '../src/history-search.js';
import {State} from '../src/state.js';
import {openRuntime,ctx} from '../src/runtime.js';
import {ChatMeta} from '../src/documents.js';

test('parseHistoryAfter parses relative, date, and ISO windows',()=>{
 const now=Date.UTC(2026,11,15,12,0,0);
 assert.equal(parseHistoryAfter('24h',now),now-24*3600_000);
 assert.equal(parseHistoryAfter('7d',now),now-7*86400_000);
 assert.equal(parseHistoryAfter('2026-12-10T00:00:00Z',now),Date.UTC(2026,11,10,0,0,0));
 assert.equal(parseHistoryAfter('invalid',now),undefined);
});

test('searchHistory searches current conversation deeply (>30 entries), supports quoted phrases, after window, and skips pi.reset',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'bob-history-search-'));
 const state=new State(dir);
 const runtime=await openRuntime(state,createModels([fauxProvider()]));
 try{
  const now=Date.now();
  const chat=await runtime.harness.createConversation({
   ownership:{kind:'ownerless'},
   init:async(tx,id)=>{(await tx.doc(ChatMeta,id)).title='Main Bob';},
  },ctx);
  // Write a target message 50 entries deep (beyond old MAX_ENTRIES=30).
  await chat.commit(async tx=>{
   await tx.appendEntry(chat.id,{
    kind:'bob.user',
    data:{text:'Remember the "cobalt turbine" calibration from last week'},
    model:[{role:'user',content:'Remember the "cobalt turbine" calibration from last week',timestamp:now-3600_000}],
   });
   await tx.appendEntry(chat.id,{
    kind:'pi.reset',
    head:'self',
    model:[{role:'user',content:'A new chat started. cobalt turbine should not match reset boilerplate.',timestamp:now-1800_000}],
   });
   for(let i=0;i<45;i++){
    await tx.appendEntry(chat.id,{
     kind:'bob.user',
     data:{text:`Filler turn number ${i}`},
     model:[{role:'user',content:`Filler turn number ${i}`,timestamp:now-1000*(45-i)}],
    });
   }
  },ctx);

  const deep=await searchHistory(runtime,state,{query:'"cobalt turbine"',originConversationId:Number(chat.id)});
  assert.equal(deep.results.length,1);
  assert.equal(deep.results[0]!.id,Number(chat.id));
  assert.equal(deep.results[0]!.current,true);
  assert.equal(deep.results[0]!.kind,'bob.user');
  assert.match(deep.results[0]!.snippet,/cobalt turbine/i);

  // Time window excludes older match
  const recentOnly=await searchHistory(runtime,state,{query:'"cobalt turbine"',originConversationId:Number(chat.id),after:'5m'});
  assert.equal(recentOnly.results.length,0);

  // Zero-match multi-word query returns helpful hint
  const miss=await searchHistory(runtime,state,{query:'quantum banana spacecraft',originConversationId:Number(chat.id)});
  assert.equal(miss.results.length,0);
  assert.ok(miss.hint?.includes('fewer or shorter words'));
 }finally{
  await runtime.close();
  state.close();
  rmSync(dir,{recursive:true,force:true});
 }
});
