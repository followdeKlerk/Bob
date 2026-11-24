# Deferred eligibility boundary: offline rejection evidence

**Verdict: reject the filtered-native-search approach for production integration. No activation.**

This isolated synthetic prototype improves on `deferred-pilot.ts`: it filters the public native search tool's candidate list to an explicit eligible set intersected with the conversation's **original** `modelTools` policy. It separately checks exact synthetic execution grants in a native tool hook and at tool execution. Discovery never grants execution permission. Stable-scope cases pass, but this is **not a safe dynamic eligibility boundary**.

## Decisive failure

A deterministic latch in public `ToolTask.afterTool` pauses a successful native search result before its `control.addTools` reaches generation. While paused, the fixture commits:

```json
{"tools":{"remove":["eligible_read"]},"modelTools":{"remove":["eligible_read"]}}
```

It also revokes the separate synthetic execution grant. After releasing the latch, native generation applies the already-produced control, leaving:

```json
{"tools":{"remove":[]},"modelTools":{"add":["eligible_read"]}}
```

The **actual next serialized provider request offers `eligible_read`**. An attempted execution is still denied by the independent revoked grant; the fixture performs no read/effect. This distinguishes direct-schema policy failure from execution authorization. No permission bypass in Bob's production tools is claimed.

A second diagnostic shows that an immutable original-selection snapshot is insufficient even without concurrency: a later idle `modelTools.remove` is not represented in that snapshot, and the next search lifts the new removal. Simply reading current committed policy in another hook would address that idle case but leave the result-to-commit race.

## Public API approach and sequencing

- Public `createToolSearchTool()` retains native ranking, text, details and controls. A spreadable `ToolExecutionApi` wrapper replaces only `agent().deferred` with the eligible intersection. No dependency/private implementation edits.
- A disposable conversation-scoped `defineDoc` stores original direct selection, explicit discovery eligibility and independent exact execution grants. Its fork policy is `initial`, with empty defaults.
- Public `beforeTool` blocks absent grants. Each synthetic read checks again in its own implementation. Native code mode nested calls traverse the same hook. These checks **do not claim atomic real-world permission/effect semantics**.
- Public `GenerationTask.beforeProviderRequest` observes the already-built adapter payload. The actual Pi AI OpenAI-completions adapter serializes through an inert `fetch`; it does not use a faux pre-serialization request as wire evidence.
- Observed order: request preparation → provider hook → transport → tool hook → filtered native search → result hook → settlement → generation applies `addTools` → next serialized request.

Installed Durable 1.5.1 implementation inspection explains the diagnostic: `finishToolRound` collects controls, runs `afterTools`, then invokes `addTools` inside its commit; `addTools` removes conflicting `tools.remove` entries and lifts `modelTools.remove`. Tool-result and round hooks precede that transaction. A provider-payload filter would hide schemas, not repair persisted enabled/callable scope. **The tested hook/filter approach cannot make this update conditional on current policy.** This is not a proof that every possible public-API redesign is impossible: a replacement loader using `api.commit`, host admission serialization, explicit versioned authority, or upstream conditional loading would require a separate design and tests. None is activated or claimed safe here.

## Acceptance evidence

The executable assertions cover:

- Initial deferred target hidden on wire but nested-callable with exact execution grant; code mode execution does not itself load the direct schema.
- Native discovery loads exactly the permitted target; its direct execution returns only `PUBLIC_SYNTHETIC_VALUE`.
- Another enabled deferred tool stays in native callable scope but cannot be discovered through the wrapper; attempted nested execution without its own grant is blocked.
- Explicit `modelTools` arrays and removals remain byte-for-byte unchanged in stable discovery probes; explicitly selected deferred tools remain offered.
- Exact enabled `tools`, extension exclusions and `callers: ['tools']` constrain native discovery.
- Absent, granted and revoked exact execution permission: respectively deny, execute once, deny. Loading alone never grants authority.
- Completed SQLite close/reopen preserves eligibility and loaded schema.
- Idle enabled-tool removal remains respected by discovery and actual serialized payloads.
- A public conversation fork can inherit a native direct schema, but does not inherit synthetic permission; execution fails closed. This is a fork child, **not** Bob's task-owned delegation flow.
- Idle direct-policy changes and in-flight scope revocation remain explicit rejection cases, not silently normalized into passes.

`deferred-eligibility-report.json` contains results, hook event order, exact byte counts, and **raw serialized JSON bodies** under `serializedRequests` for the initial request, successful discovery/execution continuation, and revocation race. Everything in those bodies is synthetic public fixture content.

## Measurements

Both first-request arms install search and code mode. The eager arm exposes the two model-callable synthetic read tools; the deferred arm marks **all three synthetic reads**, including the nested-only tool, deferred. This measures this fixture's catalog, not a single production tool or the full Bob runtime.

| Request | UTF-8 serialized bytes | Tool-array JSON bytes |
|---|---:|---:|
| Eager first | 4,795 | 3,819 |
| Deferred first | 3,507 | 3,329 |
| Discovery request after initial/code-mode history | 4,006 | 3,329 |
| Continuation offering loaded target | 4,644 | 3,572 |
| Continuation after permitted direct execution | 4,857 | 3,572 |

First-request reduction: **1,288 bytes**. The three successful discovery/execution requests total **13,507 request bytes**; they include prior history and are not a fair eager whole-task comparator. No lower whole-task cost, latency, quality or full-runtime percentage is asserted. Network calls: **0**; paid model calls: **0**; actual provider charge: **0**. Tokens were not measured. Raw system text/code-mode changes also contribute to request deltas.

## Reproduce and checks

```sh
node --import tsx tools/deferred-eligibility.ts tools/deferred-eligibility-report.json
node_modules/.bin/tsc --ignoreConfig --noEmit --module nodenext --moduleResolution nodenext --target es2023 --skipLibCheck tools/deferred-eligibility.ts test/deferred-eligibility.test.ts
node --import ./test/runner-environment.mjs --import tsx --import ./test/environment.mjs --test test/deferred-eligibility.test.ts test/deferred-pilot.test.ts test/context-baseline.test.ts test/codemode.test.ts
```

All 16 targeted tests passed, including the original pilot, context baseline and code-mode regressions. Targeted TypeScript check passed. No full build/suite or deployment was performed. The CLI also ran successfully and generated the report. `fetch` is overridden temporarily, so execute this harness serially in its own process; separate Node test-file processes isolate it. Disposable SQLite directories and the native sandbox are closed and removed.

## Remaining gaps / ownership

Only new `tools/deferred-eligibility*` and `test/deferred-eligibility*` files are owned. Existing dirty/concurrent sources, prior pilot/baseline artifacts and production composition are untouched. No credentials, live user state, paid inference, dependency installation, schema migration, deployment or restart.

This is an ownerless public Durable experiment, not authenticated Bob/mobile/subagent composition. No crash-in-flight, task-owned child, compaction, provider retry, dynamic registry replacement, multi-process race or other adapter proof. Extension changes can remove hooks; synthetic tool-local checks are not a general solution for unwrapped production tools. Reject production activation until authority, dynamic scope, atomic loading and actual Bob composition are designed and verified together.
