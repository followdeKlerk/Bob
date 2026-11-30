import React from 'react';
import {Alert,Animated,NativeModules,Pressable,ScrollView,Share,StyleSheet,View} from 'react-native';
import {Copy,MessagesSquare,Share2,type LucideIcon} from 'lucide-react-native';
import {MenuTheme,withMenuTheme} from '../menu-theme';
import {useOverlayHost} from './overlay-host';
import {useModalTransition} from './modal-transition';
import {SheetDragHandle,useSheetDrag} from './sheet-drag-handle';
import {SectionAction,SectionActions,SectionBody} from './section-ui';
import {IconBadge} from './kinetic-chrome';
import {Text} from './app-text';
import {themed,useTheme,useThemedValue} from '../theme';
import {formatChatDateLabel} from '../transcript-layout';

export type BubbleActionTarget={text:string;timestamp?:number;canBtw:boolean};

function formatMessageTime(timestamp?:number):string|undefined{
 if(!timestamp)return undefined;
 const date=new Date(timestamp);
 const day=formatChatDateLabel(timestamp);
 const time=date.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'});
 return `${day} · ${time}`;
}

function MessageActionSheetContent({target,onClose,onBtw}:{target?:BubbleActionTarget;onClose:()=>void;onBtw:(text:string)=>void}){
 const {colors}=useTheme();
 const s=useThemedValue(styles);
 const open=!!target;
 const transition=useModalTransition(open);
 const drag=useSheetDrag(onClose,open);
 const current=target;
 const timeLabel=formatMessageTime(current?.timestamp);
 const copy=async()=>{
  if(!current?.text)return;
  onClose();
  try{await NativeModules.BobPlatform.copyText(current.text);}
  catch{Alert.alert('Copy failed','The clipboard could not be updated.');}
 };
 const share=async()=>{
  if(!current?.text)return;
  onClose();
  try{await Share.share({message:current.text});}catch{}
 };
 const askBtw=()=>{
  if(!current?.text)return;
  const excerpt=current.text.trim().replace(/\s+/g,' ').slice(0,220);
  onClose();
  onBtw(`About: "${excerpt}${current.text.trim().length>220?'…':''}"\n\n`);
 };
 const options:{label:string;icon:LucideIcon;onPress:()=>void}[]=[
  {label:'Copy message',icon:Copy,onPress:()=>{void copy();}},
  ...(current?.canBtw?[{label:'Ask BTW about this',icon:MessagesSquare,onPress:askBtw}]:[]),
  {label:'Share',icon:Share2,onPress:()=>{void share();}},
 ];
 const overlay=transition.mounted?<MenuTheme><View testID="message-action-overlay" accessibilityViewIsModal pointerEvents={open?'auto':'none'} style={s.overlay}>
  <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,{backgroundColor:'#00000077'},transition.backdrop]}/>
  <Pressable accessibilityRole="button" accessibilityLabel="Dismiss message actions" onPress={onClose} style={StyleSheet.absoluteFill}/>
  <Animated.View testID="message-action-sheet" style={[s.sheet,transition.panel,drag.dragStyle]}>
   <SheetDragHandle panHandlers={drag.panHandlers}/>
   <SectionBody surfaceColor={colors.background} style={s.body} footer={<SectionActions overlay leading={<SectionAction label="Close message actions" text="Cancel" onPress={onClose}/>}/>}>{clearance=>
    <ScrollView style={s.scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content,{paddingBottom:clearance+12}]}>
     {!!timeLabel&&<Text typography="ui" style={s.time}>{timeLabel}</Text>}
     {options.map(({label,icon:Icon,onPress},index)=><Pressable key={label} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[s.option,index>0&&s.divider]}><IconBadge><Icon size={18} color={colors.foreground}/></IconBadge><Text typography="ui" style={s.optionText}>{label}</Text></Pressable>)}
    </ScrollView>
   }</SectionBody>
  </Animated.View>
 </View></MenuTheme>:null;
 const hosted=useOverlayHost(open,transition.mounted,overlay,onClose);
 return hosted?null:overlay;
}

const styles=themed(({colors,menuChrome,shadows})=>StyleSheet.create({
 overlay:{position:'absolute',top:0,bottom:0,left:0,right:0,zIndex:50,justifyContent:'flex-end'},
 sheet:{...menuChrome.card,...shadows.popup,maxHeight:'80%',flexShrink:1,backgroundColor:colors.background},
 body:{flex:undefined,flexShrink:1},
 scroll:{flexGrow:0,flexShrink:1,minHeight:0},
 content:{paddingHorizontal:16,paddingTop:4,gap:4},
 time:{fontSize:12,lineHeight:18,color:colors.muted,paddingHorizontal:12,paddingBottom:4},
 option:{minHeight:54,paddingHorizontal:12,paddingVertical:12,flexDirection:'row',gap:16,alignItems:'center'},
 divider:{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.border},
 optionText:{fontSize:16,lineHeight:24,color:colors.foreground,flex:1},
}));

export const MessageActionSheet=withMenuTheme(MessageActionSheetContent);
