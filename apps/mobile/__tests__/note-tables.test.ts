import {MarkdownIt} from 'react-native-markdown-display';
import {encodeTableCell,insertNoteTable,newNoteTable,noteTables,tableMarkdown} from '../note-tables';

test.each([
 '\t','\f',' ','\u00a0','\u1680','\u2000','\u2001','\u2002','\u2003','\u2004',
 '\u2005','\u2006','\u2007','\u2008','\u2009','\u200a','\u2028','\u2029','\u202f','\u205f','\u3000','\ufeff',
 ' \t\u00a0\u2003\ufeff',
])('boundary whitespace round trips through installed Markdown-it: %j',whitespace=>{
 const cells=[[`${whitespace}Header${whitespace}`,'H2'],[`${whitespace}keep${whitespace}`,'other']];
 const markdown=tableMarkdown(newNoteTable(),cells),table=noteTables(markdown)[0];
 expect(table.supported).toBe(true);
 expect(table.cells).toEqual(cells);
 // Independently inspect the installed parser's decoded inline tokens, not only
 // the helper's extraction, to catch parser trimming/normalization regressions.
 const parser=new MarkdownIt({html:false,linkify:false,typographer:false});
 const decoded=parser.parse(markdown,{}).filter((token:any)=>token.type==='inline').map((token:any)=>token.children.map((child:any)=>child.content).join(''));
 expect(decoded).toEqual(cells.flat());
 expect(tableMarkdown(table,table.cells)).toBe(markdown);
 const edited=table.cells.map(row=>[...row]);edited[1][1]='changed';
 const changed=tableMarkdown(table,edited);
 expect(noteTables(changed)[0].cells).toEqual(edited);
 expect(changed).toBe(markdown.replace('other','changed'));
});

test('mixed boundary whitespace keeps line-break normalization and literal escaping',()=>{
 const cells=[['H','H2'],['\t \u00a0\u2003\\ | **literal** &\nnext\r\nlast\r \t\u00a0\u2003','\t\u00a0 \u2003']];
 const source=tableMarkdown(newNoteTable(),cells);
 expect(noteTables(source)[0].cells).toEqual(cells.map(row=>row.map(cell=>cell.replace(/\r\n?/g,'\n'))));
 expect(source).toContain('&#9;&#32;&#160;&#8195;&#92;');
 expect(source).toContain('&#124;');expect(source).toContain('&#10;');
 expect(encodeTableCell('inside\t\u00a0\u2003space')).toBe('inside\t\u00a0\u2003space');
});
test('plain text cells round trip literal pipes, backslashes, Markdown, entities, whitespace and line breaks',()=>{
 const cells=[['Name','Value'],['a | b \\ c',' **literal** & <tag>\nnext\r\nlast ']];
 const markdown=tableMarkdown(newNoteTable(),cells),table=noteTables(markdown)[0];
 expect(table.supported).toBe(true);
 expect(table.cells).toEqual([cells[0],[cells[1][0],cells[1][1].replace(/\r\n/g,'\n')]]);
 expect(markdown).toContain('&#124;');expect(markdown).toContain('&#92;');
 expect(tableMarkdown(table,table.cells)).toBe(markdown);
 expect(encodeTableCell('a|b')).toBe('a&#124;b');
});
test('only top-level real tables; preserve all unrelated text, tasks and fenced examples',()=>{
 const example='| fake | table |\n| --- | --- |\n| x | y |';
 const source=`Before\n- [ ] Task\n\n\`\`\`md\n${example}\n\`\`\`\n\n~~~\n${example}\n~~~\n\n| Name | Value |\n| :--- | ---: |\n| A\\|B | C |\n\nAfter`;
 const tables=noteTables(source);expect(tables).toHaveLength(1);
 const table=tables[0];expect(table.cells[1][0]).toBe('A|B');expect(table.supported).toBe(true);
 const cells=table.cells.map(row=>[...row]);cells[1][1]='New';
 const changed=source.slice(0,table.start)+tableMarkdown(table,cells)+source.slice(table.end);
 expect(changed).toBe(source.replace('| A\\|B | C |','| A\\|B | New |'));
 expect(tableMarkdown(table,table.cells)).toBe(table.source);
});
test('rich and ragged tables are source-only instead of silently losing formatting or cells',()=>{
 for(const body of ['| A | B |\n|---|---|\n| **bold** | c |','| A | B |\n|---|---|\n| a | b | extra |','| A | B |\n|---|---|\n| a |']){
  const table=noteTables(body)[0];expect(table.supported).toBe(false);expect(tableMarkdown(table,table.cells)).toBe(body);
 }
 expect(noteTables('> | A | B |\n> |---|---|\n> |a|b|')).toHaveLength(0);
});
test('insertion keeps all original text, uses whole blocks and avoids even unclosed code fences',()=>{
 expect(insertNoteTable('before\nafter',2,'TABLE')).toBe('before\nafter\n\nTABLE');
 expect(insertNoteTable('',0,'TABLE')).toBe('TABLE');
 const fenced='Intro\n\n```md\ncode';
 const changed=insertNoteTable(fenced,fenced.length,'| A | B |\n|---|---|\n|a|b|');
 expect(noteTables(changed)).toHaveLength(1);expect(changed).toContain('```md\ncode');
 expect(insertNoteTable('Before\n\nAfter',0,'TABLE')).toBe('Before\n\nTABLE\n\nAfter');
});
test('larger grids retain every cell and source identity',()=>{
 const cells=Array.from({length:41},(_,r)=>Array.from({length:12},(_,c)=>`${r},${c} | \\`));
 const source=tableMarkdown(newNoteTable(),cells),table=noteTables(source)[0];
 expect(table.supported).toBe(true);expect(table.cells).toEqual(cells);expect(tableMarkdown(table,cells)).toBe(source);
});
