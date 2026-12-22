import {claimMessageAttachments} from './message-attachments.js';
import {NewSession,markNewSession,keepNewSession,cleanupNewSession} from './empty-session-cleanup.js';
import {admitOwnerInput} from './owner-input-proof.js';
import {redactCatalogueEntries} from './agent-catalogue.js';
import {createAgyUsage,type AgyUsage} from './agy-usage.js';
import {createCodexLimits,type CodexLimits} from './codex-limits.js';
import {createUsageTrackers} from './usage-trackers.js';
import {createVoiceAudio,voiceAnswer,type VoiceProvider} from './voice-audio.js';
import {createSessionActivity} from './session-activity.js';
import {installedDurableVersion} from './recovery.js';
import {createBtwManager} from './btw.js';
import {createTerminalManager,type TerminalManager} from './terminal.js';
import {agentOverview,conversationAgentStatus,sessionPresentation,savedAgentsForChat} from './agent-overview.js';
import {helperPortraits} from './helper-portraits.js';
import {listAgentProfiles,readBobPhoto,updateBobPhoto,createAgentProfile,updateAgentProfile,archiveAgentProfile} from './agent-profiles.js';
import {AgentMascot} from './agent-mascot.js';
import {startAgentProfile,pruneUnusedAgentPhotos} from './agent-profile-start.js';
import {Schedules,schedulesView,scheduleAlerts,scheduleHealth} from './schedules.js';
import {RetiredChat,retiredMetadata,isRetired,isRetiredProvider,requireActiveConversation,retiredMessage} from './retired-chat-profile.js';
import {clientContext,displayContext,INLINE_VISUAL_EMERGENCY_HEIGHT} from './display-context.js';
import {registerDelegationOwner,revokeDelegation} from './delegation-budget.js';
import {handleDelegationCommand,delegationMenuCommand} from './delegation-command.js';
import {conversationTitle,isPlaceholderTitle} from './conversation-title.js';
import {createConversationProjection} from './conversation-projection.js';
import {connectionStream,connectionActivity} from './connection-stream.js';
import {createSnapshotDelivery,SNAPSHOT_REFRESH_MS} from './snapshot-delivery.js';
import {spliceRunningRuntime} from './runtime-activity-stream.js';
import {mobileTranscriptEntries} from './mobile-transcript.js';
import {presentContextUsage} from './context-usage.js';
import {phoneToolsAvailability,phoneToolsView,claimPhoneTool} from './phone-tools.js';
import {diagnosticView,respondDiagnostics} from './app-diagnostics.js';
import {setTimeout as locationDelay} from 'node:timers/promises';
import {bindLocationDevice,locationAvailability,pollLocations,pendingLocations,respondLocation} from './phone-location.js';
import {readNotes,syncNote} from './notes.js';
import {QuestionChoices,SkillMetadata,mutateSkill,readSoul} from '@bob-local/resources';
import { createHash, randomUUID } from "node:crypto";
import {
  createServer as httpServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { createServer as httpsServer } from "node:https";
import { isIPv4 } from "node:net";
import { readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { once } from "node:events";
import { z } from "zod";
import {getSupportedThinkingLevels} from "@earendil-works/pi-ai/models";
import type { ConversationId, EntryId, TaskId, ConversationView, SubmissionRecord, Tx } from "@earendil-works/pi-durable";
import {InboxDoc,LiveDoc} from '@earendil-works/pi-durable';
import {setProviderKey} from './provider-auth.js';
import { State } from "./state.js";
import {peerOperation} from "./peers.js";
import { receiveArtifact, downloadArtifact } from "./artifacts.js";
import { TransferLimits, NativeWork, ModuleSelection } from "./contracts.js";
import {listModules,selectModules} from './modules.js';
import {encodeCursor,decodeCursor} from './pagination.js';
import {listPeers,revokePeer} from './peer-config.js';
import {grantNetwork,connectNetwork} from './network-pairing.js';
import { ctx, openRuntime, type Runtime } from "./runtime.js";
import {SessionUI} from './session-controls.js';
import {ChatRuntime,ChatRuntimeSelection,NEW_CHAT_CONTEXT_NOTE} from './chat-runtime.js';
import { ChatMeta, Library, Questions, Todos } from "./documents.js";
import { Subagents } from "./subagents.js";
import {presentSubagentReports} from './subagent-presentation.js';
import {presentMemoryStatuses} from './memory-presentation.js';
import {McpConnection, validateMcpEndpoint, type McpConnectionConfig} from "./interactive.js";
import {buildConnectorViews, findCatalogConnector} from "./connector-catalog.js";
import {
  cancelConnectorDeviceFlow,
  clearAllConnectorDeviceFlows,
  getPendingConnectorDeviceCodes,
  startConnectorDeviceFlow,
} from "./connector-device-flow.js";
import { RegistrationRejectedError } from "@modelcontextprotocol/client";
import {
  beginMcpOAuthRedirect,
  clearMcpCredentials,
  finishMcpOAuthRedirect,
  listMcpServerTools,
  mcpBearerKey,
  mcpOAuthKey,
  type ListedMcpTool,
} from "./mcp-oauth.js";
import {
  Configure,
  CreateChat,
  Id,
  Message,
  Pair,
  Skill,
  Stop,
  protocol,
} from "./contracts.js";
import {updateStatus,updateJob,queueUpdate,cancelUpdate,withMaintenance,downloadUpdate} from './maintenance-port.js';
import {notificationReply,notificationConversationTitle,notificationScheduleAlert} from './notification-preview.js';
import {HttpError} from "./errors.js";
function validateDirectory(cwd: string | undefined) {
  if (cwd === undefined) return;
  try { if (isAbsolute(cwd) && statSync(cwd).isDirectory()) return; } catch { /* reported as a scoped input error below */ }
  throw new HttpError(400, "Working directory must be an existing absolute backend directory");
}
function validateLoopbackRedirectUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new HttpError(400, "Invalid loopback redirectUrl");
  }
  const portNum = parsed.port ? Number(parsed.port) : NaN;
  const validPort =
    /^\d+$/.test(parsed.port) &&
    Number.isInteger(portNum) &&
    portNum >= 1 &&
    portNum <= 65535;
  if (
    parsed.protocol !== "http:" ||
    (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") ||
    !validPort ||
    parsed.pathname !== "/callback" ||
    parsed.search !== "" ||
    parsed.hash !== "" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    raw.includes("?") ||
    raw.includes("#")
  ) {
    throw new HttpError(400, "Invalid loopback redirectUrl");
  }
  return parsed.toString();
}
async function body(req: IncomingMessage, maxSize = 300000) {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxSize) throw new HttpError(413, "Body too large");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
}
async function optionalBody(req: IncomingMessage, maxSize = 300000) {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxSize) throw new HttpError(413, "Body too large");
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString().trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
}
function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
function sendConnectorOAuthHtml(res: ServerResponse, status: number, title: string, detail: string) {
  res.writeHead(status, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
    "x-content-type-options": "nosniff",
  });
  res.end(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;margin:0;padding:32px 20px;background:#0f1115;color:#f3f4f6;display:flex;justify-content:center}main{max-width:440px;width:100%;background:#181b22;border:1px solid #2a2f3a;border-radius:16px;padding:24px}h1{font-size:20px;margin:0 0 10px}p{font-size:15px;line-height:1.5;color:#cbd5e1;margin:0 0 12px}</style></head><body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(detail)}</p><p>You can close this tab and return to Bob.</p></main></body></html>`
  );
}
function send(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(value));
}
export async function serve(
  state: State,
  options: {
    port: number;
    host?: string;
    /** Explicit local UDP bind address when HTTPS is served through a loopback proxy. */
    terminalHost?: string;
    tls?: { cert: string; key: string };
    runtime?: Runtime;
    devPeerLoopback?: boolean;
    /** Injectable process boundary for isolated terminal tests. */
    terminal?: TerminalManager;
    /** Synthetic provider boundary for offline regression tests. */
    voiceProvider?: VoiceProvider;
    readAgyUsage?:()=>Promise<AgyUsage>;
    readCodexLimits?:()=>Promise<CodexLimits>;
    /** Injectable RFC 8628 endpoint overrides for offline device-flow tests. */
    deviceFlowEndpoints?: Record<
      string,
      { deviceAuthorizationEndpoint: string; tokenEndpoint: string }
    >;
  }
) {
  const host = options.host ?? "127.0.0.1";
  if (
    !["127.0.0.1", "::1"].includes(host) &&
    (!isIPv4(host) || !/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) || !options.tls)
  )
    throw new Error(
      "Remote binding requires a Tailscale IPv4 address and verified TLS certificate configuration"
    );
  const runtime = options.runtime ?? (await openRuntime(state)),
    h = runtime.harness;
  const sessionActivity=createSessionActivity(state,h,runtime.library.id);
  const streams = new Set<ServerResponse>();
  const terminal=options.terminal??createTerminalManager(state,{host:options.terminalHost??host});
  const btw=createBtwManager(runtime.models);
  const voiceAudio=createVoiceAudio(state,options.voiceProvider);
  const codexLimits=createCodexLimits(options.readCodexLimits);
  const agyUsage=createAgyUsage(options.readAgyUsage);
  const usageTrackers=createUsageTrackers({readCodex:codexLimits,readAgy:agyUsage});
  const PENDING_OAUTH_TTL_MS = 10 * 60 * 1000;
  const PENDING_OAUTH_MAX = 32;
  const pendingConnectorOAuth = new Map<
    string,
    { serverId: string; endpoint: string; redirectUrl: string; expiresAt: number }
  >();
  const prunePendingConnectorOAuth = (now = Date.now()) => {
    for (const [k, v] of pendingConnectorOAuth) {
      if (v.expiresAt <= now) pendingConnectorOAuth.delete(k);
    }
  };
  const setPendingConnectorOAuth = (
    stateNonce: string,
    entry: { serverId: string; endpoint: string; redirectUrl: string; expiresAt: number }
  ) => {
    prunePendingConnectorOAuth();
    while (pendingConnectorOAuth.size >= PENDING_OAUTH_MAX) {
      const oldest = pendingConnectorOAuth.keys().next().value;
      if (oldest === undefined) break;
      pendingConnectorOAuth.delete(oldest);
    }
    pendingConnectorOAuth.set(stateNonce, entry);
  };
  const purgePendingConnectorOAuthForServer = (serverId: string) => {
    for (const [k, v] of pendingConnectorOAuth) {
      if (v.serverId === serverId) pendingConnectorOAuth.delete(k);
    }
  };
  const pendingConnectorServerIds = () => {
    prunePendingConnectorOAuth();
    return new Set([...pendingConnectorOAuth.values()].map((v) => v.serverId));
  };
  const getConnectorView = (serverId: string) => {
    const connections = state.get<McpConnectionConfig[]>("mcpConnections") ?? [];
    return buildConnectorViews(
      state,
      connections,
      pendingConnectorServerIds(),
      getPendingConnectorDeviceCodes()
    ).find((c) => c.id === serverId);
  };
  const tryDiscoverConnectorTools = async (serverId: string, endpoint: string) => {
    let discoveredTools: ListedMcpTool[] | undefined;
    let discoveryError: string | undefined;
    try {
      discoveredTools = await listMcpServerTools({ serverId, endpoint, store: state });
      const entries = state.get<McpConnectionConfig[]>("mcpConnections") ?? [];
      const current = entries.find((c) => c.id === serverId);
      if (current && current.allowedTools.length === 0 && discoveredTools.length > 0) {
        const updated: McpConnectionConfig = {
          ...current,
          allowedTools: discoveredTools.slice(0, 64).map((t) => t.name),
        };
        state.set("mcpConnections", [...entries.filter((c) => c.id !== serverId), updated]);
      }
    } catch (err) {
      discoveryError = err instanceof Error ? err.message : "Tool discovery failed";
    }
    return { discoveredTools, discoveryError };
  };
  let activeNotes=0,activeTerminals=0;
  // Upstream ConversationView deliberately contains BUILT-IN docs only.
  // Add Bob's native document snapshots explicitly; never assume watch exposes them.
  async function present(view: Omit<ConversationView, 'before'>, id: ConversationId, deviceId: string, conversation?: Awaited<ReturnType<typeof h.conversation>>) {
    const [
      meta, todos, questions, subagents, inspection, questionChoices,
      live, sessionUi, retiredDoc, agentIdentity, chatHandle, schedulesDoc,
    ] = await Promise.all([
      h.snapshot(ChatMeta, id, ctx), h.snapshot(Todos, id, ctx),
      h.snapshot(Questions, id, ctx), h.snapshot(Subagents, id, ctx),
      h.inspect(ctx), h.snapshot(QuestionChoices, id, ctx),
      h.snapshot(LiveDoc, id, ctx), h.snapshot(SessionUI, id, ctx),
      h.snapshot(RetiredChat, id, ctx), sessionPresentation(h, id, true, runtime.library.id),
      conversation ? Promise.resolve(conversation) : h.conversation(id, ctx),
      h.snapshot(Schedules, ctx),
    ]);
    const work=inspection.tasks.filter(t=>t.record.conversationId===id).map(t=>NativeWork.parse({id:t.record.id,kind:t.record.kind,background:t.record.background,abortRequested:t.record.abortRequested,state:t.state.kind==='pending'?'ready':t.state.kind}));
    const [agentsEntries, entries, phoneTools, managedAgy, chatRuntime, diagnostics, savedAgents, portraits, resolvedAgent] = await Promise.all([
      Promise.all(Object.entries(subagents?.agents??{}).map(async([name,agent])=>{
        const agentLive=await h.snapshot(LiveDoc,agent.conversationId,ctx);
        return [name,{...agent,status:conversationAgentStatus(inspection,agent.conversationId,agentLive)}] as const;
      })),
      (async()=>{
        const withSubagents=await presentSubagentReports(h,id,view.entries,subagents);
        const withMemory=await presentMemoryStatuses(h,id,withSubagents);
        const withReplies=await runtime.replyPresentation(id,withMemory);
        return redactCatalogueEntries(mobileTranscriptEntries(withReplies));
      })(),
      phoneToolsView(h,chatHandle!,deviceId,ctx,runtime.agentDispatch.authorizeOrigin),
      runtime.managedAgy.view(chatHandle!,deviceId),
      runtime.chatRuntime.view(id),
      diagnosticView(h,chatHandle!,deviceId,runtime.agentDispatch.authorizeOrigin),
      savedAgentsForChat(h,id,inspection),
      helperPortraits(h,id,runtime.library.id,inspection),
      chatHandle ? chatHandle.agent(ctx).catch(() => undefined) : Promise.resolve(undefined),
    ]);
    const agents=Object.fromEntries(agentsEntries);
    const profile=retiredMetadata(retiredDoc??{});
    const contextUsage=presentContextUsage({entries:view.entries,agentModel:resolvedAgent?.model,agentDoc:view.docs['pi.agent'],liveDoc:live??view.docs['pi.live'],models:runtime.models});
    const baseActivity=conversationAgentStatus(inspection,id,live);
    const activity=chatRuntime.activeRun?.status==='running'?'working':baseActivity;
    return { ...view, activity, entries, work, docs: { ...view.docs, 'bob.chat': {...meta,...sessionUi,profile}, 'bob.profile': profile, 'bob.agent-identity': agentIdentity, 'bob.context': contextUsage, 'bob.display': {inlineHeight:INLINE_VISUAL_EMERGENCY_HEIGHT}, 'bob.phone-tools': phoneTools, 'bob.managed-agy': managedAgy, 'bob.runtime': chatRuntime, 'bob.diagnostics': diagnostics, 'bob.schedules': Object.fromEntries(Object.values(schedulesDoc?.jobs??{}).filter(j=>j.conversationId===id).map(j=>[j.id,{...j,result:undefined,workerId:undefined,history:j.history.slice(-1),health:scheduleHealth(j,inspection)}])), 'bob.todos': todos, 'bob.saved-agents': savedAgents, 'bob.helper-portraits': portraits, 'bob.questions': questions?.pending&&questionChoices?.questionId===questions.pending.id&&questionChoices.options?.length?{...questions,pending:{...questions.pending,options:questionChoices.options,multiple:questionChoices.multiple??false}}:questions, 'app.subagents': subagents?{...subagents,agents}:undefined } };
  }
  // Both operation transports resolve the same device-scoped exact native receipt.
  async function operationAnswer(id:ConversationId,op:string,deviceId:string){
    const requestId=`device:${deviceId}:${z.string().uuid().parse(op)}`;
    const found=await h.commit(tx=>tx.submissionByRequest(id,requestId),ctx);
    const answer=found?.type==='input'&&found.status==='done'?await h.commit(tx=>tx.entry(found.answer),ctx):undefined;
    return {requestId,found,answer};
  }
  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const url = new URL(req.url ?? "/", "https://bob.invalid"),
        path = url.pathname;
      if(path==='/internal/update-health'){
        if(!process.env.BOB_HEALTH_TOKEN||req.headers.authorization!=='Bearer '+process.env.BOB_HEALTH_TOKEN)throw new HttpError(401,'Supervisor authorization required');
        const inspection=await h.inspect(ctx);
        // A pre-Agents release can reopen settled data but has no saved-Agent
        // reporter definition. Make ordinary supervisor rollback wait for these
        // live checkpoints (or an explicit Stop) before changing binaries.
        const blocking=inspection.tasks.filter(t=>!t.record.background||t.record.kind==='bob.agent-run-reporter').length;
        return send(res,200,{backendId:state.id,releaseId:process.env.BOB_RELEASE_ID,foreground:blocking+inspection.submissions.length+activeNotes+activeTerminals+btw.activeCount()+voiceAudio.activeCount()});
      }
      if(state.get('maintenanceHome')&&req.method!=='GET'&&(path.endsWith('/messages')||path==='/v1/peer/message'||path==='/v1/chats'||/^\/v1\/agent-profiles\/[^/]+\/start$/.test(path)||path==='/v1/notes/sync'||path.endsWith('/voice-audio')||/^\/v1\/chats\/[^/]+\/terminal$/.test(path))&&withMaintenance(state,store=>store.get('draining')))
        throw new HttpError(503,'Backend update is waiting for active work; retry after reconnect');
      if (req.method === "POST" && path === "/v1/pair") {
        const p = Pair.parse(await body(req));
        if (p.backendId !== state.id)
          throw new HttpError(409, "Backend identity mismatch");
        try {
          return send(res, 201, {
            protocol,
            backendId: state.id,
            ...state.pair(p.invitation, p.name),
          });
        } catch {
          throw new HttpError(401, "Invalid or expired invitation");
        }
      }
      if(req.method==='POST'&&path.startsWith('/v1/peer/')){
        try { const result=await peerOperation(state,runtime,String(req.headers['x-bob-peer']??''),req.headers.authorization?.replace(/^Bearer /,'')??'',path.slice(9),await body(req));return send(res,200,result); }
        catch { throw new HttpError(403,'Peer operation denied'); }
      }
      if (req.method === "GET" && path === "/v1/connectors/oauth/callback") {
        prunePendingConnectorOAuth();
        const stateParam = url.searchParams.get("state");
        const pending = stateParam ? pendingConnectorOAuth.get(stateParam) : undefined;
        if (stateParam) pendingConnectorOAuth.delete(stateParam);
        if (!pending || pending.expiresAt <= Date.now()) {
          return sendConnectorOAuthHtml(
            res,
            400,
            "Authorization link expired",
            "This authorization session is invalid or has expired. Please start again from Bob."
          );
        }
        const connectorName = findCatalogConnector(pending.serverId)?.name ?? pending.serverId;
        const oauthError = url.searchParams.get("error");
        const oauthErrorDesc = url.searchParams.get("error_description");
        if (oauthError) {
          const detail = oauthErrorDesc ? `${oauthError}: ${oauthErrorDesc}` : oauthError;
          return sendConnectorOAuthHtml(res, 400, `${connectorName} authorization denied`, detail);
        }
        const code = url.searchParams.get("code");
        const iss = url.searchParams.get("iss") ?? undefined;
        if (!code) {
          return sendConnectorOAuthHtml(
            res,
            400,
            `${connectorName} authorization incomplete`,
            "The provider did not return an authorization code."
          );
        }
        try {
          await finishMcpOAuthRedirect({
            serverId: pending.serverId,
            endpoint: pending.endpoint,
            store: state,
            redirectUrl: pending.redirectUrl,
            authorizationCode: code,
            iss,
          });
        } catch (err) {
          const rawMessage = err instanceof Error ? err.message : "OAuth token exchange failed.";
          console.warn("[connectors] oauth error", {
            connectorId: pending.serverId,
            redirectUrl: pending.redirectUrl,
            error: rawMessage,
          });
          return sendConnectorOAuthHtml(
            res,
            400,
            `${connectorName} authorization failed`,
            rawMessage
          );
        }
        await tryDiscoverConnectorTools(pending.serverId, pending.endpoint);
        return sendConnectorOAuthHtml(
          res,
          200,
          `${connectorName} connected`,
          `${connectorName} is now connected to Bob.`
        );
      }
      const token = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
      if (!state.authenticate(token))
        throw new HttpError(401, "Device authorization required");
      if (req.headers["x-bob-backend"] !== state.id)
        throw new HttpError(409, "Backend identity mismatch");
      if(path==='/v1/usage-trackers'&&req.method==='GET'){
        res.setHeader('Cache-Control','no-store');
        const force=url.searchParams.get('refresh')==='1';
        const result=await usageTrackers.snapshot({force});
        if(!state.authenticate(token))throw new HttpError(401,'Device authorization required');
        return send(res,200,result);
      }
      if(path==='/v1/agy-usage'&&req.method==='GET'){
        res.setHeader('Cache-Control','no-store');
        const result=url.searchParams.get('fast')==='1'
          ?(await usageTrackers.snapshot({force:url.searchParams.get('refresh')==='1'})).agy.data
          :await agyUsage();
        if(!state.authenticate(token))throw new HttpError(401,'Device authorization required');
        return send(res,200,result);
      }
      if(path==='/v1/codex-limits'&&req.method==='GET'){
        const result=url.searchParams.get('fast')==='1'
          ?(await usageTrackers.snapshot({force:url.searchParams.get('refresh')==='1'})).codex.data
          :await codexLimits();
        if(!state.authenticate(token))throw new HttpError(401,'Device authorization required');
        res.setHeader('Cache-Control','no-store');
        return send(res,200,result);
      }
      if(path==='/v1/push/register'){
        const deviceId=String(state.authenticate(token)!.id);
        if(req.method==='POST'){
          const p=z.object({token:z.string().min(20).max(4096).regex(/^[A-Za-z0-9_:\-]+$/),contextVersion:z.literal(1).optional()}).strict().parse(await body(req,8192));
          return send(res,200,await runtime.push.register(deviceId,p.token,p.contextVersion));
        }
        if(req.method==='DELETE'){await runtime.push.unregister(deviceId);return send(res,200,{registered:false});}
        throw new HttpError(405,'Push registration supports POST or DELETE');
      }
          if(path==='/v1/phone-tools/availability'&&req.method==='POST')return send(res,200,await phoneToolsAvailability(runtime.library,String(state.authenticate(token)!.id),await body(req,1024),ctx));
      if(path.startsWith('/v1/location/')){
        const deviceId=String(state.authenticate(token)!.id);
        if(path==='/v1/location/availability'&&req.method==='POST'){
          const p=z.object({enabled:z.boolean()}).strict().parse(await body(req,1024));
          return send(res,200,await locationAvailability(runtime.library,deviceId,p.enabled));
        }
        if(path==='/v1/location/response'&&req.method==='POST')return send(res,200,await respondLocation(runtime.library,deviceId,await body(req,4096),runtime.agentDispatch.authorizeOrigin));
        if(path==='/v1/location/poll'&&req.method==='GET'){
          let result=await pollLocations(runtime.library,deviceId,runtime.agentDispatch.authorizeOrigin);const until=Date.now()+15000;
          while(result.enabled&&!result.requests.length&&Date.now()<until&&!res.destroyed){
            await locationDelay(750);if(res.destroyed)return;
            result=await pendingLocations(runtime.library,deviceId,runtime.agentDispatch.authorizeOrigin);
          }
          if(!res.destroyed)send(res,200,result);return;
        }
        throw new HttpError(404,'Location endpoint not found');
      }
      if((path==='/v1/notes'&&req.method==='GET')||(path==='/v1/notes/sync'&&req.method==='POST')){
        if(state.get('maintenanceHome')&&withMaintenance(state,store=>store.get('draining')))throw new HttpError(503,'Notes sync is waiting for the backend update; local changes can retry after reconnect');
        activeNotes++;
        try{
          if(req.method==='GET'){
            const since=z.coerce.number().int().nonnegative().safe().parse(url.searchParams.get('since')??0);
            return send(res,200,await readNotes(runtime.library,state.id,since));
          }
          return send(res,200,await syncNote(runtime.library,state.id,String(state.authenticate(token)!.id),await body(req,1000000)));
        }finally{activeNotes--;}
      }
      if(path==='/v1/agent-profiles'||path.startsWith('/v1/agent-profiles/')){
        const initial=state.authenticate(token);
        if(!initial)throw new HttpError(401,'Device authorization required');
        const deviceId=String(initial.id);
        const fence=()=>{if(String(state.authenticate(token)?.id??'')!==deviceId)throw new HttpError(401,'Device authorization required');};
        const readBobSoul=()=>{
          try{const text=readSoul(join(state.dir,'soul.md'));return {text,hash:createHash('sha256').update(text,'utf8').digest('hex'),file:'soul.md'};}
          catch{return undefined;}
        };
        if(path==='/v1/agent-profiles'){
          if(req.method==='GET'){
            const profiles=await listAgentProfiles(runtime.library),withPhotos=url.searchParams.get('photos')==='1',rawBobPhoto=await readBobPhoto(runtime.library),bobPhoto=withPhotos?rawBobPhoto:rawBobPhoto.mascot?{revision:rawBobPhoto.revision,photo:null,mascot:rawBobPhoto.mascot}:undefined,bobSoul=withPhotos?readBobSoul():undefined;
            fence();
            const payload={profiles,...(bobPhoto?{bobPhoto}:{}),...(bobSoul?{bobSoul}:{})};
            const wantEtag=withPhotos||url.searchParams.has('ifNoneMatch');
            if(wantEtag){
              const etag=createHash('sha256').update(JSON.stringify(payload),'utf8').digest('hex').slice(0,32);
              if(url.searchParams.get('ifNoneMatch')===etag)return send(res,200,{notModified:true,etag});
              return send(res,200,{...payload,etag});
            }
            return send(res,200,payload);
          }
          if(req.method==='POST'){const input=await body(req);fence();return send(res,201,{profile:await createAgentProfile(runtime.library,input,runtime.models,fence)});}
        }
        if(path==='/v1/agent-profiles/bob-photo'&&req.method==='PATCH'){
          const p=z.object({expectedRevision:z.number(),photo:z.unknown().optional(),mascot:AgentMascot.nullable().optional()}).strict().refine(v=>v.photo!==undefined||v.mascot!==undefined,'Provide photo or mascot').parse(await body(req));fence();
          return send(res,200,{bobPhoto:await updateBobPhoto(runtime.library,p.expectedRevision,p.photo,p.mascot,fence)});
        }
        if(path==='/v1/agent-profiles/bob-soul'&&req.method==='PATCH'){
          const p=z.object({expectedHash:z.string().regex(/^[a-f0-9]{64}$/),text:z.string().max(50000)}).strict().parse(await body(req));fence();
          const next=p.text.trim();if(!next)throw new HttpError(400,'Instructions (soul.md) cannot be empty');
          const current=readBobSoul();if(!current)throw new HttpError(404,'soul.md is unavailable on this workstation');
          if(current.hash!==p.expectedHash)throw new HttpError(409,'soul.md changed on this workstation; reload before saving');
          fence();
          const soulPath=join(state.dir,'soul.md'),tmp=join(state.dir,`.soul.${randomUUID()}.tmp`);
          writeFileSync(tmp,next+'\n',{mode:0o600});
          renameSync(tmp,soulPath);
          return send(res,200,{bobSoul:{text:next,hash:createHash('sha256').update(next,'utf8').digest('hex'),file:'soul.md'}});
        }
        const match=/^\/v1\/agent-profiles\/([^/]+)(?:\/(archive|start))?$/.exec(path);
        if(match){
          const [,id,action]=match;
          if(!action&&req.method==='PATCH'){
            const p=z.object({expectedRevision:z.number(),value:z.unknown()}).strict().parse(await body(req));fence();
            const profile=await updateAgentProfile(runtime.library,id,p.expectedRevision,p.value,runtime.models,fence);
            void pruneUnusedAgentPhotos(h,runtime.library.id,profile.id).catch(()=>{});
            return send(res,200,{profile});
          }
          if(action==='archive'&&req.method==='POST'){
            const p=z.object({expectedRevision:z.number(),archived:z.boolean()}).strict().parse(await body(req));fence();
            return send(res,200,{profile:await archiveAgentProfile(runtime.library,id,p.expectedRevision,p.archived,fence)});
          }
          if(action==='start'&&req.method==='POST'){
            const p=z.object({requestId:z.string().uuid()}).strict().parse(await body(req));fence();
            let cleanupReceipt:string|undefined;
            const started=await startAgentProfile(runtime,state,deviceId,id,p.requestId,fence,receipt=>{cleanupReceipt=receipt;});
            return send(res,200,{...started,...(cleanupReceipt?{cleanupReceipt}:{})});
          }
        }
      }
      if(path==='/v1/agent-overview'&&req.method==='GET'){
        const presentation=url.searchParams.get('presentation')==='1';
        const result=await agentOverview(state,h,runtime.library.id,url.searchParams.get('cursor'),z.enum(['all','archived','trash']).optional().parse(url.searchParams.get('filter')??undefined),presentation);
        if(presentation){
          if(!state.authenticate(token))throw new HttpError(401,'Device authorization required');
          res.setHeader('Cache-Control','no-store');
        }
        if(presentation||url.searchParams.has('ifNoneMatch')){
          const etag=createHash('sha256').update(JSON.stringify(result),'utf8').digest('hex').slice(0,32);
          if(url.searchParams.get('ifNoneMatch')===etag)return send(res,200,{backendId:state.id,notModified:true,etag});
          return send(res,200,{...result,etag});
        }
        return send(res,200,result);
      }
      if(path==='/v1/schedules'&&req.method==='GET')return send(res,200,await schedulesView(h));
      if(path==='/v1/schedules/alerts'&&req.method==='GET')return send(res,200,await scheduleAlerts(h,z.coerce.number().int().nonnegative().safe().parse(url.searchParams.get('since')??0)));
      if(path==='/v1/schedules'&&req.method==='POST'){
        const p=z.object({requestId:z.string().uuid(),conversationId:z.number().int().positive().safe().optional(),operation:z.unknown()}).strict().parse(await body(req));
        if(p.conversationId)await keepNewSession(h,p.conversationId as ConversationId);
        const device=state.authenticate(token);
        if(!device)throw new HttpError(401,'Device authorization required');
        return send(res,200,await runtime.scheduling.mutate(p.operation,`device:${device.id}:${p.requestId}`,p.conversationId));
      }
      if(path==='/v1/updates'&&req.method==='GET')return send(res,200,updateStatus(state));
      if(path==='/v1/updates'&&req.method==='POST'){
        const request=z.object({id:z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),action:z.enum(['build','update','rollback']),target:z.enum(['android','backend','all'])}).strict().parse(await body(req));
        if(request.action==='rollback'&&request.target!=='backend')throw new HttpError(400,'Rollback supports target=backend only; Android rollback is not supported');
        try{return send(res,202,queueUpdate(state,request));}
        catch(error){if(error instanceof Error&&error.message==='Self-update request conflict')throw new HttpError(409,error.message);throw error;}
      }
      // Paired authentication and the exact backend identity fence above apply to
      // old receipts too. Read only: absence never queues or replays a request.
      const exactUpdate=path.match(/^\/v1\/updates\/([A-Za-z0-9_-]{1,128})$/);
      if(exactUpdate&&req.method==='GET'){
        const job=updateJob(state,exactUpdate[1]!);if(!job)throw new HttpError(404,'Update job not found');
        return send(res,200,job);
      }
      const cancelMatch=path.match(/^\/v1\/updates\/([A-Za-z0-9_-]{1,128})\/cancel$/);
      if(cancelMatch&&req.method==='POST'){
        const job=cancelUpdate(state,cancelMatch[1]!);if(!job)throw new HttpError(404,'Update job not found');
        return send(res,200,job);
      }
      const updateApk=path.match(/^\/v1\/updates\/([A-Za-z0-9_-]{1,128})\/apk$/);
      if(updateApk&&req.method==='GET'){await downloadUpdate(state,updateApk[1]!,res);return;}
      if(path==='/v1/network/grant'&&req.method==='POST'){
        try{return send(res,200,grantNetwork(state,String(state.authenticate(token)!.id),await body(req),options.devPeerLoopback===true));}
        catch{throw new HttpError(400,'Connected-agent link unavailable: check pairing, endpoint or explicit revocation');}
      }
      if(path==='/v1/network/connect'&&req.method==='POST'){
        try{return send(res,200,await connectNetwork(state,await body(req),options.devPeerLoopback===true,()=>!!state.authenticate(token),String(state.authenticate(token)!.id)));}
        catch{throw new HttpError(400,'Connected-agent link could not be verified; no new connection saved');}
      }
      if(path==='/v1/chat-profiles'&&req.method==='GET')return send(res,200,[{id:'normal',label:'Bob',restricted:false,immutable:false,configured:true}]);
      if(path==='/v1/restricted-local-route')throw new HttpError(410,retiredMessage);
      if(path==='/v1/modules'&&req.method==='GET')return send(res,200,await listModules(state,runtime));
      if(path==='/v1/peers') {
        if(req.method==='GET')return send(res,200,listPeers(state));
        if(req.method==='DELETE'){const p=z.object({id:z.string().uuid(),direction:z.enum(['inbound','outbound'])}).strict().parse(await body(req));return send(res,200,revokePeer(state,p.id,p.direction));}
      }
      if (path === "/v1/status" && req.method === "GET")
        return send(res, 200, {
          protocol,
          backendId: state.id,
          durable: installedDurableVersion(),
          connectedAgents: {version:1,automaticHistory:true,automaticLinking:true,replyDelivery:"durable"},
          providerReady: (await runtime.models.getAvailable()).length > 0,
          inspection: await h.inspect(ctx),
        });
      if (path === "/v1/models" && req.method === "GET") {
        const available=new Set((await runtime.models.getAvailable()).map(m=>m.provider+"/"+m.id));
        return send(
          res,
          200,
          runtime.models
            .getModels()
            .filter(m=>!isRetiredProvider(m.provider))
            .map((m) => ({ provider: m.provider, modelId: m.id, name: m.name, thinkingLevels:getSupportedThinkingLevels(m),available:available.has(m.provider+"/"+m.id) }))
        );
      }
      const runtimeModelsMatch=path.match(/^\/v1\/runtimes\/(omp|agy)\/models$/);
      if (runtimeModelsMatch && req.method === "GET") {
        const targetRuntime=runtimeModelsMatch[1] as 'omp'|'agy';
        const refresh=url.searchParams.get('refresh')==='1';
        return send(res, 200, await runtime.chatRuntime.discoverModels(targetRuntime, { refresh }));
      }
      if (path === "/v1/connectors" && req.method === "GET") {
        const connections = state.get<McpConnectionConfig[]>("mcpConnections") ?? [];
        return send(res, 200, {
          connectors: buildConnectorViews(
            state,
            connections,
            pendingConnectorServerIds(),
            getPendingConnectorDeviceCodes()
          ),
        });
      }
      if (path === "/v1/connectors/oauth/exchange" && req.method === "POST") {
        const input = z
          .object({
            state: z.string().optional(),
            code: z.string().optional(),
            iss: z.string().optional(),
            error: z.string().optional(),
            errorDescription: z.string().optional(),
          })
          .strict()
          .parse(await body(req));
        const stateToken = input.state?.trim();
        if (!stateToken) {
          throw new HttpError(400, "OAuth state is required");
        }
        prunePendingConnectorOAuth();
        const pending = pendingConnectorOAuth.get(stateToken);
        pendingConnectorOAuth.delete(stateToken);
        const oauthError = input.error?.trim();
        if (oauthError) {
          const detail = input.errorDescription?.trim() || oauthError;
          console.warn("[connectors] oauth error", {
            connectorId: pending?.serverId,
            redirectUrl: pending?.redirectUrl,
            error: detail,
          });
          throw new HttpError(400, detail);
        }
        if (!pending || pending.expiresAt <= Date.now()) {
          throw new HttpError(
            400,
            "This authorization session is invalid or has expired. Please start again from Bob."
          );
        }
        const code = input.code?.trim();
        if (!code) {
          throw new HttpError(400, "OAuth authorization code is required");
        }
        try {
          await finishMcpOAuthRedirect({
            serverId: pending.serverId,
            endpoint: pending.endpoint,
            store: state,
            redirectUrl: pending.redirectUrl,
            authorizationCode: code,
            iss: input.iss?.trim() || undefined,
          });
        } catch (err) {
          const rawMessage = err instanceof Error ? err.message : "OAuth token exchange failed.";
          console.warn("[connectors] oauth error", {
            connectorId: pending.serverId,
            redirectUrl: pending.redirectUrl,
            error: rawMessage,
          });
          throw new HttpError(400, rawMessage);
        }
        const latestEntries = state.get<McpConnectionConfig[]>("mcpConnections") ?? [];
        const current = latestEntries.find((c) => c.id === pending.serverId);
        const enabledConn: McpConnectionConfig = current
          ? { ...current, endpoint: pending.endpoint, enabled: true }
          : {
              id: pending.serverId,
              endpoint: pending.endpoint,
              allowedTools: [],
              enabled: true,
            };
        state.set("mcpConnections", [
          ...latestEntries.filter((c) => c.id !== pending.serverId),
          enabledConn,
        ]);
        const { discoveredTools, discoveryError } = await tryDiscoverConnectorTools(
          pending.serverId,
          pending.endpoint
        );
        return send(res, 200, {
          status: "connected",
          serverId: pending.serverId,
          connector: getConnectorView(pending.serverId),
          ...(discoveredTools ? { discoveredTools } : {}),
          ...(discoveryError ? { discoveryError } : {}),
        });
      }
      const connectorMatch =
        /^\/v1\/connectors\/([^/]+)\/(connect|disconnect|discover|tools|device-cancel)$/.exec(path);
      if (connectorMatch) {
        const connectorId = McpConnection.shape.id.parse(connectorMatch[1]);
        const connectorAction = connectorMatch[2];
        if (connectorAction === "connect" && req.method === "POST") {
          const input = z
            .object({
              endpoint: z.string().min(1).max(2048).optional(),
              apiKey: z.string().max(10000).optional(),
              allowedTools: z.array(z.string().min(1).max(200)).max(100).optional(),
              name: z.string().min(1).max(120).optional(),
              skipOAuth: z.boolean().optional(),
              mode: z.enum(["oauth", "device_code", "api_key"]).optional(),
              redirectUrl: z.string().min(1).max(2048).optional(),
            })
            .strict()
            .parse(await optionalBody(req));
          const validatedRedirectUrl =
            input.redirectUrl !== undefined
              ? validateLoopbackRedirectUrl(input.redirectUrl)
              : undefined;
          const catalogEntry = findCatalogConnector(connectorId);
          const entries = state.get<McpConnectionConfig[]>("mcpConnections") ?? [];
          const existing = entries.find((c) => c.id === connectorId);
          const endpoint = input.endpoint?.trim() || existing?.endpoint || catalogEntry?.endpoint;
          if (!endpoint) {
            throw new HttpError(400, "Endpoint URL is required for custom connectors");
          }
          validateMcpEndpoint(endpoint);
          if (existing && existing.endpoint !== endpoint) {
            clearMcpCredentials(state, connectorId);
          }
          const nextConnection: McpConnectionConfig = {
            id: connectorId,
            endpoint,
            allowedTools: input.allowedTools ?? existing?.allowedTools ?? [],
            enabled: true,
          };
          state.set("mcpConnections", [
            ...entries.filter((c) => c.id !== connectorId),
            nextConnection,
          ]);

          const trimmedKey = input.apiKey?.trim();
          if (trimmedKey) {
            state.delete(mcpOAuthKey(connectorId));
            state.set(mcpBearerKey(connectorId), trimmedKey);
            purgePendingConnectorOAuthForServer(connectorId);
            cancelConnectorDeviceFlow(connectorId);
            const { discoveredTools, discoveryError } = await tryDiscoverConnectorTools(
              connectorId,
              endpoint
            );
            return send(res, 200, {
              status: "connected",
              connector: getConnectorView(connectorId),
              ...(discoveredTools ? { discoveredTools } : {}),
              ...(discoveryError ? { discoveryError } : {}),
            });
          }

          if (
            input.mode === "device_code" ||
            (!input.mode && catalogEntry?.authKind === "device_code" && input.skipOAuth !== true)
          ) {
            if (!catalogEntry?.deviceFlow) {
              throw new HttpError(
                400,
                "Device code sign-in is not supported for this connector."
              );
            }
            const clientId = process.env[catalogEntry.deviceFlow.clientIdEnv]?.trim();
            if (!clientId) {
              throw new HttpError(
                400,
                `Device code sign-in is not configured on this server (${catalogEntry.deviceFlow.clientIdEnv}). Use an API token instead.`
              );
            }
            purgePendingConnectorOAuthForServer(connectorId);
            const override = options.deviceFlowEndpoints?.[connectorId];
            let deviceCode: Awaited<ReturnType<typeof startConnectorDeviceFlow>>;
            try {
              deviceCode = await startConnectorDeviceFlow({
                serverId: connectorId,
                endpoint,
                deviceAuthorizationEndpoint:
                  override?.deviceAuthorizationEndpoint ??
                  catalogEntry.deviceFlow.deviceAuthorizationEndpoint,
                tokenEndpoint:
                  override?.tokenEndpoint ?? catalogEntry.deviceFlow.tokenEndpoint,
                clientId,
                scope: catalogEntry.deviceFlow.scope,
                onAuthorized: async (accessToken) => {
                  state.delete(mcpOAuthKey(connectorId));
                  state.set(mcpBearerKey(connectorId), accessToken);
                  const latestEntries =
                    state.get<McpConnectionConfig[]>("mcpConnections") ?? [];
                  const current = latestEntries.find((c) => c.id === connectorId);
                  const enabledConn: McpConnectionConfig = current
                    ? { ...current, endpoint, enabled: true }
                    : {
                        id: connectorId,
                        endpoint,
                        allowedTools: input.allowedTools ?? [],
                        enabled: true,
                      };
                  state.set("mcpConnections", [
                    ...latestEntries.filter((c) => c.id !== connectorId),
                    enabledConn,
                  ]);
                  await tryDiscoverConnectorTools(connectorId, endpoint);
                },
              });
            } catch (err) {
              const rawMessage =
                err instanceof Error ? err.message : "Device authorization failed";
              const cause =
                err instanceof Error ? (err as Error & { cause?: unknown }).cause : undefined;
              const causeCode =
                cause && typeof cause === "object" && "code" in cause
                  ? String((cause as { code?: unknown }).code ?? "")
                  : "";
              const causeMessage = cause instanceof Error ? cause.message : "";
              const combined = `${rawMessage} ${causeCode} ${causeMessage}`;
              if (/\b(fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT)\b/i.test(combined)) {
                return send(res, 502, {
                  error:
                    "Could not reach the device authorization server. Check the endpoint URL or try again.",
                });
              }
              return send(res, 422, { error: rawMessage });
            }
            return send(res, 200, {
              status: "device_code",
              userCode: deviceCode.userCode,
              verificationUri: deviceCode.verificationUri,
              ...(deviceCode.verificationUriComplete
                ? { verificationUriComplete: deviceCode.verificationUriComplete }
                : {}),
              expiresAt: deviceCode.expiresAt,
              intervalSec: deviceCode.intervalSec,
              connector: getConnectorView(connectorId),
            });
          }

          if (catalogEntry?.authKind === "none" || input.skipOAuth === true) {
            purgePendingConnectorOAuthForServer(connectorId);
            cancelConnectorDeviceFlow(connectorId);
            const { discoveredTools, discoveryError } = await tryDiscoverConnectorTools(
              connectorId,
              endpoint
            );
            return send(res, 200, {
              status: "connected",
              connector: getConnectorView(connectorId),
              ...(discoveredTools ? { discoveredTools } : {}),
              ...(discoveryError ? { discoveryError } : {}),
            });
          }

          const proto =
            options.tls || Boolean((req.socket as { encrypted?: boolean }).encrypted)
              ? "https"
              : "http";
          const addr = server.address();
          const fallbackHost =
            addr && typeof addr === "object" ? `${host}:${addr.port}` : `${host}:${options.port}`;
          const reqHost = req.headers.host || fallbackHost;
          const redirectUrl =
            validatedRedirectUrl ?? `${proto}://${reqHost}/v1/connectors/oauth/callback`;

          let oauthResult: Awaited<ReturnType<typeof beginMcpOAuthRedirect>>;
          try {
            oauthResult = await beginMcpOAuthRedirect({
              serverId: connectorId,
              endpoint,
              store: state,
              redirectUrl,
            });
          } catch (err) {
            const rawMessage = err instanceof Error ? err.message : "OAuth discovery failed";
            console.warn("[connectors] oauth error", {
              connectorId,
              redirectUrl,
              error: rawMessage,
            });
            const cause =
              err instanceof Error ? (err as Error & { cause?: unknown }).cause : undefined;
            const causeCode =
              cause && typeof cause === "object" && "code" in cause
                ? String((cause as { code?: unknown }).code ?? "")
                : "";
            const causeMessage = cause instanceof Error ? cause.message : "";
            const combined = `${rawMessage} ${causeCode} ${causeMessage}`;

            if (err instanceof RegistrationRejectedError) {
              let parsedBody: { error?: unknown; error_description?: unknown } | undefined;
              try {
                const candidate = JSON.parse(err.body);
                if (candidate && typeof candidate === "object") {
                  parsedBody = candidate as { error?: unknown; error_description?: unknown };
                }
              } catch {
                // Non-JSON registration error body; fall through to rawMessage.
              }
              const errCode = typeof parsedBody?.error === "string" ? parsedBody.error.trim() : "";
              const errDesc =
                typeof parsedBody?.error_description === "string"
                  ? parsedBody.error_description.trim()
                  : "";
              if (errCode === "registration_not_supported") {
                return send(res, 400, {
                  error:
                    "This server does not support automatic OAuth sign-in. Use an API token instead.",
                });
              }
              const surfaced =
                errDesc && errCode
                  ? `${errCode}: ${errDesc}`
                  : errDesc || errCode || rawMessage;
              return send(res, 422, { error: surfaced });
            }

            if (
              /does not support dynamic client registration|registration_not_supported/i.test(
                combined
              )
            ) {
              return send(res, 400, {
                error:
                  "This server does not support automatic OAuth sign-in. Use an API token instead.",
              });
            }
            if (/\b(fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT)\b/i.test(combined)) {
              return send(res, 502, {
                error:
                  "Could not reach the connector server. Check the endpoint URL or try again.",
              });
            }
            return send(res, 422, {
              error: rawMessage,
            });
          }

          if (oauthResult.status === "authorized") {
            const { discoveredTools, discoveryError } = await tryDiscoverConnectorTools(
              connectorId,
              endpoint
            );
            return send(res, 200, {
              status: "connected",
              connector: getConnectorView(connectorId),
              ...(discoveredTools ? { discoveredTools } : {}),
              ...(discoveryError ? { discoveryError } : {}),
            });
          }

          setPendingConnectorOAuth(oauthResult.state, {
            serverId: connectorId,
            endpoint,
            redirectUrl,
            expiresAt: Date.now() + PENDING_OAUTH_TTL_MS,
          });
          return send(res, 200, {
            status: "authorize",
            authorizationUrl: oauthResult.authorizationUrl,
            connector: getConnectorView(connectorId),
          });
        }

        if (connectorAction === "disconnect" && req.method === "POST") {
          const input = z
            .object({ remove: z.boolean().optional() })
            .strict()
            .parse(await optionalBody(req));
          clearMcpCredentials(state, connectorId);
          purgePendingConnectorOAuthForServer(connectorId);
          cancelConnectorDeviceFlow(connectorId);
          const entries = state.get<McpConnectionConfig[]>("mcpConnections") ?? [];
          const isCatalog = Boolean(findCatalogConnector(connectorId));
          if (input.remove === true || !isCatalog) {
            state.set(
              "mcpConnections",
              entries.filter((c) => c.id !== connectorId)
            );
          } else if (entries.some((c) => c.id === connectorId)) {
            state.set(
              "mcpConnections",
              entries.map((c) => (c.id === connectorId ? { ...c, enabled: false } : c))
            );
          }
          return send(res, 200, {
            status: "disconnected",
            connector: getConnectorView(connectorId) ?? null,
          });
        }

        if (connectorAction === "discover" && req.method === "POST") {
          const conn = (state.get<McpConnectionConfig[]>("mcpConnections") ?? []).find(
            (c) => c.id === connectorId
          );
          if (!conn) throw new HttpError(404, "Connector is not configured");
          try {
            const tools = await listMcpServerTools({
              serverId: connectorId,
              endpoint: conn.endpoint,
              store: state,
            });
            return send(res, 200, { tools, allowedTools: conn.allowedTools });
          } catch (err) {
            throw new HttpError(
              502,
              err instanceof Error ? err.message : "Tool discovery failed"
            );
          }
        }

        if (connectorAction === "device-cancel" && req.method === "POST") {
          const cancelled = cancelConnectorDeviceFlow(connectorId);
          return send(res, 200, {
            cancelled,
            connector: getConnectorView(connectorId) ?? null,
          });
        }

        if (connectorAction === "tools" && req.method === "PUT") {
          const input = z
            .object({
              allowedTools: z.array(z.string().min(1).max(200)).max(100),
              enabled: z.boolean().optional(),
            })
            .strict()
            .parse(await body(req));
          const entries = state.get<McpConnectionConfig[]>("mcpConnections") ?? [];
          const existing = entries.find((c) => c.id === connectorId);
          if (!existing) throw new HttpError(404, "Connector is not configured");
          const updated: McpConnectionConfig = {
            ...existing,
            allowedTools: input.allowedTools,
            enabled: input.enabled ?? existing.enabled,
          };
          state.set("mcpConnections", [
            ...entries.filter((c) => c.id !== connectorId),
            updated,
          ]);
          return send(res, 200, { connector: getConnectorView(connectorId) });
        }
      }
      if (path === "/v1/mcp-connections") {
        if (req.method === "GET") return send(res, 200, state.get("mcpConnections") ?? []);
        if (req.method === "PUT") {
          const connection = McpConnection.parse(await body(req)); validateMcpEndpoint(connection.endpoint);
          const entries = state.get<McpConnectionConfig[]>("mcpConnections") ?? [];
          if(entries.some(c=>c.id===connection.id&&c.endpoint!==connection.endpoint)){state.delete(`mcpKey:${connection.id}`);state.delete(`mcpOAuth:${connection.id}`);}
          state.set("mcpConnections", [...entries.filter(c => c.id !== connection.id), connection]);
          return send(res, 200, connection);
        }
        if (req.method === "DELETE") {
          const p=z.object({id:McpConnection.shape.id}).strict().parse(await body(req));
          state.set("mcpConnections",(state.get<McpConnectionConfig[]>("mcpConnections")??[]).filter(c=>c.id!==p.id));
          state.delete(`mcpKey:${p.id}`);
          state.delete(`mcpOAuth:${p.id}`);
          return send(res,200,{removed:p.id});
        }
      }
      if (path === "/v1/transfer-limits") {
        if (req.method === "GET") return send(res, 200, { uploadLimit: state.get<number>("uploadLimit") ?? 25 * 1024 * 1024,...(url.searchParams.get('messageAttachments')==='1'?{messageAttachments:1}:{}) });
        if (req.method === "PUT") {
          const limits = TransferLimits.parse(await body(req)); state.set("uploadLimit", limits.uploadLimit);
          return send(res, 200, limits);
        }
      }
      if (path === "/v1/provider" && req.method === "PUT") {
        const p = z
          .object({
            provider: z.enum(["openai","anthropic"]),
            key: z.string().min(1).max(10000),
            modelId: z.string().min(1).max(160),
          })
          .strict()
          .parse(await body(req));
        if (!runtime.models.getModel(p.provider, p.modelId))
          throw new HttpError(400, "Unknown model");
        await setProviderKey(state,p.provider,p.key);
        state.set("model", { provider: p.provider, modelId: p.modelId });
        return send(res, 200, { configured: true });
      }
      if (path === "/v1/devices" && req.method === "GET")
        return send(res, 200, state.devices());
      if (path.startsWith("/v1/devices/") && req.method === "DELETE") {
        state.revoke(Id.parse(path.split("/")[3]));
        for (const s of streams) s.end();
        return send(res, 200, { revoked: true });
      }
      if (path === "/v1/library") {
        if (req.method === "GET") {
          const library=await h.snapshot(Library,runtime.library.id,ctx),metadata=await h.snapshot(SkillMetadata,runtime.library.id,ctx);
          return send(res,200,{...library,skills:Object.fromEntries(Object.entries(library?.skills??{}).filter(([name])=>!metadata?.skills[name]?.archived)),commands:[delegationMenuCommand,{name:'btw',description:'Ask a tool-free side question using a recent chat snapshot without interrupting the main task.'},{name:'compact',description:'Compact the current chat context (or schedule a fresh AGY session on the next turn).'},{name:'learn',description:'Learn a reusable skill from sources or this workflow.'},{name:'new',description:'Clear active context and start fresh in this chat without deleting history.'},{name:'refine',description:'Review this conversation to improve memory and skills.'}],archivedSkills:Object.entries(metadata?.skills??{}).filter(([,skill])=>skill.archived).map(([name])=>name)});
        }
        if(req.method==='PATCH'){
          const text=z.string().max(32000),skillValue=Skill.omit({name:true});
          const change=z.discriminatedUnion('field',[
            z.object({field:z.literal('instructions'),expected:text,value:text}).strict(),
            z.object({field:z.literal('template'),name:z.string().min(1).max(80).refine(name=>name!=='__proto__'),expected:text.nullable(),value:text.nullable()}).strict(),
            z.object({field:z.literal('skill'),name:Skill.shape.name,expected:skillValue.nullable(),value:skillValue.nullable()}).strict(),
          ]).parse(await body(req));
          await runtime.library.commit(async tx=>{
            const library=await tx.doc(Library,runtime.library.id);
            const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
            if(change.field==='instructions'){
              if(library.instructions===change.value)return;
              if(library.instructions!==change.expected)throw new HttpError(409,'Default instructions changed. Read the latest value before saving again.');
              library.instructions=change.value;
            }else if(change.field==='template'){
              const current=Object.hasOwn(library.templates,change.name)?library.templates[change.name]:null;
              if(current===change.value)return;
              if(current!==change.expected)throw new HttpError(409,'This template changed. Read the latest value before saving again.');
              if(change.value===null)delete library.templates[change.name];
              else library.templates[change.name]=change.value;
            }else{
              const metadata=await tx.doc(SkillMetadata,runtime.library.id);
              const item=Object.hasOwn(library.skills,change.name)&&!metadata.skills[change.name]?.archived?library.skills[change.name]:undefined;
              const current=item?{description:item.description,markdown:item.markdown,enabled:item.enabled}:null;
              if(same(current,change.value))return;
              if(!same(current,change.expected))throw new HttpError(409,'This skill changed. Read the latest value before saving again.');
              if(change.value===null)await mutateSkill(tx,runtime.library.id,runtime.library.id,{name:change.name,action:'archive'});
              else{
                if(metadata.skills[change.name]?.archived)await mutateSkill(tx,runtime.library.id,runtime.library.id,{name:change.name,action:'restore'});
                await mutateSkill(tx,runtime.library.id,runtime.library.id,{...change.value,name:change.name,action:'save'});
              }
            }
          },ctx);
          return send(res,200,{saved:true});
        }
        if (req.method === "PUT") {
          const value = z
            .object({
              instructions: z.string().max(32000),
              templates: z.record(z.string().max(80), z.string().max(32000)),
            })
            .strict()
            .parse(await body(req));
          await runtime.library.commit(async (tx) => {
            Object.assign(await tx.doc(Library, runtime.library.id), value);
          }, ctx);
          return send(res, 200, { saved: true });
        }
      }
      if (path === "/v1/skills" && req.method === "PUT") {
        const p = Skill.parse(await body(req));
        const result=await runtime.library.commit(async tx=>{
          if((await tx.doc(SkillMetadata,runtime.library.id)).skills[p.name]?.archived)await mutateSkill(tx,runtime.library.id,runtime.library.id,{name:p.name,action:'restore'});
          return mutateSkill(tx,runtime.library.id,runtime.library.id,{...p,action:'save'});
        },ctx);
        return send(res, 200, { saved: result.persisted,...result });
      }
      if (path.startsWith("/v1/skills/") && req.method === "DELETE") {
        const name = z
          .string()
          .regex(/^[a-z0-9][a-z0-9-]{0,63}$/)
          .parse(path.split("/")[3]);
        const result=await runtime.library.commit(async tx=>{
          const library=await tx.doc(Library,runtime.library.id),metadata=await tx.doc(SkillMetadata,runtime.library.id);
          if(!Object.hasOwn(library.skills,name)||metadata.skills[name]?.archived)return {persisted:true,archived:true};
          return mutateSkill(tx,runtime.library.id,runtime.library.id,{name,action:'archive'});
        },ctx);
        return send(res, 200, { deleted:result.persisted,...result });
      }
      if (path === "/v1/chats") {
        if (req.method === "GET") {
          const requested=decodeCursor(state,'chats',url.searchParams.get('cursor'));
          const page=await h.commit(async tx=>{
            let cursor=requested;const visible=[];
            // Skip owned children without stranding older ownerless sessions behind a full raw page.
            // Bound each request; an empty filtered page may still carry a continuation cursor.
            for(let scanned=0;scanned<10;scanned++){
              const batch=await tx.scanConversations({order:'descending'},100-visible.length,cursor);
              visible.push(...batch.items.filter(c=>c.id!==runtime.library.id&&c.owner===undefined));
              cursor=batch.next;
              if(visible.length>=100||!cursor)break;
            }
            return {items:visible,next:cursor};
          },ctx);
          // Child conversations remain durable and reachable via Agents/direct transcript access;
          // they simply do not belong in the regular top-level Sessions list.
          const items=await Promise.all(page.items.map(async c=>{
            const [meta,ui,retired]=await Promise.all([h.snapshot(ChatMeta,c.id,ctx),h.snapshot(SessionUI,c.id,ctx),h.snapshot(RetiredChat,c.id,ctx)]);
            return {
              ...c,
              lastActivityAt:sessionActivity.lastActivityAt(c.id),
              meta:{...meta,...ui,profile:retiredMetadata(retired??{})},
            };
          }));
          return send(res,200,{items,next:encodeCursor(state,'chats',page.next)});
        }
        if (req.method === "POST") {
          const p = CreateChat.parse(await body(req));
          validateDirectory(p.cwd);
          if(p.model&&isRetiredProvider(p.model.provider))throw new HttpError(403,'This local-model integration was removed');
          const selectedModel=p.model??state.get<{provider:string;modelId:string}>('model');
          if(selectedModel&&isRetiredProvider(selectedModel.provider))throw new HttpError(403,'This local-model integration was removed');
          if (p.model && !runtime.models.getModel(p.model.provider, p.model.modelId)) throw new HttpError(400, "Unknown model");
          const defaultThinking=Configure.shape.thinkingLevel.parse(state.get('thinkingLevel'));
          const supported=selectedModel?runtime.models.getModel(selectedModel.provider,selectedModel.modelId):undefined;
          let cleanupReceipt:string|undefined;
          const creator=state.authenticate(token);
          if(!creator)throw new HttpError(401,'Device authorization required');
          const creatorId=String(creator.id);
          const chat = await h.createConversation(
            {
              ownership: { kind: "ownerless" },
              agent: {
                model: p.model ?? state.get("model"),
                thinkingLevel: defaultThinking&&supported&&getSupportedThinkingLevels(supported).includes(defaultThinking)?defaultThinking:undefined,
                cwd: p.cwd ?? state.get("cwd"),
                instructions: p.instructions,
              },
              init: async (tx, c) => {
                (await tx.doc(ChatMeta, c)).title = p.title;
                cleanupReceipt=await markNewSession(tx,c,creatorId);
              },
            },
            ctx
          );
          return send(res, 201, { id: chat.id,cleanupReceipt });
        }
      }
      const match = /^\/v1\/chats\/([^/]+)(?:\/(.*))?$/.exec(path);
      if (match) {
        const id = z.coerce
            .number()
            .int()
            .positive()
            .safe()
            .parse(match[1]) as ConversationId,
          action = match[2] ?? "";
        if (id === runtime.library.id)
          throw new HttpError(403, "Reserved resource");
        const chat = await h.conversation(id, ctx);
        if (!chat) throw new HttpError(404, "Conversation not found");
        const initialDevice=state.authenticate(token);
        if(!initialDevice)throw new HttpError(401,'Device authorization required');
        const deviceId=String(initialDevice.id);
        const fence=()=>{if(String(state.authenticate(token)?.id??'')!==deviceId)throw new HttpError(401,'Device authorization required');};
        if(action==='empty-cleanup'&&req.method==='POST'){
          const input=z.object({receipt:z.string().uuid()}).strict().parse(await body(req));fence();
          return send(res,200,await cleanupNewSession(h,id,deviceId,input.receipt));
        }
        if(action==='empty-cleanup/keep'&&req.method==='POST'){
          const input=z.object({receipt:z.string().uuid()}).strict().parse(await body(req));fence();
          const provenance=await h.snapshot(NewSession,id,ctx);
          const restored=provenance?.deviceId===deviceId&&provenance.receipt===input.receipt?await keepNewSession(h,id):undefined;
          return send(res,200,{kept:!!provenance&&provenance.deviceId===deviceId&&provenance.receipt===input.receipt,...restored});
        }
        const provenance=await h.snapshot(NewSession,id,ctx);
        // Any mutation (including uploads, side chat and terminals) or another
        // device opening the chat retains it. Same-device background streams
        // must not resurrect cleanup; explicit reentry uses the keep endpoint.
        // Commit this fence before asynchronous work/admission can begin.
        if(provenance?.receipt&&(provenance.deviceId!==deviceId||!['GET','HEAD'].includes(req.method??'')||/^(btw|terminal)(\/|$)/.test(action)))await keepNewSession(h,id);
        const retired=await isRetired(h,id);
        if(retired&&!['GET','HEAD'].includes(req.method??'')&&action!=='metadata'&&action!=='stop'&&!(action===''&&req.method==='DELETE'))throw new HttpError(410,retiredMessage);
        if(action==='follow-up-queue'||action.startsWith('follow-up-queue/')){
          if(retired)throw new HttpError(410,retiredMessage);
          const route=/^follow-up-queue(?:\/([^/]+))?$/.exec(action);
          if(!route)throw new HttpError(404,'Follow-up queue route not found');
          const key=route[1]?z.string().uuid().parse(route[1]):undefined;
          if((!key&&req.method!=='GET')||(key&&req.method!=='DELETE'))throw new HttpError(405,'Unsupported follow-up queue operation');
          const prefix=`device:${deviceId}:`;
          const result=await h.commit(async tx=>{
            const record=await tx.conversation(id);
            if(!record||record.owner||(await tx.doc(SessionUI,id)).trashed)throw new HttpError(403,'Open a writable main conversation to manage queued follow-ups');
            const inbox=await tx.doc(InboxDoc,id);
            if(key){
              const submission=await tx.submissionByRequest(id,prefix+key);
              if(!submission||submission.type!=='input')throw new HttpError(404,'Follow-up not found');
              if(submission.status!=='queued'||!inbox.items.some(item=>item.id===submission.id&&item.mode==='followUp'&&item.entry?.kind==='bob.user')){
                throw new HttpError(409,'This follow-up is no longer cancellable');
              }
              return {submissionId:submission.id} as const;
            }
            const items:{requestId:string;text:string}[]=[];
            for(const item of inbox.items){
              if(item.mode!=='followUp'||item.entry?.kind!=='bob.user')continue;
              const data=z.object({requestId:z.string().uuid(),text:z.string()}).safeParse(item.entry.data);
              if(!data.success)continue;
              const submission=await tx.submissionByRequest(id,prefix+data.data.requestId);
              if(submission?.id!==item.id||submission.type!=='input'||submission.status!=='queued')continue;
              if(items.length===50)return {items,truncated:true} as const;
              items.push({requestId:data.data.requestId,text:data.data.text.slice(0,240)});
            }
            return {items,truncated:false} as const;
          },ctx);
          fence();
          if(result.submissionId!==undefined){
            // Durable rechecks queued vs. placed atomically and settles the native receipt.
            const outcome=await h.abortSubmission(result.submissionId,ctx,id);
            if(outcome!=='aborted')throw new HttpError(409,'This follow-up is no longer cancellable');
            return send(res,200,{backendId:state.id,conversationId:Number(id),status:'cancelled'});
          }
          return send(res,200,{backendId:state.id,conversationId:Number(id),items:result.items,truncated:result.truncated});
        }
        if(action==='btw'||action.startsWith('btw/')){
          if(retired)throw new HttpError(410,retiredMessage);
          const record=await h.commit(tx=>tx.conversation(id),ctx);
          if(!record||record.owner)throw new HttpError(403,'Open a main conversation to use side chat');
          if((await h.snapshot(SessionUI,id,ctx))?.trashed)throw new HttpError(403,'Restore this conversation before using side chat');
          const device=state.authenticate(token);if(!device)throw new HttpError(401,'Device authorization required');
          if(action==='btw/discard'&&req.method==='POST'){
            z.object({allForDevice:z.literal(true)}).strict().parse(await body(req));
            return send(res,200,{discarded:btw.discardDevice(String(device.id))});
          }
          const route=/^btw(?:\/([^/]+)(?:\/(messages|cancel))?)?$/.exec(action);
          if(!route)throw new HttpError(404,'Side-chat route not found');
          const thread=route[1]?z.string().uuid().parse(route[1]):undefined,operation=route[2];
          if(!thread&&req.method==='POST'){
            z.object({}).strict().parse(await body(req));
            return send(res,201,await btw.create(chat,String(device.id),ctx));
          }
          if(thread&&!operation&&req.method==='GET'){
            const view=btw.get(id,String(device.id),thread);
            return send(res,200,url.searchParams.get('revision')===String(view.revision)?{unchanged:true}:view);
          }
          if(thread&&!operation&&req.method==='DELETE'){
            btw.remove(id,String(device.id),thread);return send(res,200,{discarded:true});
          }
          if(thread&&operation==='messages'&&req.method==='POST'){
            const input=z.object({requestId:z.string().uuid(),text:z.string().trim().min(1).max(4000)}).strict().parse(await body(req));
            // Body reads can yield while an update starts draining. Recheck at
            // the paid admission boundary; the manager publishes active state synchronously.
            if(state.get('maintenanceHome')&&withMaintenance(state,store=>store.get('draining')))throw new HttpError(503,'Backend update is waiting for active work; retry after reconnect');
            return send(res,202,btw.submit(id,String(device.id),thread,input.requestId,input.text));
          }
          if(thread&&operation==='cancel'&&req.method==='POST'){
            z.object({}).strict().parse(await body(req));return send(res,200,btw.cancel(id,String(device.id),thread));
          }
          throw new HttpError(405,'Unsupported side-chat operation');
        }
        if(action==='compact'&&req.method==='POST'){
          const record=await h.commit(tx=>tx.conversation(id),ctx);
          if(!record||record.owner)throw new HttpError(403,'Open a main conversation to compact context');
          if((await h.snapshot(SessionUI,id,ctx))?.trashed)throw new HttpError(403,'Restore this conversation before compacting context');
          const raw=await body(req,4096);
          const p=raw&&typeof raw==='object'&&!Array.isArray(raw)?z.object({instructions:z.string().trim().max(1000).optional()}).strict().parse(raw):{};
          fence();
          const outcome=await chat.commit(async tx=>{
            const doc=await tx.doc(ChatRuntime,id);
            const live=await tx.doc(LiveDoc,id);
            if((await tx.doc(SessionUI,id)).trashed)throw new HttpError(403,'Restore this conversation before compacting context');
            fence();
            if(live.run||doc.activeRun?.status==='running')throw new HttpError(409,'Wait for the active turn to finish before compacting context');
            if(doc.runtime==='omp')throw new HttpError(400,'OMP compacts its own session. Bob will not compact the Pi transcript or send a compact request.');
            if(doc.runtime==='agy'){
              delete doc.sessions.agy;
              doc.pendingAgyRotation={requestedAt:Date.now()};
              delete live.compactionFailure;
              return 'agy' as const;
            }
            return 'pi' as const;
          },ctx);
          if(outcome==='agy')return send(res,200,{ok:true,runtime:'agy',pendingRotation:true});
          if((await h.snapshot(ChatRuntime,id,ctx))?.runtime!=='pi')throw new HttpError(409,'Conversation runtime changed; retry compacting.');
          const taskId=await chat.compact(p.instructions||undefined,ctx);
          return send(res,202,{ok:true,taskId});
        }
        if(action==='reset'&&req.method==='POST'){
          const record=await h.commit(tx=>tx.conversation(id),ctx);
          if(!record||record.owner)throw new HttpError(403,'Open a main conversation to clear context');
          if((await h.snapshot(SessionUI,id,ctx))?.trashed)throw new HttpError(403,'Restore this conversation before clearing context');
          fence();
          const [live,rt,inspection]=await Promise.all([h.snapshot(LiveDoc,id,ctx),h.snapshot(ChatRuntime,id,ctx),h.inspect(ctx)]);
          const status=conversationAgentStatus(inspection,id,live);
          if(status==='working'||status==='stopping'||rt?.activeRun?.status==='running'){
            throw new HttpError(409,'Wait for the active turn to finish before clearing context');
          }
          const currentCtx=await chat.context(ctx);
          const last=currentCtx.entries.at(-1);
          if(last?.kind!=='pi.reset'){
            await chat.reset(NEW_CHAT_CONTEXT_NOTE,ctx);
          }
          // Retire cached external runtime sessions and stale live failures so the reset chat starts clean.
          await chat.commit(async tx=>{
            const doc=await tx.doc(ChatRuntime,id);
            const live=await tx.doc(LiveDoc,id);
            doc.sessions={};
            delete doc.pendingAgyRotation;
            delete live.compactionFailure;
            delete live.runFailure;
          },ctx);
          return send(res,200,{ok:true,reset:true});
        }
        if(action==='awaiting-replies'&&req.method==='GET'){
          const rows=await runtime.agentMailbox.listAwaitingReplies(id,ctx);
          return send(res,200,{rows});
        }
        if(action==='awaiting-replies/dismiss'&&req.method==='POST'){
          fence();
          await runtime.agentMailbox.dismissAwaitingReplies(id,ctx);
          return send(res,200,{ok:true});
        }
        if(action==='mailbox-send'&&req.method==='POST'){
          if(retired)throw new HttpError(410,retiredMessage);
          const record=await h.commit(tx=>tx.conversation(id),ctx);
          if(!record||record.owner)throw new HttpError(403,'Open a main conversation to message another agent');
          if((await h.snapshot(SessionUI,id,ctx))?.trashed)throw new HttpError(403,'Restore this conversation before messaging another agent');
          const input=z.object({
            recipientAgentIds:z.array(z.string().trim().min(1).max(128)).min(1).max(8),
            text:z.string().trim().min(1).max(20000),
            replyToMessageId:z.string().trim().min(1).max(128).optional(),
            expectsReply:z.boolean().optional(),
            idempotencyKey:z.string().trim().min(1).max(128).optional(),
          }).strict().parse(await body(req,32768));
          fence();
          const result=await runtime.agentMailbox.sendMessage({
            senderConversationId:id,
            recipientAgentIds:input.recipientAgentIds,
            text:input.text,
            replyToMessageId:input.replyToMessageId,
            expectsReply:input.expectsReply,
            idempotencyKey:input.idempotencyKey,
          },ctx);
          return send(res,200,result);
        }
        if(action==='terminal'){
          if(!['GET','POST','DELETE'].includes(req.method??''))throw new HttpError(405,'Terminal supports GET, POST and DELETE');
          if(retired)throw new HttpError(410,retiredMessage);
          const record=await h.commit(tx=>tx.conversation(id),ctx);
          if(!record||record.owner)throw new HttpError(403,'Open a main conversation to use its terminal');
          if((await h.snapshot(SessionUI,id,ctx))?.trashed)throw new HttpError(403,'Restore this conversation before using its terminal');
          const device=state.authenticate(token);
          if(!device)throw new HttpError(401,'Device authorization required');
          const deviceId=String(device.id),conversationId=String(id);
          if(req.method==='DELETE'){
            const input=z.object({sessionId:z.string().uuid()}).strict().parse(await body(req,1024));
            activeTerminals++;
            try{return send(res,200,await terminal.disconnect(deviceId,conversationId,input.sessionId));}finally{activeTerminals--;}
          }
          const agent=await chat.agent(ctx),cwd=agent.cwd??state.get<string>('cwd')??process.cwd();
          if(req.method==='GET')return send(res,200,await terminal.status(deviceId,conversationId,cwd));
          const input=z.object({requestId:z.string().uuid()}).strict().parse(await body(req,1024));
          activeTerminals++;
          try{return send(res,200,await terminal.connect(deviceId,conversationId,cwd,input.requestId));}finally{activeTerminals--;}
        }
        if(action==='phone-tools'&&req.method==='POST')return send(res,200,await claimPhoneTool(h,runtime.library,chat,String(state.authenticate(token)!.id),await body(req,70000),ctx,runtime.agentDispatch.authorizeOrigin));
        if(action==='managed-agy'&&req.method==='POST'){const input=await body(req,4096);fence();return send(res,200,await runtime.managedAgy.respond(chat,deviceId,input,fence));}
        if(action==='diagnostics'&&req.method==='POST')return send(res,200,await respondDiagnostics(state,chat,String(state.authenticate(token)!.id),await body(req,65536),runtime.agentDispatch.authorizeOrigin));
        // Additive, versioned UI-only document; the existing ChatMeta and task
        // schemas stay unchanged. Trash never removes Durable history.
        if (action === "metadata" && req.method === "PUT") {
          const patch=z.object({title:z.string().trim().min(1).max(160).optional(),pinned:z.boolean().optional(),archived:z.boolean().optional(),trashed:z.boolean().optional()}).strict().refine(value=>Object.keys(value).length>0).parse(await body(req));
          const meta=await chat.commit(async tx=>{
            const value=await tx.doc(ChatMeta,id);
            if(patch.title!==undefined)value.title=patch.title;
            const flags=await tx.doc(SessionUI,id);
            for(const key of ['pinned','archived','trashed'] as const)if(patch[key]!==undefined)flags[key]=patch[key];
            if(flags.trashed){flags.archived=false;flags.pinned=false;}
            return {...JSON.parse(JSON.stringify(value)),...flags};
          },ctx);
          if(patch.archived===false)sessionActivity.touch(id);
          return send(res,200,{id,meta});
        }
        if (action === "" && req.method === "DELETE") {
          const meta=await chat.commit(async tx=>{
            const value=await tx.doc(ChatMeta,id),flags=await tx.doc(SessionUI,id);
            flags.trashed=true;flags.archived=false;flags.pinned=false;
            return {...JSON.parse(JSON.stringify(value)),...flags};
          },ctx);
          return send(res,200,{id,meta,deleted:true,recoverable:true});
        }
        if (action === "" && req.method === "GET") {
          const view = await chat.watch(ctx);
          try {
            return send(res, 200, { backendId: state.id, view: await present(await createConversationProjection(chat, ctx)(view.value), id, String(state.authenticate(token)!.id), chat) });
          } finally {
            await view.stop();
          }
        }
        if (action === "ui" && req.method === "GET") return send(res, 200, await runtime.interactive.list(h, chat));
        if(action==='history-access')throw new HttpError(410,'History access is automatic; per-conversation grants are no longer used');
        if(action.startsWith('tasks/')&&req.method==='GET') {
          const taskId=z.coerce.number().int().positive().safe().parse(action.slice(6)) as TaskId;
          const task=await h.getTask(taskId,ctx);
          if(!task||task.conversationId!==id)throw new HttpError(404,'Task not found in this conversation');
          return send(res,200,{backendId:state.id,conversationId:id,id:task.id,kind:task.kind,background:task.background,state:task.state});
        }
        const visualData = /^ui\/([^/]+)\/data$/.exec(action);
        if (visualData && req.method === 'GET') {
          const after=url.searchParams.has('after')?z.coerce.number().int().nonnegative().safe().parse(url.searchParams.get('after')):undefined;
          return send(res,200,await runtime.interactive.data(h,chat,visualData[1],after));
        }
        const uiAction = /^ui\/([^/]+)\/(open|call|close)$/.exec(action);
        if (uiAction && req.method === "POST") {
          const deviceId = z.string().uuid().parse(state.authenticate(token)!.id);
          if (uiAction[2] === "open") return send(res, 200, await runtime.interactive.open(h, chat, uiAction[1], deviceId));
          if (uiAction[2] === "call") {
            if(!(await chat.agent(ctx)).extensions.some(e=>e.name==='bob.interactive'))throw new HttpError(403,'Interactive module is not selected in this conversation');
            return send(res, 200, await runtime.interactive.call(h, chat, uiAction[1], deviceId, await body(req)));
          }
          const p = z.object({ capability: z.string().uuid() }).strict().parse(await body(req));
          runtime.interactive.close(p.capability, deviceId); return send(res, 200, { closed: true });
        }
        if (action === "artifacts" && req.method === "POST")
          return send(res, 201, await receiveArtifact(req, state, chat));
        if (action.startsWith("artifacts/") && (req.method === "GET" || req.method === "HEAD")) {
          await downloadArtifact(res, state, chat, action.slice(10), {range:typeof req.headers.range==='string'?req.headers.range:undefined,method:req.method});
          return;
        }
        if (action === "history" && req.method === "GET") {
          // Exact originals are opt-in, never part of automatic phone hydration.
          if(url.searchParams.has('entryId')){
            const entryId=z.coerce.number().int().positive().safe().parse(url.searchParams.get('entryId')) as EntryId;
            const page=await chat.entries({minEntryId:entryId,maxEntryId:entryId},1,undefined,ctx);
            const entry=page.items.find(item=>item.id===entryId);
            if(!entry)throw new HttpError(404,'Entry not found in this conversation');
            return send(res,200,{backendId:state.id,conversationId:id,coverage:'stored-entry',entry:redactCatalogueEntries([entry])[0]});
          }
          const resource=`history:${id}`,cursor=decodeCursor(state,resource,url.searchParams.get('cursor'));
          const query=(url.searchParams.get('query')??'').trim().slice(0,160),limit=Math.min(Math.max(Number(url.searchParams.get('limit')??100)||100,1),100);
          const page=await chat.entries({order:'descending'},limit,cursor,ctx);
          let items=await runtime.replyPresentation(id,await presentMemoryStatuses(h,id,await presentSubagentReports(h,id,page.items)));
          if(query){const terms=query.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter(x=>x.length>1).slice(0,12);items=items.filter(entry=>{const text=JSON.stringify(entry).toLocaleLowerCase();return terms.some(term=>text.includes(term));});}
          return send(res,200,{backendId:state.id,conversationId:id,coverage:'stored-entries',items:redactCatalogueEntries(mobileTranscriptEntries(items)),next:encodeCursor(state,resource,page.next),...(query?{filtered:true,query}:{})});
        }
        if (action === "runtime" && req.method === "GET") {
          return send(res, 200, await runtime.chatRuntime.view(id));
        }
        if (action === "runtime" && req.method === "PUT") {
          await requireActiveConversation(h,id);
          const record=await h.commit(tx=>tx.conversation(id),ctx);
          if(!record||record.owner)throw new HttpError(403,'Open a main conversation to switch runtime');
          if((await h.snapshot(SessionUI,id,ctx))?.trashed)throw new HttpError(403,'Restore this conversation before switching runtime');
          const selection = ChatRuntimeSelection.parse(await body(req));
          return send(res, 200, await runtime.chatRuntime.selectRuntime(chat, selection,{token,deviceId:String(state.authenticate(token)?.id??'')}));
        }
        if (action === "configure" && req.method === "GET") {
          const agent = await chat.agent(ctx);
          return send(res, 200, { model: agent.model, thinkingLevel:agent.thinkingLevel, cwd: retired?null:agent.cwd ?? state.get("cwd") ?? process.cwd(), instructions: agent.instructions ?? null,profile:retiredMetadata(await h.snapshot(RetiredChat,id,ctx)??{}) });
        }
        if(action==='modules') {
          if(req.method==='GET')return send(res,200,await listModules(state,runtime,chat));
          if(req.method==='PUT')return send(res,200,await selectModules(state,runtime,chat,ModuleSelection.parse(await body(req)).ids));
        }
        if (action === "todos" && req.method === "PUT") {
          const todo = z.object({ items: z.array(z.object({ text: z.string().max(4000), done: z.boolean() }).strict()).max(1000) }).strict().parse(await body(req));
          await chat.commit(async tx => { (await tx.doc(Todos, id)).items = todo.items; }, ctx);
          return send(res, 200, todo);
        }
        if (action === "configure" && req.method === "PUT") {
          await requireActiveConversation(h,id);
          const configuration = Configure.parse(await body(req)); validateDirectory(configuration.cwd);
          if(configuration.model&&isRetiredProvider(configuration.model.provider))throw new HttpError(403,'This local-model integration was removed');
          if (configuration.model && !runtime.models.getModel(configuration.model.provider, configuration.model.modelId)) throw new HttpError(400, "Unknown model");
          if(configuration.model||configuration.thinkingLevel){
            const current=await chat.agent(ctx),ref=configuration.model??current.model;
            const model=ref?runtime.models.getModel(ref.provider,ref.modelId):undefined;
            if(!model)throw new HttpError(400,'Select a model first');
            const supported=getSupportedThinkingLevels(model);
            if(configuration.thinkingLevel&&!supported.includes(configuration.thinkingLevel))throw new HttpError(400,'Thinking effort is not supported by this model');
            if(configuration.model&&!configuration.thinkingLevel&&!supported.includes(current.thinkingLevel))configuration.thinkingLevel=supported.includes('medium')?'medium':supported[0];
          }
          await chat.configure(configuration, ctx);
          return send(res, 200, { configured: true });
        }
        if (action === "messages" && req.method === "POST") {
          const p = Message.parse(await body(req));
          const initialDevice=state.authenticate(token);
          if(!initialDevice)throw new HttpError(401,'Device authorization required');
          const requestId = `device:${initialDevice.id}:${p.requestId}`;
          const existing = await h.commit(
            (tx) => tx.submissionByRequest(id, requestId),
            ctx
          );
          const title=conversationTitle(p.text);
          const nameSession=async()=>{
            if(!title)return;
            await chat.commit(async tx=>{
              const meta=await tx.doc(ChatMeta,id);
              if(isPlaceholderTitle(meta.title))meta.title=title;
            },ctx);
          };
          if (existing) {
            if(String(state.authenticate(token)?.id??'')!==String(initialDevice.id))throw new HttpError(401,'Device authorization required');
            await nameSession();return send(res, 200, existing);
          }
          if(/^\/btw(?:\s|$)/i.test(p.text.trim()))throw new HttpError(400,'Update the Bob app and open /btw in its separate side-chat workspace. No main-chat input was admitted.');
          // Authenticated owner commands are admitted without model authentication or inference.
          const delegationCommand=await handleDelegationCommand(state,h,runtime.delegation,chat,p.text,requestId,p.requestId,p.questionId,p.attachmentIds?.length??0);
          if(delegationCommand)return send(res,200,delegationCommand);

          const trimmedText=p.text.trim();
          const appendCommandReceipt=async(tx:Tx,command:'compact',reply:string):Promise<SubmissionRecord>=>{
            const timestamp=Date.now();
            const user=await tx.appendEntry(id,{kind:'bob.user',data:{text:p.text,requestId:p.requestId,allowSubagents:false,command},model:[{role:'user',content:p.text,timestamp}]});
            const answer=await tx.appendEntry(id,{kind:'pi.assistant',data:{source:'owner-command',command},model:[{role:'assistant',content:[{type:'text',text:reply}],api:'bob-command',provider:'bob',model:`${command}-command`,stopReason:'stop',timestamp,usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}}]});
            return tx.createSubmission({conversationId:id,requestId,type:'input',status:'done',entry:user.id,answer:answer.id});
          };
          const newMatch=/^\/new(?:\s+([\s\S]*))?$/i.exec(trimmedText);
          if(newMatch){
            if((p.attachmentIds?.length??0)>0)throw new HttpError(400,'/new is text-only. Remove attachments before resetting context.');
            if(newMatch[1]?.trim())throw new HttpError(400,'Usage: /new (takes no arguments).');
            const record=await h.commit(tx=>tx.conversation(id),ctx);
            if(!record||record.owner)throw new HttpError(403,'Open a main conversation to clear context');
            if((await h.snapshot(SessionUI,id,ctx))?.trashed)throw new HttpError(403,'Restore this conversation before clearing context');
            fence();
            const [live,rt,inspection]=await Promise.all([h.snapshot(LiveDoc,id,ctx),h.snapshot(ChatRuntime,id,ctx),h.inspect(ctx)]);
            const status=conversationAgentStatus(inspection,id,live);
            if(status==='working'||status==='stopping'||rt?.activeRun?.status==='running'){
              throw new HttpError(409,'Wait for the active turn to finish before clearing context');
            }
            const userStep=await chat.commit(async tx=>{
              const prior=await tx.submissionByRequest(id,requestId);
              if(prior)return {existing:prior};
              const timestamp=Date.now();
              const user=await tx.appendEntry(id,{kind:'bob.user',data:{text:p.text,requestId:p.requestId,allowSubagents:false,command:'new'},model:[{role:'user',content:p.text,timestamp}]});
              return {user};
            },ctx);
            if('existing' in userStep&&userStep.existing)return send(res,200,userStep.existing);
            await chat.reset(NEW_CHAT_CONTEXT_NOTE,ctx);
            const resetEntry=(await chat.context(ctx)).entries.at(-1);
            const submission=await chat.commit(async tx=>{
              const prior=await tx.submissionByRequest(id,requestId);
              if(prior)return prior;
              const doc=await tx.doc(ChatRuntime,id);
              const liveDoc=await tx.doc(LiveDoc,id);
              doc.sessions={};
              delete doc.pendingAgyRotation;
              delete liveDoc.compactionFailure;
              delete liveDoc.runFailure;
              return tx.createSubmission({conversationId:id,requestId,type:'input',status:'done',entry:userStep.user.id,answer:(resetEntry??userStep.user).id});
            },ctx);
            return send(res,200,submission);
          }
          const compactMatch=/^\/compact(?:\s+([\s\S]*))?$/i.exec(trimmedText);
          if(compactMatch){
            if((p.attachmentIds?.length??0)>0)throw new HttpError(400,'/compact is text-only. Remove attachments before compacting context.');
            const instructions=compactMatch[1]?.trim()||undefined;
            if(instructions&&instructions.length>1000)throw new HttpError(400,'Compaction instructions must be at most 1,000 characters.');
            const record=await h.commit(tx=>tx.conversation(id),ctx);
            if(!record||record.owner)throw new HttpError(403,'Open a main conversation to compact context');
            if((await h.snapshot(SessionUI,id,ctx))?.trashed)throw new HttpError(403,'Restore this conversation before compacting context');
            fence();
            const outcome=await chat.commit(async tx=>{
              const prior=await tx.submissionByRequest(id,requestId);
              if(prior)return {kind:'existing' as const,submission:prior};
              const doc=await tx.doc(ChatRuntime,id);
              const liveDoc=await tx.doc(LiveDoc,id);
              if((await tx.doc(SessionUI,id)).trashed)throw new HttpError(403,'Restore this conversation before compacting context');
              fence();
              if(liveDoc.run||doc.activeRun?.status==='running')throw new HttpError(409,'Wait for the active turn to finish before compacting context');
              if(doc.runtime==='omp'){
                return {kind:'done' as const,submission:await appendCommandReceipt(tx,'compact','OMP compacts its own session automatically. Bob did not compact the Pi transcript.')};
              }
              if(doc.runtime==='agy'){
                delete doc.sessions.agy;
                doc.pendingAgyRotation={requestedAt:Date.now()};
                delete liveDoc.compactionFailure;
                return {kind:'done' as const,submission:await appendCommandReceipt(tx,'compact','Scheduled a fresh AGY session with a clean handoff on the next turn.')};
              }
              return {kind:'pi' as const};
            },ctx);
            if(outcome.kind==='existing'||outcome.kind==='done')return send(res,200,outcome.submission);
            if((await h.snapshot(ChatRuntime,id,ctx))?.runtime!=='pi')throw new HttpError(409,'Conversation runtime changed; retry compacting.');
            await chat.compact(instructions,ctx);
            const submission=await chat.commit(async tx=>{
              const prior=await tx.submissionByRequest(id,requestId);
              if(prior)return prior;
              return appendCommandReceipt(tx,'compact','Context compaction started.');
            },ctx);
            return send(res,200,submission);
          }

          const selectedRuntime=await runtime.chatRuntime.selected(id);
          if(selectedRuntime!=='pi'){
            const record=await h.commit(tx=>tx.conversation(id),ctx);
            if(!record||record.owner)throw new HttpError(403,'External CLI runtimes require an active main conversation');
            if((await h.snapshot(SessionUI,id,ctx))?.trashed)throw new HttpError(403,'Restore this conversation before sending messages');
            const device=state.authenticate(token);
            if(!device||requestId!==`device:${device.id}:${p.requestId}`)throw new HttpError(401,'Device authorization required');
            const turn=await runtime.chatRuntime.submitTurn(chat,{
              token,allowSubagents:p.allowSubagents,
              runtime:selectedRuntime,
              text:p.text,
              requestId,
              clientRequestId:p.requestId,
              deviceId:String(device.id),
              attachmentIds:p.attachmentIds,
              questionId:p.questionId,
            });
            await nameSession();
            return send(res,turn.existing?200:202,turn.status);
          }

          const previousQuestion = (await h.snapshot(Questions, id, ctx))?.pending;
          if (p.questionId && previousQuestion?.id !== p.questionId)
            throw new HttpError(409, 'This question is no longer active. Your answer was not sent; reply to the current question instead.');
          const model = (await chat.agent(ctx)).model;
          if (!model || !(await runtime.models.getAuth(model.provider)))
            throw new HttpError(
              412,
              "Configure a provider credential and model; no inference was admitted"
            );
          const device=state.authenticate(token);
          if(!device||requestId!==`device:${device.id}:${p.requestId}`)throw new HttpError(401,'Device authorization required');
          await registerDelegationOwner(state,chat,{requestId,clientRequestId:p.requestId,deviceId:String(device.id),allow:p.allowSubagents});
          await bindLocationDevice(chat,String(device.id));
          const admission = await chat.commit(async tx=>{
            // Deduplicate again inside the claim transaction. A concurrent retry
            // must not reserve different uploads for an already-admitted input.
            const prior=await tx.submissionByRequest(id,requestId);
            if(prior)return {id:prior.id,existing:true};
            delete (await tx.doc(LiveDoc,id)).compactionFailure;
            const attachments=p.attachmentIds?.length?await claimMessageAttachments(tx,state,id,requestId,p.attachmentIds):undefined;
            return admitOwnerInput(tx,chat,state,token,String(device.id),p.requestId,
            { type: "input", content: [p.text, clientContext(device.name), p.display ? displayContext(p.display) : ''].filter(Boolean).join('\n\n'), whenBusy: p.mode, requestId,
              entry:{kind:'bob.user',data:{text:p.text,allowSubagents:p.allowSubagents,requestId:p.requestId,...(attachments?{attachments}:{})}} });},ctx);
          const submission=await h.submission(admission.id,ctx);
          if(!submission)throw Error('Admitted submission missing');
          await nameSession();
          if (previousQuestion) await chat.commit(async tx => {
            const questions = await tx.doc(Questions, id);
            if (questions.pending?.id === previousQuestion.id) delete questions.pending;
          }, ctx);
          return send(res, admission.existing?200:202, await submission.status(ctx));
        }
        const voiceOperation=/^operations\/([^/]+)\/voice-audio$/.exec(action);
        if(voiceOperation&&req.method==='POST'){
          if(req.headers['transfer-encoding']||Number(req.headers['content-length']??0)!==0)throw new HttpError(400,'Voice audio accepts no request body');
          const op=z.string().uuid().parse(voiceOperation[1]);
          const deviceId=String(state.authenticate(token)!.id);
          const record=await h.commit(tx=>tx.conversation(id),ctx);
          if(record?.owner||(await h.snapshot(SessionUI,id,ctx))?.trashed)throw new HttpError(403,'Voice audio requires an active main conversation');
          const {requestId,found,answer}=await operationAnswer(id,op,deviceId);
          const text=voiceAnswer(found,answer,id,requestId);
          // Receipt reads yield; fence newly started maintenance at the paid boundary.
          if(state.get('maintenanceHome')&&withMaintenance(state,store=>store.get('draining')))throw new HttpError(503,'Voice audio is waiting for the backend update; no stream started');
          await voiceAudio.stream(res,deviceId,id,op,text,()=>String(state.authenticate(token)?.id??'')===deviceId);
          return;
        }
        if (action === "notification-preview" && req.method === "GET") {
          const [questionDoc, meta, page] = await Promise.all([
            h.snapshot(Questions, id, ctx),
            h.snapshot(ChatMeta, id, ctx),
            chat.entries({ order: "descending" }, 10, undefined, ctx),
          ]);
          const question = questionDoc?.pending;
          const title = notificationConversationTitle(meta?.title, id);
          let reply: { id: number; text: string } | null = null;
          let schedule: { id: number; title: string; text: string } | null = null;
          for (const entry of page.items) {
            if (!reply) {
              const candidate = notificationReply(entry, id);
              if (candidate) reply = candidate;
            }
            if (!schedule) {
              const candidate = notificationScheduleAlert(entry, id);
              if (candidate) schedule = candidate;
            }
            if (reply && schedule) break;
          }
          return send(res, 200, {
            conversationId: Number(id),
            conversationTitle: title,
            question: question ? { id: question.id, text: question.text.slice(0, 1000) } : null,
            reply,
            schedule,
          });
        }
        if (action.startsWith("operations/") && req.method === "GET") {
          const {found,answer}=await operationAnswer(id,action.slice(11),String(state.authenticate(token)!.id));
          const question=(await h.snapshot(Questions,id,ctx))?.pending;
          const title=notificationConversationTitle((await h.snapshot(ChatMeta,id,ctx))?.title,id);
          return send(res, 200, { conversationTitle:title, admission: found ?? null, question:question?{id:question.id,text:question.text.slice(0,1000)}:null, reply:notificationReply(answer,id) });
        }
        if (action === "stop" && req.method === "POST") {
          const p = Stop.parse(await body(req));
          await chat.commit(tx=>revokeDelegation(tx,id,'Owner stopped the conversation'),ctx);
          await runtime.chatRuntime.stop(id);
          if(p.scope === "tree")await runtime.agentDispatch.abortRoot(id,ctx);
          else await chat.abort(ctx, { background: false });
          return send(res, 200, { status: "settled", scope: p.scope });
        }
        if(action==='connection'&&req.method==='GET'){
          await connectionStream(res,{backendId:state.id,conversationId:id,streams,
            authorized:()=>!!state.authenticate(token),
            read:async()=>{
              const [live,questions,chatRuntimeView]=await Promise.all([h.snapshot(LiveDoc,id,ctx),h.snapshot(Questions,id,ctx),runtime.chatRuntime.view(id)]);
              return connectionActivity(!!live?.run||chatRuntimeView.activeRun?.status==='running',!!questions?.pending);
            },
          });
          return;
        }
        if (action === "events" && req.method === "GET") {
          const watch = await chat.watch(ctx);
          const project = createConversationProjection(chat, ctx);
          let ended = false;
          res.writeHead(200, {
            "content-type": "text/event-stream",
            "cache-control": "no-store",
            connection: "keep-alive",
          });
          streams.add(res);
          // Reattach always sends authoritative snapshot; Last-Event-ID is not a mutation retry.
          // Watch and periodic Bob-doc reads share one serialized projection line.
          // Only the latest pending native value is retained while reading/draining.
          // A running ACP turn publishes activity without rebuilding the transcript.
          // Settlement still arrives through the conversation watch.
          let lastPresented: {activity?: string; docs: Record<string, unknown>} | undefined;
          const delivery = createSnapshotDelivery<{kind:'watch'|'runtime'; value: ConversationView}>({
            heartbeats: url.searchParams.get('heartbeats') === '1',
            patches: url.searchParams.get('patches') === '1',
            authorized: () => !ended && !res.destroyed && !!state.authenticate(token),
            // A progress flush must not discard a transcript watch that has not been read yet.
            coalesce: (pending, next) => pending.kind==='watch' && next.kind==='runtime' ? pending : next,
            read: async offer => {
              const device = state.authenticate(token)!;
              if (offer.kind === 'runtime' && lastPresented) {
                const chatRuntime = await runtime.chatRuntime.view(id);
                const spliced = spliceRunningRuntime(lastPresented, chatRuntime);
                if (spliced) {
                  lastPresented = spliced;
                  return JSON.stringify({backendId: state.id, conversationId: id, view: spliced});
                }
              }
              const view = await present(await project(offer.value), id, String(device.id), chat);
              lastPresented = view;
              return JSON.stringify({backendId: state.id, conversationId: id, view});
            },
            heartbeat: () => JSON.stringify({backendId: state.id, conversationId: id, observedAt: Date.now()}),
            end: () => res.end(),
            write: async frame => {
              if (!res.write(frame)) {
                if (ended || res.destroyed) return;
                // Whichever event wins, remove both waiters (including their
                // error listeners) rather than retaining one until disconnect.
                const wait = new AbortController();
                try {
                  await Promise.race([once(res, "drain", {signal: wait.signal}), once(res, "close", {signal: wait.signal})]);
                } finally { wait.abort(); }
              }
            },
          });
          // Durable's conversation watch mounts Pi docs, not Bob's runtime doc.
          // Feed runtime-only commits through the same bounded snapshot delivery.
          const runtimeCommits = h.observeCommits({
            advance: publication => {
              if (publication.changes.some(change => change.type === 'document' &&
                change.conversationId === id && change.record.kind === ChatRuntime.definition.kind)) {
                queueMicrotask(() => delivery.offer({kind:'runtime', value: watch.value}));
              }
            },
            end: () => {},
          });
          const timer = setInterval(() => {
            if (!state.authenticate(token)) { res.end(); return; }
            delivery.offer({kind:'watch', value: watch.value}, true);
          }, SNAPSHOT_REFRESH_MS);
          res.on("close", () => {
            ended = true;
            delivery.stop();
            clearInterval(timer);
            streams.delete(res);
            void watch.stop();
            runtimeCommits.detach();
          });
          delivery.offer({kind:'watch', value: watch.value});
          watch.start(async call=>{if(call.kind==='value')delivery.offer({kind:'watch', value: call.value});});
          void watch.closed.then(()=>{if(!ended)res.end();});
          return;
        }
      }
      throw new HttpError(404, "Not found");
    } catch (e) {
      if (res.headersSent) {
        res.end();
        return;
      }
      send(
        res,
        e instanceof HttpError ? e.status : e instanceof z.ZodError ? 400 : 500,
        {
          error:
            e instanceof HttpError
              ? e.message
              : e instanceof z.ZodError
              ? "Invalid request"
              : "Operation failed; inspect backend diagnostics",
        }
      );
      if (!(e instanceof HttpError) && !(e instanceof z.ZodError))
        console.error(e);
    }
  };
  const server = options.tls
    ? httpsServer(
        {
          cert: readFileSync(options.tls.cert),
          key: readFileSync(options.tls.key),
        },
        handler
      )
    : httpServer(handler);
  server.keepAliveTimeout = 20000;
  server.headersTimeout = 21000;
  server.requestTimeout = 30000;
  server.listen(options.port, host);
  await once(server, "listening");
  return {
    server,
    runtime,
    async close() {
      clearAllConnectorDeviceFlows();
      usageTrackers.close();
      voiceAudio.close();
      await sessionActivity.close();
      for (const s of streams) s.end();
      server.close();
      server.closeAllConnections();
      try{await btw.close();}finally{try{await terminal.close();}finally{await runtime.close();}}
    },
  };
}
