import {test} from 'node:test';
import assert from 'node:assert/strict';
import {admitDeferredPilot,bytes,payload,runDeferredPilot} from '../tools/deferred-pilot.js';

test('offline deferred pilot refuses all explicit modelTools selections without rewriting them',()=>{
 assert.deepEqual(admitDeferredPilot({}),{productionActivation:false});
 for(const selection of [[],['codemode'],{remove:['skills_list']},{add:['skills_list']},{}]){
  const before=JSON.stringify(selection);
  assert.throws(()=>admitDeferredPilot({modelTools:selection}),/refused/);
  assert.equal(JSON.stringify(selection),before);
 }
 assert.equal(bytes('é🙂'),6);
 const body=JSON.stringify({messages:[{role:'system',content:'é🙂'}],tools:[]});
 assert.equal(payload(body).requestBytes,Buffer.byteLength(body));
 assert.equal(payload(body).systemTextBytes,6);
});

test('native deferred search: wire savings, real skills_list, codemode exclusion, scope, widening and SQLite reopen',{timeout:60000},async()=>{
 const report=await runDeferredPilot(),m=report.measurement;
 assert.equal(report.productionActivation,false);
 assert.equal(report.safeGlobally,false);
 assert.match(report.verdict,/DO NOT activate globally/);
 assert.ok(m.savedRequestBytes>0);
 assert.ok(m.searchInstallationRequestBytes>0);
 assert.equal(m.netFirstRequestBytesSavedIncludingSearch,m.eagerWithoutSearchFirst.requestBytes-m.deferredFirst.requestBytes);
 assert.equal(m.netFirstRequestBytesSavedIncludingSearch,m.savedRequestBytes-m.searchInstallationRequestBytes);
 assert.equal(m.savedRequestBytes,m.eagerFirst.requestBytes-m.deferredFirst.requestBytes);
 assert.ok(m.savedToolsArrayJsonBytes>0);
 assert.ok(m.savedSystemTextBytes>=0,'Native adapter does not add deferred codemode declarations');
 assert.equal(m.deferredFirst.toolNames.includes('skills_list'),false);
 assert.equal(m.loadAndContinuation.length,3);
 assert.equal(m.loadAndContinuation[1].toolNames.includes('skills_list'),true);
 assert.equal(m.reopened.toolNames.includes('skills_list'),true);
 assert.equal(report.boundaries.length,6);
 assert.match(report.boundaries[0].native,/WIDENED.*persisted/);
 assert.match(report.boundaries[1].native,/WIDENED/);
 assert.equal(report.boundaries.filter(row=>row.pilot==='PASS').length,3);
});
