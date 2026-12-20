import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync,readFileSync,statSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {inspectExtras,formatExtrasList,installExtra,validateHindsightUrl} from '../src/cli-extras.js';
import {State} from '../src/state.js';
import {moduleState} from '../src/modules.js';

test('inspectExtras is read-only and never initializes missing state',()=>{
 const dir=mkdtempSync(join(tmpdir(),'bob-extras-'));
 try{
  const missing=join(dir,'missing-state');
  const items=inspectExtras(missing);
  assert.equal(existsSync(missing),false);
  assert.ok(items.some(i=>i.id==='apk'));
  assert.ok(items.some(i=>i.id==='omp'&&i.category==='runtime'));
  assert.ok(items.some(i=>i.id==='agy'&&i.category==='runtime'));
  assert.ok(items.some(i=>i.id==='hindsight'));
  assert.ok(items.some(i=>i.id==='tailscale'));
  assert.ok(items.some(i=>i.id==='mosh'));
  assert.ok(items.some(i=>i.id==='browser'));
  assert.ok(items.some(i=>i.id==='web'&&i.category==='module'));
  const text=formatExtrasList(items);
  assert.match(text,/Bob Extras/);
  assert.match(text,/ACP Runtimes/);
  assert.match(text,/bob extras install hindsight/);
  assert.match(text,/bob extras install apk --download/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('installExtra installs and enables an optional Bob module on an initialized state',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'bob-extras-mod-'));
 try{
  const s=new State(dir);s.close();
  await installExtra('web',dir);
  const check=new State(dir);
  try{
   const state=moduleState(check);
   assert.ok(state.installed.includes('web'));
   assert.ok(state.defaults.includes('web'));
  }finally{check.close();}
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('installExtra hindsight writes 0600 hindsight.json, preserves custom banks, and enables memory module',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'bob-extras-hs-'));
 try{
  const s=new State(dir);s.close();
  writeFileSync(join(dir,'hindsight.json'),JSON.stringify({recallBanks:['bob','custom']},null,2));
  await installExtra('hindsight',dir,{yes:true,url:'http://127.0.0.1:8888/'});
  const saved=JSON.parse(readFileSync(join(dir,'hindsight.json'),'utf8'));
  assert.equal(saved.enabled,true);
  assert.equal(saved.baseUrl,'http://127.0.0.1:8888');
  assert.deepEqual(saved.recallBanks,['bob','custom']);
  assert.equal(statSync(join(dir,'hindsight.json')).mode&0o777,0o600);
  const check=new State(dir);
  try{
   const state=moduleState(check);
   assert.ok(state.installed.includes('memory'));
   assert.ok(state.defaults.includes('memory'));
  }finally{check.close();}
  assert.equal(validateHindsightUrl('https://memory.example.com/'),'https://memory.example.com');
  assert.throws(()=>validateHindsightUrl('http://remote.example.com:8888'),/https:\/\//);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('bob --help shows everyday commands cleanly and bob runtimes reports JSON cleanly',()=>{
 const help=spawnSync(process.execPath,['--import','tsx','src/cli.ts','--help'],{encoding:'utf8',timeout:15000});
 assert.equal(help.status,0,help.stderr);
 for(const cmd of ['setup','pair','start','stop','restart','status','login','doctor','runtimes','extras','advanced'])assert.match(help.stdout,new RegExp(`\\b${cmd}\\b`));
 assert.doesNotMatch(help.stdout,/^\s+(service-install|migrate|updates|delegation)\b/m);
 const rt=spawnSync(process.execPath,['--import','tsx','src/cli.ts','runtimes','--json','--no-probe'],{encoding:'utf8',timeout:15000});
 assert.equal(rt.status,0,rt.stderr);
 const parsed=JSON.parse(rt.stdout);
 assert.equal(parsed.pi.available,true);
 assert.equal(typeof parsed.omp.available,'boolean');
 assert.equal(typeof parsed.agy.available,'boolean');
 assert.equal(typeof parsed.hindsight.configured,'boolean');
 const adv=spawnSync(process.execPath,['--import','tsx','src/cli.ts','advanced'],{encoding:'utf8',timeout:15000});
 assert.equal(adv.status,0,adv.stderr);
 assert.match(adv.stdout,/delegation/);assert.match(adv.stdout,/mcp/);assert.match(adv.stdout,/updates/);
});
