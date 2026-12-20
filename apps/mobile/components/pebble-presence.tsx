import React from 'react';
import {View} from 'react-native';
import {Text} from './app-text';
import {PebbleBob} from './pebble-bob';
import {MotionSurface} from './motion-surface';
import {useTheme} from '../theme';
import type {AgentIdentity} from '../agent-photo';
import type {ComposerActivity} from '../composer-activity';
import {HelperSatellites,type PresenceHelper} from './helper-satellites';

/** Only the current observed lifecycle label belongs here, never invented
 * narration, private reasoning or timed filler. */
export function PebblePresence({active,scope,activity,identity,helpers=[],hideSpeech=false}:{helpers?:PresenceHelper[];identity?:AgentIdentity & {builtin?:boolean};active:boolean;scope:string;activity:ComposerActivity;hideSpeech?:boolean}) {
 const {colors}=useTheme();
 const {phase,text}=activity;
 const helping=active&&helpers.length>0;
 // Idle stays silent; connection failures remain visible even without a run.
 // When the composer work pill already owns the status label, hide duplicate speech text.
 const visible=active&&!hideSpeech&&phase!=='idle'&&phase!=='connecting'&&phase!=='sending';
 // Reserve helper clearance above the existing portrait lane: its size and
 // distance from the composer never change. Heading measurement keeps transcript
 // controls above the fan; wrapping factual text stays to its right.
 return <View testID="pebble-presence" style={{position:'relative',height:helping?98:76,flexDirection:'row',alignItems:'center',paddingTop:helping?25:3,paddingBottom:9,overflow:'visible',zIndex:1}}>
  <PebbleBob active={active} phase={phase} scope={scope} photo={identity?.photo} mascot={identity?.mascot} bob={identity ? identity.builtin===true : true}/>
  {helping&&<HelperSatellites key={scope} helpers={helpers}/>}
  {visible&&<MotionSurface testID="pebble-speech" active={active} transitionKey={`${scope}:${phase}`} distance={3} pointerEvents="none" style={{position:'absolute',left:helping?94:78,right:3,bottom:18,minWidth:0,zIndex:2,overflow:'visible'}}>
   <View accessible accessibilityRole="text" accessibilityLabel={text} accessibilityLiveRegion="polite" style={{paddingHorizontal:12,paddingVertical:9}}>
    <Text testID="pebble-status-text" accessible={false} style={{fontSize:13,lineHeight:19,color:colors.foreground}}>{text}</Text>
   </View>
  </MotionSurface>}
 </View>;
}
