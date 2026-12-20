import {resolve} from 'node:path';
import {validateEndpoint} from './setup-service.js';
export type SetupInspection={exists:boolean;backendId?:string;owned:boolean;managed:boolean;configurationReady:boolean;endpoint?:string};
export type SetupPort={
 say:(text:string)=>void;
 step?:(number:number,total:number,title:string)=>void;
 ask:(question:string,fallback?:string)=>Promise<string>;
 confirm:(question:string)=>Promise<boolean>;
 inspect:(state:string)=>Promise<SetupInspection>;
 configure:(state:string,existing:SetupInspection)=>Promise<SetupInspection>;
 prepareNetwork:(state:string,inspection:SetupInspection)=>Promise<string|undefined>;
 startService:(state:string,inspection:SetupInspection,endpoint:string)=>Promise<boolean>;
 verify:(endpoint:string,id:string)=>Promise<void>;
 pair:(state:string,endpoint:string)=>Promise<void>;
};
/** Effects are explicit ports: the wizard never treats a failed/partial step as readiness. */
export async function guidedSetup(defaultState:string,port:SetupPort){
 port.say('Welcome to Bob setup.\nBob runs on this Linux machine under your user account and talks to your own AI providers.');
 const state=resolve(defaultState);
 let inspection=await port.inspect(state);
 let endpoint:string|undefined;
 if(inspection.managed||inspection.owned){
  port.step?.(1,3,'Check running Bob backend');
  if(!inspection.managed)port.say('Bob is already running here (standalone service, no update supervisor). For supervised updates later, see bob updates install --help.');
  else port.say(`Bob is already running (${inspection.backendId}). Nothing will be changed or restarted.`);
  if(!await port.confirm('Verify your HTTPS connection and pair a phone?'))return {state,status:'unchanged' as const};
  endpoint=validateEndpoint(await port.ask('Your Tailscale HTTPS URL',inspection.endpoint));
  port.step?.(2,3,'Verify connection');
  await port.verify(endpoint,inspection.backendId!);
 }else{
  port.step?.(1,3,'Connect your AI provider');
  if(!inspection.configurationReady){
   if(!await port.confirm(inspection.exists?'Finish setting up your existing Bob backend?':'Set up Bob on this machine?'))return {state,status:'unchanged' as const};
   inspection=await port.configure(state,inspection);
   if(!inspection.configurationReady)throw Error('Setup is incomplete; rerun bob setup to continue.');
  }else port.say('Using your existing workspace and AI provider settings.');
  port.step?.(2,3,'Start Bob on Tailscale');
  endpoint=await port.prepareNetwork(state,inspection);
  if(!endpoint){port.say('Saved your settings. Finish Tailscale setup and rerun bob setup to continue.');return {state,status:'incomplete' as const};}
  endpoint=validateEndpoint(endpoint);
  if(!await port.startService(state,inspection,endpoint)){port.say('Saved your settings. Background service was skipped; rerun bob setup anytime.');return {state,status:'incomplete' as const};}
  if(!inspection.backendId)throw Error('Backend identity is missing.');
  await port.verify(endpoint,inspection.backendId);
 }
 if(!inspection.backendId)throw Error('Backend identity is missing.');
 port.say(`Bob is up and reachable at ${endpoint}.`);
 port.step?.(3,3,'Pair your Android phone');
 if(!await port.confirm('Show a QR code to pair the Bob Android app now?'))return {state,endpoint,status:'ready-unpaired' as const};
 await port.pair(state,endpoint);
 port.say('Scan the QR code in the Bob Android app (with Tailscale signed in on your phone).\nDisplaying the QR code does not confirm pairing—send a quick message in the app to test it.\nTip: run "bob runtimes" to see detected ACP runtimes (OMP, AGY) or "bob extras" for local Hindsight memory, Android APK, Mosh, and modules.');
 return {state,endpoint,status:'invitation-issued' as const};
}
