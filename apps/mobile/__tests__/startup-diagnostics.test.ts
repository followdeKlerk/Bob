import {NativeModules} from 'react-native';
import {StartupTrace,flushStartupDiagnostics,startupTrace} from '../startup-diagnostics';

test('distinct waits, unfinished phases, errors and visit retirement use monotonic relative times only',()=>{
 let now=100;const trace=new StartupTrace(()=>now),a=trace.open('conversation');
 const pending=a.begin('pending-read');now+=9800;expect(trace.report()[0].phases[0]).toEqual({phase:'pending-read',startMs:0,outcome:'pending'});expect(trace.report()[0].elapsedMs).toBe(9800);
 pending();const credential=a.begin('credential');now+=500;credential('error');
 const history=a.begin('history-request');now+=25;a.close();const b=trace.open('conversation');const next=b.begin('history-request');now+=50;history();next();
 const [old,current]=trace.report();expect(old.phases[0].endMs).toBe(9800);expect(old.phases[1]).toMatchObject({startMs:9800,endMs:10300,outcome:'error'});expect(old.phases[2].outcome).toBe('cancelled');expect(current.phases[0]).toMatchObject({startMs:0,endMs:50,outcome:'ok'});expect(current.visit).not.toBe(old.visit);
});
test('ring and phase names are bounded and no arbitrary metadata or late old completion is exported',()=>{
 let now=0;const trace=new StartupTrace(()=>now);for(let i=0;i<100;i++){const visit=trace.open('conversation');visit.mark('draft-read');visit.mark('draft-read');visit.mark('https://private.invalid/Bearer secret' as any);now++;visit.close();}
 const report=trace.report();expect(report).toHaveLength(6);expect(report.every(v=>v.phases.length===1)).toBe(true);expect(JSON.stringify(report)).not.toMatch(/private|Bearer|https|endpoint|password|scope/);
});
test('copy flush is explicit, bounded and a native storage failure does not change admission',async()=>{
 NativeModules.BobPlatform={recordStartupTrace:jest.fn(async()=>{throw Error('private error');})};
 const visit=startupTrace.open('conversation');visit.mark('draft-read');await expect(flushStartupDiagnostics()).resolves.toBeUndefined();
 const payload=NativeModules.BobPlatform.recordStartupTrace.mock.calls[0][0];expect(JSON.parse(payload).length).toBeLessThanOrEqual(6);expect(payload).not.toContain('private error');visit.close();await flushStartupDiagnostics();
});
