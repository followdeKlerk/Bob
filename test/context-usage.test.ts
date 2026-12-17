import test from 'node:test';
import assert from 'node:assert/strict';
import type {EntryRecord} from '@earendil-works/pi-durable';
import {presentContextUsage, type ModelLookup} from '../src/context-usage.js';

function makeModels(entries: Array<{provider: string; id: string; contextWindow?: number}>): ModelLookup {
  return {
    getModel(provider, modelId) {
      return entries.find(m => m.provider === provider && m.id === modelId);
    },
  };
}

function entry(id: number, extra: Partial<EntryRecord> = {}): EntryRecord {
  return {
    id: id as EntryRecord['id'],
    conversationId: 1 as EntryRecord['conversationId'],
    kind: 'pi.assistant',
    ...extra,
  };
}

test('presentContextUsage reports last recorded turn without double counting cacheWrite1h, reasoning, or cumulative turns', () => {
  const models = makeModels([{provider: 'anthropic', id: 'claude-sonnet-4-5', contextWindow: 200_000}]);
  const entries: EntryRecord[] = [
    entry(1, {
      model: [{
        role: 'assistant',
        provider: 'anthropic',
        model: 'claude-sonnet-4-5',
        stopReason: 'stop',
        timestamp: 1000,
        content: [{type: 'text', text: 'First'}],
        usage: {
          input: 1000,
          output: 200,
          cacheRead: 0,
          cacheWrite: 500,
          cacheWrite1h: 500,
          totalTokens: 1700,
          cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0},
        },
      }] as EntryRecord['model'],
    }),
    entry(2, {
      model: [{
        role: 'assistant',
        provider: 'anthropic',
        model: 'claude-sonnet-4-5',
        stopReason: 'stop',
        timestamp: 2000,
        content: [{type: 'text', text: 'Second'}],
        usage: {
          input: 1200,
          output: 800,
          reasoning: 500,
          cacheRead: 38_000,
          cacheWrite: 2000,
          cacheWrite1h: 2000,
          totalTokens: 42_000,
          cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0},
        },
      }] as EntryRecord['model'],
    }),
  ];

  const result = presentContextUsage({
    entries,
    agentModel: {provider: 'anthropic', modelId: 'claude-sonnet-4-5'},
    models,
  });

  assert.equal(result.compacted, false);
  assert.equal(result.awaitingPostCompactionTurn, false);
  assert.deepEqual(result.currentModel, {provider: 'anthropic', modelId: 'claude-sonnet-4-5', contextWindow: 200_000});
  assert.deepEqual(result.lastRecorded, {
    entryId: 2,
    provider: 'anthropic',
    modelId: 'claude-sonnet-4-5',
    timestamp: 2000,
    promptTokens: 41_200,
    contextTokens: 42_000,
    inputTokens: 1200,
    cacheReadTokens: 38_000,
    cacheWriteTokens: 2000,
    outputTokens: 800,
    matchesCurrentModel: true,
    contextWindow: 200_000,
  });
});

test('presentContextUsage skips aborted, error, pending, and malformed usage turns', () => {
  const models = makeModels([{provider: 'openai', id: 'gpt-5', contextWindow: 400_000}]);
  const entries: EntryRecord[] = [
    entry(1, {
      model: [{
        role: 'assistant',
        provider: 'openai',
        model: 'gpt-5',
        stopReason: 'stop',
        content: [],
        usage: {input: 5000, output: 300, cacheRead: 10_000, cacheWrite: 0, totalTokens: 15_300, cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0}},
      }] as EntryRecord['model'],
    }),
    entry(2, {
      model: [{
        role: 'assistant',
        provider: 'openai',
        model: 'gpt-5',
        stopReason: 'aborted',
        content: [],
        usage: {input: 100, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 110, cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0}},
      }] as EntryRecord['model'],
    }),
    entry(3, {
      model: [{
        role: 'assistant',
        provider: 'openai',
        model: 'gpt-5',
        stopReason: 'error',
        content: [],
        usage: {input: 99_999, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 99_999, cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0}},
      }] as EntryRecord['model'],
    }),
    entry(4, {
      model: [{
        role: 'assistant',
        provider: 'openai',
        model: 'gpt-5',
        stopReason: 'stop',
        content: [],
        usage: {input: -5, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 5, cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0}},
      }] as unknown as EntryRecord['model'],
    }),
  ];

  const result = presentContextUsage({entries, agentDoc: {model: {provider: 'openai', modelId: 'gpt-5'}}, models});
  assert.equal(result.lastRecorded?.entryId, 1);
  assert.equal(result.lastRecorded?.contextTokens, 15_300);
  assert.equal(result.lastRecorded?.promptTokens, 15_000);
});

test('presentContextUsage hides pre-compaction usage until a post-compaction assistant turn completes', () => {
  const models = makeModels([{provider: 'anthropic', id: 'claude-sonnet-4-5', contextWindow: 200_000}]);
  const preCompaction = entry(5, {
    model: [{
      role: 'assistant',
      provider: 'anthropic',
      model: 'claude-sonnet-4-5',
      stopReason: 'stop',
      content: [],
      usage: {input: 180_000, output: 1000, cacheRead: 0, cacheWrite: 0, totalTokens: 181_000, cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0}},
    }] as EntryRecord['model'],
  });
  const headMarker = entry(10, {
    kind: 'pi.compaction',
    head: 5 as EntryRecord['id'],
    model: [{role: 'user', content: [{type: 'text', text: 'Summary'}]}] as EntryRecord['model'],
  });

  const beforeNextTurn = presentContextUsage({
    entries: [headMarker, preCompaction],
    agentModel: {provider: 'anthropic', modelId: 'claude-sonnet-4-5'},
    liveDoc: {compactions: [{taskId: 42}]},
    models,
  });
  assert.equal(beforeNextTurn.compacted, true);
  assert.equal(beforeNextTurn.compacting, true);
  assert.equal(beforeNextTurn.awaitingPostCompactionTurn, true);
  assert.equal(beforeNextTurn.lastRecorded, undefined);

  const postCompaction = entry(12, {
    model: [{
      role: 'assistant',
      provider: 'anthropic',
      model: 'claude-sonnet-4-5',
      stopReason: 'stop',
      content: [],
      usage: {input: 12_000, output: 400, cacheRead: 0, cacheWrite: 0, totalTokens: 12_400, cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0}},
    }] as EntryRecord['model'],
  });

  const afterNextTurn = presentContextUsage({
    entries: [headMarker, preCompaction, postCompaction],
    agentModel: {provider: 'anthropic', modelId: 'claude-sonnet-4-5'},
    models,
  });
  assert.equal(afterNextTurn.compacted, true);
  assert.equal(afterNextTurn.awaitingPostCompactionTurn, false);
  assert.equal(afterNextTurn.lastRecorded?.entryId, 12);
  assert.equal(afterNextTurn.lastRecorded?.contextTokens, 12_400);
  assert.equal(afterNextTurn.lastRecorded?.contextWindow, 200_000);
});

test('presentContextUsage omits lastRecorded contextWindow when model changed or responseModel fell back', () => {
  const models = makeModels([
    {provider: 'anthropic', id: 'claude-sonnet-4-5', contextWindow: 200_000},
    {provider: 'openai', id: 'gpt-5', contextWindow: 400_000},
  ]);

  const changed = presentContextUsage({
    entries: [entry(1, {
      model: [{
        role: 'assistant',
        provider: 'anthropic',
        model: 'claude-sonnet-4-5',
        stopReason: 'stop',
        content: [],
        usage: {input: 50_000, output: 500, cacheRead: 0, cacheWrite: 0, totalTokens: 50_500, cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0}},
      }] as EntryRecord['model'],
    })],
    agentModel: {provider: 'openai', modelId: 'gpt-5'},
    models,
  });

  assert.equal(changed.currentModel?.contextWindow, 400_000);
  assert.equal(changed.lastRecorded?.matchesCurrentModel, false);
  assert.equal(changed.lastRecorded?.contextWindow, undefined);

  const fallback = presentContextUsage({
    entries: [entry(1, {
      model: [{
        role: 'assistant',
        provider: 'anthropic',
        model: 'claude-sonnet-4-5',
        responseModel: 'claude-haiku-4-5',
        stopReason: 'stop',
        content: [],
        usage: {input: 50_000, output: 500, cacheRead: 0, cacheWrite: 0, totalTokens: 50_500, cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0}},
      }] as EntryRecord['model'],
    })],
    agentModel: {provider: 'anthropic', modelId: 'claude-sonnet-4-5'},
    models,
  });
  assert.equal(fallback.lastRecorded?.matchesCurrentModel, false);
  assert.equal(fallback.lastRecorded?.contextWindow, undefined);
});
