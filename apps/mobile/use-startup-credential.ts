import {useEffect,useLayoutEffect,useMemo,useState} from 'react';
import {AppState} from 'react-native';
import {StartupCredential} from './startup-credential';

type Backend={backendId:string;endpoint:string};
/** The existing shell owns this bounded startup initialization. Hidden retained
 * views are not owners. Background, selection, endpoint and pairing-refresh
 * boundaries retire the old handle; A/B/A never resurrects an earlier one. */
export function useStartupCredential(backend:Backend|undefined,owner:string){
 const [foreground,setForeground]=useState({active:AppState.currentState==='active',revision:0});
 const context=useMemo(()=>backend&&foreground.active?new StartupCredential({backendId:backend.backendId,endpoint:backend.endpoint}):undefined,[backend?.backendId,backend?.endpoint,owner,foreground]);
 useLayoutEffect(()=>()=>context?.retire(),[context]);
 useEffect(()=>{
  const listener=AppState.addEventListener('change',state=>{
   const active=state==='active';if(!active)context?.retire();
   setForeground(previous=>previous.active===active?previous:{active,revision:previous.revision+1});
  });
  return()=>listener.remove();
 },[context]);
 return context;
}
