jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-svg',()=>{
 const React=require('react');const {View}=require('react-native');
 const Mock=(props:any)=>React.createElement(View,props);
 return {__esModule:true,default:Mock,Defs:Mock,LinearGradient:Mock,Rect:Mock,Stop:Mock};
});
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {StyleSheet,Text,View} from 'react-native';
import {chatPalettes} from '../chat-theme';
import {AgentAvatar} from '../components/agent-avatar';
import {ChatHeader} from '../components/chat-header';
import {ThemeContext,tokens} from '../theme-context';
import type {TurnActivity} from '../turn-activity';

let tree:Renderer.ReactTestRenderer|undefined;
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;});

function texts(root:Renderer.ReactTestInstance){
 return root.findAllByType(Text).map(node=>Array.isArray(node.props.children)?node.props.children.join(''):String(node.props.children??''));
}

test.each(['light','dark'] as const)('floating chat header renders circular Back to Sessions, larger portrait pill with agent name underneath (no context subtitle), and search in %s',async scheme=>{
 const onBack=jest.fn(),onIdentity=jest.fn(),onOverflow=jest.fn(),onHeight=jest.fn();
 await act(async()=>{
  tree=Renderer.create(
   <ThemeContext.Provider value={tokens[scheme]}>
    <ChatHeader
     topInset={34}
     agentName="Campaign Analyst"
     contextLabel="AGY · Main chat"
     bob
     onBack={onBack}
     onIdentityPress={onIdentity}
     onSearchPress={onOverflow}
     onHeightChange={onHeight}
    />
   </ThemeContext.Provider>,
  );
 });
 const palette=chatPalettes[scheme];
 const bar=tree!.root.findByProps({testID:'chat-header'});
 expect(StyleSheet.flatten(bar.props.style)).toMatchObject({paddingTop:42,paddingHorizontal:15});
 const back=tree!.root.findByProps({accessibilityLabel:'Back to Sessions'});
 expect(StyleSheet.flatten(back.props.style)).toMatchObject({width:48,height:48,borderRadius:24,backgroundColor:palette.floatingSurface});
 const identity=tree!.root.findByProps({testID:'chat-header-identity'});
 expect(identity.props.accessibilityLabel).toBe('Campaign Analyst');
 expect(identity.findByType(AgentAvatar).props.size).toBe(60);
 const namePill=identity.findByProps({testID:'chat-header-name-pill'});
 expect(StyleSheet.flatten(namePill.props.style)).toMatchObject({backgroundColor:palette.floatingSurface,borderRadius:999,marginTop:-12});
 expect(texts(identity)).toEqual(['Campaign Analyst']);
 expect(tree!.root.findAllByProps({testID:'chat-header-activity'})).toHaveLength(0);
 const overflow=tree!.root.findByProps({accessibilityLabel:'Search loaded messages'});
 expect(StyleSheet.flatten(overflow.props.style)).toMatchObject({width:48,height:48,borderRadius:24,backgroundColor:palette.floatingSurface});

 act(()=>back.props.onPress());
 act(()=>identity.props.onPress());
 act(()=>overflow.props.onPress());
 act(()=>bar.props.onLayout({nativeEvent:{layout:{height:98}}}));
 expect(onBack).toHaveBeenCalledTimes(1);
 expect(onIdentity).toHaveBeenCalledTimes(1);
 expect(onOverflow).toHaveBeenCalledTimes(1);
 expect(onHeight).toHaveBeenCalledWith(98);
});

test('running chain of thought renders under agent name, updates cleanly, and opens activity log on press',async()=>{
 const onActivityPress=jest.fn();
 const turn=(text:string,running=true):TurnActivity=>({
  id:'turn-1',
  running,
  startedAt:1000,
  steps:[{id:'s1',kind:'tool',text,status:running?'running':'completed'}],
 });
 const render=(activity?:TurnActivity)=>(
  <ThemeContext.Provider value={tokens.light}>
   <ChatHeader
    topInset={10}
    agentName="Bob"
    bob
    liveActivity={activity}
    onActivityPress={onActivityPress}
    onBack={()=>{}}
    onSearchPress={()=>{}}
   />
  </ThemeContext.Provider>
 );
 await act(async()=>{tree=Renderer.create(render(turn('**Reading** `App.tsx`')));});
 const pill=tree!.root.findByProps({testID:'chat-header-activity'});
 expect(pill.props.accessibilityLabel).toBe('Reading App.tsx');
 expect(texts(pill)).toContain('Reading App.tsx');
 act(()=>pill.props.onPress());
 expect(onActivityPress).toHaveBeenCalledTimes(1);

 await act(async()=>{tree!.update(render(turn('Running tests')));});
 const updatedPill=tree!.root.findByProps({testID:'chat-header-activity'});
 expect(updatedPill.props.accessibilityLabel).toBe('Running tests');
 expect(texts(updatedPill)).toContain('Running tests');

 await act(async()=>{tree!.update(render(turn('Running tests',false)));});
 expect(tree!.root.findAllByProps({testID:'chat-header-activity'})).toHaveLength(0);
});

test('hidden or read-only header states preserve accessibility hiding and overflow disabled state',async()=>{
 await act(async()=>{
  tree=Renderer.create(
   <ThemeContext.Provider value={tokens.dark}>
    <View style={{width:337}}>
     <ChatHeader
      topInset={0}
      agentName="Bob"
      contextLabel="Read-only chat"
      searchDisabled
      visible={false}
      onBack={()=>{}}
      onSearchPress={()=>{}}
     />
    </View>
   </ThemeContext.Provider>,
  );
 });
 const overlay=tree!.root.findByProps({testID:'chat-header-overlay'});
 expect(overlay.props.pointerEvents).toBe('none');
 expect(overlay.props.accessibilityElementsHidden).toBe(true);
 expect(tree!.root.findByProps({accessibilityLabel:'Search loaded messages'}).props.disabled).toBe(true);
});
