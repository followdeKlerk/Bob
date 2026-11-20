import {stepWisp,wispPath,WISP_FAMILIES,WISP_PRESETS,type WispState} from '../components/wisp-geometry';

const initial=():WispState=>({...WISP_PRESETS.idle,phase:0});
test('approved four presets and all real lifecycle families are explicit',()=>{
 expect(Object.values(WISP_PRESETS).map(p=>[p.rate,p.amplitude,p.frequency,p.thickness,p.glow,p.span])).toEqual([
  [1.02,4.7,.9,1.15,.45,1],[1.55,9.1,1.65,1.45,.96,.82],
  [2.17,8.1,1.35,1.66,1,1],[2.95,5.8,2,2.2,.9,.92],
 ]);
 expect(Object.keys(WISP_FAMILIES)).toHaveLength(14);
 expect(WISP_FAMILIES).toMatchObject({thinking:'think',waiting:'think',writing:'writing',working:'tools',preparing:'tools',question:'idle'});
});
test('exponential easing starts at current values, integrates continuously, and is deterministic over repeated toggles',()=>{
 let state=initial(),replay=initial();
 for(let toggle=0;toggle<200;toggle++){
  const target=Object.values(WISP_PRESETS)[toggle%4];
  expect(stepWisp(state,target,0)).toEqual(state);
  for(let frame=0;frame<12;frame++){
   const previous=state;state=stepWisp(state,target,.016);replay=stepWisp(replay,target,.016);
   expect(state).toEqual(replay);expect(state.phase).toBeGreaterThan(previous.phase);
   expect(state.phase-previous.phase).toBeCloseTo(state.rate*.016,12);
   for(const key of ['rate','amplitude','frequency','thickness','glow','span'] as const){
    expect(state[key]).toBeCloseTo(previous[key]+(target[key]-previous[key])*(1-Math.exp(-.016*7)),12);
   }
  }
 }
 expect(state.phase).toBeGreaterThan(50);
});
test('late frames are bounded and negative/initial deltas cannot rewind',()=>{
 const state=initial();expect(stepWisp(state,WISP_PRESETS.tools,30)).toEqual(stepWisp(state,WISP_PRESETS.tools,.064));
 expect(stepWisp(state,WISP_PRESETS.tools,-1)).toEqual(state);
});
test('ribbon geometry stays tapered, sideways, finite and inside its 76×42 viewport, including transitions',()=>{
 let state=initial();
 for(let frame=0;frame<1200;frame++){
  state=stepWisp(state,Object.values(WISP_PRESETS)[Math.floor(frame/73)%4],.016);
  for(const trailing of [false,true]){
   const path=wispPath(state,trailing);expect(path).not.toMatch(/NaN|Infinity/);
   const points=path.slice(1,-1).split('L').map(p=>p.split(',').map(Number));
   expect(points).toHaveLength(98);
   expect(points[0][1]).toBe(22);expect(points[48][1]).toBe(22);
   expect(points[49]).toEqual(points[48]);expect(points[97]).toEqual(points[0]);
   const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
   expect(Math.min(...xs)).toBeGreaterThanOrEqual(4);expect(Math.max(...xs)).toBeLessThanOrEqual(72);
   expect(Math.min(...ys)).toBeGreaterThan(0);expect(Math.max(...ys)).toBeLessThan(42);
  }
 }
 expect(wispPath(state,true)).not.toBe(wispPath(state));
});
