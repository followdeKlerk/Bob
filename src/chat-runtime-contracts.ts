export type ExternalRuntimeId='omp'|'agy';

export type RuntimeRunStatus='running'|'completed'|'cancelled'|'failed'|'interrupted';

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
 startedAt:number;
 updatedAt:number;
 modelId?:string;
 thinkingLevel?:string;
 userEntryId?:number;
 assistantEntryId?:number;
 stopReason?:string;
 error?:string;
};
