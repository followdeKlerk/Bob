/** Pure TypeScript, zero-dependency, IANA timezone-aware 5-field cron evaluator.
 * Format: "minute hour day-of-month month day-of-week" (e.g., "30 8 * * 1-5"). */

type FieldSpec={values:Set<number>;wildcard:boolean};
type ParsedCron={minute:FieldSpec;hour:FieldSpec;dom:FieldSpec;month:FieldSpec;dow:FieldSpec};

function parseField(raw:string,min:number,max:number,mapSevenToZero=false):FieldSpec|undefined{
 const trimmed=raw.trim();
 if(!trimmed)return undefined;
 const wildcard=trimmed==='*';
 const values=new Set<number>();
 for(const part of trimmed.split(',')){
  const stepParts=part.split('/');
  if(stepParts.length>2)return undefined;
  const step=stepParts.length===2?Number(stepParts[1]):1;
  if(!Number.isInteger(step)||step<=0)return undefined;
  const range=stepParts[0]!;
  let start:number,end:number;
  if(range==='*'){
   start=min;end=max;
  }else if(range.includes('-')){
   const bounds=range.split('-');
   if(bounds.length!==2)return undefined;
   start=Number(bounds[0]);end=Number(bounds[1]);
   if(!Number.isInteger(start)||!Number.isInteger(end)||start<min||end>max||start>end)return undefined;
  }else{
   start=Number(range);
   if(!Number.isInteger(start)||start<min||start>max)return undefined;
   end=stepParts.length===2?max:start;
  }
  for(let v=start;v<=end;v+=step){
   values.add(mapSevenToZero&&v===7?0:v);
  }
 }
 return values.size?{values,wildcard}:undefined;
}

export function parseCron(expression:string):ParsedCron|undefined{
 const parts=expression.trim().split(/\s+/);
 if(parts.length!==5)return undefined;
 const minute=parseField(parts[0]!,0,59);
 const hour=parseField(parts[1]!,0,23);
 const dom=parseField(parts[2]!,1,31);
 const month=parseField(parts[3]!,1,12);
 const dow=parseField(parts[4]!,0,7,true);
 if(!minute||!hour||!dom||!month||!dow)return undefined;
 return {minute,hour,dom,month,dow};
}

export function validateCron(expression:string):boolean{
 return parseCron(expression)!==undefined;
}

const WEEKDAY_MAP:Record<string,number>={Sun:0,Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6};
const formatterCache=new Map<string,Intl.DateTimeFormat>();
function zonedFormatter(timeZone:string):Intl.DateTimeFormat{
 let fmt=formatterCache.get(timeZone);
 if(!fmt){
  fmt=new Intl.DateTimeFormat('en-US',{
   timeZone,
   year:'numeric',month:'numeric',day:'numeric',
   weekday:'short',hour:'numeric',minute:'numeric',hourCycle:'h23',
  });
  formatterCache.set(timeZone,fmt);
 }
 return fmt;
}

function zonedParts(ms:number,timeZone:string){
 const parts=zonedFormatter(timeZone).formatToParts(ms);
 let year=0,month=0,day=0,hour=0,minute=0,dow=0;
 for(const p of parts){
  if(p.type==='year')year=Number(p.value);
  else if(p.type==='month')month=Number(p.value);
  else if(p.type==='day')day=Number(p.value);
  else if(p.type==='hour')hour=Number(p.value)%24;
  else if(p.type==='minute')minute=Number(p.value);
  else if(p.type==='weekday')dow=WEEKDAY_MAP[p.value]??0;
 }
 return {year,month,day,hour,minute,dow};
}

function dayMatches(cron:ParsedCron,dom:number,dow:number):boolean{
 if(cron.dom.wildcard&&cron.dow.wildcard)return true;
 if(cron.dom.wildcard)return cron.dow.values.has(dow);
 if(cron.dow.wildcard)return cron.dom.values.has(dom);
 // Standard Vixie cron: if both DOM and DOW are restricted, either match fires.
 return cron.dom.values.has(dom)||cron.dow.values.has(dow);
}

/** Computes the next matching epoch ms strictly after `afterMs` in `timeZone`.
 * Steps cleanly by day/hour/minute so DST transitions stay exact in local wall time. */
export function nextCronTime(expression:string,timeZone:string,afterMs:number):number|undefined{
 const cron=parseCron(expression);
 if(!cron)return undefined;
 // Start at the next whole minute strictly after afterMs.
 let cursor=Math.floor(afterMs/60000)*60000+60000;
 const limit=afterMs+4*366*86400000;
 let guard=0;
 while(cursor<=limit&&guard++<200000){
  const p=zonedParts(cursor,timeZone);
  if(!cron.month.values.has(p.month)){
   // Jump ahead by ~1 day minus current hour/minute to land near 00:00 next day.
   const remainingMinutes=(24-p.hour)*60-p.minute;
   cursor+=Math.max(60,remainingMinutes)*60000;
   continue;
  }
  if(!dayMatches(cron,p.day,p.dow)){
   const remainingMinutes=(24-p.hour)*60-p.minute;
   cursor+=Math.max(60,remainingMinutes)*60000;
   continue;
  }
  if(!cron.hour.values.has(p.hour)){
   const remainingMinutes=60-p.minute;
   cursor+=Math.max(1,remainingMinutes)*60000;
   continue;
  }
  if(!cron.minute.values.has(p.minute)){
   cursor+=60000;
   continue;
  }
  return cursor;
 }
 return undefined;
}
