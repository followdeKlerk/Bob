import * as Keychain from 'react-native-keychain';
import {StartupCredential,STARTUP_CREDENTIAL_WINDOW_MS,startupCredentialPath} from '../startup-credential';
import {replaceBackendCredential} from '../backend-credential';
jest.mock('react-native-keychain',()=>({getGenericPassword:jest.fn()}));
const native=Keychain.getGenericPassword as jest.Mock;
const a={backendId:'startup-a',endpoint:'https://a.example.invalid'},b={backendId:'startup-b',endpoint:'https://b.example.invalid'};
const auth={username:'synthetic-device',password:'synthetic-token'};
const deferred=<T,>()=>{let resolve!:(value:T)=>void,reject!:(error:Error)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
let owners:StartupCredential[]=[];
const owner=(backend=a)=>{const value=new StartupCredential(backend);owners.push(value);return value;};
beforeEach(()=>{jest.useFakeTimers();native.mockReset();native.mockResolvedValue(auth);});
afterEach(()=>{owners.forEach(value=>value.retire());owners=[];expect(jest.getTimerCount()).toBe(0);jest.useRealTimers();});

test('one explicit owner initializes once for simultaneous and staggered startup participants',async()=>{
 const startup=owner(),held=deferred<any>();native.mockReturnValueOnce(held.promise);
 const first=startup.read(),second=startup.read();await Promise.resolve();expect(native).toHaveBeenCalledTimes(1);
 held.resolve(auth);await expect(first).resolves.toEqual(auth);await expect(second).resolves.toEqual(auth);
 jest.advanceTimersByTime(3000);await expect(startup.read()).resolves.toEqual(auth);
 expect(native).toHaveBeenCalledTimes(1);expect(startup.matches({...a,endpoint:b.endpoint})).toBe(false);expect(startup.matches(b)).toBe(false);
});
test('expiry releases the reference even without participant completion and never renews reuse',async()=>{
 const startup=owner();await startup.read();jest.advanceTimersByTime(STARTUP_CREDENTIAL_WINDOW_MS);
 expect(jest.getTimerCount()).toBe(0);await startup.read();await startup.read();expect(native).toHaveBeenCalledTimes(3);expect(jest.getTimerCount()).toBe(0);
});
test('retirement drops reusable secrets without cancelling an independently fenced retained reader',async()=>{
 const startup=owner(),held=deferred<any>();native.mockReturnValueOnce(held.promise);
 const pending=startup.read();await Promise.resolve();startup.retire();expect(jest.getTimerCount()).toBe(0);
 held.resolve(auth);await expect(pending).resolves.toEqual(auth);
 await startup.read();await startup.read();expect(native).toHaveBeenCalledTimes(3);expect(jest.getTimerCount()).toBe(0);
});
test.each(['missing','failure'])('failed initialization %s can retry but never caches failure',async mode=>{
 const startup=owner();if(mode==='missing')native.mockResolvedValueOnce(false);else native.mockRejectedValueOnce(Error('store unavailable'));
 if(mode==='missing')await expect(startup.read()).resolves.toBe(false);else await expect(startup.read()).rejects.toThrow('store unavailable');
 expect(jest.getTimerCount()).toBe(0);await expect(startup.read()).resolves.toEqual(auth);await startup.read();expect(native).toHaveBeenCalledTimes(2);
});
test.each(['success','failure'])('pairing %s invalidates settled reuse, rejects old IO, and refuses mid-write initialization',async outcome=>{
 const startup=owner(),held=deferred<any>(),write=deferred<void>();native.mockReturnValueOnce(held.promise);
 const first=startup.read(),refused=expect(first).rejects.toThrow('Pairing changed');await Promise.resolve();
 const change=replaceBackendCredential(a.backendId,()=>write.promise),changed=outcome==='success'?expect(change).resolves.toBeUndefined():expect(change).rejects.toThrow('write failed');
 await expect(startup.read()).rejects.toThrow('Pairing is changing');
 if(outcome==='success')write.resolve();else write.reject(Error('write failed'));await changed;
 held.resolve(auth);await refused;await expect(startup.read()).resolves.toEqual(auth);expect(native).toHaveBeenCalledTimes(2);
});
test('replacement of an already initialized pairing never reuses its settled credential',async()=>{
 const startup=owner();await startup.read();await replaceBackendCredential(a.backendId,async()=>{});
 native.mockResolvedValueOnce({...auth,password:'replacement-token'});await expect(startup.read()).resolves.toMatchObject({password:'replacement-token'});expect(native).toHaveBeenCalledTimes(2);
});
test('authorization rejection fences pending readers and forces fresh later authentication',async()=>{
 const startup=owner(),held=deferred<any>();native.mockReturnValueOnce(held.promise);
 const first=startup.read(),refused=expect(first).rejects.toThrow('Startup connection changed');await Promise.resolve();startup.invalidate();held.resolve(auth);await refused;
 await startup.read();await startup.read();expect(native).toHaveBeenCalledTimes(3);
});
test('separate owner/backend handles never share settled credentials or resurrect A after B',async()=>{
 const first=owner();await first.read();first.retire();const other=owner(b);await other.read();other.retire();const back=owner();await back.read();
 expect(native.mock.calls.map(([options])=>options.service)).toEqual(['bob.startup-a','bob.startup-b','bob.startup-a']);
});
test.each(['chats','chats/7/configure','chats/7/history','chats/7/history?before=5'])('initial read path %s participates',path=>expect(startupCredentialPath(path)).toBe(true));
test.each(['messages','chats/7/messages','chats/7/configure/extra','chats/7/history/extra','updates','library'])('non-startup path %s never participates',path=>expect(startupCredentialPath(path)).toBe(false));
