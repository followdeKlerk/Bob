import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {Image,ScrollView,StyleSheet} from 'react-native';
import {ImageAttachmentStrip} from '../components/image-attachment-strip';
import {AttachmentThumbnail} from '../components/attachment-thumbnail';
jest.mock('react-native-keychain',()=>({getGenericPassword:jest.fn()}));
jest.mock('lucide-react-native',()=>new Proxy({},{get:()=>()=>null}));
const images=[{id:'one',name:'one.png',source:{uri:'file:///one'}},{id:'two',name:'two.png',source:{uri:'file:///two'}}];
test('owner images all render in one horizontal strip with no card chrome and retain exact open/details actions',async()=>{
 const open=jest.fn(),details=jest.fn();let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ImageAttachmentStrip images={images} onOpen={open} onDetails={details}/>);});
 expect(tree.root.findByType(ScrollView).props.horizontal).toBe(true);
 const thumbnails=tree.root.findAllByType(AttachmentThumbnail);
 expect(thumbnails.map(node=>node.props.name)).toEqual(['one.png','two.png']);
 for(const thumbnail of thumbnails){
  expect(thumbnail.props.plain).toBe(true);
  const preview=thumbnail.findAll(node=>typeof node.type==='string'&&node.props.accessibilityRole==='button'&&node.props.accessibilityLabel?.startsWith('Open '))[0];
  expect(StyleSheet.flatten(preview.props.style)).toEqual({width:96,height:112,overflow:'hidden'});
 }
 act(()=>{thumbnails[1].props.onOpen();thumbnails[1].props.onDetails();});
 expect(open).toHaveBeenCalledWith(images[1]);expect(details).toHaveBeenCalledWith(images[1]);
 await act(async()=>tree.root.findAllByType(Image)[1].props.onError());
 expect(tree.root.findAllByType(Image)).toHaveLength(1);
 const fallbackOpen=tree.root.findAll(node=>node.props.accessibilityLabel==='Open two.png, image 2 of 2'&&typeof node.props.onPress==='function')[0];
 act(()=>fallbackOpen.props.onPress());expect(open).toHaveBeenLastCalledWith(images[1]);
 await act(async()=>tree.update(<ImageAttachmentStrip images={images} active={false} onOpen={open} onDetails={details}/>));
 expect(tree.root.findAllByType(AttachmentThumbnail).every(node=>node.props.disabled)).toBe(true);
 await act(async()=>tree.unmount());
});
