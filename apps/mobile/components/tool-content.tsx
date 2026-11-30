import {ActivityDisclosure} from './activity-disclosure';
import {APP_MONO_FONT_FAMILY} from '../typography';
import {Text} from './app-text';
import React,{useState} from 'react';
import {Pressable,StyleSheet,View} from 'react-native';
import {ChevronDown,ChevronRight} from 'lucide-react-native';
import {themed,useTheme,useThemedValue,activityTones} from '../theme';
import {CopyAction} from './message-actions';
import {toolPresentation,toolResultPreview,toolText} from '../tool-presentation';
import type {LinkedResult} from '../tool-results';
import {NestedToolActivity} from './nested-tool-activity';
import {CompactActivityRow} from './compact-activity-row';
function pretty(content:string){try{return JSON.stringify(JSON.parse(content),null,2);}catch{return content;}}
type DiffLine={kind:'add'|'del'|'meta'|'ctx';text:string};
function extractToolDiff(content:string):{path?:string;lines:DiffLine[]}|undefined{
 try{
  const parsed=JSON.parse(content);
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return undefined;
  const oldText=typeof parsed.oldText==='string'?parsed.oldText:typeof parsed.old_string==='string'?parsed.old_string:typeof parsed.Target==='string'?parsed.Target:undefined;
  const newText=typeof parsed.newText==='string'?parsed.newText:typeof parsed.new_string==='string'?parsed.new_string:typeof parsed.Replacement==='string'?parsed.Replacement:undefined;
  if(oldText===undefined&&newText===undefined)return undefined;
  const path=typeof parsed.path==='string'?parsed.path:typeof parsed.Path==='string'?parsed.Path:typeof parsed.file_path==='string'?parsed.file_path:undefined;
  const lines:DiffLine[]=[];
  if(oldText)for(const line of oldText.split('\n').slice(0,40))lines.push({kind:'del',text:`- ${line}`});
  if(newText)for(const line of newText.split('\n').slice(0,40))lines.push({kind:'add',text:`+ ${line}`});
  return lines.length?{path,lines}:undefined;
 }catch{return undefined;}
}
function extractUnifiedDiff(text:string):DiffLine[]|undefined{
 if(!text||!text.includes('\n'))return undefined;
 const raw=text.split('\n');
 if(!raw.some(line=>line.startsWith('@@ '))||!raw.some(line=>line.startsWith('+')||line.startsWith('-')))return undefined;
 return raw.slice(0,80).map(line=>({
  kind:line.startsWith('@@')||line.startsWith('+++')||line.startsWith('---')?'meta':line.startsWith('+')?'add':line.startsWith('-')?'del':'ctx',
  text:line,
 }));
}

/** Compact single-line activity; original arguments and recorded output stay expandable. */
function Content({name,content,result}:{name:string;content:string;result?:LinkedResult;quiet?:boolean}){
 const {colors,scheme}=useTheme();
 const styles=useThemedValue(stylesTheme);
 const tones=activityTones[scheme];

 const [open,setOpen]=useState(false),[resultOpen,setResultOpen]=useState(false);
 const resultText=!open||result?.content===undefined?'Result not available yet.':toolText(result.content);
 const presentation=toolPresentation(name,content),preview=open&&result?toolResultPreview(result.content,!!result.isError):undefined;
 const argDiff=open?extractToolDiff(content):undefined;
 const resultDiff=open&&resultOpen?extractUnifiedDiff(resultText):undefined;
 const failed=!!result?.isError||['failed','error'].includes(result?.status??'');
 const status=failed?'Failed':result?.status==='done'?'Completed':result?.status??'Status unavailable';
 const hint=presentation.command??presentation.detail;
 return <View style={styles.card}>
  <CompactActivityRow title={presentation.title==='Tool output'?name.replace(/^functions\./,'').replaceAll('_',' '):presentation.title} detail={hint} status={status} count={result?.nested?.total} accessibilityLabel={`Tool details: ${name}`} expanded={open} onPress={()=>setOpen(!open)}/>
  {result?.nested&&<NestedToolActivity activity={result.nested}/>}
  {open&&<ActivityDisclosure style={styles.details}>
   <Text style={styles.label}>{name} · {status}</Text>
   {argDiff&&<View testID="tool-diff-view" style={styles.diffBox}>
    {!!argDiff.path&&<Text typography="mono" numberOfLines={1} style={styles.diffPath}>{argDiff.path}</Text>}
    {argDiff.lines.map((line,index)=><Text key={index} typography="mono" style={[styles.diffLine,line.kind==='add'&&{backgroundColor:tones.done.fill,color:tones.done.ink},line.kind==='del'&&{backgroundColor:tones.failed.fill,color:tones.failed.ink}]}>{line.text}</Text>)}
   </View>}
   <View style={styles.row}><Text style={styles.label}>Arguments / content</Text><CopyAction text={content} label={`Copy tool content: ${name}`}/></View>
   <Text typography="mono" selectable style={styles.code}>{pretty(content)}</Text>
   {result&&<>
    <Pressable accessibilityRole="button" accessibilityLabel={`Tool result: ${name}`} accessibilityState={{expanded:resultOpen}} onPress={()=>setResultOpen(!resultOpen)} style={styles.resultButton}>
     <Text style={styles.summary}>{resultOpen?'Hide result':'Show full result'}</Text>
     {resultOpen?<ChevronDown size={18} color={colors.muted}/>:<ChevronRight size={18} color={colors.muted}/>}
    </Pressable>
    {resultOpen?<><CopyAction text={resultText} label={`Copy result: ${name}`}/>{resultDiff?<View testID="tool-result-diff" style={styles.diffBox}>{resultDiff.map((line,index)=><Text key={index} typography="mono" style={[styles.diffLine,line.kind==='add'&&{backgroundColor:tones.done.fill,color:tones.done.ink},line.kind==='del'&&{backgroundColor:tones.failed.fill,color:tones.failed.ink},line.kind==='meta'&&{color:tones.running.ink}]}>{line.text}</Text>)}</View>:<Text typography="mono" selectable style={styles.code}>{resultText}</Text>}</>:!!preview&&<Text numberOfLines={3} style={[styles.output,result.isError&&styles.error]}>{preview}</Text>}
   </>}
  </ActivityDisclosure>}
 </View>;
}
const stylesTheme=themed(({colors,menuChrome})=>StyleSheet.create({
 card:{minWidth:0},
 label:{color:colors.muted,fontSize:11,lineHeight:18,flexShrink:1},
 summary:{color:colors.body,fontSize:13,lineHeight:21,flexShrink:1},
 output:{color:colors.muted,fontSize:12,lineHeight:20},
 details:{paddingLeft:21,paddingBottom:10,gap:8},
 row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
 code:{fontFamily:APP_MONO_FONT_FAMILY,color:colors.body,fontSize:12,lineHeight:20},
 diffBox:{borderRadius:8,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,backgroundColor:colors.surface,overflow:'hidden',paddingVertical:4},
 diffPath:{fontFamily:APP_MONO_FONT_FAMILY,color:colors.muted,fontSize:11,lineHeight:18,paddingHorizontal:8,paddingBottom:4},
 diffLine:{fontFamily:APP_MONO_FONT_FAMILY,color:colors.body,fontSize:12,lineHeight:19,paddingHorizontal:8,paddingVertical:1},
 resultButton:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
 error:{color:colors.foreground,fontSize:12,lineHeight:20},
}));

export const ToolContent=React.memo(Content,(a,b)=>a.quiet===b.quiet&&a.name===b.name&&a.content===b.content&&a.result?.status===b.result?.status&&a.result?.isError===b.result?.isError&&a.result?.content===b.result?.content&&a.result?.nested===b.result?.nested);
