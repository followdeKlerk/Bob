# Offline synthetic first-request context baseline

This is a **synthetic, fresh-install baseline**, not a measurement of a live chat or the owner's configured installation. No provider inference, credentials, private library, chat history or phone is used. No deployment/update is performed.

## Reproduce

From the repository root, using the existing dependencies and Node 24.22.1:

```sh
node --import tsx tools/context-baseline.ts /tmp/bob-context-baseline
node --import ./test/runner-environment.mjs --import tsx --import ./test/environment.mjs \
  --test test/context-baseline.test.ts test/prompts.test.ts test/codemode.test.ts
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/tsc --ignoreConfig --noEmit --target ES2023 --module NodeNext \
  --moduleResolution NodeNext --strict --skipLibCheck \
  tools/context-baseline.ts test/context-baseline.test.ts
```

The capture command writes `request.json` and `report.json` into the explicit output directory. It never accepts an existing State directory. Its disposable State is removed after native runtime shutdown. Use a dedicated process: the fail-closed global fetch guard is temporary and process-wide.

The checked-in `context-baseline-request.json` is the complete normalized serialized body, not a reconstructed tool registry or faux-provider context. `context-baseline-report.json` records the breakdown, hashes, dependency version, Node version and relevant source/dist/lockfile hashes. The body is captured by an inert loopback HTTP server **after the real Pi AI OpenAI-completions adapter and SDK serialize it**. The server returns fixed synthetic SSE text, with no tool calls. Native `openRuntime`, `createConversation`, `submit`, and `waitForIdle` own execution and Durable persistence. No alternate state engine, migration-pin changes or SQL rewriting is involved.

The test runs two independent disposable captures and checks their exact normalized wire-body equality, final schema presence, section byte reconciliation, array accounting and removal-delta arithmetic. A collision regression mocks the OS hostname to `read` in the actual runtime, then verifies the complete normalized request is identical to a normal-host capture: the `read` wire tool, codemode declaration and descriptions remain intact, while only the local-peer name becomes `synthetic-host`. It also tests multibyte text and lossless section partitioning. Existing prompt and codemode regressions run alongside it.

### Build provenance

This run used the **already installed/built workspace exports**. Do not mistake current package source text for the actually loaded `dist` implementation. For a future source-revision comparison, have the integration owner run the normal workspace/backend build first, then capture and retain the report hashes. This task did not rebuild other workers' files. The capture uses Bob runtime source through `tsx`, but workspace imports resolve through package exports to `dist`. Durable is 1.5.1. The worktree had unrelated local-model/mobile/feature edits; they were neither modified nor reverted.

### Privacy and determinism

Only fresh disposable state and bundled generic prompts are rendered. Optional integrations are unconfigured. The raw HTTP **body** is captured in memory; request headers (including the dummy auth header) are not retained. Before saving, the generated backend UUID and temporary fixture directory are replaced with fixed synthetic values. Hostname normalization is scoped to the exact fresh-state local-peer record inside `<bob-peer-authority>`; it never performs global hostname substitution. The expected peer-record shape and exactly one replacement are required, otherwise capture fails closed without saving the request. Parsed JSON is serialized with its original field order. No hashes or copies of original host-identity values are saved. Thus the saved body is explicitly **normalized**, not falsely claimed byte-for-byte raw. Raw and normalized byte totals are both reported; they happened to match on this host. Two independent runs had identical normalized bodies. The saved artifact contains no `/home/`, `/tmp/`, bearer header or dummy API key.

The guard rejects fetch requests other than the exact loopback chat-completions endpoint. It is a guard on the exercised adapter/runtime fetch path, **not an OS network sandbox**. The fresh state supplies no network integrations; the test exercises no external service. The hostname is read solely by the existing peer prompt renderer and normalized before persistence; no private host identity is retained.

## Observed baseline

Normalized request SHA-256:

```text
7efadbc5599f9f9e0a37a940d8a94f7332012882f8531d8e1f7a703410a06248
```

All bytes are UTF-8. Estimates below are **ceil(bytes / 4), not tokenizer counts or billed tokens**. The report additionally gives a Unicode-codepoint / 4 estimate. No suitable real tokenizer package was found among installed dependencies; none was installed, and no remote tokenization/inference was attempted. Model chat-template overhead is unknown.

| Component | Bytes | Byte/4 estimate |
| --- | ---: | ---: |
| Entire serialized request body | 66,490 | 16,623 |
| Rendered system text, decoded | 29,365 | 7,342 |
| System message JSON array | 29,829 | 7,458 |
| All messages JSON array (one system, one synthetic user) | 29,904 | 7,476 |
| Final tool schema JSON array, 36 tools | 36,455 | 9,114 |
| Other request fields as a standalone JSON object | 110 | 28 |

These are **different views, not additive buckets**: JSON escaping/wrappers account for differences. Removing the complete `tools` field from this captured body saves exactly 36,464 wire bytes, including its key and comma. That is only an accounting counterfactual, not a usable tool-free/deferred implementation.

The report partitions every system-text byte, including section tags and separating whitespace. Rendered sections:

| Section | Bytes |
| --- | ---: |
| codemode | 11,817 |
| bob-codemode | 1,215 |
| bob-curated-memory | 43 |
| bob-phone-location | 1,170 |
| bob-notes | 705 |
| bob-policy (bundled default soul) | 501 |
| bob-model-identity | 215 |
| bob-resources | 3,160 |
| bob-diagnostics | 486 |
| bob-phone-tools | 1,433 |
| bob-schedules | 1,266 |
| bob-email | 1,486 |
| bob-learning | 871 |
| bob-mcp-connections | 251 |
| bob-visual-data | 1,510 |
| bob-mcp-tools | 537 |
| bob-visual-actions | 1,627 |
| bob-peer-authority | 919 |
| bob-memory | 117 |
| Inter-section whitespace | 36 |

Largest **individual final wire schema objects**, including name/description/parameters:

| Tool | Bytes |
| --- | ---: |
| skill_manage | 4,415 |
| codemode | 2,680 |
| phone | 2,676 |
| render_visual | 2,244 |
| schedules | 1,926 |
| memory | 1,796 |
| notes | 1,785 |
| hindsight_memory | 1,311 |
| edit | 1,179 |
| conversation_history | 1,063 |
| email_read | 975 |
| peer | 900 |

## Implications for a deferred-tool pilot

1. **Measure both schema surfaces.** The final wire `tools` array is 54.8% of request bytes. Separately, the `<codemode>` section contains 23 rendered tool declarations (11,692 bytes including their headings/bodies and the final closing wrapper). Each of these names is also present among direct wire tools. Adding/removing a schema from one surface is not proof it disappeared from the other.
2. **Discovery already exists.** The actual codemode prompt says “Some tools are not listed: find them with `searchTools()`.” Large direct schemas such as `skill_manage` are already absent from the initial codemode declaration list, but remain in the wire tool array. Build on that supported discovery behavior; do not invent another registry or authority layer.
3. **Start with a small, measured schema family.** `skill_manage` alone is 4,415 bytes; `phone`, `render_visual`, and `schedules` total another 6,846. These are sensible candidate accounting targets, not a recommendation to remove essential capabilities blindly. Unconfigured Hindsight tools remain advertised too. A real pilot must preserve discoverability, schema validation, selected-tool boundaries, owner approval and native Durable replay semantics.
4. Keep the existing authorization/policy sections even if schemas become deferred. Do not count policy deletion as a safe deferred-tool saving. Do not confuse available tool count, source registry count, codemode-visible declaration count and final provider-visible schema count.
5. Compare baseline vs pilot using this same capture scenario and adapter, then run functional discovery/invocation/replay/abort/owner-boundary regressions. Add a separately synthetic authenticated-owner scenario before projecting savings onto mobile-owner traffic. Actual model routing quality and latency need a separately authorized evaluation; this artifact proves neither.

## Limits and acceptance evidence

- First request of a new **ownerless native harness** conversation, all seven default modules, empty library, bundled default soul, synthetic text model and user input. Not a mobile admission envelope, saved Agent, delegated worker, existing chat or configured installation. The request has one system and one user message and no prior assistant/tool history.
- OpenAI-completions adapter with explicit synthetic compat settings only. Anthropic, Responses, provider-specific caching/grammar handling and reasoning modes can serialize differently. No claims about their token costs.
- No owner soul, skills, notes, personal memory, custom modules, external MCP catalog, peer network or enabled Hindsight service. Fresh-install maintenance support is unconfigured; a deployed installation may add self-update instructions/tools. Zero/absent sections are not proof that those features have no configured cost.
- No runtime production behavior was changed. The full project test suite, Android build and live-provider tests were not run.
- Final validation after the hostname-collision fix: **13 tests passed, 0 failed, 0 skipped** using the combined command above (new accounting/capture tests plus original prompt/codemode regressions). Root `tsc --noEmit` passed. Explicit owned-file typecheck with `--ignoreConfig` passed. Two preliminary typecheck invocations exposed TS7's required `--ignoreConfig` option and an implicit-any callback in the new test; both were corrected before the final passing run.
