import {test} from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import {syncBuiltinESMExports} from 'node:module';
import {captureBaseline, measure, sections} from '../tools/context-baseline.js';

test('context accounting uses UTF-8 bytes and partitions all rendered text',()=>{
  assert.deepEqual(measure('é🙂'),{bytes:6,estimatedTokensUtf8BytesDiv4:2,estimatedTokensCharactersDiv4:1});
  for(const text of ['', 'plain', '<one>a</one>\n\n<two>é</two>tail']){
    assert.equal(sections(text).map(s=>s.text).join(''),text);
  }
});

test('hostname read collision only normalizes the local peer name, preserving all tool schemas',{timeout:30000},async(t)=>{
  const original=await captureBaseline();
  const originalHostname=os.hostname;
  try{
    t.mock.method(os,'hostname',()=> 'read');
    syncBuiltinESMExports();
    assert.equal(os.hostname(),'read');
    const collision=await captureBaseline();
    assert.equal(collision.request,original.request,'hostname collision must not alter any other serialized field');
    const request=JSON.parse(collision.request);
    assert.ok(request.tools.some((tool:any)=>tool.function?.name==='read'));
    assert.match(request.messages[0].content,/### `read`/);
    assert.match(request.messages[0].content,/"name":"synthetic-host","local":true/);
    assert.doesNotMatch(request.messages[0].content,/"name":"read","local":true/);
  }finally{
    t.mock.restoreAll();
    syncBuiltinESMExports();
    assert.equal(os.hostname,originalHostname);
  }
});

test('offline native first request captures final wire schemas reproducibly',{timeout:30000},async()=>{
  const first=await captureBaseline(),second=await captureBaseline();
  assert.equal(first.request,second.request,'only explicitly documented synthetic normalization is needed');
  const request=JSON.parse(first.request),report=first.report;
  assert.equal(report.requestCount,1);
  assert.equal(report.tokenizer.realTokenizer,false);
  assert.equal(report.normalizedWire.bytes,Buffer.byteLength(first.request));
  assert.deepEqual(request.messages.map((m:any)=>m.role),['system','user']);
  assert.equal(request.messages[1].content,'Hello. Reply SYNTHETIC_OK without using tools.');
  assert.match(request.messages[0].content,/<codemode>/);
  assert.match(request.messages[0].content,/<bob-notes>/);
  assert.match(request.messages[0].content,/searchTools/);
  assert.ok(request.tools.length>20,'default final schema surface captured, not source-level registry count');
  assert.ok(request.tools.some((t:any)=>t.function?.name==='codemode'));
  assert.equal(report.tools.length,request.tools.length);
  const readDeclaration=report.codemodeDeclarations.find((d:{name:string})=>d.name==='read');
  assert.ok(readDeclaration&&readDeclaration.bytes>400,'count declaration body, not only its heading');
  assert.equal(report.systemSections.reduce((sum:number,s:{bytes:number})=>sum+s.bytes,0),report.components.systemText.bytes);
  assert.equal(report.tools.reduce((sum:number,t:any)=>sum+t.bytes,0)+request.tools.length-1+2,report.components.toolsArrayJson.bytes);
  const withoutTools={...request};delete withoutTools.tools;
  assert.equal(report.components.toolsFieldWireDeltaBytes,Buffer.byteLength(first.request)-Buffer.byteLength(JSON.stringify(withoutTools)));
  assert.doesNotMatch(first.request,/bob-context-baseline-[a-zA-Z0-9]{6}/);
  assert.match(first.request,/synthetic-host/);
  assert.match(first.request,/00000000-0000-4000-8000-000000000001/);
});
