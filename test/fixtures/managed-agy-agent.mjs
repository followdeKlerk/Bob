// Synthetic ACP fixture. No credentials, real provider, or installed AGY involved.
import readline from 'node:readline';
import {appendFileSync,writeFileSync} from 'node:fs';
writeFileSync('agent.pid',String(process.pid));
const send=m=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...m})+'\n');
const result=(id,result)=>send({id,result});
const variant=process.argv[2]??'normal';
const update=text=>({jsonrpc:'2.0',method:'session/update',params:{sessionId:session,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text}}}});
let session='synthetic-session',model='gemini-4-neon',effort='high',mode='default',prompt;
const config=()=>({configOptions:[{id:'model',currentValue:model,options:[{value:'gemini-4-neon'},{value:'claude-opus-5-5'}]},{id:'thought_level',currentValue:effort,options:[{value:'low'},{value:'medium'},{value:'high'}]},{id:'mode',currentValue:mode,options:[{value:'default'}]}]});
readline.createInterface({input:process.stdin}).on('line',line=>{
 const m=JSON.parse(line);appendFileSync('wire.jsonl',JSON.stringify(m)+'\n');
 if(!m.method){if(prompt&&m.id==='2'){if(m.result?.outcome?.optionId==='allow')writeFileSync('approved.txt','synthetic');send({method:'session/update',params:{sessionId:session,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:m.result?.outcome?.optionId==='allow'?'approved':'denied'}}}});if(variant==='missing-outcome')send({id:prompt.id});
   else if(variant==='both-outcomes')send({id:prompt.id,result:{stopReason:'end_turn'},error:{code:-1,message:'synthetic error'}});
   else if(variant==='null-result')result(prompt.id,null);
   else if(variant==='unknown-stop')result(prompt.id,{stopReason:'made-up-success'});
   else if(variant==='missing-stop')result(prompt.id,{});
   else if(variant==='rpc-error')send({id:prompt.id,error:{code:-1,message:'synthetic error'}});
   else if(variant==='history')process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:prompt.id,result:{stopReason:'end_turn'}})+'\n'+JSON.stringify(update('post-result-history'))+'\n');
   else result(prompt.id,{stopReason:'end_turn'});prompt=undefined;}return;}
 switch(m.method){
  case 'initialize':result(m.id,{protocolVersion:variant==='unsupported-protocol'?2:1,agentInfo:{name:'synthetic',version:variant.startsWith('version:')?variant.slice(8):'1.5.18'},agentCapabilities:{sessionCapabilities:{resume:{}}}});break;
  case 'session/new':case 'session/resume':result(m.id,{sessionId:session,modes:{currentModeId:mode},...config()});if(variant==='history')setTimeout(()=>send(update('delayed-setup-history')),10);break;
  case 'session/set_config_option':if(m.params.configId==='model')model=m.params.value;if(m.params.configId==='thought_level')effort=m.params.value;if(m.params.configId==='mode'){mode=m.params.value;if(variant==='config-model-reset')model='gemini-4-neon';if(variant==='config-effort-reset')effort='high';}
   if(variant==='config-notification-reset'&&m.params.configId==='mode'){
    const selected=config();model='gemini-4-neon';process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result:selected})+'\n'+JSON.stringify({jsonrpc:'2.0',method:'session/update',params:{sessionId:session,update:{sessionUpdate:'config_option_update',...config()}}})+'\n');break;
   }
   if(variant==='history'){send(update('setup-history'));setTimeout(()=>result(m.id,config()),25);}else result(m.id,config());break;
  case 'session/prompt':prompt=m;send({method:'session/update',params:{sessionId:session,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'synthetic-'}}}});
   if(m.params.prompt[0].text==='exit'){process.exit(1);return;}
   if(m.params.prompt[0].text==='flood'){send({method:'session/update',params:{sessionId:session,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'x'.repeat(33000)}}}});return;}
   send({id:'2',method:'session/request_permission',params:{sessionId:session,toolCall:{kind:'edit',title:'Write synthetic approved.txt',rawInput:{Path:'approved.txt',Content:'synthetic'}},options:[{optionId:'allow',name:'Allow exact edit',kind:'allow_once'},{optionId:'deny',name:'Deny exact edit',kind:'reject_once'},{optionId:'always',name:'Allow all',kind:'allow_always'}]}});break;
  case 'session/cancel':if(prompt){result(prompt.id,{stopReason:'cancelled'});prompt=undefined;}break;
  default:send({id:m.id,error:{code:-32601,message:'Unsupported fixture method'}});
 }
});
