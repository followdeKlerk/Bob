import * as Keychain from 'react-native-keychain';
import {readBackendCredential,replaceBackendCredential,retireBackendCredentialRead} from '../backend-credential';
jest.mock('react-native-keychain',()=>({getGenericPassword:jest.fn()}));
const native=Keychain.getGenericPassword as jest.Mock;
const deferred=<T,>()=>{let resolve!:(value:T)=>void,reject!:(error:Error)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
beforeEach(()=>native.mockReset());

test('only unfinished reads of the same backend share; settled success is not a credential cache',async()=>{
 const held=deferred<any>();native.mockReturnValueOnce(held.promise).mockResolvedValue({username:'new-device',password:'new-token'});
 const a=readBackendCredential('a'),b=readBackendCredential('a');expect(a).toBe(b);await Promise.resolve();expect(native).toHaveBeenCalledTimes(1);
 held.resolve({username:'old-device',password:'old-token'});await expect(a).resolves.toEqual({username:'old-device',password:'old-token'});
 await expect(readBackendCredential('a')).resolves.toEqual({username:'new-device',password:'new-token'});expect(native).toHaveBeenCalledTimes(2);
});
test('retiring one observer permits a fresh lookup without cancelling another live consumer of the old read',async()=>{
 const old=deferred<any>(),fresh=deferred<any>();native.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
 const live=readBackendCredential('a');await Promise.resolve();
 retireBackendCredentialRead('a',live);
 const next=readBackendCredential('a');await Promise.resolve();
 const result=expect(live).resolves.toMatchObject({username:'same-device'});
 old.resolve({username:'same-device',password:'same-token'});await result;
 expect(readBackendCredential('a')).toBe(next);
 fresh.resolve({username:'same-device',password:'same-token'});await next;
});
test('different backends never share credentials',async()=>{
 native.mockImplementation(async({service})=>({username:service,password:service}));
 const [a,b]=await Promise.all([readBackendCredential('a'),readBackendCredential('b')]);expect(a).not.toEqual(b);expect(native.mock.calls).toEqual([[{service:'bob.a'}],[{service:'bob.b'}]]);
});
test.each(['missing','rejected'])('%s does not poison later secure-store recovery',async failure=>{
 if(failure==='missing')native.mockResolvedValueOnce(false);else native.mockRejectedValueOnce(Error('store unavailable'));
 const first=readBackendCredential('a');if(failure==='missing')await expect(first).resolves.toBe(false);else await expect(first).rejects.toThrow('store unavailable');
 native.mockResolvedValueOnce({username:'device',password:'token'});await expect(readBackendCredential('a')).resolves.toMatchObject({username:'device'});expect(native).toHaveBeenCalledTimes(2);
});
test.each(['success','failure'])('pairing %s fences old and mid-write readers without erasing a newer pending read',async outcome=>{
 const old=deferred<any>(),write=deferred<void>(),fresh=deferred<any>();native.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
 const oldRead=readBackendCredential('a'),oldRejected=expect(oldRead).rejects.toThrow('Pairing changed');await Promise.resolve();
 const replacement=replaceBackendCredential('a',()=>write.promise),finished=outcome==='success'?expect(replacement).resolves.toBeUndefined():expect(replacement).rejects.toThrow('write failed');
 await expect(readBackendCredential('a')).rejects.toThrow('Pairing is changing');
 await expect(replaceBackendCredential('a',async()=>{})).rejects.toThrow('already changing');
 if(outcome==='success')write.resolve();else write.reject(Error('write failed'));await finished;
 const newRead=readBackendCredential('a');await Promise.resolve();old.resolve({username:'old',password:'old'});await oldRejected;
 expect(readBackendCredential('a')).toBe(newRead);fresh.resolve({username:'new',password:'new'});await expect(newRead).resolves.toMatchObject({username:'new'});
 expect(native).toHaveBeenCalledTimes(2);
});
