/** Live ACP status rides the existing chat snapshot, but a running turn does not
 * rebuild the transcript. Settlement still goes through the normal watch. */
export function spliceRunningRuntime<View extends {activity?:string;docs:Record<string,unknown>}>(
 lastView:View,
 chatRuntime:{activeRun?:{id?:string;status?:string}},
):View|undefined{
 const previous=lastView.docs['bob.runtime'] as {activeRun?:{id?:string}}|undefined;
 const active=chatRuntime.activeRun;
 if(active?.status!=='running'||!active.id||previous?.activeRun?.id!==active.id)return;
 return {...lastView,activity:'working',docs:{...lastView.docs,'bob.runtime':chatRuntime}};
}
