import React,{useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Animated,Keyboard,Modal,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {
 MessageSquare,
 SquareTerminal,
 NotebookPen,
 Clock3,
 Monitor,
 Wrench,
 Plug,
 BookOpen,
 Settings,
 Palette,
 Bell,
 Volume2,
 Smartphone,
 Wifi,
 Database,
 Search,
 Activity,
 ChevronRight,
 Check,
 X,
 type LucideIcon,
} from 'lucide-react-native';
import {MenuTheme,useMenuTheme} from '../menu-theme';
import {themed} from '../theme';
import {Text,TextInput} from './app-text';
import {PageSearch} from './page-search';
import {EmptyState} from './empty-state';
import {TouchTarget} from './touch-target';
import {IconBadge} from './kinetic-chrome';
import {SectionActions,RoundAction} from './section-ui';
import {SheetDragHandle,useSheetDrag} from './sheet-drag-handle';
import {useModalTransition} from './modal-transition';
import {useOverlayHost} from './overlay-host';
import {
 resolveNavigationActions,
 type NavigationActionId,
 type NavigationContext,
 type NavigationGroup,
 type ResolvedNavigationAction,
} from '../navigation-catalog';

const GROUPS:readonly NavigationGroup[]=['Workspace','Tools','Settings'];

const ACTION_ICONS:Record<NavigationActionId,LucideIcon>={
 Chat:MessageSquare,
 SearchMessages:Search,
 WorkQueue:Activity,
 Terminal:SquareTerminal,
 Notes:NotebookPen,
 Schedules:Clock3,
 Workstations:Monitor,
 Tools:Wrench,
 Connectors:Plug,
 MCP:Plug,
 Skills:BookOpen,
 Settings:Settings,
 Appearance:Palette,
 Notifications:Bell,
 Voice:Volume2,
 'Phone & location':Smartphone,
 Connection:Wifi,
 'Storage & cache':Database,
 'App & updates':Settings,
};

export type CommandPaletteProps={
 open:boolean;
 initialQuery?:string;
 context:NavigationContext;
 onClose:()=>void;
 onSelect:(id:NavigationActionId)=>void;
};

/** Searchable command and navigation palette reusing existing Bob routes.
 * Navigation only: selecting an item never mutates backend or local state. */
export function CommandPalette({open,initialQuery='',context,onClose,onSelect}:CommandPaletteProps){
 const menuTheme=useMenuTheme();
 const {colors}=menuTheme;
 const s=useMemo(()=>sTheme(menuTheme),[menuTheme]);
 const [query,setQuery]=useState(initialQuery);
 const inputRef=useRef<React.ComponentRef<typeof TextInput>>(null);
 const wasOpen=useRef(false);
 const handlers=useRef({onClose,onSelect});
 useLayoutEffect(()=>{handlers.current={onClose,onSelect};},[onClose,onSelect]);

 useEffect(()=>{
  if(open&&!wasOpen.current){
   setQuery(initialQuery);
   inputRef.current?.focus();
  }else if(!open&&wasOpen.current){
   setQuery('');
  }
  wasOpen.current=open;
 },[open,initialQuery]);

 const close=useCallback(()=>{
  Keyboard.dismiss();
  handlers.current.onClose();
 },[]);

 const select=useCallback((item:ResolvedNavigationAction)=>{
  if(item.disabled)return;
  Keyboard.dismiss();
  handlers.current.onClose();
  handlers.current.onSelect(item.id);
 },[]);

 const transition=useModalTransition(open);
 const drag=useSheetDrag(close,open);

 const actions=useMemo(()=>resolveNavigationActions(context,query),[context,query]);
 const grouped=useMemo(()=>GROUPS
  .map(group=>({group,items:actions.filter(item=>item.group===group)}))
  .filter(section=>section.items.length>0),[actions]);
 const trimmed=query.trim();

 const overlay=useMemo(()=>transition.mounted?<MenuTheme>
  <SafeAreaView
   pointerEvents={open?'auto':'none'}
   accessibilityElementsHidden={!open}
   importantForAccessibility={open?'auto':'no-hide-descendants'}
   style={s.overlay}
  >
   <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:'#00000066'},transition.backdrop]}/>
   <Pressable accessibilityRole="button" accessibilityLabel="Dismiss command palette" onPress={close} style={StyleSheet.absoluteFill}/>
   <Animated.View
    testID="command-palette-sheet"
    accessibilityViewIsModal
    onAccessibilityEscape={close}
    style={[s.sheet,transition.panel,drag.dragStyle]}
   >
    <SheetDragHandle panHandlers={drag.panHandlers}/>
    <View style={s.header}>
     <PageSearch
      inputRef={inputRef}
      label="Search destinations and settings"
      hint="Filter screens, tools and settings by name"
      placeholder="Jump to screen or setting…"
      value={query}
      onChangeText={setQuery}
      trailing={query?<Pressable accessibilityRole="button" accessibilityLabel="Clear palette search" onPress={()=>setQuery('')} style={s.clear}><X size={20} color={colors.foreground}/></Pressable>:undefined}
     />
    </View>
    <ScrollView
     testID="command-palette-list"
     style={s.scroll}
     keyboardShouldPersistTaps="handled"
     keyboardDismissMode="on-drag"
     contentContainerStyle={s.content}
    >
     {grouped.length>0?grouped.map(section=>(
      <View key={section.group} style={s.group}>
       <Text typography="ui" accessibilityRole="header" style={s.groupTitle}>{section.group}</Text>
       {section.items.map(item=>{
        const Icon=ACTION_ICONS[item.id];
        const detail=item.disabled?item.disabledReason:item.subtitle;
        return (
         <TouchTarget
          key={item.id}
          testID={`palette-action-${item.id}`}
          accessibilityRole="button"
          accessibilityLabel={item.title}
          accessibilityHint={detail}
          accessibilityState={{disabled:item.disabled,selected:item.current}}
          disabled={item.disabled}
          onPress={()=>select(item)}
          style={[s.row,item.current&&s.current,item.disabled&&s.disabled]}
         >
          <IconBadge active={item.current}><Icon size={19} color={colors.foreground}/></IconBadge>
          <View style={s.rowText}>
           <Text typography="ui" style={s.rowTitle}>{item.title}</Text>
           {!!detail&&<Text typography="ui" style={s.rowDetail}>{detail}</Text>}
          </View>
          {item.current?<Check size={18} color={colors.accent}/>:!item.disabled?<ChevronRight size={18} color={colors.muted}/>:null}
         </TouchTarget>
        );
       })}
      </View>
     )):<EmptyState icon={Search} title="No matching destinations" description={trimmed?`Nothing matched “${trimmed}”. Try a screen, tool or setting name.`:'Try a screen, tool or setting name.'}/>}
    </ScrollView>
    <SectionActions leading={<RoundAction label="Close command palette" icon={X} onPress={close}/>}/>
   </Animated.View>
  </SafeAreaView>
 </MenuTheme>:null,[open,transition.mounted,transition.backdrop,transition.panel,drag.dragStyle,drag.panHandlers,s,colors,query,grouped,trimmed,close,select]);

 const back=useCallback(()=>{if(open)close();},[open,close]);
 const hosted=useOverlayHost(open,transition.mounted,overlay,back);

 return !hosted?<Modal visible={transition.mounted} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={()=>{if(open)close();}}>{overlay}</Modal>:null;
}

const sTheme=themed(({colors,shadows})=>StyleSheet.create({
 overlay:{flex:1,justifyContent:'flex-end'},
 sheet:{...shadows.popup,maxHeight:'85%',flexShrink:1,backgroundColor:colors.background,borderTopLeftRadius:16,borderTopRightRadius:16,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.subtle},
 header:{paddingHorizontal:16,paddingBottom:8},
 clear:{width:48,height:48,minWidth:48,minHeight:48,alignItems:'center',justifyContent:'center'},
 scroll:{flexGrow:0,flexShrink:1,minHeight:0},
 content:{paddingHorizontal:14,paddingBottom:12,gap:4},
 group:{gap:2,paddingBottom:6},
 groupTitle:{paddingHorizontal:12,paddingTop:10,paddingBottom:4,color:colors.muted,fontSize:13,lineHeight:18,fontWeight:'600'},
 row:{borderWidth:StyleSheet.hairlineWidth,borderColor:'transparent',borderRadius:12,minHeight:50,paddingHorizontal:12,paddingVertical:10,flexDirection:'row',alignItems:'center',gap:12},
 current:{backgroundColor:colors.selectedSurface,borderColor:colors.selectedBorder},
 disabled:{opacity:0.45},
 rowText:{flex:1,minWidth:0,gap:2},
 rowTitle:{color:colors.foreground,fontSize:15,lineHeight:22,fontWeight:'500'},
 rowDetail:{color:colors.muted,fontSize:13,lineHeight:19},
}));
