export const money=s=>Math.round(Number(String(s).replace(/[^\d,.-]/g,'').replace(/\./g,'').replace(',','.'))*100);
const monthNames=['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
const iso=(d,m,y)=>[y,String(m).padStart(2,'0'),String(d).padStart(2,'0')].join('-');
export function addMonth(m,n){const [y,x]=m.split('-').map(Number);const d=new Date(Date.UTC(y,x-1+n,1));return d.toISOString().slice(0,7)}
export const monthDiff=(a,b)=>{const [ay,am]=a.split('-').map(Number),[by,bm]=b.split('-').map(Number);return (ay-by)*12+am-bm};
const brDate=s=>{const m=s.match(/^(\d{1,2})\/(\d{2})\/(\d{4})$/);return m?iso(m[1],m[2],m[3]):null};
const sDate=s=>{const m=s.match(/^(\d{1,2})\s+([A-Z]{3})\s+(\d{4})$/i);return m?iso(m[1],monthNames.indexOf(m[2].toUpperCase())+1,m[3]):null};
const clean=s=>s.trim().replace(/\s+/g,' ');
function purchaseDate(s,due,current=1){if(!s)return null;const m=s.match(/^(\d{1,2})[\/ ](\d{2}|[A-Z]{3})$/i);if(!m)return null;const month=isNaN(+m[2])?monthNames.indexOf(m[2].toUpperCase())+1:+m[2];let [y]=addMonth(due.slice(0,7),-(current-1)).split('-').map(Number);const target=addMonth(due.slice(0,7),-(current-1));if(month>+target.slice(5))y--;return iso(m[1],month,y)}
function row({description,date,holder='',last4='',cents,current=1,total=1,kind='compra',city='',due}){return {description:clean(description),date:purchaseDate(date,due,current),originalDate:date||'',holder:clean(holder),last4,cents,current,total,kind,city:clean(city),category:'Sem categoria'};}
const signedCaixa=s=>/^\d[\d.]*,\d{2}\s*[DC]$/.test(s);
const sicoobAmount=s=>/^-?R\$\s*[\d.]+,\d{2}$/.test(s);
function parseCaixa(pages){
 const cover=pages[0],all=pages.flat();const due=brDate(cover[cover.indexOf('VENCIMENTO')+1]||'');const total=money(cover[cover.indexOf('VALOR TOTAL DESTA FATURA')+1]);if(!due||!Number.isFinite(total))throw Error('Vencimento ou valor total não identificado.');
 const main4=(cover[0].match(/XXXX\.([0-9]{4})/)||[])[1]||'';
 const limits=all.indexOf('Limites');const near=all.slice(limits,limits+20);const limit=money(near[near.indexOf('TOTAL')+1]),available=money(near[near.indexOf('DISPONIVEL')+1]);
 const p=pages.slice(1).flat();let start=p.indexOf('Demonstrativo');let holder='',last4='',section='ajuste',rows=[],previous=0,payments=0;
 for(let i=start+1;i<p.length;i++){
  const t=p[i];if(/^Valor total desta fatura/i.test(t))break;
  const h=t.match(/^(.+) \(Cartão (\d{4})\)$/i);
  if(h && !/^(COMPRAS|OUTROS|SAQUES|TOTAL|ENCARGOS|PARCELAMENTO)/i.test(t)){holder=h[1];last4=h[2];section='compra';continue}
  if(/^COMPRAS PARCELADAS/i.test(t)){section='parcelada';continue}
  if(/^COMPRAS \(/i.test(t)){section='compra';continue}
  if(/^ANUIDADE$/i.test(t)){section='anuidade';continue}
  if(/^(OUTROS|ENCARGOS|SAQUES|PARCELAMENTO) \(/i.test(t)){section='encargo';continue}
  if(section==='anuidade'&&/^ANUIDADE .+/i.test(t)){
   let vals=[t],j=i+1;while(j<p.length&&j<i+6&&!signedCaixa(p[j]))vals.push(p[j++]);if(signedCaixa(p[j]||'')){
    const desc=vals.join(' '),m=desc.match(/(\d+)\s*\/\s*(\d+)\s*$/);const amt=money(p[j])*(p[j].endsWith('C')?-1:1);rows.push(row({description:desc.replace(/\d+\s*\/\s*\d+\s*$/,''),holder,last4,cents:amt,current:m?+m[1]:1,total:m?+m[2]:1,kind:'anuidade',due}));i=j;continue;
   }
  }
  if(!/^\d{2}\/\d{2}$/.test(t))continue;
  let j=i+1;while(j<p.length&&j<i+9&&!signedCaixa(p[j])&&!/^\d{2}\/\d{2}$/.test(p[j]))j++;
  if(!signedCaixa(p[j]||''))continue;
  let fields=p.slice(i+1,j),d=fields[0]||'',amt=money(p[j])*(p[j].endsWith('C')?-1:1);i=j;
  if(/TOTAL DA FATURA ANTERIOR/i.test(d)){previous+=amt;continue}if(/OBRIGADO PELO PAGAMENTO|PAGAMENTO (RECEBIDO|DE FATURA)/i.test(d)){payments-=amt;continue}
  let m=fields.join(' ').match(/\b(\d{1,2})\s+DE\s+(\d{1,2})\b/i);
  if(section==='parcelada'&&!m)continue;
  rows.push(row({description:d.replace(/\s*\d{1,2}\s+DE\s+\d{1,2}\s*$/i,''),date:t,holder,last4,cents:amt,current:m?+m[1]:1,total:m?+m[2]:1,kind:section==='parcelada'?'compra':section,city:fields.length>(m?2:1)?fields.at(-1):'',due}));
 }
 return {bank:'Caixa',main4,due,month:due.slice(0,7),total,limit,available,previous,payments,rows};
}
function parseSicoob(pages){
 const cover=pages[0],due=cover.map(sDate).find(Boolean);const total=money(cover[cover.indexOf('no valor total de')+1]);if(!due||!Number.isFinite(total))throw Error('Vencimento ou total Sicoob não identificado.');
 const limit=money(cover[cover.indexOf('SAQUE:')+2+1]||''); // verified below by section
 const limits=cover.filter(sicoobAmount);const creditLimit=money(limits[2]);const available=money(limits[4]);
 let rows=[],holder='',last4='',previous=0,payments=0;
 const start=pages.findIndex(a=>a.some(t=>/^LANÇAMENTOS - SICOOB/.test(t)));if(start<0)throw Error('Seção de lançamentos não localizada.');
 const p=pages.slice(start).flat();
 for(let i=0;i<p.length;i++){
  const t=p[i];if(/^Veja como você usou/.test(t))break;
  if(/^SALDO ANTERIOR$/.test(t)&&sicoobAmount(p[i+1])){previous=money(p[++i]);continue}
  if(/^\d{4}$/.test(p[i+1]||'')&&!/^TOTAL|^DATA|^R\$/.test(t)&&!/^\d/.test(t)){holder=t;last4=p[++i];continue}
  if(!/^\d{1,2}\s+[A-Z]{3}$/.test(t))continue;
  let j=i+1;while(j<p.length&&j<i+9&&!sicoobAmount(p[j])&&!/^\d{1,2}\s+[A-Z]{3}$/.test(p[j]))j++;
  if(!sicoobAmount(p[j]||''))continue;
  let fields=p.slice(i+1,j),d=fields[0]||'',amt=money(p[j]);i=j;
  if(/^PAGAMENTO/i.test(d)){payments-=amt;continue}
  let m=fields.join(' ').match(/\b(\d{1,2})\/(\d{1,2})\b/);
  let kind=/ANUIDADE/i.test(d)?'anuidade':amt<0?'ajuste':'compra';
  rows.push(row({description:d.replace(/\s*\d{1,2}\/\d{1,2}\s*$/,''),date:t,holder,last4,cents:amt,current:m?+m[1]:1,total:m?+m[2]:1,kind,city:fields.at(-1),due}));
 }
 return {bank:'Sicoob',main4:'',due,month:due.slice(0,7),total,limit:creditLimit,available,previous,payments,rows};
}
export function parseStatement(pages){
 const flat=pages.flat();const result=flat.some(x=>/LANÇAMENTOS - SICOOB|SICOOB CREDI/i.test(x))?parseSicoob(pages):flat.some(x=>/Cartões Caixa|CARTÕES CAIXA/i.test(x))?parseCaixa(pages):null;
 if(!result||!result.rows.length)throw Error('Formato não reconhecido. Envie uma fatura digital Caixa ou Sicoob com lançamentos.');
 result.reconciled=result.rows.reduce((s,r)=>s+r.cents,0)+result.previous-result.payments;return result;
}
