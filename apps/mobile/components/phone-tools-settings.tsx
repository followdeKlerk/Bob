import React,{useState} from 'react';
import {StyleSheet,View} from 'react-native';
import {Smartphone,ShieldCheck,RefreshCw,ChevronDown,ChevronRight,Check,AlertCircle,Info} from 'lucide-react-native';
import {Text} from './app-text';
import {SettingsGroup,SettingsRow} from './section-ui';
import {TouchTarget} from './touch-target';
import {themed,useTheme,useThemedValue} from '../theme';
import {phoneToolsReadiness} from '../connection-diagnostics';
import type {PhoneToolsState} from '../phone-tools';

export function PhoneToolsSettings({state}:{state:PhoneToolsState}){
 const {colors}=useTheme(),styles=useThemedValue(stylesTheme),[showHelp,setShowHelp]=useState(false);
 const Chevron=showHelp?ChevronDown:ChevronRight;
 const readiness=phoneToolsReadiness(state);
 return <SettingsGroup title="Phone tools">
  <SettingsRow title="Phone tools" label={state.enabled?'Disable phone tools':'Enable phone tools'} icon={Smartphone} value={state.enabled?'On · foreground only':'Off · foreground only'} checked={state.enabled} loading={state.busy} disabled={!state.supported} onPress={()=>void state.toggle()}/>
  {(state.enabled||readiness.tone==='warning')&&<View testID="phone-tools-readiness" style={styles.readiness}>
   <View style={styles.header}>
    <Text typography="ui" style={[styles.badge,readiness.tone==='ok'&&{color:colors.accent},readiness.tone==='warning'&&{color:colors.danger}]}>{readiness.badge}</Text>
   </View>
   <Text typography="ui" style={styles.summary}>{readiness.summary}</Text>
   {readiness.permissionItems&&<View style={styles.permissions}>
    {readiness.permissionItems.map(item=><View key={item.key} style={styles.permissionItem}>
     {item.granted?<Check size={13} color={colors.accent}/>:<AlertCircle size={13} color={colors.muted}/>}
     <Text typography="ui" style={[styles.permissionText,item.granted&&{color:colors.foreground}]}>{item.label}: {item.granted?'Allowed':'Not allowed'}</Text>
    </View>)}
   </View>}
   {!!readiness.nextStep&&<Text typography="ui" style={styles.nextStep}>{readiness.nextStep}</Text>}
  </View>}
  <Text typography="ui" style={styles.caption}>Enabling requests calendar, contacts and camera permissions. The connected workstation can run phone actions without asking for each command while Bob is open in the foreground. Requested phone data and action results go to the configured model and may remain in chat history.</Text>
  {state.supported&&<SettingsRow title="Android permissions" label="Request phone tools permissions" icon={ShieldCheck} value={state.permissions} disabled={state.busy} onPress={()=>void state.requestPermissions()}/>}
  <Text typography="ui" style={styles.caption}>Denied permissions affect only related tools.</Text>
  {state.supported&&<SettingsRow title="Refresh status" label="Refresh phone tools status" icon={RefreshCw} disabled={state.busy} onPress={()=>void state.refresh()}/>}
  <TouchTarget accessibilityRole="button" accessibilityLabel="About phone tools" accessibilityState={{expanded:showHelp}} onPress={()=>setShowHelp(value=>!value)} style={styles.helpToggle}>
   <View pointerEvents="none" style={styles.helpIcon}><Info size={19} color={colors.foreground}/></View>
   <Text typography="ui" style={styles.helpTitle}>About phone tools</Text><Chevron size={18} color={colors.muted}/>
  </TouchTarget>
  {showHelp&&<Text typography="ui" style={styles.caption}>Some actions open Android’s own screens for calls, messages or sharing. Phone tools pause when Bob is backgrounded or the phone is locked; Keep connected does not change this.</Text>}
  {!state.supported&&<Text typography="ui" style={styles.caption}>Phone tools require the updated Android app.</Text>}
  {!!state.error&&<Text typography="ui" accessibilityLiveRegion="polite" style={[styles.caption,{color:colors.foreground}]}>{state.error}</Text>}
 </SettingsGroup>;
}

const stylesTheme=themed(({colors})=>StyleSheet.create({
 readiness:{borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.subtle,paddingVertical:10,gap:6},
 header:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap'},
 badge:{fontSize:13,lineHeight:19,fontWeight:'600',color:colors.foreground},
 summary:{fontSize:13,lineHeight:20,color:colors.foreground},
 permissions:{flexDirection:'row',flexWrap:'wrap',columnGap:12,rowGap:4},
 permissionItem:{flexDirection:'row',alignItems:'center',gap:5},
 permissionText:{fontSize:12,lineHeight:18,color:colors.muted},
 nextStep:{fontSize:12,lineHeight:18,color:colors.muted},
 caption:{color:colors.muted,fontSize:13,lineHeight:20,paddingBottom:12},
 helpToggle:{minHeight:52,flexDirection:'row',alignItems:'center',gap:12,paddingVertical:11,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.subtle},
 helpIcon:{width:24,height:24,alignItems:'center',justifyContent:'center',flexShrink:0},
 helpTitle:{color:colors.foreground,fontSize:16,lineHeight:24,flex:1},
}));
