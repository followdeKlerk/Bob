import React from 'react';
import Svg,{Path} from 'react-native-svg';
import {WISP_PRESETS,wispPath} from './wisp-geometry';

export type AgentWispValue={variant:'classic'|'spark'|'orbit';palette:'neutral'|'sage'|'sand'|'blue'|'rose'};
export const AGENT_WISP_PALETTES:Record<AgentWispValue['palette'],string>={neutral:'#a0a7aa',sage:'#64c5a6',sand:'#d1a46b',blue:'#739de0',rose:'#d57c99'};
/** A static, inexpensive use of Bob's existing ribbon geometry. */
export function AgentWisp({value={variant:'classic',palette:'sage'},size=48}:{value?:AgentWispValue;size?:number}){
 const preset=WISP_PRESETS[value.variant==='spark'?'think':value.variant==='orbit'?'writing':'idle'];
 const color=AGENT_WISP_PALETTES[value.palette];
 return <Svg accessible={false} width={size} height={size*.55} viewBox="0 0 76 42"><Path d={wispPath({...preset,phase:0},true)} fill={color} opacity={.3}/><Path d={wispPath({...preset,phase:0})} fill={color}/></Svg>;
}
