export type ExternalRuntimeId='omp'|'agy';

export type RuntimeRunStatus='running'|'completed'|'cancelled'|'failed'|'interrupted'|'partial'|'refused';

/** ACP context occupancy for one session. Counts only — never quota or cost. */
export type RuntimeContextCount={
 used:number;
 size:number;
 sessionId:string;
 runtime:ExternalRuntimeId;
 modelId?:string;
};

export type RuntimeSessionOrigin='new'|'resumed'|'recovered-from-handoff';

export type RuntimePlan={
 entries:{text:string;status:'pending'|'in_progress'|'completed'}[];
 truncated:boolean;
};

export type RuntimeActivityStep={
 id:number;
 kind:'tool'|'reasoning';
 text:string;
 status:'waiting'|'running'|'completed'|'failed'|'cancelled'|'unknown';
 detail?:string;
};

export type RuntimeRunState={
 id:string;
 instance:string;
 runtime:ExternalRuntimeId;
 requestId:string;
 clientRequestId:string;
 deviceId:string;
 cwd:string;
 status:RuntimeRunStatus;
 progress:string;
 output:string;
 activity?:RuntimeActivityStep[];
 plan?:RuntimePlan;
 startedAt:number;
 updatedAt:number;
 modelId?:string;
 thinkingLevel?:string;
 userEntryId?:number;
 assistantEntryId?:number;
 stopReason?:string;
 error?:string;
 context?:RuntimeContextCount;
 sessionOrigin?:RuntimeSessionOrigin;
 /** Present only when this turn opened a new session for a known reason. */
 rolloverReason?:string;
 /** OMP's own compaction notice. Absent when OMP did not report one. */
 nativeCompaction?:'started'|'finished'|'not-completed';
};
