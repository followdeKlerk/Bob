jest.mock('lucide-react-native',()=>new Proxy({},{get:(_,name)=>name==='__esModule'?true:()=>null}));
jest.mock('react-native-safe-area-context',()=>{
 const React=require('react');const {View}=require('react-native');
 return {__esModule:true,SafeAreaView:(props:any)=>React.createElement(View,props)};
});
import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {hasVisibleChatContent,isCompactActivityEntry,parseAgentExchange} from '../chat-presentation';
import {ChatExchangeMarker} from '../components/chat-exchange-marker';
import {AwaitingRepliesPill,type AwaitingReplyItem} from '../components/awaiting-replies-pill';

const textOf=(tree:Renderer.ReactTestRenderer)=>tree.root.findAll(n=>typeof n.props?.children==='string').map(n=>n.props.children).join(' ');

test('chat-presentation recognizes bob.agent-exchange as visible compact activity',()=>{
 const entry={
  id:1,
  kind:'bob.agent-exchange',
  data:{
   direction:'outgoing',
   messageId:'m1',
   replyToMessageId:null,
   expectsReply:true,
   senderAgentKey:'bob',
   senderName:'Bob',
   senderConversationId:1,
   recipients:[{agentKey:'r1',name:'Researcher',conversationId:2,deliveryId:'d1',state:'asked'}],
   preview:'Check OpenBot mobile',
   createdAt:100,
  },
 };
 const parsed=parseAgentExchange(entry);
 expect(parsed).toMatchObject({direction:'outgoing',messageId:'m1',expectsReply:true,senderName:'Bob'});
 expect(hasVisibleChatContent(entry)).toBe(true);
 expect(isCompactActivityEntry(entry)).toBe(true);
});

test('ChatExchangeMarker renders compact mobile single and multi-recipient rows',async()=>{
 const open=jest.fn();
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{
  tree=Renderer.create(<ChatExchangeMarker
   exchange={{
    direction:'outgoing',
    messageId:'m1',
    replyToMessageId:null,
    expectsReply:true,
    senderAgentKey:'bob',
    senderName:'Bob',
    senderConversationId:1,
    recipients:[{agentKey:'r1',name:'Researcher',conversationId:42,deliveryId:'d1',state:'asked'}],
    preview:'Check logs',
    createdAt:1,
   }}
   onOpenConversation={open}
  />);
 });
 expect(textOf(tree)).toContain('Messaged');
 expect(textOf(tree)).toContain('Researcher');
 act(()=>tree.root.findByProps({testID:'chat-exchange-marker-m1'}).props.onPress());
 expect(open).toHaveBeenCalledWith(42);

 // Multi-recipient expands indented participant list
 await act(async()=>{
  tree.update(<ChatExchangeMarker
   exchange={{
    direction:'outgoing',
    messageId:'m2',
    replyToMessageId:null,
    expectsReply:false,
    senderAgentKey:'bob',
    senderName:'Bob',
    senderConversationId:1,
    recipients:[
     {agentKey:'r1',name:'Researcher',conversationId:42,deliveryId:'d1',state:'replied'},
     {agentKey:'w1',name:'Worker',conversationId:43,deliveryId:'d2',state:'replied'},
    ],
    preview:'Heads up',
    createdAt:2,
   }}
   onOpenConversation={open}
  />);
 });
 expect(textOf(tree)).toContain('Informed');
 expect(textOf(tree)).toContain('2 agents');
 const toggle=tree.root.findByProps({accessibilityLabel:'Informed 2 agents'});
 act(()=>toggle.props.onPress());
 expect(textOf(tree)).toContain('Researcher');
 expect(textOf(tree)).toContain('Worker');
 act(()=>tree.root.findByProps({accessibilityLabel:'Open chat with Worker'}).props.onPress());
 expect(open).toHaveBeenCalledWith(43);

 // Incoming update
 await act(async()=>{
  tree.update(<ChatExchangeMarker
   exchange={{
    direction:'incoming',
    messageId:'m3',
    replyToMessageId:'m1',
    expectsReply:false,
    senderAgentKey:'r1',
    senderName:'Researcher',
    senderConversationId:42,
    recipients:[{agentKey:'bob',name:'Bob',conversationId:1,deliveryId:'d3',state:'replied'}],
    preview:'All done',
    createdAt:3,
   }}
   onOpenConversation={open}
  />);
 });
 expect(textOf(tree)).toContain('Update from');
 expect(textOf(tree)).toContain('Researcher');
 await act(async()=>tree.unmount());
});

test('AwaitingRepliesPill opens sheet, navigates to peer, and shows Hide only when settled',async()=>{
 const open=jest.fn(),dismiss=jest.fn();
 const pendingRows:AwaitingReplyItem[]=[{
  deliveryId:'d1',
  messageId:'m1',
  agentKey:'r1',
  agentName:'Researcher',
  conversationId:42,
  state:'working',
  preview:'Inspecting files',
  updatedAt:10,
 }];
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{
  tree=Renderer.create(<AwaitingRepliesPill rows={pendingRows} onOpenConversation={open} onDismiss={dismiss}/>);
 });
 expect(textOf(tree)).toContain('Waiting for 1 reply');
 act(()=>tree.root.findByProps({testID:'awaiting-replies-pill'}).props.onPress());
 expect(tree.root.findByProps({testID:'awaiting-replies-sheet'})).toBeDefined();
 expect(tree.root.findAllByProps({testID:'awaiting-replies-hide'})).toHaveLength(0);
 act(()=>tree.root.findByProps({testID:'awaiting-reply-row-d1'}).props.onPress());
 expect(open).toHaveBeenCalledWith(42);

 // Settled state shows "1 reply ready" and Hide button
 await act(async()=>{
  tree.update(<AwaitingRepliesPill
   rows={[{...pendingRows[0],state:'replied',preview:'Found all components'}]}
   onOpenConversation={open}
   onDismiss={dismiss}
  />);
 });
 expect(textOf(tree)).toContain('1 reply ready');
 act(()=>tree.root.findByProps({testID:'awaiting-replies-pill'}).props.onPress());
 act(()=>tree.root.findByProps({testID:'awaiting-replies-hide'}).props.onPress());
 expect(dismiss).toHaveBeenCalledTimes(1);
 await act(async()=>tree.unmount());
});
