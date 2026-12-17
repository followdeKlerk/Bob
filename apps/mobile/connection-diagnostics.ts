import type {KeepConnectedState} from './keep-connected';
import type {PhoneToolsState} from './phone-tools';

export type HealthTone='ok'|'working'|'warning'|'neutral';

export type WorkstationHealth={
 tone:HealthTone;
 badge:string;
 rowDetail:string;
 summary:string;
 nextStep?:string;
 safeDetail?:string;
};

type WorkstationHealthInput={
 selected:boolean;
 hasChat:boolean;
 status:string;
 outboxError?:string;
 keepConnected?:Pick<KeepConnectedState,'enabled'|'status'|'error'|'batteryRestricted'>;
 networkErrors?:string[];
};

const CREDENTIAL_RE=/pair again|credential|authorization|identity/i;
const CONNECTED_STATUSES=new Set(['Connected','Admission confirmed','Stop requested • stopping','Stop settled']);
const CONNECTING_STATUSES=new Set(['Connecting','Connecting…','Cached • reconnecting']);

/**
 * Derive truthful workstation health strictly from existing in-memory state.
 * Never claims an unselected workstation is reachable or online.
 */
export function workstationHealth(input:WorkstationHealthInput):WorkstationHealth{
 if(!input.selected){
  return {
   tone:'neutral',
   badge:'Saved',
   rowDetail:'Saved · select to check connection',
   summary:'Saved on this phone. Select this workstation to check its backend connection.',
  };
 }

 const status=input.status.trim();
 const outboxError=input.outboxError?.trim()||'';
 const keep=input.keepConnected;
 const hasNetworkSyncIssue=(input.networkErrors?.length??0)>0;

 if(status==='Not paired'){
  return {
   tone:'warning',
   badge:'Not paired',
   rowDetail:'Selected · not paired',
   summary:'This phone is not paired with a workstation yet.',
   nextStep:'Run bob connect on your computer, then scan the QR code or paste the pairing invitation.',
   safeDetail:'Pairing configuration missing',
  };
 }

 if(CREDENTIAL_RE.test(status)||CREDENTIAL_RE.test(outboxError)){
  const mismatch=/identity mismatch/i.test(status);
  return {
   tone:'warning',
   badge:'Pair again',
   rowDetail:'Selected · pairing needs attention',
   summary:mismatch
    ?'The workstation identity did not match this phone’s saved pairing.'
    :'This phone’s pairing credential was rejected or is missing for the selected workstation.',
   nextStep:'Run bob connect on your workstation and pair this phone again in Workstations.',
   safeDetail:mismatch?'Backend identity mismatch':'Pairing / device credential rejected',
  };
 }

 if(status.startsWith('Connection needs attention')||(keep?.enabled&&keep.status==='attention')){
  return {
   tone:'warning',
   badge:'Needs attention',
   rowDetail:'Selected · background connection needs attention',
   summary:keep?.error||'Android Keep connected needs attention.',
   nextStep:'Open Settings → Connection to check notifications, battery restrictions, or turn Keep connected off and on again.',
   safeDetail:'Android Keep connected service',
  };
 }

 if(status.startsWith('Offline')){
  return {
   tone:'warning',
   badge:'Offline',
   rowDetail:'Selected · backend unreachable',
   summary:'Bob cannot reach this workstation right now. Cached history stays viewable while offline.',
   nextStep:'Check that the workstation is awake, Tailscale or your network is connected on both devices, and the Bob backend service is running.',
   safeDetail:'Backend HTTPS stream unreachable',
  };
 }

 if(status.startsWith('No admission found')){
  return {
   tone:'warning',
   badge:'Check delivery',
   rowDetail:'Selected · delivery unconfirmed',
   summary:'The last message could not be confirmed by the workstation.',
   nextStep:'Open Work & queue in chat to check delivery before sending again.',
   safeDetail:'Message receipt unconfirmed',
  };
 }

 if(CONNECTING_STATUSES.has(status)){
  const cached=status.startsWith('Cached');
  return {
   tone:'working',
   badge:cached?'Reconnecting':'Connecting',
   rowDetail:cached?'Selected · reconnecting (showing cached chat)':'Selected · connecting to backend',
   summary:cached
    ?'Showing cached chat while reconnecting to the workstation backend.'
    :'Connecting to the selected workstation backend.',
  };
 }

 if(CONNECTED_STATUSES.has(status)){
  if(keep?.enabled&&keep.status==='reconnecting'){
   return {
    tone:'warning',
    badge:'Connected · background reconnecting',
    rowDetail:'Selected · foreground connected, background reconnecting',
    summary:'Foreground chat is connected, while Android Keep connected is reconnecting.',
    nextStep:'Open Settings → Connection if background streaming does not recover.',
    safeDetail:'Background Keep connected reconnecting',
   };
  }
  if(hasNetworkSyncIssue){
   return {
    tone:'ok',
    badge:'Connected',
    rowDetail:'Selected · connected (multi-workstation sync warning)',
    summary:'Connected to this workstation backend. Sync with another paired workstation reported an issue.',
    nextStep:'Select the other workstation to check whether it is awake and reachable.',
    safeDetail:'Connected network sync issue',
   };
  }
  return {
   tone:'ok',
   badge:'Connected',
   rowDetail:'Selected · backend connected',
   summary:'Connected to this workstation backend for the active conversation.',
  };
 }

 if(status==='Ready · select a conversation'||!input.hasChat){
  return {
   tone:'neutral',
   badge:'Paired',
   rowDetail:'Selected · paired (open a chat to stream)',
   summary:'Workstation is selected and paired. Open a conversation to start a live backend stream.',
  };
 }

 return {
  tone:'neutral',
  badge:'Selected',
  rowDetail:'Selected · status updating',
  summary:'Workstation is selected. Open a conversation to inspect live connection status.',
 };
}

export type TerminalFailure={
 message:string;
 hint?:string;
};

/**
 * Map terminal failures to plain-language, secret-safe guidance.
 * Never interpolates raw error strings or native messages (which could carry secrets).
 */
export function terminalFailureDiagnosis(
 cause:unknown,
 context:'bootstrap'|'native-disconnect'|'end-session',
 aborted=false,
):TerminalFailure{
 if(context==='end-session'){
  return {
   message:'Could not confirm session closure. Check status before retrying.',
   hint:'Check that your workstation is reachable before trying to end the shell again.',
  };
 }
 if(context==='native-disconnect'){
  return {
   message:'Terminal disconnected.',
   hint:'HTTPS pairing does not guarantee Mosh UDP (ports 60020–60027) is reachable. Check Tailscale and host firewall rules, then tap Reconnect.',
  };
 }
 const code=(cause as {httpStatus?:number}|undefined)?.httpStatus;
 if(code===429){
  return {
   message:'All terminal slots are in use. End an existing terminal session to open a new one.',
  };
 }
 if(code===401||code===403){
  return {
   message:'Workstation pairing was rejected. Open Workstations to pair this phone again, then tap Reconnect.',
  };
 }
 if(code===404||code===409){
  return {
   message:'Terminal is not available for this conversation right now. Return to Sessions and choose an active main conversation.',
  };
 }
 if(typeof code==='number'&&code>=500){
  return {
   message:'The workstation backend could not start the terminal. Check that the backend, tmux, and mosh-server are running, then tap Reconnect.',
  };
 }
 if(aborted||code===408||code===undefined){
  return {
   message:'Could not reach the workstation backend. Check that your machine is awake and Tailscale is connected on both devices, then tap Reconnect.',
  };
 }
 return {
  message:'Could not open terminal. Tap Reconnect to try again.',
 };
}

export type PhonePermissionStatus={
 key:'calendar'|'contacts'|'camera';
 label:string;
 granted:boolean;
};

export type PhoneToolsReadiness={
 tone:HealthTone;
 badge:string;
 summary:string;
 nextStep?:string;
 permissionItems?:PhonePermissionStatus[];
};

/**
 * Derive understandable readiness for Phone tools strictly from existing PhoneToolsState.
 */
export function phoneToolsReadiness(state:PhoneToolsState):PhoneToolsReadiness{
 const detail=state.permissionDetail;
 const permissionItems:PhonePermissionStatus[]|undefined=detail
  ?[
    {key:'calendar',label:'Calendar',granted:detail.calendar},
    {key:'contacts',label:'Contacts',granted:detail.contacts},
    {key:'camera',label:'Camera',granted:detail.camera},
   ]
  :undefined;
 const missing=permissionItems?.filter(item=>!item.granted).map(item=>item.label)??[];

 if(!state.supported){
  return {
   tone:'neutral',
   badge:'Unsupported build',
   summary:'This Android build does not include the native phone tools module.',
   nextStep:'Update Bob on Android to use phone tools.',
  };
 }

 if(state.busy){
  return {
   tone:'working',
   badge:'Updating…',
   summary:'Checking phone tools preference, Android permissions, and workstation handoff.',
   permissionItems,
  };
 }

 if(!state.enabled){
  return {
   tone:'neutral',
   badge:'Off',
   summary:'Phone tools are off. The workstation cannot run actions on this phone.',
   nextStep:'Turn on Phone tools above when you want the selected workstation to run foreground phone actions.',
   permissionItems,
  };
 }

 if(state.error||state.availability==='unconfirmed'){
  return {
   tone:'warning',
   badge:'Waiting for workstation',
   summary:'Phone tools are on, but the workstation has not confirmed availability yet.',
   nextStep:'Check that your workstation is connected, then tap Refresh status.',
   permissionItems,
  };
 }

 if(missing.length>0){
  return {
   tone:'warning',
   badge:'Partially ready',
   summary:`On while Bob is open. ${missing.join(', ')} ${missing.length===1?'is':'are'} not allowed; tools that do not need ${missing.length===1?'it':'them'} remain available.`,
   nextStep:'Tap Android permissions above to allow missing permissions.',
   permissionItems,
  };
 }

 if(state.permissions==='Not checked'){
  return {
   tone:'neutral',
   badge:'On · permissions not checked',
   summary:'Phone tools are on while Bob is open. Permission status has not been checked yet.',
   nextStep:'Tap Refresh status or Android permissions to verify calendar, contacts, and camera access.',
  };
 }

 return {
  tone:'ok',
  badge:'Ready · foreground only',
  summary:state.availability==='acknowledged'
   ?'On, acknowledged by the selected workstation, and calendar, contacts, and camera permissions are allowed.'
   :'On while Bob is open. Calendar, contacts, and camera permissions are allowed.',
  permissionItems,
 };
}
