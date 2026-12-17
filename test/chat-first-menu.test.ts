import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// The mobile compiler exposes the JavaScript parser API; the root native
// compiler does not. Cross-component tests require mobile dependencies installed.
import ts from '../apps/mobile/node_modules/typescript/lib/typescript.js';

function hasJsxProp(source:string,component:string,prop:string,matches:(value:ts.JsxAttributeValue,file:ts.SourceFile)=>boolean=()=>true):boolean{
 const file=ts.createSourceFile('menu-fixture.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 let found=false;
 const visit=(node:ts.Node)=>{
  if((ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node))&&node.tagName.getText(file)===component){
   found ||= node.attributes.properties.some(attribute=>ts.isJsxAttribute(attribute)&&attribute.name.getText(file)===prop&&attribute.initializer!==undefined&&matches(attribute.initializer,file));
  }
  if(!found)ts.forEachChild(node,visit);
 };
 visit(file);return found;
}

function hasSectionFooterMenu(source:string):boolean{
 return hasJsxProp(source,'SectionBody','footer',(value,file)=>{
  if(!ts.isJsxExpression(value)||!value.expression)return false;
  const expression=value.expression;
  const footer=ts.isJsxElement(expression)?expression.openingElement:expression;
  if(!(ts.isJsxOpeningElement(footer)||ts.isJsxSelfClosingElement(footer))||footer.tagName.getText(file)!=='SectionActions')return false;
  const props=footer.attributes.properties.filter(ts.isJsxAttribute);
  return props.some(prop=>prop.name.getText(file)==='overlay'&&prop.initializer===undefined)
   &&props.some(({name,initializer})=>name.getText(file)==='menu'&&initializer&&ts.isJsxExpression(initializer)&&initializer.expression&&ts.isIdentifier(initializer.expression)&&initializer.expression.text==='sectionMenu');
 });
}

test('section overlay footer keeps its menu regardless of JSX prop order',()=>{
 assert.ok(hasSectionFooterMenu('<SectionBody fadeTop={false} footer={<SectionActions menu={sectionMenu} overlay />}/>'));
 assert.ok(!hasSectionFooterMenu('<SectionBody footer={<SectionActions menu={otherMenu} overlay />}/>'));
 assert.ok(!hasSectionFooterMenu('<SectionBody footer={<SectionActions menu={sectionMenu} />}/>'));
 assert.ok(!hasSectionFooterMenu('<SectionBody><SectionActions menu={sectionMenu} overlay /></SectionBody>'));
});

test('Bob menu replaces bottom tabs throughout the app; chat-managed configuration stays absent',()=>{
 const app=readFileSync('apps/mobile/App.tsx','utf8');
 const navigation=readFileSync('apps/mobile/components/chat-navigation.tsx','utf8');
 assert.doesNotMatch(app,/label="Open workspaces"/);
 for(const hidden of ['Chat','Skills','MCP Apps','Prompts'])assert.doesNotMatch(navigation,new RegExp(`id:'${hidden}'`));
 for(const kept of ['Notes','Workstations','Agents','Terminal','Tools','Settings'])assert.match(navigation,new RegExp(`id:'${kept}'`));
 assert.doesNotMatch(navigation,/id:'Sessions'/);
 assert.match(navigation,/label="Back to chat"/);
 assert.match(navigation,/onSelect\('Chat'\)/);
 assert.match(navigation,/label:'Agents and Sessions'/);
 assert.doesNotMatch(app,/(?:label|title)="Advanced modules"/);
 assert.match(app,/<ToolsScreen\b/);
 assert.doesNotMatch(app,/<BottomTabs\b/);
 assert.match(app,/<ChatNavigation\b/);
 assert.ok(!hasSectionFooterMenu(app),'Settings sections must not expose the app drawer');
 assert.doesNotMatch(app,/<SectionHeading[^>]*menu=/);
 assert.ok(hasJsxProp(app,'AgentsScreen','menu'));
 for(const section of ['NotesScreen','SchedulesScreen','TerminalScreen','SideDrawer'])assert.ok(!hasJsxProp(app,section,'menu'),`${section} must not expose the app drawer`);
});

test('menu wiring inspection tolerates multiline JSX without matching another element or source text',()=>{
 for(const source of [
  'const view=<NotesScreen menu={navigation}/>;',
  'const view=<NotesScreen\n request={(path)=>load(path)}\n menu={<ChatNavigation/>}/>;',
  'const view=<NotesScreen\n menu={navigation}\n><Text>Notes</Text></NotesScreen>;',
 ])assert.equal(hasJsxProp(source,'NotesScreen','menu'),true);
 for(const source of [
  'const view=<><NotesScreen/><Other menu={navigation}/></>;',
  'const view=<NotesScreen><Child menu={navigation}/></NotesScreen>;',
  'const view=<NotesScreen label="menu={navigation}"/>;',
  'const text="<NotesScreen menu={navigation}/>";',
  '// <NotesScreen menu={navigation}/>\nconst view=<NotesScreen/>;',
  'const view=<NotesScreen menu/>;',
 ])assert.equal(hasJsxProp(source,'NotesScreen','menu'),false);
});

test('model and thinking lives in agent options, not conversation settings',()=>{
 const app=readFileSync('apps/mobile/App.tsx','utf8');
 const plus=readFileSync('apps/mobile/components/plus-menu.tsx','utf8');
 assert.doesNotMatch(app,/<SettingsRow[^>]*title="Model & thinking"/);
 assert.doesNotMatch(plus,/Model & thinking|Todos|onMore/);
 assert.doesNotMatch(app,/More actions|setActionsMore/);
 assert.match(app,/onOpenModelPicker=/);
 assert.doesNotMatch(app,/bob\.todos|New todo/);
 assert.doesNotMatch(app,/<ConversationSettings/);
 const home=readFileSync('apps/mobile/components/settings-home.tsx','utf8');
 const routes=readFileSync('apps/mobile/settings-routes.ts','utf8');
 for(const label of ['Conversation settings','Instructions & templates','Prompts']){assert.ok(!home.includes(label));assert.ok(!routes.includes(label));}
 for(const label of ['Backend default instructions','Save instructions','Template name','Template message','Save message template'])assert.ok(!app.includes(label));
 assert.match(app,/<ModelPicker/);
 assert.doesNotMatch(home,/title="Skills"/);
 assert.match(readFileSync('apps/mobile/components/tools-screen.tsx','utf8'),/label:'Skills'/);
});

test('Sessions owns the app menu; chat header handles Back to Sessions and message search',()=>{
 const app=readFileSync('apps/mobile/App.tsx','utf8');
 const header=readFileSync('apps/mobile/components/chat-header.tsx','utf8');
 const shell=readFileSync('apps/mobile/use-session-shell.ts','utf8');
 const composer=app.slice(app.indexOf('<KeyboardComposer '),app.indexOf('</KeyboardComposer>'));
 assert.match(header,/accessibilityLabel="Back to Sessions"[\s\S]*?onPress=\{onBack\}/);
 assert.match(header,/accessibilityLabel="Search loaded messages"[\s\S]*?onPress=\{onSearchPress\}/);
 assert.doesNotMatch(header,/<ChatNavigation\b/);
 assert.ok(hasJsxProp(app,'ChatHeader','onBack',value=>ts.isJsxExpression(value)&&!!value.expression&&ts.isIdentifier(value.expression)&&value.expression.text==='goSessions'));
 assert.match(app,/function goSessions\(\)\{[^}]*navigate\('Agents'\)/);
 assert.ok(hasJsxProp(app,'ChatHeader','onSearchPress',(value,file)=>value.getText(file).includes('setMessageSearchScope(scope)')&&!value.getText(file).includes('setNavigationOpen')));
 assert.doesNotMatch(composer,/<ChatNavigation\b/);
 assert.match(app,/menu=\{screen==='Agents'\?sectionMenu:undefined\}/);
 assert.match(app,/active&&screen==='Agents'&&!agentTarget\?<ChatNavigation/);
 assert.equal((app.match(/<ChatNavigation\b/g)??[]).length,1);
 assert.match(shell,/selectSession\(\{backendId:value.backendId,chat:lastChats\[value.backendId\]\},'Agents',false\)/);
});
