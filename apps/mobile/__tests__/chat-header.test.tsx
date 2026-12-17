jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-svg',()=>{
 const React=require('react');const {View}=require('react-native');
 const Mock=(props:any)=>React.createElement(View,props);
 return {__esModule:true,default:Mock,Defs:Mock,LinearGradient:Mock,Rect:Mock,Stop:Mock};
});
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {StyleSheet,View} from 'react-native';
import {chatPalettes} from '../chat-theme';
import {AgentAvatar} from '../components/agent-avatar';
import {ChatHeader} from '../components/chat-header';
import {ThemeContext,tokens} from '../theme-context';

let tree:Renderer.ReactTestRenderer|undefined;
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;});

test.each(['light','dark'] as const)('floating chat header renders circular Back to Sessions, real portrait/name/context, and overflow in %s',async scheme=>{
 const onBack=jest.fn(),onIdentity=jest.fn(),onOverflow=jest.fn(),onHeight=jest.fn();
 await act(async()=>{
  tree=Renderer.create(
   <ThemeContext.Provider value={tokens[scheme]}>
    <ChatHeader
     topInset={34}
     agentName="Campaign Analyst"
     contextLabel="Main chat"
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
 expect(identity.props.accessibilityLabel).toBe('Campaign Analyst, Main chat');
 expect(identity.findByType(AgentAvatar).props.size).toBe(32);
 expect(StyleSheet.flatten(identity.props.style)).toMatchObject({borderRadius:26,backgroundColor:palette.floatingSurface});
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
