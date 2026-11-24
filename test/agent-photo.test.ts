import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {validAgentPhoto} from '../src/agent-photo.js';
import {State} from '../src/state.js';
import {openRuntime} from '../src/runtime.js';
import {createAgentProfile,updateAgentProfile,readAgentForLaunch,readBobPhoto,updateBobPhoto} from '../src/agent-profiles.js';
function chunk(type:string,data:Buffer){const name=Buffer.from(type);let c=0xffffffff;for(const byte of Buffer.concat([name,data])){c^=byte;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}const n=Buffer.alloc(4),crc=Buffer.alloc(4);n.writeUInt32BE(data.length);crc.writeUInt32BE((c^0xffffffff)>>>0);return Buffer.concat([n,name,data,crc]);}
function picture(){const header=Buffer.alloc(13);header.writeUInt32BE(1,0);header.writeUInt32BE(1,4);header[8]=8;header[9]=6;return 'data:image/png;base64,'+Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from([0,30,80,120,255]))),chunk('IEND',Buffer.alloc(0))]).toString('base64');}
const base={name:'Bob',purpose:'An agent',instructions:'',wisp:{variant:'classic',palette:'sage'}};
test('agent pictures reject paths, arbitrary URLs, corrupted and oversized input',()=>{const image=picture();assert.equal(validAgentPhoto(image),true);for(const invalid of ['file:///tmp/foo','https://example.com/a.png','data:image/svg+xml;base64,AAA=',image.slice(0,-4)+'AAAA','data:image/png;base64,'+'A'.repeat(220000)])assert.equal(validAgentPhoto(invalid),false);});
test('pictures persist per workstation, legacy edits preserve photos, and revision conflicts do not overwrite', {timeout:30000},async()=>{
 const a=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-photo-a-'))),b=new State(mkdtempSync(join(process.env.TMPDIR!,'bob-photo-b-')));let ra=await openRuntime(a);const rb=await openRuntime(b);const image=picture();
 try{const p=await createAgentProfile(ra.library,{...base,photo:image});assert.equal((await readAgentForLaunch(ra.library,p.id)).photo,image);await updateAgentProfile(ra.library,p.id,1,{...base,purpose:'Edited'});assert.equal((await readAgentForLaunch(ra.library,p.id)).photo,image);await assert.rejects(updateAgentProfile(ra.library,p.id,1,{...base,photo:null}),/revision conflict/);assert.deepEqual(await readBobPhoto(rb.library),{revision:0,photo:null});assert.deepEqual(await updateBobPhoto(ra.library,0,image),{revision:1,photo:image});await assert.rejects(updateBobPhoto(ra.library,0,null),/revision conflict/);await ra.close();ra=await openRuntime(a);assert.equal((await readBobPhoto(ra.library)).photo,image);assert.equal((await readAgentForLaunch(ra.library,p.id)).photo,image);await updateAgentProfile(ra.library,p.id,2,{...base,photo:null});assert.equal((await readAgentForLaunch(ra.library,p.id)).photo,null);}finally{await ra.close();await rb.close();a.close();b.close();}
});
