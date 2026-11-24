import {messageAttachmentRows as project} from '../message-attachment-rows';
import type {ReplyEntry} from '../chat-replies';
const image=(id:number,conversationId=7):ReplyEntry=>({id,kind:'bob.artifact',data:{id:`a841d08a-8b83-42cd-b8a7-${String(id).padStart(12,'0')}`,conversationId,name:`image-${id}.png`,mime:'image/png',size:20,sha256:'a'.repeat(64)}});
const owner=(id:number,files:unknown[]):ReplyEntry=>({id,kind:'bob.user',data:{requestId:`message-${id}`,text:'photos',attachments:files}});
test('association follows explicit metadata, not order, timestamps or filenames; source can be absent',()=>{
 const one=image(1),two=image(2),other=image(3),user=owner(9,[two.data,one.data]),raw=[one,other,user,two];
 const before=JSON.stringify(raw),rows=project(raw,raw,7);
 expect(rows.map(row=>row.id)).toEqual([3,9]);expect(rows[1].messageImages).toEqual([two.data,one.data]);expect(JSON.stringify(raw)).toBe(before);
 expect(project([user],[],7)[0].messageImages).toEqual([two.data,one.data]);
});
test('unknown legacy inputs, malformed metadata, duplicate claims and cross-conversation images fail closed',()=>{
 const one=image(1),foreign=image(2,8);
 for(const user of [owner(9,[foreign.data]),owner(9,[one.data,one.data]),owner(9,[{id:'invalid'}]),{id:9,kind:'bob.user',data:{text:'nearby'}}]){
  expect(project([one,user],[one,user],7).map(row=>row.id)).toEqual([1,9]);expect(project([one,user],[one,user],7)[1].messageImages).toBeUndefined();
 }
 const users=[owner(9,[one.data]),owner(10,[one.data])];const rows=project([one,...users],[one,...users],7);expect(rows.map(row=>row.id)).toEqual([1,9,10]);expect(rows.every(row=>!row.messageImages)).toBe(true);
});
test('nonimages and generated files stay independent, and projection fields cannot leak from another scope',()=>{
 const one=image(1),pdf={...image(2),data:{...image(2).data as object,name:'report.pdf',mime:'application/pdf'}},generated={...image(3),kind:'bob.file'},user=owner(9,[one.data,pdf.data]);
 const rows=project([one,pdf,generated,user],[one,pdf,generated,user],7);expect(rows.map(row=>row.id)).toEqual([2,3,9]);expect(rows[2].messageImages).toEqual([one.data]);
 const stale={...owner(10,[]),messageImages:[one.data as any]};expect(project([stale],[],8)[0].messageImages).toBeUndefined();
});
