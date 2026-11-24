import React,{useMemo,useSyncExternalStore} from 'react';
import {View} from 'react-native';
import Svg,{Circle} from 'react-native-svg';
import {Text} from './app-text';
import {AttachmentThumbnail} from './attachment-thumbnail';
import {AttachmentStrip} from './attachment-strip';
import {attachmentType} from './attachment-type';
import {attachmentProgress,type AttachmentProgress} from '../attachment-upload-progress';
import type {OutgoingMessage} from '../message-outbox';
import {useTheme} from '../theme';

export function attachmentTransferLabel(progress:AttachmentProgress|undefined,item:OutgoingMessage){
 if(item.rejected)return progress?.stage==='uploaded'?'Uploaded · message not sent':'Not sent';
 if(item.admitted)return 'Uploaded · awaiting delivery';
 if(progress?.stage==='uploaded')return 'Uploaded · awaiting send';
 if(progress?.stage==='failed')return 'Transfer interrupted · waiting to retry';
 if(progress?.stage==='confirming')return 'Confirming upload';
 if(progress?.stage==='uploading')return progress.total?`Uploading ${Math.min(100,Math.floor((progress.bytes??0)/progress.total*100))}%`:'Uploading';
 return 'Waiting to upload';
}
function OutgoingAttachment({item,file}:{item:OutgoingMessage;file:OutgoingMessage['files'][number]}){
 const {colors}=useTheme();
 const source=useMemo(()=>({uri:file.uri}),[file.uri]);
 const progress=useSyncExternalStore(attachmentProgress.subscribe,()=>attachmentProgress.get(item,file.id));
 const label=attachmentTransferLabel(progress,item);
 const transferring=!item.rejected&&!item.admitted&&progress?.stage==='uploading';
 const percent=transferring&&progress?.total?Math.min(100,Math.floor((progress.bytes??0)/progress.total*100)):undefined;
 const finished=item.admitted||progress?.stage==='uploaded';
 const failed=item.rejected||progress?.stage==='failed';
 const circumference=2*Math.PI*7;
 return <View testID={`outgoing-attachment-${file.id}`} style={{width:136,gap:4}}>
  <AttachmentThumbnail name={file.name} mime={file.mime} source={source} plain={attachmentType(file.name,file.mime).kind==='image'}/>
  <View accessible accessibilityRole="progressbar" accessibilityLabel={`${file.name}: ${label}`} accessibilityValue={percent===undefined?{text:label}:{min:0,max:100,now:percent,text:label}} style={{flexDirection:'row',gap:6,alignItems:'center',minHeight:48}}>
   {/* Static indeterminate arc: no JS polling, animation, or reduced-motion exception. */}
   <Svg width={20} height={20} accessible={false}>
    <Circle cx={10} cy={10} r={7} fill="none" stroke={colors.bubbleMuted} strokeWidth={2} opacity={0.25}/>
    <Circle cx={10} cy={10} r={7} fill="none" stroke={colors.bubbleMuted} strokeWidth={2} strokeLinecap="round" strokeDasharray={`${circumference*(finished||failed?1:percent===undefined?0.25:percent/100)} ${circumference}`} rotation={-90} origin="10, 10"/>
   </Svg>
   <Text style={{flex:1,color:colors.bubbleMuted,fontSize:11,lineHeight:16}}>{label}</Text>
  </View>
 </View>;
}
/** Only optimistic rows call this. Already projected remote artifacts win, even
 * if their user-message receipt has not reached this history window yet. */
export function OutgoingAttachments({item,remoteArtifactIds=[],inline=false}:{item:OutgoingMessage;remoteArtifactIds?:readonly string[];inline?:boolean}){
 const files=item.files.filter(file=>!remoteArtifactIds.includes(file.id));
 const previews=files.map(file=><OutgoingAttachment key={file.id} item={item} file={file}/>);
 return !files.length?null:inline?<>{previews}</>:<AttachmentStrip>{previews}</AttachmentStrip>;
}
