import {TurnActivityRow,TurnActivitySheet} from './components/turn-activity';
import {cleanRuntimeProgress,type TurnActivity} from './turn-activity';
import {useTurnTimeline} from './use-turn-timeline';
import {MenuTheme,useMenuTheme} from './menu-theme';
import {useSessionShell,type SessionShell,type SessionDestination} from './use-session-shell';
import {sessionKey,type SessionTarget} from './retained-sessions';
import {requestBackend,type Backend} from './use-mobile-runtime';
import {TerminalScreen} from './components/terminal-screen';
import {BtwSheet} from './components/btw-sheet';
import {btwCommand} from './btw';
import {menuButtonChrome} from './menu-button-style';
import {SchedulesScreen,ScheduleReceipt,ScheduleAlert} from './components/schedules-screen';
import {ConnectorsScreen} from './components/connectors-screen';
import {Text,TextInput} from './components/app-text';
import {FileAttachment} from './components/file-attachment';
import {ImageAttachments} from './components/image-attachments';
import {messageAttachmentRows} from './message-attachment-rows';
import {imageAttachmentRows,type ImageAttachmentRow} from './image-attachment-rows';
import {emptyConversationMessage} from './empty-conversation';
import {readOnlyProfile,conversationProfileRecord,conversationReadOnlyMessage,useConversationProfile,type ChatProfile} from './retired-chat-profile';
import {ManagedAgyControls,type ManagedAgyRun} from './components/managed-agy-card';
import {DiagnosticCard,type DiagnosticRequest} from './components/diagnostic-card';
import {DiagnosticBoundary} from './components/diagnostic-boundary';
import {StartupRecovery} from './components/startup-recovery';
import {recordAppEvent} from './app-diagnostics';
import {startupTrace} from './startup-diagnostics';
import {openSpeechSettings,speechState,subscribeSpeech,stopSpeech} from './speech';
import {SPEECH_CAPTURE_HELP} from './components/speech-options';
import {VoiceModelsCard} from './components/voice-models-card';
import 'react-native-get-random-values';
import {Button as KitButton} from './components/ui/button';
import {Text as KitText} from './components/ui/text';
import {Plus, ArrowUp, ArrowDown, ArrowLeft, Square, ChevronRight, ChevronDown, X, RefreshCw} from 'lucide-react-native';
import {menuRadii,themed,useTheme,useThemedValue} from './theme';
import {surfaceAnchors} from './surface-placement';
import {replyOutputPlacement,replyOutputRows} from './chat-replies';
import {ChatMotionProvider} from './chat-motion';
import {useTranscriptLayout,TranscriptGaps,TranscriptSeparator,entryTimestamp} from './transcript-layout';
import {AppMotionProvider} from './app-motion';
import {composerActivity} from './composer-activity';
import {mascotStateFromPhase,safeAgentMascot,DEFAULT_MASCOT,type AgentMascot} from './agent-mascot';
import {useReplySeen} from './use-reply-seen';
import {MotionSurface,PersistentMotionSurface} from './components/motion-surface';
import {OverlayHost,useOverlayHost,useOverlayScope} from './components/overlay-host';
import {MessageEntrance,MessageEntrances} from './components/message-entrance';
import {KeyboardLayout,KeyboardComposer,KeyboardCapsule,nativeKeyboardLayout} from './components/keyboard-layout';
import {InlineSurface} from './components/inline-surface';
import {visualDisplayHeight} from './visual-display-capability';
import {ThemeProvider} from './theme-provider';
import {AppearanceSettings} from './components/appearance-settings';
import {CacheSettings} from './components/cache-settings';
import {ToolsScreen,ToolsPresentationCache,type ToolsPage} from './components/tools-screen';
import {SkillLibraryList} from './components/library-sections';
import {cacheGeneration,readChatListCache,writeChatListCache} from './download-cache';
import {clearBackendSessionsCache} from './sessions-cache';
import {SettingsHome} from './components/settings-home';
import {SettingsGroup,SettingsRow,SectionHeading,SectionActions,SectionAction,SectionBody,SectionViewport,RoundAction} from './components/section-ui';
import {Bell,Volume2,MapPin,SlidersHorizontal,Download,Stethoscope,BookOpen} from 'lucide-react-native';
import {AgentsScreen} from './components/agents-screen';
import {CommandPalette} from './components/command-palette';
import {MessageSearchSheet} from './components/message-search-sheet';
import {WorkQueueSheet,type DeliveryCheckState} from './components/work-queue-sheet';
import {resolveMessageSearchMatchIndex} from './message-search';
import {type NavigationActionId} from './navigation-catalog';
import {buildWorkQueueSnapshot,canCheckOutgoingDelivery,canRetryOutgoingFromQueue,isNativeBackgroundItem,parseDeliveryAdmission} from './work-status';
import {buildConversationContextDisplay} from './context-usage';
import {type BottomDestination} from './components/bottom-tabs';
import {ChatNavigation,ChatNavigationOverlay} from './components/chat-navigation';
import {MenuReadCache} from './menu-read-cache';
import {DictationLiveBar,VoiceInputButton,type DictationLiveState} from './components/voice-input-button';
import {VoiceChatButton,VoiceChatPanel,SpeechRecoveryControl} from './components/voice-chat-controls';
import {useVoiceChat} from './use-voice-chat';
import {composerGeometry} from './composer-geometry';
import {ComposerStatusIndicator,ComposerStatusRecovery,DRAFT_LOAD_WARNING,DRAFT_SAVE_WARNING,type ComposerNotice} from './components/composer-recovery';
import type {VoiceInterest} from './voice-chat';
import {SideDrawer,type SessionAction} from './components/side-drawer';
import {workstationLabel,cleanWorkstationAlias} from './workstation-label';
import {WorkstationAliasEditor} from './components/workstation-alias-editor';
import {useAgentOverview,type AgentSession,type OverviewAgent,type SessionFilter} from './use-agent-overview';
import {BuildCard,BuildUpdateIndicator,type UpdateIndicatorState} from './components/build-card';
import {LiveStatus} from './components/live-status';
import {HindsightActivity,AgentReportActivity,LearningActivity} from './components/passive-activity';
import {useBuildStatus} from './use-build-status';
import {OutgoingAttachments} from './components/outgoing-attachments';
import {visibleOutgoing,editableUnsentAttachments,mergeOutgoing,outgoingAnchor,outgoingLabel,transcriptKey,type OutgoingMessage} from './message-outbox';
import {QuestionCard,type Question} from './components/question-card';
import {NotesScreen,MAX_NOTE_DRAFT_INSERT_CHARS} from './components/notes-screen';
import {DraftInput,composerTransition} from './components/draft-input';
import {SkillPicker} from './components/skill-picker';
import {skillQuery,pickerRequest} from './skill-picker';
import {useBackNavigation} from './use-back-navigation';
import {PhoneToolsSettings} from './components/phone-tools-settings';
import {KeepConnectedSettings} from './components/keep-connected-settings';
import {workstationHealth} from './connection-diagnostics';
import {copyAppDiagnostics} from './app-diagnostics';
import {ModelContent} from './components/model-content';
import {ChatBubble,needsWideBubble} from './components/chat-bubble';
import {ChatHeader,CHAT_HEADER_HEIGHT} from './components/chat-header';
import {EdgeFade} from './components/edge-fade';
import {chatPalettes} from './chat-theme';
import {PeerAdmission} from './components/peer-admission';
import {AttachmentPicker} from './components/attachment-picker';
import {PlusMenu} from './components/plus-menu';
import {PlusMenuPlacement} from './components/plus-menu-placement';
import {MessageActionSheet,type BubbleActionTarget} from './components/message-action-sheet';
import {TouchTarget} from './components/touch-target';
import {AttachmentThumbnail,type DraftAttachment} from './components/attachment-thumbnail';
import {DrawingEditor} from './components/drawing-editor';
import {useScopedSnapshot} from './use-scoped-snapshot';
import {useLibraryDrafts,useLibraryOperations,type LibraryChange} from './use-library-editor';
import {useChatFollow} from './use-chat-follow';
import {ModelPicker,type ModelChoice,type ModelOption} from './components/model-picker';
import {RuntimePicker,DEFAULT_CHAT_RUNTIMES,compactRuntimeLabel,type ChatRuntimeId,type ChatRuntimeOption,type ExternalRuntimeId,type ExternalRuntimeModelChoice,type RuntimeModelCatalog,type RuntimeThinkingOption} from './components/runtime-picker';
import {linkToolResults} from './tool-results';
import {useTranscriptLiveTools} from './transcript-live-tools';
import {hasAcpOutcome,hasInlineChatContent,inputAttribution,isActiveSubagent,isContextResetEntry,memoryStatusText,learningStatusText,compactMemoryStatuses,isCompactActivityEntry,parseAgentExchange} from './chat-presentation';
import {ChatExchangeMarker} from './components/chat-exchange-marker';
import {AwaitingRepliesPill,type AwaitingReplyItem} from './components/awaiting-replies-pill';
import {ToolContent} from './components/tool-content';
import {CHAT_CONTENT_GAP} from './tool-presentation';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Alert,
  ActivityIndicator,
  AppState,
  NativeModules,
  useWindowDimensions,
  Keyboard,
  PermissionsAndroid,
  Platform,
  FlatList,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from 'react-native-keychain';
import {readBackendCredential,replaceBackendCredential} from './backend-credential';
import {reuseSnapshotEntries,sameSnapshotValue} from './snapshot-cache';
import {snapshotStream,type SnapshotStream,type SnapshotLifecycle} from './snapshot-stream';
import {chatSnapshotStream,continuousSnapshotSupported,type ChatSnapshotStream} from './continuous-snapshot-stream';
import {useStoredHistory} from './stored-history';
import {createHotHistoryCache,readHistoryCache,type HotHistoryCache} from './history-cache';
import {snapshotPersistence} from './snapshot-persistence';
import {useKeyboardInset} from './keyboard-inset';
import { v4 as uuid } from 'uuid';
import { PairingInvitation, Message, Attachment, attachmentMessageProblem, TransferLimits, InteractiveSummary, NativeWork } from '../../src/contracts';
type Entry = ImageAttachmentRow;
type Chat = { id: number; meta?: { title: string; pinned?:boolean;archived?:boolean;trashed?:boolean;profile?:ChatProfile }; owner?: {conversationId?:number;taskId?:number} };
// A list/metadata refresh may omit a historical immutable profile. Keep that
// evidence without retaining stale titles or other session metadata.
function preserveReadOnlyProfile(previous:Chat|undefined,current:Chat):Chat {
  const profile=conversationProfileRecord(previous?{profile:previous.meta?.profile}:undefined,{profile:current.meta?.profile})?.profile;
  return readOnlyProfile(profile)?{...current,meta:{...current.meta,title:current.meta?.title??previous?.meta?.title??'Conversation',profile}}:current;
}
function mergeChatRows(previous:Chat[],incoming:Chat[]):Chat[] {
  const rows=new Map(previous.map(row=>[row.id,row]));
  for(const row of incoming)rows.set(row.id,preserveReadOnlyProfile(rows.get(row.id),row));
  return Array.from(rows.values()).sort((a,b)=>b.id-a.id);
}
const snapshotLifecycle:SnapshotLifecycle={
 active:()=>AppState.currentState!=='background'&&AppState.currentState!=='inactive',
 subscribe:listener=>AppState.addEventListener('change',state=>listener(state==='active')),
};
type Snapshot = { entries: Entry[]; docs: Record<string, any>; work?:ReturnType<typeof NativeWork.parse>[] };
function Button({label,onPress,disabled=false,accessibilityLabel,menu=false}: {menu?:boolean;label:string;onPress:()=>void;disabled?:boolean;accessibilityLabel?:string}) {
 const styles=useThemedValue(stylesTheme);

  return <KitButton variant="secondary" accessibilityLabel={accessibilityLabel??label} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[styles.button,menu&&styles.menuButton]}><KitText style={[styles.buttonText,menu&&styles.menuButtonText]}>{label}</KitText></KitButton>;
}
function IconButton({icon:Icon,label,onPress,disabled=false,primary=false,accentFill,accentInk}:{icon:typeof Plus;label:string;onPress:()=>void;disabled?:boolean;primary?:boolean;accentFill?:string;accentInk?:string}) {
 const {colors}=useTheme();

 return <KitButton variant="ghost" size="icon" accessibilityLabel={label} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={{width:48,height:48,borderRadius:24,backgroundColor:'transparent',opacity:disabled?0.4:1}}>{primary?<View pointerEvents="none" style={{width:36,height:36,borderRadius:18,backgroundColor:accentFill??colors.accent,alignItems:'center',justifyContent:'center'}}><Icon size={Icon===Square?14:20} color={accentInk??colors.onAccent} fill={Icon===Square?(accentInk??colors.onAccent):'none'} strokeWidth={2.4}/></View>:<Icon size={22} color={colors.foreground}/>}</KitButton>;
}
/** Unlabelled card when the page heading already supplies the section name. */
function SettingsCard({children}:{children:React.ReactNode}) {
 const {menuChrome}=useTheme();
 return <View style={[menuChrome.card,{paddingHorizontal:16,paddingVertical:4,marginBottom:20}]}>{children}</View>;
}
function Disclosure({label,children,menu=false,row=false}:{row?:boolean;menu?:boolean;label:string;children:React.ReactNode}) {
 const {colors,shadows}=useTheme();

 const [open,setOpen]=useState(false);
 return <View><KitButton variant="ghost" accessibilityLabel={label} accessibilityState={{expanded:open}} onPress={()=>setOpen(!open)} style={[{minHeight:48,height:'auto',justifyContent:'flex-start',paddingHorizontal:0},menu&&menuButtonChrome({colors,shadows}).pill,row&&{paddingVertical:14,minHeight:56,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.subtle,flexDirection:'row',gap:12}]}><KitText style={[{color:colors.muted,fontSize:13,flexShrink:1},menu&&menuButtonChrome({colors,shadows}).label,row&&{color:colors.foreground,fontSize:14,lineHeight:22,flex:1}]}>{label}</KitText>{open?<ChevronDown size={16} color={colors.muted}/>:<ChevronRight size={16} color={colors.muted}/>}</KitButton>{open&&(row?<View style={{gap:12,paddingBottom:16}}>{children}</View>:children)}</View>;
}
function textOf(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value))
    return value
      .map(v =>
        v?.type === 'text'
          ? v.text
          : v?.type === 'toolCall'
          ? `Tool: ${v.name}\n${JSON.stringify(v.arguments)}`
          : v?.type === 'thinking'
          ? ''
          : JSON.stringify(v),
      )
      .join('\n');
  return JSON.stringify(value);
}
const SHORT_THINKING:Record<string,string>={off:'',minimal:'Min',low:'Low',medium:'Med',high:'High',xhigh:'Max',max:'Max'};
function compactModelLabel(model?:{provider?:string;modelId?:string},thinking?:string):string{
  const id=model?.modelId?.trim();if(!id)return '';
  const tail=id.includes('/')?id.slice(id.lastIndexOf('/')+1):id;
  const clean=tail.replace(/-\d{8}$/,'');
  const effort=thinking?(SHORT_THINKING[thinking]??thinking):'';
  return effort?`${clean} · ${effort}`:clean;
}
const transcriptKeyExtractor=(item:Entry)=>item.displayKey??transcriptKey(item);
type TranscriptActions={
  openSurface:(item:{backendId:string;rootScope:string;value:ReturnType<typeof InteractiveSummary.parse>})=>void;
  openSchedules:()=>void;
  attachmentAction:(action:'upload'|'save'|'preview',raw?:unknown)=>void;
  removeUnsentAttachment:(messageId:string,fileId:string)=>void;
  retryOutgoing:(item:OutgoingMessage)=>void;
  loadHistory:()=>void;
  refreshHistory:()=>void;
  respondManagedAgy:(value:any)=>Promise<any>;
  respondDiagnostic:(value:any)=>Promise<any>;
  answerQuestion:(questionId:string,text:string)=>Promise<void>;
  setVisualWidth:(width:number)=>void;
  openMessageActions:(target:BubbleActionTarget)=>void;
  openConversation:(conversationId:number)=>void;
};
function BubbleDeliveryStatus({delivery,failed,itemId,ordinaryChat,onRemove,onRetry}:{delivery?:string;failed?:OutgoingMessage;itemId:number;ordinaryChat:boolean;onRemove:(messageId:string,fileId:string)=>void;onRetry:(item:OutgoingMessage)=>void}){
  const {colors}=useTheme();
  return <>
    {delivery&&<Text accessibilityLiveRegion={itemId<0?'polite':'none'} style={{color:colors.bubbleMuted,fontSize:11,lineHeight:18,minHeight:18,marginTop:6,alignSelf:'flex-end'}}>{delivery}</Text>}
    {failed&&<View style={{gap:4}}>{failed.attachmentRecovery&&editableUnsentAttachments(failed)&&failed.files.map(file=><Button key={file.id} label={`Remove ${file.name} from unsent message`} disabled={!ordinaryChat} onPress={()=>onRemove(failed.id,file.id)}/>)}{!!failed.lastError&&<Text style={{color:colors.bubbleMuted,fontSize:12,lineHeight:19}}>{failed.lastError}</Text>}<Button disabled={!ordinaryChat} label={failed.admitted||failed.uncertain?"Check delivery":"Retry sending"} onPress={()=>onRetry(failed)}/></View>}
  </>;
}
const TranscriptRow=React.memo(function TranscriptRow({item,turn,inActivity=false,onTurn,turnMascot,turnAnimate=false,dateLabel,isChild,backend,backends,active,screen,navigationOpen,actions,drawingEditor,ordinaryChat,inlineSurface,scheduleJob,optimistic,remoteArtifactIds,results,messageEntrances,actionsRef}:{
  item:Entry;turn?:TurnActivity;inActivity?:boolean;onTurn:(id:string)=>void;turnMascot?:AgentMascot;turnAnimate?:boolean;dateLabel?:string;isChild:boolean;backend?:Backend;backends:Backend[];active:boolean;screen:string;navigationOpen:boolean;actions:boolean;drawingEditor:boolean;ordinaryChat:boolean;
  inlineSurface?:{backendId:string;rootScope:string;value:ReturnType<typeof InteractiveSummary.parse>};
  scheduleJob?:any;optimistic?:OutgoingMessage;remoteArtifactIds:string[];
  results:Map<string,any>;messageEntrances:MessageEntrances;actionsRef:React.RefObject<TranscriptActions>;
}){
  const {colors,scheme}=useTheme();
  const chatPalette=chatPalettes[scheme];
  const styles=useThemedValue(stylesTheme);
  if(item.inlineSurfaceId){return inlineSurface&&backend?<View testID={`surface-entry-${item.inlineSurfaceId}`}><InlineSurface backend={backend} surface={inlineSurface.value} onExpand={()=>actionsRef.current.openSurface(inlineSurface)}/></View>:null;}
  const attribution=inputAttribution(item),user=attribution.owner;
  const memoryStatus=memoryStatusText(item),learningStatus=learningStatusText(item),agentExchange=parseAgentExchange(item);
  const peerAdmission=item.kind==='bob.peer-admission';
  const parsedArtifact=(item.kind==='bob.artifact'||item.kind==='bob.file')?Attachment.safeParse(item.data):undefined;
  const artifact=!!parsedArtifact?.success;
  const imageGroup=artifact?item.imageAttachments:undefined;
  const messageImages=item.kind==='bob.user'?item.messageImages:undefined;
  const fallback=()=>textOf(item.data)||'Stored event has no displayable text.';
  const originalText=item.kind==='bob.user'&&item.data&&typeof item.data==='object'&&'text' in item.data&&typeof item.data.text==='string'?item.data.text:undefined;
  const scheduleReceipt=item.kind==='bob.schedule-receipt',scheduleAlert=item.kind==='bob.schedule-alert';
  const mediaActive=active&&(isChild?screen==='Agents':screen==='Chat'&&!navigationOpen&&!actions&&!drawingEditor);
  const fileActive=active&&(isChild?screen==='Agents':screen==='Chat'&&!navigationOpen&&!actions);
  const body=scheduleReceipt?<ScheduleReceipt job={scheduleJob} onOpen={()=>actionsRef.current.openSchedules()}/>:scheduleAlert?<ScheduleAlert data={item.data} onOpen={()=>actionsRef.current.openSchedules()}/>:originalText!==undefined?<Text selectable style={[styles.message,user&&{color:chatPalette.ownerInk}]}>{originalText}</Text>:peerAdmission?<PeerAdmission data={item.data} peerName={backends.find(b=>b.backendId===(item.data as {peerId?:string}|undefined)?.peerId)?.name}/>:imageGroup&&backend?<ImageAttachments backend={backend} artifacts={imageGroup} active={mediaActive} fromBob={item.kind==='bob.file'} onOpen={image=>actionsRef.current.attachmentAction('preview',image)} onSave={image=>actionsRef.current.attachmentAction('save',image)}/>:artifact&&parsedArtifact?.success&&backend?<FileAttachment backend={backend} artifact={parsedArtifact.data} active={fileActive} fromBob={item.kind==='bob.file'} onOpen={()=>actionsRef.current.attachmentAction('preview',item.data)} onSave={()=>actionsRef.current.attachmentAction('save',item.data)}/>:item.model?.length?<View style={{gap:isCompactActivityEntry(item)?0:CHAT_CONTENT_GAP}}>{item.model.map((m,i)=>m.role==='toolResult'?<ToolContent quiet key={m.toolCallId??i} name={m.toolName??'Result'} content="Arguments are outside the loaded history." result={(m.toolCallId?results.get(m.toolCallId):undefined)??{content:m.content,status:m.isError?'failed':'done',isError:m.isError}}/>:<ModelContent bubbleText={m.role==='assistant'} speakable={m.role==='assistant'&&!item.liveResponse} streaming={!!item.liveResponse} showTools={!item.liveResponse&&!inActivity} showReasoning={!inActivity} quietTools key={i} value={m.content} results={results}/>)}</View>:<Text selectable style={[styles.message,user&&{color:chatPalette.ownerInk}]}>{fallback()}</Text>;
  const delivery=item.id<0?(item.data as {localDelivery?:string}|undefined)?.localDelivery:item.kind==='bob.user'&&(item.data as {requestId?:string}|undefined)?.requestId?'Sent':undefined;
  const failed=optimistic?.rejected?optimistic:undefined;
  const assistant=item.kind==='pi.assistant'||item.model?.some(m=>m.role==='assistant');
  const copyableText=originalText!==undefined?originalText:assistant&&item.model?.length?item.model.filter(m=>m.role==='assistant').map(m=>textOf(m.content)).filter(Boolean).join('\n').trim():undefined;
  const hiddenByActivity=inActivity&&item.kind==='pi.assistant'&&!copyableText;
  if(hiddenByActivity&&!turn&&!dateLabel)return null;
  const onBubbleLongPress=copyableText&&!(assistant&&needsWideBubble(copyableText))?()=>actionsRef.current.openMessageActions({text:copyableText,timestamp:entryTimestamp(item),canBtw:ordinaryChat&&!isChild}):undefined;
  return <View testID={`history-entry-${item.id}`}>
    {!!dateLabel&&<View testID={`chat-date-divider-${item.id}`} style={{alignItems:'center',paddingVertical:10}}><View style={{paddingHorizontal:12,paddingVertical:4,borderRadius:999,backgroundColor:colors.surface,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border}}><Text typography="ui" style={{fontSize:11,lineHeight:16,color:colors.muted}}>{dateLabel}</Text></View></View>}
    {turn&&<TurnActivityRow activity={turn} mascot={turnMascot} animate={turnAnimate} onPress={()=>onTurn(turn.id)}/>}
    {!hiddenByActivity&&(isContextResetEntry(item)?<View testID={`context-reset-divider-${item.id}`} accessible accessibilityLabel="Context cleared" style={{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:14,paddingHorizontal:8}}><View style={{flex:1,height:StyleSheet.hairlineWidth,backgroundColor:colors.border}}/><Text typography="ui" style={{fontSize:12,lineHeight:16,color:colors.muted}}>Context cleared</Text><View style={{flex:1,height:StyleSheet.hairlineWidth,backgroundColor:colors.border}}/></View>:agentExchange?<ChatExchangeMarker exchange={agentExchange} onOpenConversation={actionsRef.current.openConversation}/>:memoryStatus!==undefined?<HindsightActivity entry={item}/>:learningStatus!==undefined?<LearningActivity entry={item}/>:item.kind==='bob.subagent-report'?<AgentReportActivity entry={item}>{body}</AgentReportActivity>:hasInlineChatContent(item)&&<MessageEntrance registry={messageEntrances} id={item.kind==='bob.user'?(item.data as {requestId?:string}|undefined)?.requestId:undefined}><ChatBubble onLongPress={onBubbleLongPress} style={imageGroup||(messageImages&&messageImages.length>1)?{width:'100%'}:undefined} variant={user?'owner':artifact&&item.kind==='bob.artifact'?'upload':'activity'}>{user||assistant||artifact||peerAdmission||scheduleReceipt||scheduleAlert?body:<Disclosure label={attribution.label??item.kind.replace(/^(pi|bob)\./,'').replaceAll('-',' ')}>{body}</Disclosure>}{!!messageImages?.length&&backend&&<ImageAttachments backend={backend} artifacts={messageImages} pendingAttachments={optimistic&&optimistic.files.length>0?<OutgoingAttachments inline item={optimistic} remoteArtifactIds={remoteArtifactIds}/>:undefined} active={mediaActive} fromBob={false} onOpen={image=>actionsRef.current.attachmentAction('preview',image)}/>}
  {!messageImages?.length&&optimistic&&optimistic.files.length>0&&<OutgoingAttachments item={optimistic} remoteArtifactIds={remoteArtifactIds}/>}<BubbleDeliveryStatus delivery={delivery} failed={failed} itemId={item.id} ordinaryChat={ordinaryChat} onRemove={(id,fileId)=>actionsRef.current.removeUnsentAttachment(id,fileId)} onRetry={value=>actionsRef.current.retryOutgoing(value)}/></ChatBubble></MessageEntrance>)}
  </View>;
});
const EMPTY_STRING_ARRAY:string[]=[];
const TranscriptView=React.memo(function TranscriptView({v,onLiveTurnChange,isChild,footerClearance,topClearance=0,scope,child,active,screen,navigationOpen,actions,drawingEditor,ordinaryChat,pending,waitingForAnswer,composerHeight,outboxError,backend,backends,recorded,display,history,follow,inlineSurfaceById,outgoing,messageEntrances,actionsRef}:{
  onLiveTurnChange?:(live?:{activity:TurnActivity;open:()=>void})=>void;
  v?:Snapshot;isChild:boolean;footerClearance:number;topClearance?:number;scope:string;child?:number;active:boolean;screen:string;navigationOpen:boolean;actions:boolean;drawingEditor:boolean;ordinaryChat:boolean;pending?:string;waitingForAnswer:boolean;composerHeight:number;outboxError?:string;backend?:Backend;backends:Backend[];
  recorded:{entries:Entry[];rawEntries:Entry[];results:Map<string,any>};
  display:{entries:Entry[];gaps:ReadonlyMap<number,number>;dates:ReadonlyMap<number,string>;legacyLive:boolean};
  history:ReturnType<typeof useStoredHistory>;
  follow:ReturnType<typeof useChatFollow<Entry>>;
  inlineSurfaceById:Map<string,{backendId:string;rootScope:string;value:ReturnType<typeof InteractiveSummary.parse>}>;
  outgoing:OutgoingMessage[];messageEntrances:MessageEntrances;actionsRef:React.RefObject<TranscriptActions>;
}){
  const {colors,scheme}=useTheme();
  const chatPalette=chatPalettes[scheme];
  const styles=useThemedValue(stylesTheme);
  const stored=history.page;
  const optimisticByLocalId=useMemo(()=>{
    if(isChild||!outgoing.length)return undefined;
    const map=new Map<number,OutgoingMessage>();
    for(const value of outgoing)if(value.scope===scope)map.set(value.localId,value);
    return map.size?map:undefined;
  },[isChild,outgoing,scope]);
  const remoteArtifactIdsByChat=useMemo(()=>{
    if(!optimisticByLocalId)return undefined;
    const map=new Map<number,string[]>();
    for(const entry of recorded.rawEntries){
      if(entry.kind!=='bob.artifact')continue;
      const parsed=Attachment.safeParse(entry.data);
      if(!parsed.success)continue;
      const list=map.get(parsed.data.conversationId);
      if(list)list.push(parsed.data.id);else map.set(parsed.data.conversationId,[parsed.data.id]);
    }
    return map;
  },[optimisticByLocalId,recorded.rawEntries]);
  const timelineScope=JSON.stringify([scope,backend?.endpoint,backend?.deviceId,isChild?child:null]);
  const timelineVisible=active&&(isChild?screen==='Agents'&&!navigationOpen:screen==='Chat'&&!navigationOpen&&!actions&&!drawingEditor);
  const turnIdentity=v?.docs['bob.agent-identity'];
  const turnMascot=safeAgentMascot(turnIdentity?.mascot)??(!turnIdentity?.photo?DEFAULT_MASCOT:undefined);
  const {byAnswer,live:liveTurn,ownedEntryIds,selected,openTurn,closeTurn}=useTurnTimeline(
    timelineScope,timelineVisible,recorded.rawEntries,recorded.results,v?.docs['pi.live'],v?.docs['bob.runtime']?.activeRun,
  );
  const visibleLiveTurn=liveTurn&&(liveTurn.running||liveTurn.steps.length>0)?liveTurn:undefined;
  // Share the actual live turn with ChatHeader so running chain-of-thought lives
  // under the agent name and opens the same TurnActivitySheet on tap.
  const openTurnRef=useRef(openTurn);
  openTurnRef.current=openTurn;
  const runningTurn=visibleLiveTurn?.running?visibleLiveTurn:undefined;
  useLayoutEffect(()=>{
    if(!onLiveTurnChange)return;
    if(runningTurn){
      const id=runningTurn.id;
      onLiveTurnChange({activity:runningTurn,open:()=>openTurnRef.current(id)});
    }else{
      onLiveTurnChange(undefined);
    }
    return ()=>onLiveTurnChange(undefined);
  },[onLiveTurnChange,runningTurn]);
  const schedules=v?.docs['bob.schedules'];
  const renderItem=useCallback(({item}:{item:Entry})=>{
    const inlineSurface=item.inlineSurfaceId?inlineSurfaceById.get(item.inlineSurfaceId):undefined;
    const scheduleId=item.kind==='bob.schedule-receipt'?(item.data as {id?:string}|undefined)?.id:undefined;
    const optimistic=item.id<0?optimisticByLocalId?.get(item.id):undefined;
    const remoteArtifactIds=optimistic?(remoteArtifactIdsByChat?.get(optimistic.chat)??EMPTY_STRING_ARRAY):EMPTY_STRING_ARRAY;
    const turn=!item.liveResponse?byAnswer.get(item.id):undefined;
    return <TranscriptRow item={item} turn={turn&&(turn.steps.length||turn.plan||hasAcpOutcome(item))?turn:undefined} inActivity={ownedEntryIds.has(item.id)} onTurn={openTurn} turnMascot={turnMascot} turnAnimate={timelineVisible} dateLabel={display.dates.get(item.id)} isChild={isChild} backend={backend} backends={backends} active={active} screen={screen} navigationOpen={navigationOpen} actions={actions} drawingEditor={drawingEditor} ordinaryChat={ordinaryChat} inlineSurface={inlineSurface} scheduleJob={scheduleId?schedules?.[scheduleId]:undefined} optimistic={optimistic} remoteArtifactIds={remoteArtifactIds} results={recorded.results} messageEntrances={messageEntrances} actionsRef={actionsRef}/>;
  },[byAnswer,ownedEntryIds,openTurn,turnMascot,timelineVisible,display.dates,isChild,backend,backends,active,screen,navigationOpen,actions,drawingEditor,ordinaryChat,inlineSurfaceById,schedules,optimisticByLocalId,remoteArtifactIdsByChat,recorded.results,messageEntrances,actionsRef]);
  const contentContainerStyle=useMemo(()=>[styles.messages,{gap:0},!isChild?{paddingTop:16,paddingBottom:topClearance+12}:{paddingTop:footerClearance+16}],[styles.messages,isChild,footerClearance,topClearance]);
  const scrollIndicatorInsets=useMemo(()=>({top:isChild?0:topClearance,bottom:isChild?footerClearance:0}),[isChild,footerClearance,topClearance]);
  const maintainVisibleContentPosition=useMemo(()=>follow.following?undefined:{minIndexForVisible:0},[follow.following]);
  return (
    <ChatMotionProvider active={active&&(isChild?screen==='Agents':screen==='Chat'&&!navigationOpen&&!actions&&!drawingEditor)}>
    <View style={{flex:1}}>
    {isChild&&<View style={{paddingHorizontal:24}}><Disclosure label="Conversation history">
      <View style={{flexDirection:'row',gap:8,alignItems:'center'}}>
        <View style={{flex:1}}><Button label={stored?(stored.next?'Load earlier stored history':'Refresh stored history'):'Load stored history'} disabled={!history.ready||history.loading} onPress={()=>actionsRef.current.loadHistory()} /></View>
        <Button label="↑" accessibilityLabel="Jump to oldest loaded entry" onPress={follow.oldest} />
      </View>
      {stored&&<Text style={styles.caption}>{stored.items.length} stored entries loaded · {stored.next?'more available':'end of last scan'}. Stored history is not unlimited model context.</Text>}
    </Disclosure></View>}
    <TranscriptGaps value={display.gaps}>
    <FlatList
      testID={isChild?'child-history-list':'chat-history-list'}
      showsVerticalScrollIndicator={false}
      showsHorizontalScrollIndicator={false}
      ref={follow.list}
      {...follow.props}
      key={!isChild?scope:`${scope}:child:${child}`}
      // Full-height viewport allows content to pass smoothly underneath the fade.
      style={{ flex: 1 }}
      // First native position is the latest message, even before any cell
      // heights are measured. No launch-time trip through older history.
      inverted
      initialScrollIndex={0}
      // Long Markdown replies and authenticated media are expensive native
      // subtrees. Mount the latest viewport in small batches rather than the
      // RN default ten permanently retained cells plus 21 viewports. This is
      // virtualization only: all entries and reader-anchor behavior remain.
      initialNumToRender={4}
      maxToRenderPerBatch={4}
      windowSize={7}
      data={display.entries}
      // Preserve an older-message reader's anchor. At latest, keep native
      // offset zero instead of preserving an old cell and scrolling it back.
      maintainVisibleContentPosition={maintainVisibleContentPosition}
      keyExtractor={transcriptKeyExtractor}
      contentContainerStyle={contentContainerStyle}
      ItemSeparatorComponent={TranscriptSeparator}
      ListHeaderComponentStyle={{paddingTop:CHAT_CONTENT_GAP}}
      ListFooterComponentStyle={{paddingBottom:CHAT_CONTENT_GAP}}
      ListFooterComponent={<View style={{gap:12}}>
        {stored?.next&&<Button label={history.loading?'Loading history…':'Load earlier messages'} disabled={history.loading} onPress={()=>{follow.pause();actionsRef.current.loadHistory();}}/>}
        {!!history.error&&<View style={{gap:8}}><Text accessibilityLiveRegion="polite" style={styles.caption}>Couldn’t load stored history: {history.error}</Text><Button label="Retry loading history" disabled={history.loading} onPress={()=>actionsRef.current.refreshHistory()}/></View>}
      </View>}
      ListEmptyComponent={recorded.rawEntries.length?undefined:<View style={{paddingVertical:24,gap:12}}>
        {isChild&&!!emptyConversationMessage(history)&&<Text accessibilityLiveRegion="polite" style={styles.caption}>{emptyConversationMessage(history)}</Text>}
      </View>}
      scrollIndicatorInsets={scrollIndicatorInsets}
      ListHeaderComponent={<View style={{gap:CHAT_CONTENT_GAP}} onLayout={event=>{const {width,height}=event.nativeEvent.layout;if(!isChild)actionsRef.current.setVisualWidth(width);follow.setHeaderHeight(height);}}>
        {!isChild&&!!outboxError&&<Text testID="outbox-storage-error" accessibilityLiveRegion="polite" style={styles.caption}>Device storage issue • keep Bob open. Pending messages may not be saved.</Text>}
        {!!visibleLiveTurn&&(isChild||!visibleLiveTurn.running)&&<TurnActivityRow activity={visibleLiveTurn} mascot={turnMascot} animate={timelineVisible} onPress={()=>openTurn(visibleLiveTurn.id)}/>}
        <LiveStatus live={v?.docs['pi.live']} showProgress={isChild}/>
        {/* Native generation rows retain their list identity when committed.
            Older servers without a task identity keep the bounded legacy slot. */}
        {display.legacyLive && v?.docs['pi.live']?.generation?.message && <ModelContent bubbleText streaming speakable={false} showTools={false} value={v.docs['pi.live'].generation.message.content} results={recorded.results}/>}
        {!isChild&&((v?.docs['bob.managed-agy']?.runs??[]) as ManagedAgyRun[]).filter(run=>['approval','running'].includes(run.status)).map(run=><ManagedAgyControls key={`${scope}:${run.id}`} run={run} respond={value=>actionsRef.current.respondManagedAgy(value)}/>)}
        {!isChild&&((v?.docs['bob.diagnostics']?.requests??[]) as DiagnosticRequest[]).filter(item=>['pending','approved'].includes(item.status)).map(item=><DiagnosticCard key={`${scope}:${item.id}`} request={item} respond={value=>actionsRef.current.respondDiagnostic(value)}/>)}
        {!isChild&&waitingForAnswer&&v?.docs['bob.questions']?.pending&&<QuestionCard key={`${scope}:${v.docs['bob.questions'].pending.id}`} question={v.docs['bob.questions'].pending as Question} disabled={!ordinaryChat||!!pending} onAnswer={text=>actionsRef.current.answerQuestion(v.docs['bob.questions'].pending.id,text)}/>}
        {/* Inverted header is the physical bottom of the chat. Keep live
            replies and the composer clearance here, below stored messages. */}
        {!isChild&&<View pointerEvents="none" accessible={false} style={{height:composerHeight+8}}/>}
      </View>}
      renderItem={renderItem}
    />
    </TranscriptGaps>
    <TurnActivitySheet key={timelineScope} activity={selected} onClose={closeTurn}/>
    {isChild&&follow.showJump&&<Pressable accessibilityRole="button" accessibilityLabel="Scroll to latest child message" onPress={follow.resume} style={{position:'absolute',bottom:footerClearance+16,right:20,width:48,height:48,borderRadius:24,alignItems:'center',justifyContent:'center',backgroundColor:colors.surface,borderColor:colors.border,borderWidth:1}}><ArrowDown size={22} color={colors.foreground}/></Pressable>}
    </View>
    </ChatMotionProvider>
  );
});
const SessionMain=React.memo(function SessionMain({target,active,command,destination,shell,menuReads,hotHistory,updateIndicator,updatesOpen=false,onUpdates,onUpdatesVisible,onEditorReady,onNoteDraftReady}:{updateIndicator?:React.ReactNode;onEditorReady?:()=>void;updatesOpen?:boolean;menuReads:MenuReadCache;hotHistory?:HotHistoryCache;target?:SessionTarget;active:boolean;command:number;destination:SessionDestination;shell:SessionShell;onUpdates?:()=>void;onUpdatesVisible?:(value:{scope:string;visible:boolean})=>void;onNoteDraftReady?:(handler?:{scope:string;backendId:string;insert:(text:string)=>boolean})=>void}) {
  const {backends,setBackends,notifyEnabled,setNotifyEnabled,phoneTools,phoneLocation,keepConnected}=shell;
  const {outbox,backgroundOutbox,outgoing,outboxError,backgroundReady,drainOutbox,drainLatest,drafts,draftAttachments,setDraftAttachments,reportLoaded,attachmentCleanup}=shell.runtime;
  const backend=backends.find(value=>value.backendId===target?.backendId),chat=target?.chat;
  const continuous=active&&keepConnected.enabled&&continuousSnapshotSupported();
  const continuousLatest=useRef(continuous);continuousLatest.current=continuous;
  const activeVisit=useRef({active});if(activeVisit.current.active!==active)activeVisit.current={active};
  const visit=activeVisit.current;
  const mounted=useRef(true);
  useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const attachmentTransport=useRef({key:''});
  const attachmentTransportKey=JSON.stringify([backend?.backendId,backend?.endpoint,chat]);
  if(attachmentTransport.current.key!==attachmentTransportKey)attachmentTransport.current={key:attachmentTransportKey};
  const isVisible=()=>mounted.current&&activeVisit.current===visit&&visit.active;
  const setChat=(id:number|undefined)=>{if(backend&&isVisible())shell.selectSession({backendId:backend.backendId,chat:id});};

 const {colors,scheme,shadows}=useTheme();
 const chatPalette=chatPalettes[scheme];
 const styles=useThemedValue(stylesTheme);
 const menuTheme=useMenuTheme(),menuStyles=stylesTheme(menuTheme),menuColors=menuTheme.colors;

  const insets = useSafeAreaInsets();
  const windowSize = useWindowDimensions();
  const [visualWidth,setVisualWidth] = useState(0);
  const [sectionLoading,setSectionLoading]=useState(false),[sectionError,setSectionError]=useState(''),[modelLoading,setModelLoading]=useState(false);
  const [toolsPage,setToolsPage]=useState<ToolsPage>('modules');
  const sectionRequest=useRef(0);
  const sectionTransport=JSON.stringify([backend?.backendId,backend?.endpoint,shell.connectionRevisions[backend?.backendId??'']??0]);
  const sectionOwner=useRef(sectionTransport);sectionOwner.current=sectionTransport;
  const [library,setLibrary]=useScopedSnapshot<any>(sectionTransport);
  const libraryDrafts=useLibraryDrafts(sectionTransport),libraryOps=useLibraryOperations(backend?.backendId??'',sectionTransport);
  const {skillName,setSkillName,skillText,setSkillText,skillDescription,setSkillDescription,skillEnabled,setSkillEnabled,skillEditing,setSkillEditing}=libraryDrafts;
  const [chatListBackend,setChatListBackend]=useState('');
  // Retained sessions each hold their own catalog; confirmed changes must reach
  // every copy without changing ownership or discarding restrictive evidence.
  useEffect(()=>shell.metadata.subscribe(event=>{
    if(event.scope!==sectionTransport)return;
    setChats(previous=>previous.map(item=>item.id===event.id?preserveReadOnlyProfile(item,{...item,meta:event.meta}):item));
  }),[sectionTransport,shell.metadata]);
  const [attachmentPicker,setAttachmentPicker]=useState<{scope:string;tab:'gallery'|'files';limit:number}>();
  const [drawingEditor,setDrawingEditor]=useState(false);
  const observedKeyboardInset = useKeyboardInset();
  const retainedKeyboard=useRef(observedKeyboardInset);if(active)retainedKeyboard.current=observedKeyboardInset;
  const keyboardInset=active?observedKeyboardInset:retainedKeyboard.current;
  const [composerHeight,setComposerHeight]=useState(84);
  const [composerRowHeight,setComposerRowHeight]=useState(50);
  const chatTopInset=Platform.OS==='android'?insets.top:0;
  const [chatHeaderHeight,setChatHeaderHeight]=useState(CHAT_HEADER_HEIGHT+16);
  const effectiveHeaderClearance=Math.max(chatHeaderHeight,chatTopInset+CHAT_HEADER_HEIGHT+16);
  const plusMenuAnchor=useRef<React.ComponentRef<typeof View>>(null);
  const [aliasTarget,setAliasTarget]=useState<Backend>();
  const [chats, setChats] = useState<Chat[]>([]),

    [draft, setDraft] = useState(''),
    [status, setStatus] = useState('Not paired'),
    [drawer, setDrawer] = useState(false),
    [navigationOpen,setNavigationOpen] = useState(false),
    [actions, setActions] = useState(false),
    [child, setChild] = useState<number>(),
    [agentTarget,setAgentTarget]=useState<{parentId:number;agent:OverviewAgent;title:string}>(),
    [childStatus,setChildStatus]=useState(''),
    [agentHistory,setAgentHistory]=useState(false),
    [sessionFilter,setSessionFilter]=useState<SessionFilter>('all'),
    [pairing, setPairing] = useState(''),
    [welcomeHelp, setWelcomeHelp] = useState(false),
    [welcomeManual, setWelcomeManual] = useState(false),
    [screen, setScreen] = useState<string>(()=>destination==='Sessions'?'Agents':destination==='Updates'?'Chat':destination),
    [surfaces, setSurfaces] = useState<{backendId:string; rootScope:string; value:ReturnType<typeof InteractiveSummary.parse>}[]>([]),
    [models, setModels] = useState<any[]>([]),
    [pending, setPending] = useState<string>();
  const [btwOpen,setBtwOpen]=useState(false),[btwIntent,setBtwIntent]=useState<{scope:string;id:string;text:string}>();
  const [paletteOpen,setPaletteOpen]=useState(false),[paletteQuery,setPaletteQuery]=useState('');
  const [messageSearchScope,setMessageSearchScope]=useState<string>();
  const [workQueueScope,setWorkQueueScope]=useState<string>();
  const [messageActionTarget,setMessageActionTarget]=useState<BubbleActionTarget>();
  const sectionTrail=useRef<string[]>([]);
  // Late library actions must never replace a newer editor draft or visit.
  const skillEditorEpoch=useRef(0);
  const sectionScroll=useRef<React.ComponentRef<typeof ScrollView>>(null);
  // Keep the host mounted, but never inherit another destination's offset.
  useLayoutEffect(()=>{sectionScroll.current?.scrollTo({y:0,animated:false});},[screen]);
  const sendReady=!backgroundOutbox||backgroundReady.includes(backend?.backendId??'');
  const [draftExpanded,setDraftExpanded]=useState(false);
  const [foreground,setForeground]=useState(snapshotLifecycle.active);
  useEffect(()=>{const listener=AppState.addEventListener('change',state=>setForeground(state==='active'));return()=>listener.remove();},[]);
  const [draftFocused,setDraftFocused]=useState(false),[slashDismissed,setSlashDismissed]=useState(false);
  useEffect(()=>setSlashDismissed(false),[draft,backend?.backendId,chat]);
  const slashQuery=skillQuery(draft);
  const skillPopupHeight=Math.max(0,Math.min(320,windowSize.height-keyboardInset-insets.top-insets.bottom-composerHeight-16));
  const selectedBackend = useRef('');
  selectedBackend.current = active?backend?.backendId??'':'';
  const identity = useRef(''),
    stream = useRef<ChatSnapshotStream | null>(null),
    draftReady = useRef(false);
  const scope = backend && chat ? `${backend.backendId}:${chat}` : '';
  const messageSearchOpen=active&&screen==='Chat'&&!!backend&&!!chat&&!!scope&&messageSearchScope===scope;
  const workQueueOpen=active&&screen==='Chat'&&!!backend&&!!chat&&!!scope&&workQueueScope===scope;
  const draftVisit=useRef({scope});if(draftVisit.current.scope!==scope)draftVisit.current={scope};
  const currentDraftVisit=draftVisit.current;
  const startupVisit=useMemo(()=>scope?startupTrace.open('conversation'):undefined,[currentDraftVisit]);
  useEffect(()=>{if(active)startupVisit?.mark('selected-context');},[startupVisit,active]);
  useEffect(()=>()=>startupVisit?.close(),[startupVisit]);
  const [draftLoadedVisit,setDraftLoadedVisit]=useState<object>(),[pendingLoadedVisit,setPendingLoadedVisit]=useState<object>();
  const [draftError,setDraftError]=useScopedSnapshot<'load'|'save'>(scope);
  const [draftLoadAttempt,setDraftLoadAttempt]=useState(0);
  const draftWriteVersion=useRef(0);
  const renderedDraftWriteVersion=draftWriteVersion.current;
  const composerReady=!!scope&&draftLoadedVisit===currentDraftVisit&&pendingLoadedVisit===currentDraftVisit;
  identity.current = scope;
  const hotSnapshot=scope?hotHistory?.read<Snapshot>(`history:${scope}`):undefined;
  const hotChildSnapshot=backend&&child?hotHistory?.read<Snapshot>(`history:${backend.backendId}:${child}`):undefined;
  const [view,setView]=useScopedSnapshot<Snapshot>(scope,hotSnapshot),[childView,setChildView]=useScopedSnapshot<Snapshot>(`${scope}:child:${child}`,hotChildSnapshot);
  // Portraits are ephemeral live evidence, never restored from the history cache.
  const [liveHelperPortraits,setLiveHelperPortraits]=useScopedSnapshot<unknown>(JSON.stringify([scope,backend?.endpoint,shell.connectionRevisions[backend?.backendId??'']??0]));
  const listedChat=chatListBackend===backend?.backendId?chats.find(item=>item.id===chat):undefined;
  const knownProfile=conversationProfileRecord(
    view?.docs['bob.profile']!==undefined?{profile:view.docs['bob.profile']}:undefined,
    view?.docs['bob.chat']?{profile:view.docs['bob.chat'].profile,model:view.docs['bob.chat'].model,thinkingLevel:view.docs['bob.chat'].thinkingLevel}:undefined,
    listedChat?{profile:listedChat.meta?.profile}:undefined,
  );
  const conversationProfile=useConversationProfile(scope,knownProfile,()=>request(`chats/${chat}/configure`,'GET',undefined,backend));
  useEffect(()=>{if(view)startupVisit?.mark('snapshot-applied');},[startupVisit,view]);
  const readOnly=readOnlyProfile(conversationProfile.profile);
  const ordinaryChat=conversationProfile.known&&!readOnly;
  const skillsAllowed=!chat||ordinaryChat;
  const skillsVisible=screen==='Tools'&&toolsPage==='skills'&&skillsAllowed;
  useEffect(()=>{startupVisit?.begin('profile-known');if(conversationProfile.known)startupVisit?.mark('profile-known');if(ordinaryChat)startupVisit?.mark('profile-writable');},[startupVisit,conversationProfile.known,ordinaryChat]);
  useEffect(()=>{if(!active||screen!=='Chat'||!composerReady||!ordinaryChat)return;const frame=requestAnimationFrame(()=>{startupVisit?.mark('editor-ready');onEditorReady?.();});return()=>cancelAnimationFrame(frame);},[active,screen,composerReady,ordinaryChat,onEditorReady,startupVisit]);
  const readOnlyMessage=conversationReadOnlyMessage(conversationProfile.profile);
  const [composerRecovery,setComposerRecovery]=useState<{visit:object}>();
  const composerNotices:ComposerNotice[]=[
    ...(draftError?[{label:draftError==='load'?'Not loaded':'Not saved',message:draftError==='load'?DRAFT_LOAD_WARNING:DRAFT_SAVE_WARNING}]:composerRecovery?.visit===currentDraftVisit&&!draftReady.current?[{label:'Not loaded',message:DRAFT_LOAD_WARNING+' Retrying…'}]:[]),
    ...(readOnly?[{label:'Read only',message:readOnlyMessage}]:[]),
    ...(chat&&!conversationProfile.known&&conversationProfile.error?[{label:'Chat unavailable',message:conversationProfile.error}]:[]),
  ];
  const composerRecoveryVisible=!!composerRecovery&&composerRecovery.visit===currentDraftVisit&&active&&screen==='Chat'&&composerNotices.length>0;
  const composerRecoveryOwner=useRef(composerRecovery);composerRecoveryOwner.current=composerRecovery;
  const composerStatusOwner=useRef({visit:currentDraftVisit,available:false});
  composerStatusOwner.current={visit:currentDraftVisit,available:active&&screen==='Chat'&&composerNotices.length>0};
  const recoveryVisible=useRef(composerRecoveryVisible);recoveryVisible.current=composerRecoveryVisible;
  const closeComposerRecovery=()=>{composerRecoveryOwner.current=undefined;setComposerRecovery(undefined);};
  useLayoutEffect(()=>{if(!composerRecoveryVisible)closeComposerRecovery();},[composerRecoveryVisible]);
  const writableConversation=useRef({scope,ordinaryChat});writableConversation.current={scope,ordinaryChat:ordinaryChat&&active};
  const canWriteConversation=(current=scope)=>isVisible()&&writableConversation.current.scope===current&&writableConversation.current.ordinaryChat;
  useEffect(()=>{
    if(!active)return;
    setNavigationOpen(false);setActions(false);setDrawer(false);setPaletteOpen(false);setMessageSearchScope(undefined);setWorkQueueScope(undefined);
    if(destination==='Chat'||destination==='Updates'){showChat();if(destination==='Updates')onUpdates?.();return;}
    if(destination==='Notes'||destination==='Settings'||destination==='Tools'){run(()=>openSection(destination,false));return;}
    setScreen(destination==='Sessions'?'Agents':destination);
  },[active,command]);
  const attachments=draftAttachments[scope]??[];
  const hasDraft=!!draft.trim()||attachments.length>0;
  const latestDraft=useRef(draft);latestDraft.current=draft;
  const [modelPickerTarget,setModelPickerTarget]=useState<{backend:Backend;chat:number;scope:string;runtime:ChatRuntimeId;returnToOptions?:boolean}>();
  const [modelChoice,setModelChoice]=useState<ModelChoice>({});
  const [modelLoadError,setModelLoadError]=useState('');
  const [runtimePickerTarget,setRuntimePickerTarget]=useState<{backend:Backend;chat:number;scope:string}>();
  const [runtimeChoice,setRuntimeChoice]=useState<ChatRuntimeId>();
  const [runtimeOptions,setRuntimeOptions]=useState<ChatRuntimeOption[]>(DEFAULT_CHAT_RUNTIMES);
  const [runtimeModels,setRuntimeModels]=useState<Partial<Record<ExternalRuntimeId,ExternalRuntimeModelChoice>>>({});
  const [runtimeLoading,setRuntimeLoading]=useState(false);
  const [externalCatalogs,setExternalCatalogs]=useState<Record<string,RuntimeModelCatalog>>({});
  const [externalCatalogLoading,setExternalCatalogLoading]=useState(false);
  const [externalCatalogError,setExternalCatalogError]=useState('');
  const skillPickerVisible=!!(active&&backend&&chat&&ordinaryChat&&screen==='Chat'&&draftFocused&&!slashDismissed&&slashQuery!==null&&skillPopupHeight>=48&&!drawer&&!actions&&!navigationOpen);
  const [voiceAdmissionEpoch,setVoiceAdmissionEpoch]=useState(0);
  const [dictationExternal,setDictationExternal]=useState(false);
  const [dictationState,setDictationState]=useState<DictationLiveState>();
  const voiceOwnerActive=active&&screen==='Chat'&&ordinaryChat&&composerReady&&!navigationOpen&&!paletteOpen&&!messageSearchOpen&&!workQueueOpen&&!actions&&!drawer&&!drawingEditor&&!btwOpen&&!draftExpanded&&!attachmentPicker&&!modelPickerTarget&&!runtimePickerTarget&&!updatesOpen&&!skillPickerVisible&&!composerRecoveryVisible;
  const voiceActive=voiceOwnerActive&&(foreground||dictationExternal);
  const voiceTransport=JSON.stringify([backend?.backendId,backend?.endpoint,chat??null,shell.connectionRevisions[backend?.backendId??'']??0]);
  const voiceVisit=useRef({transport:voiceTransport,active:voiceActive,generation:0});
  if(voiceVisit.current.transport!==voiceTransport||voiceVisit.current.active!==voiceActive)voiceVisit.current={transport:voiceTransport,active:voiceActive,generation:voiceVisit.current.generation+1};
  const voiceScope=JSON.stringify([voiceTransport,voiceVisit.current.generation,voiceAdmissionEpoch]);
  const voiceOwner=useRef({scope:voiceScope,active:voiceActive,visit:currentDraftVisit});voiceOwner.current={scope:voiceScope,active:voiceActive,visit:currentDraftVisit};
  const revokeVoiceVisit=(keepVoiceChat=false)=>{
    if(!keepVoiceChat)voiceChat.session.cancel(true);
    // Fence same-turn callbacks before React can configure/cancel the native child.
    voiceOwner.current.active=false;
    // Persist retirement across fast outbox admission/settlement, not a sending flag.
    setVoiceAdmissionEpoch(previous=>previous+1);
  };
  const acceptTranscript=(text:string)=>{
    const value=text.trim();
    if(!value||!voiceOwner.current.active||voiceOwner.current.scope!==voiceScope||voiceOwner.current.visit!==currentDraftVisit||!snapshotLifecycle.active()||!canWriteConversation())return;
    setDraft(previous=>previous+(/\s$/.test(previous)||!previous?'':' ')+value);
  };
  const voiceConversationVisit=useRef({transport:voiceTransport,active:voiceOwnerActive,generation:0});
  if(voiceConversationVisit.current.transport!==voiceTransport||voiceConversationVisit.current.active!==voiceOwnerActive)voiceConversationVisit.current={transport:voiceTransport,active:voiceOwnerActive,generation:voiceConversationVisit.current.generation+1};
  const voiceConversationScope=JSON.stringify([voiceTransport,voiceConversationVisit.current.generation]);
  const voiceChat=useVoiceChat({scope:voiceConversationScope,active:voiceOwnerActive,foreground,snapshot:view,port:{
    send:enqueueVoiceTurn,
    read:(path,interest,signal)=>requestBackend(path,'GET',undefined,interest.backend,signal,interest.deviceId),
    sameDevice:async interest=>{const credential=await Keychain.getGenericPassword({service:`bob.${interest.backend.backendId}`});return !!credential&&credential.username===interest.deviceId;},
    ashEnabled:async()=>!!backend&&!!await NativeModules.BobSpeech?.ashEnabled?.(backend.endpoint,backend.backendId),
    setAshEnabled:async enabled=>{
      if(!backend||!NativeModules.BobSpeech?.setAshEnabled)throw Error('Install an updated Bob Android build for Ash.');
      await NativeModules.BobSpeech.setAshEnabled(backend.endpoint,backend.backendId,enabled);
    },
    voiceReply:async interest=>{
      if(!await NativeModules.BobSpeech?.ashEnabled?.(interest.backend.endpoint,interest.backend.backendId))return undefined;
      const credential=await Keychain.getGenericPassword({service:`bob.${interest.backend.backendId}`});
      if(!credential||credential.username!==interest.deviceId)throw Error('Pairing changed. Automatic voice playback was revoked.');
      return {endpoint:interest.backend.endpoint,backendId:interest.backend.backendId,token:credential.password,chat:interest.chat,requestId:interest.requestId};
    },
  }});
  const playbackState=useSyncExternalStore(subscribeSpeech,speechState,speechState);
  const [composerHeadingHeight,setComposerHeadingHeight]=useState(0);
  const voiceGeometry=composerGeometry({height:windowSize.height,keyboard:keyboardInset,top:insets.top,bottom:insets.bottom,fontScale:windowSize.fontScale,heading:composerHeadingHeight,attachments:attachments.length>0,voice:voiceChat.state.open,recovery:playbackState.phase==='stop-unconfirmed',status:composerNotices.length>0});
  const audioComposer=voiceChat.state.open||playbackState.phase==='stop-unconfirmed';
  const boundedComposer=audioComposer||voiceGeometry.constrained;
  const openComposerRecovery=()=>{
    if(!isVisible()||draftVisit.current!==currentDraftVisit||composerStatusOwner.current.visit!==currentDraftVisit||!composerStatusOwner.current.available)return;
    revokeVoiceVisit(); // Synchronous capture/send/autoplay fence, before showing UI.
    const phase=speechState().phase;if(phase==='starting'||phase==='speaking')void stopSpeech();
    const owner={visit:currentDraftVisit};composerRecoveryOwner.current=owner;setComposerRecovery(owner);
  };
  const retryComposerDraft=()=>{
    if(draftVisit.current!==currentDraftVisit)return;
    if(draftError==='load'){if(!draftReady.current)setDraftLoadAttempt(value=>value+1);}
    else if(composerReady)void persistDraft(scope,draft,renderedDraftWriteVersion);
  };
  const modelRequest=useRef(0);
  const runtimeRequest=useRef(0);
  const catalogRequest=useRef(0);
  const [toolsPresentation]=useState(()=>new ToolsPresentationCache());
  useEffect(()=>{modelRequest.current++;runtimeRequest.current++;catalogRequest.current++;},[scope,active,backend?.endpoint]);
  useEffect(()=>{setModelPickerTarget(undefined);setModelChoice({});setModelLoadError('');setRuntimePickerTarget(undefined);setRuntimeChoice(undefined);setRuntimeOptions(DEFAULT_CHAT_RUNTIMES);setRuntimeModels({});setExternalCatalogLoading(false);setExternalCatalogError('');setAttachmentPicker(undefined);setActions(false);setDrawingEditor(false);sectionTrail.current=[];},[scope]);
  useEffect(()=>{if(!ordinaryChat){setModelPickerTarget(undefined);setDrawingEditor(false);setAttachmentPicker(undefined);setActions(false);}},[ordinaryChat]);
  useEffect(()=>{setNavigationOpen(false);setPaletteOpen(false);},[scope,screen]);
  useEffect(()=>{if(screen!=='Chat'){setMessageSearchScope(undefined);setWorkQueueScope(undefined);}},[screen]);
  useEffect(()=>{if(!active)setPaletteOpen(false);setMessageSearchScope(undefined);setWorkQueueScope(undefined);},[scope,active]);
  const pendingOperations=useRef(new Map<string,string>());
  const parentFollow=useChatFollow<Entry>(scope,true,active),childFollow=useChatFollow<Entry>(`${scope}:child:${child}`,true,active);
  const messageEntrances=useMemo(()=>new MessageEntrances(),[scope]);
  const parentHistory=useStoredHistory(backend?.backendId,chat,(path,signal)=>request(path,'GET',undefined,backend,signal),{refreshOnForeground:!continuous,diagnostic:startupVisit,hotHistory});
  const historyLatest=useRef(parentHistory);historyLatest.current=parentHistory;
  const childHistory=useStoredHistory(backend?.backendId,child,(path,signal)=>request(path,'GET',undefined,backend,signal),{hotHistory});
  useEffect(()=>{skillEditorEpoch.current++;},[scope,screen]);
  useBackNavigation(()=>{
    if(composerRecoveryVisible){closeComposerRecovery();return true;}
    if(messageSearchOpen){setMessageSearchScope(undefined);return true;}
    if(workQueueOpen){setWorkQueueScope(undefined);return true;}
    if(paletteOpen){setPaletteOpen(false);return true;}
    if(navigationOpen){setNavigationOpen(false);return true;}
    if(actions){setActions(false);return true;}
    if(screen==='Agents'&&agentTarget){setChild(undefined);setAgentTarget(undefined);return true;}
    if(drawer){setDrawer(false);return true;}
    if(Keyboard.isVisible())return false;
    if(screen==='Chat'){goSessions();return true;}
    if(screen==='Agents')return false;
    backSection();return true;
  },active&&screen!=='Notes');
  async function sessionAction(id:string,action:SessionAction,title?:string){
    const b=backend;if(!b)throw Error('Select a workspace');
    if(!isVisible())return;
    const cacheEpoch=cacheGeneration();
    const patch=action==='rename'?{title}:action==='pin'?{pinned:true}:action==='unpin'?{pinned:false}:action==='archive'?{archived:true}:action==='unarchive'?{archived:false}:{trashed:false,archived:false};
    const result=await request(`chats/${id}${action==='delete'?'':'/metadata'}`,action==='delete'?'DELETE':'PUT',action==='delete'?undefined:patch,b);
    if(!isVisible()||selectedBackend.current!==b.backendId||sectionOwner.current!==sectionTransport)return;
    if(result?.id!==Number(id)||!result.meta||typeof result.meta.title!=='string'||['pinned','archived','trashed'].some(key=>result.meta[key]!==undefined&&typeof result.meta[key]!=='boolean'))throw Error('Conversation metadata response could not be confirmed. Refresh sessions.');
    shell.metadata.publish(sectionTransport,Number(id),result.meta);
    setChats(previous=>{const items=previous.map(item=>item.id===Number(id)?preserveReadOnlyProfile(item,{...item,meta:result.meta}):item);void writeChatListCache(`chats:${b.backendId}`,JSON.stringify(items),cacheEpoch);return items;});
    if(action==='delete'&&chat===Number(id)){const next=chats.find(item=>item.id!==Number(id)&&!item.meta?.trashed&&!item.meta?.archived);setChat(next?.id);}
  }
  const menuReadScope=(b:Backend)=>JSON.stringify([b.backendId,b.endpoint,shell.connectionRevisions[b.backendId]??0]);
  const request=async(path:string,method='GET',body?:unknown,b=backend,signal?:AbortSignal)=>{
    const resource=path==='library'?'library':path==='models'?'models':undefined;
    if(b&&method==='GET'&&resource&&!signal)return menuReads.read(menuReadScope(b),resource,()=>requestBackend(path,method,body,b));
    const invalidated=path==='library'||path==='skills'||path.startsWith('skills/')?'library':path==='provider'?'models':undefined;
    const settle=b&&method!=='GET'&&invalidated?menuReads.beginMutation(menuReadScope(b),invalidated):undefined;
    const timing=method==='GET'&&path===`chats/${chat}/configure`?startupVisit?.begin('configure'):undefined;
    try{const result=await requestBackend(path,method,body,b,signal,undefined,startupVisit,shell.startupCredential);timing?.();return result;}catch(error){timing?.('error');throw error;}finally{settle?.();}
  };
  const observeLibrary=(value:any)=>{setLibrary(value);libraryDrafts.observe(value);};
  async function readLibrary(b=backend){return libraryOps.read(()=>request('library','GET',undefined,b));}
  async function changeLibrary(change:LibraryChange,onConfirmed?:()=>void){
    if(!isVisible()||!backend||libraryOps.blocked||sectionLoading)return;
    const b=backend,transport=sectionTransport;
    const confirmed=await libraryOps.mutate(change,()=>request('library','PATCH',change,b),()=>request('library','GET',undefined,b),value=>{if(sectionOwner.current===transport)observeLibrary(value);});
    if(confirmed&&mounted.current&&sectionOwner.current===transport)onConfirmed?.();
  }
  function saveLibrarySkill(){
    const base=libraryDrafts.skillBase;
    if(base?.name!==skillName&&Object.hasOwn(library?.skills??{},skillName))throw Error('That skill already exists. Choose Edit before replacing it.');
    const value={description:skillDescription||skillName,markdown:skillText,enabled:skillEnabled};
    return changeLibrary({field:'skill',name:skillName,expected:base?.name===skillName?base.value:null,value},()=>libraryDrafts.acknowledgeSkill(skillName,value));
  }
  const run=(f:()=>Promise<void>)=>{if(isVisible())void f().catch(e=>{if(isVisible())Alert.alert('Bob',String(e.message??e));});};
  async function reconcilePending(b=backend,id=chat,current=scope) {
    if(!b||!id)return;
    const op=await AsyncStorage.getItem(`pending:${current}`);if(!op)return;
    const result=await request(`chats/${id}/operations/${op}`,'GET',undefined,b);
    if(identity.current!==current)return;
    if(!result.admission){setStatus('No admission found • outcome unknown, no resend');return;}
    const original=await AsyncStorage.getItem(`pending-text:${current}`);
    await AsyncStorage.removeMany([`pending:${current}`,`pending-text:${current}`]);pendingOperations.current.delete(current);
    if(identity.current!==current)return;
    setPending(undefined);if(original!==null&&latestDraft.current===original)setDraft('');setStatus('Admission confirmed');
  }
  useEffect(() => {
    if (!backend) return;
    setLibrary(undefined); setModels([]); setScreen(previous=>previous==='Workstations'||previous==='Agents'?previous:'Chat'); setSkillName(''); setSkillText('');
    setStatus('Connecting');
    const b=backend,cacheEpoch=cacheGeneration(),metadataVersion=shell.metadata.version();let cancelled=false;setChats([]);setChatListBackend(b.backendId);
    const applyMetadata=(rows:Chat[],after:number)=>shell.metadata.since(sectionTransport,after).reduce((items,event)=>items.map(item=>item.id===event.id?preserveReadOnlyProfile(item,{...item,meta:event.meta}):item),rows);
    void (async()=>{
      let cached:Chat[]=[];const listCacheTiming=startupVisit?.begin('list-cache');
      try{
        const parsed:unknown=JSON.parse(await readChatListCache(`chats:${b.backendId}`)??'[]');
        if(Array.isArray(parsed)&&parsed.every(row=>{
          if(!row||typeof row!=='object'||!Number.isSafeInteger(row.id)||row.id<=0)return false;
          const {meta,owner}=row;
          const validMeta=meta===undefined||(
            meta&&typeof meta==='object'&&!Array.isArray(meta)&&typeof meta.title==='string'&&
            ['pinned','archived','trashed'].every(key=>meta[key]===undefined||typeof meta[key]==='boolean')
          );
          const validOwner=owner===undefined||(
            owner&&typeof owner==='object'&&!Array.isArray(owner)&&
            ['conversationId','taskId'].every(key=>owner[key]===undefined||(Number.isSafeInteger(owner[key])&&owner[key]>0))
          );
          // Profile evidence, including malformed restrictive markers, stays intact.
          return validMeta&&validOwner;
        }))cached=parsed;
      }catch{listCacheTiming?.('error');/* The chat list cache is optional; always try the authoritative load. */}
      listCacheTiming?.();
      if(cancelled)return;
      cached=applyMetadata(cached,metadataVersion);setChats(cached);
      try {
        const timing=startupVisit?.begin('list-request');
        let result;try{result=await request('chats','GET',undefined,b);timing?.();}catch(error){timing?.('error');throw error;}
        if(cancelled)return;
        const items=applyMetadata(mergeChatRows(cached,result.items),metadataVersion);
        setChats(items);if(!identity.current)setStatus('Ready · select a conversation');
        void writeChatListCache(`chats:${b.backendId}`,JSON.stringify(items),cacheEpoch);
      }catch{if(!cancelled)setStatus('Offline • cached history');}
    })();
    return()=>{cancelled=true;};
  }, [backend?.backendId,backend?.endpoint,shell.connectionRevisions[backend?.backendId??'']]);
  useEffect(() => {
    let cancelled=false,events:SnapshotStream|undefined,lastRaw:string|undefined,lastHelperPortraits:unknown;
    stream.current?.close();
    setPending(undefined);setPendingLoadedVisit(undefined);
    setChild(undefined);setChildView(undefined);
    if (!backend || !chat) {
      return;
    }
    setStatus(hotSnapshot?'Cached • reconnecting':'Connecting…');
    const current = scope,
      b = backend;
    const cache=snapshotPersistence(`history:${current}`);
    const cacheLifecycle=AppState.addEventListener('change',state=>{if(state!=='active')void cache.flush();});
    // Optional history shares a serialized cache queue with scans/writes. It
    // must not delay pending-operation recovery, editor hydration or connecting.
    // A late cache can fill an empty view, never overwrite an authoritative one
    // or replace an already-connected status with "reconnecting".
    let authoritative=false;
    if(!hotSnapshot){
      const cacheTiming=startupVisit?.begin('snapshot-cache');
      void readHistoryCache(`history:${current}`).then(cached=>{
        cacheTiming?.();
        if(cancelled||identity.current!==current||authoritative||!cached)return;
        try{const snapshot=JSON.parse(cached);if(Array.isArray(snapshot.entries)&&snapshot.docs&&typeof snapshot.docs==='object'){startupVisit?.mark(snapshot.entries.length?'cached-snapshot-nonempty':'cached-snapshot-empty');hotHistory?.write(`history:${current}`,snapshot);setView(previous=>previous??snapshot);setStatus('Cached • reconnecting');}}catch{}
      }).catch(()=>cacheTiming?.('error'));
    }
    const pendingTiming=startupVisit?.begin('pending-read');
    const pendingRecovery=AsyncStorage.getItem(`pending:${current}`).catch(()=>{pendingTiming?.('error');return null;}).then(op=>{
      pendingTiming?.();
      if(cancelled||identity.current!==current)return;
      setPending(op??undefined);
      if(op)pendingOperations.current.set(current,op);else pendingOperations.current.delete(current);
      setPendingLoadedVisit(currentDraftVisit);
    });
    void (async () => {
      try {
        const credentialTiming=startupVisit?.begin('credential');
        const initialization=shell.startupCredential?.matches(b)?shell.startupCredential:undefined;
        let credential;try{credential = await (initialization?initialization.read():readBackendCredential(b.backendId));if(!credential){credentialTiming?.('error');throw Error('Missing credential');}credentialTiming?.();}catch(error){credentialTiming?.('error');throw error;}
        // Keep operation recovery ahead of reconnect reconciliation. Credential
        // lookup can overlap it, but a late pending read must not resurrect an
        // operation the stream already reconciled.
        await pendingRecovery;
        if(cancelled||identity.current!==current)return;
        startupVisit?.mark('transport-start');startupVisit?.begin('snapshot-received');
        const es = chatSnapshotStream(`${b.endpoint}/v1/chats/${chat}/events`,{Authorization:'Bearer '+credential.password,'x-bob-backend':b.backendId},{backendId:b.backendId,chat},raw => {
          if (cancelled||identity.current !== current) return;
          startupVisit?.mark('snapshot-received');
          if(raw===lastRaw){setLiveHelperPortraits(lastHelperPortraits);setStatus('Connected');return;}
          const data = JSON.parse(raw);
          if (data?.backendId !== b.backendId || data?.conversationId !== chat) {
            es.close();
            setStatus('Identity mismatch');
            return;
          }
          if(!Array.isArray(data.view?.entries)||!data.view?.docs||typeof data.view.docs!=='object'||Array.isArray(data.view.docs))throw Error('Invalid snapshot shape');
          startupVisit?.mark(data.view.entries.length?'snapshot-nonempty':'snapshot-empty');
          authoritative=true;lastRaw=raw;setView(previous=>reuseSnapshotEntries(previous,data.view));
          hotHistory?.write(`history:${current}`,data.view);
          const nextPortraits=data.view.docs['bob.helper-portraits'];
          if(!sameSnapshotValue(lastHelperPortraits,nextPortraits)){lastHelperPortraits=nextPortraits;setLiveHelperPortraits(nextPortraits);}
          setStatus('Connected');
          const settled=!data.view.docs?.['pi.live']?.run&&data.view.docs?.['bob.runtime']?.activeRun?.status!=='running';
          cache.push(data.view,settled);
        },nextStatus=>{if(identity.current===current){if(nextStatus!=='Connected')setLiveHelperPortraits(undefined);if(nextStatus==='Authorization or identity rejected • pair again')initialization?.invalidate();startupVisit?.mark(nextStatus==='Connected'?'transport-connected':'transport-waiting');setStatus(nextStatus);}},()=>{void reconcilePending(b,chat,current).catch(()=>{});void historyLatest.current.refresh().catch(()=>{});void drainLatest.current(true,b.backendId);},snapshotLifecycle,continuousLatest.current,startupVisit);
        events=es;
        if(cancelled||identity.current!==current){es.close();return;}
        stream.current=es;

      } catch {
        if (identity.current === current) setStatus('Offline • cached history');
      }
    })();
    return () => {cancelled=true;events?.close();cacheLifecycle.remove();void cache.close();};
  }, [scope,backend?.endpoint,shell.connectionRevisions[backend?.backendId??'']]);
  // Switching transport does not recreate the conversation, list or draft. The
  // native service, not AppState, owns the continuous connection's lifetime.
  useEffect(()=>{stream.current?.setContinuous(continuous);},[continuous,scope]);
  useEffect(()=>{
    if(screen!=='Agents'||!child||!backend)return;
    setChildStatus('Connecting agent');
    const b=backend,current=scope,id=child;let cancelled=false,events:SnapshotStream|undefined,lastRaw:string|undefined,lastStatus='';
    const cache=snapshotPersistence(`history:${b.backendId}:${id}`);
    const cacheLifecycle=AppState.addEventListener('change',state=>{if(state!=='active')void cache.flush();});
    void (async()=>{
      try {
        const cached=await readHistoryCache(`history:${b.backendId}:${id}`);
        if(cancelled||identity.current!==current)return;
        if(cached){try{const snapshot=JSON.parse(cached);if(Array.isArray(snapshot.entries)&&snapshot.docs){hotHistory?.write(`history:${b.backendId}:${id}`,snapshot);setChildView(snapshot);setChildStatus('Cached child • reconnecting');}}catch{}}
        const credential=await Keychain.getGenericPassword({service:`bob.${b.backendId}`});if(!credential)throw Error('Missing credential');
        if(cancelled||identity.current!==current)return;
        events=snapshotStream(`${b.endpoint}/v1/chats/${id}/events`,{Authorization:'Bearer '+credential.password,'x-bob-backend':b.backendId},raw=>{
          if(cancelled||identity.current!==current)return;
          if(raw===lastRaw){setChildStatus(lastStatus);return;}
          const data=JSON.parse(raw);
          if(data.backendId!==b.backendId||data.conversationId!==id){events?.close();setChildStatus('Child identity mismatch');return;}
          const snapshot=data.view as Snapshot;setChildView(previous=>reuseSnapshotEntries(previous,snapshot));
          hotHistory?.write(`history:${b.backendId}:${id}`,snapshot);
          lastRaw=raw;lastStatus=snapshot.work?.some(t=>t.state==='blocked')?'Child blocked':snapshot.docs['pi.live']?.run||snapshot.work?.some(t=>!t.background)?'Child working':'Child idle';
          setChildStatus(lastStatus);
          cache.push(snapshot,!snapshot.docs['pi.live']?.run&&snapshot.docs['bob.runtime']?.activeRun?.status!=='running');
        },nextStatus=>{if(!cancelled&&identity.current===current)setChildStatus(nextStatus);},undefined,snapshotLifecycle);
      }catch{if(!cancelled&&identity.current===current)setChildStatus('Child offline • last cached state');}
    })();
    return()=>{cancelled=true;events?.close();cacheLifecycle.remove();void cache.close();};
  },[scope,child,screen,backend?.endpoint,shell.connectionRevisions[backend?.backendId??'']]);
  // Draft storage is not an optional transcript cache: a failed read must not
  // expose a writable blank draft that can overwrite text we never recovered.
  useEffect(()=>{
    let cancelled=false;
    draftReady.current=false;setDraftLoadedVisit(undefined);setDraftError(undefined);setDraft('');
    if(!scope)return;
    const current=scope,timing=startupVisit?.begin('draft-read');
    void drafts.read(current).then(saved=>{
      timing?.();
      if(cancelled||identity.current!==current)return;
      setDraft(saved.value);if(!saved.saved)setDraftError('save');draftReady.current=true;setDraftLoadedVisit(currentDraftVisit);
    }).catch(()=>{timing?.('error');if(!cancelled&&identity.current===current)setDraftError('load');});
    return()=>{cancelled=true;};
  },[scope,draftLoadAttempt]);
  function persistDraft(current:string,value:string,expectedVersion?:number){
    // Fence admission, not just completion: an old Retry callback must not enqueue
    // captured text after newer edits or a return to the same scope (A→B→A).
    if(draftVisit.current!==currentDraftVisit||identity.current!==current||!draftReady.current||latestDraft.current!==value||(expectedVersion!==undefined&&expectedVersion!==draftWriteVersion.current))return Promise.resolve();
    const version=++draftWriteVersion.current;
    return drafts.write(current,value).then(()=>{
      if(draftVisit.current===currentDraftVisit&&draftWriteVersion.current===version)setDraftError(undefined);
    }).catch(()=>{
      if(draftVisit.current===currentDraftVisit&&draftWriteVersion.current===version)setDraftError('save');
    });
  }
  useEffect(() => {
    if (scope && draftReady.current)void persistDraft(scope,draft);
  }, [draft, scope]);
  async function saveWorkstationAlias(id:string,value:string){
    const alias=cleanWorkstationAlias(value),list=backends.map(item=>item.backendId===id?{...item,alias:alias||undefined}:item);
    if(!list.some(item=>item.backendId===id))throw Error('This workstation is no longer paired.');
    await AsyncStorage.setItem('backends',JSON.stringify(list));
    setBackends(list);
  }
  async function pair(invitation = pairing) {
    const p = PairingInvitation.parse(JSON.parse(invitation));
    if (
      p.protocol !== 1 ||
      typeof p.backendId !== 'string' ||
      typeof p.endpoint !== 'string' ||
      p.expiresAt < Date.now()
    )
      throw Error('Invalid or expired invitation');
    const u = new URL(p.endpoint);
    if(u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('Pairing endpoint must be a clean origin');
    if (
      u.protocol !== 'https:' &&
      !(NativeModules.BobPlatform.loopbackTesting === true && u.protocol==='http:' && u.hostname==='127.0.0.1' && Number(u.port)>0)
    )
      throw Error('Verified HTTPS required');
    if (u.protocol === 'https:' && !u.hostname.endsWith('.ts.net'))
      throw Error('Tailscale endpoint required');
    const r = await fetch(p.endpoint + '/v1/pair', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        backendId: p.backendId,
        invitation: p.invitation,
        name: 'Bob Android',
      }),
    });
    const result = await r.json();
    if (!r.ok || result.backendId !== p.backendId)
      throw Error(result.error ?? 'Backend identity mismatch');
    await replaceBackendCredential(p.backendId,()=>Keychain.setGenericPassword(result.deviceId, result.credential, {
      service: `bob.${p.backendId}`,
      accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    }));
    const b = {
      backendId: p.backendId,
      endpoint: p.endpoint,
      name: u.hostname,
      alias:backends.find(item=>item.backendId===p.backendId)?.alias,
      ...(typeof result.deviceId==='string'&&result.deviceId.trim()?{deviceId:result.deviceId}:{}),
    };
    await clearBackendSessionsCache(p.backendId);
    const list = [...backends.filter(x => x.backendId !== b.backendId), b];
    await AsyncStorage.setItem('backends', JSON.stringify(list));
    setBackends(list);shell.refreshBackend(b.backendId);
    shell.selectSession({backendId:b.backendId});
    setPairing('');
    setDrawer(false);
  }
  const pendingCreates=useRef(new Set<string>()),[creatingIds,setCreatingIds]=useState<ReadonlySet<string>>(new Set());
  async function newChat() {
    const b=backend;if(!b)throw Error('Select a backend');
    if(!isVisible())return;
    if(pendingCreates.current.has(b.backendId))return;
    pendingCreates.current.add(b.backendId);setCreatingIds(new Set(pendingCreates.current));
    try{
    const r = await request('chats', 'POST', { title: 'New conversation' },b);
    if(!isVisible()||selectedBackend.current!==b.backendId)return;
    shell.registerNewSession(b,r.id,r.cleanupReceipt);
    setChat(r.id);
    showChat();
    setDrawer(false);
    const cacheEpoch=cacheGeneration();
    const result=await request('chats','GET',undefined,b);
    if(!isVisible()||selectedBackend.current!==b.backendId)return;
    const items=mergeChatRows(chats,result.items);
    setChats(items);await writeChatListCache(`chats:${b.backendId}`,JSON.stringify(items),cacheEpoch);
    }finally{pendingCreates.current.delete(b.backendId);setCreatingIds(new Set(pendingCreates.current));}
  }
  /** The one foreground enqueue path. Voice supplies explicit text and NO draft files. */
  function enqueueChatMessage(text:string,files:DraftAttachment[],mode:'steer'|'followUp',questionId?:string,voiceDeviceId?:string):OutgoingMessage {
    if(!composerReady||!sendReady||!canWriteConversation()||!backend||!chat||pending||pendingOperations.current.has(scope))throw Error('This conversation is not ready to send. Nothing was enqueued.');
    const attachmentProblem=attachmentMessageProblem(text,files.length);
    if(attachmentProblem)throw Error(attachmentProblem);
    revokeVoiceVisit(!!voiceDeviceId);
    const current=scope,op=uuid();
    // Voice's captured pairing uses the existing device-bound foreground lane. Native
    // handoff must not rebind this request to a cached/different pairing credential.
    const foregroundOnly=!!voiceDeviceId||files.length>0||outbox.items.some(item=>item.scope===current&&!item.rejected&&!item.admitted&&(item.files.length>0||item.foregroundOnly));
    const item:OutgoingMessage={id:op,scope:current,...(voiceDeviceId?{foregroundDeviceId:voiceDeviceId}:{}),foregroundUnsent:!voiceDeviceId&&(!backgroundOutbox||foregroundOnly)?true:undefined,foregroundOnly,backend,chat,createdAt:Date.now(),afterEntryId:Math.max(0,...(view?.entries??[]).map(entry=>entry.id),...(parentHistory.page?.items??[]).map(entry=>entry.id)),localId:Math.min(-Date.now(),...outbox.items.map(item=>item.localId-1)),files,
      message:Message.parse({requestId:op,...(questionId?{questionId}:{}),text,mode,allowSubagents:true,
        ...(visualWidth>0?{display:{inline:{width:Math.floor(visualWidth),height:visualDisplayHeight(view?.docs?.['bob.display'])},fullscreen:{width:Math.max(1,Math.floor(windowSize.width-insets.left-insets.right)),height:Math.max(1,Math.floor(windowSize.height-insets.top-insets.bottom))}}}:{})})};
    // Decoration is local to a genuinely new visible send; a paused reader
    // keeps their anchor. Retry/reconciliation never arms an entrance.
    if(active&&foreground&&screen==='Chat'&&parentFollow.following)messageEntrances.arm(op);
    const saved=outbox.add(item);
    // Dispatch before awaiting storage, as in ordinary Send; foreground-only items
    // are deliberately ignored by native enqueue and retain the canonical JS lane.
    const handedOff=backgroundOutbox?.enqueue(item);void handedOff?.catch(()=>{});
    void saved.then(()=>drainOutbox()).catch(()=>{/* Local bubble/queue retains the SAME identity for storage recovery. */});
    return item;
  }
  async function enqueueVoiceTurn(text:string,current:()=>boolean):Promise<VoiceInterest> {
    const value=text.trim(),b=backend,id=chat,visit=currentDraftVisit,voiceVisitAtStart=voiceConversationVisit.current;
    if(!value||!b||!id||!current())throw Error('Voice turn was cancelled before sending.');
    const credential=await Keychain.getGenericPassword({service:`bob.${b.backendId}`});
    if(!current()||!snapshotLifecycle.active()||draftVisit.current!==visit||!canWriteConversation()||voiceVisitAtStart!==voiceConversationVisit.current)throw Error('Conversation changed. Voice was not sent.');
    if(!credential||!credential.username)throw Error('Pair again: device identity is missing. Voice was not sent.');
    if(outbox.items.some(item=>item.scope===scope&&(!item.admitted||item.uncertain)))throw Error('An earlier message has pending or uncertain delivery. Resolve it in chat before another voice turn; nothing was resent.');
    const item=enqueueChatMessage(value,[],'followUp',undefined,credential.username);
    return {backend:b,chat:id,requestId:item.id,deviceId:credential.username};
  }
  async function submit(mode: 'steer' | 'followUp',answer?:{questionId:string;text:string}) {
    const side=answer?null:btwCommand(draft);
    if(side!==null){
      if(!composerReady||!canWriteConversation()||!backend||!chat)return;
      if(attachments.length)throw Error('/btw is text-only. Remove attachments before opening a side question.');
      if(side.length>4000)throw Error('Keep side questions under 4,000 characters.');
      revokeVoiceVisit();
      Keyboard.dismiss();setActions(false);setNavigationOpen(false);setSlashDismissed(true);
      setBtwIntent({scope,id:uuid(),text:side});setBtwOpen(true);setDraft('');return;
    }
    if (!composerReady || !sendReady || !canWriteConversation() || !backend || !chat || (!answer&&!hasDraft) || pending || pendingOperations.current.has(scope)) return;
    if(answer&&(view?.docs['bob.questions']?.pending?.id!==answer.questionId||outbox.items.some(item=>item.scope===scope&&item.message.questionId===answer.questionId&&(!item.rejected||item.admitted))))return;
    const current=scope;
    enqueueChatMessage(answer?.text??(draft.trim()?draft:'Please look at the attached file'+(attachments.length===1?'.':'s.')),answer?[]:attachments,mode,answer?.questionId);
    Keyboard.dismiss();
    if(!answer){setDraft('');setDraftAttachments(previous=>({...previous,[current]:[]}));}
  }
  async function addDrawing(dataUri:string){
    const current=scope,b=backend;if(!current||!b||!canWriteConversation())throw Error('Open a writable conversation before adding a drawing.');
    const transfer=TransferLimits.parse(await request('transfer-limits','GET',undefined,b));
    if(!canWriteConversation(current))throw Error('Conversation changed. Drawing was not attached.');
    const id=uuid(),name=`drawing-${id}.png`;
    const staged=await NativeModules.BobFiles.stageDataUri(id,dataUri,name,transfer.uploadLimit) as DraftAttachment;
    if(!canWriteConversation(current)){await NativeModules.BobFiles.removeAttachment(id).catch(()=>{});throw Error('Conversation changed. Drawing was not attached.');}
    setDraftAttachments(previous=>({...previous,[current]:[...(previous[current]??[]),{...staged,drawingData:dataUri}]}));
    setDrawingEditor(false);
  }
  async function openAttachments(tab:'gallery'|'files'|'camera') {
    const b=backend,current=scope;if(!b||!chat||pending||!canWriteConversation())return;
    setActions(false);Keyboard.dismiss();
    const limits=TransferLimits.parse(await request('transfer-limits','GET',undefined,b));
    if(!canWriteConversation(current))return;
    if(tab==='camera'){
      const file=await NativeModules.BobFiles.captureAttachment(limits.uploadLimit) as DraftAttachment|null;
      if(file&&canWriteConversation(current))setDraftAttachments(previous=>({...previous,[current]:[...(previous[current]??[]),file]}));
    }else setAttachmentPicker({scope:current,tab,limit:limits.uploadLimit});
  }
  async function attachmentAction(action: 'upload' | 'save' | 'preview', raw?: unknown) {
    const b = backend;
    if (!b || !chat) throw Error('Select a conversation');
    if(action==='upload'&&!canWriteConversation())return;
    const artifact = action === 'upload' ? undefined : Attachment.parse(raw);
    const destination = artifact?.conversationId ?? chat;
    const actionScope=scope,actionOwner=attachmentTransport.current;
    const current=()=>isVisible()&&identity.current===actionScope&&selectedBackend.current===b.backendId&&attachmentTransport.current===actionOwner;
    if(!current())return;
    const credential = await Keychain.getGenericPassword({ service: `bob.${b.backendId}` });
    if(!current())return;
    if (!credential) throw Error('Pair again: device credential missing');
    const limits = TransferLimits.parse(await request('transfer-limits', 'GET', undefined, b));
    if(!current())return;
    const url = `${b.endpoint}/v1/chats/${destination}/artifacts${artifact ? '/' + artifact.id : ''}`;
    if (action === 'upload') {
      const current=`${b.backendId}:${chat}`;
      if(!canWriteConversation(current))return;
      const selected=await NativeModules.BobFiles.chooseAttachment(limits.uploadLimit) as DraftAttachment|null;
      if(selected&&canWriteConversation(current))setDraftAttachments(previous=>({...previous,[current]:[...(previous[current]??[]),selected]}));
    } else if (action === 'save' && artifact) {
      await NativeModules.BobFiles.save(url, credential.password, b.backendId, artifact.name, artifact.mime, Math.max(limits.uploadLimit, artifact.size));
    } else if (artifact) {
      await NativeModules.BobFiles.preview(url, credential.password, b.backendId, artifact.mime, Math.max(limits.uploadLimit, artifact.size));
    }
  }
  useEffect(() => {
    const current = scope, b = backend;
    if (!b || !chat || !ordinaryChat) { setSurfaces([]); return; }
    let cancelled = false;
    void request(`chats/${chat}/ui`, 'GET', undefined, b).then(result => {
      if (cancelled || identity.current !== current) return;
      setSurfaces(InteractiveSummary.array().parse(result).map(value => ({ backendId:b.backendId, rootScope:current, value })));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [scope, view?.entries.length,ordinaryChat]);
  async function openSurface(item: {backendId:string; rootScope:string; value:ReturnType<typeof InteractiveSummary.parse>}) {
    const b = backend;
    if(!canWriteConversation()||identity.current!==item.rootScope)return;
    if (!b || b.backendId !== item.backendId) throw Error('Interactive surface belongs to another backend');
    const credential = await Keychain.getGenericPassword({service:`bob.${b.backendId}`});
    if (!credential) throw Error('Pair again');
    if(!canWriteConversation()||identity.current!==item.rootScope)return;
    await NativeModules.BobInteractive.open(b.endpoint, b.backendId, credential.password, item.value.conversationId, item.value.id);
  }
  async function stop(tree: boolean) {
    voiceChat.session.cancel(true);revokeVoiceVisit();
    if(!canWriteConversation())return;
    const current = scope;
    setStatus('Stop requested • stopping');
    await request(`chats/${chat}/stop`, 'POST', {
      scope: tree ? 'tree' : 'root',
    });
    if (identity.current === current) setStatus('Stop settled');
  }
  const externalModelsToPickerOptions=(rt:ExternalRuntimeId,catalog:RuntimeModelCatalog):ModelOption[]=>[
    {provider:rt,modelId:'__default__',name:'CLI default',available:true,thinkingLevels:[],isDefaultOption:true},
    ...catalog.models.map(m=>({
      provider:rt,
      modelId:m.id,
      name:m.name,
      available:true,
      thinkingLevels:m.thinkingLevels.map(t=>t.value),
      thinkingLabels:Object.fromEntries(m.thinkingLevels.map(t=>[t.value,t.label])),
      defaultThinkingLevel:m.defaultThinkingLevel,
    })),
  ];
  const externalCatalogKey=(b:Backend,rt:ExternalRuntimeId)=>`${b.backendId}:${rt}`;
  async function loadExternalCatalog(b:Backend,rt:ExternalRuntimeId,currentScope:string,refresh=false):Promise<RuntimeModelCatalog|undefined>{
    const key=externalCatalogKey(b,rt);
    if(!refresh&&externalCatalogs[key])return externalCatalogs[key];
    const ticket=++catalogRequest.current;
    setExternalCatalogLoading(true);
    setExternalCatalogError('');
    try{
      const catalog=await request(`runtimes/${rt}/models${refresh?'?refresh=1':''}`,'GET',undefined,b) as RuntimeModelCatalog;
      if(identity.current!==currentScope||catalogRequest.current!==ticket)return undefined;
      setExternalCatalogs(prev=>({...prev,[key]:catalog}));
      setExternalCatalogError('');
      return catalog;
    }catch(error){
      if(identity.current===currentScope&&catalogRequest.current===ticket){
        setExternalCatalogError(String((error as Error)?.message??error));
      }
      throw error;
    }finally{
      if(identity.current===currentScope&&catalogRequest.current===ticket)setExternalCatalogLoading(false);
    }
  }
  async function openModelPicker(fromOptions=false,overrideRuntime?:ChatRuntimeId){
    const b=backend,id=chat,current=scope;if(!b||!id)throw Error('Open a conversation first');
    if(!canWriteConversation())throw Error('This conversation is read-only.');
    const targetRuntime=overrideRuntime??activeRuntime;
    const ticket=++modelRequest.current;
    setActions(false);
    setRuntimePickerTarget(undefined);
    setModelLoadError('');
    setModelLoading(true);
    if(targetRuntime==='pi'){
      setModels(menuReads.peek(menuReadScope(b),'models')??[]);
      setModelChoice({});
      setModelPickerTarget({backend:b,chat:id,scope:current,runtime:'pi',returnToOptions:fromOptions});
      try{
        const [listed,configured]=await Promise.all([request('models','GET',undefined,b),request(`chats/${id}/configure`,'GET',undefined,b)]);
        if(!canWriteConversation(current)||modelRequest.current!==ticket)return;
        setModels(listed);
        setModelChoice({model:configured.model,thinkingLevel:configured.thinkingLevel});
      }catch(error){
        if(identity.current===current&&modelRequest.current===ticket)setModelLoadError(String((error as Error)?.message??error));
      }finally{
        if(identity.current===current&&modelRequest.current===ticket)setModelLoading(false);
      }
      return;
    }
    const cachedCatalog=externalCatalogs[externalCatalogKey(b,targetRuntime)];
    setModels(cachedCatalog?externalModelsToPickerOptions(targetRuntime,cachedCatalog):[]);
    const existingChoice=(runtimeModels??chatRuntimeDoc?.models)?.[targetRuntime];
    setModelChoice(existingChoice?.modelId
      ?{model:{provider:targetRuntime,modelId:existingChoice.modelId},thinkingLevel:existingChoice.thinkingLevel}
      :{model:{provider:targetRuntime,modelId:'__default__'}});
    setModelPickerTarget({backend:b,chat:id,scope:current,runtime:targetRuntime,returnToOptions:fromOptions});
    try{
      const [observedRuntime,catalog]=await Promise.all([
        request(`chats/${id}/runtime`,'GET',undefined,b),
        loadExternalCatalog(b,targetRuntime,current,false),
      ]);
      if(!canWriteConversation(current)||modelRequest.current!==ticket)return;
      if(observedRuntime?.runtime)setRuntimeChoice(observedRuntime.runtime as ChatRuntimeId);
      if(Array.isArray(observedRuntime?.runtimes)&&observedRuntime.runtimes.length)setRuntimeOptions(observedRuntime.runtimes as ChatRuntimeOption[]);
      setRuntimeModels((observedRuntime?.models??{}) as Partial<Record<ExternalRuntimeId,ExternalRuntimeModelChoice>>);
      if(catalog){
        setModels(externalModelsToPickerOptions(targetRuntime,catalog));
      }
      const saved=(observedRuntime?.models?.[targetRuntime]??existingChoice) as ExternalRuntimeModelChoice|undefined;
      setModelChoice(saved?.modelId
        ?{model:{provider:targetRuntime,modelId:saved.modelId},thinkingLevel:saved.thinkingLevel}
        :{model:{provider:targetRuntime,modelId:'__default__'}});
    }catch(error){
      if(identity.current===current&&modelRequest.current===ticket)setModelLoadError(String((error as Error)?.message??error));
    }finally{
      if(identity.current===current&&modelRequest.current===ticket)setModelLoading(false);
    }
  }
  async function retryModelPickerLoad(){
    const target=modelPickerTarget;if(!target||target.scope!==scope)return;
    if(target.runtime==='pi'){await openModelPicker(target.returnToOptions,'pi');return;}
    const ticket=++modelRequest.current;
    setModelLoadError('');
    setModelLoading(true);
    try{
      const catalog=await loadExternalCatalog(target.backend,target.runtime,target.scope,true);
      if(!canWriteConversation(target.scope)||modelRequest.current!==ticket)return;
      if(catalog)setModels(externalModelsToPickerOptions(target.runtime,catalog));
    }catch(error){
      if(identity.current===target.scope&&modelRequest.current===ticket)setModelLoadError(String((error as Error)?.message??error));
    }finally{
      if(identity.current===target.scope&&modelRequest.current===ticket)setModelLoading(false);
    }
  }
  async function applyModelChoice(choice:ModelChoice){
    const target=modelPickerTarget;if(!target||!canWriteConversation(target.scope))throw Error('Conversation changed; reopen model selection');
    if(target.runtime==='pi'){
      if(!choice.model||!choice.thinkingLevel)throw Error('Choose a model and thinking level');
      await request(`chats/${target.chat}/configure`,'PUT',{model:choice.model,thinkingLevel:choice.thinkingLevel},target.backend);
      const observed=await request(`chats/${target.chat}/configure`,'GET',undefined,target.backend);
      if(observed.model?.provider!==choice.model.provider||observed.model?.modelId!==choice.model.modelId||observed.thinkingLevel!==choice.thinkingLevel)throw Error('Selection could not be confirmed; reopen to check');
      if(identity.current!==target.scope)return;
      setModelChoice({model:observed.model,thinkingLevel:observed.thinkingLevel});setModelPickerTarget(undefined);
      return;
    }
    const payload=choice.model
      ?{runtime:target.runtime,modelId:choice.model.modelId,thinkingLevel:choice.thinkingLevel??null}
      :{runtime:target.runtime,modelId:null,thinkingLevel:null};
    const observed=await request(`chats/${target.chat}/runtime`,'PUT',payload,target.backend);
    const confirmed=observed?.models?.[target.runtime] as ExternalRuntimeModelChoice|undefined;
    if(choice.model){
      if(confirmed?.modelId!==choice.model.modelId||(choice.thinkingLevel&&confirmed?.thinkingLevel!==choice.thinkingLevel)){
        throw Error('Model selection could not be confirmed; reopen to check');
      }
    }else if(confirmed?.modelId){
      throw Error('Default model reset could not be confirmed; reopen to check');
    }
    if(identity.current!==target.scope)return;
    if(observed?.runtime)setRuntimeChoice(observed.runtime as ChatRuntimeId);
    if(Array.isArray(observed?.runtimes)&&observed.runtimes.length)setRuntimeOptions(observed.runtimes as ChatRuntimeOption[]);
    setRuntimeModels((observed?.models??{}) as Partial<Record<ExternalRuntimeId,ExternalRuntimeModelChoice>>);
    setModelPickerTarget(undefined);
  }
  async function openRuntimePicker(){
    const b=backend,id=chat,current=scope;if(!b||!id)throw Error('Open a conversation first');
    const ticket=++runtimeRequest.current;
    setActions(false);setMessageSearchScope(undefined);setWorkQueueScope(undefined);setModelPickerTarget(undefined);
    setRuntimeLoading(true);
    setExternalCatalogError('');
    const snapshotRuntime=view?.docs['bob.runtime'];
    const initialRuntime=(runtimeChoice??snapshotRuntime?.runtime??'pi') as ChatRuntimeId;
    if(snapshotRuntime?.runtime&&!runtimeChoice)setRuntimeChoice(snapshotRuntime.runtime as ChatRuntimeId);
    if(Array.isArray(snapshotRuntime?.runtimes)&&snapshotRuntime.runtimes.length)setRuntimeOptions(snapshotRuntime.runtimes as ChatRuntimeOption[]);
    if(snapshotRuntime?.models)setRuntimeModels(snapshotRuntime.models as Partial<Record<ExternalRuntimeId,ExternalRuntimeModelChoice>>);
    setRuntimePickerTarget({backend:b,chat:id,scope:current});
    try{
      const observed=await request(`chats/${id}/runtime`,'GET',undefined,b);
      if(identity.current!==current||runtimeRequest.current!==ticket)return;
      const effectiveRuntime=(observed?.runtime??initialRuntime) as ChatRuntimeId;
      setRuntimeChoice(effectiveRuntime);
      if(Array.isArray(observed?.runtimes)&&observed.runtimes.length)setRuntimeOptions(observed.runtimes as ChatRuntimeOption[]);
      setRuntimeModels((observed?.models??{}) as Partial<Record<ExternalRuntimeId,ExternalRuntimeModelChoice>>);
      if(canWriteConversation(current)){
        if(effectiveRuntime==='pi'){
          void Promise.all([request('models','GET',undefined,b),request(`chats/${id}/configure`,'GET',undefined,b)])
            .then(([listed,configured])=>{
              if(!canWriteConversation(current)||runtimeRequest.current!==ticket)return;
              setModels(listed);
              setModelChoice({model:configured.model,thinkingLevel:configured.thinkingLevel});
            })
            .catch(()=>{});
        }else{
          void loadExternalCatalog(b,effectiveRuntime,current,false).catch(()=>{});
        }
      }
    }finally{if(identity.current===current&&runtimeRequest.current===ticket)setRuntimeLoading(false);}
  }
  async function applyRuntimeChoice(next:ChatRuntimeId){
    const target=runtimePickerTarget;if(!target||!canWriteConversation(target.scope))throw Error('Conversation changed; reopen agent options');
    const observed=await request(`chats/${target.chat}/runtime`,'PUT',{runtime:next},target.backend);
    if(observed?.runtime!==next)throw Error('Runtime selection could not be confirmed; reopen to check');
    if(identity.current!==target.scope)return;
    setRuntimeChoice(observed.runtime as ChatRuntimeId);
    if(Array.isArray(observed?.runtimes)&&observed.runtimes.length)setRuntimeOptions(observed.runtimes as ChatRuntimeOption[]);
    setRuntimeModels((observed?.models??{}) as Partial<Record<ExternalRuntimeId,ExternalRuntimeModelChoice>>);
    setExternalCatalogError('');
    if(next==='pi'){
      void Promise.all([request('models','GET',undefined,target.backend),request(`chats/${target.chat}/configure`,'GET',undefined,target.backend)])
        .then(([listed,configured])=>{
          if(!canWriteConversation(target.scope))return;
          setModels(listed);
          setModelChoice({model:configured.model,thinkingLevel:configured.thinkingLevel});
        })
        .catch(()=>{});
    }else{
      void loadExternalCatalog(target.backend,next,target.scope,false).catch(()=>{});
    }
  }
  async function applyInlineThinking(level:string){
    const target=runtimePickerTarget;if(!target||!canWriteConversation(target.scope))throw Error('Conversation changed; reopen agent options');
    if(activeRuntime==='pi'){
      await request(`chats/${target.chat}/configure`,'PUT',{thinkingLevel:level},target.backend);
      const observed=await request(`chats/${target.chat}/configure`,'GET',undefined,target.backend);
      if(observed.thinkingLevel!==level)throw Error('Thinking level could not be confirmed; reopen to check');
      if(identity.current!==target.scope)return;
      setModelChoice({model:observed.model,thinkingLevel:observed.thinkingLevel});
      return;
    }
    const observed=await request(`chats/${target.chat}/runtime`,'PUT',{runtime:activeRuntime,thinkingLevel:level},target.backend);
    if(observed?.models?.[activeRuntime]?.thinkingLevel!==level)throw Error('Thinking level could not be confirmed; reopen to check');
    if(identity.current!==target.scope)return;
    setRuntimeModels((observed?.models??{}) as Partial<Record<ExternalRuntimeId,ExternalRuntimeModelChoice>>);
  }
  function showChat(){setNavigationOpen(false);sectionTrail.current=[];sectionRequest.current++;setSectionLoading(false);setScreen('Chat');}
  function goSessions(){setChild(undefined);setAgentTarget(undefined);setAgentHistory(false);navigate('Agents');}
  function navigate(tab:BottomDestination){
    if(tab==='Sessions')tab='Agents';
    setNavigationOpen(false);
    if(screen===tab)return;
    Keyboard.dismiss();setActions(false);setDrawer(false);sectionTrail.current=[];
    if(tab==='Settings'||tab==='Notes'||tab==='Tools'||tab==='Schedules'||tab==='Connectors'){run(()=>openSection(tab,false));return;}
    sectionRequest.current++;setSectionLoading(false);setScreen(tab);
  }
  // The menu is explicit navigation intent. Overlap its interaction time with
  // the bounded metadata read, without adding work to startup/typing. Keep the
  // same observer alive through menu → Sessions; closing both cancels polling.
  const agentOverview=useAgentOverview(backend,active&&(screen==='Agents'||navigationOpen),(path,signal)=>request(path,'GET',undefined,backend,signal),sessionFilter);
  useEffect(()=>shell.metadata.subscribe(event=>{if(event.scope===sectionTransport)agentOverview.retry();}),[sectionTransport,shell.metadata,agentOverview.retry]);
  function backSection(){
    Keyboard.dismiss();
    if(skillsVisible&&skillEditing){skillEditorEpoch.current++;setSkillEditing(false);return;}
    const parent=sectionTrail.current.pop()??'Agents';
    if(parent==='Chat'){showChat();return;}
    run(()=>openSection(parent,false));
  }
  async function openSection(name: string,remember=true,refresh=false) {
    // Retired UI routes must not be revived by a stale navigation callback.
    if(name==='Prompts'||name==='Conversation settings')return;
    if(name==='Phone & location'&&readOnly)return;
    // Keep legacy Skills callers, but resolve them to the inline Tools tab.
    const needsLibrary=name==='Skills';
    if(needsLibrary&&!skillsAllowed)return;
    if(needsLibrary){name='Tools';setToolsPage('skills');}
    else if(name==='MCP'){name='Tools';setToolsPage('connections');}
    else if(name==='Tools')setToolsPage('modules');
    if(remember&&name!==screen)sectionTrail.current.push(screen);
    const b=backend,transport=sectionTransport;
    if(refresh&&b&&needsLibrary)menuReads.invalidate(menuReadScope(b),'library');
    const cached=b&&needsLibrary?menuReads.peek(menuReadScope(b),'library'):undefined;
    const ticket=++sectionRequest.current;setSectionError('');setSectionLoading(needsLibrary&&!cached);
    if(cached){observeLibrary(cached);} // Local reopen paints without a loading frame.
    setScreen(name);setDrawer(false);if(needsLibrary&&!refresh)setSkillEditing(false);
    // Notes lives on a separately retained root plane. Publish its selection in
    // this tap transaction, not only after rendering the session-local screen.
    // Otherwise the native menu can finish exiting before that second commit,
    // exposing the old Chat for several frames (physical216, three repeats).
    if(name==='Notes'&&active)shell.reportVisible({scope:target?sessionKey(target):'',screen:name,drawer:false,ordinaryChat,child,activeAgentCount:activeAgents.length,requests:view?.docs['bob.phone-tools']?.requests});
    try{
    if (needsLibrary) {
      const {value:l} = await readLibrary(b);
      if (!isVisible()||sectionOwner.current!==transport||sectionRequest.current!==ticket) return;
      observeLibrary(l);
    }
    }catch(e){if(isVisible()&&sectionOwner.current===transport&&sectionRequest.current===ticket)setSectionError(String((e as Error).message??e));}
    finally{if(isVisible()&&sectionOwner.current===transport&&sectionRequest.current===ticket)setSectionLoading(false);}
  }
  const agentRegistry=view?.docs['app.subagents']?.agents;
  const savedAgentRuns=view?.docs['bob.saved-agents'] as { name:string;conversationId:number;status?:string }[]|undefined;
  const agents = useMemo(()=>{
    if(!ordinaryChat)return [];
    const legacy=Object.entries(agentRegistry??{}) as [string,{conversationId:number;status?:string}][];
    return [...legacy,...(Array.isArray(savedAgentRuns)?savedAgentRuns:[]).map(({name,...run}):[string,typeof run]=>[name,run])];
  },[ordinaryChat,agentRegistry,savedAgentRuns]);
  const activeAgents=agents.filter(([,agent])=>isActiveSubagent(agent.status));
  // No legacy fallback: older backends simply have no portrait projection.
  const canInsertNoteDraft=active&&!!backend&&!!chat&&!!scope&&ordinaryChat&&!child&&composerReady&&draftError!=='load';
  useEffect(()=>{
    if(!active)return;
    if(!canInsertNoteDraft||!backend||!scope){onNoteDraftReady?.(undefined);return;}
    const targetScope=scope,targetVisit=currentDraftVisit,targetBackendId=backend.backendId;
    onNoteDraftReady?.({
      scope:targetScope,
      backendId:targetBackendId,
      insert:(text:string)=>{
        const value=text.trim();
        if(!value||value.length>MAX_NOTE_DRAFT_INSERT_CHARS)return false;
        if(!isVisible()||identity.current!==targetScope||draftVisit.current!==targetVisit||!draftReady.current||!canWriteConversation(targetScope))return false;
        const next=latestDraft.current?`${latestDraft.current}\n\n${value}`:value;
        if(next.length>MAX_NOTE_DRAFT_INSERT_CHARS)return false;
        setDraft(next);
        showChat();
        return true;
      },
    });
    return()=>{onNoteDraftReady?.(undefined);};
  },[active,canInsertNoteDraft,backend?.backendId,scope,currentDraftVisit,onNoteDraftReady]);
  useEffect(()=>{if(active)onUpdatesVisible?.({scope:target?sessionKey(target):'',visible:(screen==='Chat'||screen==='Agents')&&!navigationOpen&&!paletteOpen&&!messageSearchOpen&&!workQueueOpen&&!actions&&!drawer&&!drawingEditor&&!btwOpen});},[active,command,scope,screen,navigationOpen,paletteOpen,messageSearchOpen,workQueueOpen,actions,drawer,drawingEditor,btwOpen]);
  // The workstation Notes plane is selected from this context. Publish in the
  // layout phase so hiding navigation cannot paint the old Chat underneath
  // before the root switches planes. Identity/revision guards stay in shell.
  useLayoutEffect(()=>{if(active)shell.reportVisible({scope:target?sessionKey(target):'',screen,drawer,ordinaryChat,child,activeAgentCount:activeAgents.length,requests:view?.docs['bob.phone-tools']?.requests});},[active,command,scope,screen,drawer,ordinaryChat,child,activeAgents.length,view?.docs['bob.phone-tools']?.requests]);
  // Only the overview establishes parent/child membership. A live registry may
  // supply newer statuses, but must not reintroduce missing or wrong-parent IDs.
  // Draft/keyboard updates must not rebuild and re-sort the session tree.
  const agentSessions=useMemo<AgentSession[]>(()=>agentOverview.sessions.map(session=>{
    if(session.conversationId!==chat||!ordinaryChat||status!=='Connected')return session;
    return {...session,agents:session.agents.map(agent=>{
      const live=agents.find(([name,item])=>name===agent.name&&item.conversationId===agent.conversationId)?.[1];
      return live&&(live.status==='working'||live.status==='stopping'||live.status==='idle')?{...agent,status:live.status}:agent;
    })};
  }),[agentOverview.sessions,chat,ordinaryChat,status,agents]);
  const replySeen=useReplySeen(backend?`${backend.backendId}\0${backend.endpoint}`:undefined,agentSessions,chat,active&&screen==='Chat');
  useEffect(()=>{
    if(!backend)return;
    const rows=new Map([...(chatListBackend===backend.backendId?chats:[]).map(item=>[item.id,{id:item.id,title:item.meta?.title??''}] as const),...agentSessions.map(item=>[item.conversationId,{id:item.conversationId,title:item.title}] as const)]);
    void NativeModules.BobNotifications?.setSessionLabels?.(backend.backendId,[...rows.values()].slice(-128))?.catch(()=>{});
  },[backend?.backendId,chatListBackend,chats,agentSessions]);
  const displayedChild=agentTarget&&child===agentTarget.agent.conversationId?child:undefined;
  useEffect(()=>{setChild(undefined);setAgentTarget(undefined);setAgentHistory(false);},[scope]);
  useEffect(()=>{if(screen!=='Agents'){setChild(undefined);setAgentTarget(undefined);setAgentHistory(false);}},[screen]);
  const chatRuntimeDoc=view?.docs['bob.runtime'] as {runtime?:ChatRuntimeId;runtimes?:ChatRuntimeOption[];models?:Partial<Record<ExternalRuntimeId,ExternalRuntimeModelChoice>>;activeRun?:{status?:string;progress?:string}} | undefined;
  const snapshotRuntimeId=chatRuntimeDoc?.runtime;
  useEffect(()=>{if(snapshotRuntimeId)setRuntimeChoice(snapshotRuntimeId);},[snapshotRuntimeId]);
  const activeRuntime:ChatRuntimeId=runtimeChoice??chatRuntimeDoc?.runtime??'pi';
  const effectiveRuntimeModels:Partial<Record<ExternalRuntimeId,ExternalRuntimeModelChoice>>={...(chatRuntimeDoc?.models??{}),...runtimeModels};
  const externalRuntimeRunning=chatRuntimeDoc?.activeRun?.status==='running';
  const externalRuntimeProgress=externalRuntimeRunning?cleanRuntimeProgress(chatRuntimeDoc?.activeRun?.progress):undefined;
  const busy = !!view?.docs['pi.live']?.run || externalRuntimeRunning || !!view?.work?.some(t=>t.kind==='bob.mcp-ui-action'&&!t.background);
  const showStop=busy&&!hasDraft;
  const waitingForAnswer=!!view?.docs['bob.questions']?.pending&&!outgoing.some(item=>item.scope===scope&&item.message.questionId===view.docs['bob.questions'].pending.id&&(!item.rejected||item.admitted));
  const pebbleActivity=composerActivity({connection:status,hasConversation:!!chat,storageError:!!outboxError,sending:outgoing.some(item=>item.scope===scope&&!item.rejected&&!item.admitted),waitingForAnswer,live:view?.docs['pi.live'],work:view?.work});
  const parentLiveTools=useTranscriptLiveTools(view?.docs['pi.live']),childLiveTools=useTranscriptLiveTools(childView?.docs['pi.live']);
  const linkedTranscript=(snapshot:Snapshot|undefined,page:typeof parentHistory.page,liveTools:ReturnType<typeof useTranscriptLiveTools>)=>{
    const entries=page?Array.from(new Map([...(page.items as Entry[]),...(snapshot?.entries??[])].map(entry=>[entry.id,entry])).values()).sort((a,b)=>a.id-b.id):snapshot?.entries??[];
    const linked=linkToolResults(entries,liveTools),anchors=surfaceAnchors(entries,liveTools),placement=replyOutputPlacement(entries,anchors),surfaceEntries=new Set(placement.surfaces.values());
    return {...linked,rawEntries:entries,historyWindows:[page?.items??[],snapshot?.entries??[]],entries:compactMemoryStatuses((linked.entries as Entry[]).filter(entry=>entry.kind!=='pi.system'&&(hasInlineChatContent(entry)||hasAcpOutcome(entry)||surfaceEntries.has(entry.id)))).reverse(),surfaceAnchors:placement.surfaces,originalSurfaceAnchors:anchors,replyFiles:placement.files};
  };
  const parentLinked=useMemo(()=>{
    const linked=linkedTranscript(view,parentHistory.page,parentLiveTools);
    const merged=mergeOutgoing(linked.entries,outgoing,scope,item=>({id:item.localId,kind:'bob.user',data:{text:item.message.text,requestId:item.id,localDelivery:outgoingLabel(item),deliveryError:item.rejected?item.lastError:undefined}}));
    return {...linked,entries:merged};
  },[view?.entries,parentLiveTools,parentHistory.page,outgoing,scope]);
  useEffect(()=>{
    const entries=[...(parentHistory.page?.items??[]),...(view?.entries??[])];
    for(const item of outgoing){
      if(item.scope!==scope)continue;
      if(!visibleOutgoing([item],scope,entries).length)void(async()=>{await backgroundOutbox?.remove(item.id);await outbox.remove(item.id);})().catch(()=>{});
      else if(item.afterEntryId===undefined&&entries.length)void outbox.update(item.id,{afterEntryId:outgoingAnchor(item,entries)}).catch(()=>{});
    }
  },[outgoing,scope,view?.entries,parentHistory.page,outbox]);
  const childLinked=useMemo(()=>linkedTranscript(childView,childHistory.page,childLiveTools),[childView?.entries,childLiveTools,childHistory.page]);
  useEffect(()=>{reportLoaded(scope,parentLinked.rawEntries.length+childLinked.rawEntries.length);return()=>reportLoaded(scope);},[scope,parentLinked.rawEntries.length,childLinked.rawEntries.length,reportLoaded]);
  const positionedSurfaces=useMemo(()=>{
    const grouped=new Map<number,typeof surfaces>();
    for(const item of surfaces){
      if(item.backendId!==backend?.backendId||item.rootScope!==scope||item.value.conversationId!==chat)continue;
      const entryId=parentLinked.surfaceAnchors.get(item.value.id.toLowerCase());
      if(entryId!==undefined)grouped.set(entryId,[...(grouped.get(entryId)??[]),item]);
    }
    return grouped;
  },[surfaces,parentLinked.surfaceAnchors,backend?.backendId,chat,scope]);
  const parentImageRows=useRef<{scope:string;rows:readonly ImageAttachmentRow[]}|undefined>(undefined),childImageRows=useRef<{scope:string;rows:readonly ImageAttachmentRow[]}|undefined>(undefined);
  const parentImageScope=JSON.stringify([scope,backend?.endpoint]),childImageScope=JSON.stringify([backend?.backendId,backend?.endpoint,displayedChild]);
  const parentOutputEntries=useMemo(()=>imageAttachmentRows(replyOutputRows(messageAttachmentRows([...parentLinked.entries].reverse(),parentLinked.rawEntries,chat,outgoing,scope),parentLinked.replyFiles,[...positionedSurfaces].flatMap(([at,items])=>items.map(item=>({id:item.value.id,at,source:parentLinked.originalSurfaceAnchors.get(item.value.id.toLowerCase())??at}))),scope),parentLinked.rawEntries,parentLinked.replyFiles,parentLinked.historyWindows,parentImageRows.current?.scope===parentImageScope?parentImageRows.current.rows:undefined).reverse(),[parentLinked,positionedSurfaces,scope,parentImageScope,chat,outgoing]);
  const childOutputEntries=useMemo(()=>imageAttachmentRows(replyOutputRows(messageAttachmentRows([...childLinked.entries].reverse(),childLinked.rawEntries,displayedChild),childLinked.replyFiles),childLinked.rawEntries,childLinked.replyFiles,childLinked.historyWindows,childImageRows.current?.scope===childImageScope?childImageRows.current.rows:undefined).reverse(),[childLinked,childImageScope,displayedChild]);
  useEffect(()=>{parentImageRows.current={scope:parentImageScope,rows:parentOutputEntries};},[parentImageScope,parentOutputEntries]);
  useEffect(()=>{childImageRows.current={scope:childImageScope,rows:childOutputEntries};},[childImageScope,childOutputEntries]);
  const inlineSurfaceById=useMemo(()=>new Map([...positionedSurfaces.values()].flat().map(item=>[item.value.id,item])),[positionedSurfaces]);
  // Legacy/unloaded anchors stay reachable without becoming a permanent row
  // beneath every new reply in the inverted chat list.
  const unlinkedSurfaces=surfaces.filter(item=>item.backendId===backend?.backendId&&item.rootScope===scope&&(item.value.conversationId!==chat||!parentLinked.surfaceAnchors.has(item.value.id.toLowerCase())));
  const parentDisplay=useTranscriptLayout(parentOutputEntries,parentLinked.rawEntries,view?.docs['pi.live']);
  const parentDisplayEntriesRef=useRef(parentDisplay.entries);
  parentDisplayEntriesRef.current=parentDisplay.entries;
  const childDisplay=useTranscriptLayout(childOutputEntries,childLinked.rawEntries,childView?.docs['pi.live']);
  useLayoutEffect(()=>{
    if(!active||screen!=='Chat'||!parentDisplay.entries.length)return;
    startupVisit?.mark('transcript-commit');
    const frame=requestAnimationFrame(()=>startupVisit?.mark('transcript-frame'));
    return()=>cancelAnimationFrame(frame);
  },[startupVisit,active,screen,parentDisplay.entries.length]);
  const parentTranscriptActions=useRef<TranscriptActions>(null!);
  parentTranscriptActions.current={
    openSurface:item=>run(()=>openSurface(item)),
    openSchedules:()=>run(()=>openSection('Schedules')),
    attachmentAction:(action,raw)=>run(()=>attachmentAction(action,raw)),
    removeUnsentAttachment:(messageId,fileId)=>run(async()=>{if(!canWriteConversation())return;await attachmentCleanup.removeFromMessage(messageId,fileId,scope);}),
    retryOutgoing:failed=>run(async()=>{if(!canWriteConversation())return;const current=outbox.items.find(item=>item.id===failed.id&&item.scope===scope);if(!current||!current.rejected)return;if(!current.foregroundUnsent&&!current.foregroundDeviceId)await backgroundOutbox?.enqueue(current,true);await outbox.update(current.id,{rejected:false,attachmentRecovery:undefined,attempts:0,retryAt:undefined,retryAfterAt:undefined,lastError:undefined});await drainLatest.current(true,current.backend.backendId);}),
    loadHistory:()=>run(parentHistory.load),
    refreshHistory:()=>run(parentHistory.refresh),
    respondManagedAgy:value=>request(`chats/${chat}/managed-agy`,'POST',value,backend!),
    respondDiagnostic:value=>request(`chats/${chat}/diagnostics`,'POST',value,backend!),
    answerQuestion:(questionId,text)=>submit('steer',{questionId,text}),
    setVisualWidth:width=>setVisualWidth(previous=>Math.abs(previous-width)>.5?width:previous),
    openMessageActions:target=>{Keyboard.dismiss();setMessageActionTarget(target);},
    openConversation:conversationId=>{Keyboard.dismiss();setChat(conversationId);},
  };
  const [awaitingReplies,setAwaitingReplies]=useState<AwaitingReplyItem[]>([]);
  const hasPendingAwaiting=awaitingReplies.some(r=>r.state==='asked'||r.state==='working');
  useEffect(()=>{
    setAwaitingReplies([]);
  },[backend?.backendId,chat]);
  useEffect(()=>{
    if(!active||screen!=='Chat'||!backend||!chat||!ordinaryChat)return;
    let cancelled=false;
    const load=async()=>{
      try{
        const res=await request(`chats/${chat}/awaiting-replies`,'GET',undefined,backend) as {rows?:AwaitingReplyItem[]};
        if(!cancelled&&Array.isArray(res?.rows))setAwaitingReplies(res.rows);
      }catch{}
    };
    void load();
    if(!hasPendingAwaiting)return()=>{cancelled=true;};
    const timer=setInterval(()=>{void load();},4000);
    return()=>{cancelled=true;clearInterval(timer);};
  },[active,screen,backend?.backendId,chat,ordinaryChat,view?.entries.length,hasPendingAwaiting]);
  const childTranscriptActions=useRef<TranscriptActions>(null!);
  childTranscriptActions.current={
    ...parentTranscriptActions.current,
    loadHistory:()=>run(childHistory.load),
    refreshHistory:()=>run(childHistory.refresh),
  };
  const [liveHeaderTurn,setLiveHeaderTurn]=useState<{activity:TurnActivity;open:()=>void}>();
  const hasLiveRow=!!liveHeaderTurn;
  function transcript(v?: Snapshot,isChild=false,footerClearance=0) {
    return (
      <TranscriptView
        onLiveTurnChange={isChild?undefined:setLiveHeaderTurn}
        v={v}
        isChild={isChild}
        footerClearance={footerClearance}
        topClearance={isChild?0:effectiveHeaderClearance}
        scope={scope}
        child={child}
        active={active}
        screen={screen}
        navigationOpen={navigationOpen}
        actions={actions}
        drawingEditor={drawingEditor}
        ordinaryChat={ordinaryChat}
        pending={pending}
        waitingForAnswer={waitingForAnswer}
        composerHeight={composerHeight}
        outboxError={outboxError}
        backend={backend}
        backends={backends}
        recorded={isChild?childLinked:parentLinked}
        display={isChild?childDisplay:parentDisplay}
        history={isChild?childHistory:parentHistory}
        follow={isChild?childFollow:parentFollow}
        inlineSurfaceById={inlineSurfaceById}
        outgoing={outgoing}
        messageEntrances={messageEntrances}
        actionsRef={isChild?childTranscriptActions:parentTranscriptActions}
      />
    );
  }
  const terminalSupported=!!backend&&!!chat&&ordinaryChat&&!listedChat?.meta?.trashed&&!listedChat?.owner;
  const terminalDisabledReason=!backend?'Connect a workstation first':!chat?'Open a conversation first':readOnly?'Read-only conversation':listedChat?.meta?.trashed?'Conversation is in Trash':listedChat?.owner?'Unavailable for helper sessions':!ordinaryChat?'Conversation profile unavailable':undefined;
  const openPalette=useCallback((initialQuery='')=>{
    Keyboard.dismiss();
    setNavigationOpen(false);
    setActions(false);
    setPaletteQuery(initialQuery);
    setPaletteOpen(true);
  },[]);
  const selectPaletteAction=(id:NavigationActionId)=>{
    setPaletteOpen(false);
    if(id==='Chat'){if(backend&&chat)showChat();return;}
    if(id==='SearchMessages'){if(backend&&chat&&scope){showChat();setWorkQueueScope(undefined);setMessageSearchScope(scope);}return;}
    if(id==='WorkQueue'){if(backend&&chat&&scope){showChat();setMessageSearchScope(undefined);setWorkQueueScope(scope);}return;}
    if(id==='Terminal'){if(terminalSupported)navigate('Terminal');return;}
    if(id==='Notes'||id==='Schedules'||id==='Tools'||id==='Connectors'){if(backend)navigate(id);return;}
    if(id==='Workstations'||id==='Settings'){navigate(id);return;}
    if(id==='MCP'){if(backend)run(()=>openSection('MCP'));return;}
    if(id==='Skills'){if(backend&&skillsAllowed)run(()=>openSection('Skills'));return;}
    if(id==='Phone & location'&&readOnly)return;
    run(()=>openSection(id));
  };
  const backgroundStatusAvailable=!!backgroundOutbox&&typeof NativeModules.BobOutbox?.status==='function';
  const workSnapshot=useMemo(()=>buildWorkQueueSnapshot({scope,entries:parentLinked.rawEntries,outgoing,activity:pebbleActivity,busy,waitingForAnswer,ordinaryChat,backgroundStatusAvailable,agents:status==='Connected'?agents:[]}),[status,scope,parentLinked.rawEntries,outgoing,pebbleActivity,busy,waitingForAnswer,ordinaryChat,backgroundStatusAvailable,agents]);
  const contextUsage=useMemo(()=>view?buildConversationContextDisplay({docs:view.docs,entries:view.entries,fallbackModel:conversationProfile.model}):undefined,[view,conversationProfile.model]);
  const parentRawEntriesRef=useRef(parentLinked.rawEntries);
  parentRawEntriesRef.current=parentLinked.rawEntries;
  const [deliveryChecks,setDeliveryChecks]=useState<Record<string,DeliveryCheckState>>({});
  const checkingDelivery=useRef(new Set<string>());
  useEffect(()=>{setDeliveryChecks({});checkingDelivery.current.clear();},[scope,workQueueOpen]);
  const checkDeliveryFromQueue=async(item:OutgoingMessage)=>{
    if(!isVisible()||!canWriteConversation()||!ordinaryChat)return;
    const checkScope=scope;
    if(!checkScope||identity.current!==checkScope||item.scope!==checkScope)return;
    const current=outbox.items.find(entry=>entry.id===item.id&&entry.scope===checkScope);
    if(!current||!visibleOutgoing([current],checkScope,parentRawEntriesRef.current).length)return;
    const bgAvailable=!!backgroundOutbox&&typeof NativeModules.BobOutbox?.status==='function';
    if(!canCheckOutgoingDelivery(current,ordinaryChat,bgAvailable))return;
    if(checkingDelivery.current.has(current.id))return;
    checkingDelivery.current.add(current.id);
    setDeliveryChecks(prev=>({...prev,[current.id]:{checking:true,message:prev[current.id]?.message}}));
    const finish=(message:string)=>{
      if(mounted.current&&identity.current===checkScope)setDeliveryChecks(prev=>({...prev,[current.id]:{checking:false,message}}));
    };
    const recheckLatest=()=>{
      if(!mounted.current||identity.current!==checkScope)return undefined;
      const latest=outbox.items.find(entry=>entry.id===current.id&&entry.scope===checkScope);
      if(!latest||!visibleOutgoing([latest],checkScope,parentRawEntriesRef.current).length)return undefined;
      if(!latest.admitted&&!latest.uncertain)return undefined;
      return latest;
    };
    const applyConfirmedAdmission=async(latest:OutgoingMessage,admission:{status:string;entry?:number;reason?:string},source='workstation')=>{
      if(admission.status==='unanswered'&&admission.reason==='aborted'&&admission.entry===undefined){
        await outbox.remove(latest.id);await backgroundOutbox?.remove(latest.id);
        finish('The queued message was cancelled. Nothing was resent.');return;
      }
      await outbox.update(latest.id,{
        admitted:true,
        uncertain:false,
        entry:admission.entry,
        ...(admission.entry!==undefined?{rejected:false}:{}),
        attempts:0,
        retryAt:undefined,
        retryAfterAt:undefined,
        lastError:undefined,
      });
      finish(admission.entry!==undefined?`Delivery confirmed (entry ${admission.entry}).`:`Delivery confirmed by ${source}; waiting for transcript entry.`);
    };
    try{
      if(current.foregroundDeviceId){
        const workstation=backends.find(value=>value.backendId===current.backend.backendId);
        if(!workstation){finish('Unable to verify delivery: workstation is no longer configured.');return;}
        const result=await requestBackend(`chats/${current.chat}/operations/${current.id}`,'GET',undefined,workstation,undefined,current.foregroundDeviceId);
        const latest=recheckLatest();
        if(!latest)return;
        const admission=parseDeliveryAdmission(result?.admission);
        if(admission){await applyConfirmedAdmission(latest,admission,'workstation');return;}
        finish(latest.admitted?'No receipt returned right now; message was already accepted. Nothing was resent.':'No delivery receipt found; outcome is still unconfirmed. Nothing was resent.');
        return;
      }
      if(isNativeBackgroundItem(current)&&bgAvailable){
        const raw=await NativeModules.BobOutbox.status(current.id);
        const latest=recheckLatest();
        if(!latest)return;
        if(typeof raw!=='string'||!raw){
          finish(latest.admitted?'No background receipt returned right now; message was already accepted. Nothing was resent.':'No background delivery receipt found; outcome is still unconfirmed. Nothing was resent.');
          return;
        }
        const receipt=JSON.parse(raw) as import('./background-outbox').BackgroundReceipt;
        if(receipt.state==='admitted'){
          const admission=parseDeliveryAdmission(receipt.admission);
          if(admission){await applyConfirmedAdmission(latest,admission,'background queue');return;}
          finish('Background queue marked message accepted; waiting for transcript entry.');
          return;
        }
        if(receipt.state==='pending'){
          finish('Background delivery is still pending on this device. Nothing was resent.');
          return;
        }
        if(receipt.state==='rejected'){
          finish(latest.admitted
            ?'Background queue did not confirm a new receipt; message was already accepted. Nothing was resent.'
            :receipt.error
              ?`Outcome still unconfirmed: ${receipt.error}. Nothing was resent.`
              :'No confirmed receipt in background queue; outcome is still unconfirmed. Nothing was resent.');
          return;
        }
        finish('Unable to verify background delivery status. Nothing was resent.');
        return;
      }
      finish('Unable to verify delivery for this message. Nothing was resent.');
    }catch(error){
      finish(`Unable to verify delivery: ${String((error as Error)?.message??error)}`);
    }finally{
      checkingDelivery.current.delete(current.id);
    }
  };
  const retryOutgoingFromQueue=(item:OutgoingMessage)=>{
    if(!isVisible()||!canWriteConversation()||!ordinaryChat)return;
    if(!scope||identity.current!==scope||item.scope!==scope)return;
    const current=outbox.items.find(entry=>entry.id===item.id&&entry.scope===scope);
    if(!current||!visibleOutgoing([current],scope,parentRawEntriesRef.current).length)return;
    if(!canRetryOutgoingFromQueue(current,ordinaryChat))return;
    parentTranscriptActions.current.retryOutgoing(current);
  };
  const inspectHelperFromQueue=(helperConversationId:number)=>{
    if(!chat||!ordinaryChat)return;
    const session=agentSessions.find(item=>item.conversationId===chat);
    const overviewAgent=session?.agents.find(item=>item.conversationId===helperConversationId);
    const liveHelper=workSnapshot.helpers.find(item=>item.conversationId===helperConversationId);
    const agent=overviewAgent??(liveHelper?{name:liveHelper.name,conversationId:liveHelper.conversationId,status:liveHelper.status}:undefined);
    if(!agent)return;
    Keyboard.dismiss();
    setWorkQueueScope(undefined);
    setAgentTarget({parentId:chat,agent,title:session?.title??listedChat?.meta?.title??'Conversation'});
    setChild(helperConversationId);
    navigate('Agents');
  };
  // Root sections keep navigation in the same heading slot as Chat.
  const openNavigation=()=>{Keyboard.dismiss();setActions(false);setNavigationOpen(true);};
  const navigationSelected:BottomDestination=
    screen==='Chat'||screen==='Agents'||screen==='Terminal'||screen==='Notes'||screen==='Schedules'||screen==='Tools'||screen==='Connectors'||screen==='Workstations'||screen==='Settings'
      ?screen
      :screen==='Skills'||screen==='MCP'
      ?'Tools'
      :'Settings';
  const sectionMenu=active&&screen==='Agents'&&!agentTarget?<ChatNavigation selected="Agents" compactLabel="Menu" hostOverlay={false} open={navigationOpen} onOpen={openNavigation} onClose={()=>setNavigationOpen(false)} onSelect={navigate} onOpenPalette={()=>openPalette('')} activeAgentCount={activeAgents.length} readOnly={!!chat&&!ordinaryChat}/>:undefined;
  const sessionPresentation=chat?agentSessions.find(item=>item.conversationId===chat)?.presentation:undefined;
  const resolvedChatIdentity=view?.docs['bob.agent-identity']??(sessionPresentation?{agentName:sessionPresentation.agentName,photo:sessionPresentation.photo,mascot:sessionPresentation.mascot,builtin:sessionPresentation.builtin}:undefined);
  const plusOpen=!!(active&&actions&&ordinaryChat&&screen==='Chat');
  const plusOverlay=plusOpen?<MenuTheme><View testID="chat-actions-overlay" accessibilityViewIsModal pointerEvents={plusOpen?'auto':'none'} style={[StyleSheet.absoluteFill,{zIndex:40}]}>
          <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Dismiss chat actions" onPress={()=>setActions(false)}/>
          <PlusMenuPlacement anchor={plusMenuAnchor} revision={[keyboardInset,composerRowHeight,composerHeight,windowSize.height].join(':')}><PlusMenu anchored disabled={!chat||!ordinaryChat||!!pending} onCamera={()=>run(()=>openAttachments('camera'))} onGallery={()=>run(()=>openAttachments('gallery'))} onFiles={()=>run(()=>openAttachments('files'))} onDrawing={()=>{setActions(false);Keyboard.dismiss();setDrawingEditor(true);}} onNavigate={dest=>{setActions(false);Keyboard.dismiss();navigate(dest);}}>
                {unlinkedSurfaces.length>0&&<Disclosure label="Other interactive surfaces">
                  <Text typography="ui" style={menuStyles.caption}>Surfaces from Agents or older replies.</Text>
                  {unlinkedSurfaces.map(item=><Button key={`${item.value.conversationId}:${item.value.id}`} label={`Open ${item.value.title}`} onPress={()=>{setActions(false);run(()=>openSurface(item));}}/>)}
                </Disclosure>}
          </PlusMenu></PlusMenuPlacement>
        </View></MenuTheme>:null;
  const plusHosted=useOverlayHost(plusOpen,plusOpen,plusOverlay,()=>{if(plusOpen)setActions(false);});
  if (backends.length === 0) return (
    <SafeAreaView edges={Platform.OS==='android'?['left','right','bottom']:undefined} style={styles.root}>
      {Platform.OS!=='android'&&<StatusBar hidden barStyle={colors.background==='#000000'?'light-content':'dark-content'} />}
      <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.welcome} keyboardShouldPersistTaps="handled">
        <View style={styles.welcomeArt}>
          <Image accessibilityLabel="Bob logo" accessibilityRole="image" source={scheme==='light'?require('./assets/bob-wordmark.png'):require('./assets/bob-logo.png')} resizeMode="contain" style={[styles.welcomeLogo,scheme==='light'&&{tintColor:colors.foreground}]}/>
        </View>
        <View style={styles.welcomeCopy}>
          <Text style={styles.welcomeTitle}>Your agents,{'\n'}anywhere.</Text>
          <Text style={styles.welcomeSubtitle}>Connect to Bob on your computer.</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Scan QR code" style={styles.welcomePrimary} onPress={()=>run(async()=>{const invitation=await NativeModules.BobPlatform.scanPairing();if(invitation)await pair(invitation);})}>
            <Text style={styles.welcomePrimaryText}>Scan QR code</Text>
          </Pressable>
          <Button menu label={welcomeHelp?'Where is the QR code? −':'Where is the QR code? +'} onPress={()=>setWelcomeHelp(!welcomeHelp)}/>
          {welcomeHelp&&<Text style={styles.welcomeSubtitle}>Run bob connect on your computer. Keep Tailscale connected on both devices, then scan the QR code.</Text>}
          <Button menu label={welcomeManual?'Hide manual pairing':'Paste pairing invitation'} onPress={()=>setWelcomeManual(!welcomeManual)}/>
          {welcomeManual&&<><TextInput accessibilityLabel="Pairing invitation" style={[styles.input,styles.multilineInput]} placeholder="Paste invitation" placeholderTextColor={colors.muted} value={pairing} onChangeText={setPairing} multiline textAlignVertical="top" autoCapitalize="none"/><Button menu label="Connect" disabled={!pairing.trim()} onPress={()=>run(()=>pair())}/></>}
          {status!=='Not paired'&&<Text accessibilityLiveRegion="polite" style={styles.caption}>{status}</Text>}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
  return (
    <SafeAreaView edges={Platform.OS==='android'?['left','right','bottom']:undefined} style={styles.root}>
      <View testID="rounded-app-surface" style={[styles.content,{backgroundColor:colors.background,overflow:'hidden',paddingBottom:nativeKeyboardLayout&&screen==='Chat'?0:Math.max(0,keyboardInset-insets.bottom)}]}>
      {Platform.OS!=='android'&&<StatusBar hidden barStyle={colors.background==='#000000'?'light-content':'dark-content'} />}
      {/* Keep the same native list and viewport alive under section overlays.
          Unmounting here recreates FlatList at its initial offset on every return. */}
      <KeyboardLayout active={active&&foreground&&screen==='Chat'}>
          <PersistentMotionSurface active={screen==='Chat'} testID="chat-viewport" pointerEvents={screen==='Chat'&&!composerRecoveryVisible?'auto':'none'} accessibilityElementsHidden={screen!=='Chat'||composerRecoveryVisible} importantForAccessibility={screen==='Chat'&&!composerRecoveryVisible?'auto':'no-hide-descendants'} style={{flex:1,opacity:screen==='Chat'?1:0,backgroundColor:chatPalette.canvas}}>
            {chat ? (
              transcript(view)
            ) : (
              <View style={[styles.empty,{paddingTop:effectiveHeaderClearance+16}]}>
                <Text style={styles.hero}>A conversation that stays.</Text>
                <Text style={styles.caption}>
                  {backend?'Choose a conversation from Agents and Sessions or start a new one.':'Pair your backend to begin. Your machine owns the work.'}
                </Text>
                {backend && (
                  <Button
                    label="New conversation"
                    onPress={() => run(newChat)}
                  />
                )}
              </View>
            )}
            {parentFollow.showJump&&<Pressable accessibilityRole="button" accessibilityLabel="Scroll to latest message" onPress={parentFollow.resume} style={{position:'absolute',bottom:composerHeight+12,left:'50%',marginLeft:-24,width:48,height:48,borderRadius:24,backgroundColor:chatPalette.floatingSurface,borderWidth:1,borderColor:chatPalette.floatingBorder,alignItems:'center',justifyContent:'center',zIndex:30,boxShadow:chatPalette.shadow}}><ArrowDown size={23} color={chatPalette.ink}/></Pressable>}

          </PersistentMotionSurface>
          {(()=>{
            const chatIdentity=resolvedChatIdentity;
            const chatAgentName=typeof chatIdentity?.agentName==='string'&&chatIdentity.agentName.trim()?chatIdentity.agentName.trim():'Bob';
            return <ChatHeader
              topInset={chatTopInset}
              agentName={chatAgentName}
              photo={chatIdentity?.photo}
              mascot={chatIdentity?.mascot}
              mascotState={mascotStateFromPhase(pebbleActivity.phase)}
              bob={chatIdentity?chatIdentity.builtin===true:!chat}
              liveActivity={liveHeaderTurn?.activity}
              onActivityPress={liveHeaderTurn?.open}
              visible={screen==='Chat'}
              accessibilityHidden={composerRecoveryVisible}
              showSearch
              searchDisabled={!chat||!composerReady||!ordinaryChat}
              onBack={goSessions}
              onIdentityPress={chat&&scope?()=>{Keyboard.dismiss();run(openRuntimePicker);}:undefined}
              onSearchPress={()=>{if(!canWriteConversation())return;Keyboard.dismiss();setActions(false);setWorkQueueScope(undefined);setMessageSearchScope(scope);}}
              onHeightChange={height=>setChatHeaderHeight(previous=>Math.abs(previous-height)>.5?height:previous)}
            />;
          })()}
          <KeyboardComposer layout={nativeKeyboardLayout?undefined:composerTransition} testID="chat-composer" pointerEvents={screen==='Chat'&&!composerRecoveryVisible?'box-none':'none'} accessibilityElementsHidden={screen!=='Chat'||composerRecoveryVisible} importantForAccessibility={screen==='Chat'&&!composerRecoveryVisible?'auto':'no-hide-descendants'} onLayout={event=>{const height=event.nativeEvent.layout.height;if(Number.isFinite(height)&&height>0)setComposerHeight(previous=>Math.abs(previous-height)>.5?height:previous);}} style={[styles.composer,keyboardInset<=0&&styles.composerCompact,{opacity:screen==='Chat'?1:0,position:'absolute',left:0,right:0,bottom:Math.max(0,keyboardInset-insets.bottom),zIndex:20}]}>
            {ordinaryChat&&!voiceGeometry.constrained&&!voiceChat.state.open&&awaitingReplies.length>0&&<AwaitingRepliesPill rows={awaitingReplies} onOpenConversation={conversationId=>{Keyboard.dismiss();setChat(conversationId);}} onDismiss={()=>{setAwaitingReplies([]);if(backend&&chat)void request(`chats/${chat}/awaiting-replies/dismiss`,'POST',{},backend).catch(()=>{});}}/>}
            {(()=>{
              const showConstrainedStatus=voiceGeometry.constrained&&composerNotices.length>0;
              const showConstrainedHint=voiceGeometry.constrained&&!showConstrainedStatus&&(attachments.length>0||playbackState.phase==='stop-unconfirmed');
              // Keep queue counts, helpers, recovery and requests for input distinct.
              const timelineOwnsProgress=hasLiveRow&&!workSnapshot.queue.length&&!workSnapshot.activeHelperCount&&!waitingForAnswer&&
                (externalRuntimeRunning||['waiting','preparing','thinking','writing','working'].includes(pebbleActivity.phase));
              const showWorkPill=!timelineOwnsProgress&&ordinaryChat&&!voiceGeometry.constrained&&!voiceChat.state.open&&workSnapshot.hasInspectableWork&&!!workSnapshot.pillLabel;
              const activityStatusText=externalRuntimeProgress||pebbleActivity.text;
              const showActivityStatus=!timelineOwnsProgress&&(externalRuntimeRunning||!['idle','connecting','sending'].includes(pebbleActivity.phase))&&ordinaryChat&&!voiceGeometry.constrained&&!voiceChat.state.open&&!showWorkPill&&!!activityStatusText;
              const showProfileError=!!chat&&!conversationProfile.known&&!!conversationProfile.error;
              const hasHeadingContent=showConstrainedStatus||showConstrainedHint||showWorkPill||showActivityStatus||!!draftError||readOnly||showProfileError;
              return <View testID="composer-heading" onLayout={event=>{const height=event.nativeEvent.layout.height;if(Number.isFinite(height)&&height>=0&&!voiceGeometry.constrained)setComposerHeadingHeight(previous=>Math.abs(previous-height)>.5?height:previous);}} style={[styles.composerHeading,voiceGeometry.constrained?{height:48}:hasHeadingContent?styles.composerHeadingActive:styles.composerHeadingEmpty]}>
                {(hasHeadingContent||voiceGeometry.constrained)&&<>
                  <View style={{flex:1,minWidth:0}}>{showConstrainedStatus?<ComposerStatusIndicator notices={composerNotices} onOpen={openComposerRecovery}/>:<>{showConstrainedHint&&<Text numberOfLines={1} accessibilityLabel={attachments.length?`${attachments.length} draft attachments retained; previews collapsed during voice`:'Audio recovery'} style={{fontSize:13,lineHeight:18,color:colors.muted}}>{attachments.length?`${attachments.length} attached`:'Audio recovery'}</Text>}{showActivityStatus&&<Text testID="composer-activity-status" numberOfLines={1} accessibilityLiveRegion="polite" style={styles.caption}>{activityStatusText}</Text>}{draftError&&<View style={{gap:4}}><Text accessibilityLiveRegion="polite" style={styles.caption}>{draftError==='load'?DRAFT_LOAD_WARNING:DRAFT_SAVE_WARNING}</Text><Button label={draftError==='load'?'Retry loading draft':'Retry saving draft'} onPress={retryComposerDraft}/></View>}{readOnly&&<Text testID="read-only-conversation" style={styles.caption}>{readOnlyMessage}</Text>}{showProfileError&&<Text style={styles.caption}>{conversationProfile.error}</Text>}</>}</View>
                  {showWorkPill&&<TouchTarget testID="composer-work-pill" accessibilityRole="button" accessibilityLabel="Inspect active work and message queue" accessibilityValue={{text:workSnapshot.pillLabel}} onPress={()=>{Keyboard.dismiss();if(scope){setMessageSearchScope(undefined);setWorkQueueScope(scope);}}} style={{minHeight:48,minWidth:48,maxWidth:164,justifyContent:'center'}}><View pointerEvents="none" style={{minHeight:32,paddingHorizontal:10,paddingVertical:6,borderRadius:999,backgroundColor:chatPalette.floatingSurface,borderWidth:1,borderColor:workSnapshot.unconfirmedCount>0||workSnapshot.failedCount>0?chatPalette.sendBackground:chatPalette.floatingBorder,alignItems:'center',justifyContent:'center'}}><Text typography="ui" numberOfLines={1} style={{fontSize:12,lineHeight:16,color:chatPalette.ink,fontWeight:'500'}}>{workSnapshot.pillLabel}</Text></View></TouchTarget>}
                </>}
              </View>;
            })()}
            {ordinaryChat&&busy&&hasDraft&&composerReady&&!pending&&!voiceGeometry.constrained&&!voiceChat.state.open&&<View testID="composer-busy-actions" pointerEvents="box-none" style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'flex-end',columnGap:8,rowGap:0,paddingHorizontal:4,paddingBottom:2}}>
              <TouchTarget testID="composer-steer-pill" accessibilityRole="button" accessibilityLabel="Send now to steer Bob" accessibilityHint="Redirects Bob after the current step with your draft" disabled={!sendReady||!chat||!!pending} onPress={()=>run(()=>submit('steer'))} style={{minHeight:48,minWidth:48,justifyContent:'center',opacity:!sendReady||!chat||!!pending?0.4:1}}>
                <View pointerEvents="none" style={{flexDirection:'row',alignItems:'center',gap:6,minHeight:34,paddingHorizontal:12,paddingVertical:6,borderRadius:999,backgroundColor:chatPalette.chipSurface,borderWidth:1,borderColor:chatPalette.sendBackground,boxShadow:chatPalette.shadow}}>
                  <Text typography="ui" style={{fontSize:12,lineHeight:16,fontWeight:'600',color:chatPalette.ink}}>Steer now</Text>
                </View>
              </TouchTarget>
              <TouchTarget testID="composer-followup-pill" accessibilityRole="button" accessibilityLabel="Queue message after reply" accessibilityHint="Sends your draft after Bob finishes this reply" disabled={!sendReady||!chat||!!pending} onPress={()=>run(()=>submit('followUp'))} style={{minHeight:48,minWidth:48,justifyContent:'center',opacity:!sendReady||!chat||!!pending?0.4:1}}>
                <View pointerEvents="none" style={{flexDirection:'row',alignItems:'center',gap:6,minHeight:34,paddingHorizontal:12,paddingVertical:6,borderRadius:999,backgroundColor:chatPalette.chipSurface,borderWidth:1,borderColor:chatPalette.floatingBorder,boxShadow:chatPalette.shadow}}>
                  <Text typography="ui" style={{fontSize:12,lineHeight:16,fontWeight:'600',color:chatPalette.ink}}>Queue after reply</Text>
                </View>
              </TouchTarget>
              {!!draft.trim()&&attachments.length===0&&<TouchTarget testID="composer-btw-pill" accessibilityRole="button" accessibilityLabel="Send as BTW side chat" onPress={()=>{const text=draft.trim();Keyboard.dismiss();setDraft('');setBtwIntent({scope,id:uuid(),text});setBtwOpen(true);}} style={{minHeight:48,minWidth:48,justifyContent:'center'}}>
                <View pointerEvents="none" style={{flexDirection:'row',alignItems:'center',gap:6,minHeight:34,paddingHorizontal:12,paddingVertical:6,borderRadius:999,backgroundColor:chatPalette.chipSurface,borderWidth:1,borderColor:chatPalette.floatingBorder,boxShadow:chatPalette.shadow}}>
                  <Text typography="ui" style={{fontSize:12,lineHeight:16,fontWeight:'600',color:chatPalette.ink}}>BTW</Text>
                  <Text typography="ui" style={{fontSize:12,lineHeight:16,color:chatPalette.muted}}>Side chat</Text>
                </View>
              </TouchTarget>}
            </View>}
            <View ref={plusMenuAnchor} collapsable={false} testID="composer-row" onLayout={event=>{const height=event.nativeEvent.layout.height;if(Number.isFinite(height)&&height>0)setComposerRowHeight(previous=>Math.abs(previous-height)>.5?height:previous);}} style={styles.composerRow}>
            <KeyboardCapsule layout={nativeKeyboardLayout?undefined:composerTransition} style={[styles.composerCapsule,keyboardInset<=0&&!hasDraft&&styles.composerCapsuleCompact,{backgroundColor:chatPalette.floatingSurface,borderColor:chatPalette.floatingBorder,boxShadow:chatPalette.shadow}]}>
              {attachments.length>0&&<ScrollView testID="draft-attachment-previews" accessibilityElementsHidden={boundedComposer&&voiceGeometry.attachmentHeight===0} importantForAccessibility={boundedComposer&&voiceGeometry.attachmentHeight===0?'no-hide-descendants':'auto'} style={{maxHeight:boundedComposer?voiceGeometry.attachmentHeight:136,overflow:'hidden'}} keyboardShouldPersistTaps="handled"><ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{gap:10,padding:12}} style={{maxHeight:136}}>
                {attachments.map(file=><AttachmentThumbnail key={file.id} name={file.name} mime={file.mime} source={file.drawingData?{uri:file.drawingData}:{uri:file.uri}} onOpen={file.drawingData&&ordinaryChat?()=>{setDrawingEditor(true);}:undefined} disabled={!ordinaryChat||!!pending} onRemove={()=>{
                  const current=scope;
                  setDraftAttachments(previous=>({...previous,[current]:(previous[current]??[]).filter(item=>item.id!==file.id)}));
                  void NativeModules.BobFiles.removeAttachment(file.id).catch(()=>{});
                }}/>) }
              </ScrollView></ScrollView>}
              <SpeechRecoveryControl maxHeight={audioComposer?voiceGeometry.recoveryMax:180}/>
              <VoiceChatPanel state={voiceChat.state} session={voiceChat.session} maxHeight={voiceGeometry.voiceMax} identity={resolvedChatIdentity} scope={scope}/>
              <DictationLiveBar state={dictationState}/>
              <View pointerEvents={voiceChat.state.open?'none':'auto'} style={voiceChat.state.open?{height:0,overflow:'hidden',opacity:0}:undefined}>
              {(()=>{
                const chatIdentity=resolvedChatIdentity;
                const chatAgentName=typeof chatIdentity?.agentName==='string'&&chatIdentity.agentName.trim()?chatIdentity.agentName.trim():'Bob';
                const activeSend=hasDraft&&sendReady&&ordinaryChat&&composerReady&&!pending;
                const showPrimaryAction=showStop||hasDraft;
                const compactComposer=keyboardInset<=0&&!hasDraft;
                const showVoiceChat=voiceChat.state.open||!compactComposer||!showStop;
                const showDictate=true;
                const trailingCount=(showDictate?1:0)+(showVoiceChat?1:0)+(showPrimaryAction?1:0);
                return <DraftInput key="draft-editor" scope={scope} placeholder={`Ask ${chatAgentName}`} active={active&&screen==='Chat'} animateLayout={!nativeKeyboardLayout} editable={active&&composerReady&&ordinaryChat} onExpandedChange={setDraftExpanded} onFocusChange={setDraftFocused} value={draft} onChangeText={setDraft} compact={compactComposer} keepExpanded={hasDraft} compactGap={0} trailingWidth={trailingCount*48}
                  maxHeight={boundedComposer?voiceGeometry.draftMax:Math.max(48,Math.min(156,windowSize.height-keyboardInset-insets.top-insets.bottom-48-48-40-(attachments.length?136:0)))}
                  leading={<TouchTarget testID="composer-plus-button" accessibilityRole="button" accessibilityLabel="Chat actions" accessibilityState={{disabled:!composerReady||!ordinaryChat}} disabled={!composerReady||!ordinaryChat} onPress={()=>{if(!canWriteConversation())return;setActions(true);}} style={[styles.composerPlus,{opacity:!composerReady||!ordinaryChat?0.4:1}]}><Plus size={22} color={chatPalette.ink}/></TouchTarget>}
                  trailing={<>{showDictate&&<VoiceInputButton disabled={!composerReady||!ordinaryChat||!!pending} active={voiceActive} scope={voiceScope} onTranscript={acceptTranscript} onBegin={()=>voiceChat.session.cancel(true)} onExternalChange={setDictationExternal} onStateChange={setDictationState}/>}{showVoiceChat&&<VoiceChatButton state={voiceChat.state} session={voiceChat.session} disabled={!voiceOwnerActive||!foreground||!sendReady||!!pending}/>}{showPrimaryAction&&<IconButton icon={showStop?Square:ArrowUp} label={showStop?'Stop Bob':'Send message'} primary accentFill={showStop?chatPalette.chipSurface:activeSend?chatPalette.sendBackground:chatPalette.chipSurface} accentInk={showStop?chatPalette.ink:activeSend?chatPalette.sendInk:chatPalette.muted} disabled={!composerReady||!ordinaryChat||(!showStop&&(!sendReady||!hasDraft||!!pending))} onPress={()=>run(()=>showStop?stop(false):submit('steer'))}/>}</>}
                />;
              })()}
              </View>
            </KeyboardCapsule>

            </View>
          </KeyboardComposer>
      </KeyboardLayout>
      {backend&&chat&&ordinaryChat&&<BtwSheet key={'btw:'+scope} visible={btwOpen&&btwIntent?.scope===scope&&screen==='Chat'} active={active} conversationId={chat} initial={btwIntent?.scope===scope?btwIntent:undefined} request={(path,method,body)=>request(path,method,body,backend)} onClose={()=>setBtwOpen(false)}/>}
      <MessageActionSheet target={active&&screen==='Chat'?messageActionTarget:undefined} onClose={()=>setMessageActionTarget(undefined)} onBtw={text=>{if(!canWriteConversation())return;setBtwIntent({scope,id:uuid(),text});setBtwOpen(true);}}/>
      <DrawingEditor visible={active&&drawingEditor&&screen==='Chat'} onCancel={()=>setDrawingEditor(false)} onAdd={addDrawing}/>
      {skillPickerVisible&&<SkillPicker key={scope} scope={scope} query={slashQuery!}
        loadLibrary={()=>request('library','GET',undefined,backend)}
        bottom={Math.max(0,keyboardInset-insets.bottom)+composerHeight+6}
        maxHeight={skillPopupHeight}
        onDismiss={()=>setSlashDismissed(true)}
        onSelect={entry=>{setDraft(pickerRequest(entry));setSlashDismissed(true);}}
      />}
      {<AgentsScreen topInset={Platform.OS==='android'?insets.top:0} updateIndicator={updateIndicator} scopeKey={backend?.backendId} menu={screen==='Agents'?sectionMenu:undefined} agy={backend?{scope:backend.backendId+'\0'+backend.endpoint,request:signal=>requestBackend('agy-usage','GET',undefined,backend,signal)}:undefined} codex={backend?{scope:backend.backendId+'\0'+backend.endpoint,request:signal=>requestBackend('codex-limits','GET',undefined,backend,signal)}:undefined} messageSearch={backend?{backendId:backend.backendId,scope:backend.backendId+'\0'+backend.endpoint,requestHistory:(path,signal)=>requestBackend(path,'GET',undefined,backend,signal)}:undefined} key={'agents:'+String(backend?.backendId)} visible={active&&screen==='Agents'&&!!backend} bottomInset={Math.max(0,keyboardInset-insets.bottom)} workstation={backend?workstationLabel(backend,backends):undefined} sessions={agentSessions} currentSessionId={chat} hasUnreadReply={replySeen.hasUnreadReply} selected={agentTarget} onSelect={(parentId,id)=>{const session=agentSessions.find(item=>item.conversationId===parentId),agent=session?.agents.find(item=>item.conversationId===id);if(session&&agent){Keyboard.dismiss();setAgentTarget({parentId,agent,title:session.title});setChild(id);}}} onOpenSession={id=>{Keyboard.dismiss();const targetSession=agentSessions.find(item=>item.conversationId===id);replySeen.markSeen(id,targetSession?.presentation?.replyUpdatedAt);setChat(id);showChat();}} onBack={()=>{setChild(undefined);setAgentTarget(undefined);}} history={agentHistory} onHistoryChange={setAgentHistory} onNew={()=>run(newChat)} newBusy={!!backend&&creatingIds.has(backend.backendId)} filter={sessionFilter} onFilterChange={setSessionFilter} onSessionAction={async(id,action,title)=>{await sessionAction(id,action,title);agentOverview.retry();}} agentProfiles={backend?{scopeKey:backend.backendId+'\0'+backend.endpoint+(backend.deviceId?'\0'+backend.deviceId:''),cacheScope:{backendId:backend.backendId,endpoint:backend.endpoint,pairedIdentity:backend.deviceId},request:(path,method,body)=>requestBackend(path,method,body,backend),onStart:(id,receipt)=>{shell.registerNewSession(backend,id,receipt);setChat(id);showChat();},onNewBob:()=>run(newChat)}:undefined} onSchedules={()=>{Keyboard.dismiss();run(()=>openSection('Schedules'));}} onOpenPalette={openPalette} status={childStatus} loading={agentOverview.loading} hydrating={agentOverview.hydrating} error={agentOverview.error} onRetry={agentOverview.retry} hasMore={!!agentOverview.next} onLoadMore={agentOverview.loadMore}>{clearance=>displayedChild&&transcript(childView,true,clearance)}</AgentsScreen>}
      <ChatNavigationOverlay selected={navigationSelected} open={active&&navigationOpen} onClose={()=>setNavigationOpen(false)} onSelect={navigate} onOpenPalette={()=>openPalette('')} activeAgentCount={activeAgents.length} readOnly={!!chat&&!ordinaryChat}/>
      <CommandPalette open={active&&paletteOpen} initialQuery={paletteQuery} context={{hasBackend:!!backend,hasChat:!!chat,readOnly,ordinaryChat,terminalSupported,terminalDisabledReason,skillsAllowed,currentScreen:screen==='Tools'?(toolsPage==='connections'?'MCP':toolsPage==='skills'?'Skills':'Tools'):screen}} onClose={()=>setPaletteOpen(false)} onSelect={selectPaletteAction}/>
      <MessageSearchSheet open={messageSearchOpen} scope={scope} conversationTitle={listedChat?.meta?.title} entries={parentDisplay.entries} hasOlder={!!parentHistory.page?.next} loadingOlder={parentHistory.loading} historyError={parentHistory.error} onLoadOlder={()=>run(parentHistory.load)} onJump={match=>{showChat();parentFollow.jumpTo(()=>resolveMessageSearchMatchIndex(parentDisplayEntriesRef.current,match));}} onClose={()=>setMessageSearchScope(undefined)}/>
      <WorkQueueSheet open={workQueueOpen} workstation={backend?workstationLabel(backend,backends):undefined} conversationTitle={listedChat?.meta?.title} snapshot={workSnapshot} contextUsage={contextUsage} ordinaryChat={ordinaryChat} deliveryChecks={deliveryChecks} onCheckDelivery={item=>{void checkDeliveryFromQueue(item);}} onRetryOutgoing={retryOutgoingFromQueue} onStop={tree=>run(()=>stop(tree))} onInspectHelper={ordinaryChat?inspectHelperFromQueue:undefined} onClose={()=>setWorkQueueScope(undefined)} followUpAccess={backend?.deviceId&&chat&&scope&&!listedChat?.meta?.trashed&&!listedChat?.owner?{
        scope:JSON.stringify([scope,backend.endpoint,backend.deviceId]),backendId:backend.backendId,conversationId:chat,
        request:(method,id)=>requestBackend(`chats/${chat}/follow-up-queue${id?`/${id}`:''}`,method,undefined,backend,undefined,backend.deviceId),
        onCancelled:id=>{const item=outbox.items.find(item=>item.scope===scope&&item.id===id&&item.message.mode==='followUp');if(item)void (async()=>{await outbox.remove(id);await backgroundOutbox?.remove(id);})().catch(()=>{});},
      }:undefined}/>
      <TerminalScreen key={'terminal:'+scope} visible={active&&screen==='Terminal'} bottomInset={Math.max(0,keyboardInset-insets.bottom)} target={backend&&chat?{backendId:backend.backendId,conversationId:chat,title:listedChat?.meta?.title??'Current conversation'}:undefined} workstation={backend?workstationLabel(backend,backends):undefined} allowed={ordinaryChat&&!listedChat?.meta?.trashed&&!listedChat?.owner} onBack={backSection} request={(path,method,body,signal)=>request(path,method,body,backend,signal)}/>
      {composerRecoveryVisible&&<ComposerStatusRecovery notices={composerNotices} top={insets.top} bottom={Math.max(0,keyboardInset-insets.bottom)} onClose={()=>{if(composerRecoveryOwner.current===composerRecovery)closeComposerRecovery();}} retry={draftError?{label:draftError==='load'?'Retry loading draft':'Retry saving draft',onPress:()=>{
        if(!recoveryVisible.current||composerRecoveryOwner.current!==composerRecovery||composerRecovery?.visit!==draftVisit.current||!isVisible())return;
        retryComposerDraft();
      }}:undefined}/>}
      {backend&&<SchedulesScreen key={'schedules:'+backend.backendId} visible={active&&screen==='Schedules'} conversationId={chat} onBack={backSection} request={(path,method,body,signal)=>request(path,method,body,backend,signal)} onCompose={text=>{setDraft(previous=>previous.trim()?`${previous}\n\n${text}`:text);showChat();}} onOpenChat={id=>{setChat(id);showChat();}}/>}
      {backend&&<ConnectorsScreen key={'connectors:'+backend.backendId} visible={active&&screen==='Connectors'} request={(path,method,body,signal)=>request(path,method,body,backend,signal)} phoneTools={phoneTools} location={phoneLocation} readOnly={readOnly} onOpenPhoneSettings={()=>run(()=>openSection('Phone & location'))} onBack={backSection} onOpenMenu={()=>{Keyboard.dismiss();setActions(false);setNavigationOpen(true);}}/>}
      {screen!=='Terminal'&&screen!=='Schedules'&&screen!=='Connectors'&&screen!=='Chat'&&screen!=='Notes'&&screen!=='Workstations'&&screen!=='Agents'&&(
        <MenuTheme><MotionSurface transitionKey={screen} testID="section-overlay" style={[StyleSheet.absoluteFill,{backgroundColor:menuColors.background,zIndex:25,bottom:Math.max(0,keyboardInset-insets.bottom)}]}>
          <SectionViewport>
          <SectionHeading title={screen==='Storage & cache'?'Caching':screen}/>
          <SectionBody fadeTop={!['Voice','Phone & location','Connection','App & updates'].includes(screen)} footer={<SectionActions overlay onBack={backSection}>{skillsVisible&&<><RoundAction label="Refresh library" icon={RefreshCw} disabled={sectionLoading} onPress={()=>run(()=>openSection('Skills',false,true))}/>{skillEditing&&<SectionAction text="Save" label="Save skill" primary disabled={libraryOps.blocked||sectionLoading} onPress={()=>run(async()=>{await saveLibrarySkill();})}/>}</>}</SectionActions>}>{clearance=>
          <ScrollView ref={sectionScroll} testID="section-body" style={{flex:1}} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={[menuStyles.messages,{paddingTop:16,paddingHorizontal:16,paddingBottom:clearance+24,gap:16}]}>

          {sectionLoading&&screen!=='Tools'?<View testID="section-loading-overlay" style={{minHeight:160,alignItems:'center',justifyContent:'center',gap:12}}><ActivityIndicator color={menuColors.accent}/><Text typography="ui" style={menuStyles.caption}>Loading {screen.toLowerCase()}…</Text></View>:<>
          {!!sectionError&&screen!=='Tools'&&<View style={{gap:8}}><Text typography="ui" style={menuStyles.caption}>{sectionError}</Text><Button menu label="Retry loading" onPress={()=>run(()=>openSection(screen,false,true))}/></View>}
          {screen === 'Tools' && backend && <ToolsScreen
            page={toolsPage}
            onPageChange={page=>{Keyboard.dismiss();skillEditorEpoch.current++;setToolsPage(page);if(page!=='skills'){sectionRequest.current++;setSectionLoading(false);setSectionError('');}}}
            presentation={toolsPresentation}
            backendId={backend.backendId}
            workstationName={workstationLabel(backend,backends)}
            conversationId={chat}
            conversationTitle={chat?(chats.find(item=>item.id===chat)?.meta?.title??`Conversation ${chat}`):undefined}
            scopeKey={JSON.stringify([backend.backendId,backend.endpoint,chat??null,shell.connectionRevisions[backend.backendId]??0])}
            active={active}
            readOnly={!!chat&&!ordinaryChat}
            request={(path,method,body,signal)=>request(path,method,body,backend,signal)}
            onOpenSkills={()=>run(()=>openSection('Skills'))}
            onAskBob={chat&&ordinaryChat?()=>{
              if(!canWriteConversation(scope))return;
              const prompt='Help me add a Bob tool or integration. Use the bob-tool-extension-development skill if available. Check existing tools and MCP options first, and explain the access needed before installation.';
              setDraft(previous=>previous?`${previous}\n\n${prompt}`:prompt);showChat();
            }:undefined}
          />}
          {screen==='Tools'&&<View testID="tools-skills" style={!skillsVisible?{display:'none'}:undefined}>
            {skillsVisible&&sectionLoading&&<Text typography="ui" style={menuStyles.caption}>Loading skills…</Text>}
            {skillsVisible&&!!sectionError&&<View style={{gap:8}}><Text typography="ui" style={menuStyles.caption}>{sectionError}</Text><Button menu label="Retry loading" onPress={()=>run(()=>openSection('Skills',false,true))}/></View>}
            {skillsVisible&&!!libraryOps.message&&<Text typography="ui" accessibilityLiveRegion="polite" style={menuStyles.caption}>{libraryOps.message}</Text>}
            {skillsAllowed&&!sectionError&&!!library&&<>
              <View testID="skill-library-list" style={skillEditing?{display:'none'}:undefined}><SkillLibraryList skills={library?.skills??{}} selected={skillName} onSelect={(name,value)=>{skillEditorEpoch.current++;libraryDrafts.editSkill(name,{...value,description:value.description??''});}} onNew={()=>{skillEditorEpoch.current++;libraryDrafts.newSkill();}}/></View>
              {!skillEditing&&(skillName||skillText)&&<Button menu label="Continue editing skill" onPress={()=>setSkillEditing(true)}/>}
              {skillEditing&&<View style={menuStyles.editorForm}>
              <Text typography="ui" accessibilityRole="header" style={menuStyles.fieldLabel}>{skillName?'Edit skill':'New skill'}</Text>
              <Text typography="ui" style={menuStyles.caption}>Reusable instructions for Bob. Changes apply after saving.</Text>
              <View style={menuStyles.field}>
                <Text typography="ui" style={menuStyles.fieldLabel}>Name</Text>
                <TextInput
                  typography="ui"
                  style={menuStyles.input}
                  accessibilityLabel="Skill name"
                  value={skillName}
                  onChangeText={value=>{skillEditorEpoch.current++;setSkillName(value);}}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="skill-name"
                  placeholderTextColor={menuColors.muted}
                />
              </View>
              <View style={menuStyles.field}>
                <Text typography="ui" style={menuStyles.fieldLabel}>Description</Text>
                <TextInput
                  typography="ui"
                  accessibilityLabel="Skill description"
                  style={[menuStyles.input,menuStyles.multilineInput]}
                  textAlignVertical="top"
                  multiline
                  value={skillDescription}
                  onChangeText={value=>{skillEditorEpoch.current++;setSkillDescription(value);}}
                  placeholder="Short summary of when Bob should use this skill"
                  placeholderTextColor={menuColors.muted}
                />
              </View>
              <SettingsCard>
                <SettingsRow
                  title="Enabled"
                  value={skillEnabled?'Available to Bob in chats':'Disabled · hidden from Bob'}
                  label={skillEnabled?'Skill enabled':'Skill disabled'}
                  icon={BookOpen}
                  checked={skillEnabled}
                  onPress={()=>{skillEditorEpoch.current++;setSkillEnabled(!skillEnabled);}}
                />
              </SettingsCard>
              <View style={menuStyles.field}>
                <Text typography="ui" style={menuStyles.fieldLabel}>Instructions (Markdown)</Text>
                <TextInput
                  typography="ui"
                  style={[menuStyles.input,menuStyles.editorInput]}
                  accessibilityLabel="Skill Markdown"
                  textAlignVertical="top"
                  value={skillText}
                  onChangeText={value=>{skillEditorEpoch.current++;setSkillText(value);}}
                  multiline
                  placeholder="Write reusable instructions in Markdown…"
                  placeholderTextColor={menuColors.muted}
                />
              </View>
              <View style={menuStyles.editorActions}>
                <Button menu label="Import Markdown skill (review before saving)" onPress={() => {const editor=skillEditorEpoch.current;run(async()=>{const markdown=await NativeModules.BobFiles.importMarkdown();if(isVisible()&&skillEditorEpoch.current===editor)setSkillText(markdown);});}} />
                <Button menu label="Archive selected skill" disabled={!skillName||libraryOps.blocked||sectionLoading||libraryDrafts.skillBase?.name!==skillName} onPress={() => {const editor=skillEditorEpoch.current,name=skillName,base=libraryDrafts.skillBase;if(!base||libraryOps.blocked)return;Alert.alert('Archive this skill?', 'It will no longer appear in the active skill library. Your editor text will be retained. Bob can restore archived skills later.', [{text:'Cancel',style:'cancel'},{text:'Archive skill',style:'destructive',onPress:()=>{if(isVisible()&&skillEditorEpoch.current===editor)run(()=>changeLibrary({field:'skill',name,expected:base.value,value:null},()=>{if(skillEditorEpoch.current===editor)libraryDrafts.acknowledgeArchive(name);}));}}]);}} />
              </View>
              </View>}
            </>}
          </View>}
          {screen === 'Settings' && <>
            {readOnly&&<Text typography="ui" style={menuStyles.caption}>{readOnlyMessage}</Text>}
            <SettingsHome readOnly={readOnly} onOpen={name=>run(()=>openSection(name))}/>
          </>}
          {screen === 'Appearance' && <>
<AppearanceSettings/>
          </>}
          {screen === 'Notifications' && <>
<SettingsGroup title="Notifications">
                <SettingsRow title="Reply notifications" label={notifyEnabled?'Last reply notifications: on':'Last reply notifications: off'} checked={notifyEnabled} icon={Bell} onPress={()=>run(async()=>{
                  if(!notifyEnabled&&Number(Platform.Version)>=33){const permission=await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);if(permission!==PermissionsAndroid.RESULTS.GRANTED)throw Error('Notification permission was not granted');}
                  const enabled=!notifyEnabled;NativeModules.BobNotifications.setReplyNotifications?.(enabled);await AsyncStorage.setItem('notification-opt-in',String(enabled));setNotifyEnabled(enabled);
                })}/>
                <SettingsRow title="Notification settings" label="Android notification settings" icon={Bell} onPress={()=>run(()=>NativeModules.BobNotifications.openSettings())}/>
                <Disclosure menu label="About notifications"><Text typography="ui" style={menuStyles.caption}>Replies, questions and schedule alerts, plus updates, identify the workstation and session without message previews or Reply actions. Set a short local alias in Workstations. Tap a session alert to open that conversation; older workstations may provide only a workstation-level alert. Existing reply input and delivery feedback stay separate until resolved. Android schedules background checks and may delay delivery; push delivery can also be delayed, and force-stop pauses both. Automatic location has its own visible service notification. Keep connected has a separate opt-in service notification.</Text></Disclosure>
              </SettingsGroup>
          </>}
          {screen === 'Voice' && <>
              <VoiceModelsCard/>
              <SettingsCard>
                <SettingsRow title="Voice & speed" value="Android text-to-speech settings" label="Android text-to-speech settings" icon={Volume2} onPress={()=>run(openSpeechSettings)}/>
                <Disclosure row label="Recognition & Voice Chat"><Text typography="ui" style={menuStyles.caption}>{SPEECH_CAPTURE_HELP}</Text><Text typography="ui" style={menuStyles.caption}>The microphone ring means listening; the speaker means reply playback. Stop (square) ends capture or reading; Exit (cross) closes Voice Chat. For languages, installed provider names and network approval, open Speech options (sliders). Choices are shared with dictation and remembered on this phone.</Text></Disclosure>
                <Disclosure row label="About read aloud"><Text typography="ui" style={menuStyles.caption}>The speaker beside a reply sends its text to your Android speech engine and an installed offline-capable voice. Reading stops when you leave Chat or background Bob. Voice Chat (headphones beside Send) reads its own completed replies; the separate microphone only edits your draft. No audio export.</Text></Disclosure>
              </SettingsCard>
          </>}
          {screen === 'Phone & location' && <>
{!readOnly&&<PhoneToolsSettings state={phoneTools}/>}
              {!readOnly&&<SettingsGroup title="Location">
                <SettingsRow title="Automatic location" value={phoneLocation.enabled?'On · fixes on request':'Off'} label={phoneLocation.busy?'Updating location…':phoneLocation.enabled?'Disable automatic location':'Enable automatic location'} checked={phoneLocation.enabled} loading={phoneLocation.busy} icon={MapPin} disabled={!backend||!phoneLocation.supported||phoneLocation.busy} onPress={()=>run(phoneLocation.toggle)}/>
                {!!phoneLocation.error&&<Text typography="ui" accessibilityLiveRegion="polite" style={menuStyles.caption}>{phoneLocation.error}</Text>}
                <Text typography="ui" style={[menuStyles.caption,{paddingBottom:12}]}>Fresh fixes for location questions, not continuous tracking. Coordinates go to your backend and model and stay in chat history.</Text>
                {!phoneLocation.supported&&<Text typography="ui" style={[menuStyles.caption,{paddingBottom:12}]}>Automatic location requires the updated Android app.</Text>}
                <Disclosure row label="Location privacy & permissions">
                  <Text typography="ui" style={menuStyles.caption}>Background or locked-phone fixes need the visible Android service. Allow precise location and unrestricted battery use for better availability. Reopen Bob if Android stops the service.</Text>
                  <SettingsRow title="Location permissions" label="Android location settings" icon={MapPin} onPress={()=>run(async()=>{await NativeModules.BobLocation?.openSettings('location');})}/>
                  <SettingsRow title="App & battery" label="Android app and battery settings" icon={SlidersHorizontal} onPress={()=>run(async()=>{await NativeModules.BobLocation?.openSettings('app');})}/>
                </Disclosure>
              </SettingsGroup>}
          </>}
          {screen === 'Connection' && <>
<KeepConnectedSettings state={keepConnected} workstation={{name:backend?workstationLabel(backend,backends):undefined,health:workstationHealth({selected:!!backend,hasChat:!!chat,status:backend?status:'Not paired',outboxError,keepConnected,networkErrors:shell.runtime.networkErrors})}}/>
          </>}
          {screen === 'Storage & cache' && <CacheSettings active={active}/>}
          {screen === 'App & updates' && <>
<SettingsCard>
                <SettingsRow title="Build & install" value="App and backend updates" icon={Download} disabled={!backend} onPress={()=>onUpdates?.()}/>
                <SettingsRow title="Copy app diagnostics" separator value="Copy a report to share in chat" icon={Stethoscope} onPress={()=>run(async()=>{await copyAppDiagnostics();Alert.alert('Diagnostics copied','Paste the report into this chat. It includes startup phase timings and the installed build. Paste it here after reproducing the blank chat. No chat text, credentials, URLs or location are included.');})}/>
                <Disclosure row label="About diagnostics"><Text typography="ui" style={menuStyles.caption}>For a blank startup: close and reopen Bob once, wait for chat, then copy and paste the report here.</Text><Text typography="ui" style={menuStyles.caption}>Includes the installed build and startup timings for the last three JS runs, with unfinished/error waits and foreground/background markers. Timings are relative monotonic milliseconds, not Android cold-launch measurements. Existing crash/workload metadata stays local.</Text><Text typography="ui" style={menuStyles.caption}>No chat content, identifiers, credentials, URLs, location or raw errors.</Text></Disclosure>
              </SettingsCard>
          </>}
          </>}
          </ScrollView>
          }</SectionBody>
          </SectionViewport>
        </MotionSurface></MenuTheme>
      )}
      {!plusHosted&&plusOpen&&plusOverlay}
      {active&&attachmentPicker&&attachmentPicker.scope===scope&&<AttachmentPicker key={attachmentPicker.scope} scopeKey={attachmentPicker.scope} initialTab={attachmentPicker.tab} limit={attachmentPicker.limit} onClose={()=>setAttachmentPicker(undefined)} onAdd={files=>{
        const current=attachmentPicker.scope;
        setDraftAttachments(previous=>({...previous,[current]:[...(previous[current]??[]),...files]}));setAttachmentPicker(undefined);
      }}/>}
            <ModelPicker
              loading={modelLoading}
              loadError={modelLoadError}
              onRetry={()=>{void retryModelPickerLoad();}}
              title={modelPickerTarget&&modelPickerTarget.runtime!=='pi'?`${compactRuntimeLabel(modelPickerTarget.runtime)} model`:'Model & thinking'}
              showFavorites={!modelPickerTarget||modelPickerTarget.runtime==='pi'}
              emptyMessage={modelPickerTarget&&modelPickerTarget.runtime!=='pi'?`No models reported by ${compactRuntimeLabel(modelPickerTarget.runtime)}.`:'Connect a provider in Settings to choose a model.'}
              visible={active&&ordinaryChat&&!!modelPickerTarget}
              models={models}
              current={modelChoice}
              onClose={()=>{
                const shouldReturn=modelPickerTarget?.returnToOptions;
                modelRequest.current++;
                setModelPickerTarget(undefined);
                setModelLoadError('');
                if(shouldReturn&&backend&&chat&&scope){
                  setRuntimePickerTarget({backend,chat,scope});
                }
              }}
              onApply={applyModelChoice}
            />
            {(()=>{
              const chatIdentity=resolvedChatIdentity;
              const optionsAgentName=typeof chatIdentity?.agentName==='string'&&chatIdentity.agentName.trim()?chatIdentity.agentName.trim():'Bob';
              const optionsSubtitle=[backend?workstationLabel(backend,backends):undefined,listedChat?.meta?.title?.trim()].filter(Boolean).join(' · ')||undefined;
              const externalRuntime:ExternalRuntimeId|undefined=activeRuntime!=='pi'?activeRuntime:undefined;
              const externalCatalog=externalRuntime&&backend?externalCatalogs[externalCatalogKey(backend,externalRuntime)]:undefined;
              const externalChoice=externalRuntime?effectiveRuntimeModels[externalRuntime]:undefined;
              const piModel=modelChoice.model??conversationProfile.model;
              const piThinking=modelChoice.thinkingLevel??conversationProfile.thinkingLevel;
              const piMatched=piModel?models.find(m=>m.provider===piModel.provider&&m.modelId===piModel.modelId):undefined;
              const piThinkingLabels:Record<string,string>={off:'Off',minimal:'Minimal',low:'Low',medium:'Medium',high:'High',xhigh:'Extra high',max:'Maximum'};
              let optionsModelLabel:string|undefined;
              let optionsThinkingOptions:RuntimeThinkingOption[]|undefined;
              let optionsThinkingValue:string|undefined;
              let optionsThinkingLabel:string|undefined;
              if(activeRuntime==='pi'){
                optionsModelLabel=piMatched?.name??piModel?.modelId??'Not selected';
                const piLevels:string[]=piMatched?.thinkingLevels??[];
                if(piLevels.length){
                  optionsThinkingOptions=piLevels.map((v:string)=>({value:v,label:piThinkingLabels[v]??v}));
                  optionsThinkingValue=piThinking&&piLevels.includes(piThinking)?piThinking:piLevels[0];
                  optionsThinkingLabel=(optionsThinkingValue?piThinkingLabels[optionsThinkingValue]:undefined)??optionsThinkingValue;
                }
              }else if(externalRuntime){
                const resolvedModelId=externalChoice?.modelId??externalCatalog?.defaultModelId;
                const matchedExternal=resolvedModelId?externalCatalog?.models.find(m=>m.id===resolvedModelId):undefined;
                optionsModelLabel=externalChoice?.modelId
                  ?(matchedExternal?.name??externalChoice.modelId)
                  :(matchedExternal?`CLI default (${matchedExternal.name})`:'CLI default');
                if(matchedExternal&&matchedExternal.thinkingLevels.length>0){
                  optionsThinkingOptions=matchedExternal.thinkingLevels;
                  optionsThinkingValue=externalChoice?.thinkingLevel??matchedExternal.defaultThinkingLevel;
                  optionsThinkingLabel=matchedExternal.thinkingLevels.find(t=>t.value===optionsThinkingValue)?.label??optionsThinkingValue;
                }
              }
              return <RuntimePicker
                loading={runtimeLoading}
                busy={busy}
                readOnly={!ordinaryChat}
                visible={active&&!!runtimePickerTarget}
                runtimes={runtimeOptions}
                current={activeRuntime}
                agentName={optionsAgentName}
                agentPhoto={chatIdentity?.photo}
                agentMascot={chatIdentity?.mascot}
                agentBob={chatIdentity?chatIdentity.builtin===true:!chat}
                subtitle={optionsSubtitle}
                modelLabel={optionsModelLabel}
                modelLoading={activeRuntime!=='pi'&&externalCatalogLoading}
                modelError={activeRuntime!=='pi'?externalCatalogError:''}
                onRetryModels={externalRuntime&&backend&&scope?()=>{void loadExternalCatalog(backend,externalRuntime,scope,true).catch(()=>{});}:undefined}
                onOpenModelPicker={ordinaryChat?()=>{run(()=>openModelPicker(true));}:undefined}
                thinkingLabel={optionsThinkingLabel}
                thinkingValue={optionsThinkingValue}
                thinkingOptions={optionsThinkingOptions}
                onSelectThinking={ordinaryChat?applyInlineThinking:undefined}
                workSummary={workSnapshot.pillLabel??workSnapshot.activityText}
                contextSummary={contextUsage&&contextUsage.badge!=='Not recorded'?contextUsage.headline:undefined}
                onOpenWorkQueue={scope?()=>{runtimeRequest.current++;setRuntimePickerTarget(undefined);setMessageSearchScope(undefined);setWorkQueueScope(scope);}:undefined}
                onCompactContext={ordinaryChat&&backend&&chat?async()=>{await request(`chats/${chat}/compact`,'POST',{},backend);}:undefined}
                onResetContext={ordinaryChat&&backend&&chat?async()=>{await request(`chats/${chat}/reset`,'POST',{},backend);}:undefined}
                onClose={()=>{runtimeRequest.current++;setRuntimePickerTarget(undefined);}}
                onApply={applyRuntimeChoice}
              />;
            })()}
      {active&&aliasTarget&&<WorkstationAliasEditor key={'alias:'+aliasTarget.backendId} workstation={aliasTarget} onClose={()=>setAliasTarget(undefined)} onSave={value=>saveWorkstationAlias(aliasTarget.backendId,value)}/>}
      {screen==='Workstations'&&(()=>{
        const activeHealth=backend?workstationHealth({selected:true,hasChat:!!chat,status,outboxError,keepConnected,networkErrors:shell.runtime.networkErrors}):undefined;
        return <SideDrawer onBack={backSection} key={screen+':'+(backend?.backendId??'')} embedded mode="workstations" workspaceLabel={backend?workstationLabel(backend,backends):undefined} visible onClose={()=>navigate('Agents')} disabled={!backend}
        workstationSummary={activeHealth&&activeHealth.tone==='warning'?<View testID="workstation-health-banner" style={{backgroundColor:menuColors.surface,borderRadius:12,borderWidth:StyleSheet.hairlineWidth,borderColor:menuColors.subtle,padding:12,gap:6,marginBottom:12}}><Text typography="ui" style={{fontSize:14,lineHeight:20,fontWeight:'600',color:menuColors.danger}}>{workstationLabel(backend!,backends)} · {activeHealth.badge}</Text><Text typography="ui" style={menuStyles.caption}>{activeHealth.summary}</Text>{!!activeHealth.nextStep&&<Text typography="ui" style={menuStyles.caption}>{activeHealth.nextStep}</Text>}</View>:undefined}
        onNew={()=>run(newChat)}
        onSettings={()=>run(()=>openSection('Settings'))}
        onSchedules={()=>{Keyboard.dismiss();run(()=>openSection('Schedules'));}}
        navigation={[]}
        workspaces={backends.map(b=>{
          const selected=b.backendId===backend?.backendId;
          const health=workstationHealth({selected,hasChat:!!chat,status,outboxError,keepConnected,networkErrors:shell.runtime.networkErrors});
          return {id:b.backendId,label:workstationLabel(b,backends),detail:health.rowDetail,onAlias:()=>setAliasTarget(b),selected,onPress:()=>{
            Keyboard.dismiss();
            if(b.backendId!==backend?.backendId)shell.selectBackend(b);
            else navigate('Agents');setDrawer(false);
          }};
        })}
        onSessionAction={sessionAction}
        conversations={[]}
        pairing={<>
          <Text typography="ui" style={menuStyles.caption}>Run bob connect on your computer, then scan the QR code or paste its invitation.</Text>
          <Button menu label="Scan pairing QR" onPress={()=>run(async()=>{setPairing(await NativeModules.BobPlatform.scanPairing());})}/>
          <Text typography="ui" style={menuStyles.fieldLabel}>Pairing invitation</Text>
          <TextInput typography="ui" style={[menuStyles.input,menuStyles.multilineInput]} multiline textAlignVertical="top" value={pairing} onChangeText={setPairing} accessibilityLabel="Pairing invitation" placeholder="Paste invitation" placeholderTextColor={menuColors.muted}/>
          <Button menu label="Pair this backend" onPress={()=>run(pair)}/>
        </>}
      />;
      })()}

      </View>
    </SafeAreaView>
  );
});
function BuildCardHost(props:Omit<React.ComponentProps<typeof BuildCard>,'keyboardInset'>){
  const keyboardInset=useKeyboardInset();
  return <BuildCard {...props} keyboardInset={keyboardInset}/>;
}
const WorkstationNotes=React.memo(function WorkstationNotes({backend,shell,active,onInsertIntoChatDraft}:{backend:Backend;shell:SessionShell;active:boolean;onInsertIntoChatDraft?:(text:string)=>boolean}){
  const styles=useThemedValue(stylesTheme),menuTheme=useMenuTheme();
  const visible=useRef(active);visible.current=active;
  const target=shell.current;
  const back=()=>{if(visible.current&&target){Keyboard.dismiss();shell.selectSession(target,'Agents');}};
  const insertIntoChat=onInsertIntoChatDraft?(text:string)=>(visible.current?onInsertIntoChatDraft(text):false):undefined;
  useBackNavigation(()=>{if(Keyboard.isVisible())return false;back();return true;},active);
  return <AppMotionProvider active={active}><SafeAreaView edges={Platform.OS==='android'?['left','right','bottom']:undefined} testID={`workspace-notes:${backend.backendId}`} pointerEvents={active?'auto':'none'} accessibilityElementsHidden={!active} importantForAccessibility={active?'auto':'no-hide-descendants'} style={[StyleSheet.absoluteFill,{opacity:active?1:0,zIndex:active?2:0}]}>
    <MenuTheme><View style={[styles.content,{backgroundColor:menuTheme.colors.background}]}><NotesScreen backendId={backend.backendId} request={(path,method,body)=>requestBackend(path,method,body,backend)} visible={active} topInset={0} onBack={back} onInsertIntoChatDraft={insertIntoChat}/></View></MenuTheme>
  </SafeAreaView></AppMotionProvider>;
},(a,b)=>!a.active&&!b.active&&a.backend===b.backend);
function RetainedSessionApp({shell}:{shell:SessionShell}){
  const {selection}=shell;
  useOverlayScope(JSON.stringify([selection.deck.active,shell.current?.backendId,shell.context?.screen]));
  const [menuReads]=useState(()=>new MenuReadCache());
  const [hotHistory]=useState(()=>createHotHistoryCache());
  const editorReported=useRef(false);
  const onEditorReady=useCallback(()=>{if(!editorReported.current){editorReported.current=true;recordAppEvent('startup.editor-ready');}},[]);
  const [noteDraftHandler,setNoteDraftHandler]=useState<{scope:string;backendId:string;insert:(text:string)=>boolean}>();
  const onNoteDraftReady=useCallback((handler?:{scope:string;backendId:string;insert:(text:string)=>boolean})=>setNoteDraftHandler(handler),[]);
  const backend=shell.backends.find(item=>item.backendId===shell.current?.backendId);
  const build=useBuildStatus(backend);
  const [updateSurface,setUpdateSurface]=useState<{scope:string;visible:boolean}>();
  const [management,setManagement]=useState<string>();
  const [updateIndicator,setUpdateIndicator]=useState<{scope:string;state:UpdateIndicatorState|undefined}>();
  const [updatePresentation,setUpdatePresentation]=useState<{scope:string;visible:boolean}>();
  const updateScope=backend?JSON.stringify([backend.backendId,backend.endpoint]):'';
  const updateIdentity=useRef({scope:updateScope});if(updateIdentity.current.scope!==updateScope)updateIdentity.current={scope:updateScope};
  const updateVisit=updateIdentity.current;
  useLayoutEffect(()=>setManagement(undefined),[updateScope]);
  const manage=management===updateScope;
  const updatesOpen=manage||(updatePresentation?.scope===updateScope&&updatePresentation.visible);
  const onUpdateVisibility=useCallback((visible:boolean)=>{
    setUpdatePresentation(previous=>{
      if(updateIdentity.current!==updateVisit)return previous;
      return previous?.scope===updateScope&&previous.visible===visible?previous:{scope:updateScope,visible};
    });
  },[updateScope,updateVisit]);
  const onUpdateIndicator=useCallback((state:UpdateIndicatorState|undefined)=>{
    if(updateIdentity.current===updateVisit)setUpdateIndicator({scope:updateScope,state});
  },[updateScope,updateVisit]);
  const chatUpdatesVisible=updateSurface?.scope===selection.deck.active&&updateSurface.visible;
  const openUpdates=useCallback(()=>{if(backend)setManagement(updateScope);},[backend,updateScope]);
  if(!shell.ready)return <StartupRecovery error={shell.startupError} onRetry={shell.retryStartup}/>;
  if(!shell.backends.length)return <SessionMain menuReads={menuReads} hotHistory={hotHistory} active command={0} destination="Chat" shell={shell}/>;
  return <View style={{flex:1}}>{selection.deck.targets.map(target=>{
    const key=sessionKey(target),active=key===selection.deck.active;
    // Keep identical native viewport geometry while hidden. Visibility belongs
    // to a non-animated host, never to a native-driver opacity animation.
    return <View key={key} testID={`session-host:${key}`} collapsable={false} pointerEvents={active?'auto':'none'} accessibilityElementsHidden={!active} importantForAccessibility={active?'auto':'no-hide-descendants'} style={[StyleSheet.absoluteFill,{opacity:active?1:0,zIndex:active?1:0}]}>
      <AppMotionProvider active={active}><SessionMain updateIndicator={active&&updateIndicator?.scope===updateScope?<BuildUpdateIndicator state={updateIndicator.state}/>:undefined} onEditorReady={onEditorReady} onNoteDraftReady={active?onNoteDraftReady:undefined} updatesOpen={updatesOpen} menuReads={menuReads} hotHistory={hotHistory} target={target} active={active} command={active?selection.revision:0} destination={selection.destination} shell={shell} onUpdates={active?openUpdates:undefined} onUpdatesVisible={setUpdateSurface}/></AppMotionProvider>
    </View>;
  })}{shell.backends.map(backend=>{
    const notesActive=shell.current?.backendId===backend.backendId&&shell.context?.screen==='Notes';
    const expectedScope=shell.current?.chat?`${shell.current.backendId}:${shell.current.chat}`:'';
    const canInsertNote=notesActive&&!!expectedScope&&shell.context?.scope===selection.deck.active&&shell.context?.ordinaryChat===true&&!shell.context?.child&&noteDraftHandler?.backendId===backend.backendId&&noteDraftHandler.scope===expectedScope;
    return <WorkstationNotes key={backend.backendId} backend={backend} shell={shell} active={notesActive} onInsertIntoChatDraft={canInsertNote?noteDraftHandler.insert:undefined}/>;
  })}
    {backend&&<BuildCardHost onIndicatorChange={onUpdateIndicator} onVisibilityChange={onUpdateVisibility} backend={backend} state={build.state} error={build.error} focus={manage} active={!!chatUpdatesVisible||manage} onDismiss={()=>setManagement(undefined)} onRefresh={build.refresh}/>}
  </View>;
}
/** Read independent startup state concurrently. ThemeProvider still owns the
 * first visible frame; a slow appearance read must not postpone saved-session
 * hydration by another complete storage round trip. Keep both under recovery. */
function AppRuntime(){
  const shell=useSessionShell();
  return <ThemeProvider><AppMotionProvider active><OverlayHost><RetainedSessionApp shell={shell}/></OverlayHost></AppMotionProvider></ThemeProvider>;
}
export default function App() {
  return (
    <DiagnosticBoundary><SafeAreaProvider><AppRuntime/></SafeAreaProvider></DiagnosticBoundary>
  );
}
const stylesTheme = themed(({colors,menuChrome,shadows})=>StyleSheet.create({
  welcome: {flexGrow:1,padding:24,gap:32,justifyContent:'space-between'},
  welcomeArt:{minHeight:240,flex:1,alignItems:'center',justifyContent:'center'},
  welcomeLogo:{width:'100%',maxWidth:400,aspectRatio:1},
  welcomeCopy:{gap:12,paddingBottom:12},
  welcomeTitle:{color:colors.foreground,fontSize:37,lineHeight:44,fontWeight:'600',letterSpacing:-1},
  welcomeSubtitle:{color:colors.muted,fontSize:15,lineHeight:24},
  welcomePrimary:{...menuButtonChrome({colors,shadows}).pill,...menuButtonChrome({colors,shadows}).primary,minHeight:54,alignItems:'center',justifyContent:'center',marginTop:16},
  welcomePrimaryText:{...menuButtonChrome({colors,shadows}).label,...menuButtonChrome({colors,shadows}).primaryLabel,fontSize:16},
  root:{flex:1,backgroundColor:colors.background},
  content:{flex:1,width:'100%',maxWidth:760,alignSelf:'center'},
  readingColumn:{width:'100%',maxWidth:760,alignSelf:'center',gap:10},
  title:{color:colors.foreground,fontSize:22,fontWeight:'600'},
  chatTitle:{color:colors.muted,fontSize:13,paddingHorizontal:24,paddingTop:18,paddingBottom:4},
  caption:{color:colors.muted,fontSize:13,lineHeight:21},
  fieldLabel:{color:colors.muted,fontSize:13,lineHeight:20,fontWeight:'600'},
  field:{gap:6},
  editorForm:{gap:16},
  editorActions:{gap:8,paddingTop:4},
  multilineInput:{minHeight:84,lineHeight:22,textAlignVertical:'top'},
  editorInput:{minHeight:320,lineHeight:24,textAlignVertical:'top'},
  memoryStatus:{color:colors.muted,fontSize:13,lineHeight:21,paddingVertical:2},
  status:{color:colors.muted,paddingHorizontal:24,paddingVertical:8,fontSize:13,lineHeight:21},
  button:{...menuChrome.control,minHeight:48,height:'auto',paddingHorizontal:16,paddingVertical:12,marginVertical:4},
  menuButtonText:{...menuButtonChrome({colors,shadows}).label},
  menuButton:{...menuButtonChrome({colors,shadows}).pill},
  buttonText:{color:colors.foreground,fontSize:14,textAlign:'center',flexShrink:1},
  messages:{paddingHorizontal:15,paddingTop:16,paddingBottom:80,gap:CHAT_CONTENT_GAP},
  kind:{color:colors.muted,fontSize:11,marginBottom:8},
  message:{color:colors.body,fontSize:16,lineHeight:22,letterSpacing:-0.2},
  empty:{padding:30,flex:1,justifyContent:'center',gap:20},
  hero:{fontSize:29,color:colors.foreground,fontWeight:'500'},
  composer:{paddingHorizontal:12,paddingTop:8,paddingBottom:12,backgroundColor:'transparent'},
  composerCompact:{paddingHorizontal:12,paddingBottom:12},
  composerHeading:{flexDirection:'row',alignItems:'center',gap:8,paddingRight:4},
  composerHeadingActive:{paddingBottom:6},
  composerHeadingEmpty:{height:0,minHeight:0,paddingBottom:0},
  composerRow:{flexDirection:'row',alignItems:'flex-end'},
  composerPlus:{width:48,height:48,minWidth:48,minHeight:48,borderRadius:24,backgroundColor:'transparent',alignItems:'center',justifyContent:'center',flexShrink:0},
  composerCapsule:{...shadows.floating,position:'relative',flex:1,minWidth:0,padding:8,borderRadius:26,borderWidth:1,borderColor:colors.border,backgroundColor:colors.composer,gap:4},
  composerCapsuleCompact:{padding:0,gap:0},
  input:{...menuChrome.input,color:colors.foreground,fontSize:15,padding:14,minHeight:50,borderRadius:14,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface},
  row:{flexDirection:'row',gap:8,flexWrap:'wrap'},
  overlay:{flex:1,backgroundColor:'#00000088',padding:18,justifyContent:'center'},
  sheet:{height:'80%',width:'100%',maxWidth:760,alignSelf:'center',backgroundColor:colors.background,borderWidth:1,borderColor:colors.border,borderRadius:menuRadii.card,padding:20},
  actionOverlay:{flex:1,justifyContent:'flex-end',backgroundColor:'#00000088'},
  actionSheet:{...shadows.popup,maxHeight:'75%',backgroundColor:colors.background,borderTopLeftRadius:menuRadii.card,borderTopRightRadius:menuRadii.card,padding:20,gap:16},
}));
