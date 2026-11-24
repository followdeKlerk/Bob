import React from 'react';
import {View} from 'react-native';
import {AgentAvatar} from './agent-avatar';
import type {AgentWispValue} from './agent-wisp';
import type {ComposerActivity} from '../composer-activity';
/** Compatibility wrapper preserves composer clearance; activity is text, not image motion. */
export function PebbleBob({size,photo,bob=true}:{active:boolean;phase:ComposerActivity['phase'];scope:string;size?:number;appearance?:AgentWispValue;photo?:string|null;bob?:boolean}){
 return <View testID="pebble-bob" pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{width:size??78,height:size??64,justifyContent:'center',alignItems:'center'}}><AgentAvatar photo={photo} bob={bob} size={size??48}/></View>;
}
