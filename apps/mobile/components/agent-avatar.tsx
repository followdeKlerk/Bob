import React,{useState} from 'react';
import {Image,View} from 'react-native';
import {UserRound} from 'lucide-react-native';
import {useTheme} from '../theme';
import {safeAgentPhoto} from '../agent-photo';

/** Built-in Bob is explicit, never inferred from a user-editable name. */
export function AgentAvatar({photo,bob=false,size=48,label}:{photo?:string|null;bob?:boolean;size?:number;label?:string}){
 const {colors}=useTheme();const [failed,setFailed]=useState<unknown>();
 const uri=safeAgentPhoto(photo)?photo:undefined;
 const source=uri?{uri}:bob?require('../assets/bob-agent.png'):undefined;
 const key=uri??(bob?'bob':undefined);
 return <View testID="agent-avatar" accessible={!!label} accessibilityRole={label?'image':undefined} accessibilityLabel={label} style={{width:size,height:size,borderRadius:size/2,overflow:'hidden',backgroundColor:colors.surface,alignItems:'center',justifyContent:'center'}}>
  {source&&failed!==key?<Image testID="agent-picture" accessible={false} source={source} resizeMode="cover" onError={()=>setFailed(key)} style={{width:size,height:size,borderRadius:size/2}}/>:<UserRound testID="agent-picture-fallback" accessible={false} size={size*.5} color={colors.muted}/>}
 </View>;
}
