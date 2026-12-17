jest.mock('react-native/Libraries/AppState/AppState',()=>({__esModule:true,default:{currentState:'active',addEventListener:jest.fn(()=>({remove:jest.fn()}))}}));
const mockRows=new Map<string,string>();
jest.mock('@react-native-async-storage/async-storage',()=>({
 __esModule:true,
 default:{
  getItem:jest.fn(async(key:string)=>mockRows.get(key)??null),
  setItem:jest.fn(async(key:string,value:string)=>{mockRows.set(key,value);}),
  removeItem:jest.fn(async(key:string)=>{mockRows.delete(key);}),
  getMany:jest.fn(async(keys:readonly string[])=>Object.fromEntries(keys.map(k=>[k,mockRows.get(k)??null]))),
  setMany:jest.fn(async(entries:Record<string,string>)=>{for(const [k,v] of Object.entries(entries))mockRows.set(k,v);}),
  removeMany:jest.fn(async(keys:readonly string[])=>{for(const k of keys)mockRows.delete(k);}),
  getAllKeys:jest.fn(async()=>[...mockRows.keys()]),
  clear:jest.fn(async()=>{mockRows.clear();}),
 },
}));
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {AppState} from 'react-native';
import {clearDownloadedCache} from '../download-cache';
import {writeOverviewCache} from '../sessions-cache';
import {useAgentOverview,type AgentOverviewPage,type AgentOverviewResponse,type SessionFilter} from '../use-agent-overview';
const a={backendId:'a',endpoint:'https://a.test'},b={backendId:'b',endpoint:'https://b.test'};
const page=(backendId='a',id=7,next?:string):AgentOverviewPage=>({backendId,sessions:[{conversationId:id,title:'Session '+id,status:'working',agents:[{name:'Helper',conversationId:id+1,status:'working'}]}],next});
const deferred=<T,>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done;});return {promise,resolve};};
let latest!:ReturnType<typeof useAgentOverview>,lifecycle:(state:any)=>void;
function Probe({backend=a,visible=true,request,filter}:{backend?:{backendId:string;endpoint:string;deviceId?:string};visible?:boolean;filter?:SessionFilter;request:(path:string,signal:AbortSignal)=>Promise<AgentOverviewResponse>}){latest=useAgentOverview(backend,visible,request,filter);return null;}
beforeEach(async()=>{
 mockRows.clear();
 await clearDownloadedCache('chatLists');
 jest.useFakeTimers();jest.replaceProperty(AppState,'currentState','active');
 jest.spyOn(AppState,'addEventListener').mockImplementation((_event,callback)=>{lifecycle=callback;return {remove:jest.fn()};});
});
afterEach(()=>{jest.useRealTimers();jest.restoreAllMocks();});
test('absent overview retains one empty identity through rerenders and hidden scope changes',async()=>{
 const request=jest.fn();let tree!:Renderer.ReactTestRenderer;
 try{
  await act(async()=>{tree=Renderer.create(<Probe request={request} visible={false}/>);});const empty=latest.sessions;
  await act(async()=>tree.update(<Probe request={request} visible={false}/>));expect(latest.sessions).toBe(empty);
  await act(async()=>tree.update(<Probe backend={b} request={request} visible={false}/>));expect(latest.sessions).toBe(empty);
  expect(request).not.toHaveBeenCalled();
 }finally{await act(async()=>tree?.unmount());}
});
test('metadata polling only runs while visible and foreground; hidden results cannot cross scope',async()=>{
 const old=deferred<AgentOverviewPage>(),request=jest.fn().mockReturnValueOnce(old.promise).mockResolvedValue(page('b',20));let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Probe request={request} visible={false}/>);});expect(request).not.toHaveBeenCalled();
 await act(async()=>tree.update(<Probe request={request}/>));const signal=request.mock.calls[0][1] as AbortSignal;
 await act(async()=>tree.update(<Probe backend={b} request={request}/>));expect(signal.aborted).toBe(true);expect(latest.sessions[0].conversationId).toBe(20);
 await act(async()=>old.resolve(page('a')));expect(latest.sessions[0].conversationId).toBe(20);
 await act(async()=>tree.update(<Probe backend={b} visible={false} request={request}/>));expect(latest.sessions[0].conversationId).toBe(20);
 const count=request.mock.calls.length;await act(async()=>jest.advanceTimersByTime(10000));expect(request).toHaveBeenCalledTimes(count);
 await act(async()=>tree.unmount());
});
test('cursor continuation and periodic refresh keep multiple session groups without per-row streams',async()=>{
 const request=jest.fn(async(path:string)=>path.includes('cursor=')?page('a',20):page('a',7,'older token'));
 let tree!:Renderer.ReactTestRenderer;await act(async()=>{tree=Renderer.create(<Probe request={request}/>);});
 expect(latest.sessions.map(s=>s.conversationId)).toEqual([7]);expect(latest.next).toBe('older token');
 await act(async()=>latest.loadMore());expect(latest.sessions.map(s=>s.conversationId)).toEqual([7,20]);
 expect(request.mock.calls.map(call=>call[0])).toContain('agent-overview?presentation=1&cursor=older%20token');
 await act(async()=>jest.advanceTimersByTime(8000));expect(latest.sessions.map(s=>s.conversationId)).toEqual([7,20]);
 expect(request.mock.calls.every(call=>call[0].startsWith('agent-overview'))).toBe(true);
 await act(async()=>tree.unmount());
});
test('transient refresh failure preserves retained sessions without error and recovers silently via backoff retry',async()=>{
 const request=jest.fn().mockResolvedValueOnce(page()).mockRejectedValueOnce(Error('offline')).mockResolvedValue(page('a',7));let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Probe request={request}/>);});
 await act(async()=>jest.advanceTimersByTime(8000));
 expect(latest.error).toBeUndefined();expect(latest.sessions[0].status).toBe('working');expect(latest.sessions[0].agents[0].status).toBe('working');
 await act(async()=>jest.advanceTimersByTime(2000));expect(request).toHaveBeenCalledTimes(3);expect(latest.error).toBeUndefined();expect(latest.sessions[0].status).toBe('working');
 await act(async()=>tree.unmount());
});
test('initial load performs one fast silent retry before surfacing an empty error state',async()=>{
 const request=jest.fn().mockRejectedValueOnce(Error('wake socket reset')).mockRejectedValueOnce(Error('still offline')).mockResolvedValue(page());let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Probe request={request}/>);});
 expect(latest.error).toBeUndefined();expect(latest.loading).toBe(true);
 await act(async()=>jest.advanceTimersByTime(1200));
 expect(latest.error).toBeDefined();expect(latest.loading).toBe(false);
 await act(async()=>latest.retry());expect(latest.error).toBeUndefined();expect(latest.sessions[0].conversationId).toBe(7);
 await act(async()=>tree.unmount());
});
test('backend identity mismatch and malformed rows are not accepted as session evidence',async()=>{
 for(const result of [page('other'),{...page(),sessions:[{...page().sessions[0],agents:[{name:'Bad',conversationId:-1,status:'working'}]}]}]){
  const request=jest.fn().mockResolvedValue(result);let tree!:Renderer.ReactTestRenderer;
  await act(async()=>{tree=Renderer.create(<Probe request={request}/>);});expect(latest.sessions).toEqual([]);expect(latest.error).toBeDefined();
  await act(async()=>tree.unmount());
 }
});
test('background aborts an in-flight request and foreground renews without late overwrite',async()=>{
 const pending=deferred<AgentOverviewPage>(),request=jest.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(page('a',30));let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Probe request={request}/>);});const signal=request.mock.calls[0][1] as AbortSignal;
 await act(async()=>{jest.replaceProperty(AppState,'currentState','background');lifecycle('background');});expect(signal.aborted).toBe(true);
 await act(async()=>{jest.replaceProperty(AppState,'currentState','active');lifecycle('active');});expect(latest.sessions[0].conversationId).toBe(30);
 await act(async()=>pending.resolve(page('a',7)));expect(latest.sessions[0].conversationId).toBe(30);
 await act(async()=>tree.unmount());
});

test('filter switching cancels old responses, resets pagination and scopes archived/trash evidence',async()=>{
 const pending=deferred<AgentOverviewPage>(),request=jest.fn().mockResolvedValueOnce(page('a',7,'older')).mockReturnValueOnce(pending.promise).mockResolvedValue({...page('a',20),sessions:[{...page('a',20).sessions[0],trashed:true}]});let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Probe request={request} filter="all"/>);});expect(request.mock.calls[0][0]).toBe('agent-overview?presentation=1&filter=all');
 await act(async()=>tree.update(<Probe request={request} filter="archived"/>));expect(latest.sessions).toEqual([]);const signal=request.mock.calls[1][1];
 await act(async()=>tree.update(<Probe request={request} filter="trash"/>));expect(signal.aborted).toBe(true);expect(request.mock.calls[2][0]).toBe('agent-overview?presentation=1&filter=trash');expect(latest.sessions[0].trashed).toBe(true);
 await act(async()=>pending.resolve(page('a',7)));expect(latest.sessions[0].conversationId).toBe(20);
 await act(async()=>tree.unmount());
});

test('reopening Sessions paints retained rows before the network returns, independently of cache storage',async()=>{
 const delayed=deferred<AgentOverviewPage>(),request=jest.fn().mockResolvedValueOnce(page()).mockReturnValueOnce(delayed.promise);let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Probe request={request}/>);});
 const rows=latest.sessions;
 await act(async()=>tree.update(<Probe request={request} visible={false}/>));expect(latest.sessions).toBe(rows);
 await act(async()=>tree.update(<Probe request={request}/>));expect(latest.sessions).toBe(rows);expect(latest.loading).toBe(true);
 await act(async()=>delayed.resolve(page('a',30)));expect(latest.sessions[0].conversationId).toBe(30);
 await act(async()=>tree.unmount());
});

test('presentation is optional on old servers and malformed optional data does not lose sessions',async()=>{
 const rich=page();rich.sessions[0].presentation={agentName:'Reviewer',wisp:{variant:'orbit',palette:'rose'},updatedAt:123,preview:'Last message'};
 const invalid=page('a',20);(invalid.sessions[0] as any).presentation={agentName:'Broken',wisp:{variant:'future',palette:'rose'}};
 const request=jest.fn().mockResolvedValueOnce(rich).mockResolvedValueOnce(invalid).mockResolvedValue(page());let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Probe request={request}/>);});expect(request.mock.calls[0][0]).toBe('agent-overview?presentation=1');expect(latest.sessions[0].presentation).toEqual(rich.sessions[0].presentation);
 await act(async()=>latest.retry());expect(latest.sessions[0].conversationId).toBe(20);expect(latest.sessions[0].presentation).toBeUndefined();
 await act(async()=>latest.retry());expect(latest.sessions[0].presentation).toBeUndefined();expect(latest.error).toBeUndefined();await act(async()=>tree.unmount());
});

test('cold cache shows saved sessions before unresolved fetch, sanitizes stale live status, and reconciles unchanged/changed/removed rows',async()=>{
 const VALID_PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
 await writeOverviewCache({backendId:'a',endpoint:'https://a.test',filter:'all'},{
  sessions:[
   {conversationId:10,title:'Keep me',status:'idle',agents:[],presentation:{agentName:'Bob',builtin:true,wisp:{variant:'classic',palette:'sage'},photo:VALID_PNG}},
   {conversationId:20,title:'Was working',status:'working',agents:[{name:'Sub',conversationId:21,status:'working'}]},
   {conversationId:30,title:'Will be deleted',status:'idle',agents:[]},
  ],
 });
 const pending=deferred<AgentOverviewResponse>();
 const request=jest.fn().mockReturnValueOnce(pending.promise);
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Probe request={request} filter="all"/>);});
 // Immediately painted from cache before network resolves
 expect(latest.loading).toBe(false);
 expect(latest.hydrating).toBe(false);
 expect(latest.sessions.map(s=>s.conversationId)).toEqual([10,20,30]);
 expect(latest.sessions[0].presentation?.photo).toBe(VALID_PNG);
 // Stale working status is sanitized to unknown
 expect(latest.sessions[1].status).toBe('unknown');
 expect(latest.sessions[1].agents[0].status).toBe('unknown');

 // Network resolves with reordered/updated/new/deleted rows
 await act(async()=>pending.resolve({
  backendId:'a',
  sessions:[
   {conversationId:40,title:'Brand new',status:'idle',agents:[]},
   {conversationId:10,title:'Keep me',status:'unknown',agents:[],presentation:{agentName:'Bob',builtin:true,wisp:{variant:'classic',palette:'sage'},photo:VALID_PNG}},
   {conversationId:20,title:'Now idle',status:'idle',agents:[]},
  ],
 }));
 expect(latest.sessions.map(s=>s.conversationId)).toEqual([40,10,20]);
 expect(latest.sessions[2].title).toBe('Now idle');
 const unchangedRef=latest.sessions[0];
 // Next poll with unchanged row 40 retains exact object identity
 request.mockResolvedValueOnce({
  backendId:'a',
  sessions:[
   {conversationId:40,title:'Brand new',status:'idle',agents:[]},
   {conversationId:10,title:'Keep me edited',status:'idle',agents:[]},
  ],
 });
 await act(async()=>jest.advanceTimersByTime(8000));
 expect(latest.sessions[0]).toBe(unchangedRef);
 expect(latest.sessions[1].title).toBe('Keep me edited');
 await act(async()=>tree.unmount());
});

test('offline cold reopen retains cached sessions and cached empty filter without error banner',async()=>{
 await writeOverviewCache({backendId:'a',endpoint:'https://a.test',filter:'all'},{
  sessions:[{conversationId:7,title:'Saved offline',status:'idle',agents:[]}],
 });
 await writeOverviewCache({backendId:'a',endpoint:'https://a.test',filter:'trash'},{
  sessions:[],
 });
 const request=jest.fn().mockRejectedValue(Error('Network request failed'));
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Probe request={request} filter="all"/>);});
 expect(latest.sessions.map(s=>s.conversationId)).toEqual([7]);
 expect(latest.loading).toBe(false);
 expect(latest.error).toBeUndefined();

 // Switch to cached empty trash while offline
 await act(async()=>tree.update(<Probe request={request} filter="trash"/>));
 expect(latest.sessions).toEqual([]);
 expect(latest.loading).toBe(false);
 expect(latest.error).toBeUndefined();
 await act(async()=>tree.unmount());
});

test('conditional ifNoneMatch avoids re-downloading unchanged pages and falls back cleanly on old backends',async()=>{
 const etag='0123456789abcdef0123456789abcdef';
 const request=jest.fn()
  .mockResolvedValueOnce({backendId:'a',sessions:[{conversationId:7,title:'Idle session',status:'idle',agents:[]}],etag})
  .mockResolvedValueOnce({backendId:'a',notModified:true,etag})
  // Old backend ignores ifNoneMatch and returns full page without etag
  .mockResolvedValueOnce({backendId:'a',sessions:[{conversationId:7,title:'Old server updated',status:'idle',agents:[]}]});
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Probe request={request} filter="all"/>);});
 expect(request.mock.calls[0][0]).toBe('agent-overview?presentation=1&filter=all');
 const firstRow=latest.sessions[0];

 await act(async()=>jest.advanceTimersByTime(8000));
 expect(request.mock.calls[1][0]).toBe(`agent-overview?presentation=1&filter=all&ifNoneMatch=${etag}`);
 expect(latest.sessions[0]).toBe(firstRow);
 expect(latest.sessions[0].status).toBe('idle');

 await act(async()=>jest.advanceTimersByTime(8000));
 expect(latest.sessions[0].title).toBe('Old server updated');
 await act(async()=>tree.unmount());
});

test('pairedIdentity isolation and 401 auth rejection invalidate cached sessions',async()=>{
 const dev1={backendId:'a',endpoint:'https://a.test',deviceId:'dev-1'};
 const dev2={backendId:'a',endpoint:'https://a.test',deviceId:'dev-2'};
 await writeOverviewCache({backendId:'a',endpoint:'https://a.test',pairedIdentity:'dev-1',filter:'all'},{
  sessions:[{conversationId:7,title:'Device 1 only',status:'idle',agents:[]}],
 });
 const pending=deferred<AgentOverviewResponse>();
 const request=jest.fn().mockReturnValueOnce(pending.promise);
 let tree!:Renderer.ReactTestRenderer;
 // Device 2 must NOT see Device 1 cache
 await act(async()=>{tree=Renderer.create(<Probe backend={dev2} request={request} filter="all"/>);});
 expect(latest.sessions).toEqual([]);
 expect(latest.loading).toBe(true);

 // Switch to Device 1 -> sees cache, then 401 invalidates it
 request.mockRejectedValueOnce(Object.assign(Error('Device authorization required'),{httpStatus:401}));
 await act(async()=>tree.update(<Probe backend={dev1} request={request} filter="all"/>));
 expect(latest.sessions).toEqual([]);
 expect(latest.error).toBe('Could not load sessions.');
 await act(async()=>tree.unmount());
});
