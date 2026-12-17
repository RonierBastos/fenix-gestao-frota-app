import {addMonth,monthDiff} from './parser.mjs';
import {effectiveRow} from './corrections.mjs';

const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const purchase=r=>r.kind==='compra'&&r.cents>0&&r.total>1;
export function keyed(inv){
 const counts=new Map();
 return inv.rows.map((r,index)=>{
  const base=[inv.cardId,r.last4,r.originalDate||r.date,r.description.trim().toUpperCase(),r.kind,r.total,addMonth(inv.month,1-r.current)].join('|');
  const n=(counts.get(base)||0)+1;counts.set(base,n);
  return {...r,key:r.seriesKey||base+'|'+n,cardId:inv.cardId,invoiceMonth:inv.month,line:index+1};
 });
}
export function prepare(db,inv){
 const seen=new Map();
 for(const prev of db.invoices.filter(i=>i.cardId===inv.cardId&&i.month<=inv.month).sort((a,b)=>b.month.localeCompare(a.month))){
  for(const raw of keyed(prev)){
   if(seen.has(raw.key)||raw.kind!=='compra')continue;
   const adjusted=effectiveRow(raw,db.notes[raw.key]);
   if(!purchase(raw)&&!purchase(adjusted))continue;
   const gap=monthDiff(inv.month,prev.month);
   seen.set(raw.key,{raw,adjusted,gap});
  }
 }
 const rows=keyed(inv),entries=[];
 for(const [index,r] of rows.entries()){
  if(!purchase(r))continue;
  const options=[];
  for(const {raw,adjusted,gap} of seen.values()){
   if(gap>0&&r.current===1)continue;
   const seq=raw.current+gap===r.current;
   const corrected=adjusted.current+gap===r.current;
   const date=!!r.originalDate&&r.originalDate===raw.originalDate;
   const price=r.cents===raw.cents,holder=!!r.holder&&norm(r.holder)===norm(raw.holder);
   const card=!!r.last4&&r.last4===raw.last4;
   const name=!!norm(r.description)&&norm(r.description)===norm(raw.description);
   const total=r.total===raw.total;
   if(!((seq||corrected)&&(date||name||((price||adjusted.cents===r.cents)&&(card||holder)))||date&&(name||price)&&(card||holder)))continue;
   const exact=seq&&date&&name&&price&&total&&card&&holder;
   options.push({raw,adjusted,exact,score:8*date+6*name+4*price+3*card+2*holder+3*seq+total});
  }
  options.sort((a,b)=>b.score-a.score||a.raw.line-b.raw.line);
  if(options.length)entries.push({index,r,options,choice:null});
 }
 const strong=new Map();
 for(const e of entries)for(const o of e.options.filter(o=>o.exact))strong.set(o.raw.key,(strong.get(o.raw.key)||0)+1);
 for(const e of entries){
  const matches=e.options.filter(o=>o.exact);
  if(matches.length===1&&strong.get(matches[0].raw.key)===1){e.choice=matches[0].raw.key;e.automatic=true}
 }
 return {entries,rows,cardId:inv.cardId,month:inv.month};
}
export function resolve(plan,inv){
 if(!plan||plan.cardId!==inv.cardId||plan.month!==inv.month)throw Error('Confira o cartão selecionado.');
 const choices=new Map(),used=new Set();
 for(const e of plan.entries){
  if(e.choice===null)throw Error('Revise as correspondências pendentes.');
  if(e.choice&&(!e.options.some(o=>o.raw.key===e.choice)||used.has(e.choice)))throw Error('Vincule cada compra anterior apenas uma vez.');
  if(e.choice)used.add(e.choice);
  choices.set(e.index,e.choice);
 }
 return inv.rows.map((r,i)=>{
  if(!purchase(r))return r;
  const seriesKey=choices.get(i)||'compra:'+crypto.randomUUID();
  return {...r,seriesKey};
 });
}
