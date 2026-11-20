import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createModels } from '@earendil-works/pi-ai/models';
import type { TranscriptContext } from '@earendil-works/pi-ai';
import { fauxProvider, fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { State } from '../src/state.js';
import { openRuntime, ctx } from '../src/runtime.js';
import { serve } from '../src/server.js';
import { createAgentProfile } from '../src/agent-profiles.js';
import { AgentRunLedger } from '../src/agent-run-ledger.js';

test('production Agents compose authenticated HTTP dispatch and native child phone handoff', { timeout: 30_000 }, async () => {
  const dir = mkdtempSync(join(process.env.TMPDIR!, 'bob-agents-production-'));
  const state = new State(dir);
  const models = createModels();
  const faux = fauxProvider({ tokensPerSecond: 100_000 });
  models.setProvider(faux.provider);
  state.set('model', { provider: 'faux', modelId: 'faux-1' });
  const runtime = await openRuntime(state, models);
  const app = await serve(state, { port: 0, runtime });
  const device = state.pair(state.invite().token, 'owner');
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}/v1/`;
  const headers = { authorization: `Bearer ${device.credential}`, 'x-bob-backend': state.id, 'content-type': 'application/json' };
  async function json(path: string, input?: unknown) {
    const response = await fetch(base + path, { headers, ...(input === undefined ? {} : { method: 'POST', body: JSON.stringify(input) }), signal: AbortSignal.timeout(20_000) });
    const body = await response.text();
    assert.ok(response.ok, `${path}: ${response.status} ${body}`);
    return JSON.parse(body);
  }
  try {
    const profile = await createAgentProfile(runtime.library, { name: 'Location helper', purpose: 'Find local places', instructions: 'Use fresh device location when needed.', wisp: { variant: 'orbit', palette: 'sage' } });
    const work = 'get a fresh location fix';
    let childSawFix = false, childSawCatalogue = false;
    faux.setResponses(Array.from({ length: 12 }, () => (context: TranscriptContext) => {
      const last = context.messages.findLast(m => m.role !== 'system');
      if (last?.role === 'user' && typeof last.content === 'string' && last.content.startsWith('Delegate location now')) {
        return fauxAssistantMessage([fauxToolCall('agent_dispatch', { profileId: profile.id, message: work })], { stopReason: 'toolUse' });
      }
      if (last?.role === 'user' && last.content === work) {
        return fauxAssistantMessage([fauxToolCall('agent_catalogue', {})], { stopReason: 'toolUse' });
      }
      if (last?.role === 'toolResult' && last.toolName === 'agent_catalogue') {
        const text = JSON.stringify(last.content);
        childSawCatalogue = text.includes(profile.id) && text.includes(profile.purpose) && !text.includes(profile.instructions);
        return fauxAssistantMessage([fauxToolCall('phone_location', { purpose: 'Find local places for owner' })], { stopReason: 'toolUse' });
      }
      if (last?.role === 'toolResult' && last.toolName === 'phone_location') {
        childSawFix = JSON.stringify(last.content).includes('12.345');
        return fauxAssistantMessage([fauxToolCall('render_visual', {title:'Agent visual',html:'<p>Fixture</p>'})],{stopReason:'toolUse'});
      }
      return fauxAssistantMessage('done');
    }));
    const { id } = await json('chats', { title: 'Agents integration', model: { provider: 'faux', modelId: 'faux-1' } });
    await json('location/availability', { enabled: true });
    await json(`chats/${id}/messages`, { requestId: randomUUID(), text: 'Delegate location now', mode: 'followUp', allowSubagents: true });
    const pending = await json('location/poll');
    assert.equal(pending.requests.length, 1);
    const active = await json(`chats/${id}`);
    const childId = active.view.docs['bob.saved-agents'][0].conversationId;
    assert.notEqual(childId,id);
    assert.equal(active.view.docs['bob.saved-agents'][0].status,'working');
    await json('location/response', { id: pending.requests[0].id, status: 'ok', fix: { latitude: 12.345, longitude: 67.89, accuracyMeters: 8, capturedAt: Date.now(), ageMs: 0, permission: 'precise', mock: true } });
    let settled = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      const ledger = await runtime.harness.snapshot(AgentRunLedger, id, ctx);
      if (Object.values(ledger?.root?.edges ?? {}).some(edge => edge.status === 'settled')) { settled = true; break; }
      await delay(50);
    }
    assert.equal(settled, true, 'native reporter did not settle');
    assert.equal(childSawCatalogue, true, 'task-owned child did not discover sanitized saved-Agent summaries');
    assert.equal(childSawFix, true, 'task-owned child did not receive the fake fix');
    const surfaces=await json(`chats/${id}/ui`);
    assert.equal(surfaces.length,1);assert.equal(surfaces[0].conversationId,childId);
    const opened=await json(`chats/${childId}/ui/${surfaces[0].id}/open`,{});
    assert.equal(opened.kind,'visual');assert.match(opened.html,/Fixture/);
    await assert.rejects(json(`chats/${id}/ui/${surfaces[0].id}/open`,{}),/404/);

    const nested=await createAgentProfile(runtime.library,{name:'Nested watcher',purpose:'Wait for the fake phone',instructions:'Request a location fix.',wisp:{variant:'spark',palette:'blue'}});
    faux.setResponses(Array.from({length:20},()=> (context:TranscriptContext)=>{
      const last=context.messages.findLast(m=>m.role!=='system');
      if(last?.role==='user'&&typeof last.content==='string'&&last.content.startsWith('Start cancellable work'))return fauxAssistantMessage([fauxToolCall('agent_dispatch',{profileId:profile.id,message:'delegate cancellable work'})],{stopReason:'toolUse'});
      if(last?.role==='user'&&last.content==='delegate cancellable work')return fauxAssistantMessage([fauxToolCall('agent_dispatch',{profileId:nested.id,message:'wait for fake phone'})],{stopReason:'toolUse'});
      if(last?.role==='user'&&last.content==='wait for fake phone')return fauxAssistantMessage([fauxToolCall('phone_location',{purpose:'Cancellable fake location'})],{stopReason:'toolUse'});
      return fauxAssistantMessage('paused');
    }));
    await json(`chats/${id}/messages`,{requestId:randomUUID(),text:'Start cancellable work',mode:'followUp',allowSubagents:true});
    const blocked=await json('location/poll');assert.equal(blocked.requests.length,1);
    const running=(await runtime.harness.snapshot(AgentRunLedger,id,ctx))!.root!;
    assert.deepEqual(Object.values(running.edges).map(e=>e.depth).sort(),[1,2]);
    await json(`chats/${id}/stop`,{scope:'tree'});
    const stopped=(await runtime.harness.snapshot(AgentRunLedger,id,ctx))!.root!;
    assert.equal(stopped.revoked,true);
    assert.ok(Object.values(stopped.edges).every(e=>e.status==='cancelled'));
    for(const edge of Object.values(stopped.edges)){
      for(const task of [edge.anchor,edge.reporter])assert.equal((await runtime.harness.commit(tx=>tx.task(task!),ctx))?.state.status,'terminal');
      assert.equal(await runtime.harness.commit(tx=>tx.submissionByRequest(edge.parent,`agent-run-report:${edge.reporter}`),ctx),undefined);
    }
    await assert.rejects(json('location/response',{id:blocked.requests[0].id,status:'unavailable',reason:'timeout'}),/410/);
  } finally {
    await app.close();
    state.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a placed saved-Agent input resumes after SQLite reopen without duplicate admission', { timeout: 20_000 }, async () => {
  const dir = mkdtempSync(join(process.env.TMPDIR!, 'bob-agents-restart-'));
  const opened: { close(): Promise<void> }[] = [];
  async function start(response: import('@earendil-works/pi-ai/providers/faux').FauxResponseFactory) {
    const state = new State(dir), models = createModels(), faux = fauxProvider({ tokensPerSecond: 100_000 });
    state.set('model', { provider: 'faux', modelId: 'faux-1' });
    models.setProvider(faux.provider);
    faux.setResponses(Array.from({ length: 20 }, () => response));
    const runtime = await openRuntime(state, models), app = await serve(state, { port: 0, runtime });
    let closed = false;
    const result = { state, runtime, app, async close() { if (!closed) { closed = true; await app.close(); state.close(); } } };
    opened.push(result);
    return result;
  }
  const entered = Promise.withResolvers<void>();
  let profileId = '';
  try {
    const a = await start(async (context, options) => {
      const last = context.messages.findLast(m => m.role !== 'system');
      if (last?.role === 'user' && typeof last.content === 'string' && last.content.startsWith('Start persisted dispatch')) {
        return fauxAssistantMessage([fauxToolCall('agent_dispatch', { profileId, message:'persistent child work' })], { stopReason:'toolUse' });
      }
      if (last?.role === 'user' && last.content === 'persistent child work') {
        const signal = options?.signal;
        assert.ok(signal);
        entered.resolve();
        if (!signal.aborted) await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once:true }));
        throw signal.reason ?? Error('closed fixture');
      }
      return fauxAssistantMessage('root parked');
    });
    profileId = (await createAgentProfile(a.runtime.library, { name:'Restart fixture', purpose:'Recover work', instructions:'Complete after reopen.', wisp:{ variant:'classic', palette:'blue' } })).id;
    const device = a.state.pair(a.state.invite().token, 'owner');
    async function post(path:string, input:unknown) {
      const r = await fetch(`http://127.0.0.1:${(a.app.server.address() as {port:number}).port}/v1/${path}`, {
        method:'POST', headers:{ authorization:`Bearer ${device.credential}`, 'x-bob-backend':a.state.id, 'content-type':'application/json' }, body:JSON.stringify(input), signal:AbortSignal.timeout(3000),
      });
      const body=await r.text();assert.ok(r.ok,body);return JSON.parse(body);
    }
    const { id } = await post('chats', { title:'Restart', model:{ provider:'faux', modelId:'faux-1' } });
    await post(`chats/${id}/messages`, { requestId:randomUUID(), text:'Start persisted dispatch', mode:'followUp', allowSubagents:true });
    await Promise.race([entered.promise, delay(3000, null, { ref:false }).then(() => { throw Error('child was not admitted'); })]);
    const edge = Object.values((await a.runtime.harness.snapshot(AgentRunLedger,id,ctx))!.root!.edges)[0]!;
    const before = await a.runtime.harness.commit(tx=>tx.submissionByRequest(edge.child!,`agent-run-child:${edge.reporter}`),ctx);
    assert.equal(before?.status,'placed');
    await a.close();
    const b = await start(context => fauxAssistantMessage(context.messages.at(-1)?.content==='persistent child work'?'child recovered once':'settled'));
    let settled;
    for(let attempt=0;attempt<80;attempt++){
      settled=Object.values((await b.runtime.harness.snapshot(AgentRunLedger,id,ctx))!.root!.edges)[0];
      if(settled?.status==='settled')break;
      await delay(50);
    }
    assert.equal(settled?.status,'settled');assert.equal(settled.reporter,edge.reporter);
    const after = await b.runtime.harness.commit(async tx=>({input:await tx.submissionByRequest(edge.child!,`agent-run-child:${edge.reporter}`),report:await tx.submissionByRequest(id,`agent-run-report:${edge.reporter}`)}),ctx);
    assert.equal(after.input?.id,before.id);assert.equal(after.input?.status,'done');assert.ok(after.report);
  } finally {
    for(const binding of opened.toReversed())await binding.close();
    rmSync(dir,{recursive:true,force:true});
  }
});
