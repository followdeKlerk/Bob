import React,{useEffect,useState} from 'react';
import {Alert,Animated,Modal,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {Check,ChevronDown,ChevronRight,ChevronUp} from 'lucide-react-native';
import {MenuTheme,withMenuTheme} from '../menu-theme';
import {menuRadii,themed,useTheme,useThemedValue} from '../theme';
import {AgentAvatar} from './agent-avatar';
import type {AgentMascot} from '../agent-mascot';
import {Text} from './app-text';
import {useModalTransition} from './modal-transition';
import {useOverlayHost} from './overlay-host';
import {SectionAction,SectionActions,SectionHeading} from './section-ui';


const AnimatedSafeAreaView=Animated.createAnimatedComponent(SafeAreaView);

export type ChatRuntimeId='pi'|'omp'|'agy';
export type ExternalRuntimeId='omp'|'agy';

export type ExternalRuntimeModelChoice={
 modelId?:string;
 thinkingLevel?:string;
};

export type RuntimeThinkingOption={
 value:string;
 label:string;
};

export type RuntimeModelOption={
 id:string;
 name:string;
 description?:string;
 thinkingLevels:RuntimeThinkingOption[];
 defaultThinkingLevel?:string;
};

export type RuntimeModelCatalog={
 runtime:ExternalRuntimeId;
 defaultModelId?:string;
 defaultThinkingLevel?:string;
 modelConfigId?:string;
 thinkingConfigId?:string;
 models:RuntimeModelOption[];
};

export type ChatRuntimeOption={
 id:ChatRuntimeId;
 name:string;
 shortLabel:string;
 description:string;
 usesModelPicker:boolean;
 available:boolean;
};

export const DEFAULT_CHAT_RUNTIMES:ChatRuntimeOption[]=[
 {
  id:'pi',
  name:'Pi Durable',
  shortLabel:'Pi',
  description:'Built-in Bob runtime with model picker, tools, and durable tasks.',
  usesModelPicker:true,
  available:true,
 },
 {
  id:'omp',
  name:'Oh My Pi',
  shortLabel:'OMP',
  description:'Direct OMP CLI over ACP with per-chat model and thinking options.',
  usesModelPicker:true,
  available:true,
 },
 {
  id:'agy',
  name:'AGY',
  shortLabel:'AGY',
  description:'Direct Antigravity CLI over ACP with per-chat model and thinking options.',
  usesModelPicker:true,
  available:true,
 },
];

export function compactRuntimeLabel(runtime?:ChatRuntimeId):string{
 if(runtime==='omp')return 'OMP';
 if(runtime==='agy')return 'AGY';
 return 'Pi';
}

export type RuntimePickerProps={
 visible:boolean;
 runtimes:ChatRuntimeOption[];
 current:ChatRuntimeId;
 loading?:boolean;
 busy?:boolean;
 readOnly?:boolean;
 agentName?:string;
 agentPhoto?:string|null;
 agentMascot?:AgentMascot|null;
 agentBob?:boolean;
 subtitle?:string;
 modelLabel?:string;
 modelLoading?:boolean;
 modelError?:string;
 onRetryModels?:()=>void;
 onOpenModelPicker?:()=>void;
 thinkingLabel?:string;
 thinkingValue?:string;
 thinkingOptions?:RuntimeThinkingOption[];
 onSelectThinking?:(value:string)=>Promise<void>;
 workSummary?:string;
 contextSummary?:string;
 onOpenWorkQueue?:()=>void;
 onCompactContext?:()=>Promise<void>;
 onResetContext?:()=>Promise<void>;
 onClose:()=>void;
 onApply:(runtime:ChatRuntimeId)=>Promise<void>;
};

function RuntimePickerContent({
 visible,
 runtimes,
 current,
 loading=false,
 busy=false,
 readOnly=false,
 agentName,
 agentPhoto,
 agentMascot,
 agentBob=true,
 subtitle,
 modelLabel,
 modelLoading=false,
 modelError='',
 onRetryModels,
 onOpenModelPicker,
 thinkingLabel,
 thinkingValue,
 thinkingOptions,
 onSelectThinking,
 workSummary,
 contextSummary,
 onOpenWorkQueue,
 onCompactContext,
 onResetContext,
 onClose,
 onApply,
}:RuntimePickerProps){
 const {colors}=useTheme();
 const transition=useModalTransition(visible);
 const s=useThemedValue(sTheme);
 const [selected,setSelected]=useState<ChatRuntimeId>(current);
 const [saving,setSaving]=useState(false);
 const [effortOpen,setEffortOpen]=useState(false);
 const [error,setError]=useState('');


 const agentOptionsMode=!!(onOpenModelPicker||onOpenWorkQueue);

 useEffect(()=>{
  if(visible){
   setSelected(current);
   setSaving(false);
   setEffortOpen(false);
   setError('');
  }
 },[visible,current]);

 const options=runtimes.length?runtimes:DEFAULT_CHAT_RUNTIMES;
 const chosen=options.find(item=>item.id===selected);
 const canApply=!!chosen&&chosen.available&&!saving&&!loading&&!busy&&!readOnly;

 const handleRuntimePress=(item:ChatRuntimeOption)=>{
  if(saving||loading||busy||readOnly||!item.available)return;
  setSelected(item.id);
  setEffortOpen(false);
  setError('');
  if(agentOptionsMode&&item.id!==current){
   setSaving(true);
   void onApply(item.id)
    .catch(e=>{setSelected(current);setError(String(e?.message??e));})
    .finally(()=>setSaving(false));
  }
 };

 const handleThinkingSelect=(value:string)=>{
  if(!onSelectThinking||saving||loading||busy||readOnly)return;
  setEffortOpen(false);
  if(value===thinkingValue)return;
  setSaving(true);
  setError('');
  void onSelectThinking(value)
   .catch(e=>setError(String(e?.message??e)))
   .finally(()=>setSaving(false));
 };

 const effectiveThinkingOptions=thinkingOptions??[];
 const showThinkingRow=agentOptionsMode&&!readOnly&&effectiveThinkingOptions.length>0;

 const body=<View
  pointerEvents={visible?'auto':'none'}
  accessibilityElementsHidden={!visible}
  importantForAccessibility={visible?'auto':'no-hide-descendants'}
  style={s.overlay}
 >
  <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:'#00000088'},transition.backdrop]}/>
  <AnimatedSafeAreaView testID="runtime-fullscreen" edges={['top','bottom','left','right']} style={[s.screen,transition.panel]}>
   {agentOptionsMode?(
    <View testID="agent-options-header" style={s.agentHeader}>
     <AgentAvatar photo={agentPhoto} mascot={agentMascot} bob={agentBob} size={36}/>
     <View style={s.agentHeaderText}>
      <Text typography="ui" numberOfLines={1} style={s.agentName}>{agentName||'Agent options'}</Text>
      {!!subtitle&&<Text typography="ui" numberOfLines={1} style={s.agentSubtitle}>{subtitle}</Text>}
     </View>
     <SectionAction label="Close agent options" text="Close" disabled={saving} onPress={onClose}/>
    </View>
   ):(
    <SectionHeading title="Chat runtime" subtitle={subtitle}/>
   )}
   <View style={s.body}>
    <ScrollView style={{flex:1}}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[s.list,{paddingBottom:24}]}
     >
      {!readOnly&&(
       <View style={s.section}>
        {agentOptionsMode&&<Text typography="ui" accessibilityRole="header" style={s.sectionLabel}>Runtime</Text>}
        {!agentOptionsMode&&(
         <Text typography="ui" style={s.intro}>
          Switch which runtime handles new turns in this same chat. History stays in Bob so context carries across switches.
         </Text>
        )}
        <View accessibilityRole="radiogroup" accessibilityLabel="Chat runtimes" style={s.group}>
         {options.map((item,index)=>{
          const isSelected=selected===item.id;
          const isCurrent=current===item.id;
          const disabled=saving||loading||busy||readOnly||!item.available;
          const statusMeta=[
           isCurrent?'Current':'',
           !item.available?'CLI not installed':'',
          ].filter(Boolean).join(' · ');
          return <View key={item.id} testID={`runtime-row-${item.id}`} style={[s.row,index>0&&s.rowDivider,isSelected&&s.selected,!item.available&&s.unavailable]}>
           <Pressable
            style={s.rowPress}
            disabled={disabled}
            onPress={()=>handleRuntimePress(item)}
            accessibilityRole="radio"
            accessibilityLabel={`Select ${item.name}`}
            accessibilityHint={item.description}
            accessibilityState={{checked:isSelected,disabled}}
           >
            <View style={s.rowText}>
             <View style={s.titleRow}>
              <Text typography="ui" style={s.title}>{item.name}</Text>
              {!!statusMeta&&<Text typography="ui" testID={`runtime-meta-${item.id}`} style={[s.meta,isCurrent&&s.currentMeta]}>{statusMeta}</Text>}
             </View>
             <Text typography="ui" numberOfLines={2} style={s.description}>{item.description}</Text>
            </View>
            {isSelected&&<Check size={18} color={colors.accent}/>}
           </Pressable>
          </View>;
         })}
        </View>
       </View>
      )}

      {agentOptionsMode&&!readOnly&&onOpenModelPicker&&(
       <View style={s.section}>
        <Text typography="ui" accessibilityRole="header" style={s.sectionLabel}>Model & thinking</Text>
        <View style={s.group}>
         <Pressable
          testID="agent-options-model-row"
          accessibilityRole="button"
          accessibilityLabel="Model"
          accessibilityValue={{text:modelLoading?'Loading models':modelLabel||'CLI default'}}
          accessibilityState={{disabled:saving||busy}}
          disabled={saving||busy}
          onPress={()=>{setEffortOpen(false);onOpenModelPicker();}}
          style={[s.settingRow,(saving||busy)&&s.unavailable]}
         >
          <Text typography="ui" style={s.settingLabel}>Model</Text>
          <View style={s.settingValueWrap}>
           <Text typography="ui" numberOfLines={1} ellipsizeMode="tail" style={s.settingValue}>
            {modelLoading?'Loading…':modelLabel||'CLI default'}
           </Text>
           <ChevronRight size={16} color={colors.muted}/>
          </View>
         </Pressable>

         {showThinkingRow&&(
          effectiveThinkingOptions.length>1&&onSelectThinking?(
           <View style={s.rowDivider}>
            <Pressable
             testID="agent-options-thinking-row"
             accessibilityRole="button"
             accessibilityLabel="Thinking effort"
             accessibilityValue={{text:thinkingLabel||thinkingValue||'Default'}}
             accessibilityState={{expanded:effortOpen,disabled:saving||busy||modelLoading}}
             disabled={saving||busy||modelLoading}
             onPress={()=>setEffortOpen(open=>!open)}
             style={[s.settingRow,(saving||busy||modelLoading)&&s.unavailable]}
            >
             <Text typography="ui" style={s.settingLabel}>Thinking</Text>
             <View style={s.settingValueWrap}>
              <Text typography="ui" numberOfLines={1} ellipsizeMode="tail" style={s.settingValue}>
               {thinkingLabel||thinkingValue||'Default'}
              </Text>
              {effortOpen?<ChevronUp size={16} color={colors.muted}/>:<ChevronDown size={16} color={colors.muted}/>}
             </View>
            </Pressable>
            {effortOpen&&(
             <View testID="agent-options-thinking-list" accessibilityRole="radiogroup" accessibilityLabel="Thinking effort" style={s.inlineList}>
              {effectiveThinkingOptions.map((opt,idx)=>{
               const active=opt.value===thinkingValue;
               return <Pressable
                key={opt.value}
                accessibilityRole="radio"
                accessibilityLabel={`${opt.label} thinking`}
                accessibilityState={{checked:active,disabled:saving||busy}}
                disabled={saving||busy}
                onPress={()=>handleThinkingSelect(opt.value)}
                style={[s.inlineOption,idx>0&&s.rowDivider,active&&s.selected]}
               >
                <Text typography="ui" style={s.inlineOptionText}>{opt.label}</Text>
                {active&&<Check size={16} color={colors.accent}/>}
               </Pressable>;
              })}
             </View>
            )}
           </View>
          ):(
           <View testID="agent-options-thinking-readonly" style={[s.settingRow,s.rowDivider]}>
            <Text typography="ui" style={s.settingLabel}>Thinking</Text>
            <Text typography="ui" numberOfLines={1} style={s.settingValue}>
             {effectiveThinkingOptions[0]?.label||thinkingLabel||'Default'}
            </Text>
           </View>
          )
         )}
        </View>
        {!!modelError&&(
         <View style={s.errorRow}>
          <Text typography="ui" accessibilityLiveRegion="polite" style={s.error}>{modelError}</Text>
          {onRetryModels&&(
           <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry loading models"
            disabled={modelLoading}
            onPress={onRetryModels}
            style={s.retryButton}
           >
            <Text typography="ui" style={s.retryText}>{modelLoading?'Loading…':'Retry'}</Text>
           </Pressable>
          )}
         </View>
        )}
        <Text typography="ui" style={s.caption}>Applies to this chat only.</Text>
       </View>
      )}

      {agentOptionsMode&&onOpenWorkQueue&&(
       <View style={s.section}>
        <Text typography="ui" accessibilityRole="header" style={s.sectionLabel}>Activity</Text>
        <View style={s.group}>
         <Pressable
          testID="agent-options-work-row"
          accessibilityRole="button"
          accessibilityLabel="Work & queue"
          accessibilityValue={{text:[workSummary,contextSummary].filter(Boolean).join(' · ')||'Idle'}}
          onPress={onOpenWorkQueue}
          style={s.settingRow}
         >
          <View style={s.rowText}>
           <Text typography="ui" style={s.settingLabel}>Work & queue</Text>
           {!!(workSummary||contextSummary)&&(
            <Text typography="ui" numberOfLines={1} ellipsizeMode="tail" style={s.description}>
             {[workSummary,contextSummary].filter(Boolean).join(' · ')}
            </Text>
           )}
          </View>
          <ChevronRight size={16} color={colors.muted}/>
         </Pressable>
        </View>
       </View>
      )}

      {agentOptionsMode&&!readOnly&&(onCompactContext||onResetContext)&&(()=>{
       const compactKind=current==='omp'?'hidden':current==='agy'?'agy':'pi';
       const showCompact=!!onCompactContext&&compactKind!=='hidden';
       return (
       <View style={s.section}>
        <Text typography="ui" accessibilityRole="header" style={s.sectionLabel}>Context</Text>
        <View style={s.group}>
         {showCompact&&(
          <Pressable
           testID="agent-options-compact-row"
           accessibilityRole="button"
           accessibilityLabel={compactKind==='agy'?'Rotate AGY session':'Compact context'}
           accessibilityState={{disabled:busy||saving}}
           disabled={busy||saving}
           onPress={()=>{
            setSaving(true);
            setError('');
            void onCompactContext!()
             .then(()=>onClose())
             .catch(e=>setError(String(e?.message??e)))
             .finally(()=>setSaving(false));
           }}
           style={[s.settingRow,(busy||saving)&&{opacity:0.45}]}
          >
           <View style={s.rowText}>
            <Text typography="ui" style={s.settingLabel}>{compactKind==='agy'?'Rotate AGY session':'Compact context'}</Text>
            <Text typography="ui" numberOfLines={2} style={s.description}>{compactKind==='agy'?'Start a fresh AGY session on the next message. This chat stays. Pi context is not compacted.':'Summarize earlier turns to free context'}</Text>
           </View>
           <ChevronRight size={16} color={colors.muted}/>
          </Pressable>
         )}
         {onResetContext&&(
          <Pressable
           testID="agent-options-reset-row"
           accessibilityRole="button"
           accessibilityLabel="Clear context"
           accessibilityState={{disabled:busy||saving}}
           disabled={busy||saving}
           onPress={()=>{
            Alert.alert(
             'Clear context from here?',
             'Earlier messages stay visible above a divider, while the agent starts fresh from this point.',
             [
              {text:'Cancel',style:'cancel'},
              {
               text:'Clear context',
               onPress:()=>{
                setSaving(true);
                setError('');
                void onResetContext()
                 .then(()=>onClose())
                 .catch(e=>setError(String(e?.message??e)))
                 .finally(()=>setSaving(false));
               },
              },
             ],
            );
           }}
           style={[s.settingRow,showCompact&&s.rowDivider,(busy||saving)&&{opacity:0.45}]}
          >
           <View style={s.rowText}>
            <Text typography="ui" style={s.settingLabel}>Clear context</Text>
            <Text typography="ui" numberOfLines={1} style={s.description}>Start fresh in this same chat</Text>
           </View>
           <ChevronRight size={16} color={colors.muted}/>
          </Pressable>
         )}
        </View>
       </View>
       );
      })()}

      {busy&&<Text typography="ui" style={s.caption}>Stop the active turn before switching runtime.</Text>}
      {!!error&&<Text typography="ui" accessibilityLiveRegion="polite" style={s.error}>{error}</Text>}
    </ScrollView>
   </View>
   {!agentOptionsMode&&(
       <SectionActions
        leading={<SectionAction label="Close runtime selection" text="Cancel" disabled={saving} onPress={onClose}/>}
       >
        <SectionAction
         label="Apply runtime selection"
         text={saving?'Saving…':'Apply'}
         busy={saving}
         primary
         disabled={!canApply}
         onPress={()=>{
          if(!chosen||!chosen.available)return;
          setSaving(true);
          setError('');
          void onApply(chosen.id)
           .catch(e=>setError(String(e?.message??e)))
           .finally(()=>setSaving(false));
         }}
        />
       </SectionActions>
   )}
  </AnimatedSafeAreaView>
 </View>;

 const overlay=<MenuTheme>{body}</MenuTheme>;
 const hosted=useOverlayHost(visible,transition.mounted,overlay,()=>{if(visible&&!saving)onClose();});
 return hosted?null:<Modal visible={visible} transparent animationType="none" onRequestClose={()=>{if(visible&&!saving)onClose();}}>{overlay}</Modal>;
}

const sTheme=themed(({colors})=>StyleSheet.create({
 overlay:{flex:1},
 screen:{flex:1,backgroundColor:colors.background},
 agentHeader:{flexDirection:'row',alignItems:'center',gap:12,paddingHorizontal:16,paddingTop:8,paddingBottom:12},
 agentHeaderText:{flex:1,minWidth:0,gap:2},
 agentName:{fontSize:17,lineHeight:22,fontWeight:'600',color:colors.foreground},
 agentSubtitle:{fontSize:13,lineHeight:18,color:colors.muted},
 body:{flex:1,minHeight:0},
 list:{paddingHorizontal:16,paddingTop:4,gap:16},
 section:{gap:6},
 sectionLabel:{fontSize:13,lineHeight:18,fontWeight:'600',color:colors.muted,paddingHorizontal:4},
 intro:{fontSize:13,lineHeight:19,color:colors.muted},
 group:{borderRadius:menuRadii.card,overflow:'hidden',backgroundColor:colors.panel},
 row:{backgroundColor:colors.panel},
 rowDivider:{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.subtle},
 selected:{backgroundColor:colors.selectedSurface},
 unavailable:{opacity:0.55},
 rowPress:{flexDirection:'row',alignItems:'center',gap:12,paddingHorizontal:14,paddingVertical:12,minHeight:54},
 rowText:{flex:1,minWidth:0,gap:3},
 titleRow:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:8},
 title:{fontSize:15,lineHeight:20,fontWeight:'600',color:colors.foreground},
 meta:{fontSize:12,lineHeight:16,color:colors.muted},
 currentMeta:{color:colors.accent,fontWeight:'600'},
 description:{fontSize:13,lineHeight:18,color:colors.muted},
 settingRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,paddingHorizontal:14,paddingVertical:12,minHeight:50},
 settingLabel:{fontSize:15,lineHeight:20,fontWeight:'500',color:colors.foreground,flexShrink:0},
 settingValueWrap:{flexDirection:'row',alignItems:'center',gap:6,flex:1,minWidth:0,justifyContent:'flex-end'},
 settingValue:{fontSize:14,lineHeight:20,color:colors.muted,flexShrink:1,textAlign:'right'},
 inlineList:{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.subtle,backgroundColor:colors.background},
 inlineOption:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,paddingHorizontal:16,paddingVertical:11,minHeight:48},
 inlineOptionText:{fontSize:14,lineHeight:20,color:colors.foreground,flexShrink:1},
 errorRow:{gap:8,alignItems:'flex-start',paddingTop:2},
 retryButton:{minHeight:44,minWidth:48,paddingHorizontal:14,paddingVertical:8,borderRadius:menuRadii.control,backgroundColor:colors.panel,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.subtle,justifyContent:'center'},
 retryText:{fontSize:14,lineHeight:20,fontWeight:'600',color:colors.foreground},
 caption:{fontSize:12,lineHeight:17,color:colors.muted,paddingHorizontal:4},
 error:{fontSize:13,lineHeight:18,color:colors.danger},
}));

export const RuntimePicker=withMenuTheme(RuntimePickerContent);
