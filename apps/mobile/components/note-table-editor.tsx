import React,{useState} from 'react';
import {Pressable,ScrollView,View,useWindowDimensions} from 'react-native';
import {Text,TextInput} from './app-text';
import {useTheme} from '../theme';
import type {NoteTable} from '../note-tables';
export function NoteTableEditor({table,onDone,onCancel}:{table:NoteTable;onDone:(cells:string[][])=>void;onCancel:()=>void}){
 const {colors}=useTheme(),{fontScale,width}=useWindowDimensions();
 const [cells,setCells]=useState(()=>table.cells.map(row=>[...row]));
 const [active,setActive]=useState({row:0,col:0});
 const button=(label:string,action:()=>void,disabled=false)=><Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled}} disabled={disabled} onPress={action} style={{minHeight:48,padding:10,justifyContent:'center',borderWidth:1,borderColor:colors.border,borderRadius:12,opacity:disabled?0.4:1}}><Text typography="ui" style={{color:colors.foreground}}>{label}</Text></Pressable>;
 return <View testID="note-table-editor" style={{gap:12}}>
  <Text typography="ui" accessibilityRole="header" style={{color:colors.foreground,fontWeight:'600'}}>Edit table · {cells.length-1} data rows × {cells[0].length} columns</Text>
  <Text typography="ui" style={{color:colors.body}}>First row is the header. Swipe sideways for more columns. Cells contain plain text; Done applies to your note draft. Back cancels.</Text>
  <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{button('Cancel table',onCancel)}{button('Done table',()=>onDone(cells))}</View>
  <ScrollView horizontal keyboardShouldPersistTaps="handled" nestedScrollEnabled>
   <View>{cells.map((row,r)=><View key={r} style={{flexDirection:'row'}}>{row.map((cell,c)=><TextInput key={c} typography="ui" accessibilityLabel={`${r===0?'Header':`Row ${r}`} column ${c+1}`} placeholder={r===0?`Header ${c+1}`:`Row ${r}, column ${c+1}`} placeholderTextColor={colors.muted} multiline textAlignVertical="top" value={cell} onFocus={()=>setActive({row:r,col:c})} onChangeText={value=>setCells(previous=>previous.map((values,i)=>i===r?values.map((v,j)=>j===c?value:v):values))} style={{width:Math.min(Math.max(152,152*fontScale),Math.max(152,width-48)),fontWeight:r===0?'600':'400',minHeight:64,padding:12,color:colors.foreground,backgroundColor:r===0?colors.surface:colors.background,borderWidth:1,borderColor:active.row===r&&active.col===c?colors.accent:colors.border}}/>)}</View>)}</View>
  </ScrollView>
  <Text typography="ui" accessibilityLiveRegion="polite" style={{color:colors.body}}>Selected: {active.row===0?'header':`row ${active.row}`}, column {active.col+1}</Text>
  <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
   {button('Add row',()=>setCells([...cells,cells[0].map(()=>'')]))}
   {button('Add column',()=>setCells(cells.map(row=>[...row,''])))}
   {button('Remove selected row',()=>{setCells(cells.filter((_,r)=>r!==active.row));setActive({...active,row:0});},active.row===0||cells.length<=2)}
   {button('Remove selected column',()=>{setCells(cells.map(row=>row.filter((_,c)=>c!==active.col)));setActive({...active,col:0});},cells[0].length<=1)}
  </View>
 </View>;
}
