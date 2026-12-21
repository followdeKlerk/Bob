import React,{useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Animated,AppState,Easing,NativeModules,Pressable,StyleSheet,View} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import {v4 as uuid} from 'uuid';
import {AlertCircle,ArrowDownToLine,Check,Copy,RefreshCw,Sparkles} from 'lucide-react-native';
import {activeBuild,type BuildBackend,type BuildState,type BuildJob} from '../use-build-status';
import {useAppMotion} from '../app-motion';
import {selectionHaptic} from '../haptics';
import {themed,useTheme,useThemedValue} from '../theme';
import {Text} from './app-text';
import {UpdatePopover} from './update-popover';

type Request={id:string;action:'update'|'build'|'rollback';target:'android'|'all'|'backend'};
export type UpdateIndicatorState={visible:boolean;working:boolean;installed:boolean;attention:boolean;status:string;expanded:boolean;onOpen:()=>void};
type Props={onIndicatorChange?:(value:UpdateIndicatorState|undefined)=>void;backend:BuildBackend;state?:BuildState;error?:string;focus?:boolean;active?:boolean;keyboardInset?:number;onDismiss:()=>void;onRefresh:()=>void;onVisibilityChange?:(visible:boolean)=>void};
const retryable=(request:Request)=>request.action!=='rollback'&&request.target!=='backend';
const foreground=()=>AppState.currentState!=='background'&&AppState.currentState!=='inactive';

// One app-wide owner, outside retained transcripts. A transport identity change
// retires all async ownership; persisted uncertain requests retain their IDs.
export function BuildCard(props:Props){return <UpdateController key={JSON.stringify([props.backend.backendId,props.backend.endpoint])} {...props}/>;}
function UpdateController({backend,state,error,focus=false,active=true,keyboardInset=0,onDismiss,onRefresh,onVisibilityChange,onIndicatorChange}:Props){
 const s=useThemedValue(styles);
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[failure,setFailure]=useState('');
 const [request,setRequest]=useState<Request>(),[installVersion,setInstallVersion]=useState<number>(),[dismissed,setDismissed]=useState(''),[loaded,setLoaded]=useState(false);
 const [exactJob,setExactJob]=useState<BuildJob>();
 const [downloadState,setDownloadState]=useState('checking');
 const [installErrorCode,setInstallErrorCode]=useState('');
 const [copied,setCopied]=useState(false);
 const mounted=useRef(true),admission=useRef(false),pollReceipt=useRef(0),epoch=useRef(0),copyTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
 const key=`bob.update-request.${backend.backendId}`,apk=state?.apk;
 const lastActiveJob=activeBuild(state)??activeBuild(exactJob?{enabled:true,jobs:[exactJob]}:undefined);
 const job=error||state?.supervisorOnline===false?undefined:lastActiveJob;
 const installed=Number(NativeModules.BobFiles?.versionCode??0),installedKnown=Number.isSafeInteger(installed)&&installed>0;
 const newer=installedKnown&&!!apk&&Number.isSafeInteger(apk.versionCode)&&apk.versionCode>installed;
 const success=installedKnown&&!!installVersion&&installed>=installVersion&&!newer;
 const receipt=exactJob??state?.jobs?.[0];
 const failed=!job&&receipt?.status==='failed'?receipt:undefined;
 const serviceAvailable=state?.enabled===true&&state.supervisorOnline!==false&&!error;
 const canBuild=serviceAvailable&&state?.androidBuild?.configured!==false;
 const unavailable=error?'Update status unavailable':state?.enabled===false?'Updates not configured':state?.enabled&&state.supervisorOnline===false?'Update supervisor offline':!state?'Checking update status…':undefined;
 const versionUnavailable=!!apk&&!installedKnown;
 const artifactScope=JSON.stringify([backend.backendId,backend.endpoint,apk?.releaseId,apk?.sha256,apk?.size,apk?.versionCode]);
 const scope=useRef(artifactScope);scope.current=artifactScope;
 const capability=useRef({install:false,queue:false,backendQueue:false});
 const downloading=['downloading','busy','verifying'].includes(downloadState);
 capability.current={install:serviceAvailable&&newer&&!job&&!request,queue:canBuild&&!job&&!downloading,backendQueue:serviceAvailable&&!job&&!downloading};
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;clearTimeout(copyTimer.current);pollReceipt.current++;epoch.current++;};},[]);
 // Report presentation only. App uses this to revoke microphone admission, not
 // to drive this controller's active/open state (which would form a feedback loop).
 const popoverVisible=open&&active;
 useLayoutEffect(()=>{onVisibilityChange?.(popoverVisible);},[popoverVisible,onVisibilityChange]);
 useLayoutEffect(()=>()=>onVisibilityChange?.(false),[onVisibilityChange]);
 useEffect(()=>{if(focus)setOpen(true);},[focus]);
 useEffect(()=>{if(!active)setOpen(false);},[active]);
 useEffect(()=>{
  let alive=true;
  void Promise.all([AsyncStorage.getItem(key),AsyncStorage.getItem(`pending-install:${backend.backendId}`),AsyncStorage.getItem(`build-dismissed:${backend.backendId}`)]).then(([pending,version,hide])=>{
   if(!alive)return;
   try{if(pending){const value=JSON.parse(pending);if(typeof value.id==='string'&&['update','build','rollback'].includes(value.action)&&['android','all','backend'].includes(value.target))setRequest(value);}}catch{}
   setInstallVersion(version?Number(version):undefined);setDismissed(hide??'');setLoaded(true);
  }).catch(()=>{if(alive){setFailure('Device update history unavailable. Reopen Bob before starting a build.');}});
  return()=>{alive=false;};
 },[key,backend.backendId]);
 useEffect(()=>{
  if(request&&state?.jobs?.some(value=>value.id===request.id&&value.action===request.action&&value.target===request.target)){
   setRequest(undefined);void AsyncStorage.removeItem(key).catch(()=>{});
  }
 },[state,request,key]);
 useEffect(()=>{
  if(!exactJob)return;
  const refreshed=state?.jobs?.find(value=>value.id===exactJob.id);
  if(refreshed&&refreshed!==exactJob)setExactJob(refreshed);
  else if(activeBuild(state)&&activeBuild(state)?.id!==exactJob.id)setExactJob(undefined);
 },[state,exactJob]);
 useEffect(()=>{
  setDownloadState('checking');setFailure('');setInstallErrorCode('');pollReceipt.current++;
 },[artifactScope,newer]);
 useEffect(()=>{
  let alive=true,timer:ReturnType<typeof setInterval>|undefined,inFlight:number|undefined;
  async function read(){
   if(!alive||inFlight!==undefined||!foreground()||admission.current||!newer||!apk||!serviceAvailable)return;
   const ticket=++pollReceipt.current;inFlight=ticket;
   const current=()=>alive&&foreground()&&scope.current===artifactScope&&ticket===pollReceipt.current;
   try{
    if(typeof NativeModules.BobFiles?.getUpdateStatus!=='function')throw Error('unsupported');
    const value=await NativeModules.BobFiles.getUpdateStatus(apk.sha256,apk.size);
    if(!current())return;
    const next=['idle','downloading','verifying','busy','ready','failed'].includes(value?.state)?value.state:'unknown';
    setDownloadState(next);
    if(next!=='failed')setInstallErrorCode('');
    // Native text is not a UI instruction source. Present our bounded state copy.
    if(next==='ready'){setInstallVersion(apk.versionCode);void AsyncStorage.setItem(`pending-install:${backend.backendId}`,String(apk.versionCode)).catch(()=>{});}
   }catch{if(current())setDownloadState('unknown');}
   finally{if(inFlight===ticket)inFlight=undefined;}
  }
  function stop(){if(timer!==undefined)clearInterval(timer);timer=undefined;inFlight=undefined;pollReceipt.current++;}
  function start(){stop();void read();timer=setInterval(()=>void read(),1500);}
  if(foreground())start();
  const listener=AppState.addEventListener('change',value=>{if(value==='background')epoch.current++;if(value==='active')start();else stop();});
  return()=>{alive=false;stop();listener.remove();};
 },[artifactScope,newer,serviceAvailable]);
 async function credential(){const value=await Keychain.getGenericPassword({service:`bob.${backend.backendId}`});if(!value)throw Error('Pairing credential unavailable');return value.password;}
 async function install(){
  if(!active||!foreground()||!loaded||!newer||!apk||!serviceAvailable||admission.current||downloading||job||request||!['idle','ready','failed'].includes(downloadState))return;
  admission.current=true;pollReceipt.current++;setBusy(true);setFailure('');
  const ownedScope=artifactScope,ownedEpoch=epoch.current;
  const current=()=>mounted.current&&scope.current===ownedScope&&epoch.current===ownedEpoch&&foreground()&&capability.current.install;
  try{
   const token=await credential();if(!current())return;
   const value=await NativeModules.BobFiles.installUpdate(`${backend.endpoint}/v1/updates/${apk.releaseId}/apk`,token,backend.backendId,apk.sha256,apk.size);
   if(!current())return;
   const next=['idle','downloading','verifying','busy','ready','failed'].includes(value?.state)?value.state:'unknown';setDownloadState(next);
   if(next!=='failed')setInstallErrorCode('');
   if(next==='ready'){setInstallVersion(apk.versionCode);void AsyncStorage.setItem(`pending-install:${backend.backendId}`,String(apk.versionCode)).catch(()=>{});}
  }catch(e){
   if(current()){
    const code=typeof (e as {code?:unknown})?.code==='string'?(e as {code:string}).code:'';
    setInstallErrorCode(code==='foreground'?'UPD_INSTALL_BACKGROUND':code==='busy'?'UPD_DOWNLOAD_BUSY':code==='update'?'UPD_INSTALL_REJECTED':'UPD_INSTALL_ERROR');
    setDownloadState('failed');setFailure('');
   }
  }
  finally{admission.current=false;if(mounted.current)setBusy(false);}
 }
 // Explicit reconciliation is read-only and can recover receipts outside the
 // server's bounded recent history. Never replace the persisted admission ID.
 async function checkStatus(){
  onRefresh();
  if(!request||admission.current||!active||!foreground())return;
  const pending=request,ownedEpoch=epoch.current;
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
  const current=()=>mounted.current&&epoch.current===ownedEpoch&&foreground();
  try{
   const token=await credential();if(!current())return;
   const response=await fetch(`${backend.endpoint}/v1/updates/${encodeURIComponent(pending.id)}`,{headers:{Authorization:'Bearer '+token,'x-bob-backend':backend.backendId},signal:controller.signal});
   if(!current()||!response.ok)return;
   const value=await response.json() as BuildJob;
   if(!current()||value.id!==pending.id||value.action!==pending.action||value.target!==pending.target||!['queued','building','activating','complete','failed'].includes(value.status))return;
   if(typeof value.stage!=='string')return;
   setExactJob(value);
   // Old nonterminal jobs still need exact checks while outside recent history.
   // Keep their recovery identity until a terminal receipt is actually recorded.
   if(value.status==='complete'||value.status==='failed'){
    await AsyncStorage.removeItem(key);if(!current())return;
    setRequest(undefined);
   }
  }catch{/* Keep the original uncertain request for a later explicit check. */}
  finally{clearTimeout(timeout);}
 }
 async function clearRequest(){
  if(admission.current)return;
  await AsyncStorage.removeItem(key).catch(()=>{});
  if(mounted.current){setRequest(undefined);setFailure('');}
 }
 async function cancelBuild(){
  if(!job||!['queued','building'].includes(job.status)||admission.current||!active||!foreground())return;
  admission.current=true;setBusy(true);setFailure('');
  const ownedEpoch=epoch.current;
  const current=()=>mounted.current&&epoch.current===ownedEpoch&&foreground();
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
  try{
   const token=await credential();if(!current())return;
   const response=await fetch(`${backend.endpoint}/v1/updates/${encodeURIComponent(job.id)}/cancel`,{method:'POST',headers:{Authorization:'Bearer '+token,'x-bob-backend':backend.backendId},signal:controller.signal});
   if(!current())return;
   if(!response.ok)throw Error(`Cancel unavailable (${response.status})`);
   onRefresh();
  }catch{if(current())setFailure('Could not cancel build. Check status and try again.');}
  finally{clearTimeout(timeout);admission.current=false;if(mounted.current)setBusy(false);}
 }
 async function queue(target:'android'|'all'|'backend'){
  const allowed=target==='backend'?serviceAvailable:canBuild;
  if(!active||!foreground()||!loaded||!allowed||admission.current||downloading||job||request&&!retryable(request))return;
  admission.current=true;setBusy(true);setFailure('');
  const ownedScope=artifactScope,ownedEpoch=epoch.current;
  const current=()=>mounted.current&&scope.current===ownedScope&&epoch.current===ownedEpoch&&foreground()&&(target==='backend'?capability.current.backendQueue:capability.current.queue);
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
  let persisted=false;
  try{
   const value=request??{id:'app-'+uuid(),action:'update' as const,target};
   setExactJob(undefined);
   // Write before POST: an uncertain admission must never get a new request ID.
   await AsyncStorage.setItem(key,JSON.stringify(value));persisted=true;if(mounted.current)setRequest(value);if(!current())return;
   const token=await credential();if(!current())return;
   const response=await fetch(`${backend.endpoint}/v1/updates`,{method:'POST',headers:{Authorization:'Bearer '+token,'x-bob-backend':backend.backendId,'content-type':'application/json'},body:JSON.stringify(value),signal:controller.signal});
   if(!current())return;
   if(response.status>=400&&response.status<500){
    await AsyncStorage.removeItem(key).catch(()=>{});
    if(mounted.current){setRequest(undefined);setFailure(`Update request rejected (HTTP ${response.status}).`);}
    return;
   }
   if(!response.ok)throw Error('rejected');
   try{
    const created=typeof response.json==='function'?await response.json() as BuildJob:undefined;
    if(current()&&created&&created.id===value.id&&created.action===value.action&&created.target===value.target&&['queued','building','activating','complete','failed'].includes(created.status)&&typeof created.stage==='string'){
     setExactJob(created);
     await AsyncStorage.removeItem(key).catch(()=>{});
     if(mounted.current)setRequest(undefined);
    }
   }catch{/* Response body may be empty; polling reconciles by request ID. */}
   onRefresh();
  }catch{if(current())setFailure(persisted?'':'Could not save the build request. No build was sent.');}
  finally{clearTimeout(timeout);admission.current=false;if(mounted.current)setBusy(false);}
 }
 const showBuildFailure=!!failed&&!job&&!request&&(!newer||!['downloading','verifying','busy','ready'].includes(downloadState));
 const installedNotice=success&&!showBuildFailure&&!unavailable&&!job&&!request;
 const status=(()=>{
  if(unavailable)return unavailable;
  if(job)return job.status==='queued'?'Update queued':job.status==='activating'?'Activating update…':'Building update…';
  if(busy)return 'Starting update…';
  if(request)return 'Build result not confirmed';
  if(showBuildFailure)return 'Build needs attention';
  if(installedNotice)return `App ${NativeModules.BobFiles?.versionName??''} installed`;
  if(versionUnavailable)return 'Installed app version unavailable';
  if(newer){
   if(downloadState==='busy')return 'Another update is downloading';
   if(downloadState==='downloading')return 'Downloading & verifying…';
   if(downloadState==='verifying')return 'Verifying update…';
   if(downloadState==='ready')return `App ${apk!.versionName} ready to install`;
   if(downloadState==='failed')return 'Download needs attention';
   if(downloadState==='idle')return `App ${apk!.versionName} available`;
   return downloadState==='unknown'?'Downloaded update status unavailable':'Checking downloaded update…';
  }
  if(exactJob?.status==='complete')return exactJob.stage;
  return state?.androidBuild?.configured===false?'App builds not configured':'No app update available';
 })();
 const identity=unavailable?`unavailable:${unavailable}`:showBuildFailure?`failed:${failed!.id}`:installedNotice?`installed:${installVersion}`:versionUnavailable?'version-unavailable':newer?`${artifactScope}:${downloadState}`:'';
 const working=!!job||busy||downloading;
 // Keep the recovery action visible for a previously active build without
 // presenting cached or unconfirmed status as work happening right now.
 const needsRecovery=!busy&&(!!request||!!unavailable&&!!lastActiveJob);
 // Dismissal belongs to the terminal receipt, not to a later explicit attempt.
 useEffect(()=>{if(working&&dismissed){setDismissed('');void AsyncStorage.removeItem(`build-dismissed:${backend.backendId}`).catch(()=>{});}},[working,dismissed,backend.backendId]);
 const restoringDismissedArtifact=!working&&downloadState==='checking'&&dismissed.startsWith(`${artifactScope}:`);
 const hasUpdateContext=working||needsRecovery||newer||success||!!failed||versionUnavailable;
 const visible=active&&loaded&&!restoringDismissedArtifact&&(working||!!focus||(hasUpdateContext&&dismissed!==identity));
 const close=()=>{setOpen(false);onDismiss();};
 const dismiss=()=>{if(working)return;setDismissed(identity);void AsyncStorage.setItem(`build-dismissed:${backend.backendId}`,identity).catch(()=>{});if(installedNotice)void AsyncStorage.removeItem(`pending-install:${backend.backendId}`).catch(()=>{});close();};
 function action(label:string,onPress:()=>void,disabled=false,primary=false,caption=label){return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[s.action,primary&&s.primary,disabled&&s.disabled]}><Text style={[s.text,primary&&s.primaryText]}>{caption}</Text></Pressable>;}
 const installable=newer&&!unavailable&&!job&&!request&&!versionUnavailable&&(!showBuildFailure||focus);
 const terminal=installedNotice||!!unavailable||versionUnavailable||showBuildFailure||['failed','unknown'].includes(downloadState);
 const phase=(value:string)=>value.toLowerCase().replace(/\b(?:app|update)\b/g,'').replace(/[^a-z0-9]/g,'');
 const stage=job?.stage.trim(),stageDetail=stage&&phase(stage)!==phase(status)?stage:undefined;
 const attention=!!unavailable||versionUnavailable||!!failed||downloadState==='failed'||downloadState==='unknown'||(!busy&&!!request);
 const diagnostic=useMemo(()=>buildUpdateDiagnostic({
  status,error,state,failure,
  failedJob:showBuildFailure?failed:undefined,
  activeJob:lastActiveJob,
  request:!busy?request:undefined,
  versionUnavailable,
  downloadState:newer?downloadState:undefined,
  installErrorCode,
  installedName:NativeModules.BobFiles?.versionName,
  installedCode:installedKnown?installed:undefined,
  apk,
 }),[status,error,state,failure,showBuildFailure,failed,lastActiveJob,busy,request,versionUnavailable,newer,downloadState,installErrorCode,installedKnown,installed,apk]);
 useEffect(()=>{setCopied(false);clearTimeout(copyTimer.current);},[diagnostic?.code,diagnostic?.report]);
 async function copyDiagnostic(){
  if(!diagnostic)return;
  selectionHaptic();
  try{
   if(typeof NativeModules.BobPlatform?.copyText!=='function')throw Error('unavailable');
   await NativeModules.BobPlatform.copyText(diagnostic.report);
   if(!mounted.current)return;
   setCopied(true);
   clearTimeout(copyTimer.current);
   copyTimer.current=setTimeout(()=>{if(mounted.current)setCopied(false);},2000);
  }catch{
   if(mounted.current)setFailure('Could not copy diagnostics.');
  }
 }
 const popoverMode=working?'working':installedNotice?'installed':attention?'attention':newer?'available':undefined;
 const openDetails=useCallback(()=>setOpen(true),[]);
 const indicator=useMemo<UpdateIndicatorState>(()=>({visible,working,installed:!!installedNotice,attention,status,expanded:popoverVisible,onOpen:openDetails}),[visible,working,installedNotice,attention,status,popoverVisible,openDetails]);
 // The app-wide controller retains all update ownership. Only its presentation
 // snapshot travels to the menu; mounting that menu never starts an update.
 useLayoutEffect(()=>{onIndicatorChange?.(indicator);},[indicator,onIndicatorChange]);
 useLayoutEffect(()=>()=>onIndicatorChange?.(undefined),[onIndicatorChange]);
 return <>
  <UpdatePopover visible={popoverVisible} status={status} mode={popoverMode} onClose={close} keyboardInset={keyboardInset} acknowledge={!working&&terminal&&identity?{label:installedNotice?'Acknowledge update':'Dismiss update',onPress:dismiss}:undefined}>
   {!!unavailable&&<Text style={s.text}>{error?updateStatusHint(error):state?.enabled===false?'Set up supervised updates on the backend with bob updates install --help.':state?.supervisorOnline===false?'Check the backend update service. Build and install are paused.':'Checking for the latest status before building or installing.'}</Text>}
   {!!unavailable&&!!lastActiveJob&&<Text style={s.text}>A build was active at the last successful check. Its current status is unknown.</Text>}
   {!unavailable&&versionUnavailable&&<Text style={s.text}>Fully close and reopen Bob to read the installed app version. Installation is paused.</Text>}
   {!unavailable&&!!stageDetail&&<Text style={s.text}>{stageDetail}</Text>}
   {!unavailable&&!busy&&!!request&&<Text style={s.text}>{retryable(request)?'Check for the recorded result first. Retry only resends this same request ID.':'This request is retained and will not be resent here. Check its recorded result.'}</Text>}
   {!unavailable&&showBuildFailure&&<Text style={s.text}>{(failed!.error??failed!.stage).replace(/;\s*private build log:.*$/i,'').slice(0,260)}</Text>}
   {!unavailable&&!job&&!request&&!showBuildFailure&&newer&&downloadState==='failed'&&<Text style={s.text}>Download or verification stopped. Nothing was installed; no automatic retry.</Text>}
   {!unavailable&&!job&&!request&&!showBuildFailure&&newer&&['checking','unknown'].includes(downloadState)&&<Text style={s.text}>Downloaded update status is not confirmed. Check again; nothing will be downloaded automatically.</Text>}

   {!!failure&&failure!==status&&<Text accessibilityRole="alert" style={s.text}>{failure}</Text>}
   {!!diagnostic&&(
    <View testID="update-diagnostic-row" style={s.diagRow}>
     <Text testID="update-error-code" typography="mono" style={s.diagCode}>{diagnostic.code}</Text>
     <Pressable accessibilityRole="button" accessibilityLabel="Copy update diagnostics" onPress={()=>void copyDiagnostic()} style={s.copyBtn}>
      {copied?<Check size={14} color={s.copyIconColor.color} strokeWidth={2.4}/>:<Copy size={14} color={s.copyIconColor.color} strokeWidth={2.2}/>}
      <Text typography="ui" style={s.copyText}>{copied?'Copied':'Copy'}</Text>
     </Pressable>
    </View>
   )}
   {installable&&['idle','ready','failed'].includes(downloadState)&&action(downloadState==='ready'?`Install ${apk!.versionName}`:downloadState==='failed'?'Retry download':`Download ${apk!.versionName}`,()=>void install(),busy||downloading,true,downloadState==='ready'?'Install':downloadState==='failed'?'Retry download':'Download')}
   {!!job&&['queued','building'].includes(job.status)&&action('Cancel build',()=>void cancelBuild(),busy)}
   {(!!unavailable||!!request||showBuildFailure||!job&&!request&&newer&&['checking','unknown'].includes(downloadState))&&action('Check status',()=>void checkStatus(),busy)}
   {focus&&<>
    {state?.androidBuild?.configured===false&&<Text style={s.text}>App build/signing prerequisites are not configured on this backend.</Text>}
    {request?<>{action('Retry same build request',()=>void queue(request.target),!loaded||!(request.target==='backend'?serviceAvailable:canBuild)||busy||downloading||!!job||!retryable(request))}{action('Clear request',()=>void clearRequest(),busy)}</>:<>{action('Update backend',()=>void queue('backend'),!loaded||!serviceAvailable||busy||downloading||!!job)}{action('Build app',()=>void queue('android'),!loaded||!canBuild||busy||downloading||!!job)}{action('Build app and backend',()=>void queue('all'),!loaded||!canBuild||busy||downloading||!!job)}</>}
   </>}
  </UpdatePopover>
 </>;
}
function updateStatusHint(error:string):string{
 const status=/^Build status unavailable \(([1-5]\d\d)\)$/.exec(error)?.[1];
 if(status==='401'||status==='403'||status==='409')return `The workstation rejected this update check (HTTP ${status}). Check the workstation connection in Settings.`;
 if(status)return `The workstation returned HTTP ${status}. Check status before building or installing.`;
 if(error==='Build status request timed out')return 'The update check timed out. Check status again before building or installing.';
 if(error==='Pairing credential unavailable')return 'The phone could not read its pairing credential. Reopen Bob and check status again.';
 return 'The phone could not read the workstation’s update status. Check the connection and try again.';
}
function sanitizeDiagnosticText(value:string):string{
 return value.replace(/;\s*private build log:.*$/i,'').replace(/https?:\/\/\S+/gi,'<url>').replace(/Bearer\s+\S+/gi,'Bearer <redacted>').trim().slice(0,400);
}
function buildUpdateDiagnostic(input:{
 status:string;
 error?:string;
 state?:BuildState;
 failure?:string;
 failedJob?:BuildJob;
 activeJob?:BuildJob;
 request?:Request;
 versionUnavailable:boolean;
 downloadState?:string;
 installErrorCode?:string;
 installedName?:string;
 installedCode?:number;
 apk?:BuildState['apk'];
}):{code:string;report:string}|undefined{
 let code='';
 if(input.error){
  const http=/^Build status unavailable \(([1-5]\d\d)\)$/.exec(input.error)?.[1];
  code=http?`UPD_HTTP_${http}`:input.error==='Build status request timed out'?'UPD_STATUS_TIMEOUT':input.error==='Pairing credential unavailable'?'UPD_CREDENTIAL_MISSING':'UPD_NETWORK_ERROR';
 }else if(input.state?.enabled===false){
  code='UPD_NOT_CONFIGURED';
 }else if(input.state?.enabled&&input.state.supervisorOnline===false){
  code='UPD_SUPERVISOR_OFFLINE';
 }else if(input.versionUnavailable){
  code='UPD_APP_VERSION_UNKNOWN';
 }else if(input.failedJob){
  code='UPD_BUILD_FAILED';
 }else if(input.request){
  code='UPD_REQUEST_UNCONFIRMED';
 }else if(input.downloadState==='failed'){
  code=input.installErrorCode||'UPD_DOWNLOAD_FAILED';
 }else if(input.downloadState==='unknown'){
  code='UPD_DOWNLOAD_STATUS_UNKNOWN';
 }else if(input.failure){
  code='UPD_ACTION_FAILED';
 }
 if(!code)return undefined;
 const lines=[
  'Bob Update Diagnostic',
  `Code: ${code}`,
  `Status: ${input.status}`,
 ];
 if(input.installedName||input.installedCode){
  lines.push(`App: ${input.installedName??'unknown'} (${input.installedCode??'unknown'})`);
 }
 if(input.apk){
  lines.push(`Available APK: ${input.apk.versionName} (${input.apk.versionCode}) [${input.apk.releaseId}]`);
 }
 if(input.failedJob){
  lines.push(`Job: ${input.failedJob.id}${input.failedJob.action||input.failedJob.target?` (${[input.failedJob.action,input.failedJob.target].filter(Boolean).join('/')})`:''} — ${input.failedJob.status}`);
  if(input.failedJob.stage)lines.push(`Stage: ${sanitizeDiagnosticText(input.failedJob.stage)}`);
  if(input.failedJob.error)lines.push(`Error: ${sanitizeDiagnosticText(input.failedJob.error)}`);
 }else if(input.activeJob&&input.error){
  lines.push(`Last active job: ${input.activeJob.id} (${input.activeJob.status})`);
  if(input.activeJob.stage)lines.push(`Stage: ${sanitizeDiagnosticText(input.activeJob.stage)}`);
 }
 if(input.request){
  lines.push(`Pending request: ${input.request.id} (${input.request.action}/${input.request.target})`);
 }
 if(input.error){
  lines.push(`Transport error: ${sanitizeDiagnosticText(input.error)}`);
 }
 if(input.failure){
  lines.push(`Action error: ${sanitizeDiagnosticText(input.failure)}`);
 }
 if(input.downloadState&&input.downloadState!=='idle'&&input.downloadState!=='ready'){
  lines.push(`Download state: ${input.downloadState}`);
 }
 return {code,report:lines.join('\n')};
}
function pillLabel(state:UpdateIndicatorState):string{
 const lower=state.status.toLowerCase();
 if(state.working){
  if(lower.includes('download'))return 'Downloading';
  if(lower.includes('verif'))return 'Verifying';
  if(lower.includes('activat'))return 'Activating';
  if(lower.includes('queue'))return 'Queued';
  return 'Building';
 }
 if(state.installed)return 'Updated';
 if(state.attention)return 'Update issue';
 if(lower.includes('ready to install'))return 'Install ready';
 return 'Update ready';
}
/** Inline bottom-bar kinetic pill, deliberately not a floating chat overlay. */
export function BuildUpdateIndicator({state}:{state?:UpdateIndicatorState}){
 const {colors}=useTheme(),s=useThemedValue(styles),motion=useAppMotion();
 const enter=useRef(new Animated.Value(motion?0:1)).current;
 const pressScale=useRef(new Animated.Value(1)).current;
 const shimmer=useRef(new Animated.Value(0)).current;
 const pulse=useRef(new Animated.Value(0)).current;
 const spin=useRef(new Animated.Value(0)).current;
 const bob=useRef(new Animated.Value(0)).current;
 const progress=useRef(new Animated.Value(0)).current;
 const visible=!!state?.visible;
 const mode=state?.working?'working':state?.installed?'installed':state?.attention?'attention':'available';

 useEffect(()=>{
  if(!visible)return;
  if(!motion){enter.setValue(1);return;}
  enter.setValue(0);
  const anim=Animated.spring(enter,{toValue:1,tension:180,friction:16,useNativeDriver:true});
  anim.start();
  return()=>anim.stop();
 },[visible,mode,motion,enter]);

 useEffect(()=>{
  if(!visible||!motion){
   shimmer.setValue(0);pulse.setValue(0);spin.setValue(0);bob.setValue(0);progress.setValue(0);
   return;
  }
  const loops:Animated.CompositeAnimation[]=[];
  if(mode==='available'||mode==='working'){
   const sheen=Animated.loop(Animated.sequence([
    Animated.delay(mode==='working'?1400:2400),
    Animated.timing(shimmer,{toValue:1,duration:950,easing:Easing.inOut(Easing.cubic),useNativeDriver:true}),
    Animated.timing(shimmer,{toValue:0,duration:0,useNativeDriver:true}),
   ]));
   loops.push(sheen);sheen.start();
  }
  if(mode==='working'){
   const rotate=Animated.loop(Animated.timing(spin,{toValue:1,duration:1500,easing:Easing.linear,useNativeDriver:true}));
   const bar=Animated.loop(Animated.sequence([
    Animated.timing(progress,{toValue:1,duration:1350,easing:Easing.inOut(Easing.ease),useNativeDriver:true}),
    Animated.timing(progress,{toValue:0,duration:0,useNativeDriver:true}),
   ]));
   loops.push(rotate,bar);rotate.start();bar.start();
  }else if(mode==='available'){
   const halo=Animated.loop(Animated.sequence([
    Animated.timing(pulse,{toValue:1,duration:1300,easing:Easing.inOut(Easing.sin),useNativeDriver:true}),
    Animated.timing(pulse,{toValue:0,duration:1300,easing:Easing.inOut(Easing.sin),useNativeDriver:true}),
   ]));
   const bounce=Animated.loop(Animated.sequence([
    Animated.delay(1400),
    Animated.timing(bob,{toValue:1,duration:220,easing:Easing.out(Easing.quad),useNativeDriver:true}),
    Animated.timing(bob,{toValue:0,duration:280,easing:Easing.bounce,useNativeDriver:true}),
    Animated.delay(900),
   ]));
   loops.push(halo,bounce);halo.start();bounce.start();
  }else if(mode==='installed'){
   pulse.setValue(0);
   const ripple=Animated.timing(pulse,{toValue:1,duration:900,easing:Easing.out(Easing.cubic),useNativeDriver:true});
   loops.push(ripple);ripple.start();
  }else if(mode==='attention'){
   const beacon=Animated.loop(Animated.sequence([
    Animated.timing(pulse,{toValue:1,duration:900,easing:Easing.inOut(Easing.sin),useNativeDriver:true}),
    Animated.timing(pulse,{toValue:0,duration:900,easing:Easing.inOut(Easing.sin),useNativeDriver:true}),
   ]));
   loops.push(beacon);beacon.start();
  }
  return()=>loops.forEach(a=>a.stop());
 },[visible,mode,motion,shimmer,pulse,spin,bob,progress]);

 if(!state?.visible)return null;
 const label=pillLabel(state);
 const accentTint=mode==='attention'?'#F59E0B':colors.accent;
 const pillBorder=mode==='attention'?'#F59E0B66':mode==='installed'?`${colors.accent}55`:`${colors.accent}88`;
 const badgeBg=mode==='attention'?'#F59E0B24':`${colors.accent}22`;
 const enterY=enter.interpolate({inputRange:[0,1],outputRange:[7,0]});
 const enterScale=enter.interpolate({inputRange:[0,1],outputRange:[0.9,1]});
 const sheenX=shimmer.interpolate({inputRange:[0,1],outputRange:[-90,190]});
 const spinDeg=spin.interpolate({inputRange:[0,1],outputRange:['0deg','360deg']});
 const bobY=bob.interpolate({inputRange:[0,1],outputRange:[0,2.5]});
 const haloScale=pulse.interpolate({inputRange:[0,1],outputRange:[1,mode==='installed'?1.85:1.5]});
 const haloOpacity=pulse.interpolate({inputRange:[0,1],outputRange:[mode==='installed'?0.55:0.45,0]});
 const barX=progress.interpolate({inputRange:[0,1],outputRange:[-80,150]});
 const handlePressIn=()=>{if(motion)Animated.spring(pressScale,{toValue:0.94,tension:260,friction:18,useNativeDriver:true}).start();};
 const handlePressOut=()=>{if(motion)Animated.spring(pressScale,{toValue:1,tension:220,friction:16,useNativeDriver:true}).start();};

 return <Pressable
  accessibilityRole="button"
  accessibilityLabel="App update status"
  accessibilityHint="Open update details"
  accessibilityValue={{text:state.status}}
  accessibilityState={{expanded:state.expanded}}
  onPress={()=>{selectionHaptic();state.onOpen();}}
  onPressIn={handlePressIn}
  onPressOut={handlePressOut}
  style={s.hitTarget}
 >
  <Animated.View
   testID="update-pill"
   accessible={false}
   importantForAccessibility="no-hide-descendants"
   style={[
    s.pill,
    {borderColor:pillBorder,opacity:enter,transform:[{translateY:enterY},{scale:Animated.multiply(enterScale,pressScale)}]},
   ]}
  >
   {(mode==='available'||mode==='working')&&(
    <Animated.View
     pointerEvents="none"
     style={[s.sheen,{backgroundColor:colors.foreground,transform:[{translateX:sheenX},{rotate:'-18deg'}]}]}
    />
   )}
   <View style={[s.badge,{backgroundColor:badgeBg}]}>
    {(mode==='available'||mode==='installed'||mode==='attention')&&(
     <Animated.View
      pointerEvents="none"
      style={[s.halo,{borderColor:accentTint,opacity:haloOpacity,transform:[{scale:haloScale}]}]}
     />
    )}
    {mode==='working'?(
     <Animated.View style={{transform:[{rotate:spinDeg}]}}>
      <RefreshCw size={12} color={accentTint} strokeWidth={2.4}/>
     </Animated.View>
    ):mode==='installed'?(
     <Check size={12} color={accentTint} strokeWidth={2.6}/>
    ):mode==='attention'?(
     <AlertCircle size={12} color={accentTint} strokeWidth={2.4}/>
    ):(
     <Animated.View style={{transform:[{translateY:bobY}]}}>
      <ArrowDownToLine size={12} color={accentTint} strokeWidth={2.4}/>
     </Animated.View>
    )}
   </View>
   <Text testID="update-pill-label" typography="ui" style={[s.pillText,mode==='available'&&{color:colors.foreground}]}>{label}</Text>
   {mode==='available'&&<Sparkles size={11} color={accentTint} strokeWidth={2.2} style={s.sparkle}/>}
   {mode==='working'&&(
    <View pointerEvents="none" style={s.progressTrack}>
     <Animated.View style={[s.progressBar,{backgroundColor:accentTint,transform:[{translateX:barX}]}]}/>
    </View>
   )}
  </Animated.View>
 </Pressable>;
}
const styles=themed(({colors})=>StyleSheet.create({
 hitTarget:{minWidth:48,minHeight:48,maxWidth:'100%',paddingHorizontal:4,alignItems:'center',justifyContent:'center'},
 pill:{position:'relative',minHeight:34,maxWidth:'100%',borderRadius:18,borderWidth:1,backgroundColor:colors.surface,paddingLeft:7,paddingRight:12,paddingVertical:5,flexDirection:'row',alignItems:'center',gap:7,overflow:'hidden'},
 badge:{width:20,height:20,flexShrink:0,borderRadius:10,alignItems:'center',justifyContent:'center'},
 halo:{position:'absolute',width:20,height:20,borderRadius:10,borderWidth:1.5},
 sheen:{position:'absolute',top:-12,bottom:-12,width:28,opacity:0.09},
 pillText:{fontSize:12.5,lineHeight:17,fontWeight:'600',letterSpacing:-0.1,color:colors.foreground,flexShrink:1},
 sparkle:{marginLeft:-2,opacity:0.85},
 progressTrack:{position:'absolute',left:10,right:10,bottom:0,height:2,overflow:'hidden',borderRadius:1},
 progressBar:{width:46,height:2,borderRadius:1,opacity:0.9},
 text:{fontSize:14,lineHeight:22,color:colors.body},action:{minHeight:48,paddingHorizontal:12,paddingVertical:12,borderRadius:14,borderWidth:1,borderColor:colors.border,alignItems:'center',justifyContent:'center'},
 primary:{backgroundColor:colors.accent,borderColor:colors.accent},primaryText:{color:colors.onAccent,fontWeight:'600'},disabled:{opacity:0.5},
 diagRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,paddingLeft:10,paddingRight:4,paddingVertical:2,borderRadius:10,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,backgroundColor:colors.background},
 diagCode:{flex:1,flexShrink:1,fontSize:12,lineHeight:18,color:colors.muted},
 copyBtn:{minHeight:48,paddingHorizontal:10,flexDirection:'row',alignItems:'center',gap:5,justifyContent:'center'},
 copyText:{fontSize:13,lineHeight:18,fontWeight:'600',color:colors.foreground},
 copyIconColor:{color:colors.muted},
}));
