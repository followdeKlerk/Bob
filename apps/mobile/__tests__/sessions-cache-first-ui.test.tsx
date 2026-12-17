jest.mock('react-native/Libraries/AppState/AppState',()=>({__esModule:true,default:{currentState:'active',addEventListener:jest.fn(()=>({remove:jest.fn()}))}}));
jest.mock('../components/pebble-bob',()=>({PebbleBob:(props:any)=>require('react').createElement('PebbleBob',props)}));
jest.mock('uuid',()=>({v4:()=>'00000000-0000-4000-8000-000000000001'}));
jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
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
import {ActivityIndicator,StyleSheet} from 'react-native';
import Renderer,{act} from 'react-test-renderer';
import {clearDownloadedCache} from '../download-cache';
import {writeOverviewCache,writeProfilesCache} from '../sessions-cache';
import {useAgentOverview,type AgentOverviewResponse,type SessionFilter} from '../use-agent-overview';
import {AgentsScreen} from '../components/agents-screen';
import {ThemeContext,tokens} from '../theme-context';

const VALID_PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const VALID_PNG_2='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const backend={backendId:'ws-1',endpoint:'https://bob.ts.net',deviceId:'dev-1'};
const deferred=<T,>()=>{let resolve!:(value:T)=>void;const promise=new Promise<T>(done=>{resolve=done;});return {promise,resolve};};
const wrap=(node:React.ReactNode)=><ThemeContext.Provider value={{scheme:'dark',colors:tokens.dark.colors,shadows:tokens.dark.shadows} as any}>{node}</ThemeContext.Provider>;
const textOf=(tree:Renderer.ReactTestRenderer)=>tree.root.findAll(n=>typeof n.props?.children==='string'||Array.isArray(n.props?.children)).map(n=>Array.isArray(n.props.children)?n.props.children.join(''):n.props.children).join('\n');

function Harness({
 overviewRequest,
 profilesRequest,
 filter='all',
 topInset=36,
}:{
 overviewRequest:(path:string,signal:AbortSignal)=>Promise<AgentOverviewResponse>;
 profilesRequest:(path:string,method:string,body?:unknown)=>Promise<any>;
 filter?:SessionFilter;
 topInset?:number;
}){
 const overview=useAgentOverview(backend,true,overviewRequest,filter);
 return wrap(
  <AgentsScreen
   topInset={topInset}
   scopeKey={backend.backendId}
   visible
   sessions={overview.sessions}
   loading={overview.loading}
   hydrating={overview.hydrating}
   error={overview.error}
   onRetry={overview.retry}
   hasMore={!!overview.next}
   onLoadMore={overview.loadMore}
   filter={filter}
   onFilterChange={()=>{}}
   onSelect={()=>{}}
   onOpenSession={()=>{}}
   onBack={()=>{}}
   onHistoryChange={()=>{}}
   status="Connected"
   agentProfiles={{
    scopeKey:`${backend.backendId}\0${backend.endpoint}\0${backend.deviceId}`,
    cacheScope:{backendId:backend.backendId,endpoint:backend.endpoint,pairedIdentity:backend.deviceId},
    request:profilesRequest,
    onStart:()=>{},
    onNewBob:()=>{},
   }}
  >
   {null}
  </AgentsScreen>,
 );
}

beforeEach(async()=>{
 mockRows.clear();
 await clearDownloadedCache('chatLists');
 jest.useFakeTimers();
});
afterEach(()=>{jest.useRealTimers();jest.restoreAllMocks();});

test('cold Sessions reopen shows cached sessions, count, agent profiles and avatars before unresolved network fetch without spinner or false zero',async()=>{
 await writeOverviewCache({backendId:backend.backendId,endpoint:backend.endpoint,pairedIdentity:backend.deviceId,filter:'all'},{
  sessions:[
   {conversationId:101,title:'Cached Alpha',status:'working',agents:[{name:'Sub',conversationId:102,status:'working'}],presentation:{agentName:'Bob',builtin:true,wisp:{variant:'classic',palette:'sage'},photo:VALID_PNG}},
   {conversationId:103,title:'Cached Beta',status:'idle',agents:[],presentation:{agentName:'Reviewer',profileId:'prof-1',wisp:{variant:'orbit',palette:'rose'},photo:VALID_PNG_2}},
  ],
 });
 await writeProfilesCache({backendId:backend.backendId,endpoint:backend.endpoint,pairedIdentity:backend.deviceId},{
  profiles:[{id:'prof-1',name:'Reviewer',archived:false,photo:VALID_PNG_2}],
  bobPhoto:VALID_PNG,
  bobEditable:true,
  etag:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
 });

 // Evict the in-memory generation without deleting the persisted session list.
 await clearDownloadedCache('history');
 const overviewDeferred=deferred<AgentOverviewResponse>();
 const profilesDeferred=deferred<any>();
 const overviewRequest=jest.fn().mockReturnValueOnce(overviewDeferred.promise);
 const profilesRequest=jest.fn().mockReturnValueOnce(profilesDeferred.promise);

 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Harness overviewRequest={overviewRequest} profilesRequest={profilesRequest}/>);});

 // Before ANY network response returns:
 expect(tree.root.findAllByProps({testID:'sessions-count'})).toHaveLength(0);
 expect(tree.root.findAllByType(ActivityIndicator)).toHaveLength(0);
 const allText=textOf(tree);
 expect(allText).toContain('Cached Alpha');
 expect(allText).toContain('Cached Beta');
 expect(allText).not.toContain('Loading agents');
 expect(allText).not.toContain('Fetching this list');
 expect(allText).not.toContain('0 agents');
 // Stale working status does NOT show a live running ring
 expect(tree.root.findAll(node=>typeof node.type==='string'&&node.props.testID==='session-running-ring-101')).toHaveLength(0);
 // Roster shows BOTH Bob AND cached Reviewer agent with open-chat labels
 expect(tree.root.findAll(node=>typeof node.type==='string'&&node.props.accessibilityLabel==='Open chat with Bob')).toHaveLength(1);
 expect(tree.root.findAll(node=>typeof node.type==='string'&&node.props.accessibilityLabel==='Open chat with Reviewer')).toHaveLength(1);
 // Header cutout topInset preserved
 const headingStyle=StyleSheet.flatten(tree.root.findByProps({testID:'sessions-heading'}).props.style);
 expect(headingStyle.paddingTop).toBe(46);

 // Conditional profiles request sent cached etag and handles notModified cleanly
 expect(profilesRequest).toHaveBeenCalledWith('agent-profiles?photos=1&ifNoneMatch=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','GET');
 await act(async()=>profilesDeferred.resolve({notModified:true,etag:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'}));
 expect(tree.root.findAll(node=>typeof node.type==='string'&&node.props.accessibilityLabel==='Open chat with Reviewer')).toHaveLength(1);

 // Background overview reconciliation updates live status & keeps one row per agent
 await act(async()=>overviewDeferred.resolve({
  backendId:backend.backendId,
  sessions:[
   {conversationId:104,title:'Fresh Gamma',status:'idle',agents:[]},
   {conversationId:101,title:'Cached Alpha',status:'working',agents:[],presentation:{agentName:'Bob',builtin:true,wisp:{variant:'classic',palette:'sage'},photo:VALID_PNG}},
  ],
 }));
 expect(tree.root.findAllByProps({testID:'sessions-count'})).toHaveLength(0);
 expect(textOf(tree)).toContain('Cached Alpha');
 expect(textOf(tree)).not.toContain('Cached Beta');
 expect(tree.root.findAll(node=>typeof node.type==='string'&&node.props.testID==='session-running-ring-101')).toHaveLength(1);

 await act(async()=>tree.unmount());
});

test('first use without cache shows loading state until network resolves',async()=>{
 const overviewDeferred=deferred<AgentOverviewResponse>();
 const profilesDeferred=deferred<any>();
 const overviewRequest=jest.fn().mockReturnValueOnce(overviewDeferred.promise);
 const profilesRequest=jest.fn().mockReturnValueOnce(profilesDeferred.promise);

 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Harness overviewRequest={overviewRequest} profilesRequest={profilesRequest}/>);});
 expect(textOf(tree)).toContain('Loading agents');
 expect(tree.root.findAllByType(ActivityIndicator).length).toBeGreaterThan(0);

 await act(async()=>overviewDeferred.resolve({backendId:backend.backendId,sessions:[{conversationId:5,title:'First chat',status:'idle',agents:[]}]}));
 expect(textOf(tree)).toContain('First chat');
 expect(tree.root.findAllByProps({testID:'sessions-count'})).toHaveLength(0);
 await act(async()=>tree.unmount());
});

test('offline cold reopen keeps cached sessions and carousel profiles without error banner; 401 invalidates carousel cache',async()=>{
 await writeOverviewCache({backendId:backend.backendId,endpoint:backend.endpoint,pairedIdentity:backend.deviceId,filter:'all'},{
  sessions:[{conversationId:10,title:'Offline session',status:'idle',agents:[]}],
 });
 await writeProfilesCache({backendId:backend.backendId,endpoint:backend.endpoint,pairedIdentity:backend.deviceId},{
  profiles:[{id:'p-off',name:'Offline Agent',archived:false,photo:VALID_PNG}],
  bobPhoto:VALID_PNG,
  bobEditable:true,
 });

 const overviewRequest=jest.fn().mockRejectedValue(Error('Network request failed'));
 const profilesRequest=jest.fn().mockRejectedValue(Error('Network request failed'));

 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<Harness overviewRequest={overviewRequest} profilesRequest={profilesRequest}/>);});
 expect(textOf(tree)).toContain('Offline session');
 expect(tree.root.findAll(node=>typeof node.type==='string'&&node.props.accessibilityLabel==='Start chat with Offline Agent')).toHaveLength(1);
 expect(textOf(tree)).not.toContain('Network request failed');
 await act(async()=>tree.unmount());

 // 401 auth rejection clears cached profiles
 const authFail=jest.fn().mockRejectedValue(Object.assign(Error('Device authorization required'),{httpStatus:401}));
 await act(async()=>{tree=Renderer.create(<Harness overviewRequest={authFail} profilesRequest={authFail}/>);});
 expect(tree.root.findAll(node=>typeof node.type==='string'&&node.props.accessibilityLabel==='Start chat with Offline Agent')).toHaveLength(0);
 expect(textOf(tree)).toContain('Device authorization required');
 await act(async()=>tree.unmount());
});
