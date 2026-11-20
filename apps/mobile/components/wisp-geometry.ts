import type {ComposerActivity} from '../composer-activity';

export type WispPreset={rate:number;amplitude:number;frequency:number;thickness:number;glow:number;span:number};
export type WispState=WispPreset&{phase:number};
export const WISP_PRESETS={
 idle:{rate:1.02,amplitude:4.7,frequency:.9,thickness:1.15,glow:.45,span:1},
 think:{rate:1.55,amplitude:9.1,frequency:1.65,thickness:1.45,glow:.96,span:.82},
 writing:{rate:2.17,amplitude:8.1,frequency:1.35,thickness:1.66,glow:1,span:1},
 tools:{rate:2.95,amplitude:5.8,frequency:2,thickness:2.2,glow:.9,span:.92},
} satisfies Record<string,WispPreset>;
// Coarse observed lifecycle only: labels remain owned by composerActivity.
export const WISP_FAMILIES:Record<ComposerActivity['phase'],keyof typeof WISP_PRESETS>={
 idle:'idle',connecting:'idle',connection:'idle',sending:'writing',stopping:'idle',question:'idle',
 compaction:'think',retry:'think',waiting:'think',thinking:'think',writing:'writing',
 working:'tools',preparing:'tools',finishing:'idle',
};
export function stepWisp(current:WispState,target:WispPreset,seconds:number):WispState{
 'worklet';
 // Resume does not catch up hidden time; a late frame cannot fling the ribbon.
 const dt=Math.max(0,Math.min(seconds,.064)),blend=1-Math.exp(-dt*7);
 const rate=current.rate+(target.rate-current.rate)*blend;
 return {
  phase:current.phase+rate*dt,rate,
  amplitude:current.amplitude+(target.amplitude-current.amplitude)*blend,
  frequency:current.frequency+(target.frequency-current.frequency)*blend,
  thickness:current.thickness+(target.thickness-current.thickness)*blend,
  glow:current.glow+(target.glow-current.glow)*blend,
  span:current.span+(target.span-current.span)*blend,
 };
}
/** Filled tapered ribbon, not a stroked orb. Both strands share the same clock. */
export function wispPath(state:WispState,trailing=false):string{
 'worklet';
 const top:string[]=[],bottom:string[]=[],phase=state.phase-(trailing?1.1:0);
 const count=48;
 for(let i=0;i<=count;i++){
  const u=i/count,e=Math.pow(Math.sin(Math.PI*u),.72);
  const a=2*Math.PI*state.frequency*u-phase,b=2*Math.PI*2.2*u-2*phase;
  const x=38+(68*u-34)*state.span;
  const y=22+(state.amplitude*Math.sin(a)+1.65*Math.sin(b+.7))*e+(trailing?3.4*e:0);
  const width=e*(state.thickness+.62*Math.sin(a-.8)+.36*Math.cos(b))*(trailing?.48:1);
  top.push(`${x.toFixed(2)},${(y-width).toFixed(2)}`);
  bottom.push(`${x.toFixed(2)},${(y+width).toFixed(2)}`);
 }
 return `M${top.join('L')}L${bottom.reverse().join('L')}Z`;
}
