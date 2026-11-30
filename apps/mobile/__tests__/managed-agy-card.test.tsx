import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {ManagedAgyControls,type ManagedAgyRun} from '../components/managed-agy-card';
jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
const run:ManagedAgyRun={id:'run-1',role:'worker',cwd:'/synthetic/workspace',prompt:'Synthetic task',status:'running',output:'partial output',progress:'Waiting for permission',expiresAt:Date.now()+900000,canRespond:true,approval:{id:'approval-1',kind:'permission',details:'<script>untrusted</script>',status:'pending',expiresAt:Date.now()+180000,options:[{optionId:'opaque-allow',name:'Allow exact edit',kind:'allow_once'},{optionId:'opaque-deny',name:'Deny exact edit',kind:'reject_once'},{optionId:'opaque-always',name:'Allow all',kind:'allow_always'}]}};
test('arrival never approves; exact offered one-time option is sent once, broad permissions disabled',async()=>{
 let tree!:Renderer.ReactTestRenderer,release!:(value:unknown)=>void;const respond=jest.fn(()=>new Promise(resolve=>{release=resolve;}));
 await act(async()=>{tree=Renderer.create(<ManagedAgyControls run={run} respond={respond}/>);});expect(respond).not.toHaveBeenCalled();
 expect(tree.root.findByProps({accessibilityLabel:'Allow all (allow_always)'}).props.disabled).toBe(true);
 const press=tree.root.findByProps({accessibilityLabel:'Allow exact edit (allow_once)'}).props.onPress;act(()=>{press();press();});expect(respond).toHaveBeenCalledTimes(1);
 expect(respond).toHaveBeenCalledWith({runId:'run-1',approvalId:'approval-1',action:'choose',optionId:'opaque-allow'});
 await act(async()=>release({status:'selected'}));await act(async()=>tree.unmount());
});
test('wrong phone, expiry and terminal state expose no approval controls',async()=>{
 for(const value of [{...run,canRespond:false},{...run,approval:{...run.approval!,expiresAt:Date.now()-1}},{...run,status:'interrupted'}]){
  let tree!:Renderer.ReactTestRenderer;const respond=jest.fn(async()=>({}));await act(async()=>{tree=Renderer.create(<ManagedAgyControls run={value} respond={respond}/>);});
  expect(tree.root.findAllByProps({accessibilityLabel:'Allow exact edit (allow_once)'})).toHaveLength(0);expect(respond).not.toHaveBeenCalled();await act(async()=>tree.unmount());
 }
});
test('failed decision does not retry on remount; cancel has an independent exact run identity',async()=>{
 let tree!:Renderer.ReactTestRenderer;const respond=jest.fn(async()=>{throw Error('offline');});
 await act(async()=>{tree=Renderer.create(<ManagedAgyControls run={run} respond={respond}/>);});await act(async()=>tree.root.findByProps({accessibilityLabel:'Deny exact edit (reject_once)'}).props.onPress());expect(respond).toHaveBeenCalledTimes(1);
 await act(async()=>tree.update(<ManagedAgyControls run={{...run}} respond={respond}/>));expect(respond).toHaveBeenCalledTimes(1);
 await act(async()=>tree.root.findByProps({accessibilityLabel:'Cancel external AGY run'}).props.onPress());expect(respond).toHaveBeenLastCalledWith({runId:'run-1',action:'cancel'});await act(async()=>tree.unmount());
});

test('historical states render nothing, with no persistent status or empty placeholder',async()=>{
 for(const status of ['completed','interrupted','cancelled','failed']){
  let tree!:Renderer.ReactTestRenderer;
  await act(async()=>{tree=Renderer.create(<ManagedAgyControls run={{...run,status}} respond={jest.fn()}/>);});
  expect(tree.toJSON()).toBeNull();await act(async()=>tree.unmount());
 }
});
test('live run without a pending permission shows only cancellation, not prompt, output or status',async()=>{
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ManagedAgyControls run={{...run,approval:undefined}} respond={jest.fn()}/>);});
 const text=JSON.stringify(tree.toJSON());
 for(const hidden of [run.prompt,run.output,run.progress,run.cwd,run.id,'External AGY','managed-agy-card'])expect(text).not.toContain(hidden);
 expect(tree.root.findByProps({accessibilityLabel:'Cancel external AGY run'})).toBeDefined();
 await act(async()=>tree.update(<ManagedAgyControls run={{...run,approval:undefined,canRespond:false}} respond={jest.fn()}/>));
 expect(tree.toJSON()).toBeNull();await act(async()=>tree.unmount());
});
test('pending escalation retains untrusted details and reviewer disclosure; live expiry removes choices',async()=>{
 jest.useFakeTimers();let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<ManagedAgyControls run={{...run,role:'reviewer',approval:{...run.approval!,expiresAt:Date.now()+500}}} respond={jest.fn()}/>);});
  expect(JSON.stringify(tree.toJSON())).toContain('<script>untrusted</script>');
  expect(JSON.stringify(tree.toJSON())).toContain('not enforced read-only');
  expect(JSON.stringify(tree.toJSON())).not.toContain(run.prompt);
  await act(async()=>jest.advanceTimersByTime(1000));
  expect(tree.root.findAllByProps({accessibilityLabel:'Allow exact edit (allow_once)'})).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).not.toContain('<script>untrusted</script>');
  expect(tree.root.findByProps({accessibilityLabel:'Cancel external AGY run'})).toBeDefined();
 }finally{if(tree)await act(async()=>tree.unmount());jest.useRealTimers();}
});

test('Bob-reviewing state does not flash owner prompt; escalation shows reason; settled decision blocks stale press',async()=>{
 let tree!:Renderer.ReactTestRenderer;const respond=jest.fn(async()=>({status:'selected'}));
 try{
  const bobReviewing:ManagedAgyRun={...run,approval:{...run.approval!,review:{status:'bob'}}};
  await act(async()=>{tree=Renderer.create(<ManagedAgyControls run={bobReviewing} respond={respond}/>);});
  expect(tree.root.findAllByProps({accessibilityLabel:'Allow exact edit (allow_once)'})).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).not.toContain('<script>untrusted</script>');
  expect(tree.root.findByProps({accessibilityLabel:'Cancel external AGY run'})).toBeDefined();
  // Non-source phone while Bob reviews renders nothing.
  await act(async()=>{tree.update(<ManagedAgyControls run={{...bobReviewing,canRespond:false}} respond={respond}/>);});
  expect(tree.toJSON()).toBeNull();
  // Escalated to owner: actionable buttons, reason, and unsandboxed disclosure appear.
  const escalated:ManagedAgyRun={...run,approval:{...run.approval!,review:{status:'owner',reason:'Automatic Bob review limit reached (6/6 reviews for this run); source-phone owner decision required'}}};
  await act(async()=>{tree.update(<ManagedAgyControls run={escalated} respond={respond}/>);});
  const stalePress=tree.root.findByProps({accessibilityLabel:'Allow exact edit (allow_once)'}).props.onPress;
  expect(JSON.stringify(tree.toJSON())).toContain('Automatic Bob review limit reached');
  expect(JSON.stringify(tree.toJSON())).toContain('External unsandboxed ');
  // Once Bob or owner settles the approval, stale button handlers must not submit another action.
  const decided:ManagedAgyRun={...run,approval:{...run.approval!,status:'selected',review:{status:'decided',reason:'Approved'},decision:{actor:'bob',optionId:'opaque-allow',reason:'Approved',at:Date.now()}}};
  await act(async()=>{tree.update(<ManagedAgyControls run={decided} respond={respond}/>);});
  expect(tree.root.findAllByProps({accessibilityLabel:'Allow exact edit (allow_once)'})).toHaveLength(0);
  await act(async()=>{stalePress();});
  expect(respond).not.toHaveBeenCalled();
 }finally{if(tree)await act(async()=>tree.unmount());}
});
