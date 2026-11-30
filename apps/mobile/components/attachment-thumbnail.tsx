import {Text} from './app-text';
import React,{useEffect,useState} from 'react';
import {Image,Pressable,StyleSheet,View,type ImageSourcePropType} from 'react-native';
import {Download,FileText,Info,X,File,FileArchive,FileCode,FileSpreadsheet,FileVideo,FileAudio,FileImage,FileType,Package,Presentation} from 'lucide-react-native';
import {attachmentType,type AttachmentKind} from './attachment-type';
import {readBackendCredential} from '../backend-credential';
import {themed,useTheme,useThemedValue} from '../theme';

function formatByteSize(bytes?:number):string|undefined{
 if(typeof bytes!=='number'||!Number.isFinite(bytes)||bytes<=0)return undefined;
 if(bytes<1024)return `${bytes} B`;
 if(bytes<1024*1024)return `${(bytes/1024).toFixed(bytes<10240?1:0)} KB`;
 return `${(bytes/(1024*1024)).toFixed(1)} MB`;
}

const icons:Record<AttachmentKind,typeof FileText>={image:FileImage,audio:FileAudio,video:FileVideo,apk:Package,pdf:FileType,text:FileText,code:FileCode,archive:FileArchive,document:FileText,sheet:FileSpreadsheet,slides:Presentation,file:File};

export type DraftAttachment={id:string;uri:string;name:string;mime:string;drawingData?:string};
export function AttachmentThumbnail({name,mime,size,source,onOpen,openLabel,onRemove,onDetails,onSave,hideFilename=false,disabled=false,plain=false,sizeVariant='compact'}:{name:string;mime:string;size?:number;source?:ImageSourcePropType;onOpen?:()=>void;openLabel?:string;onRemove?:()=>void;onDetails?:()=>void;onSave?:()=>void;hideFilename?:boolean;disabled?:boolean;plain?:boolean;sizeVariant?:'compact'|'single'|'strip'}) {
 const {colors}=useTheme();
 const styles=useThemedValue(stylesTheme);

 const type=attachmentType(name,mime),TypeIcon=icons[type.kind]??FileText;
 const [failed,setFailed]=useState(false);
 useEffect(()=>setFailed(false),[source]);
 const sizeLabel=formatByteSize(size);
 const fileCard=!hideFilename&&!plain&&type.kind!=='image'&&!onRemove&&size!==undefined;
 if(fileCard){
  const subtitle=sizeLabel?`${type.badge} · ${sizeLabel}`:type.badge;
  return <View style={styles.fileCardRow}>
   <Pressable accessibilityRole={onOpen?'button':'image'} accessibilityLabel={openLabel??(onOpen?`Open ${name}`:name)} onPress={onOpen} disabled={disabled||!onOpen} accessibilityState={{disabled:disabled||!onOpen}} style={styles.fileCard}>
    <View style={styles.fileIcon}><TypeIcon size={22} color={colors.foreground}/></View>
    <View style={styles.fileMeta}>
     <Text numberOfLines={1} style={styles.fileName}>{name}</Text>
     <Text numberOfLines={1} style={styles.fileSubtitle}>{subtitle}</Text>
    </View>
   </Pressable>
   {(onDetails||onSave)&&<View style={styles.actions} testID="attachment-actions">
    {onDetails&&<Pressable accessibilityRole="button" accessibilityLabel={`Attachment details: ${name}`} onPress={onDetails} disabled={disabled} accessibilityState={{disabled}} style={styles.details}><Info size={15} color={colors.muted}/></Pressable>}
    {onSave&&<Pressable accessibilityRole="button" accessibilityLabel={`Save ${name}`} onPress={onSave} disabled={disabled} accessibilityState={{disabled}} style={styles.details}><Download size={15} color={colors.muted}/></Pressable>}
   </View>}
  </View>;
 }
 const previewStyle=plain?(sizeVariant==='single'?styles.singlePreview:sizeVariant==='strip'?styles.stripPreview:styles.plainPreview):styles.preview;
 const tileStyle=plain?(sizeVariant==='single'?styles.singleTile:sizeVariant==='strip'?styles.stripTile:styles.plainTile):styles.tile;
 return <View style={tileStyle}>
  <Pressable accessibilityRole={onOpen?'button':'image'} accessibilityLabel={openLabel??(hideFilename?(onOpen?'Open attachment':'Attachment'):onOpen?`Open ${name}`:name)} onPress={onOpen} disabled={disabled||!onOpen} accessibilityState={{disabled:disabled||!onOpen}} style={previewStyle}>
   {type.kind==='image'&&source&&!failed?<Image source={source} resizeMode="cover" resizeMethod="resize" style={styles.image} onError={()=>setFailed(true)}/>:<View style={styles.fallback}><TypeIcon size={26} color={colors.foreground}/><Text style={styles.badge}>{type.badge}</Text>{!hideFilename&&<Text numberOfLines={2} style={styles.label}>{name}</Text>}</View>}
  </Pressable>
  {(onDetails||onSave)&&(plain?<View style={styles.overlayActions} testID="attachment-actions">
   {onDetails&&<Pressable accessibilityRole="button" accessibilityLabel={`Attachment details: ${name}`} onPress={onDetails} disabled={disabled} accessibilityState={{disabled}} hitSlop={8} style={styles.overlayButton}><Info size={14} color={colors.foreground}/></Pressable>}
   {onSave&&<Pressable accessibilityRole="button" accessibilityLabel={`Save ${name}`} onPress={onSave} disabled={disabled} accessibilityState={{disabled}} hitSlop={8} style={styles.overlayButton}><Download size={14} color={colors.foreground}/></Pressable>}
  </View>:<View style={styles.actions} testID="attachment-actions">
   {onDetails&&<Pressable accessibilityRole="button" accessibilityLabel={`Attachment details: ${name}`} onPress={onDetails} disabled={disabled} accessibilityState={{disabled}} style={styles.details}><Info size={15} color={colors.muted}/></Pressable>}
   {onSave&&<Pressable accessibilityRole="button" accessibilityLabel={`Save ${name}`} onPress={onSave} disabled={disabled} accessibilityState={{disabled}} style={styles.details}><Download size={15} color={colors.muted}/></Pressable>}
  </View>)}
  {onRemove&&<Pressable accessibilityRole="button" accessibilityLabel={`Remove ${name}`} accessibilityState={{disabled}} disabled={disabled} onPress={onRemove} style={styles.remove}><View style={styles.removeCircle}><X size={18} color={colors.foreground}/></View></Pressable>}
 </View>;
}
export function SentAttachmentThumbnail({backend,artifact,onOpen,openLabel,onDetails,onSave,hideFilename=false}:{backend:{backendId:string;endpoint:string};artifact:{id:string;conversationId:number;name:string;mime:string;size?:number};onOpen:()=>void;openLabel?:string;onDetails?:()=>void;onSave?:()=>void;hideFilename?:boolean}) {
 const styles=useThemedValue(stylesTheme);

 const [source,setSource]=useState<ImageSourcePropType>();
 useEffect(()=>{
  let cancelled=false;setSource(undefined);
  if(attachmentType(artifact.name,artifact.mime).kind==='image')void readBackendCredential(backend.backendId).then(credential=>{
   if(!cancelled&&credential)setSource({uri:`${backend.endpoint}/v1/chats/${artifact.conversationId}/artifacts/${artifact.id}`,headers:{Authorization:`Bearer ${credential.password}`,'x-bob-backend':backend.backendId}});
  }).catch(()=>{});
  return ()=>{cancelled=true;};
 },[backend.backendId,backend.endpoint,artifact.id,artifact.conversationId,artifact.mime,artifact.name]);
 return <View style={styles.sentRow}>
  <AttachmentThumbnail name={artifact.name} mime={artifact.mime} size={artifact.size} source={source} onOpen={onOpen} openLabel={openLabel} onDetails={onDetails} onSave={onSave} hideFilename={hideFilename}/>
 </View>;
}
const stylesTheme=themed(({colors,menuChrome})=>StyleSheet.create({
 tile:{width:96,minHeight:136,position:'relative',alignItems:'center'},
 plainTile:{width:96,position:'relative'},
 singleTile:{width:220,maxWidth:'100%',position:'relative'},
 stripTile:{width:128,position:'relative'},
 sentRow:{alignSelf:'flex-start',maxWidth:'100%'},
 fileCardRow:{flexDirection:'row',alignItems:'center',gap:2,maxWidth:'100%'},
 fileCard:{...menuChrome.card,flexDirection:'row',alignItems:'center',gap:10,paddingHorizontal:12,paddingVertical:10,minHeight:56,maxWidth:240,backgroundColor:colors.surface,flexShrink:1},
 fileIcon:{width:36,height:36,borderRadius:10,backgroundColor:colors.iconSurface,alignItems:'center',justifyContent:'center',flexShrink:0},
 fileMeta:{flexShrink:1,minWidth:0,gap:2},
 fileName:{fontSize:14,lineHeight:19,fontWeight:'500',color:colors.foreground},
 fileSubtitle:{fontSize:11,lineHeight:16,color:colors.muted},
 actions:{flexDirection:'row',alignItems:'center',justifyContent:'center'},
 overlayActions:{position:'absolute',top:6,right:6,flexDirection:'row',alignItems:'center',gap:6},
 overlayButton:{width:28,height:28,borderRadius:14,alignItems:'center',justifyContent:'center',backgroundColor:colors.surface,borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,opacity:0.92},
 preview:{...menuChrome.card,width:96,height:112,overflow:'hidden',backgroundColor:colors.surface},
 plainPreview:{width:96,height:112,borderRadius:14,overflow:'hidden',borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,backgroundColor:colors.surface},
 singlePreview:{width:220,height:176,maxWidth:'100%',borderRadius:14,overflow:'hidden',borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,backgroundColor:colors.surface},
 stripPreview:{width:128,height:128,borderRadius:14,overflow:'hidden',borderWidth:StyleSheet.hairlineWidth,borderColor:colors.border,backgroundColor:colors.surface},
 details:{width:48,height:48,alignItems:'center',justifyContent:'center',marginTop:0},
 image:{width:'100%',height:'100%'},
 fallback:{flex:1,alignItems:'center',justifyContent:'center',padding:8,gap:6},
 badge:{fontSize:12,fontWeight:'700',color:colors.foreground,textAlign:'center'},
 label:{fontSize:11,color:colors.foreground,textAlign:'center'},
 remove:{position:'absolute',top:-4,right:-4,width:44,height:44,alignItems:'center',justifyContent:'center'},
 removeCircle:{width:28,height:28,borderRadius:14,alignItems:'center',justifyContent:'center',backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border},
}));
