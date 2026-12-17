import type {EntryRecord, JsonObject} from '@earendil-works/pi-durable';

export type ModelLookup = {
  getModel(provider: string, modelId: string): {provider: string; id: string; contextWindow?: number} | undefined;
};

export type ContextUsageModel = {
  provider: string;
  modelId: string;
  contextWindow?: number;
};

export type LastRecordedContextUsage = {
  entryId: number;
  provider?: string;
  modelId?: string;
  timestamp?: number;
  /** Prompt/input tokens for that single turn: input + cacheRead + cacheWrite (no double counting). */
  promptTokens: number;
  /** Context footprint for that single turn (prompt + output, matching pi-ai calculateContextTokens). */
  contextTokens: number;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  /** True only when the recorded turn's provider+modelId matches the conversation's current model. */
  matchesCurrentModel: boolean;
  /** Catalog context window in tokens, surfaced only when matchesCurrentModel is true and verified. */
  contextWindow?: number;
};

export type ConversationContextUsage = {
  currentModel?: ContextUsageModel;
  compacted: boolean;
  compactionEntryId?: number;
  compacting: boolean;
  lastRecorded?: LastRecordedContextUsage;
  awaitingPostCompactionTurn: boolean;
};

const EXCLUDED_STOP_REASONS = new Set(['error', 'aborted', 'pending']);

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function positiveWindow(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.trunc(value);
}

function nonNegativeTokenCount(value: unknown, allowUndefined: boolean): number | undefined {
  if (value === undefined) return allowUndefined ? 0 : undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  return Math.trunc(value);
}

function validTimestamp(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.trunc(value);
}

function currentModelFromInput(
  agentModel: {provider?: unknown; modelId?: unknown} | undefined,
  agentDoc: JsonObject | undefined,
  models: ModelLookup,
): ContextUsageModel | undefined {
  const raw = agentModel
    ?? (agentDoc && typeof agentDoc === 'object' && !Array.isArray(agentDoc)
      ? (agentDoc as Record<string, unknown>).model
      : undefined);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const provider = nonEmptyString((raw as Record<string, unknown>).provider);
  const modelId = nonEmptyString((raw as Record<string, unknown>).modelId);
  if (!provider || !modelId) return undefined;
  const catalog = models.getModel(provider, modelId);
  const contextWindow = catalog && catalog.provider === provider && catalog.id === modelId
    ? positiveWindow(catalog.contextWindow)
    : undefined;
  return contextWindow !== undefined ? {provider, modelId, contextWindow} : {provider, modelId};
}

function parseAssistantUsage(rawUsage: unknown): {
  promptTokens: number;
  contextTokens: number;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
} | undefined {
  if (!rawUsage || typeof rawUsage !== 'object' || Array.isArray(rawUsage)) return undefined;
  const u = rawUsage as Record<string, unknown>;
  // pi-ai normalizes all providers so input excludes cacheRead and cacheWrite,
  // cacheWrite already includes cacheWrite1h, and output already includes reasoning/imageOutput.
  const inputTokens = nonNegativeTokenCount(u.input, true);
  const outputTokens = nonNegativeTokenCount(u.output, true);
  const cacheReadTokens = nonNegativeTokenCount(u.cacheRead, true);
  const cacheWriteTokens = nonNegativeTokenCount(u.cacheWrite, true);
  const totalTokens = nonNegativeTokenCount(u.totalTokens, true);
  if (
    inputTokens === undefined ||
    outputTokens === undefined ||
    cacheReadTokens === undefined ||
    cacheWriteTokens === undefined ||
    totalTokens === undefined
  ) {
    return undefined;
  }
  const promptTokens = inputTokens + cacheReadTokens + cacheWriteTokens;
  const componentTotal = promptTokens + outputTokens;
  const contextTokens = Math.max(totalTokens, componentTotal);
  if (!Number.isSafeInteger(promptTokens) || !Number.isSafeInteger(contextTokens) || contextTokens <= 0) {
    return undefined;
  }
  return {promptTokens, contextTokens, inputTokens, cacheReadTokens, cacheWriteTokens, outputTokens};
}

/**
 * Read-only presentation projection of the conversation's last recorded single-turn
 * model context footprint from active context entries and the verified current model.
 * Never reads cumulative pi.usage totals or fabricates live/window numbers.
 */
export function presentContextUsage(input: {
  entries: readonly EntryRecord[];
  agentModel?: {provider?: unknown; modelId?: unknown};
  agentDoc?: JsonObject;
  liveDoc?: JsonObject;
  models: ModelLookup;
}): ConversationContextUsage {
  const currentModel = currentModelFromInput(input.agentModel, input.agentDoc, input.models);
  const compacting = Array.isArray((input.liveDoc as Record<string, unknown> | undefined)?.compactions)
    && ((input.liveDoc as Record<string, unknown>).compactions as unknown[]).length > 0;

  // Active context entries from chat.context() start with the newest head marker (compaction/reset) if any.
  // Any assistant turn at or before the head marker measured pre-compaction context and must not be reused.
  let compactionEntryId: number | undefined;
  for (let i = input.entries.length - 1; i >= 0; i--) {
    const entry = input.entries[i]!;
    if (entry.head !== undefined && typeof entry.id === 'number' && Number.isSafeInteger(entry.id)) {
      compactionEntryId = entry.id;
      break;
    }
  }
  const compacted = compactionEntryId !== undefined;

  let lastRecorded: LastRecordedContextUsage | undefined;
  for (let i = input.entries.length - 1; i >= 0 && lastRecorded === undefined; i--) {
    const entry = input.entries[i]!;
    if (typeof entry.id !== 'number' || !Number.isSafeInteger(entry.id)) continue;
    if (compactionEntryId !== undefined && entry.id <= compactionEntryId) continue;
    if (!Array.isArray(entry.model) || entry.model.length === 0) continue;

    for (let j = entry.model.length - 1; j >= 0; j--) {
      const msg = entry.model[j] as Record<string, unknown> | undefined;
      if (!msg || typeof msg !== 'object' || msg.role !== 'assistant') continue;
      if (typeof msg.stopReason === 'string' && EXCLUDED_STOP_REASONS.has(msg.stopReason)) continue;
      const parsed = parseAssistantUsage(msg.usage);
      if (!parsed) continue;

      const provider = nonEmptyString(msg.provider);
      const modelId = nonEmptyString(msg.responseModel) ?? nonEmptyString(msg.model);
      const timestamp = validTimestamp(msg.timestamp);
      const matchesCurrentModel = Boolean(
        currentModel &&
        provider &&
        modelId &&
        provider === currentModel.provider &&
        modelId === currentModel.modelId,
      );
      const contextWindow = matchesCurrentModel ? currentModel?.contextWindow : undefined;
      lastRecorded = {
        entryId: entry.id,
        ...(provider ? {provider} : {}),
        ...(modelId ? {modelId} : {}),
        ...(timestamp !== undefined ? {timestamp} : {}),
        ...parsed,
        matchesCurrentModel,
        ...(contextWindow !== undefined ? {contextWindow} : {}),
      };
      break;
    }
  }

  return {
    ...(currentModel ? {currentModel} : {}),
    compacted,
    ...(compactionEntryId !== undefined ? {compactionEntryId} : {}),
    compacting,
    ...(lastRecorded ? {lastRecorded} : {}),
    awaitingPostCompactionTurn: compacted && !lastRecorded,
  };
}
