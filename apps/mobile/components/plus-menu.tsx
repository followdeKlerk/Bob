import {withMenuTheme} from '../menu-theme';
import {TouchTarget} from './touch-target';
import {Text} from './app-text';
import React from 'react';
import {MotionSurface} from './motion-surface';
import {ScrollView,StyleSheet,View} from 'react-native';
import {Camera,Image,Paperclip,PenTool,SlidersHorizontal,Ellipsis,SquareTerminal,NotebookPen,ListChecks,Wrench,type LucideIcon} from 'lucide-react-native';
import {themed,useTheme,useThemedValue} from '../theme';
export type PlusQuickDestination='Terminal'|'Notes'|'Todos'|'Tools';
const quickLinks:{id:PlusQuickDestination;label:string;icon:LucideIcon}[]=[
 {id:'Terminal',label:'Terminal',icon:SquareTerminal},
 {id:'Notes',label:'Notes',icon:NotebookPen},
 {id:'Todos',label:'Tasks',icon:ListChecks},
 {id:'Tools',label:'Tools',icon:Wrench},
];
function PlusMenuContent({bottom,maxHeight,anchored=false,disabled,onCamera,onGallery,onFiles,onDrawing,onModel,onNavigate,onMore}:{bottom?:number;maxHeight?:number;anchored?:boolean;disabled:boolean;onCamera:()=>void;onGallery:()=>void;onFiles:()=>void;onDrawing:()=>void;onModel:()=>void;onNavigate?:(destination:PlusQuickDestination)=>void;onMore:()=>void}){
 const {colors}=useTheme();
 const s=useThemedValue(sTheme);
 const rows:{label:string;icon:LucideIcon;action:()=>void;disabled?:boolean;groupStart?:boolean}[]=[
  {label:'Camera',icon:Camera,action:onCamera,disabled},
  {label:'Gallery',icon:Image,action:onGallery,disabled},
  {label:'Files',icon:Paperclip,action:onFiles,disabled},
  {label:'Drawing',icon:PenTool,action:onDrawing,disabled},
  {label:'Model & thinking',icon:SlidersHorizontal,action:onModel,disabled,groupStart:true},
  {label:'More',icon:Ellipsis,action:onMore,disabled},
 ];
 return <MotionSurface testID="plus-menu-popup" style={[s.menu,{bottom,maxHeight},anchored&&{position:'relative',left:0,width:'100%',maxWidth:'100%',flexShrink:1}]}><ScrollView keyboardShouldPersistTaps="always" keyboardDismissMode="none" showsVerticalScrollIndicator contentContainerStyle={{padding:8}}>
  {rows.map(({label,icon:Icon,action,disabled:off,groupStart})=><TouchTarget key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled:off}} disabled={off} onPress={action} style={[s.row,groupStart&&s.groupStart,off&&{opacity:0.4}]}><View style={s.icon}><Icon size={18} color={colors.foreground}/></View><Text typography="ui" style={s.label}>{label}</Text></TouchTarget>)}
  {onNavigate&&<View testID="plus-menu-quick-jump" style={s.quickJump}>
   {quickLinks.map(({id,label,icon:Icon})=><TouchTarget key={id} accessibilityRole="button" accessibilityLabel={label} onPress={()=>onNavigate(id)} style={s.quickButton}><Icon size={20} color={colors.foreground}/></TouchTarget>)}
  </View>}
 </ScrollView></MotionSurface>;
}
const sTheme=themed(({colors,menuChrome,shadows})=>StyleSheet.create({
 menu:{...menuChrome.card,...shadows.popup,backgroundColor:colors.background,position:'absolute',left:16,width:280,maxWidth:'90%',zIndex:12,overflow:'hidden'},
 row:{minHeight:56,flexDirection:'row',alignItems:'center',gap:14,paddingHorizontal:12,paddingVertical:10},
 groupStart:{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border,marginTop:4,paddingTop:14},
 icon:{width:34,height:34,borderRadius:10,backgroundColor:colors.iconSurface,borderWidth:StyleSheet.hairlineWidth,borderColor:`${colors.border}55`,alignItems:'center',justifyContent:'center'},
 label:{fontSize:16,lineHeight:24,color:colors.foreground,flexShrink:1},
 quickJump:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border,marginTop:6,paddingTop:10,paddingHorizontal:4},
 quickButton:{width:48,height:48,minWidth:48,minHeight:48,borderRadius:24,backgroundColor:colors.iconSurface,borderWidth:StyleSheet.hairlineWidth,borderColor:`${colors.border}55`,alignItems:'center',justifyContent:'center'},
}));

export const PlusMenu=withMenuTheme(PlusMenuContent);
