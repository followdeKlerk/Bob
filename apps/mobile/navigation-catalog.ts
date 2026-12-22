import {SETTINGS_PAGES} from './settings-routes';

export type NavigationGroup='Workspace'|'Tools'|'Settings';

export type SettingsGroupTitle='Preferences'|'Conversation & tools'|'App & workstation';

export type NavigationActionId=
 |'Chat'
 |'SearchMessages'
 |'WorkQueue'
 |'Terminal'
 |'Notes'
 |'Schedules'
 |'Tools'
 |'Connectors'
 |'MCP'
 |'Skills'
 |'Workstations'
 |'Settings'
 |'Appearance'
 |'Notifications'
 |'Voice'
 |'Phone & location'
 |'Connection'
 |'Storage & cache'
 |'App & updates';

export type NavigationContext={
 hasBackend:boolean;
 hasChat:boolean;
 readOnly:boolean;
 ordinaryChat:boolean;
 terminalSupported:boolean;
 terminalDisabledReason?:string;
 skillsAllowed:boolean;
 currentScreen?:string;
};

export type SettingsRouteMetadata={
 id:NavigationActionId;
 title:string;
 accessibilityLabel?:string;
 subtitle?:string;
 group:SettingsGroupTitle;
 keywords:readonly string[];
 hideWhenReadOnly?:boolean;
};

export type NavigationActionMetadata={
 id:NavigationActionId;
 title:string;
 subtitle?:string;
 group:NavigationGroup;
 keywords:readonly string[];
 hideWhenReadOnly?:boolean;
 requiresBackend?:boolean;
 requiresChat?:boolean;
};

export type ResolvedNavigationAction=NavigationActionMetadata&{
 disabled:boolean;
 disabledReason?:string;
 current:boolean;
};

/** Shared metadata for SettingsHome and CommandPalette.
 * Keeps route ownership aligned with SETTINGS_PAGES and read-only boundaries. */
export const SETTINGS_ROUTES:readonly SettingsRouteMetadata[]=[
 {
  id:'Appearance',
  title:'Appearance',
  group:'Preferences',
  keywords:['theme','dark','light','system','color','beige','charcoal'],
 },
 {
  id:'Notifications',
  title:'Notifications',
  group:'Preferences',
  keywords:['alerts','reply','push','android','permission'],
 },
 {
  id:'Voice',
  title:'Voice',
  group:'Preferences',
  keywords:['speech','tts','dictation','microphone','read aloud','speed','models','voice chat'],
 },
 {
  id:'Schedules',
  title:'Schedules',
  accessibilityLabel:'Reminders & recurring checks',
  subtitle:'Reminders & recurring checks',
  group:'Conversation & tools',
  keywords:['reminders','recurring','checks','cron','timer','jobs'],
 },
 {
  id:'Phone & location',
  title:'Phone & location',
  group:'Conversation & tools',
  keywords:['location','gps','phone tools','battery','permissions','automatic location'],
  hideWhenReadOnly:true,
 },
 {
  id:'Connection',
  title:'Connection',
  group:'App & workstation',
  keywords:['keep connected','background','service','network','tailscale','workstation'],
 },
 {
  id:'Storage & cache',
  title:'Storage & cache',
  group:'App & workstation',
  keywords:['caching','cache','offline','downloads','storage','clear','disk'],
 },
 {
  id:'App & updates',
  title:'App & updates',
  group:'App & workstation',
  keywords:['build','install','update','diagnostics','version','report'],
 },
];

const BASE_ACTIONS:readonly NavigationActionMetadata[]=[
 {
  id:'Chat',
  title:'Current chat',
  subtitle:'Return to active conversation',
  group:'Workspace',
  keywords:['conversation','messages','transcript','back to chat'],
  requiresBackend:true,
  requiresChat:true,
 },
 {
  id:'SearchMessages',
  title:'Search loaded messages',
  subtitle:'Find text in this chat’s loaded history',
  group:'Workspace',
  keywords:['find','search','messages','transcript','history','excerpt','jump'],
  requiresBackend:true,
  requiresChat:true,
 },
 {
  id:'WorkQueue',
  title:'Work & queue',
  subtitle:'Inspect active run, queue & helpers',
  group:'Workspace',
  keywords:['queue','status','steer','follow-up','helpers','running','outbox','pending'],
  requiresBackend:true,
  requiresChat:true,
 },
 {
  id:'Terminal',
  title:'Terminal',
  subtitle:'Interactive shell on workstation',
  group:'Workspace',
  keywords:['shell','mosh','console','ssh','cli','command line'],
  requiresBackend:true,
  requiresChat:true,
 },
 {
  id:'Notes',
  title:'Notes',
  subtitle:'Workstation notes',
  group:'Workspace',
  keywords:['documents','markdown','notebook','memo'],
  requiresBackend:true,
 },
 {
  id:'Schedules',
  title:'Schedules',
  subtitle:'Reminders & recurring checks',
  group:'Workspace',
  keywords:['reminders','recurring','checks','cron','timer','jobs'],
  requiresBackend:true,
 },
 {
  id:'Connectors',
  title:'Connectors',
  subtitle:'Cloud apps, MCP servers & device tools',
  group:'Workspace',
  keywords:['connectors','integrations','mcp','oauth','apps','notion','github','gmail','slack','calendar','contacts'],
  requiresBackend:true,
 },
 {
  id:'Workstations',
  title:'Workstations',
  subtitle:'Switch or pair computers',
  group:'Workspace',
  keywords:['computers','backends','peers','pair','alias','switch'],
 },
 {
  id:'Tools',
  title:'Extensions',
  subtitle:'Tools & capabilities for this chat',
  group:'Tools',
  keywords:['tools','modules','extensions','coding','web','memory','helpers'],
  requiresBackend:true,
 },
 {
  id:'MCP',
  title:'MCP servers',
  subtitle:'Connected external tool servers',
  group:'Tools',
  keywords:['tools','connections','mcp','servers','integrations'],
  requiresBackend:true,
 },
 {
  id:'Skills',
  title:'Skills',
  subtitle:'Reusable instructions library',
  group:'Tools',
  keywords:['tools','library','skills','instructions','markdown'],
  requiresBackend:true,
 },
 {
  id:'Settings',
  title:'Settings',
  subtitle:'Preferences, voice & app',
  group:'Settings',
  keywords:['preferences','options','configuration'],
 },
 ...SETTINGS_ROUTES
  .filter(route=>SETTINGS_PAGES.includes(route.id))
  .map(route=>({
   id:route.id,
   title:route.title,
   subtitle:route.group,
   group:'Settings' as const,
   keywords:[...route.keywords,route.group.toLowerCase(),'settings'],
   hideWhenReadOnly:route.hideWhenReadOnly,
  })),
];

function tokenize(query:string):string[]{
 return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function matchScore(terms:string[],fields:{primary:string;secondary?:string;keywords:readonly string[]}):number{
 if(!terms.length)return 1;
 const primary=fields.primary.toLowerCase();
 const secondary=(fields.secondary??'').toLowerCase();
 const keywords=fields.keywords.map(item=>item.toLowerCase());
 let score=0;
 for(const term of terms){
  if(primary===term){score+=100;continue;}
  if(primary.startsWith(term)){score+=60;continue;}
  if(primary.includes(term)){score+=40;continue;}
  if(secondary.includes(term)){score+=25;continue;}
  if(keywords.some(keyword=>keyword.startsWith(term))){score+=20;continue;}
  if(keywords.some(keyword=>keyword.includes(term))){score+=10;continue;}
  return 0;
 }
 return score;
}

export function filterSettingsRoutes(query:string,readOnly:boolean):SettingsRouteMetadata[]{
 const terms=tokenize(query);
 const visible=SETTINGS_ROUTES.filter(route=>!readOnly||!route.hideWhenReadOnly);
 if(!terms.length)return visible;
 return visible
  .map((route,index)=>({
   route,
   index,
   score:matchScore(terms,{
    primary:route.title,
    secondary:[route.subtitle,route.group].filter(Boolean).join(' '),
    keywords:route.keywords,
   }),
  }))
  .filter(entry=>entry.score>0)
  .sort((a,b)=>b.score-a.score||a.index-b.index)
  .map(entry=>entry.route);
}

export function resolveNavigationActions(context:NavigationContext,query=''):ResolvedNavigationAction[]{
 const terms=tokenize(query);
 const resolved:ResolvedNavigationAction[]=[];
 for(const action of BASE_ACTIONS){
  if(context.readOnly&&action.hideWhenReadOnly)continue;
  let disabled=false;
  let disabledReason:string|undefined;
  if(action.requiresBackend&&!context.hasBackend){
   disabled=true;
   disabledReason='Connect a workstation first';
  }else if(action.id==='Terminal'&&!context.terminalSupported){
   disabled=true;
   disabledReason=context.terminalDisabledReason??(
    !context.hasChat?'Open a conversation first':
    context.readOnly?'Read-only conversation':
    'Unavailable for this conversation'
   );
  }else if(action.id==='Skills'&&!context.skillsAllowed){
   disabled=true;
   disabledReason='Read-only conversation';
  }else if(action.requiresChat&&!context.hasChat){
   disabled=true;
   disabledReason='Open a conversation first';
  }
  const current=context.currentScreen===action.id;
  resolved.push({...action,disabled,disabledReason,current});
 }
 if(!terms.length)return resolved;
 return resolved
  .map((action,index)=>({
   action,
   index,
   score:matchScore(terms,{
    primary:action.title,
    secondary:[action.subtitle,action.group].filter(Boolean).join(' '),
    keywords:action.keywords,
   }),
  }))
  .filter(entry=>entry.score>0)
  .sort((a,b)=>Number(a.action.disabled)-Number(b.action.disabled)||b.score-a.score||a.index-b.index)
  .map(entry=>entry.action);
}
