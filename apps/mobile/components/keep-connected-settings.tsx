import React,{useState} from 'react';
import {StyleSheet,View} from 'react-native';
import {Battery,Wifi,RefreshCw,ChevronDown,ChevronRight,Info} from 'lucide-react-native';
import {Text} from './app-text';
import {SettingsGroup,SettingsRow} from './section-ui';
import {TouchTarget} from './touch-target';
import {themed,useTheme,useThemedValue} from '../theme';
import type {KeepConnectedState} from '../keep-connected';
import type {WorkstationHealth} from '../connection-diagnostics';

const labels={off:'Off',connecting:'Connecting',connected:'Connected',reconnecting:'Offline · reconnecting',attention:'Needs attention'};

export function KeepConnectedSettings({state,workstation}:{state:KeepConnectedState;workstation?:{name?:string;health:WorkstationHealth}}){
 const {colors}=useTheme(),styles=useThemedValue(stylesTheme),[showHelp,setShowHelp]=useState(false),[showDetail,setShowDetail]=useState(false);
 const status=state.enabled?(state.status==='off'?'Paused · open a conversation to resume':labels[state.status]):labels.off;
 const Chevron=showHelp?ChevronDown:ChevronRight;
 const DetailChevron=showDetail?ChevronDown:ChevronRight;
 const ws=workstation?.health;
 return <>
  {workstation&&ws&&<SettingsGroup title="Workstation connection">
   <View testID="workstation-connection-card" style={styles.section}>
    <View style={styles.header}>
     <Text typography="ui" style={styles.name}>{workstation.name||'No workstation selected'}</Text>
     <Text typography="ui" style={[styles.badge,ws.tone==='ok'&&{color:colors.muted},ws.tone==='warning'&&{color:colors.danger}]}>{ws.badge}</Text>
    </View>
    <Text typography="ui" style={styles.summary}>{ws.summary}</Text>
    {!!ws.nextStep&&<Text typography="ui" style={styles.nextStep}>{ws.nextStep}</Text>}
    {!!ws.safeDetail&&<>
     <TouchTarget accessibilityRole="button" accessibilityLabel="Connection diagnostic details" accessibilityState={{expanded:showDetail}} onPress={()=>setShowDetail(value=>!value)} style={styles.detailToggle}>
      <Text typography="ui" style={styles.detailToggleText}>Diagnostic details</Text>
      <DetailChevron size={16} color={colors.muted}/>
     </TouchTarget>
     {showDetail&&<View style={styles.detailBox}>
      <Text typography="ui" style={styles.detailLine}>{`Category: ${ws.safeDetail}`}</Text>
      <Text typography="ui" style={styles.detailLine}>HTTPS pairing, Android Keep connected, and Terminal Mosh UDP (ports 60020–60027) are separate checks.</Text>
     </View>}
    </>}
   </View>
  </SettingsGroup>}
  <SettingsGroup title="Keep connected">
   <SettingsRow title="Keep connected" label={state.enabled?'Disable keep connected':'Enable keep connected'} icon={Wifi} value={status} valueLiveRegion="polite" checked={state.enabled} loading={state.busy} disabled={!state.supported||!state.enabled&&!state.canEnable} onPress={()=>void state.toggle()}/>
   <Text typography="ui" style={styles.caption}>Keeps the selected chat streaming in the background or while locked. Requires a persistent Android notification and uses more battery to keep the CPU awake. Phone tools still require Bob in the foreground.</Text>
   {state.supported&&!state.enabled&&!state.canEnable&&<Text typography="ui" style={styles.caption}>Select a workstation and open a conversation before enabling Keep connected.</Text>}
   {state.supported&&state.enabled&&state.status==='reconnecting'&&<Text typography="ui" style={styles.caption}>Next step: check Tailscale or your network on both devices, or tap Refresh status.</Text>}
   {state.supported&&<SettingsRow title="App & battery" label="Keep connected battery settings" icon={Battery} value={state.batteryRestricted?'Battery restrictions may apply':'Android battery optimization is off'} onPress={()=>void state.openBatterySettings()}/>}
   {state.supported&&<SettingsRow title="Refresh status" label="Refresh connection status" icon={RefreshCw} disabled={state.busy} onPress={()=>void state.refresh()}/>}
   <TouchTarget accessibilityRole="button" accessibilityLabel="Connection help" accessibilityState={{expanded:showHelp}} onPress={()=>setShowHelp(value=>!value)} style={styles.helpToggle}>
    <View pointerEvents="none" style={styles.helpIcon}><Info size={19} color={colors.foreground}/></View>
    <Text typography="ui" style={styles.helpTitle}>Connection help</Text><Chevron size={18} color={colors.muted}/>
   </TouchTarget>
   {showHelp&&<>
    <Text typography="ui" style={styles.caption}>Returning to Bob uses the stream already running, without a deliberate disconnect or fresh chat reload. The screen can still turn off.</Text>
    <Text typography="ui" style={styles.caption}>For better reliability, allow unrestricted background use for Bob and, if you use Tailscale, Tailscale too. Phone makers may have additional battery restrictions.</Text>
    <Text typography="ui" style={styles.caption}>Android, force-stop, a lost network or a stopped VPN can interrupt the stream. Real interruptions reconnect automatically. Reopen Bob if Android stops its process.</Text>
   </>}
   {!state.supported&&<Text typography="ui" style={styles.caption}>Keep connected requires the updated Android app.</Text>}
   {!!state.error&&<Text typography="ui" accessibilityLiveRegion="polite" style={[styles.caption,{color:colors.foreground}]}>{state.error}</Text>}
  </SettingsGroup>
 </>;
}

const stylesTheme=themed(({colors})=>StyleSheet.create({
 section:{paddingVertical:12,gap:6},
 header:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap'},
 name:{fontSize:14,lineHeight:20,fontWeight:'600',color:colors.foreground,flexShrink:1},
 badge:{fontSize:13,lineHeight:19,fontWeight:'600',color:colors.foreground},
 summary:{fontSize:13,lineHeight:20,color:colors.foreground},
 nextStep:{fontSize:12,lineHeight:18,color:colors.muted},
 detailToggle:{minHeight:48,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,marginTop:2},
 detailToggleText:{fontSize:13,lineHeight:20,color:colors.muted},
 detailBox:{gap:4,paddingTop:2},
 detailLine:{fontSize:12,lineHeight:18,color:colors.muted},
 caption:{color:colors.muted,fontSize:13,lineHeight:20,paddingBottom:12},
 helpToggle:{minHeight:52,flexDirection:'row',alignItems:'center',gap:12,paddingVertical:11,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.subtle},
 helpIcon:{width:24,height:24,alignItems:'center',justifyContent:'center',flexShrink:0},
 helpTitle:{color:colors.foreground,fontSize:16,lineHeight:24,flex:1},
}));
