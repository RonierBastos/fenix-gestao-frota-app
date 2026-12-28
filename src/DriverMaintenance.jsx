import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Plus,Check,RefreshCw,Paperclip} from 'lucide-react';
import './driver-maintenance.css';
import DriverPhotoPicker from './DriverPhotoPicker.jsx';
import {queueJob,storeDraft,loadDraft,clearDraft} from './driver-offline.js';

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
const normalizedSearch=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim();

function MaintenanceItemPicker({items,value,onChange}){
 const selected=items.find(item=>item.id===value);
 const [query,setQuery]=useState(selected?.name||'');
 const [opened,setOpened]=useState(false);
 const [activeIndex,setActiveIndex]=useState(0);
 const inputRef=useRef(null);
 const dropdownId=useRef('maint-items-'+(globalThis.crypto?.randomUUID?.()||Math.random().toString(36).slice(2)));
 useEffect(()=>{if(value)setQuery(selected?.name||'')},[value,selected?.name]);
 const activeItems=useMemo(()=>items.filter(item=>item.active||item.id===value),[items,value]);
 const filtered=useMemo(()=>{
  const terms=normalizedSearch(query).split(/\s+/).filter(Boolean);
  return activeItems.filter(item=>terms.every(term=>normalizedSearch(item.name).includes(term)));
 },[activeItems,query]);
 const choose=item=>{
  onChange(item.id);
  setQuery(item.name);
  setOpened(false);
  setActiveIndex(0);
  inputRef.current?.blur();
 };
 const onKeyDown=e=>{
  if(e.key==='Escape'){setOpened(false);return}
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault();setOpened(true);
   setActiveIndex(index=>Math.max(0,Math.min(filtered.length-1,index+(e.key==='ArrowDown'?1:-1))));
  }
  if(e.key==='Enter'&&opened&&filtered.length){
   e.preventDefault();choose(filtered[Math.min(activeIndex,filtered.length-1)]);
  }
 };
 return <div className="driver-maint-combobox">
  <label htmlFor={dropdownId.current+'-input'}>Serviço *</label>
  <input id={dropdownId.current+'-input'} ref={inputRef} type="search" role="combobox"
   aria-autocomplete="list" aria-expanded={opened} aria-controls={dropdownId.current}
   aria-activedescendant={opened&&filtered[activeIndex]?dropdownId.current+'-'+filtered[activeIndex].id:undefined}
   autoComplete="off" placeholder="Digite para buscar o serviço…" required value={query}
   onFocus={()=>{setOpened(true);setActiveIndex(0)}}
   onBlur={()=>setTimeout(()=>setOpened(false),150)}
   onChange={e=>{setQuery(e.target.value);setOpened(true);setActiveIndex(0);if(value)onChange('')}}
   onKeyDown={onKeyDown}/>
  {opened&&<div id={dropdownId.current} className="driver-maint-combobox-options" role="listbox">
   {filtered.length===0?<div className="driver-maint-no-results">Nenhum item encontrado.</div>:
    filtered.slice(0,40).map((item,index)=><button key={item.id} id={dropdownId.current+'-'+item.id}
     type="button" role="option" aria-selected={item.id===value} className={index===activeIndex?'is-active':''}
     onMouseDown={e=>e.preventDefault()} onClick={()=>choose(item)}>
     {item.name}{item.id===value&&<Check size={16}/>}
    </button>)}
   {filtered.length>40&&<small>Mostrando 40 de {filtered.length} itens. Digite mais para refinar.</small>}
  </div>}
 </div>;
}

export default function DriverMaintenance({client,userId,vehicles,allowedVehicleIds}){
 const allowed=useMemo(()=>vehicles.filter(v=>allowedVehicleIds.includes(v.id)),[vehicles,allowedVehicleIds]);
 const [items,setItems]=useState([]),[rules,setRules]=useState([]);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [form,setForm]=useState(fresh),[files,setFiles]=useState([]),[draftReady,setDraftReady]=useState(false);
 const [dateManuallySet,setDateManuallySet]=useState(false);
 const documentsRef=useRef(null);
 useEffect(()=>{
  if(!userId)return;
  let active=true;setDraftReady(false);
  loadDraft(userId,'maintenance').then(draft=>{
   if(!active)return;
   if(draft?.form){
    const chosen=Boolean(draft.dateManuallySet);
    setDateManuallySet(chosen);
    setForm({...draft.form,performed_on:chosen?draft.form.performed_on:today()});
    setFiles(draft.files||[]);
   }
   setDraftReady(true);
  }).catch(()=>{if(active)setDraftReady(true)});
  return()=>{active=false};
 },[userId]);
 useEffect(()=>{
  if(!draftReady||!userId)return;
  const pristine=!form.vehicle_id&&!form.odometer&&!form.workshop&&!form.notes&&!form.labor_cost
   &&form.items.length===1&&!form.items[0].item_id&&!files.length;
  if(pristine)return;
  const timer=setTimeout(()=>{
   storeDraft(userId,'maintenance',{form,files,dateManuallySet}).catch(err=>setError('Não foi possível salvar o rascunho local: '+err.message));
  },700);
  return()=>clearTimeout(timer);
 },[userId,draftReady,form,files,dateManuallySet]);
 const getRule=(itemId,vehicleId)=>{
  const item=items.find(i=>i.id===itemId);
  const rule=rules.find(x=>x.item_id===itemId&&x.vehicle_id===vehicleId);
  return {km:rule?.interval_km??item?.interval_km,months:rule?.interval_months??item?.interval_months};
 };
 const load=async()=>{
  setLoading(true);setError('');
  const key='fenix-driver-maintenance-catalog:'+userId;
  let cached=false;
  try{
   const local=JSON.parse(localStorage.getItem(key)||'null');
   if(local&&Array.isArray(local.items)&&Array.isArray(local.rules)){
    setItems(local.items);setRules(local.rules);cached=true;
   }
  }catch{}
  if(!navigator.onLine){
   setLoading(false);
   if(!cached)setError('Sem conexão e ainda não existem itens de manutenção armazenados. Abra este módulo uma vez com internet.');
   return;
  }
  try{
   const [i,r]=await Promise.all([
    client.from('fenix_maintenance_items').select('id,name,active,requires_side,interval_km,interval_months').order('name'),
    client.from('fenix_maintenance_vehicle_rules').select('item_id,vehicle_id,interval_km,interval_months')
   ]);
   if(i.error||r.error){if(!cached)setError(i.error?.message||r.error?.message);return}
   setItems(i.data||[]);setRules(r.data||[]);
   try{localStorage.setItem(key,JSON.stringify({items:i.data||[],rules:r.data||[]}))}catch{}
  }catch(e){if(!cached)setError(e?.message||'Não foi possível carregar itens de manutenção.')}
  finally{setLoading(false)}
 };
 useEffect(()=>{if(client)load()},[client,allowedVehicleIds.join(',')]);
 const suggest=(line,vehicle_id,odometer,performed_on)=>{
  const rule=getRule(line.item_id,vehicle_id);
  return {...line,
   next_due_km:rule.km&&Number.isFinite(Number(odometer))&&odometer!==''?String(Number(odometer)+Number(rule.km)):line.next_due_km,
   next_due_date:rule.months?nextDate(performed_on,rule.months):line.next_due_date};
 };
 const changeMain=(key,val)=>{
  if(key==='performed_on')setDateManuallySet(true);
  setForm(f=>{
  const next={...f,[key]:val};
  if(['vehicle_id','odometer','performed_on'].includes(key))next.items=f.items.map(item=>suggest(item,next.vehicle_id,next.odometer,next.performed_on));
  return next;
 });
 };
 const changeLine=(key,field,value)=>setForm(f=>({...f,items:f.items.map(line=>{
  if(line.key!==key)return line;
  const next={...line,[field]:value};
  if(field==='item_id'){next.side='none';return suggest(next,f.vehicle_id,f.odometer,f.performed_on)}
  return next;
 })}));
 const reset=()=>{setForm(fresh());setFiles([]);setDateManuallySet(false)};
 useEffect(()=>{
  const refreshDate=()=>{
   if(document.visibilityState==='hidden'||dateManuallySet)return;
   setForm(prev=>prev.performed_on===today()?prev:{...prev,performed_on:today()});
  };
  document.addEventListener('visibilitychange',refreshDate);
  window.addEventListener('focus',refreshDate);
  return ()=>{document.removeEventListener('visibilitychange',refreshDate);window.removeEventListener('focus',refreshDate)};
 },[dateManuallySet]);
 const save=async e=>{
  e.preventDefault();if(busy)return;
  const dateToSave=dateManuallySet?form.performed_on:today();
  if(!allowedVehicleIds.includes(form.vehicle_id)){setError('Selecione um caminhão autorizado.');return}
  const odometer=Number(form.odometer);
  if(!dateToSave||dateToSave>today()||!Number.isSafeInteger(odometer)||odometer<0){setError('Confira data e quilometragem da manutenção.');return}
  if(!form.items.length||form.items.some(i=>!i.item_id||(i.next_due_km!==''&&(!Number.isSafeInteger(Number(i.next_due_km))||Number(i.next_due_km)<=odometer)))){
   setError('Informe os itens. Caso informe a próxima troca em km, ela deve ser maior que a quilometragem atual.');return;
  }
  if(Number(form.labor_cost||0)<0||form.items.some(i=>Number(i.cost||0)<0)){setError('Os valores não podem ser negativos.');return}
  const payload=form.items.map(i=>({item_id:i.item_id,side:i.side,next_due_km:i.next_due_km===''?null:Number(i.next_due_km),next_due_date:i.next_due_date||null,
   skip_date:!i.next_due_date,cost:i.cost===''?null:Number(i.cost),purchase_location:i.purchase_location.trim()||null,notes:i.notes||null}));
  if(files.some(f=>!f.size||f.size>50*1024*1024)){
   setError('Cada anexo deve ter até 50 MB e não pode estar vazio.');return;
  }
  if(!userId){setError('Sessão inválida. Entre novamente para registrar.');return}
  setBusy(true);setError('');setNotice('');
  try{
   const args={p_performed_on:dateToSave,p_odometer:odometer,p_labor_cost:Number(form.labor_cost||0),
    p_workshop:form.workshop||null,p_notes:form.notes||null,p_items:payload,p_vehicle_id:form.vehicle_id};
   await queueJob({userId,kind:'maintenance',payload:args,files});
   reset();
   await clearDraft(userId,'maintenance').catch(()=>{});
   setNotice('Manutenção e anexos salvos neste aparelho. O envio será feito automaticamente quando a rede estiver disponível. Confira a fila de sincronização.');
   window.dispatchEvent(new Event('fenix:offline-queue-updated'));
  }catch(e){setError('Não foi possível guardar os dados e fotos no aparelho: '+(e?.message||'erro desconhecido')+'. Não feche o formulário.')}
  finally{setBusy(false)}
 };
 if(!allowed.length)return <section className="driver-maint"><p>Nenhum caminhão foi autorizado para manutenção. Solicite ao administrador a vinculação.</p></section>;
 return <section className="driver-maint">
  <div className="driver-maint-head"><h2>Registrar manutenção</h2><button type="button" onClick={load} title="Atualizar itens"><RefreshCw size={18}/></button></div>
  {error&&<div className="driver-flash is-error" role="alert">{error}</div>}
  {notice&&<div className="driver-flash" role="status">{notice}</div>}
  {loading?<p>Carregando itens...</p>:<form className="driver-maint-form" onSubmit={save}>
   <label>Caminhão<select value={form.vehicle_id} required onChange={e=>changeMain('vehicle_id',e.target.value)}>
    <option value="">Selecione</option>{allowed.map(v=><option key={v.id} value={v.id}>{v.plate} — {v.model}</option>)}</select></label>
   <div className="driver-maint-two"><label>Data<input type="date" required value={dateManuallySet?form.performed_on:today()} onChange={e=>changeMain('performed_on',e.target.value)}/></label>
   <label>KM da manutenção<input type="number" min="0" required value={form.odometer} onChange={e=>changeMain('odometer',e.target.value)}/></label></div>
   <label>Nome da Oficina / Responsável<input value={form.workshop} onChange={e=>changeMain('workshop',e.target.value)} placeholder="Nome da oficina ou responsável"/></label>
   {form.items.map((line,index)=>{
    const item=items.find(i=>i.id===line.item_id);
    return <div className="driver-maint-line" key={line.key}>
     <div className="driver-maint-head"><strong>Item {index+1}</strong>{form.items.length>1&&<button type="button" onClick={()=>setForm(f=>({...f,items:f.items.filter(i=>i.key!==line.key)}))}>Remover item</button>}</div>
     <MaintenanceItemPicker items={items} value={line.item_id} onChange={id=>changeLine(line.key,'item_id',id)}/>
     {item?.requires_side&&<label>Lado<select required value={line.side} onChange={e=>changeLine(line.key,'side',e.target.value)}>
      <option value="none">Selecione</option><option value="left">Esquerdo</option><option value="right">Direito</option><option value="both">Ambos</option></select></label>}
     <div className="driver-maint-two"><label>Próxima troca (km) · opcional<input type="number" min="1" value={line.next_due_km} onChange={e=>changeLine(line.key,'next_due_km',e.target.value)}/></label>
     <label>Próxima data (opcional)<input type="date" value={line.next_due_date} onChange={e=>changeLine(line.key,'next_due_date',e.target.value)}/></label></div>
     <div className="driver-maint-two"><label>Valor da peça (R$)<input type="number" min="0" step="0.01" value={line.cost} onChange={e=>changeLine(line.key,'cost',e.target.value)}/></label>
     <label>Local da compra<input value={line.purchase_location} onChange={e=>changeLine(line.key,'purchase_location',e.target.value)}/></label></div>
     <label>Observação do item<input value={line.notes} onChange={e=>changeLine(line.key,'notes',e.target.value)}/></label>
    </div>
   })}
   <button type="button" className="driver-maint-outline" onClick={()=>setForm(f=>({...f,items:[...f.items,newLine()]}))}><Plus size={16}/> Adicionar item</button>
   <label>Mão de obra (R$)<input type="number" min="0" step="0.01" value={form.labor_cost} onChange={e=>changeMain('labor_cost',e.target.value)}/></label>
   <label>Observações gerais<textarea rows="2" value={form.notes} onChange={e=>changeMain('notes',e.target.value)}/></label>
   <div className="driver-maint-total">Total: <strong>{money(form.items.reduce((sum,i)=>sum+Number(i.cost||0),0)+Number(form.labor_cost||0))}</strong></div>
   <DriverPhotoPicker title="Fotos da manutenção" value={null} multiple accept="image/*"
    onSelect={selected=>setFiles(old=>[...old,...selected])} disabled={busy}/>
   <div className="driver-maint-document-picker">
    <span>Documentos, vídeos ou áudios (opcional)</span>
    <button type="button" disabled={busy} onClick={()=>documentsRef.current?.click()}><Paperclip size={17}/> Adicionar documentos</button>
    <input ref={documentsRef} type="file" multiple accept=".pdf,application/pdf,video/*,audio/*" aria-label="Adicionar documentos, vídeos ou áudios"
     onChange={e=>{setFiles(old=>[...old,...Array.from(e.target.files||[])]);e.target.value=''}}/>
   </div>
   {files.length>0&&<div className="driver-maint-files"><small>{files.length} arquivo(s) armazenado(s) ao registrar</small>
     {files.map((file,index)=><div className="driver-maint-selected-file" key={index}><span>{file.name}</span><button type="button" onClick={()=>setFiles(old=>old.filter((_,i)=>i!==index))}>Remover</button></div>)}
    </div>}
   <button type="submit" className="driver-maint-primary" disabled={busy}><Check size={18}/>{busy?'Salvando...':'Registrar manutenção'}</button>
  </form>}
 </section>;
}
