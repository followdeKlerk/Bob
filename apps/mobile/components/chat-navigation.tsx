import {MenuTheme,useMenuTheme} from '../menu-theme';
import {useDrawerTransition} from './modal-transition';
import {useOverlayHost} from './overlay-host';
import {TouchTarget} from './touch-target';
import {menuButtonChrome} from '../menu-button-style';
import React,{memo,useCallback,useLayoutEffect,useMemo,useRef} from 'react';
import {Animated,Modal,Pressable,ScrollView,StyleSheet,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
const AnimatedSafeAreaView=Animated.createAnimatedComponent(SafeAreaView);
import {Menu as NavigationMenu,SquareTerminal,NotebookPen,Monitor,Users,Wrench,Settings,Clock3,ArrowLeft,Check,Search,X,type LucideIcon} from 'lucide-react-native';
import {IconBadge} from './kinetic-chrome';
import {Text} from './app-text';
import type {BottomDestination} from './bottom-tabs';
import {menuRadii,themed,useTheme,useThemedValue} from '../theme';
import {SectionHeading,SectionActions,SectionBody,RoundAction} from './section-ui';

const destinations:{id:BottomDestination;label?:string;icon:LucideIcon}[]=[
 {id:'Agents',label:'Agents and Sessions',icon:Users},
 {id:'Terminal',icon:SquareTerminal},
 {id:'Notes',icon:NotebookPen},
 {id:'Schedules',icon:Clock3},
 {id:'Tools',icon:Wrench},
 {id:'Workstations',icon:Monitor},
 {id:'Settings',icon:Settings},
];
export function ChatNavigation({open,onOpen,onClose,onSelect,onOpenPalette,activeAgentCount=0,showTrigger=true,readOnly=false,selected='Chat',framedTrigger=false}:{framedTrigger?:boolean;selected?:BottomDestination;open:boolean;onOpen:()=>void;onClose:()=>void;onSelect:(destination:BottomDestination)=>void;onOpenPalette?:()=>void;activeAgentCount?:number;showTrigger?:boolean;readOnly?:boolean}){
 const chatTheme=useTheme(),menuTheme=useMenuTheme();
 const triggerStyles=useThemedValue(sTheme),s=useMemo(()=>sTheme(menuTheme),[menuTheme]);
 // Session streaming recreates the caller callbacks. Keep the hosted subtree
 // stable without capturing stale navigation/scope callbacks.
 const handlers=useRef({onClose,onSelect,onOpenPalette});
 useLayoutEffect(()=>{handlers.current={onClose,onSelect,onOpenPalette};},[onClose,onSelect,onOpenPalette]);
 const close=useCallback(()=>handlers.current.onClose(),[]);
 const select=useCallback((destination:BottomDestination)=>handlers.current.onSelect(destination),[]);
 const openPalette=useCallback(()=>{handlers.current.onClose();handlers.current.onOpenPalette?.();},[]);
 const hasPalette=!!onOpenPalette;
 const transition=useDrawerTransition(open);
 const count=!readOnly&&Number.isSafeInteger(activeAgentCount)&&activeAgentCount>0?activeAgentCount:0;
 const agentActivity=`${count} active ${count===1?'agent':'agents'}`;
 const overlay=useMemo(()=>transition.mounted?<MenuTheme>  <View pointerEvents={open?'auto':'none'} accessibilityElementsHidden={!open} importantForAccessibility={open?'auto':'no-hide-descendants'} style={s.overlay}>
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:'#00000088'},transition.backdrop]}/>
    <Pressable accessibilityRole="button" accessibilityLabel="Dismiss navigation menu" onPress={close} style={StyleSheet.absoluteFill}/>
    <AnimatedSafeAreaView edges={['top','right','bottom']} testID="chat-navigation-sheet" renderToHardwareTextureAndroid onLayout={transition.onLayout} accessibilityViewIsModal onAccessibilityEscape={close} style={[s.sheet,transition.panel]}>
     <NavigationContents selected={selected} count={count} onClose={close} onSelect={select} onOpenPalette={hasPalette?openPalette:undefined}/>
    </AnimatedSafeAreaView>
   </View>
 </MenuTheme>:null,[open,s,transition.mounted,transition.backdrop,transition.panel,transition.onLayout,selected,count,close,select,hasPalette,openPalette]);
 const back=useCallback(()=>{if(open)close();},[open,close]);
 const hosted=useOverlayHost(open,transition.mounted,overlay,back);
 return <>
  {showTrigger&&<TouchTarget accessibilityRole="button" accessibilityLabel="Menu" accessibilityHint="Open navigation" accessibilityValue={{text:agentActivity}} accessibilityState={{expanded:open}} onPress={onOpen} style={[triggerStyles.trigger,framedTrigger&&triggerStyles.framedTrigger]}>
   <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={triggerStyles.glyph}>
    <NavigationMenu size={24} color={chatTheme.colors.foreground}/>
    {count>0&&<View testID="chat-menu-agent-badge" style={triggerStyles.badge}><Text typography="ui" style={triggerStyles.badgeText}>{count>99?'99+':count}</Text></View>}
   </View>
  </TouchTarget>}
  {!hosted&&<Modal visible={transition.mounted} transparent animationType="none" onRequestClose={()=>{if(open)onClose();}}>{overlay}</Modal>}
 </>;
}
/** The small static destination list should not reconcile SVG icons, gradients
 * and footer layout on every transcript/status update behind the drawer. */
const NavigationContents=memo(function NavigationContents({selected,count,onClose,onSelect,onOpenPalette}:{selected:BottomDestination;count:number;onClose:()=>void;onSelect:(destination:BottomDestination)=>void;onOpenPalette?:()=>void}){
 const theme=useMenuTheme(),{colors}=theme,s=useMemo(()=>sTheme(theme),[theme]);
 const agentActivity=`${count} active ${count===1?'agent':'agents'}`;
 return <>
     <SectionHeading title="Menu"/>
     <SectionBody fadeTop={false} initialFooterHeight={64} surfaceColor={colors.background} style={{flex:1}} footer={<SectionActions overlay leading={selected!=='Chat'?<RoundAction label="Back to chat" onPress={()=>onSelect('Chat')} icon={ArrowLeft}/>:undefined} menu={<RoundAction label="Close navigation menu" onPress={onClose} icon={X}/>}>{onOpenPalette&&<RoundAction label="Search destinations" icon={Search} onPress={onOpenPalette}/>}</SectionActions>}>{clearance=>
     <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content,{paddingBottom:clearance+12}]} style={s.scroll}>
      {destinations.map(({id,label=id,icon:Icon})=><View key={id}>{id==='Agents'&&<Text typography="ui" accessibilityRole="header" style={s.group}>Workspace</Text>}{id==='Workstations'&&<Text typography="ui" accessibilityRole="header" style={s.group}>App</Text>}<TouchTarget key={id} accessibilityRole="button" accessibilityLabel={label} accessibilityValue={id==='Agents'?{text:agentActivity}:undefined} accessibilityState={{selected:id===selected}} onPress={()=>onSelect(id)} style={[s.row,id===selected&&s.current]}>
       <IconBadge active={id===selected}><Icon size={19} color={colors.foreground}/></IconBadge>
       <Text typography="ui" style={s.label}>{label}</Text>
       {id==='Agents'&&count>0&&<View style={s.countPill}><Text typography="ui" accessible={false} style={s.count}>{count}</Text></View>}
       {id===selected&&<Check size={18} color={colors.accent}/>}
      </TouchTarget></View>)}
     </ScrollView>
     }</SectionBody>
 </>;
});
const sTheme=themed(({colors,shadows})=>StyleSheet.create({
 framedTrigger:{...menuButtonChrome({colors,shadows}).circle},
 trigger:{width:48,height:48,minWidth:48,minHeight:48,padding:0,alignItems:'center',justifyContent:'center'},
 glyph:{width:40,height:48,alignItems:'center',justifyContent:'center'},
 badge:{position:'absolute',right:-3,top:0,minWidth:18,minHeight:18,paddingHorizontal:4,borderRadius:12,backgroundColor:colors.selectedSurface,borderWidth:1,borderColor:colors.foreground,alignItems:'center',justifyContent:'center'},
 badgeText:{color:colors.foreground,fontSize:11,lineHeight:15,fontWeight:'700'},
 overlay:{flex:1,flexDirection:'row',justifyContent:'flex-end'},
 sheet:{...shadows.popup,width:'85%',maxWidth:380,height:'100%',backgroundColor:colors.background,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.subtle,borderTopLeftRadius:menuRadii.card,borderBottomLeftRadius:menuRadii.card},
 scroll:{flexGrow:0,flexShrink:1,minHeight:0},
 content:{paddingHorizontal:14,paddingBottom:12,gap:2},group:{paddingHorizontal:12,paddingTop:14,paddingBottom:6,color:colors.muted,fontSize:13,lineHeight:18,fontWeight:'600'},current:{backgroundColor:colors.selectedSurface,borderColor:colors.selectedBorder,borderRadius:menuRadii.control},
 row:{borderWidth:StyleSheet.hairlineWidth,borderColor:'transparent',borderRadius:menuRadii.control,minHeight:50,paddingHorizontal:12,paddingVertical:10,flexDirection:'row',alignItems:'center',gap:12},
 label:{flex:1,flexShrink:1,color:colors.foreground,fontSize:15,lineHeight:22},
 countPill:{minWidth:24,height:22,paddingHorizontal:7,borderRadius:11,backgroundColor:colors.surface,alignItems:'center',justifyContent:'center'},
 count:{color:colors.foreground,fontSize:12,lineHeight:17,fontWeight:'600',flexShrink:1},
}));
