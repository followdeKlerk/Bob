import React from 'react';
import {View} from 'react-native';
import {AgentAvatar} from './agent-avatar';
import type {AgentWispValue} from './agent-wisp';
import type {ComposerActivity} from '../composer-activity';
import {mascotStateFromPhase,type AgentMascot,type MascotState} from '../agent-mascot';
/** Compatibility wrapper preserves composer clearance; activity is text, not image motion. */
export function PebbleBob({active,phase,size,photo,mascot,mascotState,bob=true}:{active:boolean;phase:ComposerActivity['phase'];scope:string;size?:number;appearance?:AgentWispValue;photo?:string|null;mascot?:AgentMascot|null;mascotState?:MascotState;bob?:boolean}){
 return <View testID="pebble-bob" pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{width:size??78,height:size??64,justifyContent:'center',alignItems:'center'}}><AgentAvatar photo={photo} mascot={mascot} mascotState={mascotState??mascotStateFromPhase(phase)} animateMascot={active} bob={bob} size={size??48}/></View>;
}
