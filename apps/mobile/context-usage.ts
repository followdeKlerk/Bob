export type ConversationContextStatus =
 | 'measured'
 | 'model-changed'
 | 'model-unknown'
 | 'compacted'
 | 'empty'
 | 'unavailable';

export type ConversationContextDisplay = {
 status: ConversationContextStatus;
 badge: string;
 headline: string;
 detail?: string;
 modelNote?: string;
 footnote: string;
 ratio?: number;
 compacting: boolean;
 compacted: boolean;
};

type ParsedModel = {
 provider: string;
 modelId: string;
 contextWindow?: number;
};

type ParsedLastRecorded = {
 entryId: number;
 provider?: string;
 modelId?: string;
 promptTokens: number;
 contextTokens: number;
 inputTokens: number;
 cacheReadTokens: number;
 cacheWriteTokens: number;
 outputTokens: number;
 matchesCurrentModel: boolean;
 contextWindow?: number;
};

type ParsedContext = {
 currentModel?: ParsedModel;
 compacted: boolean;
 compacting: boolean;
 lastRecorded?: ParsedLastRecorded;
 awaitingPostCompactionTurn: boolean;
};

const EXCLUDED_STOP_REASONS = new Set(['error', 'aborted', 'pending']);

function isRecord(value: unknown): value is Record<string, unknown> {
 return !!value && typeof value === 'object' && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | undefined {
 if (typeof value !== 'string') return undefined;
 const trimmed = value.trim();
 return trimmed.length > 0 ? trimmed : undefined;
}

function nonNegativeInt(value: unknown): number | undefined {
 if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || !Number.isSafeInteger(value)) return undefined;
 return value;
}

function positiveInt(value: unknown): number | undefined {
 const parsed = nonNegativeInt(value);
 return parsed !== undefined && parsed > 0 ? parsed : undefined;
}

function shortModelId(modelId?: string): string | undefined {
 const id = nonEmptyString(modelId);
 if (!id) return undefined;
 const tail = id.includes('/') ? id.slice(id.lastIndexOf('/') + 1) : id;
 return tail.replace(/-\d{8}$/, '');
}

export function formatTokenCount(tokens: number): string {
 if (!Number.isFinite(tokens) || tokens < 0) return '0';
 const n = Math.trunc(tokens);
 if (n < 1000) return String(n);
 if (n < 1_000_000) {
  const k = n / 1000;
  const formatted = k >= 100 ? String(Math.round(k)) : k.toFixed(1).replace(/\.0$/, '');
  return `${formatted}k`;
 }
 const m = n / 1_000_000;
 const formatted = m >= 100 ? String(Math.round(m)) : m.toFixed(1).replace(/\.0$/, '');
 return `${formatted}M`;
}

function parseServerContextDoc(raw: unknown): ParsedContext | undefined {
 if (!isRecord(raw)) return undefined;
 if (typeof raw.compacted !== 'boolean' || typeof raw.compacting !== 'boolean' || typeof raw.awaitingPostCompactionTurn !== 'boolean') {
  return undefined;
 }

 let currentModel: ParsedModel | undefined;
 if (raw.currentModel !== undefined) {
  if (!isRecord(raw.currentModel)) return undefined;
  const provider = nonEmptyString(raw.currentModel.provider);
  const modelId = nonEmptyString(raw.currentModel.modelId);
  if (!provider || !modelId) return undefined;
  let contextWindow: number | undefined;
  if (raw.currentModel.contextWindow !== undefined) {
   contextWindow = positiveInt(raw.currentModel.contextWindow);
   if (contextWindow === undefined) return undefined;
  }
  currentModel = contextWindow !== undefined ? {provider, modelId, contextWindow} : {provider, modelId};
 }

 let lastRecorded: ParsedLastRecorded | undefined;
 if (raw.lastRecorded !== undefined) {
  if (!isRecord(raw.lastRecorded)) return undefined;
  const entryId = nonNegativeInt(raw.lastRecorded.entryId);
  const promptTokens = nonNegativeInt(raw.lastRecorded.promptTokens);
  const contextTokens = positiveInt(raw.lastRecorded.contextTokens);
  const inputTokens = nonNegativeInt(raw.lastRecorded.inputTokens);
  const cacheReadTokens = nonNegativeInt(raw.lastRecorded.cacheReadTokens);
  const cacheWriteTokens = nonNegativeInt(raw.lastRecorded.cacheWriteTokens);
  const outputTokens = nonNegativeInt(raw.lastRecorded.outputTokens);
  if (
   entryId === undefined ||
   promptTokens === undefined ||
   contextTokens === undefined ||
   inputTokens === undefined ||
   cacheReadTokens === undefined ||
   cacheWriteTokens === undefined ||
   outputTokens === undefined ||
   typeof raw.lastRecorded.matchesCurrentModel !== 'boolean'
  ) {
   return undefined;
  }
  let contextWindow: number | undefined;
  if (raw.lastRecorded.contextWindow !== undefined) {
   contextWindow = positiveInt(raw.lastRecorded.contextWindow);
   if (contextWindow === undefined) return undefined;
  }
  const provider = raw.lastRecorded.provider === undefined ? undefined : nonEmptyString(raw.lastRecorded.provider);
  const modelId = raw.lastRecorded.modelId === undefined ? undefined : nonEmptyString(raw.lastRecorded.modelId);
  if (raw.lastRecorded.provider !== undefined && !provider) return undefined;
  if (raw.lastRecorded.modelId !== undefined && !modelId) return undefined;

  const verifiedMatch = Boolean(
   raw.lastRecorded.matchesCurrentModel &&
   currentModel &&
   provider === currentModel.provider &&
   modelId === currentModel.modelId,
  );
  lastRecorded = {
   entryId,
   ...(provider ? {provider} : {}),
   ...(modelId ? {modelId} : {}),
   promptTokens,
   contextTokens,
   inputTokens,
   cacheReadTokens,
   cacheWriteTokens,
   outputTokens,
   matchesCurrentModel: verifiedMatch,
   ...(verifiedMatch && contextWindow !== undefined ? {contextWindow} : {}),
  };
 }

 return {
  ...(currentModel ? {currentModel} : {}),
  compacted: raw.compacted,
  compacting: raw.compacting,
  ...(lastRecorded ? {lastRecorded} : {}),
  awaitingPostCompactionTurn: raw.awaitingPostCompactionTurn,
 };
}

function parseEntryUsage(rawUsage: unknown): {
 promptTokens: number;
 contextTokens: number;
 inputTokens: number;
 cacheReadTokens: number;
 cacheWriteTokens: number;
 outputTokens: number;
} | undefined {
 if (!isRecord(rawUsage)) return undefined;
 const readField = (value: unknown): number | undefined => {
  if (value === undefined) return 0;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  return Math.trunc(value);
 };
 const inputTokens = readField(rawUsage.input);
 const outputTokens = readField(rawUsage.output);
 const cacheReadTokens = readField(rawUsage.cacheRead);
 const cacheWriteTokens = readField(rawUsage.cacheWrite);
 const totalTokens = readField(rawUsage.totalTokens);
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

function deriveFromSnapshotFallback(input: {
 docs?: Record<string, unknown>;
 entries?: readonly {id: number; head?: unknown; model?: unknown[]}[];
 fallbackModel?: {provider?: string; modelId?: string};
}): ParsedContext {
 const agentModelRaw = isRecord(input.docs?.['pi.agent']) ? (input.docs!['pi.agent'] as Record<string, unknown>).model : undefined;
 const modelSource = isRecord(agentModelRaw) ? agentModelRaw : input.fallbackModel;
 const provider = nonEmptyString(modelSource?.provider);
 const modelId = nonEmptyString(modelSource?.modelId);
 const currentModel = provider && modelId ? {provider, modelId} : undefined;

 const liveDoc = isRecord(input.docs?.['pi.live']) ? (input.docs!['pi.live'] as Record<string, unknown>) : undefined;
 const compacting = Array.isArray(liveDoc?.compactions) && liveDoc.compactions.length > 0;

 const entries = input.entries ?? [];
 let compactionEntryId: number | undefined;
 for (let i = entries.length - 1; i >= 0; i--) {
  const entry = entries[i]!;
  if (entry.head !== undefined && typeof entry.id === 'number' && Number.isSafeInteger(entry.id)) {
   compactionEntryId = entry.id;
   break;
  }
 }
 const compacted = compactionEntryId !== undefined;

 let lastRecorded: ParsedLastRecorded | undefined;
 for (let i = entries.length - 1; i >= 0 && !lastRecorded; i--) {
  const entry = entries[i]!;
  if (typeof entry.id !== 'number' || !Number.isSafeInteger(entry.id) || entry.id < 0) continue;
  if (compactionEntryId !== undefined && entry.id <= compactionEntryId) continue;
  if (!Array.isArray(entry.model)) continue;

  for (let j = entry.model.length - 1; j >= 0; j--) {
   const msg = entry.model[j];
   if (!isRecord(msg) || msg.role !== 'assistant') continue;
   if (typeof msg.stopReason === 'string' && EXCLUDED_STOP_REASONS.has(msg.stopReason)) continue;
   const parsed = parseEntryUsage(msg.usage);
   if (!parsed) continue;
   const recProvider = nonEmptyString(msg.provider);
   const recModelId = nonEmptyString(msg.responseModel) ?? nonEmptyString(msg.model);
   const matchesCurrentModel = Boolean(
    currentModel && recProvider && recModelId && recProvider === currentModel.provider && recModelId === currentModel.modelId,
   );
   lastRecorded = {
    entryId: entry.id,
    ...(recProvider ? {provider: recProvider} : {}),
    ...(recModelId ? {modelId: recModelId} : {}),
    ...parsed,
    matchesCurrentModel,
   };
   break;
  }
 }

 return {
  ...(currentModel ? {currentModel} : {}),
  compacted,
  compacting,
  ...(lastRecorded ? {lastRecorded} : {}),
  awaitingPostCompactionTurn: compacted && !lastRecorded,
 };
}

function formatBreakdown(last: ParsedLastRecorded): string {
 const cacheParts: string[] = [];
 if (last.cacheReadTokens > 0) cacheParts.push(`${formatTokenCount(last.cacheReadTokens)} cached`);
 if (last.cacheWriteTokens > 0) cacheParts.push(`${formatTokenCount(last.cacheWriteTokens)} cache write`);
 const promptPart = cacheParts.length > 0
  ? `Prompt ${formatTokenCount(last.promptTokens)} (${cacheParts.join(', ')})`
  : `Prompt ${formatTokenCount(last.promptTokens)}`;
 return `${promptPart} · Output ${formatTokenCount(last.outputTokens)}`;
}

/** Builds a compact, truthful, read-only conversation context usage summary.
 * Never fabricates windows/percentages or calls last recorded usage "live". */
export function buildConversationContextDisplay(input: {
 docs?: Record<string, unknown>;
 entries?: readonly {id: number; head?: unknown; model?: unknown[]}[];
 fallbackModel?: {provider?: string; modelId?: string};
}): ConversationContextDisplay {
 const hasServerDoc = !!input.docs && Object.prototype.hasOwnProperty.call(input.docs, 'bob.context') && input.docs['bob.context'] !== undefined;
 const parsed = hasServerDoc
  ? parseServerContextDoc(input.docs!['bob.context'])
  : deriveFromSnapshotFallback(input);

 if (!parsed) {
  return {
   status: 'unavailable',
   badge: 'Unavailable',
   headline: 'Context usage unavailable',
   modelNote: 'Last recorded context telemetry could not be verified.',
   footnote: 'Separate from provider quota.',
   compacting: false,
   compacted: false,
  };
 }

 const {currentModel, compacted, compacting, lastRecorded, awaitingPostCompactionTurn} = parsed;
 const currentModelName = shortModelId(currentModel?.modelId);
 const currentWindowText = currentModel?.contextWindow
  ? `${formatTokenCount(currentModel.contextWindow)} token window`
  : undefined;

 if (awaitingPostCompactionTurn) {
  return {
   status: 'compacted',
   badge: compacting ? 'Compacting' : 'Compacted',
   headline: 'No model turn recorded since compaction',
   modelNote: currentModelName && currentWindowText
    ? `Current model: ${currentModelName} (${currentWindowText}). Next turn will record fresh usage.`
    : currentWindowText
     ? `Current model window: ${currentWindowText}. Next turn will record fresh usage.`
     : 'Earlier pre-compaction usage is hidden until the next model turn.',
   footnote: compacting
    ? 'Compacting conversation context… · Separate from provider quota.'
    : 'Not live · Separate from provider quota.',
   compacting,
   compacted: true,
  };
 }

 if (!lastRecorded) {
  return {
   status: 'empty',
   badge: compacting ? 'Compacting' : 'Not recorded',
   headline: 'No recorded model usage yet',
   modelNote: currentModelName && currentWindowText
    ? `Current model: ${currentModelName} (${currentWindowText}).`
    : currentWindowText
     ? `Current model window: ${currentWindowText}.`
     : undefined,
   footnote: compacting
    ? 'Compacting conversation context… · Separate from provider quota.'
    : 'Updates after a completed model turn · Separate from provider quota.',
   compacting,
   compacted,
  };
 }

 const breakdown = formatBreakdown(lastRecorded);
 const recordedModelName = shortModelId(lastRecorded.modelId);

 if (lastRecorded.matchesCurrentModel) {
  if (lastRecorded.contextWindow) {
   const rawPct = (lastRecorded.contextTokens / lastRecorded.contextWindow) * 100;
   const pct = rawPct > 0 && rawPct < 1 ? '<1%' : `${Math.round(rawPct)}%`;
   const ratio = Math.max(0, Math.min(1, lastRecorded.contextTokens / lastRecorded.contextWindow));
   return {
    status: 'measured',
    badge: compacting ? 'Compacting' : 'Last recorded',
    headline: `${formatTokenCount(lastRecorded.contextTokens)} / ${formatTokenCount(lastRecorded.contextWindow)} tokens (${pct})`,
    detail: breakdown,
    modelNote: compacted
     ? `${currentModelName ?? 'Current model'} · Measured after compaction`
     : currentModelName
      ? `Model: ${currentModelName}`
      : undefined,
    footnote: compacting
     ? 'Compacting conversation context… · Last recorded turn, not live · Separate from provider quota.'
     : 'Last recorded turn, not live · Separate from provider quota.',
    ratio,
    compacting,
    compacted,
   };
  }
  return {
   status: 'measured',
   badge: compacting ? 'Compacting' : 'Last recorded',
   headline: `${formatTokenCount(lastRecorded.contextTokens)} tokens`,
   detail: breakdown,
   modelNote: currentModelName
    ? `${currentModelName} · Context window unavailable`
    : 'Context window unavailable for this model.',
   footnote: compacting
    ? 'Compacting conversation context… · Last recorded turn, not live · Separate from provider quota.'
    : 'Last recorded turn, not live · Separate from provider quota.',
   compacting,
   compacted,
  };
 }

 if (currentModel && lastRecorded.provider && lastRecorded.modelId) {
  const fromLabel = recordedModelName ?? lastRecorded.modelId;
  const toLabel = currentModelName ?? currentModel.modelId;
  return {
   status: 'model-changed',
   badge: compacting ? 'Compacting' : 'Model changed',
   headline: `${formatTokenCount(lastRecorded.contextTokens)} tokens (previous model)`,
   detail: breakdown,
   modelNote: currentWindowText
    ? `Recorded on ${fromLabel}. Switched to ${toLabel} (${currentWindowText}); window % resumes on next turn.`
    : `Recorded on ${fromLabel}. Switched to ${toLabel}; window comparison resumes on next turn.`,
   footnote: compacting
    ? 'Compacting conversation context… · Last recorded turn, not live · Separate from provider quota.'
    : 'Last recorded turn, not live · Separate from provider quota.',
   compacting,
   compacted,
  };
 }

 return {
  status: 'model-unknown',
  badge: compacting ? 'Compacting' : 'Last recorded',
  headline: `${formatTokenCount(lastRecorded.contextTokens)} tokens`,
  detail: breakdown,
  modelNote: currentWindowText
   ? `Recorded model unavailable; cannot verify match against current ${currentWindowText}.`
   : 'Model identity unavailable; window comparison omitted.',
  footnote: compacting
   ? 'Compacting conversation context… · Last recorded turn, not live · Separate from provider quota.'
   : 'Last recorded turn, not live · Separate from provider quota.',
  compacting,
  compacted,
 };
}
