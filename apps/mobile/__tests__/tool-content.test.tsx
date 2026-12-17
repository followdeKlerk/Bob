import React from 'react';
import Renderer,{act} from 'react-test-renderer';
import {ToolContent} from '../components/tool-content';
import {toolPresentation,toolResultPreview} from '../tool-presentation';

jest.mock('../components/message-actions',()=>({CopyAction:()=>null}));
jest.mock('lucide-react-native',()=>({ChevronDown:()=>null,ChevronRight:()=>null,SquareTerminal:()=>null}));
const flatten=(value:any):string=>typeof value==='string'?value:Array.isArray(value)?value.map(flatten).join(''):value?.children?flatten(value.children):'';
test('compact shell rows show an inline command but keep output and full arguments expandable',async()=>{
 let tree!:Renderer.ReactTestRenderer;
 const content=JSON.stringify({command:'npm test -- --runInBand',timeout:120});
 await act(async()=>{tree=Renderer.create(<ToolContent name="bash" content={content} result={{status:'done',content:[{type:'text',text:'Tests passed\nSummary complete\nFull result marker'}]}}/>);});
 expect(flatten(tree.toJSON())).toContain('Run tests');expect(flatten(tree.toJSON())).toContain('npm test -- --runInBand');
 expect(flatten(tree.toJSON())).not.toContain('Tests passed');expect(flatten(tree.toJSON())).not.toContain('Full result marker');expect(flatten(tree.toJSON())).not.toContain('"timeout"');
 await act(async()=>tree.root.findAllByProps({accessibilityLabel:'Tool details: bash'})[0].props.onPress());
 expect(flatten(tree.toJSON())).toContain('Timeout');expect(flatten(tree.toJSON())).toContain('120');
 expect(flatten(tree.toJSON())).not.toContain('"timeout": 120');expect(flatten(tree.toJSON())).not.toContain('Full result marker');
 await act(async()=>tree.root.findAllByProps({accessibilityLabel:'Tool arguments: bash'})[0].props.onPress());
 expect(flatten(tree.toJSON())).toContain('"timeout": 120');
 await act(async()=>tree.root.findAllByProps({accessibilityLabel:'Tool result: bash'})[0].props.onPress());
 expect(flatten(tree.toJSON())).toContain('Full result marker');
 await act(async()=>tree.root.findAllByProps({accessibilityLabel:'Tool details: bash'})[0].props.onPress());
 expect(flatten(tree.toJSON())).toContain('npm test');expect(flatten(tree.toJSON())).not.toContain('Full result marker');
 await act(async()=>tree.unmount());
});
test('compact failed rows expose failure status and retain the actual error on expansion',async()=>{
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ToolContent name="self_update" content={'{"action":"update","target":"android"}'} result={{status:'failed',isError:true,content:'Build failure'}}/>);});
 expect(flatten(tree.toJSON())).toContain('Update app');expect(tree.root.findAllByProps({accessibilityLabel:'Failed'}).length).toBeGreaterThan(0);expect(flatten(tree.toJSON())).not.toContain('Build failure');expect(flatten(tree.toJSON())).not.toContain('expand details to inspect');expect(flatten(tree.toJSON())).not.toContain('"action"');
 await act(async()=>tree.root.findAllByProps({accessibilityLabel:'Tool details: self_update'})[0].props.onPress());
 expect(flatten(tree.toJSON())).toContain('Build failure');
 await act(async()=>tree.unmount());
});
test('shell previews separate the working directory from the useful command',()=>{
 expect(toolPresentation('functions.bash',JSON.stringify({command:'cd /workspace/bob/apps/mobile && npx tsc --noEmit && npx jest --runInBand'}))).toEqual({title:'Run tests',detail:'In /workspace/bob/apps/mobile',command:'npx tsc --noEmit && npx jest --runInBand'});
 expect(toolPresentation('bash',JSON.stringify({command:"cd '/a folder/project' && python3 - <<'PY'\nprint('hello')\nPY"}))).toMatchObject({title:'Run python3',detail:"In '/a folder/project'"});
});
test('result previews prefer concrete errors or test counts over unhelpful output headers',()=>{
 expect(toolResultPreview('Loading project\nfile.ts(2,1): error TS2304: Cannot find name global\nCommand exited with code 1',true)).toContain('error TS2304');
 expect(toolResultPreview('Lots of build logs\nTest Suites: 7 passed, 7 total\nTests: 21 passed, 21 total')).toBe('Test Suites: 7 passed, 7 total\nTests: 21 passed, 21 total');
 expect(toolResultPreview(JSON.stringify({status:'queued',stage:'Queued'}))).toBe('Queued');
 expect(toolResultPreview(undefined)).toBeUndefined();
});
test('file cards expose paths, and output-only cards retain a useful excerpt',()=>{
 expect(toolPresentation('read',JSON.stringify({path:'/project/apps/mobile/components/updates.tsx'}))).toEqual({title:'Read updates.tsx',detail:'/project/apps/mobile/components/updates.tsx'});
 expect(toolPresentation('Result','ENOENT: File not found')).toEqual({title:'Tool result',detail:'ENOENT: File not found'});
});

test('compact rows keep their single-line summary as results arrive',async()=>{
 let tree!:Renderer.ReactTestRenderer;
 const content=JSON.stringify({command:'printf ORIGINAL_ARGUMENT'});
 await act(async()=>{tree=Renderer.create(<ToolContent quiet name="bash" content={content}/>);});
 expect(flatten(tree.toJSON())).toContain('ORIGINAL_ARGUMENT');
 await act(async()=>tree.update(<ToolContent quiet name="bash" content={content} result={{status:'done',content:'ORIGINAL_RESULT'}}/>));
 expect(flatten(tree.toJSON())).toContain('ORIGINAL_ARGUMENT');expect(flatten(tree.toJSON())).not.toContain('ORIGINAL_RESULT');
 await act(async()=>tree.root.findAllByProps({accessibilityLabel:'Tool details: bash'})[0].props.onPress());
 expect(flatten(tree.toJSON())).toContain('ORIGINAL_ARGUMENT');expect(flatten(tree.toJSON())).toContain('ORIGINAL_RESULT');
 await act(async()=>tree.unmount());
});

 test('collapsed rows are unboxed, small type, single-line and retain a native touch target',async()=>{
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ToolContent name="read" content={JSON.stringify({path:'/long/path/file.ts'})}/>);});
 const header=tree.root.findAllByProps({accessibilityLabel:'Tool details: read'}).find(node=>node.props.style&&node.props.accessibilityRole==='button')!;
 const {StyleSheet}=require('react-native');
 expect(StyleSheet.flatten(header.props.style)).toMatchObject({minHeight:48,flexDirection:'row',paddingVertical:6});
 expect(StyleSheet.flatten(header.parent!.props.style)??{}).not.toHaveProperty('borderWidth');
 const label=tree.root.findAll(node=>node.props.numberOfLines===1&&StyleSheet.flatten(node.props.style)?.fontWeight==='600')[0];
 expect(StyleSheet.flatten(label.props.style)).toMatchObject({fontSize:12,lineHeight:18});
 expect(header.props.accessibilityHint).toContain('Status unavailable');
 await act(async()=>tree.unmount());
 });

test('unmatched historical results keep their tool identity and accessible hints track the expansion action',async()=>{
 let tree!:Renderer.ReactTestRenderer;
 await act(async()=>{tree=Renderer.create(<ToolContent name="bash" content="Arguments are outside the loaded history." result={{status:'done',content:'RECORDED_RESULT'}}/>);});
 expect(flatten(tree.toJSON())).toContain('bash');
 expect(flatten(tree.toJSON())).not.toContain('RECORDED_RESULT');
 const header=()=>tree.root.findAllByProps({accessibilityLabel:'Tool details: bash'}).find(node=>node.props.accessibilityRole==='button')!;
 expect(header().props.accessibilityHint).toContain('Expand');
 await act(async()=>header().props.onPress());
 expect(header().props.accessibilityHint).toContain('Collapse');
 expect(flatten(tree.toJSON())).toContain('RECORDED_RESULT');
 await act(async()=>tree.unmount());
});

test('expanded tool summaries avoid raw JSON by default, redact sensitive args, and preserve diffs and expandable details',async()=>{
 let tree!:Renderer.ReactTestRenderer;
 const content=JSON.stringify({
  path:'/repo/src/auth.ts',
  apiKey:'sk-live-secret-999',
  url:'https://api.example.com/v1?token=secret-query-123',
  oldText:'const a = 1;',
  newText:'const a = 2;',
 });
 await act(async()=>{
  tree=Renderer.create(
   <ToolContent
    name="edit"
    content={content}
    result={{status:'done',content:'Updated 1 line'}}
   />,
  );
 });
 await act(async()=>tree.root.findAllByProps({accessibilityLabel:'Tool details: edit'})[0].props.onPress());
 const expanded=flatten(tree.toJSON());
 expect(tree.root.findAllByProps({testID:'tool-diff-view'}).length).toBeGreaterThan(0);
 expect(tree.root.findAllByProps({testID:'tool-arg-summary'}).length).toBeGreaterThan(0);
 expect(expanded).toContain('Path');
 expect(expanded).toContain('/repo/src/auth.ts');
 expect(expanded).toContain('[Redacted]');
 expect(expanded).not.toContain('sk-live-secret-999');
 expect(expanded).not.toContain('secret-query-123');
 expect(expanded).not.toContain('"apiKey"');
 const {StyleSheet}=require('react-native');
 const rawToggle=tree.root.findAllByProps({accessibilityLabel:'Tool arguments: edit'})[0];
 expect(StyleSheet.flatten(rawToggle.props.style)).toMatchObject({minHeight:48});
 await act(async()=>rawToggle.props.onPress());
 expect(flatten(tree.toJSON())).toContain('"path": "/repo/src/auth.ts"');
 await act(async()=>tree.unmount());
});
