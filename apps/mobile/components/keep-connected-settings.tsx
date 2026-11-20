import React,{useState} from 'react';
import {Battery,Wifi,RefreshCw,ChevronDown,ChevronRight} from 'lucide-react-native';
import {Text} from './app-text';
import {SettingsGroup,SettingsRow} from './section-ui';
import {TouchTarget} from './touch-target';
import {useTheme} from '../theme';
import type {KeepConnectedState} from '../keep-connected';
const labels={off:'Off',connecting:'Connecting',connected:'Connected',reconnecting:'Offline · reconnecting',attention:'Needs attention'};
export function KeepConnectedSettings({state}:{state:KeepConnectedState}){
 const {colors}=useTheme(),[showHelp,setShowHelp]=useState(false);
 const caption={color:colors.muted,fontSize:13,lineHeight:20,paddingBottom:12};
 const status=state.enabled?(state.status==='off'?'Paused · open a conversation to resume':labels[state.status]):labels.off;
 const Chevron=showHelp?ChevronDown:ChevronRight;
 return <SettingsGroup title="Keep connected">
  <SettingsRow title="Keep connected" label={state.enabled?'Disable keep connected':'Enable keep connected'} icon={Wifi} checked={state.enabled} loading={state.busy} disabled={!state.supported||!state.enabled&&!state.canEnable} onPress={()=>void state.toggle()}/>
  <Text typography="ui" accessibilityLiveRegion="polite" style={caption}>{status}</Text>
  <Text typography="ui" style={caption}>Keeps the selected chat streaming in the background or while locked. Requires a persistent Android notification and uses more battery to keep the CPU awake. Phone tools still require Bob in the foreground.</Text>
  {state.supported&&!state.enabled&&!state.canEnable&&<Text typography="ui" style={caption}>Select a workstation and open a conversation before enabling Keep connected.</Text>}
  {state.supported&&<SettingsRow title="App & battery" label="Keep connected battery settings" icon={Battery} value={state.batteryRestricted?'Battery restrictions may apply':'Android battery optimization is off'} onPress={()=>void state.openBatterySettings()}/>}
  {state.supported&&<SettingsRow title="Refresh status" label="Refresh connection status" icon={RefreshCw} disabled={state.busy} onPress={()=>void state.refresh()}/>}
  <TouchTarget accessibilityRole="button" accessibilityLabel="Connection help" accessibilityState={{expanded:showHelp}} onPress={()=>setShowHelp(value=>!value)} style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:12,paddingVertical:12}}>
   <Text typography="ui" style={{color:colors.foreground,fontSize:14,lineHeight:22,flex:1}}>Connection help</Text><Chevron size={18} color={colors.muted}/>
  </TouchTarget>
  {showHelp&&<>
   <Text typography="ui" style={caption}>Returning to Bob uses the stream already running, without a deliberate disconnect or fresh chat reload. The screen can still turn off.</Text>
   <Text typography="ui" style={caption}>For better reliability, allow unrestricted background use for Bob and, if you use Tailscale, Tailscale too. Phone makers may have additional battery restrictions.</Text>
   <Text typography="ui" style={caption}>Android, force-stop, a lost network or a stopped VPN can interrupt the stream. Real interruptions reconnect automatically. Reopen Bob if Android stops its process.</Text>
  </>}
  {!state.supported&&<Text typography="ui" style={caption}>Keep connected requires the updated Android app.</Text>}
  {!!state.error&&<Text typography="ui" accessibilityLiveRegion="polite" style={{...caption,color:colors.foreground}}>{state.error}</Text>}
 </SettingsGroup>;
}
