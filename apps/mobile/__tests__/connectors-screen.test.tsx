jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-svg',()=>{
 const React=require('react');
 const comp=(name:string)=>(props:any)=>React.createElement(name,props,props.children);
 return new Proxy({__esModule:true,default:comp('Svg')},{
  get:(target,name:string)=>name in target?(target as any)[name]:comp(String(name)),
 });
});
jest.mock('react-native-safe-area-context',()=>({SafeAreaView:require('react-native').View,useSafeAreaInsets:()=>({top:0,bottom:0,left:0,right:0})}));
jest.mock('../components/ui/button',()=>({Button:require('react-native').Pressable}));
jest.mock('../components/ui/text',()=>({Text:require('react-native').Text,TextClassContext:require('react').createContext(undefined)}));

import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {AppState,Linking,NativeModules,Text as NativeText} from 'react-native';
import {CONNECTOR_BRAND_PATHS,resolveConnectorBadgeColors} from '../components/connector-brand-icon';
import {ConnectorsScreen,type ConnectorView,type ConnectorsScreenProps} from '../components/connectors-screen';
import type {PhoneToolsState} from '../phone-tools';

const allText=(node:Renderer.ReactTestInstance)=>
 node.findAllByType(NativeText)
  .map(n=>React.Children.toArray(n.props.children).filter(c=>typeof c==='string'||typeof c==='number').join(''))
  .join(' ');

const findButton=(root:Renderer.ReactTestInstance,label:string)=>
 root.findAll(n=>n.props?.accessibilityLabel===label&&typeof n.props?.onPress==='function')[0];

const findInput=(root:Renderer.ReactTestInstance,label:string)=>
 root.findAll(n=>n.props?.accessibilityLabel===label&&typeof n.props?.onChangeText==='function')[0];

const sampleConnectors=():ConnectorView[]=>[
 {
  id:'notion',
  name:'Notion',
  tagline:'Search docs, update pages, and manage databases.',
  category:'productivity',
  featured:true,
  endpoint:'https://mcp.notion.com/mcp',
  authKind:'oauth',
  accentColor:'#111111',
  iconKey:'notion',
  source:'catalog',
  connected:false,
  configured:false,
  enabled:false,
  credentialPresent:false,
  authType:'oauth',
  allowedTools:[],
 },
 {
  id:'linear',
  name:'Linear',
  tagline:'Create issues and track project cycles.',
  category:'productivity',
  featured:false,
  endpoint:'https://mcp.linear.app/mcp',
  authKind:'api_key',
  keyLabel:'Linear API key',
  keyHint:'lin_api_...',
  accentColor:'#5E6AD2',
  iconKey:'linear',
  source:'catalog',
  connected:true,
  configured:true,
  enabled:true,
  credentialPresent:true,
  authType:'bearer',
  allowedTools:['list_issues','create_issue'],
 },
 {
  id:'github',
  name:'GitHub',
  tagline:'Inspect repos, pull requests, and issues.',
  category:'coding',
  featured:true,
  endpoint:'https://api.githubcopilot.com/mcp',
  authKind:'api_key',
  keyLabel:'Personal access token',
  keyHint:'ghp_...',
  accentColor:'#24292F',
  iconKey:'github',
  source:'catalog',
  connected:false,
  configured:false,
  enabled:false,
  credentialPresent:false,
  authType:'bearer',
  allowedTools:[],
 },
];

const mockPhoneTools=(overrides:Partial<PhoneToolsState>={}):PhoneToolsState=>({
 enabled:false,
 busy:false,
 error:'',
 permissions:'2 of 3 granted',
 permissionDetail:{calendar:true,contacts:true,camera:false},
 availability:'off',
 supported:true,
 toggle:jest.fn(async()=>{}),
 refresh:jest.fn(async()=>{}),
 requestPermissions:jest.fn(async()=>{}),
 ...overrides,
});

let trees:Renderer.ReactTestRenderer[]=[];
async function renderScreen(props:ConnectorsScreenProps){
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ConnectorsScreen {...props}/>);});
 trees.push(tree);
 return tree;
}

afterEach(async()=>{
 await act(async()=>{for(const tree of trees)tree.unmount();});
 trees=[];
 jest.restoreAllMocks();
});

test('renders Available/Connected tabs, Featured cards, Productivity rows (Connect vs View), and From this device rows',async()=>{
 const connectors=sampleConnectors();
 const request=jest.fn(async(path:string)=>{
  if(path==='connectors')return {connectors};
  return {};
 });
 const phoneTools=mockPhoneTools({enabled:true});
 const tree=await renderScreen({request,phoneTools});

 const body=allText(tree.root);
 expect(body).toContain('Connectors');
 expect(body).toContain('Available');
 expect(body).toContain('Connected');

 // Featured section
 const featured=tree.root.findByProps({testID:'connectors-featured-section'});
 expect(allText(featured)).toContain('Notion');
 expect(allText(featured)).toContain('GitHub');

 // Productivity section: Notion -> Connect, Linear -> View
 const productivity=tree.root.findByProps({testID:'connectors-category-productivity'});
 expect(allText(productivity)).toContain('Productivity');
 expect(allText(productivity.findByProps({testID:'connector-row-notion'}))).toContain('Connect');
 expect(allText(productivity.findByProps({testID:'connector-row-linear'}))).toContain('View');

 // From this device rows
 const device=tree.root.findByProps({testID:'connectors-device-section'});
 const deviceText=allText(device);
 for(const label of ['Calendar','Contacts','Messages','Phone dialler','Notifications','Location']){
  expect(deviceText).toContain(label);
 }

 // Switch to Connected tab
 await act(async()=>tree.root.findByProps({testID:'connectors-tab-connected'}).props.onPress());
 const connectedTab=tree.root.findByProps({testID:'connectors-connected-tab'});
 const connectedText=allText(connectedTab);
 expect(connectedText).toContain('Linear');
 expect(connectedText).not.toContain('Notion');
 expect(connectedText).toContain('Calendar');
 expect(connectedText).toContain('Phone dialler');
});

test('live search filters connectors and device items and hides Featured',async()=>{
 const request=jest.fn(async()=>({connectors:sampleConnectors()}));
 const tree=await renderScreen({request});

 expect(tree.root.findAllByProps({testID:'connectors-featured-section'}).length).toBeGreaterThan(0);

 const searchInput=findInput(tree.root,'Search connectors');
 await act(async()=>searchInput.props.onChangeText('github'));

 expect(tree.root.findAllByProps({testID:'connectors-featured-section'})).toHaveLength(0);
 expect(tree.root.findAllByProps({testID:'connector-row-github'}).length).toBeGreaterThan(0);
 expect(tree.root.findAllByProps({testID:'connector-row-notion'})).toHaveLength(0);
 expect(tree.root.findAllByProps({testID:'connector-row-linear'})).toHaveLength(0);

 // Clear search restores Featured
 await act(async()=>findButton(tree.root,'Clear connector search').props.onPress());
 expect(tree.root.findAllByProps({testID:'connectors-featured-section'}).length).toBeGreaterThan(0);
});

test('connects an API key connector and triggers OAuth Linking.openURL with AppState refresh',async()=>{
 let current=sampleConnectors();
 const openUrl=jest.spyOn(Linking,'openURL').mockResolvedValue(true as any);
 let appStateHandler:((state:string)=>void)|undefined;
 jest.spyOn(AppState,'addEventListener').mockImplementation((_type:any,handler:any)=>{
  appStateHandler=handler;
  return {remove:jest.fn()} as any;
 });

 const request=jest.fn(async(path:string,method='GET',body?:any)=>{
  if(path==='connectors'&&method==='GET')return {connectors:current};
  if(path==='connectors/github/connect'&&method==='POST'){
   const updated:ConnectorView={...current.find(c=>c.id==='github')!,connected:true,configured:true,enabled:true,credentialPresent:true,allowedTools:['list_repos']};
   current=current.map(c=>c.id==='github'?updated:c);
   return {status:'connected',connector:updated,discoveredTools:[{name:'list_repos',description:'List repositories'}]};
  }
  if(path==='connectors/notion/connect'&&method==='POST'){
   const updated:ConnectorView={...current.find(c=>c.id==='notion')!,pendingOAuth:true};
   current=current.map(c=>c.id==='notion'?updated:c);
   return {status:'authorize',authorizationUrl:'https://auth.notion.so/authorize?state=123',connector:updated};
  }
  return {};
 });

 const tree=await renderScreen({request});

 // 1. Connect GitHub via API key
 await act(async()=>tree.root.findByProps({testID:'connector-row-github'}).props.onPress());
 const keyInput=findInput(tree.root,'Personal access token');
 await act(async()=>keyInput.props.onChangeText('ghp_secret_token'));
 await act(async()=>findButton(tree.root,'Connect GitHub').props.onPress());

 expect(request).toHaveBeenCalledWith('connectors/github/connect','POST',{apiKey:'ghp_secret_token'});
 const detailText=allText(tree.root.findByProps({testID:'connector-detail-sheet'}));
 expect(detailText).toContain('Connected');
 expect(detailText).toContain('list_repos');

 // Close sheet
 await act(async()=>findButton(tree.root,'Dismiss connector details').props.onPress());

 // 2. Connect Notion via OAuth -> opens browser URL
 await act(async()=>tree.root.findByProps({testID:'connector-row-notion'}).props.onPress());
 await act(async()=>findButton(tree.root,'Connect Notion').props.onPress());

 expect(request).toHaveBeenCalledWith('connectors/notion/connect','POST',{});
 expect(openUrl).toHaveBeenCalledWith('https://auth.notion.so/authorize?state=123');
 expect(allText(tree.root.findByProps({testID:'connector-detail-sheet'}))).toContain('Finish sign-in in your browser');

 // Returning to foreground refreshes connectors
 const callsBefore=request.mock.calls.filter(c=>c[0]==='connectors').length;
 await act(async()=>{appStateHandler?.('active');});
 expect(request.mock.calls.filter(c=>c[0]==='connectors').length).toBeGreaterThan(callsBefore);
});

test('discovers tools, toggles tool allowlist, and disconnects a connected connector',async()=>{
 let current=sampleConnectors();
 const request=jest.fn(async(path:string,method='GET',body?:any)=>{
  if(path==='connectors'&&method==='GET')return {connectors:current};
  if(path==='connectors/linear/discover'&&method==='POST'){
   return {
    tools:[
     {name:'list_issues',description:'List Linear issues'},
     {name:'create_issue',description:'Create a new issue'},
     {name:'delete_issue',description:'Delete an issue'},
    ],
    allowedTools:['list_issues','create_issue'],
   };
  }
  if(path==='connectors/linear/tools'&&method==='PUT'){
   const updated:ConnectorView={...current.find(c=>c.id==='linear')!,allowedTools:body.allowedTools,enabled:body.enabled};
   current=current.map(c=>c.id==='linear'?updated:c);
   return {connector:updated};
  }
  if(path==='connectors/linear/disconnect'&&method==='POST'){
   const updated:ConnectorView={...current.find(c=>c.id==='linear')!,connected:false,configured:false,enabled:false,credentialPresent:false};
   current=current.map(c=>c.id==='linear'?updated:c);
   return {status:'disconnected',connector:updated};
  }
  return {};
 });

 const tree=await renderScreen({request});

 // Open Linear detail sheet
 await act(async()=>tree.root.findByProps({testID:'connector-row-linear'}).props.onPress());

 // Refresh tools
 await act(async()=>findButton(tree.root,'Refresh tools').props.onPress());
 expect(request).toHaveBeenCalledWith('connectors/linear/discover','POST');
 expect(allText(tree.root.findByProps({testID:'connector-detail-sheet'}))).toContain('delete_issue');

 // Toggle delete_issue ON
 await act(async()=>tree.root.findByProps({testID:'connector-tool-delete_issue'}).props.onPress());
 expect(request).toHaveBeenCalledWith('connectors/linear/tools','PUT',{
  allowedTools:['list_issues','create_issue','delete_issue'],
  enabled:true,
 });

 // Disconnect Linear
 await act(async()=>findButton(tree.root,'Disconnect Linear').props.onPress());
 expect(request).toHaveBeenCalledWith('connectors/linear/disconnect','POST',{remove:false});
 expect(allText(tree.root.findByProps({testID:'connector-detail-sheet'}))).toContain('Not connected');
});

test('opens From this device sheet and invokes phoneTools toggle, permissions, and settings navigation',async()=>{
 const request=jest.fn(async()=>({connectors:[]}));
 const phoneTools=mockPhoneTools({enabled:false});
 const onOpenPhoneSettings=jest.fn();
 const tree=await renderScreen({request,phoneTools,onOpenPhoneSettings});

 await act(async()=>tree.root.findByProps({testID:'device-connector-calendar'}).props.onPress());
 const sheet=tree.root.findByProps({testID:'device-connector-sheet'});
 expect(allText(sheet)).toContain('Calendar');
 expect(allText(sheet)).toContain('2 of 3 granted');
 expect(allText(sheet)).toContain('foreground');

 await act(async()=>findButton(sheet,'Enable phone tools').props.onPress());
 expect(phoneTools.toggle).toHaveBeenCalledTimes(1);

 await act(async()=>findButton(sheet,'Request permissions').props.onPress());
 expect(phoneTools.requestPermissions).toHaveBeenCalledTimes(1);

 await act(async()=>findButton(sheet,'Open Phone & location settings').props.onPress());
 expect(onOpenPhoneSettings).toHaveBeenCalledTimes(1);
});

test('OAuth failure mentioning dynamic client registration or API token auto-expands token fallback input',async()=>{
 let current=sampleConnectors();
 const request=jest.fn(async(path:string,method='GET',body?:any)=>{
  if(path==='connectors'&&method==='GET')return {connectors:current};
  if(path==='connectors/notion/connect'&&method==='POST'){
   if(!body?.apiKey){
    throw new Error('This server does not support dynamic client registration. Paste an API token instead.');
   }
   const updated:ConnectorView={...current.find(c=>c.id==='notion')!,connected:true,configured:true,enabled:true,credentialPresent:true,authType:'bearer'};
   current=current.map(c=>c.id==='notion'?updated:c);
   return {status:'connected',connector:updated,discoveredTools:[]};
  }
  return {};
 });

 const tree=await renderScreen({request});

 await act(async()=>tree.root.findByProps({testID:'connector-row-notion'}).props.onPress());
 // Token input is collapsed initially for OAuth connectors
 expect(findInput(tree.root,'API token')).toBeUndefined();

 // Attempting OAuth connect fails with DCR error -> auto-expands token fallback
 await act(async()=>findButton(tree.root,'Connect Notion').props.onPress());
 const sheet=tree.root.findByProps({testID:'connector-detail-sheet'});
 expect(allText(sheet)).toContain('dynamic client registration');
 const tokenInput=findInput(sheet,'API token');
 expect(tokenInput).toBeDefined();

 // User can immediately paste a token and connect
 await act(async()=>tokenInput.props.onChangeText('ntn_secret_123'));
 await act(async()=>findButton(sheet,'Connect Notion with token').props.onPress());
 expect(request).toHaveBeenLastCalledWith('connectors/notion/connect','POST',{apiKey:'ntn_secret_123'});
 expect(allText(tree.root.findByProps({testID:'connector-detail-sheet'}))).toContain('Connected');
});

test('api_key connector shows API token input directly as the primary flow without OAuth toggle',async()=>{
 const request=jest.fn(async()=>({connectors:sampleConnectors()}));
 const tree=await renderScreen({request});

 await act(async()=>tree.root.findByProps({testID:'connector-row-github'}).props.onPress());
 const sheet=tree.root.findByProps({testID:'connector-detail-sheet'});
 expect(findInput(sheet,'Personal access token')).toBeDefined();
 expect(findButton(sheet,'Use API token instead')).toBeUndefined();
 expect(findButton(sheet,'Connect GitHub')).toBeDefined();
});

test('renders real SVG brand icons for catalog items and Automation & Payments category',async()=>{
 const connectors:ConnectorView[]=[
  ...sampleConnectors(),
  {
   id:'stripe',
   name:'Stripe',
   tagline:'Inspect payments, subscriptions, and customers.',
   category:'automation',
   featured:false,
   endpoint:'https://mcp.stripe.com',
   authKind:'api_key',
   keyLabel:'Stripe API key',
   keyHint:'sk_live_...',
   accentColor:'#635BFF',
   iconKey:'stripe',
   source:'catalog',
   connected:false,
   configured:false,
   enabled:false,
   credentialPresent:false,
   authType:'bearer',
   allowedTools:[],
  },
 ];
 const request=jest.fn(async()=>({connectors}));
 const tree=await renderScreen({request});

 // Automation & Payments category renders Stripe
 const automation=tree.root.findByProps({testID:'connectors-category-automation'});
 expect(allText(automation)).toContain('Automation & Payments');
 expect(allText(automation)).toContain('Stripe');

 // Real Simple Icons SVG paths render for notion, github, stripe
 for(const slug of ['notion','github','stripe'] as const){
  const svgs=tree.root.findAllByProps({testID:`connector-brand-svg-${slug}`});
  expect(svgs.length).toBeGreaterThan(0);
  const pathNode=svgs[0].findByType('Path' as any);
  expect(pathNode.props.d).toBe(CONNECTOR_BRAND_PATHS[slug]);
  expect(pathNode.props.d.length).toBeGreaterThan(10);
 }

 // Dark theme contrast guard flips very dark brand colors to light foreground on iconSurface
 const darkTheme={background:'#0F1115',foreground:'#F3F4F6',iconSurface:'#1C1F26'};
 expect(resolveConnectorBadgeColors('#24292F',darkTheme)).toEqual({
  backgroundColor:'#1C1F26',
  iconColor:'#F3F4F6',
 });
 expect(resolveConnectorBadgeColors('#635BFF',darkTheme)).toEqual({
  backgroundColor:'#635BFF22',
  iconColor:'#635BFF',
 });
});

test('device_code flow starts sign-in with code, copies & opens browser, and flips to Connected on poll',async()=>{
 jest.useFakeTimers();
 try{
  const copyText=jest.fn(async()=>{});
  NativeModules.BobPlatform={...NativeModules.BobPlatform,copyText};
  const openUrl=jest.spyOn(Linking,'openURL').mockResolvedValue(true as any);

  let githubState:ConnectorView={
   id:'github',
   name:'GitHub',
   tagline:'Inspect repos, pull requests, and issues.',
   category:'coding',
   featured:true,
   endpoint:'https://api.githubcopilot.com/mcp',
   authKind:'device_code',
   deviceCodeSupported:true,
   deviceCodeReady:true,
   keyLabel:'Personal access token',
   keyHint:'ghp_...',
   accentColor:'#24292F',
   iconKey:'github',
   source:'catalog',
   connected:false,
   configured:false,
   enabled:false,
   credentialPresent:false,
   authType:'oauth',
   allowedTools:[],
  };

  let pollCount=0;
  const request=jest.fn(async(path:string,method='GET',body?:any)=>{
   if(path==='connectors'&&method==='GET'){
    pollCount+=1;
    // After device code starts (pollCount >= 2), next poll returns connected: true
    if(githubState.pendingDeviceCode&&pollCount>=2){
     githubState={
      ...githubState,
      connected:true,
      configured:true,
      enabled:true,
      credentialPresent:true,
      pendingDeviceCode:undefined,
     };
    }
    return {connectors:[githubState]};
   }
   if(path==='connectors/github/connect'&&method==='POST'){
    expect(body).toEqual({mode:'device_code'});
    const pending={
     userCode:'WDJB-MJHT',
     verificationUri:'https://github.com/login/device',
     expiresAt:Date.now()+900_000,
     intervalSec:5,
    };
    githubState={...githubState,pendingDeviceCode:pending};
    return {status:'device_code',pendingDeviceCode:pending,connector:githubState};
   }
   return {};
  });

  const tree=await renderScreen({request});

  // Open GitHub detail sheet
  await act(async()=>tree.root.findByProps({testID:'connector-row-github'}).props.onPress());
  expect(findButton(tree.root,'Sign in with a code')).toBeDefined();
  expect(findButton(tree.root,'Use API token instead')).toBeDefined();

  // Tap Sign in with a code
  await act(async()=>findButton(tree.root,'Sign in with a code').props.onPress());
  expect(request).toHaveBeenCalledWith('connectors/github/connect','POST',{mode:'device_code'});

  const codeCard=tree.root.findByProps({testID:'device-code-card'});
  expect(allText(codeCard)).toContain('WDJB-MJHT');
  expect(allText(codeCard)).toContain('Waiting for approval');

  // Tap Copy code & open browser
  await act(async()=>findButton(codeCard,'Copy code & open browser').props.onPress());
  expect(copyText).toHaveBeenCalledWith('WDJB-MJHT');
  expect(openUrl).toHaveBeenCalledWith('https://github.com/login/device');

  // Advance timer so the interval poll runs and flips the sheet to Connected
  await act(async()=>{
   jest.advanceTimersByTime(5000);
   await Promise.resolve();
  });

  const sheet=tree.root.findByProps({testID:'connector-detail-sheet'});
  expect(allText(sheet)).toContain('Connected');
  expect(tree.root.findAllByProps({testID:'device-code-card'})).toHaveLength(0);
 }finally{
  jest.useRealTimers();
 }
});

test('device_code connector with deviceCodeReady=false shows API token input directly with BOB_GITHUB_CLIENT_ID caption',async()=>{
 const connectors:ConnectorView[]=[
  {
   id:'github',
   name:'GitHub',
   tagline:'Inspect repos, pull requests, and issues.',
   category:'coding',
   featured:true,
   endpoint:'https://api.githubcopilot.com/mcp',
   authKind:'device_code',
   deviceCodeSupported:true,
   deviceCodeReady:false,
   keyLabel:'Personal access token',
   keyHint:'ghp_...',
   accentColor:'#24292F',
   iconKey:'github',
   source:'catalog',
   connected:false,
   configured:false,
   enabled:false,
   credentialPresent:false,
   authType:'bearer',
   allowedTools:[],
  },
 ];
 const request=jest.fn(async()=>({connectors}));
 const tree=await renderScreen({request});

 await act(async()=>tree.root.findByProps({testID:'connector-row-github'}).props.onPress());
 const sheet=tree.root.findByProps({testID:'connector-detail-sheet'});
 expect(findInput(sheet,'Personal access token')).toBeDefined();
 expect(findButton(sheet,'Sign in with a code')).toBeUndefined();
 expect(findButton(sheet,'Connect GitHub')).toBeDefined();
 expect(allText(sheet)).toContain('BOB_GITHUB_CLIENT_ID');
});

test('uses Android native OAuth loopback listener when available, exchanges callback code, refreshes connectors, and discovers tools',async()=>{
 const prevBobPlatform=NativeModules.BobPlatform;
 try{
  const callOrder:string[]=[];
  const startOAuthLoopback=jest.fn(async()=>{
   callOrder.push('startOAuthLoopback');
   return {sessionId:'sess-1',redirectUrl:'http://127.0.0.1:43210/callback'};
  });
  const awaitOAuthLoopback=jest.fn(async(sessionId:string)=>{
   callOrder.push(`awaitOAuthLoopback:${sessionId}`);
   return {
    code:'auth_code_xyz',
    state:'st_123',
    iss:'https://auth.notion.so',
    error:null,
    errorDescription:null,
   };
  });
  const cancelOAuthLoopback=jest.fn(async()=>true);
  NativeModules.BobPlatform={
   ...prevBobPlatform,
   startOAuthLoopback,
   awaitOAuthLoopback,
   cancelOAuthLoopback,
  };

  const openUrl=jest.spyOn(Linking,'openURL').mockImplementation(async(url:string)=>{
   callOrder.push(`openURL:${url}`);
   return true as any;
  });

  let current=sampleConnectors();
  const request=jest.fn(async(path:string,method='GET',body?:any)=>{
   if(path==='connectors'&&method==='GET')return {connectors:current};
   if(path==='connectors/notion/connect'&&method==='POST'){
    const updated:ConnectorView={...current.find(c=>c.id==='notion')!,pendingOAuth:true};
    current=current.map(c=>c.id==='notion'?updated:c);
    return {status:'authorize',authorizationUrl:'https://auth.notion.so/authorize?state=st_123',connector:updated};
   }
   if(path==='connectors/oauth/exchange'&&method==='POST'){
    const updated:ConnectorView={
     ...current.find(c=>c.id==='notion')!,
     connected:true,
     configured:true,
     enabled:true,
     credentialPresent:true,
     pendingOAuth:false,
     allowedTools:['search_pages'],
    };
    current=current.map(c=>c.id==='notion'?updated:c);
    return {status:'connected',connector:updated};
   }
   if(path==='connectors/notion/discover'&&method==='POST'){
    return {
     tools:[{name:'search_pages',description:'Search Notion pages'}],
     allowedTools:['search_pages'],
    };
   }
   return {};
  });

  const tree=await renderScreen({request});

  await act(async()=>tree.root.findByProps({testID:'connector-row-notion'}).props.onPress());
  await act(async()=>findButton(tree.root,'Connect Notion').props.onPress());

  expect(startOAuthLoopback).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith('connectors/notion/connect','POST',{
   mode:'oauth',
   redirectUrl:'http://127.0.0.1:43210/callback',
  });
  expect(openUrl).toHaveBeenCalledWith('https://auth.notion.so/authorize?state=st_123');
  // awaitOAuthLoopback must start BEFORE Linking.openURL
  expect(callOrder.indexOf('awaitOAuthLoopback:sess-1')).toBeGreaterThan(-1);
  expect(callOrder.indexOf('awaitOAuthLoopback:sess-1')).toBeLessThan(
   callOrder.indexOf('openURL:https://auth.notion.so/authorize?state=st_123'),
  );
  expect(request).toHaveBeenCalledWith('connectors/oauth/exchange','POST',{
   state:'st_123',
   code:'auth_code_xyz',
   iss:'https://auth.notion.so',
  });
  expect(request).toHaveBeenCalledWith('connectors/notion/discover','POST');
  expect(request.mock.calls.filter(c=>c[0]==='connectors'&&c[1]==='GET').length).toBeGreaterThanOrEqual(2);
  expect(cancelOAuthLoopback).not.toHaveBeenCalled();

  const sheet=tree.root.findByProps({testID:'connector-detail-sheet'});
  expect(allText(sheet)).toContain('Connected');
  expect(allText(sheet)).toContain('search_pages');
 }finally{
  NativeModules.BobPlatform=prevBobPlatform;
 }
});

test('falls back cleanly to backend-hosted OAuth flow when native startOAuthLoopback is absent',async()=>{
 const prevBobPlatform=NativeModules.BobPlatform;
 try{
  NativeModules.BobPlatform={...prevBobPlatform,startOAuthLoopback:undefined,awaitOAuthLoopback:undefined};
  const openUrl=jest.spyOn(Linking,'openURL').mockResolvedValue(true as any);
  let current=sampleConnectors();
  const request=jest.fn(async(path:string,method='GET')=>{
   if(path==='connectors'&&method==='GET')return {connectors:current};
   if(path==='connectors/notion/connect'&&method==='POST'){
    const updated:ConnectorView={...current.find(c=>c.id==='notion')!,pendingOAuth:true};
    current=current.map(c=>c.id==='notion'?updated:c);
    return {status:'authorize',authorizationUrl:'https://auth.notion.so/authorize?state=fallback',connector:updated};
   }
   return {};
  });

  const tree=await renderScreen({request});

  await act(async()=>tree.root.findByProps({testID:'connector-row-notion'}).props.onPress());
  await act(async()=>findButton(tree.root,'Connect Notion').props.onPress());

  expect(request).toHaveBeenCalledWith('connectors/notion/connect','POST',{});
  expect(openUrl).toHaveBeenCalledWith('https://auth.notion.so/authorize?state=fallback');
  expect(request.mock.calls.some(c=>c[0]==='connectors/oauth/exchange')).toBe(false);
  expect(allText(tree.root.findByProps({testID:'connector-detail-sheet'}))).toContain('Finish sign-in in your browser');
 }finally{
  NativeModules.BobPlatform=prevBobPlatform;
 }
});

test('cancels native OAuth loopback session if Linking.openURL fails',async()=>{
 const prevBobPlatform=NativeModules.BobPlatform;
 try{
  const startOAuthLoopback=jest.fn(async()=>({sessionId:'sess-err',redirectUrl:'http://127.0.0.1:43211/callback'}));
  const awaitOAuthLoopback=jest.fn(()=>new Promise(()=>{}));
  const cancelOAuthLoopback=jest.fn(async()=>true);
  NativeModules.BobPlatform={
   ...prevBobPlatform,
   startOAuthLoopback,
   awaitOAuthLoopback,
   cancelOAuthLoopback,
  };
  jest.spyOn(Linking,'openURL').mockRejectedValue(new Error('No browser available'));

  const request=jest.fn(async(path:string,method='GET')=>{
   if(path==='connectors'&&method==='GET')return {connectors:sampleConnectors()};
   if(path==='connectors/notion/connect'&&method==='POST'){
    return {status:'authorize',authorizationUrl:'https://auth.notion.so/authorize?state=err'};
   }
   return {};
  });

  const tree=await renderScreen({request});
  await act(async()=>tree.root.findByProps({testID:'connector-row-notion'}).props.onPress());
  await act(async()=>findButton(tree.root,'Connect Notion').props.onPress());

  expect(cancelOAuthLoopback).toHaveBeenCalledWith('sess-err');
  expect(allText(tree.root.findByProps({testID:'connector-detail-sheet'}))).toContain('No browser available');
 }finally{
  NativeModules.BobPlatform=prevBobPlatform;
 }
});
