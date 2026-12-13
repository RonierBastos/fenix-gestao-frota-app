import React,{useEffect,useMemo,useState} from 'react';
import {Wrench,Plus,Search,ChevronDown,ChevronUp,Check,X,RefreshCw,FileText} from 'lucide-react';
import './driver-maintenance.css';

const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const money=n=>Number(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const number=n=>Number(n||0).toLocaleString('pt-BR');
const dateBR=d=>d?new Date(d+'T12:00:00').toLocaleDateString('pt-BR'):'';
const newLine=()=>({key:globalThis.crypto?.randomUUID?.()||String(Math.random()),item_id:'',side:'none',next_due_km:'',next_due_date:'',cost:'',purchase_location:'',notes:''});
const fresh=()=>({vehicle_id:'',performed_on:today(),odometer:'',workshop:'',labor_cost:'',notes:'',items:[newLine()]});
const sideName={none:'',left:'Esquerdo',right:'Direito',both:'Ambos'};
function nextDate(value,months){
 if(!value||!months)return '';
 const [y,m,d]=value.split('-').map(Number);
 const first=new Date(y,m-1+Number(months),1,12);
 first.setDate(Math.min(d,new Date(first.getFullYear(),first.getMonth()+1,0).getDate()));
 return [first.getFullYear(),String(first.getMonth()+1).padStart(2,'0'),String(first.getDate()).padStart(2,'0')].join('-');
}
export default function DriverMaintenance({client,vehicles,allowedVehicleIds}){
 const allowed=useMemo(()=>vehicles.filter(v=>allowedVehicleIds.includes(v.id)),[vehicles,allowedVehicleIds]);
 const [items,setItems]=useState([]),[rules,setRules]=useState([]),[records,setRecords]=useState([]),[attachments,setAttachments]=useState([]);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [query,setQuery]=useState(''),[vehicleFilter,setVehicleFilter]=useState('all'),[expanded,setExpanded]=useState(new Set());
 const [editing,setEditing]=useState(null),[form,setForm]=useState(fresh),[files,setFiles]=useState([]);
 const getRule=(itemId,vehicleId)=>{
  const item=items.find(i=>i.id===itemId);
  const rule=rules.find(x=>x.item_id===itemId&&x.vehicle_id===vehicleId);
  return {km:rule?.interval_km??item?.interval_km,months:rule?.interval_months??item?.interval_months};
 };
 const load=async()=>{
  setLoading(true);setError('');
  const [i,r,rec,a]=await Promise.all([
   client.from('fenix_maintenance_items').select('id,name,active,requires_side,interval_km,interval_months').order('name'),
   client.from('fenix_maintenance_vehicle_rules').select('item_id,vehicle_id,interval_km,interval_months'),
   client.from('fenix_maintenance_records').select('id,vehicle_id,performed_on,odometer,workshop,labor_cost,notes,fenix_maintenance_record_items(id,item_id,side,next_due_km,next_due_date,cost,purchase_location,notes)').order('performed_on',{ascending:false}).limit(300),
   client.from('fenix_maintenance_attachments').select('id,record_id,filename,storage_path,mime_type,byte_size').limit(1000)
  ]);
  setLoading(false);
  if(i.error||r.error||rec.error||a.error){setError(i.error?.message||r.error?.message||rec.error?.message||a.error?.message);return}
  setItems(i.data||[]);setRules(r.data||[]);
  setRecords((rec.data||[]).filter(row=>allowedVehicleIds.includes(row.vehicle_id)));
  setAttachments(a.data||[]);
 };
 useEffect(()=>{if(client)load()},[client,allowedVehicleIds.join(',')]);
 const names=id=>items.find(i=>i.id===id)?.name||'Item';
 const matches=records.filter(r=>{
  if(vehicleFilter!=='all'&&r.vehicle_id!==vehicleFilter)return false;
  const truck=allowed.find(v=>v.id===r.vehicle_id);
  const words=[truck?.plate,truck?.model,r.workshop,r.performed_on,dateBR(r.performed_on),r.odometer,...(r.fenix_maintenance_record_items||[]).map(i=>names(i.item_id))].join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  return words.includes(query.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase());
 });
 const suggest=(line,vehicle_id,odometer,performed_on)=>{
  const rule=getRule(line.item_id,vehicle_id);
  return {...line,
   next_due_km:rule.km&&Number.isFinite(Number(odometer))&&odometer!==''?String(Number(odometer)+Number(rule.km)):line.next_due_km,
   next_due_date:rule.months?nextDate(performed_on,rule.months):line.next_due_date};
 };
 const changeMain=(key,val)=>setForm(f=>{
  const next={...f,[key]:val};
  if(['vehicle_id','odometer','performed_on'].includes(key)&&!editing)next.items=f.items.map(item=>suggest(item,next.vehicle_id,next.odometer,next.performed_on));
  return next;
 });
 const changeLine=(key,field,value)=>setForm(f=>({...f,items:f.items.map(line=>{
  if(line.key!==key)return line;
  const next={...line,[field]:value};
  if(field==='item_id'){next.side='none';return suggest(next,f.vehicle_id,f.odometer,f.performed_on)}
  return next;
 })}));
 const newRecord=()=>{setEditing('new');setForm({...fresh(),vehicle_id:vehicleFilter==='all'?'':vehicleFilter});setFiles([]);setError('');setNotice('')};
 const editRecord=r=>{
  setEditing(r.id);setFiles([]);setError('');
  setForm({vehicle_id:r.vehicle_id,performed_on:r.performed_on,odometer:String(r.odometer),workshop:r.workshop||'',labor_cost:String(r.labor_cost??''),
   notes:r.notes||'',items:(r.fenix_maintenance_record_items||[]).map(i=>({
    key:i.id,item_id:i.item_id,side:i.side||'none',next_due_km:String(i.next_due_km),next_due_date:i.next_due_date||'',
    cost:i.cost==null?'':String(i.cost),purchase_location:i.purchase_location||'',notes:i.notes||''
   }))});
 };
 const save=async e=>{
  e.preventDefault();if(busy)return;
  if(!allowedVehicleIds.includes(form.vehicle_id)){setError('Selecione um caminhão autorizado.');return}
  const odometer=Number(form.odometer);
  if(!form.performed_on||form.performed_on>today()||!Number.isSafeInteger(odometer)||odometer<0){setError('Confira data e quilometragem da manutenção.');return}
  if(!form.items.length||form.items.some(i=>!i.item_id||!Number.isSafeInteger(Number(i.next_due_km))||Number(i.next_due_km)<=odometer)){
   setError('Informe itens e a próxima troca em km, superior ao km realizado.');return;
  }
  if(Number(form.labor_cost||0)<0||form.items.some(i=>Number(i.cost||0)<0)){setError('Os valores não podem ser negativos.');return}
  const payload=form.items.map(i=>({item_id:i.item_id,side:i.side,next_due_km:Number(i.next_due_km),next_due_date:i.next_due_date||null,
   skip_date:!i.next_due_date,cost:i.cost===''?null:Number(i.cost),purchase_location:i.purchase_location.trim()||null,notes:i.notes||null}));
  setBusy(true);setError('');setNotice('');
  try{
   const args={p_performed_on:form.performed_on,p_odometer:odometer,p_labor_cost:Number(form.labor_cost||0),p_workshop:form.workshop||null,p_notes:form.notes||null,p_items:payload};
   const {data,error:saveErr}=editing==='new'
    ?await client.rpc('fenix_maintenance_save_record_with_labor',{...args,p_vehicle_id:form.vehicle_id})
    :await client.rpc('fenix_maintenance_update_record',{...args,p_record_id:editing});
   if(saveErr)throw new Error(saveErr.message);
   const errors=[];
   if(files.length){
    const {data:user}=await client.auth.getUser();
    for(const file of files){
     const ext=(file.name.split('.').pop()||'bin').replace(/[^a-z0-9]/gi,'').toLowerCase();
     if(!['jpg','jpeg','png','webp','heic','pdf','mp4','mov','webm','mp3','m4a','wav','ogg'].includes(ext)||file.size>50*1024*1024||file.size===0){errors.push(file.name+': tipo ou tamanho inválido');continue}
     const path=data+'/'+(globalThis.crypto?.randomUUID?.()||String(Date.now()))+'.'+ext;
     const {error:up}=await client.storage.from('fenix-maintenance').upload(path,file,{upsert:false});
     if(up){errors.push(file.name+': '+up.message);continue}
     const {error:meta}=await client.from('fenix_maintenance_attachments').insert({record_id:data,storage_path:path,filename:file.name.slice(0,240),
      mime_type:file.type||'application/octet-stream',byte_size:file.size,uploaded_by:user?.user?.id});
     if(meta){await client.storage.from('fenix-maintenance').remove([path]);errors.push(file.name+': '+meta.message)}
    }
   }
   setEditing(null);setFiles([]);await load();
   setNotice(errors.length?'Manutenção salva, mas alguns anexos falharam: '+errors.join('; '):'Manutenção salva com sucesso.');
   window.dispatchEvent(new Event('fenix:maintenance-updated'));
  }catch(e){setError(e?.message||'Erro ao salvar manutenção.')}
  finally{setBusy(false)}
 };
 const attachmentLink=async file=>{
  const {data,error:e}=await client.storage.from('fenix-maintenance').createSignedUrl(file.storage_path,180);
  if(e||!data?.signedUrl){setError('Não foi possível abrir o arquivo.');return}
  window.open(data.signedUrl,'_blank','noopener,noreferrer');
 };
 if(!allowed.length)return <section className="driver-maint"><p>Nenhum caminhão foi autorizado para manutenção. Solicite ao administrador a vinculação.</p></section>;
 return <section className="driver-maint">
  {error&&<div className="driver-flash is-error" role="alert">{error}</div>}
  {notice&&<div className="driver-flash" role="status">{notice}</div>}
  {editing? <form className="driver-maint-form" onSubmit={save}>
   <div className="driver-maint-head"><h2>{editing==='new'?'Nova manutenção':'Editar manutenção'}</h2><button type="button" onClick={()=>{setEditing(null);setError('')}}><X size={18}/> Fechar</button></div>
   <label>Caminhão<select value={form.vehicle_id} disabled={editing!=='new'} required onChange={e=>changeMain('vehicle_id',e.target.value)}>
    <option value="">Selecione</option>{allowed.map(v=><option key={v.id} value={v.id}>{v.plate} — {v.model}</option>)}</select></label>
   <div className="driver-maint-two"><label>Data<input type="date" required value={form.performed_on} onChange={e=>changeMain('performed_on',e.target.value)}/></label>
   <label>KM da manutenção<input type="number" min="0" required value={form.odometer} onChange={e=>changeMain('odometer',e.target.value)}/></label></div>
   <label>Oficina<input value={form.workshop} onChange={e=>changeMain('workshop',e.target.value)} placeholder="Nome da oficina"/></label>
   {form.items.map((line,index)=>{
    const item=items.find(i=>i.id===line.item_id);
    return <div className="driver-maint-line" key={line.key}>
     <div className="driver-maint-head"><strong>Item {index+1}</strong>{form.items.length>1&&<button type="button" onClick={()=>setForm(f=>({...f,items:f.items.filter(i=>i.key!==line.key)}))}>Remover</button>}</div>
     <label>Serviço<select required value={line.item_id} onChange={e=>changeLine(line.key,'item_id',e.target.value)}>
      <option value="">Selecione</option>{items.filter(i=>i.active||i.id===line.item_id).map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
     {item?.requires_side&&<label>Lado<select value={line.side} onChange={e=>changeLine(line.key,'side',e.target.value)}>
      <option value="none">Selecione</option><option value="left">Esquerdo</option><option value="right">Direito</option><option value="both">Ambos</option></select></label>}
     <div className="driver-maint-two"><label>Próxima troca (km)<input required type="number" min="1" value={line.next_due_km} onChange={e=>changeLine(line.key,'next_due_km',e.target.value)}/></label>
     <label>Próxima data (opcional)<input type="date" value={line.next_due_date} onChange={e=>changeLine(line.key,'next_due_date',e.target.value)}/></label></div>
     <div className="driver-maint-two"><label>Valor da peça (R$)<input type="number" min="0" step="0.01" value={line.cost} onChange={e=>changeLine(line.key,'cost',e.target.value)}/></label>
     <label>Local da compra<input value={line.purchase_location} onChange={e=>changeLine(line.key,'purchase_location',e.target.value)}/></label></div>
     <label>Observação do item<input value={line.notes} onChange={e=>changeLine(line.key,'notes',e.target.value)}/></label>
    </div>
   })}
   <button type="button" className="driver-maint-outline" onClick={()=>setForm(f=>({...f,items:[...f.items,newLine()]}))}><Plus size={16}/> Adicionar item</button>
   <label>Mão de obra (R$)<input type="number" min="0" step="0.01" value={form.labor_cost} onChange={e=>changeMain('labor_cost',e.target.value)}/></label>
   <label>Observações gerais<textarea rows="2" value={form.notes} onChange={e=>changeMain('notes',e.target.value)}/></label>
   <div className="driver-maint-total">Total estimado: <strong>{money(form.items.reduce((sum,i)=>sum+Number(i.cost||0),0)+Number(form.labor_cost||0))}</strong></div>
   <label>Adicionar comprovantes ou imagens<input type="file" multiple accept="image/*,.pdf,video/*,audio/*" onChange={e=>setFiles(Array.from(e.target.files||[]))}/></label>
   {files.length>0&&<small>{files.length} arquivo(s) selecionado(s)</small>}
   <button type="submit" className="driver-maint-primary" disabled={busy}><Check size={18}/>{busy?'Salvando...':'Salvar manutenção'}</button>
  </form>:
  <>
   <div className="driver-maint-toolbar"><button type="button" className="driver-maint-primary" onClick={newRecord}><Plus size={17}/> Nova manutenção</button>
    <button type="button" title="Atualizar" onClick={load}><RefreshCw size={18}/></button></div>
   <label className="driver-maint-search"><Search size={18}/><input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Pesquisar serviço, placa, data, km, oficina..."/></label>
   <label>Caminhão<select value={vehicleFilter} onChange={e=>setVehicleFilter(e.target.value)}><option value="all">Todos os autorizados</option>{allowed.map(v=><option key={v.id} value={v.id}>{v.plate} — {v.model}</option>)}</select></label>
   <small>{matches.length} manutenções encontradas</small>
   {loading?<p>Carregando histórico...</p>:matches.length===0?<p>Nenhuma manutenção encontrada.</p>:matches.map(r=>{
    const lines=r.fenix_maintenance_record_items||[];
    const open=expanded.has(r.id);
    const filesForRecord=attachments.filter(a=>a.record_id===r.id);
    return <article className="driver-maint-card" key={r.id}>
     <div className="driver-maint-card-head"><div><b>{allowed.find(v=>v.id===r.vehicle_id)?.plate||'Caminhão'}</b>
      <small>{dateBR(r.performed_on)} · {number(r.odometer)} km · {lines.length} {lines.length===1?'item':'itens'}</small></div>
      <button type="button" onClick={()=>editRecord(r)}>Editar</button></div>
     <div className="driver-maint-item-names">{lines.map(i=><div key={i.id}>{names(i.item_id)}{i.side&&i.side!=='none'?' · '+sideName[i.side]:''}
      <small>Próxima: {number(i.next_due_km)} km</small></div>)}</div>
     <button type="button" className="driver-maint-more" onClick={()=>setExpanded(s=>{const v=new Set(s);v.has(r.id)?v.delete(r.id):v.add(r.id);return v})}>
      {open?'Menos informações':'Mais informações'}{open?<ChevronUp size={15}/>:<ChevronDown size={15}/>}</button>
     {open&&<div className="driver-maint-details">
      <p>Oficina: {r.workshop||'Não informada'}</p>
      {lines.map(i=><p key={i.id}><b>{names(i.item_id)}:</b> peça {money(i.cost)}{i.purchase_location?' · Compra: '+i.purchase_location:''}{i.next_due_date?' · Próxima data: '+dateBR(i.next_due_date):''}</p>)}
      <p>Mão de obra: {money(r.labor_cost)}</p><strong>Total: {money(lines.reduce((x,i)=>x+Number(i.cost||0),Number(r.labor_cost||0)))}</strong>
      {r.notes&&<p>Observações: {r.notes}</p>}
      <div className="driver-maint-files"><b>Comprovantes ({filesForRecord.length})</b>
       {filesForRecord.map(a=><button type="button" key={a.id} onClick={()=>attachmentLink(a)}><FileText size={15}/>{a.filename}</button>)}
      </div>
     </div>}
    </article>
   })}
  </>}
 </section>;
}
