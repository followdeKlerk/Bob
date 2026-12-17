import {Text} from './app-text';
import React,{useState} from 'react';
import {StyleSheet,View} from 'react-native';
import {ChatMarkdown} from './chat-markdown';
import {ActionRow,CopyAction} from './message-actions';
import {SpeechAction} from './speech-action';
import {ToolContent} from './tool-content';
import {CompactActivityRow} from './compact-activity-row';
import {ActivityDisclosure} from './activity-disclosure';
import {replyText} from '../reply-text';
import {CHAT_CONTENT_GAP} from '../tool-presentation';
import type {LinkedResult} from '../tool-results';
import {ChatBubble,needsWideBubble} from './chat-bubble';
import {themed,useThemedValue} from '../theme';

type Group=
 |{kind:'text';text:string;key:number}
 |{kind:'block';block:any;key:number}
 |{kind:'toolGroup';blocks:{block:any;key:number}[];key:string};

function ReasoningAccordion({text}:{text:string}){
 const styles=useThemedValue(stylesTheme);
 const [open,setOpen]=useState(false);
 return <View testID="model-reasoning-accordion" style={styles.reasoning}>
  <CompactActivityRow title="Reasoning" detail={open?'Hide thought process':'Tap to inspect'} status="completed" accessibilityLabel="Model reasoning" expanded={open} onPress={()=>setOpen(value=>!value)}/>
  {open&&<ActivityDisclosure style={styles.reasoningBody}>
   <Text selectable style={styles.reasoningText}>{text}</Text>
  </ActivityDisclosure>}
 </View>;
}

function ToolGroupAccordion({blocks,quietTools,results}:{blocks:{block:any;key:number}[];quietTools:boolean;results?:Map<string,LinkedResult>}){
 const styles=useThemedValue(stylesTheme);
 const [open,setOpen]=useState(false);
 const failedCount=blocks.filter(({block})=>{
  const r=results?.get(block.id);
  return !!r?.isError||['failed','error'].includes(r?.status??'');
 }).length;
 const runningCount=blocks.filter(({block})=>{
  const r=results?.get(block.id);
  return r?.status==='running'||r?.status==='pending';
 }).length;
 const status=failedCount>0?'Failed':runningCount>0?'Running':'Completed';
 const names=[...new Set(blocks.map(({block})=>String(block.name??'Tool').replace(/^functions\./,'')))];
 const detail=names.slice(0,3).join(', ')+(names.length>3?` +${names.length-3}`:'');
 return <View testID="model-tool-group">
  <CompactActivityRow title={`Used ${blocks.length} tools`} detail={detail} status={status} count={blocks.length} accessibilityLabel={`Tool group: ${blocks.length} tools`} expanded={open} onPress={()=>setOpen(value=>!value)}/>
  {open&&<ActivityDisclosure style={styles.groupBody}>
   {blocks.map(({block,key})=><ToolContent key={block.id??key} quiet={quietTools} name={block.name??'Tool'} content={JSON.stringify(block.arguments)??''} result={results?.get(block.id)}/>)}
  </ActivityDisclosure>}
 </View>;
}

function Content({value,results,showTools=true,showReasoning=true,quietTools=false,speakable=true,bubbleText=false,streaming=false}:{value:unknown;results?:Map<string,LinkedResult>;showTools?:boolean;showReasoning?:boolean;quietTools?:boolean;speakable?:boolean;bubbleText?:boolean;streaming?:boolean}){
 const rawGroups:({kind:'text';text:string;key:number}|{kind:'block';block:any;key:number})[]=[];
 const thinkingParts:string[]=[];
 const blocks=Array.isArray(value)?value:[{type:'text',text:replyText(value)}];
 for(const [index,block] of blocks.entries()){
  if(block?.type==='thinking'){
   if(typeof block.thinking==='string'&&block.thinking.trim())thinkingParts.push(block.thinking.trim());
   continue;
  }
  if(block?.type==='redactedThinking'||(!showTools&&block?.type==='toolCall'))continue;
  if(block?.type==='text'){
   if(!replyText(block.text))continue;
   const last=rawGroups[rawGroups.length-1];
   if(last?.kind==='text')last.text+='\n'+block.text;
   else rawGroups.push({kind:'text',text:block.text,key:index});
  }else rawGroups.push({kind:'block',block,key:index});
 }
 if(!rawGroups.length)return null;
 // Collapse 3+ consecutive settled tool calls into a single expandable summary row.
 const groups:Group[]=[];
 let i=0;
 while(i<rawGroups.length){
  const item=rawGroups[i]!;
  if(!streaming&&item.kind==='block'&&item.block?.type==='toolCall'){
   let j=i;
   while(j<rawGroups.length&&rawGroups[j]!.kind==='block'&&(rawGroups[j] as {block:any}).block?.type==='toolCall')j++;
   if(j-i>=3){
    const slice=rawGroups.slice(i,j) as {kind:'block';block:any;key:number}[];
    groups.push({kind:'toolGroup',blocks:slice.map(entry=>({block:entry.block,key:entry.key})),key:`tools-${slice[0]!.block?.id??slice[0]!.key}`});
    i=j;
    continue;
   }
  }
  groups.push(item);
  i++;
 }
 const thinkingText=thinkingParts.join('\n\n');
 return <View>
  {showReasoning&&!!thinkingText&&<ReasoningAccordion text={thinkingText}/>}
  {groups.map((group,index)=>{
   const previous=groups[index-1];
   const tool=(item:Group|undefined)=>item?.kind==='toolGroup'||(item?.kind==='block'&&item.block?.type==='toolCall');
   const gap=index>0&&!(tool(previous)&&tool(group))?CHAT_CONTENT_GAP:0;
   const key=group.kind==='block'?group.block?.id??group.key:group.key;
   let body:React.ReactNode;
   if(group.kind==='text'){
    const text=<ChatMarkdown text={group.text} streaming={streaming} linkPreviews={bubbleText}/>;
    body=<View style={{gap:0}}>{bubbleText?<ChatBubble wide={needsWideBubble(group.text)}>{text}</ChatBubble>:text}<ActionRow><CopyAction text={group.text}/>{speakable&&<SpeechAction text={group.text}/>}</ActionRow></View>;
   }else if(group.kind==='toolGroup'){
    body=<ToolGroupAccordion blocks={group.blocks} quietTools={quietTools} results={results}/>;
   }else{
    const block=group.block;
    body=block?.type==='toolCall'?<ToolContent quiet={quietTools} name={block.name??'Tool'} content={JSON.stringify(block.arguments)??''} result={results?.get(block.id)}/>:<Text selectable style={{fontSize:15,lineHeight:26}}>{JSON.stringify(block)}</Text>;
   }
   return <View key={key} testID={`model-group-${key}`} style={{paddingTop:gap}}>{body}</View>;
  })}
 </View>;
}

const stylesTheme=themed(({colors})=>StyleSheet.create({
 reasoning:{marginBottom:4},
 reasoningBody:{paddingLeft:21,paddingBottom:10},
 reasoningText:{color:colors.muted,fontSize:13,lineHeight:21},
 groupBody:{paddingLeft:12,paddingBottom:4},
}));

export const ModelContent=React.memo(Content,(before,after)=>{
 if(before.speakable!==after.speakable||before.bubbleText!==after.bubbleText||before.streaming!==after.streaming)return false;
 if(before.value!==after.value||before.showTools!==after.showTools||before.showReasoning!==after.showReasoning||before.quietTools!==after.quietTools)return false;
 if(after.showTools===false)return true;
 if(before.results===after.results)return true;
 if(!Array.isArray(before.value))return true;
 for(const block of before.value)if(block?.type==='toolCall'){
  const a=before.results?.get(block.id),b=after.results?.get(block.id);
  if(a?.status!==b?.status||a?.isError!==b?.isError||a?.content!==b?.content||a?.nested!==b?.nested)return false;
 }
 return true;
});
