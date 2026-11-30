import {existsSync,mkdirSync,readdirSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createInterface} from 'node:readline/promises';
import {State} from './state.js';
import {moduleCatalog,moduleState,type ModuleId} from './modules.js';

function enableModuleInState(s:State,id:ModuleId){
 const catalog=moduleCatalog(s),current=moduleState(s);
 const def=catalog.find(m=>m.id===id);
 if(!def)throw Error(`Unknown module: ${id}`);
 const required=(def.requires??[]) as ModuleId[];
 const installed=Array.from(new Set([...current.installed,...required,id]));
 const defaults=Array.from(new Set([...current.defaults,...required,id]));
 s.set('modules',{installed,defaults});
}

export const RELEASES_URL='https://github.com/followdeKlerk/Bob/releases';
const LATEST_RELEASE_API='https://api.github.com/repos/followdeKlerk/Bob/releases/latest';
export const OPTIONAL_MODULES=['subagents','web','interactive','memory','peers'] as const;

export type ExtraStatus={
 id:string;
 name:string;
 category:'app'|'system'|'module';
 installed:boolean;
 summary:string;
 detail:string;
};

function commandExists(name:string):boolean{
 const result=spawnSync('bash',['-lc',`command -v ${name}`],{stdio:'ignore'});
 return result.status===0;
}

function detectPackageManager():{manager:'apt-get'|'dnf'|'pacman';install:(pkg:string)=>string[]}|undefined{
 if(commandExists('apt-get'))return {manager:'apt-get',install:pkg=>['sudo','apt-get','install','-y',pkg]};
 if(commandExists('dnf'))return {manager:'dnf',install:pkg=>['sudo','dnf','install','-y',pkg]};
 if(commandExists('pacman'))return {manager:'pacman',install:pkg=>['sudo','pacman','-S','--needed','--noconfirm',pkg]};
 return undefined;
}

function hasPlaywrightChromium():boolean{
 const cache=process.env.PLAYWRIGHT_BROWSERS_PATH||join(homedir(),'.cache/ms-playwright');
 if(!existsSync(cache))return false;
 try{return readdirSync(cache).some(entry=>entry.startsWith('chromium'));}catch{return false;}
}

function hasAgyBinary():boolean{
 return commandExists('agy')||existsSync(join(homedir(),'.local/bin/agy'));
}

function readInstalledModules(stateDir:string):{installed:string[];defaults:string[]}|undefined{
 if(!existsSync(join(resolve(stateDir),'control.sqlite')))return undefined;
 const s=new State(resolve(stateDir));
 try{return moduleState(s);}finally{s.close();}
}

export function inspectExtras(stateDir:string):ExtraStatus[]{
 const mods=readInstalledModules(stateDir);
 const tailscale=commandExists('tailscale');
 const mosh=commandExists('mosh-server');
 const chromium=hasPlaywrightChromium();
 const agy=hasAgyBinary();

 const items:ExtraStatus[]=[
  {id:'apk',name:'Android App (APK)',category:'app',installed:false,summary:'Get the latest Bob Android APK (QR code or download)',detail:RELEASES_URL},
  {id:'tailscale',name:'Tailscale',category:'system',installed:tailscale,summary:'Private HTTPS network between your phone and Linux box',detail:tailscale?'Installed':'Run: curl -fsSL https://tailscale.com/install.sh | sh'},
  {id:'mosh',name:'Mosh (Mobile Terminal)',category:'system',installed:mosh,summary:'Roaming-friendly terminal sessions inside the Bob app',detail:mosh?'mosh-server installed':'Install mosh via apt/dnf/pacman'},
  {id:'browser',name:'Web Browser (Chromium)',category:'system',installed:chromium&&!!mods?.installed.includes('web'),summary:'Playwright Chromium for the web browsing tool',detail:chromium?'Chromium cached':'Install web module + Chromium'},
  {id:'agy',name:'AGY CLI (Managed AGY)',category:'system',installed:agy,summary:'External Antigravity coding/review workstation agent',detail:agy?'agy found':'Install agy CLI on PATH or ~/.local/bin'},
 ];

 const moduleDescriptions:Record<(typeof OPTIONAL_MODULES)[number],string>={
  subagents:'Allow Bob to delegate separable tasks to background helpers',
  web:'Web search and browser tools',
  interactive:'Interactive HTML/UI views inside chat',
  memory:'Cross-session Hindsight memory tools',
  peers:'Connect and message Bob on your other Linux machines',
 };
 for(const id of OPTIONAL_MODULES){
  const installed=!!mods?.installed.includes(id);
  const enabled=!!mods?.defaults.includes(id);
  items.push({
   id,
   name:`Module: ${id}`,
   category:'module',
   installed:installed&&enabled,
   summary:moduleDescriptions[id],
   detail:!mods?'Run bob setup first':installed?(enabled?'Installed & enabled by default':'Installed (disabled by default)'):'Not installed',
  });
 }
 return items;
}

export async function resolveLatestApk():Promise<{url:string;fileName:string;tag?:string;direct:boolean}>{
 try{
  const response=await fetch(LATEST_RELEASE_API,{headers:{Accept:'application/vnd.github+json','User-Agent':'bob-cli'},signal:AbortSignal.timeout(8000)});
  if(response.ok){
   const release=await response.json() as {tag_name?:string;html_url?:string;assets?:{name?:string;browser_download_url?:string}[]};
   const apk=release.assets?.find(a=>typeof a.name==='string'&&a.name.endsWith('.apk')&&typeof a.browser_download_url==='string');
   if(apk?.browser_download_url){
    return {url:apk.browser_download_url,fileName:apk.name!,tag:release.tag_name,direct:true};
   }
   if(release.html_url)return {url:release.html_url,fileName:'bob-latest.apk',tag:release.tag_name,direct:false};
  }
 }catch{/* Fall back cleanly to the releases page when offline. */}
 return {url:RELEASES_URL,fileName:'bob-latest.apk',direct:false};
}

async function askYesNo(prompt:string):Promise<boolean>{
 if(!process.stdin.isTTY||!process.stdout.isTTY)return false;
 const rl=createInterface({input:process.stdin,output:process.stdout});
 try{
  const answer=(await rl.question(`${prompt} [Y/n] `)).trim().toLowerCase();
  return answer===''||answer==='y'||answer==='yes';
 }finally{rl.close();}
}

export async function installExtra(id:string,stateDir:string,options:{download?:boolean;output?:string;yes?:boolean}={}){
 const key=id.trim().toLowerCase();
 if(key==='apk'){
  const latest=await resolveLatestApk();
  const {default:QRCode}=await import('qrcode');
  console.log('');
  console.log(await QRCode.toString(latest.url,{type:'terminal',small:true}));
  console.log(latest.direct
   ?`Latest Bob Android APK (${latest.tag??'latest'}): ${latest.url}`
   :`No direct APK asset found on latest release; open Releases on your phone: ${latest.url}`);
  console.log('Scan the QR code with your Android phone to download and install.');
  if(options.download&&latest.direct){
   const dest=options.output?resolve(options.output):join(homedir(),'Downloads',latest.fileName);
   console.log(`Downloading to ${dest}...`);
   const res=await fetch(latest.url,{signal:AbortSignal.timeout(120000)});
   if(!res.ok)throw Error(`Download failed (HTTP ${res.status})`);
   const bytes=Buffer.from(await res.arrayBuffer());
   mkdirSync(resolve(dest,'..'),{recursive:true});
   writeFileSync(dest,bytes);
   console.log(`Saved ${latest.fileName} (${(bytes.length/1048576).toFixed(1)} MB) -> ${dest}`);
  }
  return;
 }
 if(key==='mosh'){
  if(commandExists('mosh-server')){console.log('Mosh is already installed.');return;}
  const pm=detectPackageManager();
  if(!pm)throw Error('No supported package manager (apt-get/dnf/pacman) found. Install mosh manually.');
  const cmd=pm.install('mosh');
  console.log(`Will run: ${cmd.join(' ')}`);
  if(!options.yes&&!await askYesNo('Install Mosh now?')){console.log('Cancelled.');return;}
  const r=spawnSync(cmd[0]!,cmd.slice(1),{stdio:'inherit'});
  if(r.status!==0)throw Error('Mosh installation failed.');
  console.log('Mosh installed.');
  return;
 }
 if(key==='tailscale'){
  if(commandExists('tailscale')){console.log('Tailscale is already installed. Run "sudo tailscale up" to sign in.');return;}
  console.log('Will run official Tailscale installer: curl -fsSL https://tailscale.com/install.sh | sh');
  if(!options.yes&&!await askYesNo('Install Tailscale now?')){console.log('Cancelled.');return;}
  const r=spawnSync('bash',['-lc','curl -fsSL https://tailscale.com/install.sh | sh'],{stdio:'inherit'});
  if(r.status!==0)throw Error('Tailscale installation failed.');
  console.log('Tailscale installed. Next, run: sudo tailscale up');
  return;
 }
 if(key==='browser'){
  const resolved=resolve(stateDir);
  if(existsSync(join(resolved,'control.sqlite'))){
   const s=new State(resolved);
   try{enableModuleInState(s,'web');}finally{s.close();}
   console.log('Enabled Bob "web" module.');
  }
  if(hasPlaywrightChromium()){console.log('Playwright Chromium is already installed.');return;}
  console.log('Will run: npx playwright install chromium');
  if(!options.yes&&!await askYesNo('Download Chromium for the web browser tool?')){console.log('Cancelled.');return;}
  const r=spawnSync('npx',['playwright','install','chromium'],{stdio:'inherit'});
  if(r.status!==0)throw Error('Playwright Chromium install failed.');
  console.log('Chromium installed.');
  return;
 }
 if(key==='agy'){
  if(hasAgyBinary())console.log('AGY CLI is already installed on this machine.');
  else console.log('AGY CLI was not found on PATH or ~/.local/bin/agy.\nInstall Antigravity CLI, sign in, and Bob will detect it automatically.');
  return;
 }
 if((OPTIONAL_MODULES as readonly string[]).includes(key)){
  const resolved=resolve(stateDir);
  if(!existsSync(join(resolved,'control.sqlite')))throw Error('Bob is not set up yet. Run "bob setup" first.');
  const s=new State(resolved);
  try{enableModuleInState(s,key as ModuleId);}finally{s.close();}
  console.log(`Module "${key}" installed and enabled by default. Restart Bob ("bob restart") if it is running.`);
  return;
 }
 throw Error(`Unknown extra "${id}". Run "bob extras --list" to see available extras.`);
}

export function formatExtrasList(items:ExtraStatus[]):string{
 const lines=['Bob Extras — optional add-ons & downloads',''];
 for(let i=0;i<items.length;i++){
  const item=items[i]!;
  const badge=item.category==='app'?'[download]':item.installed?'[installed]':'[available]';
  lines.push(`  ${String(i+1).padStart(2,' ')}. ${item.id.padEnd(12,' ')} ${badge.padEnd(11,' ')} ${item.summary}`);
 }
 lines.push('');
 lines.push('Install one directly:  bob extras install <name>');
 lines.push('Download Android APK:  bob extras install apk --download');
 return lines.join('\n');
}

export async function extrasOnTerminal(stateDir:string){
 const items=inspectExtras(stateDir);
 console.log(formatExtrasList(items));
 if(!process.stdin.isTTY||!process.stdout.isTTY)return;
 const rl=createInterface({input:process.stdin,output:process.stdout});
 let choice='';
 try{
  choice=(await rl.question('\nPick a number or name to install (Enter to quit): ')).trim();
 }finally{rl.close();}
 if(!choice||choice.toLowerCase()==='q')return;
 const index=Number(choice);
 const target=Number.isInteger(index)&&index>=1&&index<=items.length?items[index-1]!.id:choice;
 await installExtra(target,stateDir);
}
