import {selectionHaptic} from '../haptics';
import {menuButtonChrome} from '../menu-button-style';
import React,{useState} from 'react';
import {Switch,View,useWindowDimensions} from 'react-native';
import {Sun,Moon,Monitor} from 'lucide-react-native';
import {Text} from './app-text';
import {TouchTarget} from './touch-target';
import {SettingsGroup} from './section-ui';
import {useTheme} from '../theme';
import type {ThemePreference} from '../theme-provider';
import {useUsageTrackerPrefs} from '../usage-tracker-prefs';
const options=[{value:'system',label:'System',icon:Monitor},{value:'light',label:'Light',icon:Sun},{value:'dark',label:'Dark',icon:Moon}] as const;
export function AppearanceSettings(){
 const {colors,shadows,preference,setPreference,storageError}=useTheme(),[error,setError]=useState('');
 const {prefs:trackerPrefs,update:updateTrackers}=useUsageTrackerPrefs();
 const choose=(value:ThemePreference)=>{if(value!==preference)selectionHaptic();setError('');void setPreference(value).catch(()=>setError('Could not save appearance. Please try again.'));};
 const toggleTracker=(patch:Parameters<typeof updateTrackers>[0])=>{selectionHaptic();setError('');void updateTrackers(patch).catch(()=>setError('Could not save usage tracker setting.'));};
 const chrome=menuButtonChrome({colors,shadows}),{fontScale}=useWindowDimensions();
 // Reflow whole choices before short labels break into letter fragments.
 const choiceWidth=Math.ceil(80*Math.max(1,fontScale));
 return <>
  <SettingsGroup title="Theme">
   <View accessibilityRole="radiogroup" accessibilityLabel="Theme" style={{flexDirection:'row',flexWrap:'wrap',gap:6,paddingVertical:8}}>
    {options.map(({value,label,icon:Icon})=>{const active=preference===value;return <TouchTarget haptic={false} key={value} accessibilityRole="radio" accessibilityLabel={`${label} theme`} accessibilityState={{checked:active}} onPress={()=>choose(value)} style={[chrome.pill,{flex:1,flexBasis:choiceWidth,minWidth:choiceWidth,minHeight:52,padding:8,gap:6},active&&chrome.selected]}><Icon size={18} color={active?colors.foreground:colors.muted}/><Text typography="ui" style={{...chrome.label,fontSize:15,lineHeight:22,color:active?colors.foreground:colors.muted,maxWidth:'100%'}}>{label}</Text></TouchTarget>;})}
   </View>
   <Text typography="ui" style={{color:colors.muted,fontSize:13,lineHeight:20,paddingBottom:8}}>Light uses beige menus. Dark uses dark menus. System follows your phone. Your choice is saved on this phone.</Text>
   {!!(error||storageError)&&<Text typography="ui" accessibilityLiveRegion="polite" style={{color:colors.foreground,fontSize:13,lineHeight:20,paddingBottom:8}}>{error||storageError}</Text>}
  </SettingsGroup>
  <SettingsGroup title="Usage trackers">
   <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',minHeight:48,paddingVertical:6,gap:12}}>
    <Text typography="ui" style={{color:colors.foreground,fontSize:15,lineHeight:22,flex:1}}>Show usage trackers</Text>
    <Switch testID="usage-trackers-toggle" accessibilityLabel="Show usage trackers" value={trackerPrefs.enabled} onValueChange={enabled=>toggleTracker({enabled})} trackColor={{false:colors.border,true:colors.accent}} thumbColor={colors.panel}/>
   </View>
   {trackerPrefs.enabled&&<>
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',minHeight:44,paddingVertical:4,gap:12}}>
     <Text typography="ui" style={{color:colors.foreground,fontSize:14,lineHeight:20,flex:1}}>Auto-hide missing CLIs</Text>
     <Switch testID="usage-tracker-autohide-toggle" accessibilityLabel="Auto-hide missing usage trackers" value={!!trackerPrefs.autoHideMissing} onValueChange={autoHideMissing=>toggleTracker({autoHideMissing})} trackColor={{false:colors.border,true:colors.accent}} thumbColor={colors.panel}/>
    </View>
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',minHeight:44,paddingVertical:4,gap:12}}>
     <Text typography="ui" style={{color:colors.foreground,fontSize:14,lineHeight:20,flex:1}}>Codex quota ring</Text>
     <Switch testID="usage-tracker-codex-toggle" accessibilityLabel="Show Codex quota ring" value={!trackerPrefs.hideCodex} onValueChange={show=>toggleTracker({hideCodex:!show})} trackColor={{false:colors.border,true:colors.accent}} thumbColor={colors.panel}/>
    </View>
    <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',minHeight:44,paddingVertical:4,gap:12}}>
     <Text typography="ui" style={{color:colors.foreground,fontSize:14,lineHeight:20,flex:1}}>AGY quota ring</Text>
     <Switch testID="usage-tracker-agy-toggle" accessibilityLabel="Show AGY quota ring" value={!trackerPrefs.hideAgy} onValueChange={show=>toggleTracker({hideAgy:!show})} trackColor={{false:colors.border,true:colors.accent}} thumbColor={colors.panel}/>
    </View>
   </>}
   <Text typography="ui" style={{color:colors.muted,fontSize:13,lineHeight:20,paddingBottom:8}}>Auto-detected per workstation. Trackers whose CLI is missing on the selected machine stay hidden. Turning this off stops usage checks.</Text>
  </SettingsGroup>
 </>;
}
