import React from 'react';
import {View} from 'react-native';
import {AttachmentStrip} from './attachment-strip';
import {AttachmentThumbnail} from './attachment-thumbnail';
import type {ImageStackItem} from './image-attachment-stack';

type Props={children?:React.ReactNode;images:readonly ImageStackItem[];onOpen:(image:ImageStackItem)=>void;onDetails?:(image:ImageStackItem)=>void;active?:boolean};
/** Owner images share the existing message bubble, without card chrome. */
export function ImageAttachmentStrip({images,onOpen,onDetails,active=true,children}:Props){
 return <AttachmentStrip>{images.map((image,index)=><View key={image.id}>
  <AttachmentThumbnail plain name={image.name} mime="image/*" source={image.source} openLabel={`Open ${image.name}, image ${index+1} of ${images.length}`} disabled={!active} onOpen={()=>onOpen(image)} onDetails={onDetails?()=>onDetails(image):undefined}/>
 </View>)}{children}</AttachmentStrip>;
}
