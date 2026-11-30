export type TokenKind='plain'|'keyword'|'string'|'comment'|'number'|'type'|'fn'|'added'|'removed'|'meta';
export type CodeToken={kind:TokenKind;text:string};

const MAX_HIGHLIGHT_CHARS=24000;

export const codePalettes={
 light:{
  plain:'#292720',
  keyword:'#7c3d82',
  string:'#2d6a4f',
  comment:'#7a7266',
  number:'#9c4a1a',
  type:'#1d5b8a',
  fn:'#6d4c1d',
  added:'#2d6a4f',
  removed:'#9b3428',
  meta:'#315c82',
 },
 dark:{
  plain:'#e8e0d2',
  keyword:'#d4a5e8',
  string:'#9fd1a8',
  comment:'#8c8a85',
  number:'#e8b07a',
  type:'#93c5e8',
  fn:'#e6cf8b',
  added:'#a9c9b1',
  removed:'#efb5ab',
  meta:'#adcbe3',
 },
} as const;

const KEYWORDS=new Set([
 'abstract','as','async','await','break','case','catch','class','const','continue','debugger','default','def','del',
 'do','elif','else','enum','except','export','extends','false','finally','fn','for','from','fun','func','function',
 'global','go','if','impl','import','in','inner','interface','is','lambda','let','loop','match','mut','new','nil',
 'none','None','not','null','object','or','override','package','pass','private','protected','pub','public','raise',
 'readonly','return','self','Self','static','struct','super','switch','then','this','throw','trait','true','True',
 'False','try','type','typeof','undefined','use','val','var','void','where','while','with','yield',
 'fi','done','esac','local','export','echo','cd','set','unset','shift','exit',
 'SELECT','FROM','WHERE','INSERT','INTO','VALUES','UPDATE','SET','DELETE','JOIN','LEFT','RIGHT','INNER','OUTER',
 'ON','GROUP','BY','ORDER','LIMIT','CREATE','TABLE','ALTER','DROP','AND','OR','NOT','NULL','AS','DISTINCT',
]);

function normalizeLang(lang?:string):string{
 const raw=(lang??'').trim().toLowerCase().split(/\s+/)[0]??'';
 if(raw==='js'||raw==='jsx'||raw==='mjs'||raw==='cjs')return 'js';
 if(raw==='ts'||raw==='tsx'||raw==='typescript')return 'ts';
 if(raw==='py'||raw==='python')return 'py';
 if(raw==='sh'||raw==='bash'||raw==='zsh'||raw==='shell')return 'sh';
 if(raw==='json'||raw==='jsonc')return 'json';
 if(raw==='diff'||raw==='patch')return 'diff';
 if(raw==='yaml'||raw==='yml')return 'yaml';
 if(raw==='sql')return 'sql';
 return raw;
}

function tokenizeDiff(source:string):CodeToken[]{
 const tokens:CodeToken[]=[];
 const lines=source.split('\n');
 for(let i=0;i<lines.length;i++){
  const line=lines[i]!;
  const suffix=i<lines.length-1?'\n':'';
  const kind:TokenKind=line.startsWith('+++')||line.startsWith('---')||line.startsWith('@@')?'meta'
   :line.startsWith('+')?'added'
   :line.startsWith('-')?'removed'
   :'plain';
  tokens.push({kind,text:line+suffix});
 }
 return tokens;
}

/** Lightweight, zero-dependency syntax tokenizer for mobile CodeBlock rendering. */
export function tokenizeCode(source:string,language?:string):CodeToken[]{
 if(!source||source.length>MAX_HIGHLIGHT_CHARS)return [{kind:'plain',text:source}];
 const lang=normalizeLang(language);
 if(!lang||lang==='text'||lang==='plain'||lang==='txt')return [{kind:'plain',text:source}];
 if(lang==='diff')return tokenizeDiff(source);
 const hashComments=lang==='py'||lang==='sh'||lang==='yaml'||lang==='toml'||lang==='rb'||lang==='r';
 const tokens:CodeToken[]=[];
 const push=(kind:TokenKind,text:string)=>{
  if(!text)return;
  const last=tokens[tokens.length-1];
  if(last&&last.kind===kind)last.text+=text;
  else tokens.push({kind,text});
 };
 let i=0;
 const len=source.length;
 while(i<len){
  const ch=source[i]!;
  const next=source[i+1];
  // Line comments
  if((ch==='/'&&next==='/')||(hashComments&&ch==='#')||(lang==='sql'&&ch==='-'&&next==='-')){
   const end=source.indexOf('\n',i);
   const stop=end===-1?len:end;
   push('comment',source.slice(i,stop));
   i=stop;
   continue;
  }
  // Block comments
  if(ch==='/'&&next==='*'){
   const end=source.indexOf('*/',i+2);
   const stop=end===-1?len:end+2;
   push('comment',source.slice(i,stop));
   i=stop;
   continue;
  }
  // Strings
  if(ch==='"'||ch==="'"||ch==='`'){
   let j=i+1;
   while(j<len){
    const c=source[j]!;
    if(c==='\\'&&j+1<len){j+=2;continue;}
    if(c===ch){j++;break;}
    if(c==='\n'&&ch!=='`')break;
    j++;
   }
   const literal=source.slice(i,j);
   if(lang==='json'&&ch==='"'){
    let k=j;while(k<len&&(source[k]===' '||source[k]==='\t'))k++;
    push(source[k]===':'?'type':'string',literal);
   }else{
    push('string',literal);
   }
   i=j;
   continue;
  }
  // Numbers
  if(ch>='0'&&ch<='9'&&(i===0||!/[A-Za-z0-9_$]/.test(source[i-1]!))){
   let j=i+1;
   while(j<len&&/[0-9a-fA-FxXoObB._eE+-]/.test(source[j]!)){
    if((source[j]==='+'||source[j]==='-')&&source[j-1]!=='e'&&source[j-1]!=='E')break;
    j++;
   }
   push('number',source.slice(i,j));
   i=j;
   continue;
  }
  // Identifiers / keywords / types / function calls
  if(/[A-Za-z_$]/.test(ch)){
   let j=i+1;
   while(j<len&&/[A-Za-z0-9_$]/.test(source[j]!))j++;
   const word=source.slice(i,j);
   if(KEYWORDS.has(word)||(lang==='sql'&&KEYWORDS.has(word.toUpperCase()))){
    push('keyword',word);
   }else if(word[0]!>='A'&&word[0]!<='Z'&&/[a-z]/.test(word)){
    push('type',word);
   }else if(source[j]==='('){
    push('fn',word);
   }else{
    push('plain',word);
   }
   i=j;
   continue;
  }
  push('plain',ch);
  i++;
 }
 return tokens;
}
