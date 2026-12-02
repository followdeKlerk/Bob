import {cacheGeneration} from '../download-cache';
jest.mock('../download-cache',()=>({cacheGeneration:jest.fn(()=>0)}));
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {AppState} from 'react-native';
import {useStoredHistory,mergeLatestHistory} from '../stored-history';
import {readHistoryCache,writeHistoryCache} from '../history-cache';
jest.mock('../../../src/contracts',()=>jest.requireActual('../../../packages/core/src/contracts'));
jest.mock('../history-cache',()=>({readHistoryCache:jest.fn(),writeHistoryCache:jest.fn().mockResolvedValue(undefined)}));
const backend='11111111-1111-4111-8111-111111111111';
const page=(chat=781,ids=[2,3],next:string|undefined=undefined)=>({backendId:backend,conversationId:chat,coverage:'stored-entries' as const,items:ids.map(id=>({id,kind:'bob.user',data:{text:`Message ${id}`}})),next});
let history!:ReturnType<typeof useStoredHistory>;
function Harness({chat=781,request,refreshOnForeground=true}:{chat?:number;request:(path:string)=>Promise<unknown>;refreshOnForeground?:boolean}){history=useStoredHistory(backend,chat,request,{refreshOnForeground});return null;}
beforeEach(()=>{jest.clearAllMocks();(cacheGeneration as jest.Mock).mockReturnValue(0);(readHistoryCache as jest.Mock).mockResolvedValue(undefined);});
test('a held optional cache cannot postpone fresh history or overwrite its page and cursor',async()=>{
 let releaseCache!:(value:string)=>void;
 (readHistoryCache as jest.Mock).mockImplementation(()=>new Promise(resolve=>{releaseCache=resolve;}));
 const request=jest.fn().mockResolvedValue(page(781,[30,31],'fresh-cursor'));let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<Harness request={request}/>);});
  expect(request).toHaveBeenCalledTimes(1);expect(history.ready).toBe(true);
  expect(history.page?.items.map(item=>item.id)).toEqual([30,31]);
  await act(async()=>releaseCache(JSON.stringify(page(781,[1,2],'stale-cursor'))));
  expect(history.page?.items.map(item=>item.id)).toEqual([30,31]);expect(history.page?.next).toBe('fresh-cursor');
 }finally{await act(async()=>tree?.unmount());}
});
test('late optional recovery cannot cross scope or cache-clear generation, including an empty fresh page',async()=>{
 const held=new Map<string,(value:string)=>void>();
 (readHistoryCache as jest.Mock).mockImplementation((key:string)=>new Promise(resolve=>held.set(key,resolve)));
 const network=new Map<number,(value:unknown)=>void>();
 const request=jest.fn().mockImplementation((path:string)=>path.includes('/781/')?Promise.resolve(page(781,[],'fresh-empty')):new Promise(resolve=>network.set(Number(path.split('/')[1]),resolve)));let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<Harness request={request}/>);});
  await act(async()=>held.get(`history-pages:${backend}:781`)!(JSON.stringify(page(781,[1],'old'))));
  expect(history.page?.items).toEqual([]);expect(history.page?.next).toBe('fresh-empty');
  await act(async()=>tree.update(<Harness chat={782} request={request}/>));
  (cacheGeneration as jest.Mock).mockReturnValue(1);
  await act(async()=>held.get(`history-pages:${backend}:782`)!(JSON.stringify(page(782,[20]))));
  expect(history.page).toBeUndefined();
  await act(async()=>tree.update(<Harness chat={783} request={request}/>));
  await act(async()=>tree.update(<Harness chat={784} request={request}/>));
  await act(async()=>held.get(`history-pages:${backend}:783`)!(JSON.stringify(page(783,[21]))));
  expect(history.page).toBeUndefined();
 }finally{await act(async()=>{tree?.unmount();for(const [id,resolve] of network)resolve(page(id));});}
});
test('opening a conversation automatically restores authoritative history even when the cache read fails',async()=>{
 (readHistoryCache as jest.Mock).mockRejectedValue(Error('Oversized cache row'));
 const request=jest.fn().mockResolvedValue(page());let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Harness request={request}/>);});
 expect(request).toHaveBeenCalledWith('chats/781/history',expect.anything());expect(history.page?.items.map(item=>item.id)).toEqual([2,3]);expect(history.ready).toBe(true);expect(history.error).toBeUndefined();
 await act(async()=>tree.unmount());
});
test('cached messages remain visible while a fresh page loads, then merge with new messages',async()=>{
 (readHistoryCache as jest.Mock).mockResolvedValue(JSON.stringify(page(781,[1,2],'older')));
 let resolve!:(value:unknown)=>void;const request=jest.fn(()=>new Promise<unknown>(done=>{resolve=done;}));let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Harness request={request}/>);});
 expect(history.page?.items.map(item=>item.id)).toEqual([1,2]);expect(history.loading).toBe(true);
 await act(async()=>resolve(page(781,[2,3],'new-page-cursor')));
 expect(history.page?.items.map(item=>item.id)).toEqual([1,2,3]);expect(history.page?.next).toBe('older');expect(writeHistoryCache).toHaveBeenCalled();
 await act(async()=>tree.unmount());
});
test('old conversation responses cannot overwrite a newly selected conversation',async()=>{
 let finishOld!:(value:unknown)=>void;const request=jest.fn((path:string)=>path==='chats/781/history'?new Promise<unknown>(resolve=>{finishOld=resolve;}):Promise.resolve(page(782,[20,21])));let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Harness request={request}/>);});
 await act(async()=>tree.update(<Harness chat={782} request={request}/>));
 await act(async()=>finishOld(page(781,[2,3])));
 expect(history.page?.conversationId).toBe(782);expect(history.page?.items.map(item=>item.id)).toEqual([20,21]);
 await act(async()=>tree.unmount());
});
test('network failure exposes a retry state without clearing cached messages',async()=>{
 (readHistoryCache as jest.Mock).mockResolvedValue(JSON.stringify(page()));
 const request=jest.fn().mockRejectedValueOnce(Error('Backend offline')).mockResolvedValue(page(781,[2,3,4]));let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Harness request={request}/>);});
 expect(history.page?.items).toHaveLength(2);expect(history.error).toBe('Backend offline');expect(history.loading).toBe(false);
 await act(async()=>history.refresh());expect(history.error).toBeUndefined();expect(history.page?.items).toHaveLength(3);
 await act(async()=>tree.unmount());
});
test('loading earlier messages uses the stored cursor and retains newer messages',async()=>{
 const request=jest.fn().mockResolvedValueOnce(page(781,[3,4],'older cursor')).mockResolvedValueOnce(page(781,[1,2]));let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Harness request={request}/>);});await act(async()=>history.load());
 expect(request).toHaveBeenLastCalledWith('chats/781/history?cursor=older%20cursor',expect.anything());expect(history.page?.items.map(item=>item.id)).toEqual([1,2,3,4]);
 await act(async()=>tree.unmount());
});
test('refresh does not skip an unseen middle range when more than one page arrived while offline',()=>{
 const result=mergeLatestHistory(page(781,[1,2],'very old'),page(781,[200,201],'middle-range'));
 expect(result.items.map(item=>item.id)).toEqual([200,201]);expect(result.next).toBe('middle-range');
});

test('an unchanged resume refresh preserves the page and immutable message objects',async()=>{
 const first=page(781,[1,2,3],'older');expect(mergeLatestHistory(first,JSON.parse(JSON.stringify(first)))).toBe(first);
 const request=jest.fn(async()=>JSON.parse(JSON.stringify(first)));let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(<Harness request={request}/>);});
 const original=history.page;await act(async()=>history.refresh());expect(request).toHaveBeenCalledTimes(2);expect(history.page).toBe(original);expect(history.page?.items[0]).toBe(original?.items[0]);await act(async()=>tree.unmount());
});
test('a refresh appends genuinely new messages without replacing the existing cells',()=>{
 const original=page(781,[1,2,3],'older'),result=mergeLatestHistory(original,page(781,[2,3,4],'new-cursor'));
 expect(result.items.map(item=>item.id)).toEqual([1,2,3,4]);expect(result.items[0]).toBe(original.items[0]);expect(result.items[1]).toBe(original.items[1]);expect(result.items[2]).toBe(original.items[2]);expect(result.next).toBe('older');
});

test('a foreground history failure retries automatically without clearing the cached conversation or blinking its error',async()=>{
 jest.useFakeTimers();const random=jest.spyOn(Math,'random').mockReturnValue(0.5);
 (readHistoryCache as jest.Mock).mockResolvedValue(JSON.stringify(page()));let complete!:(value:unknown)=>void;
 const request=jest.fn().mockRejectedValueOnce(Error('Backend offline')).mockImplementation(()=>new Promise(resolve=>{complete=resolve;}));let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<Harness request={request}/>);});const cached=history.page;
  expect(history.error).toBe('Backend offline');await act(async()=>jest.advanceTimersByTime(1000));
  expect(request).toHaveBeenCalledTimes(2);expect(history.page).toBe(cached);expect(history.loading).toBe(true);expect(history.error).toBe('Backend offline');
  await act(async()=>complete(page(781,[2,3,4])));expect(history.error).toBeUndefined();expect(history.page?.items.map(item=>item.id)).toEqual([2,3,4]);
 }finally{await act(async()=>tree?.unmount());random.mockRestore();jest.useRealTimers();}
});
test('authorization failure does not create an endless history retry loop',async()=>{
 jest.useFakeTimers();const request=jest.fn().mockRejectedValue(Object.assign(Error('Pair again'),{httpStatus:401}));let tree!:Renderer.ReactTestRenderer;
 try{await act(async()=>{tree=Renderer.create(<Harness request={request}/>);});await act(async()=>jest.advanceTimersByTime(60000));expect(request).toHaveBeenCalledTimes(1);expect(history.error).toBe('Pair again');}
 finally{await act(async()=>tree?.unmount());jest.useRealTimers();}
});
test('changing conversations cancels an old pending history retry',async()=>{
 jest.useFakeTimers();const request=jest.fn(async(path:string)=>{if(path.includes('/781/'))throw Error('Offline');return page(782,[20]);});let tree!:Renderer.ReactTestRenderer;
 try{await act(async()=>{tree=Renderer.create(<Harness request={request}/>);});await act(async()=>tree.update(<Harness chat={782} request={request}/>));await act(async()=>jest.advanceTimersByTime(30000));expect(request).toHaveBeenCalledTimes(2);expect(history.page?.conversationId).toBe(782);}
 finally{await act(async()=>tree?.unmount());jest.useRealTimers();}
});
test('history refresh and reconnection cannot bypass a server Retry-After instruction',async()=>{
 jest.useFakeTimers();const request=jest.fn().mockRejectedValueOnce(Object.assign(Error('Rate limited'),{httpStatus:429,retryAfterMs:60000})).mockResolvedValue(page());let tree!:Renderer.ReactTestRenderer;
 try{await act(async()=>{tree=Renderer.create(<Harness request={request}/>);});await act(async()=>history.refresh());expect(request).toHaveBeenCalledTimes(1);await act(async()=>jest.advanceTimersByTime(59999));expect(request).toHaveBeenCalledTimes(1);await act(async()=>jest.advanceTimersByTime(1));expect(request).toHaveBeenCalledTimes(2);expect(history.error).toBeUndefined();}
 finally{await act(async()=>tree?.unmount());jest.useRealTimers();}
});

test('fresh receipt presentation replaces cached queued rows without changing IDs or other message objects',()=>{
 const queued={id:2,kind:'bob.memory-status',data:{phase:'save-queued',receiptKey:'input:2'}};
 const original={...page(781,[1,3],'older'),items:[page(781,[1]).items[0],queued,page(781,[3]).items[0]]};
 const completed={...queued,data:{...queued.data,phase:'save-completed'}};
 const result=mergeLatestHistory(original,{...original,items:[completed,JSON.parse(JSON.stringify(original.items[2]))]});
 expect(result.items.map(entry=>entry.id)).toEqual([1,2,3]);
 expect(result.items[0]).toBe(original.items[0]);expect(result.items[2]).toBe(original.items[2]);
 expect(result.items[1]).toBe(completed);expect(result.next).toBe('older');
 expect(mergeLatestHistory(result,JSON.parse(JSON.stringify(result)))).toBe(result);
 const retry={...completed,data:{...completed.data,phase:'save-queued'}};
 expect(mergeLatestHistory(result,{...result,items:[retry]}).items[1]).toBe(retry);
});

test('opening with a cached queued receipt persists its authoritative terminal replacement',async()=>{
 const queued={...page(),items:[{id:2,kind:'bob.memory-status',data:{phase:'save-queued',receiptKey:'input:2'}}]};
 (readHistoryCache as jest.Mock).mockResolvedValue(JSON.stringify(queued));
 const completed={...queued,items:[{...queued.items[0],data:{...queued.items[0].data,phase:'save-completed'}}]};
 let finish!:(value:unknown)=>void;const request=jest.fn(()=>new Promise(resolve=>{finish=resolve;}));let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Harness request={request}/>);});
 expect((history.page?.items[0].data as any).phase).toBe('save-queued');
 await act(async()=>finish(completed));
 expect((history.page?.items[0].data as any).phase).toBe('save-completed');
 expect(writeHistoryCache).toHaveBeenCalledWith('history-pages:'+backend+':781',expect.stringContaining('save-completed'),expect.any(Number));
 await act(async()=>tree.unmount());
});

test('reopening legacy cached image results replaces their presentation without changing IDs or other rows',async()=>{
 const legacy={id:2,kind:'pi.tool-result',model:[{role:'toolResult',toolCallId:'exact-read',content:[{type:'image',data:'A'.repeat(3170000),mimeType:'image/png'}]}]};
 const unchanged={id:3,kind:'pi.assistant',model:[{role:'assistant',content:'Keep this reply'}]};
 const old={...page(),items:[legacy,unchanged]};
 const slim={...legacy,mobilePresentation:{version:1,omittedToolImages:true,originalEntryId:2},model:[{role:'toolResult',toolCallId:'exact-read',content:[{type:'text',text:'Image omitted from phone; original retained.'}]}]};
 const fresh={...old,items:[slim,JSON.parse(JSON.stringify(unchanged))]};
 const merged=mergeLatestHistory(old as any,fresh as any);
 expect(merged.items[0]).toBe(slim);expect(merged.items[1]).toBe(unchanged);expect(mergeLatestHistory(merged,JSON.parse(JSON.stringify(fresh)))).toBe(merged);
 (readHistoryCache as jest.Mock).mockResolvedValue(JSON.stringify(old));
 const request=jest.fn().mockResolvedValue(fresh);let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Harness request={request}/>);});
 expect(history.page?.items[0]).toEqual(slim);expect(history.page?.items.map(item=>item.id)).toEqual([2,3]);
 const persisted=JSON.parse((writeHistoryCache as jest.Mock).mock.calls.at(-1)[1]);
 expect(persisted.items[0].mobilePresentation.omittedToolImages).toBe(true);expect(JSON.stringify(persisted)).not.toContain('A'.repeat(1000));
 await act(async()=>tree.unmount());
});

test('continuous native streaming skips resume history reload without remounting or disabling explicit recovery',async()=>{
 let listener!:(state:string)=>void;
 const events=jest.spyOn(AppState,'addEventListener').mockImplementation((_event,fn)=>{listener=fn as any;return{remove:jest.fn()};});
 const request=jest.fn().mockResolvedValue(page());let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<Harness request={request} refreshOnForeground={false}/>);});
  const original=history.page;
  await act(async()=>{listener('background');listener('active');});expect(request).toHaveBeenCalledTimes(1);expect(history.page).toBe(original);
  await act(async()=>history.refresh());expect(request).toHaveBeenCalledTimes(2);
  await act(async()=>tree.update(<Harness request={request} refreshOnForeground/>));expect(history.page).toBe(original);
  await act(async()=>{listener('background');listener('active');});expect(request).toHaveBeenCalledTimes(3);
 }finally{await act(async()=>tree?.unmount());events.mockRestore();}
});
test('continuous mode still recovers a failed initial history request when foregrounded',async()=>{
 let listener!:(state:string)=>void;
 const events=jest.spyOn(AppState,'addEventListener').mockImplementation((_event,fn)=>{listener=fn as any;return{remove:jest.fn()};});
 const request=jest.fn().mockRejectedValueOnce(Object.assign(Error('Unavailable'),{httpStatus:400})).mockResolvedValue(page());let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<Harness request={request} refreshOnForeground={false}/>);});
  await act(async()=>{listener('background');listener('active');});expect(request).toHaveBeenCalledTimes(2);expect(history.error).toBeUndefined();
 }finally{await act(async()=>tree?.unmount());events.mockRestore();}
});


test('unchanged history is stable and callbacks cannot cross a conversation switch',async()=>{
 const events=jest.spyOn(AppState,'addEventListener').mockReturnValue({remove:jest.fn()});
 const request=jest.fn().mockImplementation(async (path:string)=>page(Number(path.split('/')[1])));
 let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<Harness request={request}/>);});
  const previous=history;
  await act(async()=>tree.update(<Harness request={request}/>));
  expect(history===previous).toBe(true);
  await act(async()=>tree.update(<Harness chat={782} request={request}/>));
  request.mockClear();
  await act(async()=>{await previous.load();await previous.refresh();});
  expect(request).not.toHaveBeenCalled();
  await act(async()=>history.refresh());
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith('chats/782/history',expect.anything());
 }finally{if(tree)await act(async()=>tree.unmount());events.mockRestore();}
});
