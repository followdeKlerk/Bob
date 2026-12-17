import {phoneToolsReadiness,terminalFailureDiagnosis,workstationHealth} from '../connection-diagnostics';
import type {PhoneToolsState} from '../phone-tools';

describe('workstationHealth',()=>{
 test('unselected workstation never claims reachability',()=>{
  const health=workstationHealth({selected:false,hasChat:true,status:'Connected'});
  expect(health.tone).toBe('neutral');
  expect(health.badge).toBe('Saved');
  expect(health.rowDetail).toBe('Saved · select to check connection');
  expect(health.summary).not.toMatch(/connected|online|reachable/i);
 });

 test('selected workstation distinguishes paired-without-chat from live connected stream',()=>{
  const paired=workstationHealth({selected:true,hasChat:false,status:'Ready · select a conversation'});
  expect(paired.tone).toBe('neutral');
  expect(paired.badge).toBe('Paired');
  expect(paired.rowDetail).toContain('open a chat to stream');

  const connected=workstationHealth({selected:true,hasChat:true,status:'Connected'});
  expect(connected.tone).toBe('ok');
  expect(connected.badge).toBe('Connected');
  expect(connected.rowDetail).toBe('Selected · backend connected');
 });

 test('distinguishes pairing/credential rejection from offline backend and Keep connected attention',()=>{
  const auth=workstationHealth({selected:true,hasChat:true,status:'Authorization or identity rejected • pair again'});
  expect(auth.tone).toBe('warning');
  expect(auth.badge).toBe('Pair again');
  expect(auth.nextStep).toContain('bob connect');

  const offline=workstationHealth({selected:true,hasChat:true,status:'Offline • cached history'});
  expect(offline.tone).toBe('warning');
  expect(offline.badge).toBe('Offline');
  expect(offline.nextStep).toContain('Tailscale');

  const bg=workstationHealth({
   selected:true,
   hasChat:true,
   status:'Connected',
   keepConnected:{enabled:true,status:'attention',error:'Allow notifications.',batteryRestricted:true},
  });
  expect(bg.tone).toBe('warning');
  expect(bg.badge).toBe('Needs attention');
  expect(bg.nextStep).toContain('Settings → Connection');
 });
});

describe('terminalFailureDiagnosis',()=>{
 test('classifies HTTP status and native disconnect without leaking raw error text or secrets',()=>{
  const secret='super-secret-mosh-key-12345';
  const auth=terminalFailureDiagnosis(Object.assign(Error(secret),{httpStatus:401}),'bootstrap');
  expect(auth.message).toContain('pairing was rejected');
  expect(auth.message).not.toContain(secret);

  const slots=terminalFailureDiagnosis(Object.assign(Error(secret),{httpStatus:429}),'bootstrap');
  expect(slots.message).toContain('All terminal slots are in use');

  const host=terminalFailureDiagnosis(Object.assign(Error(secret),{httpStatus:503}),'bootstrap');
  expect(host.message).toContain('tmux');
  expect(host.message).not.toContain(secret);

  const offline=terminalFailureDiagnosis(Error(secret),'bootstrap',true);
  expect(offline.message).toContain('Tailscale');
  expect(offline.message).not.toContain(secret);

  const udp=terminalFailureDiagnosis(undefined,'native-disconnect');
  expect(udp.message).toBe('Terminal disconnected.');
  expect(udp.hint).toContain('60020–60027');
 });
});

describe('phoneToolsReadiness',()=>{
 const base=(patch:Partial<PhoneToolsState>={}):PhoneToolsState=>({
  enabled:false,
  busy:false,
  error:'',
  permissions:'Not checked',
  supported:true,
  toggle:jest.fn(async()=>{}),
  refresh:jest.fn(async()=>{}),
  requestPermissions:jest.fn(async()=>{}),
  ...patch,
 });

 test('reports unsupported, off, partially ready, waiting for workstation, and ready states accurately',()=>{
  expect(phoneToolsReadiness(base({supported:false})).badge).toBe('Unsupported build');
  expect(phoneToolsReadiness(base({enabled:false})).badge).toBe('Off');

  const waiting=phoneToolsReadiness(base({enabled:true,availability:'unconfirmed'}));
  expect(waiting.tone).toBe('warning');
  expect(waiting.badge).toBe('Waiting for workstation');

  const partial=phoneToolsReadiness(base({
   enabled:true,
   availability:'acknowledged',
   permissions:'2/4 permissions allowed; other tools remain available',
   permissionDetail:{calendar:false,contacts:true,camera:true},
  }));
  expect(partial.tone).toBe('warning');
  expect(partial.badge).toBe('Partially ready');
  expect(partial.summary).toContain('Calendar is not allowed');
  expect(partial.permissionItems?.find(i=>i.key==='calendar')?.granted).toBe(false);

  const ready=phoneToolsReadiness(base({
   enabled:true,
   availability:'acknowledged',
   permissions:'Calendar, contacts and camera allowed',
   permissionDetail:{calendar:true,contacts:true,camera:true},
  }));
  expect(ready.tone).toBe('ok');
  expect(ready.badge).toBe('Ready · foreground only');
  expect(ready.summary).toContain('acknowledged by the selected workstation');
 });
});
