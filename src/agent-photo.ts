import {inflateSync} from 'node:zlib';
import {z} from 'zod';

// Inline, metadata-free PNGs only. No file paths, remote URLs, SVG or credentials.
export const MAX_AGENT_PHOTO_BYTES=160000;
const prefix='data:image/png;base64,';
const crc=(bytes:Uint8Array)=>{let n=0xffffffff;for(const b of bytes){n^=b;for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);}return (n^0xffffffff)>>>0;};
export function validAgentPhoto(value:string):boolean{
 try{
  if(value.length>prefix.length+Math.ceil(MAX_AGENT_PHOTO_BYTES/3)*4||!value.startsWith(prefix))return false;
  const encoded=value.slice(prefix.length);
  if(!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded))return false;
  const b=Buffer.from(encoded,'base64');if(b.length>MAX_AGENT_PHOTO_BYTES||b.toString('base64')!==encoded||!b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return false;
  let at=8,width=0,height=0,channels=0,ended=false;const compressed:Buffer[]=[];
  while(at<b.length){
   if(at+12>b.length)return false;
   const size=b.readUInt32BE(at),end=at+12+size;if(end>b.length)return false;
   const type=b.toString('ascii',at+4,at+8),data=b.subarray(at+8,end-4);
   if(crc(b.subarray(at+4,end-4))!==b.readUInt32BE(end-4))return false;
   if(at===8){if(type!=='IHDR'||size!==13)return false;width=data.readUInt32BE(0);height=data.readUInt32BE(4);channels=data[9]===2?3:data[9]===6?4:0;if(!width||!height||width>192||height>192||data[8]!==8||!channels||data[10]||data[11]||data[12])return false;}
   else if(type==='IDAT'){compressed.push(data);}
   else if(type==='IEND'){if(size||end!==b.length)return false;ended=true;}
   else return false; // No EXIF, text, animations or ancillary payloads.
   at=end;
  }
  if(!ended||!compressed.length)return false;
  const stride=1+width*channels,raw=inflateSync(Buffer.concat(compressed),{maxOutputLength:stride*height});
  if(raw.length!==stride*height)return false;
  for(let row=0;row<height;row++)if(raw[row*stride]>4)return false;
  return true;
 }catch{return false;}
}
export const AgentPhoto=z.string().max(prefix.length+Math.ceil(MAX_AGENT_PHOTO_BYTES/3)*4).refine(validAgentPhoto,'Choose a valid PNG picture, up to 192 × 192 and 160 KB');
