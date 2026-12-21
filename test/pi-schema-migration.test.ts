import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {validateToolArguments} from '@earendil-works/pi-ai/utils/validation';
import {createResources} from '@bob-local/resources';
import {State} from '../src/state.js';
import {openRuntime,ctx} from '../src/runtime.js';
import {delegationSchema} from '../src/delegation.js';
import {DEFAULT_DELEGATION} from '../src/delegation-config.js';

// Captured from the pre-conversion Pi1.5 release, not regenerated from the new builders.
const baseline=JSON.parse(readFileSync(new URL('./fixtures/tool-schema-baseline.json',import.meta.url),'utf8'));
function canonical(value:any):any {
 if(Array.isArray(value))return value.map(canonical);
 if(!value||typeof value!=='object')return value;
 const result:any=Object.fromEntries(Object.entries(value).map(([key,item])=>[key,canonical(item)]));
 // Only normalize these semantically equivalent builder encodings, never limits,
 // optionality, allowlists, unknown-property policy or other schema keywords.
 if('const' in result&&result.type===typeof result.const)delete result.type;
 if(result.anyOf?.length===1)return {...result.anyOf[0],...Object.fromEntries(Object.entries(result).filter(([key])=>key!=='anyOf'))};
 if(result.type==='object'&&result.patternProperties&&JSON.stringify(result.patternProperties)==='{"^.*$":{}}'&&!('additionalProperties' in result)){
  delete result.patternProperties;result.additionalProperties={};
 }
 return result;
}
function sample(schema:any):any {
 if('const' in schema)return schema.const;
 if(schema.enum)return schema.enum[0];
 if(schema.anyOf)return sample(schema.anyOf[0]);
 if(schema.type==='object')return Object.fromEntries((schema.required??[]).map((key:string)=>[key,sample(schema.properties[key])]));
 if(schema.type==='array')return Array.from({length:schema.minItems??1},()=>sample(schema.items));
 if(schema.type==='boolean')return true;
 if(schema.type==='integer'||schema.type==='number')return schema.minimum??0;
 if(schema.type==='string')return schema.format==='uuid'?'7acde8e3-0293-4b4b-9398-599dc0fc47af':'a'.repeat(Math.max(1,schema.minLength??1));
 return {};
}
function outcome(parameters:any,args:any){
 try{return {ok:true,value:validateToolArguments({name:'fixture',description:'Migration boundary',parameters},{type:'toolCall',id:'fixture',name:'fixture',arguments:args})};}
 catch{return {ok:false};}
}
// The captured conversion fixture stays immutable. Strip only explicitly tested
// post-conversion additions, and validate historical inputs on the real schema.
function historicalSchema(name:string,parameters:any){
 if(name==='conversation_history'){
  const result=structuredClone(parameters);
  assert.deepEqual(result.properties.entryId,{type:'integer',minimum:1});
  assert.ok(!result.required?.includes('entryId'),'exact lookup must remain optional');
  assert.deepEqual(outcome(parameters,{mode:'page',entryId:1}),{ok:true,value:{mode:'page',entryId:1}});
  delete result.properties.entryId;
  return result;
 }
 if(name==='schedules'){
  const result=structuredClone(parameters),properties=result.properties;
  assert.deepEqual(properties.action.anyOf.at(-1),{const:'run_now'});properties.action.anyOf.pop();
  assert.equal(properties.cron.type,'string');delete properties.cron;
  assert.deepEqual({type:properties.failureThreshold.type,minimum:properties.failureThreshold.minimum,maximum:properties.failureThreshold.maximum},{type:'integer',minimum:1,maximum:10});delete properties.failureThreshold;
  assert.equal(properties.skills.type,'array');assert.equal(properties.skills.maxItems,5);delete properties.skills;
  assert.deepEqual(properties.model,{type:'object',additionalProperties:false,properties:{provider:{type:'string'},modelId:{type:'string'}},required:['provider','modelId']});delete properties.model;
  const suffix=' (optional when cron is provided)';
  assert.ok(properties.firstRunAt.description.endsWith(suffix));properties.firstRunAt.description=properties.firstRunAt.description.slice(0,-suffix.length);
  return result;
 }
 if(name!=='delegation:profile_routes')return parameters;
 const result=structuredClone(parameters),properties=result.properties;
 assert.deepEqual(properties.action.anyOf[1],{const:'models'});assert.equal(properties.action.anyOf.length,2);
 properties.action=properties.action.anyOf[0];
 assert.deepEqual(properties.profile.anyOf.at(-1),{const:'custom'});properties.profile.anyOf.pop();
 const suffix='\ncustom: Exceptional per-spawn catalog model/effort with an existing base profile’s unchanged permissions. Discover supported selections with action=models.';
 assert.ok(properties.profile.description.endsWith(suffix));properties.profile.description=properties.profile.description.slice(0,-suffix.length);
 assert.deepEqual(properties.custom.required,['baseProfile','provider','model','reasoning_effort']);assert.equal(properties.custom.additionalProperties,false);
 assert.equal(properties.modelQuery.additionalProperties,false);
 delete properties.custom;delete properties.modelQuery;
 return result;
}
test('pi-schema builders preserve historical schemas and parsing, with explicit additive Custom delegation',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'bob-schema-parity-')),state=new State(dir),runtime=await openRuntime(state);
 try{
  const chat=await runtime.harness.createConversation({ownership:{kind:'ownerless'}},ctx);
  const current:Record<string,any>=Object.fromEntries((await chat.agent(ctx)).tools.map(tool=>[tool.name,tool.parameters]));
  const maintenance=createResources(()=>chat.id,undefined,{describe:()=>'',request:()=>{throw Error('Parity test must never execute maintenance');}});
  current.self_update=maintenance.tools!.find(tool=>tool.name==='self_update')!.parameters;
  for(const mode of ['default','model_map','profile_routes'] as const)current['delegation:'+mode]=delegationSchema({...DEFAULT_DELEGATION,mode,modelMap:{options:[{name:'fast',description:'Fast',provider:'openai',model:'fixture',reasoning_effort:'high',service_tier:'normal'}],default:'fast'},profileRoutes:{profiles:[{name:'researcher',description:'Read-only research'},{name:'reviewer',description:'Independent review'}],default:'researcher'}});
  // Native phone control is an explicit additive feature, not historical builder drift.
  // Keep the captured baseline immutable; its new strict action contract has dedicated tests.
  assert.ok(current.phone);assert.equal(current.phone.additionalProperties,false);
  assert.deepEqual(current.phone.required,['action']);assert.equal(current.phone.properties.action.anyOf.length,20);
  delete current.phone;
  // Saved Agents add stable tool schemas; the on-demand catalogue never
  // places profile IDs or text into its schema or into dispatch enumeration.
  assert.deepEqual(current.agent_catalogue,{type:'object',properties:{},additionalProperties:false});
  assert.deepEqual(current.agent_dispatch,{type:'object',properties:{profileId:{type:'string',format:'uuid'},message:{type:'string',minLength:1,maxLength:20000}},required:['profileId','message'],additionalProperties:false});
  assert.equal(current.agent_profile?.type,'object');
  assert.equal(current.agent_profile?.additionalProperties,false);
  assert.deepEqual(current.agent_profile?.required,['action']);
  delete current.agent_catalogue;delete current.agent_dispatch;delete current.agent_profile;
  // Managed external AGY is additive, not a modification to historical native tools.
  assert.deepEqual(current.managed_agy,{type:'object',properties:{prompt:{type:'string',minLength:1,maxLength:12000},role:{anyOf:[{const:'worker'},{const:'reviewer'}]},previousRun:{type:'string'}},required:['prompt'],additionalProperties:false});
  delete current.managed_agy;
  // Direct agent-to-agent mailbox tools are additive, not a modification to historical native tools.
  assert.deepEqual(current.list_agents,{type:'object',properties:{},additionalProperties:false});
  assert.deepEqual(current.send_agent_message,{type:'object',properties:{recipientAgentIds:{type:'array',items:{type:'string',minLength:1,maxLength:128},minItems:1,maxItems:8},text:{type:'string',minLength:1,maxLength:20000},replyToMessageId:{type:'string',minLength:1,maxLength:128},expectsReply:{type:'boolean'}},required:['recipientAgentIds','text'],additionalProperties:false});
  delete current.list_agents;delete current.send_agent_message;
  assert.deepEqual(Object.keys(current).sort(),Object.keys(baseline).sort());
  let comparisons=0;
  for(const [name,before] of Object.entries<any>(baseline)){
   const after=current[name];assert.deepEqual(canonical(historicalSchema(name,after)),canonical(before),`${name}: schema changed`);
   const seed=sample(before),cases:any[]=[{},seed,{...seed,unexpected:true},JSON.parse('{"__proto__":{"polluted":true}}')];
   for(const [key,property] of Object.entries<any>(before.properties??{})){
    const absent={...seed};delete absent[key];cases.push(absent);
    for(const value of [sample(property),null,'42',42,true,[],{},'invalid-value'])cases.push({...seed,[key]:value});
    if(property.minimum!==undefined)cases.push({...seed,[key]:property.minimum-1});
    if(property.maximum!==undefined)cases.push({...seed,[key]:property.maximum+1});
    if(property.maxLength!==undefined)cases.push({...seed,[key]:'a'.repeat(property.maxLength+1)});
   }
   for(const args of cases){const original=structuredClone(args);assert.deepEqual(outcome(after,args),outcome(before,args),`${name}: input contract drift`);assert.deepEqual(args,original,`${name}: validation mutated input`);comparisons++;}
  }
  assert.ok(comparisons>1000);assert.equal(({} as any).polluted,undefined);
 }finally{await runtime.close();state.close();rmSync(dir,{recursive:true,force:true});}
});
