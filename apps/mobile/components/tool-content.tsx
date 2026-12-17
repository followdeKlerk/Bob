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

const SENSITIVE_KEY_RE=/secret|token|password|passwd|api[_-]?key|authorization|auth|cookie|credential|private[_-]?key|bearer|session[_-]?id/i;
const DIFF_ARG_KEYS=new Set(['oldText','newText','old_string','new_string','Target','Replacement']);
type ArgSummaryItem={label:string;value:string};

function redactInlineSecrets(value:string):string{
 return value
  .replace(/\b(Bearer\s+)\S+/gi,'$1[Redacted]')
  .replace(/([?&](?:token|key|secret|auth|password|api_key)=)[^&\s]+/gi,'$1[Redacted]');
}

function formatArgLabel(key:string):string{
 if(key==='url'||key==='URL')return 'URL';
 if(key==='file_path'||key==='path'||key==='Path')return 'Path';
 const spaced=key.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replaceAll('_',' ').trim();
 return spaced?spaced[0].toUpperCase()+spaced.slice(1).toLowerCase():key;
}

function formatArgValue(key:string,value:unknown):string|undefined{
 if(value===undefined||value===null)return undefined;
 if(SENSITIVE_KEY_RE.test(key))return '[Redacted]';
 if(typeof value==='string'){
  const trimmed=redactInlineSecrets(value).trim();
  if(!trimmed)return undefined;
  const lines=trimmed.split('\n');
  const first=lines[0].replace(/\s+/g,' ').trim();
  const bounded=first.length>140?`${first.slice(0,137)}…`:first;
  return lines.length>1?`${bounded} (+${lines.length-1} ${lines.length-1===1?'line':'lines'})`:bounded;
 }
 if(typeof value==='number'||typeof value==='boolean')return String(value);
 if(Array.isArray(value))return `${value.length} ${value.length===1?'item':'items'}`;
 if(typeof value==='object'){
  const count=Object.keys(value as Record<string,unknown>).length;
  return `${count} ${count===1?'field':'fields'}`;
 }
 return undefined;
}

function summarizeToolArguments(content:string,hasDiff:boolean):ArgSummaryItem[]|undefined{
 try{
  const parsed=JSON.parse(content);
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return undefined;
  const entries=Object.entries(parsed as Record<string,unknown>);
  const items:ArgSummaryItem[]=[];
  let omitted=0;
  for(const [key,value] of entries){
   if(hasDiff&&DIFF_ARG_KEYS.has(key))continue;
   const formatted=formatArgValue(key,value);
   if(!formatted)continue;
   if(items.length<6){
    items.push({label:formatArgLabel(key),value:formatted});
   }else{
    omitted++;
   }
  }
  if(omitted>0){
   items.push({label:'More',value:`+${omitted} more ${omitted===1?'field':'fields'}`});
  }
  return items;
 }catch{
  return undefined;
 }
}

/** Compact single-line activity; readable summary by default with original arguments and output expandable. */
function Content({name,content,result}:{name:string;content:string;result?:LinkedResult;quiet?:boolean}){
 const {colors,scheme}=useTheme();
 const styles=useThemedValue(stylesTheme);
 const tones=activityTones[scheme];

 const [open,setOpen]=useState(false),[rawArgsOpen,setRawArgsOpen]=useState(false),[resultOpen,setResultOpen]=useState(false);
 const resultText=!open||result?.content===undefined?'Result not available yet.':toolText(result.content);
 const presentation=toolPresentation(name,content),preview=open&&result?toolResultPreview(result.content,!!result.isError):undefined;
 const argDiff=open?extractToolDiff(content):undefined;
 const argSummary=open?summarizeToolArguments(content,!!argDiff):undefined;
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
   {argSummary!==undefined?(
    <>
     {argSummary.length>0&&<View testID="tool-arg-summary" style={styles.summaryList}>
      {argSummary.map((item,index)=>(
       <View key={`${item.label}-${index}`} style={styles.summaryRow}>
        <Text style={styles.summaryKey}>{item.label}</Text>
        <Text style={styles.summaryValue}>{item.value}</Text>
       </View>
      ))}
     </View>}
     <Pressable accessibilityRole="button" accessibilityLabel={`Tool arguments: ${name}`} accessibilityState={{expanded:rawArgsOpen}} onPress={()=>setRawArgsOpen(!rawArgsOpen)} style={styles.resultButton}>
      <Text style={styles.summary}>{rawArgsOpen?'Hide raw arguments':'Show raw arguments'}</Text>
      {rawArgsOpen?<ChevronDown size={18} color={colors.muted}/>:<ChevronRight size={18} color={colors.muted}/>}
     </Pressable>
     {rawArgsOpen&&<>
      <View style={styles.row}><Text style={styles.label}>Raw arguments</Text><CopyAction text={content} label={`Copy tool content: ${name}`}/></View>
      <Text typography="mono" selectable style={styles.code}>{pretty(content)}</Text>
     </>}
    </>
   ):(
    <>
     <View style={styles.row}><Text style={styles.label}>Arguments</Text><CopyAction text={content} label={`Copy tool content: ${name}`}/></View>
     <Text typography="mono" selectable style={styles.code}>{pretty(content)}</Text>
    </>
   )}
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
const stylesTheme=themed(({colors})=>StyleSheet.create({
 card:{minWidth:0},
 label:{color:colors.muted,fontSize:11,lineHeight:18,flexShrink:1},
 summary:{color:colors.body,fontSize:13,lineHeight:21,flexShrink:1},
 output:{color:colors.muted,fontSize:12,lineHeight:20},
 details:{paddingLeft:12,paddingBottom:10,gap:8},
 row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
 code:{fontFamily:APP_MONO_FONT_FAMILY,color:colors.body,fontSize:12,lineHeight:20},
 summaryList:{gap:4},
 summaryRow:{flexDirection:'row',flexWrap:'wrap',alignItems:'baseline',columnGap:8,rowGap:2},
 summaryKey:{color:colors.muted,fontSize:11,lineHeight:18,fontWeight:'600'},
 summaryValue:{color:colors.body,fontSize:12,lineHeight:19,flexShrink:1},
 diffBox:{borderRadius:8,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,backgroundColor:colors.surface,overflow:'hidden',paddingVertical:4},
 diffPath:{fontFamily:APP_MONO_FONT_FAMILY,color:colors.muted,fontSize:11,lineHeight:18,paddingHorizontal:8,paddingBottom:4},
 diffLine:{fontFamily:APP_MONO_FONT_FAMILY,color:colors.body,fontSize:12,lineHeight:19,paddingHorizontal:8,paddingVertical:1},
 resultButton:{minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
 error:{color:colors.foreground,fontSize:12,lineHeight:20},
}));

export const ToolContent=React.memo(Content,(a,b)=>a.quiet===b.quiet&&a.name===b.name&&a.content===b.content&&a.result?.status===b.result?.status&&a.result?.isError===b.result?.isError&&a.result?.content===b.result?.content&&a.result?.nested===b.result?.nested);
