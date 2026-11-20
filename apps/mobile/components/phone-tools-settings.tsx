import React,{useState} from 'react';
import {Smartphone,ShieldCheck,RefreshCw,ChevronDown,ChevronRight} from 'lucide-react-native';
import {Text} from './app-text';
import {SettingsGroup,SettingsRow} from './section-ui';
import {TouchTarget} from './touch-target';
import {useTheme} from '../theme';
import type {PhoneToolsState} from '../phone-tools';

export function PhoneToolsSettings({state}:{state:PhoneToolsState}){
 const {colors}=useTheme(),[showHelp,setShowHelp]=useState(false);
 const caption={color:colors.muted,fontSize:13,lineHeight:20,paddingBottom:12};
 const Chevron=showHelp?ChevronDown:ChevronRight;
 return <SettingsGroup title="Phone tools">
  <SettingsRow title="Phone tools" label={state.enabled?'Disable phone tools':'Enable phone tools'} icon={Smartphone} value={state.enabled?'On · foreground only':'Off · foreground only'} checked={state.enabled} loading={state.busy} disabled={!state.supported} onPress={()=>void state.toggle()}/>
  <Text typography="ui" style={caption}>Personal prototype: the connected backend can run phone actions without asking for each command, only while Bob is open in the foreground.</Text>
  <Text typography="ui" style={caption}>Enabling requests calendar, contacts and camera permissions. Requested phone data and action results go to the connected backend and its configured model, and may remain in chat history. Enable only for a backend and model you trust.</Text>
  {state.supported&&<SettingsRow title="Android permissions" label="Request phone tools permissions" icon={ShieldCheck} value={state.permissions} disabled={state.busy} onPress={()=>void state.requestPermissions()}/>}
  <Text typography="ui" style={caption}>Denied permissions affect only related tools.</Text>
  {state.supported&&<SettingsRow title="Refresh status" label="Refresh phone tools status" icon={RefreshCw} disabled={state.busy} onPress={()=>void state.refresh()}/>}
  <TouchTarget accessibilityRole="button" accessibilityLabel="About phone tools" accessibilityState={{expanded:showHelp}} onPress={()=>setShowHelp(value=>!value)} style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:12,paddingVertical:12}}>
   <Text typography="ui" style={{color:colors.foreground,fontSize:14,lineHeight:22,flex:1}}>About phone tools</Text><Chevron size={18} color={colors.muted}/>
  </TouchTarget>
  {showHelp&&<Text typography="ui" style={caption}>Some actions open Android’s own screens for calls, messages or sharing. Phone tools pause when Bob is backgrounded or the phone is locked; Keep connected does not change this.</Text>}
  {!state.supported&&<Text typography="ui" style={caption}>Phone tools require the updated Android app.</Text>}
  {!!state.error&&<Text typography="ui" accessibilityLiveRegion="polite" style={{...caption,color:colors.foreground}}>{state.error}</Text>}
 </SettingsGroup>;
}
