import {MarkdownIt} from 'react-native-markdown-display';
const parser=new MarkdownIt({html:false,linkify:false,typographer:false});
export type NoteTable={start:number;end:number;source:string;cells:string[][];raw:string[][];separator:string;supported:boolean};
export const newNoteTable=():NoteTable=>({start:0,end:0,source:'',cells:[['',''],['','']],raw:[],separator:'',supported:true});
function splitRow(line:string):string[]{
 const cells:string[]=[];let cell='',lastDelimiter=-1;
 for(let i=0;i<line.length;i++){
  if(line[i]==='\\'&&i+1<line.length){cell+=line[i]+line[++i];continue;}
  if(line[i]==='|'){cells.push(cell.trim());cell='';lastDelimiter=i;}else cell+=line[i];
 }
 cells.push(cell.trim());if(line.trimStart().startsWith('|'))cells.shift();if(lastDelimiter>=0&&!line.slice(lastDelimiter+1).trim())cells.pop();return cells;
}
/** Only top-level parser-recognized tables are offered. Lists, quotes and fences
 * remain Markdown-owned. Rich cells/ragged rows are readable but source-edit only. */
export function noteTables(body:string):NoteTable[]{
 const lines=body.split('\n'),offsets:number[]=[];let offset=0;
 for(const line of lines){offsets.push(offset);offset+=line.length+1;}
 const tokens=parser.parse(body,{}),tables:NoteTable[]=[];
 for(let i=0;i<tokens.length;i++){
  const token=tokens[i];if(token.type!=='table_open'||token.level!==0||!token.map)continue;
  const [from,to]=token.map;let j=i+1;const cells:string[][]=[];let supported=true;
  while(j<tokens.length&&tokens[j].type!=='table_close'){
   if(tokens[j].type==='tr_open')cells.push([]);
   if(tokens[j].type==='inline'){
    const children=tokens[j].children??[];
    if(children.some((child:any)=>child.type!=='text'))supported=false;
    cells[cells.length-1].push(children.map((child:any)=>child.content).join(''));
   }j++;
  }
  const raw=lines.slice(from,to).filter((_,index)=>index!==1).map(splitRow);
  if(!cells.length||raw.length!==cells.length||raw.some((row,index)=>row.length!==cells[0].length||row.length!==cells[index].length))supported=false;
  const start=offsets[from],end=to<lines.length?offsets[to]-1:body.length;
  tables.push({start,end,source:body.slice(start,end),cells,raw,separator:lines[from+1],supported});i=j;
 }
 return tables;
}
// Entities keep pipes, backslashes, Markdown punctuation and line breaks literal
// in both Markdown parsers and native Text, without enabling HTML rendering.
export function encodeTableCell(value:string):string{
 // Table cells are trimmed with String.trim(), not just ASCII-space trimming.
 // Escape boundary whitespace after line-break encoding to preserve normalization.
 return value.replace(/\r\n?/g,'\n').replace(/[&<>\\|\n*_`\[\]~!#]/g,char=>`&#${char.charCodeAt(0)};`).replace(/^\s+|\s+$/g,spaces=>Array.from(spaces,char=>`&#${char.charCodeAt(0)};`).join(''));
}
export function tableMarkdown(table:NoteTable,cells:string[][]):string{
 if(JSON.stringify(cells)===JSON.stringify(table.cells)&&table.source)return table.source;
 const rows=cells.map((row,r)=>'| '+row.map((cell,c)=>cell===table.cells[r]?.[c]&&table.raw[r]?.[c]!==undefined?table.raw[r][c]:encodeTableCell(cell)).join(' | ')+' |');
 rows.splice(1,0,cells[0].length===table.cells[0].length&&table.separator?table.separator:'| '+cells[0].map(()=>'---').join(' | ')+' |');
 return rows.join('\n');
}
/** Insert after the caret's complete line; never replace selected note text. */
export function insertNoteTable(body:string,caret:number,markdown:string):string{
 caret=Math.max(0,Math.min(caret,body.length));
 let next=body.indexOf('\n',caret),at=next<0?body.length:next;
 const lines=body.split('\n'),line=body.slice(0,caret).split('\n').length-1;
 const block=parser.parse(body,{}).find((token:any)=>token.level===0&&token.map&&token.map[0]<=line&&token.map[1]>line);
 if(block?.map){
  const boundary=block.type==='fence'||block.type==='code_block'?block.map[0]:block.map[1];
  at=boundary===0?0:Math.min(body.length,lines.slice(0,boundary).join('\n').length);
 }
 const before=body.slice(0,at),after=body.slice(at);
 const leading=!before||before.endsWith('\n\n')?'':before.endsWith('\n')?'\n':'\n\n';
 const trailing=!after||after.startsWith('\n\n')?'':after.startsWith('\n')?'\n':'\n\n';
 return before+leading+markdown+trailing+after;
}
