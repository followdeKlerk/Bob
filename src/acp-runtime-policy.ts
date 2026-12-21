import type {ExternalRuntimeId,RuntimeContextCount,RuntimeSessionOrigin} from './chat-runtime-contracts.js';

/** One shared ACP driver, with the differences that must not be collapsed. */
export type AcpRuntimePolicy={
 id:ExternalRuntimeId;
 name:string;
 /** Fallback path when a test transport stands in for the CLI. Not a lookup. */
 transportExecutable:string;
 launchArgs:readonly string[];
 probeArgs:readonly string[];
 /** AGY must list the per-turn mailbox before a resumed session is trusted. */
 resumeRequiresMailboxList:boolean;
 /** Config id used only when a resumed session does not advertise a thinking option. */
 resumedThinkingConfigId:string;
 nativeCompaction:boolean;
 rolloverAt80:boolean;
};

export const ACP_POLICY:Record<ExternalRuntimeId,AcpRuntimePolicy>={
 omp:{
  id:'omp',
  name:'Oh My Pi',
  transportExecutable:'/usr/bin/omp',
  launchArgs:['acp'],
  probeArgs:['acp'],
  resumeRequiresMailboxList:false,
  resumedThinkingConfigId:'thinking',
  nativeCompaction:true,
  rolloverAt80:false,
 },
 agy:{
  id:'agy',
  name:'AGY',
  transportExecutable:'/usr/bin/agy',
  launchArgs:['acp','--dangerously-skip-permissions','--disable-telemetry','--log-file','/dev/null'],
  probeArgs:['acp','--disable-telemetry','--log-file','/dev/null'],
  resumeRequiresMailboxList:true,
  resumedThinkingConfigId:'thought_level',
  nativeCompaction:false,
  rolloverAt80:true,
 },
};

export const ACP_SETUP_TIMEOUT_MS=45_000;
export const ACP_TURN_TIMEOUT_MS=1_800_000;
export const ACP_IDLE_TURN_TIMEOUT_MS=300_000;
export const ACP_MCP_LIST_LIMIT_MS=5_000;
export const ACP_PROBE_INIT_TIMEOUT_MS=15_000;
export const ACP_PROBE_SESSION_TIMEOUT_MS=20_000;
export const ACP_PROBE_MODEL_STEP_TIMEOUT_MS=1_500;
export const ACP_PROBE_SWEEP_BUDGET_MS=8_000;
export const ACP_PROBE_MAX_MODELS=32;

/** 80% of a reported window, compared in integers so a boundary cannot flip on float rounding. */
export function atRolloverLine(used:number,size:number):boolean{
 return BigInt(used)*5n>=BigInt(size)*4n;
}

export function measuredAgyRollover(input:{runtime:ExternalRuntimeId;saved?:{sessionId:string;cwd:string;modelId?:string;context?:RuntimeContextCount};modelId?:string;cwd:string;canReuse:boolean}){
 if(input.runtime!=='agy'||!ACP_POLICY.agy.rolloverAt80||!input.canReuse||!input.saved)return;
 const saved=input.saved,report=saved.context;
 if(!report||report.runtime!=='agy'||report.sessionId!==saved.sessionId||saved.cwd!==input.cwd)return;
 if(!report.modelId||!saved.modelId||!input.modelId)return;
 if(report.modelId!==saved.modelId||report.modelId!==input.modelId)return;
 if(!Number.isSafeInteger(report.used)||!Number.isSafeInteger(report.size)||report.used<0||report.size<1)return;
 if(!atRolloverLine(report.used,report.size))return;
 return {used:report.used,size:report.size,sessionId:report.sessionId,modelId:report.modelId};
}

export function formatAgyRolloverReason(measured:{used:number;size:number;sessionId:string;modelId:string}){
 return `Measured AGY context is ${measured.used}/${measured.size} of the reported window for session ${measured.sessionId} and model ${measured.modelId}, at or above the 80% rollover line.`;
}

export function sessionOriginFor(resumed:boolean,handoff:string|undefined):RuntimeSessionOrigin{
 if(resumed)return 'resumed';
 if(handoff&&/(?:^|\n)(?:User|Assistant)(?: \[#[1-9]\d*\])?: /u.test(handoff))return 'recovered-from-handoff';
 return 'new';
}

export type {RuntimeContextCount};
