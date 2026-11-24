# Offline native deferred-tool pilot

**Verdict: not safe to activate globally. No production activation or baseline/app edits.**

Durable 1.5.1's public `createToolSearchExtension()` searches enabled deferred tools, not a separate pilot allowlist. Its `control.addTools` intentionally updates the persisted direct-model selection. In this probe:

- An explicit `modelTools: [codemode, tool_search]` leaves `skills_list` callable through codemode. Native search nevertheless adds its direct schema to the next provider request. The widening persists after closing and reopening SQLite.
- `modelTools.remove` is not a hard discovery boundary either: search lifts the explicit removal and exposes the direct schema.
- Search can load another enabled deferred tool, not just the selected real resource tool.
- Exact `tools` and extension scopes hold: excluded tools are not searched. A tool with `callers: ['tools']` remains nested-callable but is not a search candidate or direct model tool.

The isolated pilot admission function refuses **every explicit modelTools filter**, including empty arrays/objects. Diagnostic tests deliberately bypass admission to reproduce native behavior, terminate each probe with an inert response, and never execute a sentinel. This is not an authorization bug claim: native search's documented loading semantics conflict with preserving Bob's existing direct-model selections under a global retrofit. No activation path is wired into Bob.

## Reproduce offline

```sh
node --import tsx tools/deferred-pilot.ts tools/deferred-pilot-report.json
node --import ./test/runner-environment.mjs --import tsx --import ./test/environment.mjs --test test/deferred-pilot.test.ts test/context-baseline.test.ts test/codemode.test.ts
node_modules/.bin/tsc --ignoreConfig --noEmit --module nodenext --moduleResolution nodenext --target es2023 --skipLibCheck tools/deferred-pilot.ts test/deferred-pilot.test.ts
```

The harness uses public Durable/SQLite/codemode APIs and the **real Bob `skills_list` tool**, reading an empty disposable Library. Pi AI's actual OpenAI-completions serializer feeds an in-memory `fetch` mock returning scripted SSE. The mock refuses every other URL; it makes no network/provider calls. Each SQLite database is created in a fresh OS temporary directory and removed. No existing Bob State, credentials, dependency edits, deployment or migrations.

## Provider-visible first payload (UTF-8 bytes)

| Fixture | Serialized request | Tools array JSON | Raw system text |
|---|---:|---:|---:|
| Eager skills_list, no search | 4,423 | 3,407 | 791 |
| Eager skills_list, search installed | 5,070 | 4,054 | 791 |
| Deferred skills_list, search installed | 3,502 | 3,329 | 0 |

Isolating the deferred flag saves **1,568 request bytes**, consisting of 725 fewer tool-array JSON bytes, 791 fewer raw system-text bytes, plus JSON escaping/message-wrapper differences. Native codemode omits deferred tools from its inline declarations, so both surfaces matter. System text is not itself a serialized JSON component; do not expect those two component deltas to sum to the wire delta.

Installing search costs **647 request bytes** here; net first-request saving versus the eager/no-search arm is **921 bytes**. These are exact serialized request-body byte counts, not tokenizer estimates, model usage or billing.

After one initial inert response, discovery/call/final continuation requests are **3,596 / 4,985 / 5,213 bytes**. The tool loads into the second request, the real `skills_list` call succeeds, and reopening preserves the loaded schema (next request: 5,303 bytes, including accumulated history). Deferred tools remain callable from codemode before loading; their inline declaration stays omitted even after direct loading.

## Limits and acceptance evidence

- This is a small synthetic ownerless native harness, **not** the full Bob runtime or authenticated mobile/delegation flow. The separate full-runtime baseline of 36,455 tool / 29,365 system bytes is not used as this fixture's denominator. No global savings percentage is justified.
- No inference, quality, latency, tokenizer, compaction, fork, crash-in-flight, dynamic registry or alternative adapter result is claimed. Reopen tests cover completed conversations only.
- Discovery adds a model round trip and tool history. First-request savings do not establish lower whole-task cost.
- `fetch` is overridden temporarily: execute the pilot serially in its own process.
- The combined regression command passed **14 tests**, including the original context baseline and all existing codemode tests; the focused pilot passed again after adding the no-search arm. Targeted TypeScript checking passed. No full suite/build was run; installed workspace `dist` exports are used unchanged.
- Only `tools/deferred-pilot*` and `test/deferred-pilot*` are owned/changed. Unrelated and concurrent work is preserved.

A future integration needs an explicit discovery allowlist and policy for preserving pre-existing modelTools filters, plus real Bob composition tests. Do not globally mark tools deferred based on this prototype.
