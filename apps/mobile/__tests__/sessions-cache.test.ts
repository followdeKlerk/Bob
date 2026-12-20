import type {AsyncStorage as Storage} from '@react-native-async-storage/async-storage';

jest.mock('@react-native-async-storage/async-storage',()=>({
 getItem:jest.fn(),setItem:jest.fn(),removeItem:jest.fn(),
 getMany:jest.fn(),setMany:jest.fn(),removeMany:jest.fn(),
 getAllKeys:jest.fn(),clear:jest.fn(),
}));

const VALID_PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const VALID_PNG_2='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let rows:Map<string,string>;
let storage:jest.Mocked<Storage>;
let downloadCache:typeof import('../download-cache');
let sessionsCache:typeof import('../sessions-cache');

function coldRestart(){
 jest.resetModules();
 jest.doMock('@react-native-async-storage/async-storage',()=>storage);
 downloadCache=require('../download-cache');
 sessionsCache=require('../sessions-cache');
}

beforeEach(()=>{
 rows=new Map();
 storage={
  getItem:jest.fn(async(key:string)=>rows.get(key)??null),
  setItem:jest.fn(async(key:string,value:string)=>{rows.set(key,value);}),
  removeItem:jest.fn(async(key:string)=>{rows.delete(key);}),
  getMany:jest.fn(async(keys:readonly string[])=>Object.fromEntries(keys.map(k=>[k,rows.get(k)??null]))),
  setMany:jest.fn(async(entries:Record<string,string>)=>{for(const [k,v] of Object.entries(entries))rows.set(k,v);}),
  removeMany:jest.fn(async(keys:readonly string[])=>{for(const k of keys)rows.delete(k);}),
  getAllKeys:jest.fn(async()=>[...rows.keys()]),
  clear:jest.fn(async()=>{rows.clear();}),
 } as unknown as jest.Mocked<Storage>;
 coldRestart();
});

test('cold restart restores sessions, deduplicated avatars and profiles without stale live activity or previews',async()=>{
 const scope={backendId:'workstation-1',endpoint:'https://bob.ts.net',pairedIdentity:'device-a',filter:'all' as const};
 await sessionsCache.writeOverviewCache(scope,{
  sessions:[
   {
    conversationId:10,
    title:'Deploy fix',
    status:'working',
    pinned:true,
    agents:[{name:'Helper',conversationId:11,status:'working'}],
    presentation:{agentName:'Bob',builtin:true,wisp:{variant:'classic',palette:'sage'},photo:VALID_PNG,updatedAt:1700000000000,preview:'Secret transcript preview'},
   },
   {
    conversationId:9,
    title:'Second Bob chat',
    status:'stopping',
    agents:[{name:'Sub',conversationId:12,status:'stopping'}],
    presentation:{agentName:'Bob',builtin:true,wisp:{variant:'classic',palette:'sage'},photo:VALID_PNG,updatedAt:1699999000000,preview:'Another preview'},
   },
  ],
  next:'cursor-1',
  etag:'0123456789abcdef0123456789abcdef',
 });
 await sessionsCache.writeProfilesCache({backendId:'workstation-1',endpoint:'https://bob.ts.net',pairedIdentity:'device-a'},{
  profiles:[{id:'p1',name:'Reviewer',archived:false,photo:VALID_PNG_2,wisp:{variant:'orbit',palette:'rose'},revision:2,updatedAt:1700000000000}],
  bobPhoto:VALID_PNG,
  bobEditable:true,
  etag:'fedcba9876543210fedcba9876543210',
 });

 // Verify no transcript preview was persisted and PNG was deduplicated once in stored JSON
 const rawOverview=[...rows.entries()].filter(([k])=>k.includes('sessions-v1')&&!k.endsWith(sessionsCache.overviewCacheKey(scope))).map(([,v])=>v).join('');
 expect(rawOverview).not.toContain('Secret transcript preview');
 expect(rawOverview.split(VALID_PNG).length-1).toBe(1);

 // Simulate full process death & cold reload
 coldRestart();

 const restored=await sessionsCache.readOverviewCache(scope);
 expect(restored).toBeDefined();
 expect(restored!.sessions).toHaveLength(2);
 // Stale working/stopping statuses MUST NOT be presented as live
 expect(restored!.sessions[0].status).toBe('unknown');
 expect(restored!.sessions[0].agents[0].status).toBe('unknown');
 expect(restored!.sessions[1].status).toBe('unknown');
 expect(restored!.sessions[1].agents[0].status).toBe('unknown');
 // No preview restored, avatars & metadata preserved
 expect(restored!.sessions[0].presentation?.preview).toBeUndefined();
 expect(restored!.sessions[0].presentation?.photo).toBe(VALID_PNG);
 expect(restored!.sessions[1].presentation?.photo).toBe(VALID_PNG);
 expect(restored!.sessions[0].pinned).toBe(true);
 expect(restored!.next).toBe('cursor-1');
 // Because sessions were active when saved, etag is NOT reused on cold restart
 expect(restored!.etag).toBeUndefined();

 const restoredProfiles=await sessionsCache.readProfilesCache({backendId:'workstation-1',endpoint:'https://bob.ts.net',pairedIdentity:'device-a'});
 expect(restoredProfiles).toBeDefined();
 expect(restoredProfiles!.bobPhoto).toBe(VALID_PNG);
 expect(restoredProfiles!.bobEditable).toBe(true);
 expect(restoredProfiles!.etag).toBe('fedcba9876543210fedcba9876543210');
 expect(restoredProfiles!.profiles).toHaveLength(1);
 expect(restoredProfiles!.profiles[0].name).toBe('Reviewer');
 expect(restoredProfiles!.profiles[0].photo).toBe(VALID_PNG_2);
});

test('scopes are strictly separated by backendId, endpoint, pairedIdentity and filter; unpair clears only target backend',async()=>{
 const base={backendId:'b1',endpoint:'https://b1.ts.net',pairedIdentity:'dev-1',filter:'all' as const};
 const otherBackend={backendId:'b2',endpoint:'https://b2.ts.net',pairedIdentity:'dev-1',filter:'all' as const};
 await sessionsCache.writeOverviewCache(base,{sessions:[{conversationId:1,title:'B1 Active',status:'idle',agents:[]}]});
 await sessionsCache.writeOverviewCache({...base,filter:'archived'},{sessions:[{conversationId:2,title:'B1 Archived',status:'idle',agents:[]}]});
 await sessionsCache.writeOverviewCache(otherBackend,{sessions:[{conversationId:3,title:'B2 Active',status:'idle',agents:[]}]});
 await sessionsCache.writeProfilesCache(base,{profiles:[{id:'a1',name:'Alpha',archived:false}],bobPhoto:null,bobEditable:true});
 await sessionsCache.writeProfilesCache(otherBackend,{profiles:[{id:'a2',name:'Beta',archived:false}],bobPhoto:null,bobEditable:true});

 coldRestart();
 expect((await sessionsCache.readOverviewCache(base))?.sessions[0].title).toBe('B1 Active');
 expect((await sessionsCache.readOverviewCache({...base,filter:'archived'}))?.sessions[0].title).toBe('B1 Archived');
 expect(await sessionsCache.readOverviewCache({...base,filter:'trash'})).toBeUndefined();
 expect(await sessionsCache.readOverviewCache({...base,endpoint:'https://other.ts.net'})).toBeUndefined();
 expect(await sessionsCache.readOverviewCache({...base,pairedIdentity:'dev-2'})).toBeUndefined();

 await sessionsCache.clearBackendSessionsCache('b1');
 coldRestart();
 expect(await sessionsCache.readOverviewCache(base)).toBeUndefined();
 expect(await sessionsCache.readOverviewCache({...base,filter:'archived'})).toBeUndefined();
 expect(await sessionsCache.readProfilesCache(base)).toBeUndefined();
 // Other backend remains intact
 expect((await sessionsCache.readOverviewCache(otherBackend))?.sessions[0].title).toBe('B2 Active');
 expect((await sessionsCache.readProfilesCache(otherBackend))?.profiles[0].name).toBe('Beta');
});

test('corrupt, wrong-version, and stale-generation writes are safely rejected',async()=>{
 const scope={backendId:'b1',endpoint:'https://b1.ts.net',pairedIdentity:'dev-1',filter:'all' as const};
 const key=sessionsCache.overviewCacheKey(scope);
 // Corrupt JSON
 rows.set(key,'{not-valid-json');
 expect(await sessionsCache.readOverviewCache(scope)).toBeUndefined();
 // Wrong version
 rows.set(key,JSON.stringify({version:99,backendId:'b1',endpoint:'https://b1.ts.net',pairedIdentity:'dev-1',filter:'all',savedAt:Date.now(),photos:[],sessions:[]}));
 expect(await sessionsCache.readOverviewCache(scope)).toBeUndefined();
 // Unsafe photo URI
 rows.set(key,JSON.stringify({version:1,backendId:'b1',endpoint:'https://b1.ts.net',pairedIdentity:'dev-1',filter:'all',savedAt:Date.now(),photos:['https://evil.example/x.png'],sessions:[]}));
 expect(await sessionsCache.readOverviewCache(scope)).toBeUndefined();
 rows.clear();

 // Late write captured before cache clear is dropped
 const staleGen=downloadCache.cacheGeneration();
 await downloadCache.clearDownloadedCache('chatLists');
 await sessionsCache.writeOverviewCache(scope,{sessions:[{conversationId:1,title:'Stale',status:'idle',agents:[]}]},staleGen);
 expect(await sessionsCache.readOverviewCache(scope)).toBeUndefined();
});

test('identical persisted metadata skips redundant storage writes and reconcile preserves unchanged row identities',async()=>{
 const scope={backendId:'b1',endpoint:'https://b1.ts.net',pairedIdentity:'dev-1',filter:'all' as const};
 const s1={conversationId:1,title:'One',status:'idle' as const,agents:[]};
 const s2={conversationId:2,title:'Two',status:'idle' as const,agents:[]};
 await sessionsCache.writeOverviewCache(scope,{sessions:[s1,s2]});
 const writeCountAfterFirst=storage.setMany.mock.calls.length+storage.setItem.mock.calls.length;
 // Second write with identical persisted data should skip storage write
 await sessionsCache.writeOverviewCache(scope,{sessions:[{...s1},{...s2}]});
 expect(storage.setMany.mock.calls.length+storage.setItem.mock.calls.length).toBe(writeCountAfterFirst);

 // Reconciliation keeps unchanged object identity and array identity
 const prev=[s1,s2];
 const same=sessionsCache.reconcileSessions(prev,[{...s1},{...s2}]);
 expect(same).toBe(prev);

 const updated=sessionsCache.reconcileSessions(prev,[{...s1},{conversationId:2,title:'Two edited',status:'idle',agents:[]},{conversationId:3,title:'Three',status:'idle',agents:[]}]);
 expect(updated).not.toBe(prev);
 expect(updated[0]).toBe(s1);
 expect(updated[1]).not.toBe(s2);
 expect(updated[1].title).toBe('Two edited');
 expect(updated[2].conversationId).toBe(3);
});

test('mascot round-trips cleanly across cold restart and invalid mascots are rejected',async()=>{
 const scope={backendId:'b-mascot',endpoint:'https://bob.ts.net',pairedIdentity:'dev-m',filter:'all' as const};
 const catMascot={body:'cat' as const,eyes:'dots' as const,hat:'beanie' as const,palette:'terracotta' as const};
 const botMascot={body:'bot' as const,eyes:'visor' as const,hat:'antenna' as const,palette:'cobalt' as const};
 const owlMascot={body:'owl' as const,eyes:'glasses' as const,hat:'wizard' as const,palette:'ink' as const};

 await sessionsCache.writeOverviewCache(scope,{
  sessions:[{
   conversationId:42,
   title:'Mascot session',
   status:'idle',
   agents:[],
   presentation:{agentName:'Botty',wisp:{variant:'classic',palette:'sage'},profileId:'p-bot',mascot:botMascot,updatedAt:1700000000000},
  }],
 });
 await sessionsCache.writeProfilesCache({backendId:'b-mascot',endpoint:'https://bob.ts.net',pairedIdentity:'dev-m'},{
  profiles:[{id:'p-bot',name:'Botty',archived:false,mascot:botMascot,revision:1,updatedAt:1700000000000}],
  bobPhoto:null,
  bobMascot:owlMascot,
  bobEditable:true,
 });

 coldRestart();
 const restoredOverview=await sessionsCache.readOverviewCache(scope);
 expect(restoredOverview?.sessions[0].presentation?.mascot).toEqual(botMascot);
 const restoredProfiles=await sessionsCache.readProfilesCache({backendId:'b-mascot',endpoint:'https://bob.ts.net',pairedIdentity:'dev-m'});
 expect(restoredProfiles?.bobMascot).toEqual(owlMascot);
 expect(restoredProfiles?.profiles[0].mascot).toEqual(botMascot);

 // Corrupt overview mascot in storage -> rejected
 const overviewKey=sessionsCache.overviewCacheKey(scope);
 await downloadCache.writeChatListCache(overviewKey,JSON.stringify({
  version:1,backendId:'b-mascot',endpoint:'https://bob.ts.net',pairedIdentity:'dev-m',filter:'all',savedAt:Date.now(),photos:[],
  sessions:[{conversationId:42,title:'Bad',agents:[],presentation:{agentName:'Bad',wisp:{variant:'classic',palette:'sage'},mascot:{body:'dragon',eyes:'dots',hat:'none',palette:'ink'}}}],
 }));
 coldRestart();
 expect(await sessionsCache.readOverviewCache(scope)).toBeUndefined();

 // Corrupt profiles mascot in storage -> rejected
 const profilesKey=sessionsCache.profilesCacheKey({backendId:'b-mascot',endpoint:'https://bob.ts.net',pairedIdentity:'dev-m'});
 await downloadCache.writeChatListCache(profilesKey,JSON.stringify({
  version:1,backendId:'b-mascot',endpoint:'https://bob.ts.net',pairedIdentity:'dev-m',savedAt:Date.now(),bobPhoto:null,bobEditable:true,
  profiles:[{id:'p-bad',name:'Bad',archived:false,mascot:{body:'cat',eyes:'laser',hat:'none',palette:'sage'}}],
 }));
 coldRestart();
 expect(await sessionsCache.readProfilesCache({backendId:'b-mascot',endpoint:'https://bob.ts.net',pairedIdentity:'dev-m'})).toBeUndefined();

 // Corrupt bobMascot in storage -> rejected
 await downloadCache.writeChatListCache(profilesKey,JSON.stringify({
  version:1,backendId:'b-mascot',endpoint:'https://bob.ts.net',pairedIdentity:'dev-m',savedAt:Date.now(),bobPhoto:null,bobMascot:{body:'cat',eyes:'dots',hat:'invalid',palette:'sage'},bobEditable:true,
  profiles:[],
 }));
 coldRestart();
 expect(await sessionsCache.readProfilesCache({backendId:'b-mascot',endpoint:'https://bob.ts.net',pairedIdentity:'dev-m'})).toBeUndefined();

 // Sanity check sameCarouselProfile detects mascot changes
 expect(sessionsCache.sameCarouselProfile(
  {id:'p1',name:'A',archived:false,mascot:catMascot},
  {id:'p1',name:'A',archived:false,mascot:botMascot},
 )).toBe(false);
 expect(sessionsCache.sameCarouselProfile(
  {id:'p1',name:'A',archived:false,mascot:catMascot},
  {id:'p1',name:'A',archived:false,mascot:{...catMascot}},
 )).toBe(true);
});
