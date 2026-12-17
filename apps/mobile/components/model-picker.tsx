import {MenuTheme,withMenuTheme} from '../menu-theme';
import {useOverlayHost,useOverlayHostAvailable,useOverlayKeyboardClearance} from './overlay-host';
import {useModalTransition} from './modal-transition';
import {useKeyboardInset} from '../keyboard-inset';
import {KeyboardLayout,nativeKeyboardLayout} from './keyboard-layout';
import {PageSearch} from './page-search';
import {Text} from './app-text';
import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Animated,Keyboard,Modal,View,FlatList,ScrollView,Pressable,StyleSheet,KeyboardAvoidingView,Platform,useWindowDimensions} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {SafeAreaView} from 'react-native-safe-area-context';
const AnimatedSafeAreaView=Animated.createAnimatedComponent(SafeAreaView);
import {Check,ChevronDown,ChevronUp,Star} from 'lucide-react-native';
import {menuRadii,themed,useTheme,useThemedValue} from '../theme';
import {SectionHeading,SectionActions,SectionBody,SectionAction} from './section-ui';
import {SheetDragHandle,useSheetDrag} from './sheet-drag-handle';
export type ModelOption={
 provider:string;
 modelId:string;
 name:string;
 available?:boolean;
 thinkingLevels?:string[];
 thinkingLabels?:Record<string,string>;
 defaultThinkingLevel?:string;
 isDefaultOption?:boolean;
};
export type ModelChoice={model?:{provider:string;modelId:string};thinkingLevel?:string};
const favoriteKey='model-favorites:v1';
const key=(m:{provider:string;modelId:string})=>JSON.stringify([m.provider,m.modelId]);
const labels:Record<string,string>={off:'Off',auto:'Auto',none:'None',minimal:'Minimal',low:'Low',medium:'Medium',high:'High',xhigh:'Extra high',max:'Maximum'};
const defaultThinkingFor=(m?:ModelOption,current?:string)=>{
 const supported=m?.thinkingLevels??[];
 if(!supported.length)return '';
 if(current&&supported.includes(current))return current;
 if(m?.defaultThinkingLevel&&supported.includes(m.defaultThinkingLevel))return m.defaultThinkingLevel;
 return supported.includes('medium')?'medium':supported[0]??'';
};
function ModelPickerContent({
 visible,
 models,
 current,
 onClose,
 onApply,
 loading=false,
 loadError='',
 onRetry,
 title='Model & thinking',
 showFavorites=true,
 emptyMessage='Connect a provider in Settings to choose a model.',
}:{
 visible:boolean;
 loading?:boolean;
 loadError?:string;
 onRetry?:()=>void;
 title?:string;
 showFavorites?:boolean;
 emptyMessage?:string;
 models:ModelOption[];
 current:ModelChoice;
 onClose:()=>void;
 onApply:(choice:ModelChoice)=>Promise<void>;
}){
 const {colors}=useTheme();
 const {height:windowHeight}=useWindowDimensions();
 const providerListMaxHeight=windowHeight>0?Math.max(120,Math.min(240,Math.round(windowHeight*0.3))):220;
 const transition=useModalTransition(visible),hostAvailable=useOverlayHostAvailable(),overlayKeyboard=useOverlayKeyboardClearance(),keyboard=useKeyboardInset();
 const nativeAvoidance=hostAvailable&&nativeKeyboardLayout;
 const [searchFocused,setSearchFocused]=useState(false);
 const [bodyHeight,setBodyHeight]=useState(0),keyboardOpen=keyboard>0||(nativeAvoidance&&searchFocused);
 useLayoutEffect(()=>{if(!visible)setSearchFocused(false);},[visible]);
 const wasVisible=useRef(visible);
 useLayoutEffect(()=>{if(wasVisible.current&&!visible&&hostAvailable)Keyboard.dismiss();wasVisible.current=visible;},[visible,hostAvailable]);
 const s=useThemedValue(sTheme);

 const [query,setQuery]=useState(''),[provider,setProvider]=useState(''),[providerOpen,setProviderOpen]=useState(false),[effortOpen,setEffortOpen]=useState(false),[selected,setSelected]=useState(''),[thinking,setThinking]=useState('medium'),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const sheetDrag=useSheetDrag(()=>{if(!saving)onClose();},visible&&!saving&&!keyboardOpen);
 const [favorites,setFavorites]=useState<string[]>([]),[favoritesReady,setFavoritesReady]=useState(false),[favoriteSaving,setFavoriteSaving]=useState(false);
 const favoriteBusy=useRef(false);
 useEffect(()=>{if(!visible||!showFavorites)return;let active=true;setFavoritesReady(false);void AsyncStorage.getItem(favoriteKey).then(raw=>{const parsed:unknown=raw===null?[]:JSON.parse(raw);if(!Array.isArray(parsed)||!parsed.every(v=>typeof v==='string'))throw Error('Invalid favourites');if(active){setFavorites(parsed);setFavoritesReady(true);}}).catch(()=>{if(active)setError('Could not load favourites. Reopen model selection to retry.');});return()=>{active=false;};},[visible,showFavorites]);
 useEffect(()=>{if(visible){setQuery('');setProvider('');setProviderOpen(false);setEffortOpen(false);const selectedKey=current.model?key(current.model):'';setSelected(selectedKey);const matched=models.find(m=>current.model&&key(m)===selectedKey);setThinking(defaultThinkingFor(matched,current.thinkingLevel));setError('');setSaving(false);}},[visible,current]);
 useEffect(()=>{
  if(!visible||!selected)return;
  const matched=models.find(m=>key(m)===selected);
  if(!matched)return;
  const supported=matched.thinkingLevels??[];
  if(!supported.length){if(thinking)setThinking('');return;}
  if(!supported.includes(thinking))setThinking(defaultThinkingFor(matched,current.thinkingLevel));
 },[visible,models,selected]);
 const available=useMemo(()=>models.filter(m=>m.available!==false),[models]);
 const providerCounts=useMemo(()=>{
  const counts=new Map<string,number>();
  for(const m of available)counts.set(m.provider,(counts.get(m.provider)??0)+1);
  return counts;
 },[available]);
 const providers=useMemo(()=>[...providerCounts.keys()],[providerCounts]);
 const duplicateNames=useMemo(()=>{
  const counts=new Map<string,number>();
  for(const m of available)counts.set(m.name,(counts.get(m.name)??0)+1);
  return new Set([...counts.entries()].filter(([,n])=>n>1).map(([name])=>name));
 },[available]);
 const currentKey=current.model?key(current.model):'';
 const chosen=models.find(m=>key(m)===selected);
 const levels=chosen?.thinkingLevels??[];
 const trimmedQuery=query.trim().toLowerCase();
 // Search globally across all providers even when a provider filter is active.
 const rows=useMemo(()=>available.filter(m=>(trimmedQuery?true:!provider||m.provider===provider)&&`${m.name} ${m.modelId} ${m.provider}`.toLowerCase().includes(trimmedQuery)).sort((a,b)=>Number(!!b.isDefaultOption)-Number(!!a.isDefaultOption)||(showFavorites?Number(favorites.includes(key(b)))-Number(favorites.includes(key(a))):0)||a.name.localeCompare(b.name)||key(a).localeCompare(key(b))),[available,provider,trimmedQuery,favorites,showFavorites]);
 const showProviderMeta=providers.length>1&&(!provider||!!trimmedQuery);
 const choose=(m:ModelOption)=>{
  setSelected(key(m));
  setEffortOpen(false);
  setThinking(defaultThinkingFor(m,thinking));
  setError('');
 };
 const labelForThinking=(level:string)=>chosen?.thinkingLabels?.[level]??labels[level]??level;
 const canApply=!saving&&!loading&&!!chosen&&(levels.length===0||levels.includes(thinking));
 async function toggleFavorite(m:ModelOption){
  if(favoriteBusy.current||!favoritesReady)return;favoriteBusy.current=true;setFavoriteSaving(true);
  const id=key(m),next=favorites.includes(id)?favorites.filter(v=>v!==id):[...favorites,id];
  try{await AsyncStorage.setItem(favoriteKey,JSON.stringify(next));setFavorites(next);setError('');}catch{setError('Could not save favourites. Please try again.');}finally{favoriteBusy.current=false;setFavoriteSaving(false);}
 }
 // Same-window native progress keeps Cancel/Apply above the moving IME even
 // when the JS settled-inset event arrives late. Never also apply JS clearance.
 const body=<KeyboardAvoidingView pointerEvents={visible?'auto':'none'} accessibilityElementsHidden={!visible} importantForAccessibility={visible?'auto':'no-hide-descendants'} style={[s.overlay,hostAvailable&&Platform.OS==='android'&&!nativeAvoidance&&{paddingBottom:overlayKeyboard??0}]} enabled={!(hostAvailable&&Platform.OS==='android')} behavior={Platform.OS==='ios'?'padding':'height'}>
   <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:'#00000088'},transition.backdrop]}/>
   <Pressable style={StyleSheet.absoluteFill} onPress={()=>{if(!saving)onClose();}} accessibilityLabel="Close model selection"/>
   <AnimatedSafeAreaView edges={['top','bottom']} style={[s.sheet,keyboardOpen&&{height:'100%'},transition.panel,sheetDrag.dragStyle]}>
    {!keyboardOpen&&<SheetDragHandle panHandlers={sheetDrag.panHandlers}/>}
    {!keyboardOpen&&<SectionHeading title={title}/>}
    <View testID="model-search-header" style={s.searchHeader}>
     <PageSearch label="Search models" placeholder="Search all models" value={query} onChangeText={setQuery} editable={!saving} onFocus={()=>{setSearchFocused(true);setProviderOpen(false);setEffortOpen(false);}} onBlur={()=>setSearchFocused(false)}/>
     {providers.length>1&&!keyboardOpen&&!trimmedQuery&&<View style={s.selectorWrap}>
      <Pressable testID="provider-selector-trigger" accessibilityRole="button" accessibilityLabel="Filter by provider" accessibilityValue={{text:provider||'All providers'}} accessibilityState={{expanded:providerOpen,disabled:saving||loading}} disabled={saving||loading} onPress={()=>{setEffortOpen(false);setProviderOpen(open=>!open);}} style={[s.selectorTrigger,(saving||loading)&&s.disabled]}>
       <Text typography="ui" style={s.selectorLabel}>Provider</Text>
       <View style={s.selectorValueWrap}><Text typography="ui" numberOfLines={1} ellipsizeMode="tail" style={s.selectorValue}>{provider||'All providers'}</Text>{providerOpen?<ChevronUp size={16} color={colors.muted}/>:<ChevronDown size={16} color={colors.muted}/>}</View>
      </Pressable>
      {providerOpen&&<View testID="provider-selector-list" accessibilityRole="radiogroup" accessibilityLabel="Providers" style={[s.selectorList,{maxHeight:providerListMaxHeight}]}>
       <ScrollView testID="provider-selector-scroll" keyboardShouldPersistTaps="handled" nestedScrollEnabled>
        {['',...providers].map((p,idx)=>{
         const active=provider===p;
         const count=p?providerCounts.get(p)??0:available.length;
         return <Pressable key={p||'all'} accessibilityRole="radio" accessibilityLabel={p||'All providers'} accessibilityState={{checked:active,disabled:saving||loading}} disabled={saving||loading} onPress={()=>{setProvider(p);setProviderOpen(false);}} style={[s.selectorOption,idx>0&&s.optionDivider,active&&s.selected]}>
          <Text typography="ui" style={s.optionText}>{p||'All providers'}</Text>
          <View style={s.optionMeta}><Text typography="ui" style={s.caption}>{count}</Text>{active&&<Check size={16} color={colors.accent}/>}</View>
         </Pressable>;
        })}
       </ScrollView>
      </View>}
     </View>}
     {!!trimmedQuery&&(rows.length>0||!!provider)&&<Text typography="ui" testID={provider?'global-search-hint':'model-search-count'} style={s.searchHint}>{rows.length>0?`${rows.length} ${rows.length===1?'model':'models'}${provider?' · searching across all providers':''}`:'Searching across all providers'}</Text>}
    </View>
    <View testID="model-body-layout" onLayout={({nativeEvent:{layout}})=>{if(Number.isFinite(layout.height)&&layout.height>0)setBodyHeight(old=>Math.abs(old-layout.height)<.5?old:layout.height);}} style={s.body}>
    <SectionBody footer={<SectionActions overlay leading={<SectionAction label="Close model selection" text="Cancel" disabled={saving} onPress={onClose}/>}><SectionAction label="Apply model selection" text={saving?'Saving…':'Apply'} busy={saving} primary disabled={!canApply} onPress={()=>{if(!chosen)return;setSaving(true);setError('');const nextChoice:ModelChoice=chosen.isDefaultOption?{model:undefined,thinkingLevel:undefined}:{model:{provider:chosen.provider,modelId:chosen.modelId},...(levels.length>0?{thinkingLevel:thinking}:{})};void onApply(nextChoice).catch(e=>setError(String(e.message??e))).finally(()=>setSaving(false));}}/></SectionActions>}>{clearance=><>
    <FlatList data={rows} keyExtractor={key} style={s.models} keyboardShouldPersistTaps="handled" extraData={[selected,favorites,favoriteSaving,saving,loading,provider,trimmedQuery,showFavorites]} renderItem={({item:m,index})=>{
     const id=key(m),favorite=showFavorites&&!m.isDefaultOption&&favorites.includes(id),isSelected=selected===id,isCurrent=!!currentKey&&id===currentKey,isAppliedDifferent=isCurrent&&!isSelected;
     const prevFavorite=index>0&&showFavorites&&!rows[index-1].isDefaultOption&&favorites.includes(key(rows[index-1]));
     const nextFavorite=index<rows.length-1&&showFavorites&&!rows[index+1].isDefaultOption&&favorites.includes(key(rows[index+1]));
     const first=index===0||favorite!==prevFavorite,last=index===rows.length-1||favorite!==nextFavorite;
     const showProvider=showProviderMeta||duplicateNames.has(m.name);
     const metaParts=[showProvider?m.provider:'',isAppliedDifferent?'Applied':''].filter(Boolean);
     const meta=metaParts.join(' · ');
     return <View>
      {first&&!keyboardOpen&&<Text typography="ui" accessibilityRole="header" style={s.group}>{favorite?'Favourites':'All models'}</Text>}
      <View testID={`model-row-${m.provider}-${m.modelId}`} style={[s.row,first&&s.groupTop,last&&s.groupBottom,isSelected&&s.selected]}>
       <Pressable style={s.model} disabled={saving||loading} onPress={()=>choose(m)} accessibilityLabel={m.isDefaultOption?`Select ${m.name}`:`Select ${m.name} (${m.provider})`} accessibilityRole="radio" accessibilityHint={isCurrent?'Currently applied model':'Applies only after tapping Apply'} accessibilityState={{checked:isSelected}}>
        <View style={s.modelText}>
         <Text typography="ui" style={s.text}>{m.name}</Text>
         {!!meta&&<Text typography="ui" testID={isAppliedDifferent?`model-applied-${m.provider}-${m.modelId}`:undefined} style={[s.caption,isAppliedDifferent&&s.appliedCaption]}>{meta}</Text>}
        </View>
        {isSelected&&<Check size={18} color={colors.accent}/>}
       </Pressable>
       {showFavorites&&!m.isDefaultOption&&<Pressable style={s.touch} disabled={!favoritesReady||favoriteSaving||saving||loading} onPress={()=>{void toggleFavorite(m);}} accessibilityRole="button" accessibilityLabel={`${favorite?'Unfavourite':'Favourite'} ${m.name} (${m.provider})`} accessibilityState={{selected:favorite,disabled:!favoritesReady||favoriteSaving||saving||loading}}>
        <Star size={19} color={favorite?colors.accent:colors.muted} fill={favorite?colors.accent:'transparent'}/>
       </Pressable>}
       {!last&&<View testID="model-row-separator" pointerEvents="none" style={s.separator}/>}
      </View>
     </View>;
    }} ListEmptyComponent={<View style={s.emptyWrap}><Text typography="ui" style={loadError?s.error:s.empty}>{loading?'Loading available models…':loadError?loadError:available.length?'No matching models.':emptyMessage}</Text>{!!loadError&&!loading&&onRetry&&<Pressable accessibilityRole="button" accessibilityLabel="Retry loading models" onPress={onRetry} style={s.clearSearch}><Text typography="ui" style={s.clearSearchText}>Retry</Text></Pressable>}{!!trimmedQuery&&available.length>0&&!loading&&<Pressable accessibilityRole="button" accessibilityLabel="Clear model search" onPress={()=>setQuery('')} style={s.clearSearch}><Text typography="ui" style={s.clearSearchText}>Clear search</Text></Pressable>}</View>}/>
    {/* Keep contextual thinking effort reachable outside the catalog; allow vertical scroll only on short screens. */}
    <View testID="selected-model-panel" style={[s.selection,keyboardOpen&&{paddingTop:4},keyboardOpen&&bodyHeight>0&&{maxHeight:Math.max(0,bodyHeight-96)}]}>
     <ScrollView testID="selected-model-controls" style={s.controls} contentContainerStyle={[s.section,keyboardOpen&&{gap:4},{paddingBottom:clearance+8}]} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
      {chosen&&!rows.includes(chosen)&&<Text typography="ui" testID="filtered-model-selection" style={s.caption}>Selected: {chosen.name} · {chosen.provider}</Text>}
      {chosen&&levels.length>0?<View style={s.selectorWrap}>
       {levels.length>1?<Pressable testID="thinking-effort-trigger" accessibilityRole="button" accessibilityLabel="Thinking effort" accessibilityValue={{text:labelForThinking(thinking)}} accessibilityState={{expanded:effortOpen,disabled:saving||loading}} disabled={saving||loading} onPress={()=>{setProviderOpen(false);setEffortOpen(open=>!open);}} style={[s.selectorTrigger,(saving||loading)&&s.disabled]}>
        <Text typography="ui" style={s.selectorLabel}>Thinking effort</Text>
        <View style={s.selectorValueWrap}><Text typography="ui" numberOfLines={1} ellipsizeMode="tail" style={s.selectorValue}>{labelForThinking(thinking)}</Text>{effortOpen?<ChevronUp size={16} color={colors.muted}/>:<ChevronDown size={16} color={colors.muted}/>}</View>
       </Pressable>:<View testID="thinking-effort-readonly" style={s.readonlyRow}>
        <Text typography="ui" style={s.selectorLabel}>Thinking effort</Text>
        <Text typography="ui" style={s.selectorValue}>{labelForThinking(levels[0])}</Text>
       </View>}
       {effortOpen&&levels.length>1&&<View testID="thinking-effort-options" accessibilityRole="radiogroup" accessibilityLabel="Thinking effort" style={s.selectorList}>
        {levels.map((level,idx)=>{
         const active=thinking===level;
         return <Pressable key={level} accessibilityRole="radio" accessibilityLabel={`${labelForThinking(level)} thinking`} accessibilityState={{checked:active,disabled:saving||loading}} disabled={saving||loading} onPress={()=>{setThinking(level);setEffortOpen(false);}} style={[s.selectorOption,idx>0&&s.optionDivider,active&&s.selected]}>
          <Text typography="ui" style={s.optionText}>{labelForThinking(level)}</Text>
          {active&&<Check size={16} color={colors.accent}/>}
         </Pressable>;
        })}
       </View>}
      </View>:!chosen&&available.length>0?<Text typography="ui" style={s.caption}>Choose a model first.</Text>:null}
      {!!error&&<Text typography="ui" accessibilityLiveRegion="polite" style={s.error}>{error}</Text>}
     </ScrollView>
    </View>
    </>}</SectionBody></View>
   </AnimatedSafeAreaView>
  </KeyboardAvoidingView>;
 const overlay=<MenuTheme>{nativeAvoidance?<KeyboardLayout active={visible} clearanceColor={colors.background}>{body}</KeyboardLayout>:body}</MenuTheme>;
 const hosted=useOverlayHost(visible,transition.mounted,overlay,()=>{if(visible&&!saving)onClose();});
 return hosted?null:<Modal visible={visible} transparent animationType="none" onRequestClose={()=>{if(visible&&!saving)onClose();}}>{overlay}</Modal>;
}
const sTheme=themed(({colors,shadows})=>StyleSheet.create({
 overlay:{flex:1,justifyContent:'flex-end'},
 sheet:{...shadows.popup,height:'94%',backgroundColor:colors.background,borderTopLeftRadius:menuRadii.card,borderTopRightRadius:menuRadii.card,gap:6},
 text:{color:colors.foreground,fontSize:15,lineHeight:22,fontWeight:'500',flexShrink:1},
 caption:{fontSize:12,color:colors.muted,lineHeight:18},
 appliedCaption:{color:colors.foreground},
 empty:{fontSize:14,color:colors.muted,lineHeight:21,paddingVertical:16,paddingHorizontal:4},
 emptyWrap:{gap:8,alignItems:'flex-start'},
 clearSearch:{minHeight:48,minWidth:48,paddingHorizontal:14,paddingVertical:10,borderRadius:menuRadii.control,backgroundColor:colors.panel,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.subtle,justifyContent:'center'},
 clearSearchText:{fontSize:14,lineHeight:20,fontWeight:'600',color:colors.foreground},
 optionMeta:{flexDirection:'row',alignItems:'center',gap:8,flexShrink:0},
 searchHeader:{paddingHorizontal:16,gap:8},
 searchHint:{fontSize:12,lineHeight:18,color:colors.muted,paddingHorizontal:4},
 body:{flex:1,minHeight:0},models:{flex:1,minHeight:0,marginHorizontal:16},
 // Adjacent virtualized rows share a panel; only group edges are rounded.
 row:{flexDirection:'row',alignItems:'center',backgroundColor:colors.panel,paddingRight:4,minWidth:0},
 groupTop:{borderTopLeftRadius:menuRadii.card,borderTopRightRadius:menuRadii.card},
 groupBottom:{borderBottomLeftRadius:menuRadii.card,borderBottomRightRadius:menuRadii.card},
 separator:{position:'absolute',left:14,right:14,bottom:0,height:StyleSheet.hairlineWidth,backgroundColor:colors.subtle},
 model:{flex:1,minWidth:0,minHeight:54,flexDirection:'row',alignItems:'center',gap:8,paddingVertical:9,paddingLeft:14,paddingRight:4},
 modelText:{flex:1,minWidth:0,gap:2},
 touch:{width:48,height:48,minWidth:48,minHeight:48,flexShrink:0,alignItems:'center',justifyContent:'center'},
 selected:{backgroundColor:colors.selectedSurface},
 group:{color:colors.muted,fontSize:13,lineHeight:19,fontWeight:'600',paddingTop:14,paddingBottom:6,paddingLeft:4},
 selectorWrap:{gap:6},
 selectorTrigger:{minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'space-between',columnGap:12,paddingHorizontal:14,paddingVertical:10,borderRadius:menuRadii.control,backgroundColor:colors.panel,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.subtle},
 readonlyRow:{minHeight:40,flexDirection:'row',alignItems:'center',justifyContent:'space-between',columnGap:12,paddingHorizontal:4,paddingVertical:6},
 selectorLabel:{fontSize:14,lineHeight:20,color:colors.muted,fontWeight:'500',flexShrink:1},
 selectorValueWrap:{flexDirection:'row',alignItems:'center',gap:6,flexShrink:1,minWidth:0},
 selectorValue:{fontSize:14,lineHeight:20,color:colors.foreground,fontWeight:'600',flexShrink:1},
 selectorList:{borderRadius:menuRadii.control,backgroundColor:colors.panel,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.subtle,overflow:'hidden'},
 selectorOption:{minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,paddingHorizontal:14,paddingVertical:10},
 optionDivider:{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.subtle},
 optionText:{fontSize:15,lineHeight:22,color:colors.foreground,flexShrink:1},
 disabled:{opacity:0.45},
 // Include measured footer clearance in this cap so Cancel/Apply stay reachable at 150% text with IME.
 selection:{paddingHorizontal:16,maxHeight:'70%',flexShrink:1,minHeight:0,paddingTop:8,gap:6},
 controls:{flexGrow:0,flexShrink:1},section:{gap:6,paddingBottom:8},error:{color:colors.danger,fontSize:13,lineHeight:20},
}));

export const ModelPicker=withMenuTheme(ModelPickerContent);
