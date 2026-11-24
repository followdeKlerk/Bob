import {test} from 'node:test';
import assert from 'node:assert/strict';
import {directEligible,runDeferredEligibility} from '../tools/deferred-eligibility.js';

test('synthetic direct eligibility preserves explicit arrays/removals without interpreting hiding as permission',()=>{
 for(const selection of [null,undefined,{},[],['codemode'],['eligible_read'],{remove:['eligible_read']},{add:['eligible_read'],remove:['eligible_read']}]){
  const before=JSON.stringify(selection),expected=Array.isArray(selection)?selection.includes('eligible_read'):!selection?.remove?.includes('eligible_read');
  assert.equal(directEligible('eligible_read',selection),expected);
  assert.equal(JSON.stringify(selection),before);
 }
});

test('public native filtered search: actual serialized continuation, exact execution, persisted policy, fail-closed permissions and deterministic rejection evidence',{timeout:60000},async()=>{
 const report=await runDeferredEligibility(),m=report.measurement;
 assert.equal(report.productionActivation,false);assert.match(report.verdict,/REJECT global integration/);
 assert.equal(m.networkCalls,0);assert.equal(m.paidCalls,0);assert.equal(m.actualProviderCost,0);
 assert.equal(Buffer.byteLength(report.serializedRequests.initial),m.deferredFirst.requestBytes);
 for(const [i,body] of report.serializedRequests.discoveryAndExecution.entries())assert.equal(Buffer.byteLength(body),m.continuation[i].requestBytes);
 assert.equal(JSON.parse(report.serializedRequests.discoveryAndExecution[1]).tools.some((t:any)=>t.function.name==='eligible_read'),true);
 assert.ok(m.savedFirstRequestBytes>0);
 assert.equal(m.savedFirstRequestBytes,m.eagerFirst.requestBytes-m.deferredFirst.requestBytes);
 assert.equal(m.deferredFirst.toolNames.includes('eligible_read'),false);
 assert.equal(m.continuation[0].toolNames.includes('eligible_read'),false);
 assert.equal(m.continuation[1].toolNames.includes('eligible_read'),true);
 assert.equal(m.continuation[2].toolNames.includes('eligible_read'),true);
 assert.equal(m.reopened.toolNames.includes('eligible_read'),true);
 assert.equal(m.continuationTotalRequestBytes,m.continuation.reduce((sum:number,r:any)=>sum+r.requestBytes,0));
 const row=(name:string)=>{const found=report.evidence.find(e=>e.case===name);assert.ok(found,name);return found;};
 for(const name of ['discovery and exact execution','other enabled deferred tool','restart','explicit modelTools array','explicit modelTools.remove','tools/extensions/callers scope','permission absent/granted/revoked','idle scope change','fork child'])assert.match(row(name).outcome,/^PASS:/);
 assert.match(row('idle modelTools policy change').outcome,/^REJECT:/);
 const race=row('in-flight scope revocation race');assert.match(race.outcome,/^REJECT:/);
 assert.deepEqual(race.before,{tools:{remove:['eligible_read']},modelTools:{remove:['eligible_read']}});
 assert.deepEqual(race.after,{tools:{remove:[]},modelTools:{add:['eligible_read']}});
 assert.equal(race.wire[1].toolNames.includes('eligible_read'),true);
 assert.match(race.outcome,/execution grant still blocks/);
 assert.deepEqual(report.sequencing.firstEvents.slice(0,2),['beforeProviderRequest','transport']);
});
