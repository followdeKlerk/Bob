import {accessSync,chmodSync,constants,existsSync,mkdirSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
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
export const DEFAULT_HINDSIGHT_URL='http://127.0.0.1:8888';
export const OPTIONAL_MODULES=['subagents','web','interactive','memory','peers'] as const;

export type ExtraCategory='app'|'runtime'|'system'|'module';

export type ExtraStatus={
 id:string;
 name:string;
 category:ExtraCategory;
 installed:boolean;
 summary:string;
 detail:string;
};

export type LocalRuntimeSummary={
 pi:{available:true;detail:string};
 omp:{available:boolean;executable?:string;detail:string};
 agy:{available:boolean;executable?:string;detail:string};
 hindsight:{configured:boolean;enabled:boolean;baseUrl?:string;moduleEnabled:boolean;detail:string};
};

function commandPath(name:string):string|undefined{
 const result=spawnSync('bash',['-lc',`command -v ${name}`],{encoding:'utf8',stdio:['ignore','pipe','ignore']});
 if(result.status!==0)return undefined;
 const found=result.stdout.trim();
 return found||undefined;
}

function commandExists(name:string):boolean{
 return !!commandPath(name);
}

function isExecutable(path:string):boolean{
 try{accessSync(path,constants.X_OK);return true;}catch{return false;}
}

export function detectOmpBinary():string|undefined{
 if(isExecutable('/usr/bin/omp'))return '/usr/bin/omp';
 return commandPath('omp');
}

export function detectAgyBinary():string|undefined{
 const local=join(homedir(),'.local/bin/agy');
 if(isExecutable(local))return local;
 return commandPath('agy');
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

function readInstalledModules(stateDir:string):{installed:string[];defaults:string[]}|undefined{
 if(!existsSync(join(resolve(stateDir),'control.sqlite')))return undefined;
 const s=new State(resolve(stateDir));
 try{return moduleState(s);}finally{s.close();}
}

export function readLocalHindsightConfig(stateDir:string):{configured:boolean;enabled:boolean;baseUrl?:string}{
 const file=join(resolve(stateDir),'hindsight.json');
 if(!existsSync(file))return {configured:false,enabled:false};
 try{
  const parsed=JSON.parse(readFileSync(file,'utf8')) as {enabled?:unknown;baseUrl?:unknown};
  const enabled=parsed?.enabled===true;
  const baseUrl=typeof parsed?.baseUrl==='string'&&parsed.baseUrl.trim()?parsed.baseUrl.trim():undefined;
  return {configured:true,enabled,baseUrl};
 }catch{
  return {configured:true,enabled:false};
 }
}

export function validateHindsightUrl(raw:string):string{
 const trimmed=raw.trim().replace(/\/+$/,'');
 let parsed:URL;
 try{parsed=new URL(trimmed);}catch{throw Error(`Invalid Hindsight URL: ${raw}`);}
 const loopback=parsed.hostname==='127.0.0.1'||parsed.hostname==='localhost'||parsed.hostname==='[::1]'||parsed.hostname==='::1';
 if(parsed.protocol==='http:'&&!loopback){
  throw Error('Non-loopback Hindsight URLs must use https:// (http:// is allowed only on 127.0.0.1 / localhost).');
 }
 if(parsed.protocol!=='http:'&&parsed.protocol!=='https:'){
  throw Error('Hindsight URL must start with http:// (loopback) or https://.');
 }
 return parsed.origin+(parsed.pathname==='/'?'':parsed.pathname);
}

export function inspectLocalRuntimes(stateDir:string):LocalRuntimeSummary{
 const omp=detectOmpBinary();
 const agy=detectAgyBinary();
 const mods=readInstalledModules(stateDir);
 const hs=readLocalHindsightConfig(stateDir);
 const moduleEnabled=!!mods?.installed.includes('memory')&&!!mods?.defaults.includes('memory');
 const hindsightReady=hs.enabled&&moduleEnabled;
 return {
  pi:{available:true,detail:'Built-in durable runtime'},
  omp:{
   available:!!omp,
   ...(omp?{executable:omp}:{}),
   detail:omp?`Ready (${omp})`:'Not found at /usr/bin/omp or PATH',
  },
  agy:{
   available:!!agy,
   ...(agy?{executable:agy}:{}),
   detail:agy?`Ready (${agy})`:'Not found on PATH or ~/.local/bin/agy',
  },
  hindsight:{
   configured:hs.configured,
   enabled:hs.enabled,
   ...(hs.baseUrl?{baseUrl:hs.baseUrl}:{}),
   moduleEnabled,
   detail:hindsightReady
    ?`Enabled (${hs.baseUrl??DEFAULT_HINDSIGHT_URL})`
    :hs.configured
     ?(hs.enabled?'hindsight.json enabled (run "bob extras install hindsight" to enable memory module)':'hindsight.json present (disabled)')
     :'Not configured (run "bob extras install hindsight")',
  },
 };
}

export async function probeHindsightReachable(baseUrl:string):Promise<{reachable:boolean;status?:number}>{
 for(const suffix of ['/health','/']){
  try{
   const res=await fetch(`${baseUrl.replace(/\/+$/,'')}${suffix}`,{signal:AbortSignal.timeout(2000)});
   if(res.status<500)return {reachable:true,status:res.status};
  }catch{/* Try next probe path or report offline. */}
 }
 return {reachable:false};
}

export function formatRuntimeSummary(summary:LocalRuntimeSummary,liveHindsight?:{reachable:boolean;status?:number}):string{
 const lines=['Bob Runtimes & Local Memory',''];
 lines.push(`  ✓ Pi Durable         [ready]      ${summary.pi.detail}`);
 lines.push(`  ${summary.omp.available?'✓':'·'} Oh My Pi (OMP)     ${(summary.omp.available?'[ready]':'[not found]').padEnd(12,' ')} ${summary.omp.detail}`);
 lines.push(`  ${summary.agy.available?'✓':'·'} Antigravity (AGY)  ${(summary.agy.available?'[ready]':'[not found]').padEnd(12,' ')} ${summary.agy.detail}`);
 const hsReady=summary.hindsight.enabled&&summary.hindsight.moduleEnabled;
 const liveTag=liveHindsight?(liveHindsight.reachable?' · server reachable':' · server offline'):'';
 lines.push(`  ${hsReady?'✓':'·'} Hindsight Memory   ${(hsReady?'[ready]':'[available]').padEnd(12,' ')} ${summary.hindsight.detail}${liveTag}`);
 lines.push('');
 lines.push('Quick setup:');
 lines.push('  bob extras install hindsight   Configure local Hindsight memory + enable memory module');
 lines.push('  bob extras                     Browse Android APK, ACP runtimes, tools, and modules');
 return lines.join('\n');
}

export function inspectExtras(stateDir:string):ExtraStatus[]{
 const mods=readInstalledModules(stateDir);
 const tailscale=commandExists('tailscale');
 const mosh=commandExists('mosh-server');
 const chromium=hasPlaywrightChromium();
 const omp=detectOmpBinary();
 const agy=detectAgyBinary();
 const hs=readLocalHindsightConfig(stateDir);
 const hsReady=hs.enabled&&!!mods?.installed.includes('memory')&&!!mods?.defaults.includes('memory');

 const items:ExtraStatus[]=[
  {id:'apk',name:'Android App (APK)',category:'app',installed:false,summary:'Get the latest Bob Android APK (QR code or download)',detail:RELEASES_URL},
  {id:'omp',name:'Oh My Pi (OMP ACP)',category:'runtime',installed:!!omp,summary:'Oh My Pi CLI runtime over ACP for multi-runtime chats',detail:omp?`Found at ${omp}`:'Install omp CLI at /usr/bin/omp or on PATH'},
  {id:'agy',name:'Antigravity (AGY ACP)',category:'runtime',installed:!!agy,summary:'Antigravity CLI runtime over ACP and managed AGY',detail:agy?`Found at ${agy}`:'Install agy CLI on PATH or ~/.local/bin/agy'},
  {id:'hindsight',name:'Local Hindsight Memory',category:'system',installed:hsReady,summary:'Configure local Hindsight (127.0.0.1:8888) & enable memory',detail:hsReady?`Enabled (${hs.baseUrl??DEFAULT_HINDSIGHT_URL})`:'Writes 0600 hindsight.json and enables memory module'},
  {id:'tailscale',name:'Tailscale',category:'system',installed:tailscale,summary:'Private HTTPS network between your phone and Linux box',detail:tailscale?'Installed':'Run: curl -fsSL https://tailscale.com/install.sh | sh'},
  {id:'mosh',name:'Mosh (Mobile Terminal)',category:'system',installed:mosh,summary:'Roaming-friendly terminal sessions inside the Bob app',detail:mosh?'mosh-server installed':'Install mosh via apt/dnf/pacman'},
  {id:'browser',name:'Web Browser (Chromium)',category:'system',installed:chromium&&!!mods?.installed.includes('web'),summary:'Playwright Chromium for the web browsing tool',detail:chromium?'Chromium cached':'Install web module + Chromium'},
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

async function askText(prompt:string,fallback:string):Promise<string>{
 if(!process.stdin.isTTY||!process.stdout.isTTY)return fallback;
 const rl=createInterface({input:process.stdin,output:process.stdout});
 try{
  const answer=(await rl.question(`${prompt} [${fallback}]: `)).trim();
  return answer||fallback;
 }finally{rl.close();}
}

export async function configureLocalHindsight(stateDir:string,options:{url?:string;yes?:boolean}={}){
 const resolved=resolve(stateDir);
 if(!existsSync(join(resolved,'control.sqlite'))){
  throw Error('Bob is not set up yet. Run "bob setup" first.');
 }
 const existing=readLocalHindsightConfig(resolved);
 const defaultUrl=options.url??existing.baseUrl??DEFAULT_HINDSIGHT_URL;
 const chosenUrl=options.url||options.yes?defaultUrl:await askText('Local Hindsight server URL',defaultUrl);
 const baseUrl=validateHindsightUrl(chosenUrl);

 const probe=await probeHindsightReachable(baseUrl);
 console.log(probe.reachable
  ?`✓ Hindsight server responded at ${baseUrl} (HTTP ${probe.status}).`
  :`! No Hindsight server responded at ${baseUrl} right now (you can still save the config and start Hindsight next).`);

 const file=join(resolved,'hindsight.json');
 let merged:Record<string,unknown>={};
 if(existsSync(file)){
  try{
   const parsed=JSON.parse(readFileSync(file,'utf8'));
   if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))merged=parsed as Record<string,unknown>;
  }catch{/* Overwrite unreadable file cleanly. */}
 }
 const next={
  writeBank:'bob',
  recallBanks:['bob'],
  recallTimeoutMs:10000,
  requestTimeoutMs:20000,
  maxTokens:1600,
  budget:'mid',
  ...merged,
  enabled:true,
  baseUrl,
 };
 writeFileSync(file,JSON.stringify(next,null,2)+'\n',{mode:0o600});
 try{chmodSync(file,0o600);}catch{/* Best-effort permission hardening. */}

 const s=new State(resolved);
 try{enableModuleInState(s,'memory');}finally{s.close();}

 console.log(`Saved ${file} (0600) and enabled Bob "memory" module.`);
 if(!probe.reachable){
  console.log('\nTo run a local Hindsight server on 127.0.0.1:8888, see:');
  console.log('  https://github.com/vectorize-io/hindsight');
  console.log('If your server requires an API key, set BOB_HINDSIGHT_API_KEY in the backend service environment.');
 }
 console.log('Restart Bob ("bob restart") if it is already running to apply memory settings.');
}

export async function installExtra(id:string,stateDir:string,options:{download?:boolean;output?:string;url?:string;yes?:boolean}={}){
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
 if(key==='omp'){
  const omp=detectOmpBinary();
  if(omp){
   console.log(`✓ Oh My Pi (OMP) is ready at ${omp}.`);
   console.log('Bob automatically exposes OMP in the per-chat runtime picker.');
  }else{
   console.log('Oh My Pi (OMP) was not found at /usr/bin/omp or on PATH.');
   console.log('Install the `omp` CLI (e.g. ensure `/usr/bin/omp` is executable), sign in, and Bob will detect it automatically.');
  }
  return;
 }
 if(key==='agy'){
  const agy=detectAgyBinary();
  if(agy){
   console.log(`✓ Antigravity (AGY) CLI is ready at ${agy}.`);
   console.log('Bob automatically exposes AGY in the per-chat runtime picker and managed_agy.');
  }else{
   console.log('Antigravity (AGY) CLI was not found on PATH or ~/.local/bin/agy.');
   console.log('Install the `agy` CLI, sign in once in your terminal, and Bob will detect it automatically.');
  }
  return;
 }
 if(key==='hindsight'){
  await configureLocalHindsight(stateDir,{url:options.url,yes:options.yes});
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
 const sections:{category:ExtraCategory;title:string}[]=[
  {category:'app',title:'Android App'},
  {category:'runtime',title:'ACP Runtimes (auto-detected per chat)'},
  {category:'system',title:'Local Memory & System Tools'},
  {category:'module',title:'Optional Bob Modules'},
 ];
 const lines=['Bob Extras — runtimes, local memory, app & add-ons',''];
 let idx=1;
 for(const section of sections){
  const group=items.filter(i=>i.category===section.category);
  if(!group.length)continue;
  lines.push(`  ${section.title}`);
  for(const item of group){
   const badge=item.category==='app'?'[download]':item.installed?'[ready]':'[available]';
   lines.push(`  ${String(idx++).padStart(2,' ')}. ${item.id.padEnd(12,' ')} ${badge.padEnd(11,' ')} ${item.summary}`);
  }
  lines.push('');
 }
 lines.push('Install one directly:  bob extras install <name>');
 lines.push('Setup local Hindsight: bob extras install hindsight');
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
