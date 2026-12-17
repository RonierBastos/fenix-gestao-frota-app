// Keep the statement immutable: adjustments are stored separately and keyed to
// the original installment occurrence. The next imported statement supersedes projections.
export function effectiveRow(raw, note = {}) {
 const fix=note.corrections?.[raw.invoiceMonth]||{};
 const out={...raw};
 for(const field of ['alias','category','holder','date','explanation']) {
   if(typeof note[field]==='string')out[field]=note[field];
 }
 if(Number.isSafeInteger(fix.cents))out.cents=fix.cents;
 if(Number.isInteger(fix.current)&&Number.isInteger(fix.total)&&fix.current>=1&&fix.total>=fix.current&&fix.total<=999){
   out.current=fix.current;out.total=fix.total;
 }
 out.edited=Boolean(out.alias||out.explanation||out.category!==raw.category||out.holder!==raw.holder||out.date!==raw.date||out.cents!==raw.cents||out.current!==raw.current||out.total!==raw.total);
 return out;
}
export function correctedReconciliation(inv, rawRows, notes){
 return inv.reconciled+rawRows.reduce((delta,r)=>delta+effectiveRow(r,notes[r.key]).cents-r.cents,0);
}
export function buildNote(previous,raw,values){
 const out={...previous,alias:values.alias.trim(),category:values.category,explanation:values.explanation.trim()};
 for(const field of ['holder','date']){
   if(values[field]===raw[field]||!values[field])delete out[field];else out[field]=values[field];
 }
 const prior={...(previous?.corrections||{})};
 const fix={};
 if(values.cents!==raw.cents)fix.cents=values.cents;
 if(values.current!==raw.current||values.total!==raw.total){fix.current=values.current;fix.total=values.total;}
 if(Object.keys(fix).length)prior[raw.invoiceMonth]=fix;else delete prior[raw.invoiceMonth];
 if(Object.keys(prior).length)out.corrections=prior;else delete out.corrections;
 return out;
}
