import {withMenuTheme} from '../menu-theme';
import {TouchTarget} from './touch-target';
import {Text} from './app-text';
import React from 'react';
import {MotionSurface} from './motion-surface';
import {ScrollView,StyleSheet,View} from 'react-native';
import {Camera,Image,Paperclip,PenTool,SquareTerminal,NotebookPen,Wrench,type LucideIcon} from 'lucide-react-native';
import {themed,useTheme,useThemedValue} from '../theme';
export type PlusQuickDestination='Terminal'|'Notes'|'Tools';
const quickLinks:{id:PlusQuickDestination;label:string;icon:LucideIcon}[]=[
 {id:'Terminal',label:'Terminal',icon:SquareTerminal},
 {id:'Notes',label:'Notes',icon:NotebookPen},
 {id:'Tools',label:'Tools',icon:Wrench},
];
function PlusMenuContent({bottom,maxHeight,anchored=false,disabled,onCamera,onGallery,onFiles,onDrawing,onNavigate,children}:{bottom?:number;maxHeight?:number;anchored?:boolean;disabled:boolean;onCamera:()=>void;onGallery:()=>void;onFiles:()=>void;onDrawing:()=>void;onNavigate?:(destination:PlusQuickDestination)=>void;children?:React.ReactNode}){
 const {colors}=useTheme();
 const s=useThemedValue(sTheme);
 const attachments:{label:string;icon:LucideIcon;action:()=>void;disabled?:boolean}[]=[
  {label:'Camera',icon:Camera,action:onCamera,disabled},
  {label:'Gallery',icon:Image,action:onGallery,disabled},
  {label:'Files',icon:Paperclip,action:onFiles,disabled},
  {label:'Drawing',icon:PenTool,action:onDrawing,disabled},
 ];
 const renderRow=({label,icon:Icon,action,disabled:off}:{label:string;icon:LucideIcon;action:()=>void;disabled?:boolean})=>(
  <TouchTarget key={label} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled:off}} disabled={off} onPress={action} style={[s.row,off&&{opacity:0.4}]}>
   <View style={s.icon}><Icon size={19} color={colors.foreground}/></View>
   <Text typography="ui" style={s.label}>{label}</Text>
  </TouchTarget>
 );
 return <MotionSurface testID="plus-menu-popup" style={[s.menu,{bottom,maxHeight},anchored&&{position:'relative',left:0,width:'100%',maxWidth:'100%',flexShrink:1}]}><ScrollView keyboardShouldPersistTaps="always" keyboardDismissMode="none" showsVerticalScrollIndicator contentContainerStyle={s.content}>
  <View testID="plus-menu-attachments" style={s.group}>
   {attachments.map(renderRow)}
  </View>
  {children}
   {onNavigate&&<View testID="plus-menu-quick-jump" style={s.quickJump}>
    {quickLinks.map(({id,label,icon:Icon})=><TouchTarget key={id} accessibilityRole="button" accessibilityLabel={label} onPress={()=>onNavigate(id)} style={s.quickButton}><Icon size={19} color={colors.foreground}/><Text typography="ui" numberOfLines={1} style={s.quickLabel}>{label}</Text></TouchTarget>)}
   </View>}
 </ScrollView></MotionSurface>;
}
const sTheme=themed(({colors,menuChrome,shadows})=>StyleSheet.create({
 menu:{...menuChrome.card,...shadows.popup,backgroundColor:colors.background,position:'absolute',left:16,width:272,maxWidth:'90%',zIndex:12,overflow:'hidden'},
 content:{paddingVertical:6,paddingHorizontal:6},
 group:{gap:0},
 row:{minHeight:48,flexDirection:'row',alignItems:'center',gap:12,paddingHorizontal:12,paddingVertical:9,borderRadius:10},
 icon:{width:24,height:24,alignItems:'center',justifyContent:'center',flexShrink:0},
 label:{fontSize:15,lineHeight:22,color:colors.foreground,flexShrink:1},
 quickJump:{flexDirection:'row',alignItems:'center',borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.subtle,marginTop:4,paddingTop:6,paddingHorizontal:2,gap:2},
 quickButton:{flex:1,minWidth:48,minHeight:48,paddingVertical:6,paddingHorizontal:4,borderRadius:10,alignItems:'center',justifyContent:'center',gap:3},
 quickLabel:{fontSize:11,lineHeight:15,color:colors.muted,fontWeight:'500'},
}));

export const PlusMenu=withMenuTheme(PlusMenuContent);
