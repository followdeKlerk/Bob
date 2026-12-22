import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {
 ActivityIndicator,
 AppState,
 Linking,
 Modal,
 NativeModules,
 Pressable,
 ScrollView,
 StyleSheet,
 View,
} from 'react-native';
import {
 Bell,
 Calendar,
 Check,
 ChevronDown,
 ChevronRight,
 MapPin,
 Menu,
 MessageSquare,
 Phone,
 Plug,
 Plus,
 RefreshCw,
 Search,
 ShieldCheck,
 SlidersHorizontal,
 Users,
 X,
 type LucideIcon,
} from 'lucide-react-native';
import {MenuTheme,withMenuTheme} from '../menu-theme';
import {menuRadii,themed,useTheme,useThemedValue} from '../theme';
import {Text,TextInput} from './app-text';
import {ConnectorBrandBadge} from './connector-brand-icon';
import {EmptyState} from './empty-state';
import {MotionSurface} from './motion-surface';
import {RoundAction,SectionAction,SectionActions,SectionBody,SectionHeading,SectionViewport} from './section-ui';
import {TouchTarget} from './touch-target';
import {phoneToolsReadiness} from '../connection-diagnostics';
import type {PhoneToolsState} from '../phone-tools';

export type ConnectorCategory='productivity'|'coding'|'design'|'automation'|'social'|'other';
export type ConnectorAuthKind='oauth'|'device_code'|'api_key'|'none';
export type PendingDeviceCode={
 userCode:string;
 verificationUri:string;
 verificationUriComplete?:string;
 expiresAt:number;
 intervalSec:number;
};
export type ConnectorView={
 id:string;
 name:string;
 tagline:string;
 category:ConnectorCategory;
 featured?:boolean;
 endpoint:string;
 authKind:ConnectorAuthKind;
 keyLabel?:string;
 keyHint?:string;
 accentColor:string;
 iconKey:string;
 websiteUrl?:string;
 source:'catalog'|'custom';
 connected:boolean;
 configured:boolean;
 enabled:boolean;
 credentialPresent:boolean;
 authType:'oauth'|'bearer'|'none';
 allowedTools:string[];
 pendingOAuth?:boolean;
 deviceCodeSupported?:boolean;
 deviceCodeReady?:boolean;
 pendingDeviceCode?:PendingDeviceCode;
};

export type DiscoveredTool={name:string;description?:string};

export type LocationConnectorState={
 enabled:boolean;
 busy:boolean;
 error:string;
 supported:boolean;
 toggle:()=>Promise<void>;
};

export type ConnectorsRequest=(path:string,method?:string,body?:unknown,signal?:AbortSignal)=>Promise<any>;

export type ConnectorsScreenProps={
 visible?:boolean;
 request:ConnectorsRequest;
 phoneTools?:PhoneToolsState;
 location?:LocationConnectorState;
 readOnly?:boolean;
 onOpenPhoneSettings?:()=>void;
 onBack?:()=>void;
 onOpenMenu?:()=>void;
};

type DeviceConnectorId='calendar'|'contacts'|'messages'|'dialler'|'notifications'|'location';
type DeviceConnectorItem={
 id:DeviceConnectorId;
 title:string;
 subtitle:string;
 icon:LucideIcon;
 kind:'phone'|'location';
 permissionKey?:'calendar'|'contacts';
};

const DEVICE_CONNECTORS:readonly DeviceConnectorItem[]=[
 {id:'calendar',title:'Calendar',subtitle:'From this device',icon:Calendar,kind:'phone',permissionKey:'calendar'},
 {id:'contacts',title:'Contacts',subtitle:'From this device',icon:Users,kind:'phone',permissionKey:'contacts'},
 {id:'messages',title:'Messages',subtitle:'From this device',icon:MessageSquare,kind:'phone'},
 {id:'dialler',title:'Phone dialler',subtitle:'From this device',icon:Phone,kind:'phone'},
 {id:'notifications',title:'Notifications',subtitle:'From this device',icon:Bell,kind:'phone'},
 {id:'location',title:'Location',subtitle:'From this device',icon:MapPin,kind:'location'},
];

const CATEGORY_ORDER:readonly {id:ConnectorCategory;title:string}[]=[
 {id:'productivity',title:'Productivity'},
 {id:'coding',title:'Coding'},
 {id:'design',title:'Design'},
 {id:'automation',title:'Automation & Payments'},
 {id:'social',title:'Social'},
 {id:'other',title:'Other'},
];

const COLLAPSED_CATEGORY_LIMIT=5;

function authTypeLabel(authType:ConnectorView['authType']):string{
 if(authType==='oauth')return 'OAuth';
 if(authType==='bearer')return 'API key';
 return 'Open';
}

function errorMessage(error:unknown):string{
 return error instanceof Error&&error.message?error.message:'Request failed. Please try again.';
}

function matchesSearch(query:string,...fields:(string|undefined)[]):boolean{
 const q=query.trim().toLowerCase();
 if(!q)return true;
 return fields.some(field=>field?.toLowerCase().includes(q));
}

function extractPendingDeviceCode(res:any):PendingDeviceCode|null{
 const src=res?.pendingDeviceCode??res?.deviceCode??res?.connector?.pendingDeviceCode??(typeof res?.userCode==='string'?res:null);
 if(!src||typeof src.userCode!=='string'||typeof src.verificationUri!=='string')return null;
 return {
  userCode:src.userCode,
  verificationUri:src.verificationUri,
  ...(typeof src.verificationUriComplete==='string'?{verificationUriComplete:src.verificationUriComplete}:{}),
  expiresAt:typeof src.expiresAt==='number'?src.expiresAt:Date.now()+900_000,
  intervalSec:typeof src.intervalSec==='number'&&src.intervalSec>0?src.intervalSec:5,
 };
}

function BrandBadge({connector,size=34,radius=10}:{connector:ConnectorView;size?:number;radius?:number}){
 return (
  <ConnectorBrandBadge
   iconKey={connector.iconKey}
   accentColor={connector.accentColor}
   size={size}
   radius={radius}
  />
 );
}

function ConnectorsScreenContent({
 visible=true,
 request,
 phoneTools,
 location,
 readOnly=false,
 onOpenPhoneSettings,
 onBack,
 onOpenMenu,
}:ConnectorsScreenProps){
 const {colors}=useTheme();
 const s=useThemedValue(stylesTheme);
 const apiRef=useRef(request);
 apiRef.current=request;

 const [connectors,setConnectors]=useState<ConnectorView[]>([]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [tab,setTab]=useState<'available'|'connected'>('available');
 const [search,setSearch]=useState('');
 const [expandedCategories,setExpandedCategories]=useState<Record<string,boolean>>({});

 // Detail sheet state
 const [selectedId,setSelectedId]=useState<string|null>(null);
 const [apiKeyDraft,setApiKeyDraft]=useState('');
 const [endpointDraft,setEndpointDraft]=useState('');
 const [showTokenFallback,setShowTokenFallback]=useState(false);
 const [authorizingId,setAuthorizingId]=useState<string|null>(null);
 const [localDeviceCodes,setLocalDeviceCodes]=useState<Record<string,PendingDeviceCode>>({});
 const [sheetBusy,setSheetBusy]=useState(false);
 const [sheetError,setSheetError]=useState('');
 const [sheetNotice,setSheetNotice]=useState('');
 const [discoveredTools,setDiscoveredTools]=useState<Record<string,DiscoveredTool[]>>({});
 const [discovering,setDiscovering]=useState(false);

 // Device connector sheet state
 const [selectedDevice,setSelectedDevice]=useState<DeviceConnectorItem|null>(null);

 // Custom MCP modal state
 const [customOpen,setCustomOpen]=useState(false);
 const [customId,setCustomId]=useState('');
 const [customName,setCustomName]=useState('');
 const [customEndpoint,setCustomEndpoint]=useState('');
 const [customApiKey,setCustomApiKey]=useState('');
 const [customBusy,setCustomBusy]=useState(false);
 const [customError,setCustomError]=useState('');

 const mounted=useRef(true);
 const refreshInFlight=useRef(false);
 const oauthLoopbackSessionRef=useRef<string|null>(null);

 const cancelActiveOAuthLoopback=useCallback(()=>{
  const sessionId=oauthLoopbackSessionRef.current;
  if(!sessionId)return;
  oauthLoopbackSessionRef.current=null;
  try{
   void NativeModules.BobPlatform?.cancelOAuthLoopback?.(sessionId)?.catch?.(()=>{});
  }catch{
   // Best-effort cleanup.
  }
 },[]);

 useEffect(()=>{
  mounted.current=true;
  return()=>{
   mounted.current=false;
   cancelActiveOAuthLoopback();
  };
 },[cancelActiveOAuthLoopback]);

 const loadConnectors=useCallback(async(silent=false)=>{
  if(refreshInFlight.current)return;
  refreshInFlight.current=true;
  if(!silent&&mounted.current)setLoading(true);
  try{
   const res=await apiRef.current('connectors','GET');
   const list=Array.isArray(res?.connectors)?(res.connectors as ConnectorView[]):[];
   if(mounted.current){
    setConnectors(list);
    setError('');
    setAuthorizingId(prev=>{
     if(!prev)return null;
     const found=list.find(c=>c.id===prev);
     return found?.connected?null:prev;
    });
    setLocalDeviceCodes(prev=>{
     const keys=Object.keys(prev);
     if(keys.length===0)return prev;
     let changed=false;
     const next={...prev};
     for(const id of keys){
      const found=list.find(c=>c.id===id);
      if(!found||found.connected){
       delete next[id];
       changed=true;
      }
     }
     return changed?next:prev;
    });
   }
  }catch(err){
   if(mounted.current&&!silent)setError(errorMessage(err));
  }finally{
   refreshInFlight.current=false;
   if(mounted.current)setLoading(false);
  }
 },[]);

 useEffect(()=>{
  if(!visible)return;
  void loadConnectors();
 },[visible,loadConnectors]);

 // Refresh automatically when returning to foreground (e.g. after OAuth in browser)
 useEffect(()=>{
  if(!visible)return;
  const sub=AppState.addEventListener('change',next=>{
   if(next==='active')void loadConnectors(true);
  });
  return()=>{sub?.remove?.();};
 },[visible,loadConnectors]);

 const selectedConnector=useMemo(
  ()=>selectedId?connectors.find(c=>c.id===selectedId)??null:null,
  [connectors,selectedId],
 );

 const activePendingDeviceCode=useMemo(
  ()=>selectedConnector&&!selectedConnector.connected
   ?(selectedConnector.pendingDeviceCode??localDeviceCodes[selectedConnector.id]??null)
   :null,
  [selectedConnector,localDeviceCodes],
 );

 // Poll automatically while a device-code authorization is pending in the open sheet
 useEffect(()=>{
  if(!visible||!selectedConnector||selectedConnector.connected||!activePendingDeviceCode)return;
  const intervalMs=Math.max(3,activePendingDeviceCode.intervalSec||5)*1000;
  const timer=setInterval(()=>{
   void loadConnectors(true);
  },intervalMs);
  return()=>{clearInterval(timer);};
 },[
  visible,
  selectedConnector?.id,
  selectedConnector?.connected,
  activePendingDeviceCode?.userCode,
  activePendingDeviceCode?.intervalSec,
  loadConnectors,
 ]);

 const openConnectorDetail=useCallback((connector:ConnectorView)=>{
  setSelectedId(connector.id);
  setApiKeyDraft('');
  setEndpointDraft(connector.endpoint);
  setShowTokenFallback(false);
  setSheetError('');
  setSheetNotice('');
 },[]);

 const closeConnectorDetail=useCallback(()=>{
  cancelActiveOAuthLoopback();
  setSelectedId(null);
  setSheetError('');
  setSheetNotice('');
 },[cancelActiveOAuthLoopback]);

 const mergeConnector=useCallback((updated:ConnectorView)=>{
  setConnectors(prev=>{
   const exists=prev.some(item=>item.id===updated.id);
   if(exists)return prev.map(item=>item.id===updated.id?updated:item);
   return [...prev,updated];
  });
 },[]);

 const discoverTools=useCallback(async(connectorId:string)=>{
  setDiscovering(true);
  try{
   const res=await apiRef.current(`connectors/${connectorId}/discover`,'POST');
   if(!mounted.current)return;
   const tools=Array.isArray(res?.tools)?(res.tools as DiscoveredTool[]):[];
   setDiscoveredTools(prev=>({...prev,[connectorId]:tools}));
   if(Array.isArray(res?.allowedTools)){
    setConnectors(prev=>prev.map(item=>item.id===connectorId?{...item,allowedTools:res.allowedTools as string[]}:item));
   }
  }finally{
   if(mounted.current)setDiscovering(false);
  }
 },[]);

 const handleConnect=useCallback(async(connector:ConnectorView,options?:{useToken?:boolean;mode?:'device_code'})=>{
  if(sheetBusy||readOnly)return;
  setSheetBusy(true);
  setSheetError('');
  setSheetNotice('');
  let loopbackSessionId:string|null=null;
  try{
   const body:Record<string,unknown>={};
   const trimmedEndpoint=endpointDraft.trim();
   if(trimmedEndpoint&&trimmedEndpoint!==connector.endpoint)body.endpoint=trimmedEndpoint;
   const wantsDeviceCode=options?.mode==='device_code';
   const needsToken=
    !wantsDeviceCode&&(
     connector.authKind==='api_key'||
     options?.useToken||
     (connector.authKind==='device_code'&&!connector.deviceCodeReady)
    );
   const isOAuthFlow=connector.authKind==='oauth'&&!wantsDeviceCode&&!needsToken;
   const hasNativeLoopback=
    isOAuthFlow&&
    typeof NativeModules.BobPlatform?.startOAuthLoopback==='function'&&
    typeof NativeModules.BobPlatform?.awaitOAuthLoopback==='function';
   if(wantsDeviceCode){
    body.mode='device_code';
   }else if(needsToken){
    const key=apiKeyDraft.trim();
    if(!key){
     setSheetError(`Enter ${connector.keyLabel||'an API key'} to connect.`);
     setSheetBusy(false);
     return;
    }
    body.apiKey=key;
   }else if(hasNativeLoopback){
    cancelActiveOAuthLoopback();
    const loopback=await NativeModules.BobPlatform.startOAuthLoopback();
    if(!mounted.current){
     if(loopback?.sessionId){
      void NativeModules.BobPlatform?.cancelOAuthLoopback?.(loopback.sessionId)?.catch?.(()=>{});
     }
     return;
    }
    loopbackSessionId=loopback.sessionId;
    oauthLoopbackSessionRef.current=loopbackSessionId;
    body.mode='oauth';
    body.redirectUrl=loopback.redirectUrl;
   }
   const res=await apiRef.current(`connectors/${connector.id}/connect`,'POST',body);
   if(!mounted.current)return;
   if(res?.connector)mergeConnector(res.connector as ConnectorView);
   if(Array.isArray(res?.discoveredTools)){
    setDiscoveredTools(prev=>({...prev,[connector.id]:res.discoveredTools as DiscoveredTool[]}));
   }
   const deviceCode=extractPendingDeviceCode(res);
   if(res?.status==='device_code'||deviceCode){
    if(deviceCode){
     setLocalDeviceCodes(prev=>({...prev,[connector.id]:deviceCode}));
    }
    setSheetNotice('Enter this code in your browser to finish sign-in.');
   }else if(res?.status==='authorize'&&typeof res.authorizationUrl==='string'){
    setAuthorizingId(connector.id);
    setSheetNotice('Finish sign-in in your browser, then return to Bob.');
    if(hasNativeLoopback&&loopbackSessionId){
     const callbackPromise=Promise.resolve(
      NativeModules.BobPlatform.awaitOAuthLoopback(loopbackSessionId),
     );
     callbackPromise.catch(()=>{});
     await Linking.openURL(res.authorizationUrl);
     const callbackResult=await callbackPromise;
     if(oauthLoopbackSessionRef.current===loopbackSessionId){
      oauthLoopbackSessionRef.current=null;
     }
     loopbackSessionId=null;
     if(!mounted.current)return;
     const exchangeBody:Record<string,unknown>={
      ...(callbackResult?.state!=null?{state:callbackResult.state}:{}),
      ...(callbackResult?.code!=null?{code:callbackResult.code}:{}),
      ...(callbackResult?.iss!=null?{iss:callbackResult.iss}:{}),
      ...(callbackResult?.error!=null?{error:callbackResult.error}:{}),
      ...(callbackResult?.errorDescription!=null?{errorDescription:callbackResult.errorDescription}:{}),
     };
     const exchangeRes=await apiRef.current('connectors/oauth/exchange','POST',exchangeBody);
     if(!mounted.current)return;
     if(exchangeRes?.connector)mergeConnector(exchangeRes.connector as ConnectorView);
     if(Array.isArray(exchangeRes?.discoveredTools)){
      setDiscoveredTools(prev=>({...prev,[connector.id]:exchangeRes.discoveredTools as DiscoveredTool[]}));
     }
     setAuthorizingId(prev=>prev===connector.id?null:prev);
     setApiKeyDraft('');
     setShowTokenFallback(false);
     setSheetNotice('Connected.');
     await loadConnectors(true);
     try{
      await discoverTools(connector.id);
     }catch{
      // Non-fatal; connector is already connected.
     }
    }else{
     await Linking.openURL(res.authorizationUrl);
    }
   }else{
    setAuthorizingId(prev=>prev===connector.id?null:prev);
    setLocalDeviceCodes(prev=>{
     if(!prev[connector.id])return prev;
     const next={...prev};
     delete next[connector.id];
     return next;
    });
    setApiKeyDraft('');
    setShowTokenFallback(false);
    if(res?.discoveryError){
     setSheetNotice(`Connected. Tool discovery note: ${res.discoveryError}`);
    }else{
     setSheetNotice('Connected.');
    }
   }
  }catch(err){
   if(mounted.current){
    if((err as any)?.code==='OAUTH_CANCELLED'){
     return;
    }
    const msg=errorMessage(err);
    setSheetError(msg);
    if((connector.authKind==='oauth'||connector.authKind==='device_code')&&!options?.useToken&&/api token|dynamic client registration/i.test(msg)){
     setShowTokenFallback(true);
    }
   }
  }finally{
   if(loopbackSessionId){
    if(oauthLoopbackSessionRef.current===loopbackSessionId){
     oauthLoopbackSessionRef.current=null;
    }
    try{
     void NativeModules.BobPlatform?.cancelOAuthLoopback?.(loopbackSessionId)?.catch?.(()=>{});
    }catch{
     // Best-effort cleanup.
    }
   }
   if(mounted.current)setSheetBusy(false);
  }
 },[sheetBusy,readOnly,endpointDraft,apiKeyDraft,cancelActiveOAuthLoopback,mergeConnector,loadConnectors,discoverTools]);

 const handleCopyAndOpenDeviceCode=useCallback(async(pending:PendingDeviceCode)=>{
  setSheetError('');
  try{
   await NativeModules.BobPlatform?.copyText?.(pending.userCode);
  }catch{
   // Best-effort clipboard copy; still open the verification URL.
  }
  try{
   await Linking.openURL(pending.verificationUriComplete??pending.verificationUri);
   if(mounted.current)setSheetNotice('Code copied. Finish sign-in in your browser.');
  }catch(err){
   if(mounted.current)setSheetError(errorMessage(err));
  }
 },[]);

 const handleCancelDeviceCode=useCallback(async(connector:ConnectorView)=>{
  if(sheetBusy||readOnly)return;
  setSheetBusy(true);
  setSheetError('');
  setSheetNotice('');
  try{
   const res=await apiRef.current(`connectors/${connector.id}/device-cancel`,'POST');
   if(!mounted.current)return;
   setLocalDeviceCodes(prev=>{
    if(!prev[connector.id])return prev;
    const next={...prev};
    delete next[connector.id];
    return next;
   });
   if(res?.connector){
    mergeConnector(res.connector as ConnectorView);
   }else{
    setConnectors(prev=>prev.map(item=>item.id===connector.id?{...item,pendingDeviceCode:undefined}:item));
   }
   setSheetNotice('Sign-in cancelled.');
  }catch(err){
   if(mounted.current)setSheetError(errorMessage(err));
  }finally{
   if(mounted.current)setSheetBusy(false);
  }
 },[sheetBusy,readOnly,mergeConnector]);

 const handleDisconnect=useCallback(async(connector:ConnectorView)=>{
  if(sheetBusy||readOnly)return;
  setSheetBusy(true);
  setSheetError('');
  setSheetNotice('');
  try{
   const remove=connector.source==='custom';
   const res=await apiRef.current(`connectors/${connector.id}/disconnect`,'POST',{remove});
   if(!mounted.current)return;
   if(remove){
    setConnectors(prev=>prev.filter(item=>item.id!==connector.id));
    setSelectedId(null);
   }else if(res?.connector){
    mergeConnector(res.connector as ConnectorView);
    setSheetNotice('Disconnected.');
   }else{
    setConnectors(prev=>prev.map(item=>item.id===connector.id?{...item,connected:false,configured:false,enabled:false,credentialPresent:false,pendingOAuth:false,pendingDeviceCode:undefined}:item));
    setSheetNotice('Disconnected.');
   }
   setAuthorizingId(prev=>prev===connector.id?null:prev);
   setLocalDeviceCodes(prev=>{
    if(!prev[connector.id])return prev;
    const next={...prev};
    delete next[connector.id];
    return next;
   });
  }catch(err){
   if(mounted.current)setSheetError(errorMessage(err));
  }finally{
   if(mounted.current)setSheetBusy(false);
  }
 },[sheetBusy,readOnly,mergeConnector]);

 const handleDiscover=useCallback(async(connector:ConnectorView)=>{
  if(discovering||sheetBusy)return;
  setSheetError('');
  try{
   await discoverTools(connector.id);
  }catch(err){
   if(mounted.current)setSheetError(errorMessage(err));
  }
 },[discovering,sheetBusy,discoverTools]);

 const handleToggleEnabled=useCallback(async(connector:ConnectorView)=>{
  if(sheetBusy||readOnly)return;
  setSheetBusy(true);
  setSheetError('');
  try{
   const nextEnabled=!connector.enabled;
   const res=await apiRef.current(`connectors/${connector.id}/tools`,'PUT',{
    allowedTools:connector.allowedTools,
    enabled:nextEnabled,
   });
   if(!mounted.current)return;
   if(res?.connector)mergeConnector(res.connector as ConnectorView);
   else mergeConnector({...connector,enabled:nextEnabled});
  }catch(err){
   if(mounted.current)setSheetError(errorMessage(err));
  }finally{
   if(mounted.current)setSheetBusy(false);
  }
 },[sheetBusy,readOnly,mergeConnector]);

 const handleToggleTool=useCallback(async(connector:ConnectorView,toolName:string)=>{
  if(sheetBusy||readOnly)return;
  setSheetBusy(true);
  setSheetError('');
  try{
   const has=connector.allowedTools.includes(toolName);
   const nextAllowed=has
    ?connector.allowedTools.filter(name=>name!==toolName)
    :[...connector.allowedTools,toolName];
   const res=await apiRef.current(`connectors/${connector.id}/tools`,'PUT',{
    allowedTools:nextAllowed,
    enabled:connector.enabled,
   });
   if(!mounted.current)return;
   if(res?.connector)mergeConnector(res.connector as ConnectorView);
   else mergeConnector({...connector,allowedTools:nextAllowed});
  }catch(err){
   if(mounted.current)setSheetError(errorMessage(err));
  }finally{
   if(mounted.current)setSheetBusy(false);
  }
 },[sheetBusy,readOnly,mergeConnector]);

 const handleAddCustom=useCallback(async()=>{
  if(customBusy||readOnly)return;
  const id=customId.trim().toLowerCase();
  const endpoint=customEndpoint.trim();
  const name=customName.trim();
  const apiKey=customApiKey.trim();
  if(!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)){
   setCustomError('Use a lowercase ID with letters, numbers or hyphens.');
   return;
  }
  if(!/^https?:\/\//i.test(endpoint)){
   setCustomError('Enter an absolute HTTPS endpoint URL.');
   return;
  }
  setCustomBusy(true);
  setCustomError('');
  try{
   const res=await apiRef.current(`connectors/${id}/connect`,'POST',{
    endpoint,
    ...(apiKey?{apiKey}:{}),
    ...(name?{name}:{}),
   });
   if(!mounted.current)return;
   if(res?.connector){
    const created=res.connector as ConnectorView;
    mergeConnector(created);
    if(Array.isArray(res?.discoveredTools)){
     setDiscoveredTools(prev=>({...prev,[created.id]:res.discoveredTools as DiscoveredTool[]}));
    }
    setCustomOpen(false);
    setCustomId('');
    setCustomName('');
    setCustomEndpoint('');
    setCustomApiKey('');
    if(res?.status==='authorize'&&typeof res.authorizationUrl==='string'){
     openConnectorDetail(created);
     setAuthorizingId(created.id);
     setSheetNotice('Finish sign-in in your browser, then return to Bob.');
     await Linking.openURL(res.authorizationUrl);
    }
   }else{
    await loadConnectors(true);
    setCustomOpen(false);
   }
  }catch(err){
   if(mounted.current)setCustomError(errorMessage(err));
  }finally{
   if(mounted.current)setCustomBusy(false);
  }
 },[customBusy,readOnly,customId,customEndpoint,customName,customApiKey,mergeConnector,openConnectorDetail,loadConnectors]);

 const trimmedQuery=search.trim();
 const isSearching=trimmedQuery.length>0;

 const filteredConnectors=useMemo(
  ()=>connectors.filter(item=>matchesSearch(trimmedQuery,item.name,item.tagline,item.category)),
  [connectors,trimmedQuery],
 );

 const featuredConnectors=useMemo(
  ()=>isSearching?[]:connectors.filter(item=>item.featured),
  [connectors,isSearching],
 );

 const categorizedSections=useMemo(
  ()=>CATEGORY_ORDER
   .map(cat=>({
    ...cat,
    items:filteredConnectors.filter(item=>item.category===cat.id),
   }))
   .filter(section=>section.items.length>0),
  [filteredConnectors],
 );

 const filteredDeviceItems=useMemo(
  ()=>DEVICE_CONNECTORS.filter(item=>matchesSearch(trimmedQuery,item.title,item.subtitle,'device','phone')),
  [trimmedQuery],
 );

 const connectedCloudConnectors=useMemo(
  ()=>filteredConnectors.filter(item=>item.connected),
  [filteredConnectors],
 );

 const connectedDeviceItems=useMemo(
  ()=>filteredDeviceItems.filter(item=>item.kind==='location'?!!location?.enabled:!!phoneTools?.enabled),
  [filteredDeviceItems,location?.enabled,phoneTools?.enabled],
 );

 const isDeviceActive=useCallback((item:DeviceConnectorItem)=>{
  return item.kind==='location'?!!location?.enabled:!!phoneTools?.enabled;
 },[location?.enabled,phoneTools?.enabled]);

 if(!visible)return null;

 const deviceReadiness=phoneTools?phoneToolsReadiness(phoneTools):undefined;

 return (
  <MotionSurface active={visible} style={s.screen} testID="connectors-screen">
   <SectionViewport>
    <SectionHeading title="Connectors"/>
    <SectionBody
     fadeTop={false}
     surfaceColor={colors.background}
     footer={
      <SectionActions
       overlay
       onBack={onBack}
       menu={onOpenMenu?<RoundAction label="Menu" icon={Menu} onPress={onOpenMenu}/>:undefined}
      >
       <RoundAction
        icon={RefreshCw}
        label="Refresh connectors"
        disabled={loading}
        onPress={()=>void loadConnectors()}
       />
      </SectionActions>
     }
    >
     {clearance=>(
      <ScrollView
       testID="connectors-scroll"
       style={s.scroll}
       contentContainerStyle={[s.scrollContent,{paddingBottom:clearance+28}]}
       keyboardShouldPersistTaps="handled"
       keyboardDismissMode="on-drag"
       showsVerticalScrollIndicator={false}
      >
       {/* Search bar */}
       <View testID="connectors-search-bar" style={s.searchBar}>
        <Search size={18} color={colors.muted}/>
        <TextInput
         typography="ui"
         accessibilityLabel="Search connectors"
         placeholder="Search"
         placeholderTextColor={colors.muted}
         value={search}
         onChangeText={setSearch}
         autoCapitalize="none"
         autoCorrect={false}
         returnKeyType="search"
         style={s.searchInput}
        />
        {!!search&&(
         <TouchTarget
          accessibilityRole="button"
          accessibilityLabel="Clear connector search"
          onPress={()=>setSearch('')}
          style={s.clearButton}
         >
          <X size={18} color={colors.muted}/>
         </TouchTarget>
        )}
       </View>

       {/* Muse pill segmented control */}
       <View accessibilityRole="tablist" accessibilityLabel="Connector views" style={s.pillTrack}>
        {(['available','connected'] as const).map(value=>{
         const active=tab===value;
         const label=value==='available'?'Available':'Connected';
         return (
          <TouchTarget
           key={value}
           testID={`connectors-tab-${value}`}
           accessibilityRole="tab"
           accessibilityLabel={label}
           accessibilityState={{selected:active}}
           onPress={()=>setTab(value)}
           style={[s.pillOption,active&&s.pillOptionActive]}
          >
           <Text typography="ui" style={[s.pillLabel,active&&s.pillLabelActive]}>{label}</Text>
          </TouchTarget>
         );
        })}
       </View>

       {!!error&&(
        <View style={s.errorBox}>
         <Text typography="ui" accessibilityLiveRegion="polite" style={s.errorText}>{error}</Text>
         <SectionAction label="Retry loading connectors" text="Retry" onPress={()=>void loadConnectors()}/>
        </View>
       )}

       {loading&&connectors.length===0&&(
        <View style={s.loadingBox}>
         <ActivityIndicator color={colors.accent}/>
         <Text typography="ui" style={s.caption}>Loading connectors…</Text>
        </View>
       )}

       {tab==='available'&&(
        <View testID="connectors-available-tab" style={s.sections}>
         {/* Featured section (hidden while searching) */}
         {featuredConnectors.length>0&&(
          <View testID="connectors-featured-section" style={s.sectionBlock}>
           <Text typography="ui" accessibilityRole="header" style={s.sectionHeader}>Featured</Text>
           <View style={s.groupCard}>
            {featuredConnectors.map((item,index)=>(
             <View key={item.id}>
              {index>0&&<View style={s.divider}/>}
              <TouchTarget
               testID={`featured-connector-${item.id}`}
               accessibilityRole="button"
               accessibilityLabel={`${item.name}, ${item.tagline}`}
               onPress={()=>openConnectorDetail(item)}
               style={s.featuredRow}
              >
               <View style={s.featuredText}>
                <View style={s.titleRow}>
                 <Text typography="ui" style={s.featuredTitle}>{item.name}</Text>
                 {item.connected&&<Text typography="ui" style={s.connectedPill}>Connected</Text>}
                </View>
                <Text typography="ui" numberOfLines={2} style={s.featuredTagline}>{item.tagline}</Text>
               </View>
               <BrandBadge connector={item} size={44} radius={12}/>
              </TouchTarget>
             </View>
            ))}
           </View>
          </View>
         )}

         {/* Categorized sections */}
         {categorizedSections.map(section=>{
          const expanded=!!expandedCategories[section.id]||isSearching;
          const canExpand=section.items.length>COLLAPSED_CATEGORY_LIMIT&&!isSearching;
          const visibleItems=expanded?section.items:section.items.slice(0,COLLAPSED_CATEGORY_LIMIT);
          return (
           <View key={section.id} testID={`connectors-category-${section.id}`} style={s.sectionBlock}>
            <View style={s.sectionHeaderRow}>
             <Text typography="ui" accessibilityRole="header" style={s.sectionHeader}>{section.title}</Text>
             {canExpand&&(
              <TouchTarget
               accessibilityRole="button"
               accessibilityLabel={expanded?`Show fewer ${section.title}`:`See all ${section.title}`}
               onPress={()=>setExpandedCategories(prev=>({...prev,[section.id]:!prev[section.id]}))}
               style={s.seeAllButton}
              >
               <Text typography="ui" style={s.seeAllText}>{expanded?'Show less':'See all'}</Text>
               <ChevronRight size={15} color={colors.muted}/>
              </TouchTarget>
             )}
            </View>
            <View style={s.groupCard}>
             {visibleItems.map((item,index)=>(
              <View key={item.id}>
               {index>0&&<View style={s.divider}/>}
               <TouchTarget
                testID={`connector-row-${item.id}`}
                accessibilityRole="button"
                accessibilityLabel={`${item.name}, ${item.connected?'View':'Connect'}`}
                onPress={()=>openConnectorDetail(item)}
                style={s.compactRow}
               >
                <BrandBadge connector={item} size={34} radius={9}/>
                <Text typography="ui" numberOfLines={1} style={s.rowName}>{item.name}</Text>
                <Text typography="ui" style={s.actionLink}>{item.connected?'View':'Connect'}</Text>
               </TouchTarget>
              </View>
             ))}
            </View>
           </View>
          );
         })}

         {/* From this device section */}
         {filteredDeviceItems.length>0&&(
          <View testID="connectors-device-section" style={s.sectionBlock}>
           <Text typography="ui" accessibilityRole="header" style={s.sectionHeader}>From this device</Text>
           <View style={s.groupCard}>
            {filteredDeviceItems.map((item,index)=>{
             const Icon=item.icon;
             const active=isDeviceActive(item);
             return (
              <View key={item.id}>
               {index>0&&<View style={s.divider}/>}
               <TouchTarget
                testID={`device-connector-${item.id}`}
                accessibilityRole="button"
                accessibilityLabel={`${item.title}, From this device, View`}
                onPress={()=>setSelectedDevice(item)}
                style={s.compactRow}
               >
                <View accessible={false} importantForAccessibility="no-hide-descendants" style={s.deviceBadge}>
                 <Icon size={18} color={colors.foreground}/>
                </View>
                <View style={s.deviceText}>
                 <Text typography="ui" style={s.rowName}>{item.title}</Text>
                 <Text typography="ui" style={s.deviceSubtitle}>
                  {active?'From this device · On':'From this device'}
                 </Text>
                </View>
                <Text typography="ui" style={s.actionLink}>View</Text>
               </TouchTarget>
              </View>
             );
            })}
           </View>
          </View>
         )}

         {isSearching&&categorizedSections.length===0&&filteredDeviceItems.length===0&&(
          <EmptyState
           icon={Search}
           title="No matching connectors"
           description={`Nothing matched “${trimmedQuery}”.`}
          />
         )}

         {/* Add custom MCP server button */}
         {!readOnly&&(
          <TouchTarget
           testID="add-custom-mcp-button"
           accessibilityRole="button"
           accessibilityLabel="Add custom MCP server"
           onPress={()=>{setCustomError('');setCustomOpen(true);}}
           style={s.addCustomButton}
          >
           <Plus size={18} color={colors.foreground}/>
           <Text typography="ui" style={s.addCustomText}>Add custom MCP server</Text>
          </TouchTarget>
         )}
        </View>
       )}

       {tab==='connected'&&(
        <View testID="connectors-connected-tab" style={s.sections}>
         {connectedCloudConnectors.length>0&&(
          <View style={s.sectionBlock}>
           <Text typography="ui" accessibilityRole="header" style={s.sectionHeader}>Apps &amp; servers</Text>
           <View style={s.groupCard}>
            {connectedCloudConnectors.map((item,index)=>(
             <View key={item.id}>
              {index>0&&<View style={s.divider}/>}
              <TouchTarget
               testID={`connected-connector-${item.id}`}
               accessibilityRole="button"
               accessibilityLabel={`${item.name}, View`}
               onPress={()=>openConnectorDetail(item)}
               style={s.compactRow}
              >
               <BrandBadge connector={item} size={34} radius={9}/>
               <View style={s.deviceText}>
                <Text typography="ui" numberOfLines={1} style={s.rowName}>{item.name}</Text>
                <Text typography="ui" style={s.deviceSubtitle}>
                 {item.enabled?`${authTypeLabel(item.authType)} · Enabled`:'Disabled'}
                </Text>
               </View>
               <Text typography="ui" style={s.actionLink}>View</Text>
              </TouchTarget>
             </View>
            ))}
           </View>
          </View>
         )}

         {connectedDeviceItems.length>0&&(
          <View style={s.sectionBlock}>
           <Text typography="ui" accessibilityRole="header" style={s.sectionHeader}>From this device</Text>
           <View style={s.groupCard}>
            {connectedDeviceItems.map((item,index)=>{
             const Icon=item.icon;
             return (
              <View key={item.id}>
               {index>0&&<View style={s.divider}/>}
               <TouchTarget
                testID={`connected-device-${item.id}`}
                accessibilityRole="button"
                accessibilityLabel={`${item.title}, From this device, View`}
                onPress={()=>setSelectedDevice(item)}
                style={s.compactRow}
               >
                <View accessible={false} importantForAccessibility="no-hide-descendants" style={s.deviceBadge}>
                 <Icon size={18} color={colors.foreground}/>
                </View>
                <View style={s.deviceText}>
                 <Text typography="ui" style={s.rowName}>{item.title}</Text>
                 <Text typography="ui" style={s.deviceSubtitle}>From this device · On</Text>
                </View>
                <Text typography="ui" style={s.actionLink}>View</Text>
               </TouchTarget>
              </View>
             );
            })}
           </View>
          </View>
         )}

         {connectedCloudConnectors.length===0&&connectedDeviceItems.length===0&&(
          <EmptyState
           icon={Plug}
           title={isSearching?'No matching connected connectors':'Nothing connected yet'}
           description={
            isSearching
             ?`No connected integrations matched “${trimmedQuery}”.`
             :'Connect a cloud app, MCP server, or device capability from Available.'
           }
          />
         )}
        </View>
       )}
      </ScrollView>
     )}
    </SectionBody>
   </SectionViewport>

   {/* Connector Detail / Connect Sheet */}
   <Modal
    visible={!!selectedConnector}
    transparent
    animationType="fade"
    onRequestClose={closeConnectorDetail}
   >
    <MenuTheme>
     <View style={s.modalBackdrop}>
      <Pressable
       accessibilityRole="button"
       accessibilityLabel="Close connector details"
       onPress={closeConnectorDetail}
       style={StyleSheet.absoluteFill}
      />
      {selectedConnector&&(()=>{
       const isAuthorizing=authorizingId===selectedConnector.id||!!selectedConnector.pendingOAuth||!!activePendingDeviceCode;
       const statusLabel=selectedConnector.connected
        ?'Connected'
        :isAuthorizing
        ?'Authorizing…'
        :'Not connected';
       const knownTools:DiscoveredTool[]=discoveredTools[selectedConnector.id]??
        selectedConnector.allowedTools.map(name=>({name}));
       return (
        <View testID="connector-detail-sheet" accessibilityViewIsModal style={s.sheet}>
         <View style={s.sheetHeader}>
          <BrandBadge connector={selectedConnector} size={44} radius={12}/>
          <View style={s.sheetHeaderText}>
           <View style={s.titleRow}>
            <Text typography="ui" accessibilityRole="header" style={s.sheetTitle}>{selectedConnector.name}</Text>
            <View style={[s.statusPill,selectedConnector.connected&&s.statusPillConnected]}>
             <Text typography="ui" style={[s.statusPillText,selectedConnector.connected&&s.statusPillTextConnected]}>
              {statusLabel}
             </Text>
            </View>
           </View>
           <Text typography="ui" style={s.caption}>{selectedConnector.tagline}</Text>
          </View>
          <TouchTarget
           accessibilityRole="button"
           accessibilityLabel="Dismiss connector details"
           onPress={closeConnectorDetail}
           style={s.closeButton}
          >
           <X size={20} color={colors.foreground}/>
          </TouchTarget>
         </View>

         <ScrollView
          style={s.sheetScroll}
          contentContainerStyle={s.sheetBody}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
         >
          {!!sheetError&&(
           <Text typography="ui" accessibilityLiveRegion="polite" style={s.errorText}>{sheetError}</Text>
          )}
          {!!sheetNotice&&(
           <Text typography="ui" accessibilityLiveRegion="polite" style={s.noticeText}>{sheetNotice}</Text>
          )}

          {!selectedConnector.connected?(
           <View style={s.sheetSection}>
            {selectedConnector.authKind==='oauth'&&(
             <>
              {isAuthorizing&&(
               <Text typography="ui" style={s.caption}>
                Finish sign-in in your browser, then return to Bob.
               </Text>
              )}
              <SectionAction
               label={`Connect ${selectedConnector.name}`}
               text={isAuthorizing?'Continue sign-in':'Connect'}
               primary
               busy={sheetBusy}
               disabled={readOnly}
               onPress={()=>void handleConnect(selectedConnector)}
              />
              <TouchTarget
               accessibilityRole="button"
               accessibilityLabel="Use API token instead"
               accessibilityState={{expanded:showTokenFallback}}
               onPress={()=>setShowTokenFallback(prev=>!prev)}
               style={s.disclosureRow}
              >
               <Text typography="ui" style={s.disclosureText}>Use API token instead</Text>
               {showTokenFallback?<ChevronDown size={16} color={colors.muted}/>:<ChevronRight size={16} color={colors.muted}/>}
              </TouchTarget>
              {showTokenFallback&&(
               <View style={s.fieldGroup}>
                <Text typography="ui" style={s.fieldLabel}>{selectedConnector.keyLabel||'API token'}</Text>
                <TextInput
                 typography="ui"
                 accessibilityLabel={selectedConnector.keyLabel||'API token'}
                 placeholder={selectedConnector.keyHint||'Paste token'}
                 placeholderTextColor={colors.muted}
                 value={apiKeyDraft}
                 onChangeText={setApiKeyDraft}
                 secureTextEntry
                 autoCapitalize="none"
                 autoCorrect={false}
                 style={s.input}
                />
                <SectionAction
                 label={`Connect ${selectedConnector.name} with token`}
                 text="Connect with token"
                 busy={sheetBusy}
                 disabled={readOnly}
                 onPress={()=>void handleConnect(selectedConnector,{useToken:true})}
                />
               </View>
              )}
             </>
            )}

            {selectedConnector.authKind==='device_code'&&(
             activePendingDeviceCode?(
              <View testID="device-code-card" style={s.deviceCodeCard}>
               <Text typography="ui" style={s.fieldLabel}>Sign-in code</Text>
               <Text typography="mono" testID="device-code-value" style={s.deviceCodeValue}>
                {activePendingDeviceCode.userCode}
               </Text>
               <SectionAction
                label="Copy code & open browser"
                text="Copy code & open browser"
                primary
                busy={sheetBusy}
                disabled={readOnly}
                onPress={()=>void handleCopyAndOpenDeviceCode(activePendingDeviceCode)}
               />
               <View style={s.deviceCodeStatusRow}>
                <ActivityIndicator size="small" color={colors.accent}/>
                <Text typography="ui" style={s.caption}>Waiting for approval…</Text>
               </View>
               <SectionAction
                label="Cancel sign-in"
                text="Cancel"
                disabled={sheetBusy||readOnly}
                onPress={()=>void handleCancelDeviceCode(selectedConnector)}
               />
              </View>
             ):selectedConnector.deviceCodeReady?(
              <>
               <SectionAction
                label="Sign in with a code"
                text="Sign in with a code"
                primary
                busy={sheetBusy}
                disabled={readOnly}
                onPress={()=>void handleConnect(selectedConnector,{mode:'device_code'})}
               />
               <TouchTarget
                accessibilityRole="button"
                accessibilityLabel="Use API token instead"
                accessibilityState={{expanded:showTokenFallback}}
                onPress={()=>setShowTokenFallback(prev=>!prev)}
                style={s.disclosureRow}
               >
                <Text typography="ui" style={s.disclosureText}>Use API token instead</Text>
                {showTokenFallback?<ChevronDown size={16} color={colors.muted}/>:<ChevronRight size={16} color={colors.muted}/>}
               </TouchTarget>
               {showTokenFallback&&(
                <View style={s.fieldGroup}>
                 <Text typography="ui" style={s.fieldLabel}>{selectedConnector.keyLabel||'API token'}</Text>
                 <TextInput
                  typography="ui"
                  accessibilityLabel={selectedConnector.keyLabel||'API token'}
                  placeholder={selectedConnector.keyHint||'Paste token'}
                  placeholderTextColor={colors.muted}
                  value={apiKeyDraft}
                  onChangeText={setApiKeyDraft}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={s.input}
                 />
                 <SectionAction
                  label={`Connect ${selectedConnector.name} with token`}
                  text="Connect with token"
                  busy={sheetBusy}
                  disabled={readOnly}
                  onPress={()=>void handleConnect(selectedConnector,{useToken:true})}
                 />
                </View>
               )}
              </>
             ):(
              <View style={s.fieldGroup}>
               <Text typography="ui" style={s.fieldLabel}>{selectedConnector.keyLabel||'API token'}</Text>
               <TextInput
                typography="ui"
                accessibilityLabel={selectedConnector.keyLabel||'API token'}
                placeholder={selectedConnector.keyHint||'Paste token'}
                placeholderTextColor={colors.muted}
                value={apiKeyDraft}
                onChangeText={setApiKeyDraft}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                style={s.input}
               />
               <SectionAction
                label={`Connect ${selectedConnector.name}`}
                text="Connect"
                primary
                busy={sheetBusy}
                disabled={readOnly}
                onPress={()=>void handleConnect(selectedConnector,{useToken:true})}
               />
               <Text typography="ui" style={s.caption}>
                Set BOB_GITHUB_CLIENT_ID on the Bob server to enable one-tap sign-in with a code.
               </Text>
              </View>
             )
            )}

            {selectedConnector.authKind==='api_key'&&(
             <View style={s.fieldGroup}>
              <Text typography="ui" style={s.fieldLabel}>{selectedConnector.keyLabel||'API key'}</Text>
              <TextInput
               typography="ui"
               accessibilityLabel={selectedConnector.keyLabel||'API key'}
               placeholder={selectedConnector.keyHint||'Enter API key'}
               placeholderTextColor={colors.muted}
               value={apiKeyDraft}
               onChangeText={setApiKeyDraft}
               secureTextEntry
               autoCapitalize="none"
               autoCorrect={false}
               style={s.input}
              />
              <Text typography="ui" style={s.fieldLabel}>Endpoint (optional)</Text>
              <TextInput
               typography="mono"
               accessibilityLabel="Endpoint URL"
               placeholder={selectedConnector.endpoint}
               placeholderTextColor={colors.muted}
               value={endpointDraft}
               onChangeText={setEndpointDraft}
               autoCapitalize="none"
               autoCorrect={false}
               style={s.input}
              />
              <SectionAction
               label={`Connect ${selectedConnector.name}`}
               text="Connect"
               primary
               busy={sheetBusy}
               disabled={readOnly}
               onPress={()=>void handleConnect(selectedConnector)}
              />
             </View>
            )}

            {selectedConnector.authKind==='none'&&(
             <View style={s.fieldGroup}>
              <Text typography="mono" style={s.caption}>{selectedConnector.endpoint}</Text>
              <SectionAction
               label={`Connect ${selectedConnector.name}`}
               text="Connect"
               primary
               busy={sheetBusy}
               disabled={readOnly}
               onPress={()=>void handleConnect(selectedConnector)}
              />
             </View>
            )}
           </View>
          ):(
           <View style={s.sheetSection}>
            <View style={s.metaCard}>
             <View style={s.metaRow}>
              <Text typography="ui" style={s.metaLabel}>Endpoint</Text>
              <Text typography="mono" numberOfLines={2} style={s.metaValue}>{selectedConnector.endpoint}</Text>
             </View>
             <View style={s.divider}/>
             <View style={s.metaRow}>
              <Text typography="ui" style={s.metaLabel}>Auth</Text>
              <Text typography="ui" style={s.metaValue}>{authTypeLabel(selectedConnector.authType)}</Text>
             </View>
             <View style={s.divider}/>
             <TouchTarget
              testID="connector-enable-toggle"
              accessibilityRole="switch"
              accessibilityLabel={`Enable ${selectedConnector.name}`}
              accessibilityState={{checked:selectedConnector.enabled,disabled:sheetBusy||readOnly}}
              disabled={sheetBusy||readOnly}
              onPress={()=>void handleToggleEnabled(selectedConnector)}
              style={s.metaRow}
             >
              <Text typography="ui" style={s.metaLabel}>Enabled</Text>
              <View style={[s.switchTrack,{backgroundColor:selectedConnector.enabled?colors.accent:colors.border,alignItems:selectedConnector.enabled?'flex-end':'flex-start'}]}>
               <View style={[s.switchThumb,{backgroundColor:selectedConnector.enabled?colors.onAccent:colors.foreground}]}/>
              </View>
             </TouchTarget>
            </View>

            {/* Discovered tools allowlist */}
            <View style={s.toolsHeader}>
             <Text typography="ui" accessibilityRole="header" style={s.sectionHeader}>Allowed tools</Text>
             <SectionAction
              label="Refresh tools"
              text="Refresh tools"
              busy={discovering}
              disabled={sheetBusy}
              onPress={()=>void handleDiscover(selectedConnector)}
             />
            </View>

            {knownTools.length>0?(
             <View style={s.groupCard}>
              {knownTools.map((tool,index)=>{
               const allowed=selectedConnector.allowedTools.includes(tool.name);
               return (
                <View key={tool.name}>
                 {index>0&&<View style={s.divider}/>}
                 <TouchTarget
                  testID={`connector-tool-${tool.name}`}
                  accessibilityRole="switch"
                  accessibilityLabel={`Allow tool ${tool.name}`}
                  accessibilityState={{checked:allowed,disabled:sheetBusy||readOnly}}
                  disabled={sheetBusy||readOnly}
                  onPress={()=>void handleToggleTool(selectedConnector,tool.name)}
                  style={s.toolRow}
                 >
                  <View style={s.deviceText}>
                   <Text typography="mono" style={s.toolName}>{tool.name}</Text>
                   {!!tool.description&&<Text typography="ui" numberOfLines={2} style={s.deviceSubtitle}>{tool.description}</Text>}
                  </View>
                  <View style={[s.checkCircle,allowed&&{backgroundColor:colors.accent,borderColor:colors.accent}]}>
                   {allowed&&<Check size={14} color={colors.onAccent}/>}
                  </View>
                 </TouchTarget>
                </View>
               );
              })}
             </View>
            ):(
             <Text typography="ui" style={s.caption}>Tap Refresh tools to discover available tools from this connector.</Text>
            )}

            <View style={s.disconnectBox}>
             <SectionAction
              label={`Disconnect ${selectedConnector.name}`}
              text="Disconnect"
              busy={sheetBusy}
              disabled={readOnly}
              onPress={()=>void handleDisconnect(selectedConnector)}
             />
            </View>
           </View>
          )}
         </ScrollView>
        </View>
       );
      })()}
     </View>
    </MenuTheme>
   </Modal>

   {/* Device Connector Sheet */}
   <Modal
    visible={!!selectedDevice}
    transparent
    animationType="fade"
    onRequestClose={()=>setSelectedDevice(null)}
   >
    <MenuTheme>
     <View style={s.modalBackdrop}>
      <Pressable
       accessibilityRole="button"
       accessibilityLabel="Close device connector details"
       onPress={()=>setSelectedDevice(null)}
       style={StyleSheet.absoluteFill}
      />
      {selectedDevice&&(()=>{
       const Icon=selectedDevice.icon;
       const isLoc=selectedDevice.kind==='location';
       const enabled=isLoc?!!location?.enabled:!!phoneTools?.enabled;
       const busy=isLoc?!!location?.busy:!!phoneTools?.busy;
       const supported=isLoc?!!location?.supported:!!phoneTools?.supported;
       const err=isLoc?location?.error:phoneTools?.error;
       return (
        <View testID="device-connector-sheet" accessibilityViewIsModal style={s.sheet}>
         <View style={s.sheetHeader}>
          <View style={s.deviceBadgeLarge}>
           <Icon size={22} color={colors.foreground}/>
          </View>
          <View style={s.sheetHeaderText}>
           <View style={s.titleRow}>
            <Text typography="ui" accessibilityRole="header" style={s.sheetTitle}>{selectedDevice.title}</Text>
            <View style={[s.statusPill,enabled&&s.statusPillConnected]}>
             <Text typography="ui" style={[s.statusPillText,enabled&&s.statusPillTextConnected]}>
              {enabled?'On':'Off'}
             </Text>
            </View>
           </View>
           <Text typography="ui" style={s.caption}>From this device</Text>
          </View>
          <TouchTarget
           accessibilityRole="button"
           accessibilityLabel="Dismiss device connector details"
           onPress={()=>setSelectedDevice(null)}
           style={s.closeButton}
          >
           <X size={20} color={colors.foreground}/>
          </TouchTarget>
         </View>

         <ScrollView style={s.sheetScroll} contentContainerStyle={s.sheetBody} showsVerticalScrollIndicator={false}>
          <Text typography="ui" style={s.caption}>
           {isLoc
            ?'Fresh fixes on request when Bob needs your location. Coordinates stay in your workstation chat history.'
            :'Phone tools run on this device while Bob is open in the foreground. They pause when Bob is backgrounded or locked.'}
          </Text>

          {!isLoc&&phoneTools&&(
           <View style={s.metaCard}>
            <View style={s.metaRow}>
             <Text typography="ui" style={s.metaLabel}>Android permissions</Text>
             <Text typography="ui" style={s.metaValue}>{phoneTools.permissions}</Text>
            </View>
            {deviceReadiness?.permissionItems&&deviceReadiness.permissionItems.length>0&&(
             <>
              <View style={s.divider}/>
              <View style={s.permList}>
               {deviceReadiness.permissionItems.map(item=>(
                <Text key={item.key} typography="ui" style={s.caption}>
                 {item.label}: {item.granted?'Allowed':'Not allowed'}
                </Text>
               ))}
              </View>
             </>
            )}
           </View>
          )}

          {!!err&&<Text typography="ui" accessibilityLiveRegion="polite" style={s.errorText}>{err}</Text>}

          <View style={s.deviceActions}>
           <SectionAction
            label={isLoc?(enabled?'Disable automatic location':'Enable automatic location'):(enabled?'Disable phone tools':'Enable phone tools')}
            text={isLoc?(enabled?'Turn off location':'Turn on location'):(enabled?'Turn off phone tools':'Turn on phone tools')}
            primary={!enabled}
            busy={busy}
            disabled={!supported||readOnly}
            onPress={()=>{void (isLoc?location?.toggle():phoneTools?.toggle());}}
           />
           {!isLoc&&phoneTools?.supported&&(
            <SectionAction
             label="Request permissions"
             text="Request permissions"
             disabled={busy}
             onPress={()=>{void phoneTools.requestPermissions();}}
            />
           )}
           {onOpenPhoneSettings&&(
            <TouchTarget
             accessibilityRole="button"
             accessibilityLabel="Open Phone & location settings"
             onPress={()=>{setSelectedDevice(null);onOpenPhoneSettings();}}
             style={s.settingsLink}
            >
             <SlidersHorizontal size={17} color={colors.foreground}/>
             <Text typography="ui" style={s.settingsLinkText}>Open Phone &amp; location settings</Text>
             <ChevronRight size={17} color={colors.muted}/>
            </TouchTarget>
           )}
          </View>
         </ScrollView>
        </View>
       );
      })()}
     </View>
    </MenuTheme>
   </Modal>

   {/* Add Custom MCP Server Modal */}
   <Modal
    visible={customOpen}
    transparent
    animationType="fade"
    onRequestClose={()=>setCustomOpen(false)}
   >
    <MenuTheme>
     <View style={s.modalBackdrop}>
      <Pressable
       accessibilityRole="button"
       accessibilityLabel="Close custom MCP server modal"
       onPress={()=>setCustomOpen(false)}
       style={StyleSheet.absoluteFill}
      />
      <View testID="custom-mcp-modal" accessibilityViewIsModal style={s.sheet}>
       <View style={s.sheetHeader}>
        <View style={s.deviceBadgeLarge}>
         <ShieldCheck size={22} color={colors.foreground}/>
        </View>
        <View style={s.sheetHeaderText}>
         <Text typography="ui" accessibilityRole="header" style={s.sheetTitle}>Add custom MCP server</Text>
         <Text typography="ui" style={s.caption}>Connect any HTTPS MCP server to your workstation.</Text>
        </View>
        <TouchTarget
         accessibilityRole="button"
         accessibilityLabel="Dismiss custom MCP modal"
         onPress={()=>setCustomOpen(false)}
         style={s.closeButton}
        >
         <X size={20} color={colors.foreground}/>
        </TouchTarget>
       </View>

       <ScrollView style={s.sheetScroll} contentContainerStyle={s.sheetBody} keyboardShouldPersistTaps="handled">
        <View style={s.fieldGroup}>
         <Text typography="ui" style={s.fieldLabel}>Server ID</Text>
         <TextInput
          typography="ui"
          accessibilityLabel="Custom MCP server ID"
          placeholder="my-server"
          placeholderTextColor={colors.muted}
          value={customId}
          onChangeText={setCustomId}
          autoCapitalize="none"
          autoCorrect={false}
          style={s.input}
         />
         <Text typography="ui" style={s.fieldLabel}>Display name (optional)</Text>
         <TextInput
          typography="ui"
          accessibilityLabel="Custom MCP display name"
          placeholder="My Server"
          placeholderTextColor={colors.muted}
          value={customName}
          onChangeText={setCustomName}
          style={s.input}
         />
         <Text typography="ui" style={s.fieldLabel}>HTTPS endpoint</Text>
         <TextInput
          typography="mono"
          accessibilityLabel="Custom MCP HTTPS endpoint"
          placeholder="https://example.com/mcp"
          placeholderTextColor={colors.muted}
          value={customEndpoint}
          onChangeText={setCustomEndpoint}
          autoCapitalize="none"
          autoCorrect={false}
          style={s.input}
         />
         <Text typography="ui" style={s.fieldLabel}>API token (optional)</Text>
         <TextInput
          typography="ui"
          accessibilityLabel="Custom MCP API token"
          placeholder="Optional bearer token"
          placeholderTextColor={colors.muted}
          value={customApiKey}
          onChangeText={setCustomApiKey}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          style={s.input}
         />
        </View>
        {!!customError&&<Text typography="ui" accessibilityLiveRegion="polite" style={s.errorText}>{customError}</Text>}
        <View style={s.modalActions}>
         <SectionAction label="Cancel custom MCP" text="Cancel" onPress={()=>setCustomOpen(false)}/>
         <SectionAction label="Connect custom MCP server" text="Connect" primary busy={customBusy} onPress={()=>void handleAddCustom()}/>
        </View>
       </ScrollView>
      </View>
     </View>
    </MenuTheme>
   </Modal>
  </MotionSurface>
 );
}

export const ConnectorsScreen=withMenuTheme(ConnectorsScreenContent);

const stylesTheme=themed(({colors,menuChrome,shadows})=>StyleSheet.create({
 screen:{...StyleSheet.absoluteFill,backgroundColor:colors.background,zIndex:25},
 scroll:{flex:1},
 scrollContent:{paddingHorizontal:16,paddingTop:8,gap:18},
 searchBar:{
  flexDirection:'row',
  alignItems:'center',
  gap:10,
  paddingLeft:14,
  paddingRight:6,
  minHeight:48,
  borderRadius:24,
  backgroundColor:colors.surface,
  borderWidth:StyleSheet.hairlineWidth,
  borderColor:colors.subtle,
 },
 searchInput:{
  flex:1,
  minWidth:0,
  minHeight:44,
  paddingVertical:8,
  fontSize:16,
  lineHeight:22,
  color:colors.foreground,
 },
 clearButton:{width:40,height:40,minWidth:40,minHeight:40,alignItems:'center',justifyContent:'center'},
 pillTrack:{
  flexDirection:'row',
  padding:4,
  borderRadius:999,
  backgroundColor:colors.panel,
  borderWidth:StyleSheet.hairlineWidth,
  borderColor:colors.subtle,
  gap:4,
 },
 pillOption:{
  flex:1,
  minHeight:40,
  borderRadius:999,
  alignItems:'center',
  justifyContent:'center',
  paddingHorizontal:12,
  paddingVertical:8,
 },
 pillOptionActive:{
  ...shadows.floating,
  backgroundColor:colors.selectedSurface,
 },
 pillLabel:{fontSize:14,lineHeight:20,fontWeight:'600',color:colors.muted},
 pillLabelActive:{color:colors.foreground},
 sections:{gap:22},
 sectionBlock:{gap:8},
 sectionHeaderRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:4},
 sectionHeader:{fontSize:14,lineHeight:20,fontWeight:'600',color:colors.muted,paddingHorizontal:4},
 seeAllButton:{flexDirection:'row',alignItems:'center',gap:2,minHeight:36,paddingHorizontal:6},
 seeAllText:{fontSize:13,lineHeight:18,fontWeight:'500',color:colors.muted},
 groupCard:{
  borderRadius:menuRadii.card,
  backgroundColor:colors.surface,
  borderWidth:StyleSheet.hairlineWidth,
  borderColor:colors.subtle,
  overflow:'hidden',
 },
 divider:{height:StyleSheet.hairlineWidth,backgroundColor:colors.subtle,marginHorizontal:14},
 featuredRow:{
  flexDirection:'row',
  alignItems:'center',
  gap:14,
  paddingHorizontal:16,
  paddingVertical:14,
  minHeight:72,
 },
 featuredText:{flex:1,minWidth:0,gap:4},
 titleRow:{flexDirection:'row',alignItems:'center',gap:8,flexWrap:'wrap'},
 featuredTitle:{fontSize:16,lineHeight:22,fontWeight:'600',color:colors.foreground},
 featuredTagline:{fontSize:13,lineHeight:19,color:colors.muted},
 connectedPill:{
  fontSize:11,
  lineHeight:16,
  fontWeight:'600',
  color:colors.accent,
  paddingHorizontal:7,
  paddingVertical:1,
  borderRadius:999,
  backgroundColor:colors.selectedSurface,
 },
 compactRow:{
  flexDirection:'row',
  alignItems:'center',
  gap:12,
  paddingHorizontal:14,
  paddingVertical:11,
  minHeight:56,
 },
 rowName:{flex:1,minWidth:0,fontSize:15,lineHeight:21,fontWeight:'500',color:colors.foreground},
 actionLink:{fontSize:14,lineHeight:20,fontWeight:'600',color:colors.accent,paddingLeft:8},
 deviceBadge:{
  width:34,
  height:34,
  borderRadius:9,
  backgroundColor:colors.iconSurface,
  alignItems:'center',
  justifyContent:'center',
  flexShrink:0,
 },
 deviceBadgeLarge:{
  width:44,
  height:44,
  borderRadius:12,
  backgroundColor:colors.iconSurface,
  alignItems:'center',
  justifyContent:'center',
  flexShrink:0,
 },
 deviceText:{flex:1,minWidth:0,gap:2},
 deviceSubtitle:{fontSize:12,lineHeight:17,color:colors.muted},
 addCustomButton:{
  flexDirection:'row',
  alignItems:'center',
  justifyContent:'center',
  gap:8,
  minHeight:50,
  borderRadius:menuRadii.card,
  backgroundColor:colors.panel,
  borderWidth:StyleSheet.hairlineWidth,
  borderColor:colors.border,
  paddingHorizontal:16,
  paddingVertical:12,
 },
 addCustomText:{fontSize:15,lineHeight:20,fontWeight:'600',color:colors.foreground},
 loadingBox:{paddingVertical:32,alignItems:'center',gap:10},
 errorBox:{
  padding:14,
  borderRadius:menuRadii.card,
  backgroundColor:colors.panel,
  borderWidth:StyleSheet.hairlineWidth,
  borderColor:colors.subtle,
  gap:10,
 },
 errorText:{fontSize:13,lineHeight:19,color:colors.danger},
 noticeText:{fontSize:13,lineHeight:19,color:colors.foreground},
 caption:{fontSize:13,lineHeight:19,color:colors.muted},
 modalBackdrop:{
  flex:1,
  justifyContent:'flex-end',
  backgroundColor:'#00000066',
 },
 sheet:{
  ...shadows.popup,
  maxHeight:'86%',
  backgroundColor:colors.background,
  borderTopLeftRadius:20,
  borderTopRightRadius:20,
  borderWidth:StyleSheet.hairlineWidth,
  borderColor:colors.subtle,
  paddingBottom:16,
 },
 sheetHeader:{
  flexDirection:'row',
  alignItems:'flex-start',
  gap:12,
  paddingHorizontal:16,
  paddingTop:18,
  paddingBottom:12,
  borderBottomWidth:StyleSheet.hairlineWidth,
  borderBottomColor:colors.subtle,
 },
 sheetHeaderText:{flex:1,minWidth:0,gap:4},
 sheetTitle:{fontSize:18,lineHeight:24,fontWeight:'600',color:colors.foreground},
 closeButton:{width:40,height:40,minWidth:40,minHeight:40,alignItems:'center',justifyContent:'center'},
 statusPill:{
  paddingHorizontal:8,
  paddingVertical:2,
  borderRadius:999,
  backgroundColor:colors.panel,
  borderWidth:StyleSheet.hairlineWidth,
  borderColor:colors.subtle,
 },
 statusPillConnected:{backgroundColor:colors.selectedSurface,borderColor:colors.selectedBorder},
 statusPillText:{fontSize:11,lineHeight:16,fontWeight:'600',color:colors.muted},
 statusPillTextConnected:{color:colors.foreground},
 sheetScroll:{flexGrow:0,flexShrink:1},
 sheetBody:{padding:16,gap:14},
 sheetSection:{gap:12},
 fieldGroup:{gap:8},
 fieldLabel:{fontSize:13,lineHeight:18,fontWeight:'600',color:colors.muted},
 input:{...menuChrome.input,minHeight:48,paddingHorizontal:12,paddingVertical:10,fontSize:15,lineHeight:22,color:colors.foreground},
 disclosureRow:{
  flexDirection:'row',
  alignItems:'center',
  justifyContent:'space-between',
  minHeight:44,
  paddingVertical:6,
 },
 disclosureText:{fontSize:14,lineHeight:20,fontWeight:'500',color:colors.muted},
 deviceCodeCard:{
  borderRadius:menuRadii.card,
  backgroundColor:colors.surface,
  borderWidth:StyleSheet.hairlineWidth,
  borderColor:colors.subtle,
  padding:16,
  gap:12,
 },
 deviceCodeValue:{
  fontSize:28,
  lineHeight:34,
  fontWeight:'700',
  letterSpacing:3,
  textAlign:'center',
  color:colors.foreground,
  paddingVertical:8,
 },
 deviceCodeStatusRow:{
  flexDirection:'row',
  alignItems:'center',
  justifyContent:'center',
  gap:8,
  paddingVertical:2,
 },
 metaCard:{
  borderRadius:menuRadii.card,
  backgroundColor:colors.surface,
  borderWidth:StyleSheet.hairlineWidth,
  borderColor:colors.subtle,
  overflow:'hidden',
 },
 metaRow:{
  flexDirection:'row',
  alignItems:'center',
  justifyContent:'space-between',
  gap:12,
  paddingHorizontal:14,
  paddingVertical:12,
  minHeight:48,
 },
 metaLabel:{fontSize:14,lineHeight:20,color:colors.muted,fontWeight:'500'},
 metaValue:{flex:1,textAlign:'right',fontSize:13,lineHeight:19,color:colors.foreground},
 switchTrack:{width:44,height:28,borderRadius:14,padding:3,justifyContent:'center'},
 switchThumb:{width:22,height:22,borderRadius:11},
 toolsHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10,paddingTop:4},
 toolRow:{
  flexDirection:'row',
  alignItems:'center',
  gap:12,
  paddingHorizontal:14,
  paddingVertical:11,
  minHeight:50,
 },
 toolName:{fontSize:13,lineHeight:19,color:colors.foreground},
 checkCircle:{
  width:24,
  height:24,
  borderRadius:12,
  borderWidth:1.5,
  borderColor:colors.border,
  alignItems:'center',
  justifyContent:'center',
 },
 disconnectBox:{paddingTop:6},
 permList:{paddingHorizontal:14,paddingVertical:10,gap:4},
 deviceActions:{gap:10,paddingTop:4},
 settingsLink:{
  flexDirection:'row',
  alignItems:'center',
  gap:10,
  minHeight:48,
  paddingHorizontal:14,
  paddingVertical:11,
  borderRadius:menuRadii.control,
  backgroundColor:colors.surface,
  borderWidth:StyleSheet.hairlineWidth,
  borderColor:colors.subtle,
 },
 settingsLinkText:{flex:1,fontSize:14,lineHeight:20,fontWeight:'500',color:colors.foreground},
 modalActions:{flexDirection:'row',justifyContent:'flex-end',gap:10,paddingTop:6},
}));
