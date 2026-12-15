import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient } from '@supabase/supabase-js';
import { LayoutDashboard, Truck, Users, Wrench, Fuel, FileText, Bell, Plus, Search, LogOut, Menu, X, ShieldCheck, Cloud, CloudOff, Pencil, Trash2, CheckCircle2, AlertTriangle, Sun, Moon } from 'lucide-react';
import './styles.css';
import './fenix-theme.css';
import DriverWorkspace from './DriverWorkspace.jsx';
import {calculateFleetFuelAverages,calculateFleetFuelIntervals} from './fenix-fuel-averages.js';
import FenixReports from './FenixReports.jsx';
import { Capacitor } from '@capacitor/core';
import { startNativeUpdates } from './native-updates.js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
// Manter a sessão no aparelho entre fechamentos e reaberturas do aplicativo.
// Guardamos os tokens gerenciados pelo Supabase, nunca a senha do motorista.
const supabase = supabaseUrl && supabaseKey && !supabaseUrl.includes('SEU-PROJETO')
  ? createClient(supabaseUrl, supabaseKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: !Capacitor.isNativePlatform(),
        storage: window.localStorage,
        storageKey: 'fenix-gestao-frota-auth'
      }
    })
  : null;
const demoVehicles = [
  {id:'demo-1',plate:'ABC1D23',model:'Iveco Daily',kind:'Guincho plataforma',fuel:'Diesel S500',odometer:85420,status:'Em operação',notes:'',created_at:new Date().toISOString()},
  {id:'demo-2',plate:'DEF4G56',model:'Mercedes-Benz Sprinter',kind:'Guincho leve',fuel:'Diesel S500',odometer:62150,status:'Em operação',notes:'',created_at:new Date().toISOString()},
  {id:'demo-3',plate:'GHI7J89',model:'VW Delivery',kind:'Guincho pesado',fuel:'Diesel S500',odometer:109830,status:'Manutenção próxima',notes:'',created_at:new Date().toISOString()},
  {id:'demo-4',plate:'JKL2M34',model:'Fiat Strada',kind:'Apoio',fuel:'Flex',odometer:38900,status:'Em operação',notes:'',created_at:new Date().toISOString()}
];
const nav = [
  ['Painel',LayoutDashboard],['Veículos',Truck],['Equipe',Users],['Abastecimentos',Fuel],['Manutenção',Wrench],['Relatórios',FileText],['Alertas',Bell]
];
const vehicleFuelChoices=['Diesel S500','Diesel S10','Arla-32','Gasolina','Etanol','GNV'];
const fuelsForVehicle=vehicle=>Array.isArray(vehicle?.fuel_types)&&vehicle.fuel_types.length
  ?vehicle.fuel_types.filter(f=>vehicleFuelChoices.includes(f))
  :vehicle?.fuel==='Flex'?['Gasolina','Etanol']:vehicleFuelChoices.includes(vehicle?.fuel)?[vehicle.fuel]:['Diesel S10'];
function readLocal(){try{return JSON.parse(localStorage.getItem('fenix_vehicles')||'null')||demoVehicles}catch{return demoVehicles}}
// Data e hora locais do motorista no momento em que abre um novo abastecimento.
function currentLocalDateTime(){
  const now=new Date();
  const p=n=>String(n).padStart(2,'0');
  return `${now.getFullYear()}-${p(now.getMonth()+1)}-${p(now.getDate())}T${p(now.getHours())}:${p(now.getMinutes())}`;
}
// Datas de filtros devem seguir o calendário local, sem conversão para UTC.
function localDateKey(date){
  const pad=n=>String(n).padStart(2,'0');
  return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`;
}
function localMonthKey(date=new Date()){return localDateKey(date).slice(0,7);}
function monthDateRange(date){
  const year=date.getFullYear(),month=date.getMonth();
  return {start:localDateKey(new Date(year,month,1)),
    end:localDateKey(new Date(year,month+1,0)),month:localMonthKey(date)};
}
function historyPresetDates(preset){
  const now=new Date(),year=now.getFullYear(),month=now.getMonth();
  if(preset==='current')return monthDateRange(now);
  if(preset==='previous')return monthDateRange(new Date(year,month-1,1));
  if(preset==='three')return {start:localDateKey(new Date(year,month-2,1)),
    end:localDateKey(new Date(year,month+1,0)),month:'Todos'};
  if(preset==='year')return {start:localDateKey(new Date(year,0,1)),
    end:localDateKey(new Date(year,11,31)),month:'Todos'};
  if(preset==='all')return {start:'',end:'',month:'Todos'};
  return null;
}
function fuelingTime(record){return record.fueling_at||record.created_at;}
// Não inferir tanque cheio dos relatórios históricos: o sistema antigo não coletava essa informação.
function tankStatus(record){
  if(['full','partial','unknown','assumed_full','assumed_partial'].includes(record?.tank_fill_status))return record.tank_fill_status;
  return record?.full_tank ? 'full' : 'partial';
}
// Apenas o administrador pode desconsiderar o intervalo da média.
// Isso não retira combustível, valor ou quilometragem do histórico.
function excludeFromAdjustedFuelAverage(plate,record,km,liters){
  return record?.exclude_from_adjusted_average===true;
}
function tankStatusLabel(record){
  const status=tankStatus(record);
  if(status==='full')return 'Cheio confirmado';
  if(status==='partial')return 'Parcial confirmado';
  if(status==='assumed_full')return 'Cheio presumido (histórico)';
  if(status==='assumed_partial')return 'Parcial presumido (histórico)';
  return record?.exclude_from_adjusted_average ? 'Não informado · intervalo suspeito' : 'Não informado';
}

const defaultAlertLimits={
  KZS2C28:{min:4.50,max:9.50},
  SRJ0J93:{min:5.50,max:12.00},
  SQZ0G45:{min:6.00,max:15.00}
};
function alertDefaults(plate){return defaultAlertLimits[String(plate||'').toUpperCase().replace(/[^A-Z0-9]/g,'')]||{min:4,max:15};}

function classifyFuelingAverage(average,min,max){
  if(!Number.isFinite(average)||!Number.isFinite(min)||!Number.isFinite(max)||min<=0||max<=min)
    return {level:'none',label:'Sem referência'};
  if(average<min)return {level:'critical',label:'Abaixo do mínimo'};
  if(average>max)return {level:'critical',label:'Acima do máximo'};
  // Faixa amarela: até 15% do limite mínimo, respeitando um quarto da faixa total.
  const nearBand=Math.min(min*0.15,(max-min)/4);
  if(average<=min+nearBand||average>=max-nearBand)
    return {level:'warning',label:'Perto do limite'};
  return {level:'good',label:'Dentro da faixa'};
}
// Ícone de tanque criado no próprio aplicativo: preenchimento inteiro ou pela metade.
// Registros antigos são identificados como presumidos, nunca como cheios confirmados.
function FuelTankGauge({record}){
  const status=tankStatus(record);
  const full=status==='full'||status==='assumed_full';
  const partial=status==='partial'||status==='assumed_partial';
  const inferred=status==='assumed_full'||status==='assumed_partial';
  const description=tankStatusLabel(record);
  const text=inferred?(full?'Cheio (pres.)':'Parcial (pres.)'):
    status==='full'?'Cheio':status==='partial'?'Parcial':'Não informado';
  return <span className={'fenix-fuel-tank-gauge '+(full?'is-full':partial?'is-partial':'is-unknown')+
    (inferred?' is-presumed':'')} title={description} aria-label={'Tanque: '+description}>
    <svg viewBox="0 0 34 30" width="30" height="27" aria-hidden="true" focusable="false">
      {/* Bomba de combustível com mangueira e bico. */}
      <rect x="4.5" y="7" width="19" height="19" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.7"/>
      <rect x="7.5" y="10" width="13" height="7" rx="1" fill="none" stroke="currentColor" strokeWidth="1.4"/>
      {(full||partial)&&<rect x="7.7" y={full?10.2:13.6} width="12.6" height={full?6.6:3.2}
        rx="0.8" fill="currentColor" opacity={inferred?0.6:0.85}/>}
      {!full&&!partial&&<text x="14" y="16" textAnchor="middle"
        fontSize="7" fontWeight="800" fill="currentColor">?</text>}
      <path d="M10 7V4h8v3M10 26v2h8v-2M23.5 10h3l3.5 4v8.5a2.2 2.2 0 0 1-4.4 0v-4"
        fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M26.5 10v4h3.2" fill="none" stroke="currentColor" strokeWidth="1.4"/>
    </svg>
    <small>{text}</small>
  </span>;
}
function FuelingAverageBadge({record,metric}){
  if(!metric)return <span className="fenix-fuelings-avg-badge is-neutral"
    title={record.fuel_type==='Arla-32'
      ?'Arla-32 não possui média em km/L por abastecimento.'
      :'Sem intervalo confiável de quilometragem e volume para este lançamento.'}>
      <strong>—</strong>
    </span>;
  const unit=metric.unit;
  // Os limites configurados são em km/L; não aplicá-los a GNV (km/m³).
  const assessment=metric.excluded
    ?{level:'neutral',label:'Média desconsiderada manualmente pelo administrador'}
    :unit==='km/m³'
      ?{level:'neutral',label:'Sem limite GNV'}
      :classifyFuelingAverage(metric.average,metric.min,metric.max);
  const tooltip=assessment.label+': '+formatKmL(metric.average).replace('km/L',unit)+
    (unit==='km/m³'
      ?'. Os limites atuais são em km/L e não se aplicam ao GNV.'
      :'. Faixa configurada para este veículo: '+metric.min.toFixed(2)+' a '+metric.max.toFixed(2)+' '+unit)+
    (metric.estimated?'. Estimativa: sem dois tanques cheios confirmados.':'')+
    (metric.excluded?'. Desconsiderada por decisão administrativa: KM, litros e valores continuam contabilizados.':'')+
    '. Um abastecimento parcial pode distorcer o consumo aparente.';
  return <span className={'fenix-fuelings-avg-badge is-'+assessment.level} title={tooltip}
    aria-label={tooltip}>
    <strong>{Number(metric.average).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})} {unit}{metric.excluded?' · Desconsiderada':''}</strong>
  </span>;
}
function formatKmL(value){return Number(value).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})+' km/L';}
function localDateTimeInput(value){
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return currentLocalDateTime();
  const p=n=>String(n).padStart(2,'0');
  return `${date.getFullYear()}-${p(date.getMonth()+1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`;
}
function formatFuelPrice(value,unit='L'){
  return Number(value).toLocaleString('pt-BR',{
    style:'currency',currency:'BRL',minimumFractionDigits:2,maximumFractionDigits:4
  })+'/'+unit;
}
function fuelingUnitPrice(record){
  const stored=Number(record.unit_price);
  if(record.unit_price!==null&&record.unit_price!==undefined&&Number.isFinite(stored))return stored;
  const quantity=Number(record.liters),total=Number(record.total_amount);
  return quantity>0&&Number.isFinite(total)?total/quantity:null;
}
// Atualiza o valor total ao editar quantidade ou preço unitário, arredondando para centavos.
function totalFromQuantityAndPrice(quantity,price){
  if(quantity===''||price==='')return null;
  const q=Number(quantity),p=Number(price);
  return Number.isFinite(q)&&Number.isFinite(p)&&q>0&&p>=0 ? (Math.round((q*p+Number.EPSILON)*100)/100).toFixed(2) : null;
}
function playLiveFuelingSound(context){
 if(!context||context.state!=='running')return;
 const start=context.currentTime;
 for(const [index,frequency] of [[0,740],[1,940]]){
   const oscillator=context.createOscillator(),gain=context.createGain();
   const at=start+index*0.23;
   oscillator.type='sine';oscillator.frequency.value=frequency;
   gain.gain.setValueAtTime(.0001,at);
   gain.gain.exponentialRampToValueAtTime(.095,at+.025);
   gain.gain.exponentialRampToValueAtTime(.0001,at+.20);
   oscillator.connect(gain);gain.connect(context.destination);
   oscillator.start(at);oscillator.stop(at+.21);
 }
}
function fuelingAlertKey(event){return 'fuel:'+String(event.id)+':'+String(event.kind);}
function maintenanceAlertKey(vehicle){
 if(vehicle.maintenanceItemId)return 'maintenance:item:'+String(vehicle.id)+':'+vehicle.maintenanceItemId+':'+(vehicle.side||'none')+':'+vehicle.recordId+':'+vehicle.status;
 const phase=vehicle.status==='Manutenção próxima'?'upcoming':'in-progress';
 return 'maintenance:'+String(vehicle.id)+':'+phase;
}

function MaintenanceWorkspace({client,vehicles,admin,manager,notify}){
 const [catalog,setCatalog]=useState([]),[records,setRecords]=useState([]),[due,setDue]=useState([]),[vehicleRules,setVehicleRules]=useState([]);
 const [attachments,setAttachments]=useState([]),[newFiles,setNewFiles]=useState([]),[uploadingRecord,setUploadingRecord]=useState(null);
 const [confirmAttachmentDelete,setConfirmAttachmentDelete]=useState(null),[deletingAttachment,setDeletingAttachment]=useState(null);
 const [imagePreviews,setImagePreviews]=useState({});
 const [ruleItemId,setRuleItemId]=useState(null),[ruleVehicleId,setRuleVehicleId]=useState('');
 const [ruleForm,setRuleForm]=useState({interval_km:'',interval_months:'',alert_first_km:'2000',alert_second_km:'1000',alert_days:'30',requires_side:false});
 const [vehicleRuleForm,setVehicleRuleForm]=useState({interval_km:'',interval_months:'',alert_first_km:'',alert_second_km:'',alert_days:''});
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const [catalogOpen,setCatalogOpen]=useState(false),[newItemName,setNewItemName]=useState('');
 const [catalogEditId,setCatalogEditId]=useState(null),[catalogEditName,setCatalogEditName]=useState(''),[catalogEditDescription,setCatalogEditDescription]=useState('');
 const [catalogConfirmDelete,setCatalogConfirmDelete]=useState(null);
 const [formOpen,setFormOpen]=useState(false),[editingRecordId,setEditingRecordId]=useState(null),[selectedVehicle,setSelectedVehicle]=useState('all');
 const [dueExpanded,setDueExpanded]=useState(false),[duePage,setDuePage]=useState(1);
 const [historySearch,setHistorySearch]=useState(''),[expandedHistoryIds,setExpandedHistoryIds]=useState(()=>new Set());
 const toggleHistory=id=>setExpandedHistoryIds(previous=>{const next=new Set(previous);next.has(id)?next.delete(id):next.add(id);return next});
 const localToday=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
 const blankLine=()=>({key:Math.random().toString(36).slice(2),item_id:'',side:'none',next_due_km:'',next_due_date:'',cost:'',purchase_location:'',notes:'',kmManual:false,dateManual:false});
 const asOptional=n=>n===''||n===null||n===undefined?null:Number(n);
 const getRule=(itemId,vehicleId)=>{
   const item=catalog.find(i=>i.id===itemId);
   const override=vehicleRules.find(v=>v.item_id===itemId&&v.vehicle_id===vehicleId);
   return item?{...item,interval_km:override?.interval_km??item.interval_km,
      interval_months:override?.interval_months??item.interval_months,
      alert_first_km:override?.alert_first_km??item.alert_first_km,
      alert_second_km:override?.alert_second_km??item.alert_second_km,
      alert_days:override?.alert_days??item.alert_days}:null;
 };
 function suggestDate(day,months){
   if(!day||!months)return '';
   const bits=day.split('-').map(Number);
   if(bits.length!==3||bits.some(n=>!n))return '';
   const d=new Date(bits[0],bits[1]-1,1,12);
   d.setMonth(d.getMonth()+Number(months));
   d.setDate(Math.min(bits[2],new Date(d.getFullYear(),d.getMonth()+1,0).getDate()));
   return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
 }
 const suggestLine=(line,f,force=false)=>{
   if(!line.item_id)return line;
   const rule=getRule(line.item_id,f.vehicle_id);
   if(!rule)return line;
   const km=Number(f.odometer);
   return {...line,
     next_due_km:(!line.kmManual||force)&&rule.interval_km&&Number.isSafeInteger(km)&&km>=0?String(km+Number(rule.interval_km)):line.next_due_km,
     next_due_date:(!line.dateManual||force)?(rule.interval_months?suggestDate(f.performed_on,rule.interval_months):''):line.next_due_date
   };
 };
 const reviseForm=(field,value)=>setForm(f=>{
  const next={...f,[field]:value};
  if(['vehicle_id','performed_on','odometer'].includes(field))next.items=f.items.map(line=>suggestLine(line,next));
  return next;
 });
 const [form,setForm]=useState({vehicle_id:'',performed_on:localToday(),odometer:'',workshop:'',labor_cost:'',notes:'',items:[blankLine()]});
 async function refresh(){
  if(!client)return;
  setLoading(true);setError('');
  const [c,r,d,vr,att]=await Promise.all([
   client.from('fenix_maintenance_items').select('id,name,description,active,interval_km,interval_months,alert_first_km,alert_second_km,alert_days,requires_side').order('name'),
   client.from('fenix_maintenance_records').select('id,vehicle_id,performed_on,odometer,workshop,labor_cost,notes,created_at,fenix_maintenance_record_items(id,item_id,side,next_due_km,next_due_date,cost,purchase_location,notes)').order('performed_on',{ascending:false}).order('created_at',{ascending:false}).limit(300),
   client.rpc('fenix_maintenance_due_summary'),
   client.from('fenix_maintenance_vehicle_rules').select('item_id,vehicle_id,interval_km,interval_months,alert_first_km,alert_second_km,alert_days'),
   client.from('fenix_maintenance_attachments').select('id,record_id,filename,mime_type,byte_size,storage_path,created_at').order('created_at',{ascending:false}).limit(1000)
  ]);
  setLoading(false);
  if(c.error||r.error||d.error||vr.error||att.error){setError(c.error?.message||r.error?.message||d.error?.message||vr.error?.message||att.error?.message);return}
  setCatalog(c.data||[]);setRecords(r.data||[]);setDue(d.data||[]);setVehicleRules(vr.data||[]);setAttachments(att.data||[]);
 }
 useEffect(()=>{refresh()},[client]);
 useEffect(()=>{
  if(!client){setImagePreviews({});return;}
  let cancelled=false;
  const images=attachments.filter(a=>a.mime_type?.startsWith('image/')).slice(0,60);
  if(!images.length){setImagePreviews({});return}
  client.storage.from('fenix-maintenance').createSignedUrls(images.map(a=>a.storage_path),900)
   .then(({data,error})=>{
     if(cancelled||error||!data)return;
     const byPath={};
     data.forEach((entry,index)=>{if(entry?.signedUrl)byPath[images[index].storage_path]=entry.signedUrl});
     setImagePreviews(byPath);
   }).catch(()=>{});
  return()=>{cancelled=true};
 },[client,attachments]);
 const named=id=>catalog.find(x=>x.id===id)?.name||'Item';
 const vehicleNamed=id=>vehicles.find(x=>x.id===id)?.plate||'Caminhão';
 const shown=useMemo(()=>{
   const levels={overdue:0,upcoming_1000:1,upcoming_2000:2,ok:3};
   const proximity=x=>{
    const rule=getRule(x.item_id,x.vehicle_id);
    const km=Number(x.remaining_km);
    const days=x.remaining_days==null?Infinity:Number(x.remaining_days);
    const kmRange=Math.max(1,Number(rule?.alert_first_km)||2000);
    const daysRange=Math.max(1,Number(rule?.alert_days)||30);
    // O menor prazo relativo à antecedência cadastrada determina a urgência.
    return Math.min(Number.isFinite(km)?km/kmRange:Infinity,days/daysRange);
   };
   return due.filter(x=>selectedVehicle==='all'||x.vehicle_id===selectedVehicle)
    .sort((a,b)=>(levels[a.status]??3)-(levels[b.status]??3)
      ||proximity(a)-proximity(b)
      ||Number(a.remaining_km)-Number(b.remaining_km)
      ||String(a.plate).localeCompare(String(b.plate),'pt-BR')
      ||String(a.item_name).localeCompare(String(b.item_name),'pt-BR')
      ||String(a.side).localeCompare(String(b.side)));
  },[due,selectedVehicle,catalog,vehicleRules]);
 const duePageSize=10;
 const duePageCount=Math.max(1,Math.ceil(shown.length/duePageSize));
 const currentDuePage=Math.min(duePage,duePageCount);
 const duePageRows=shown.slice((currentDuePage-1)*duePageSize,currentDuePage*duePageSize);
 useEffect(()=>{setDuePage(1)},[selectedVehicle]);
 const normalizedHistorySearch=historySearch.trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 const showRecords=records.filter(r=>{
   if(!normalizedHistorySearch)return true;
   const items=r.fenix_maintenance_record_items||[];
   const vehicle=vehicles.find(v=>v.id===r.vehicle_id);
   const text=[vehicle?.plate,vehicle?.model,r.performed_on,
    r.performed_on?new Date(r.performed_on+'T12:00:00').toLocaleDateString('pt-BR'):'',
    r.odometer,r.workshop,r.notes,
    ...items.flatMap(ri=>[named(ri.item_id),ri.purchase_location,ri.notes])].filter(Boolean)
    .join(' ').toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
   return text.includes(normalizedHistorySearch);
 });
 const priceBRL=n=>Number(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 const newPartsTotal=form.items.reduce((total,line)=>total+(Number(line.cost)||0),0);
 const newLabor=Number(form.labor_cost)||0;
 const newTotal=newPartsTotal+newLabor;
 const recordPartsTotal=rec=>(rec.fenix_maintenance_record_items||[]).reduce((sum,ri)=>sum+Number(ri.cost||0),0);
 const counts={overdue:shown.filter(x=>x.status==='overdue').length,
  at1000:shown.filter(x=>x.status==='upcoming_1000').length,
  at2000:shown.filter(x=>x.status==='upcoming_2000').length,
  ok:shown.filter(x=>x.status==='ok').length};
 function recalculateMaintenanceLine(key){
  setForm(f=>({...f,items:f.items.map(line=>{
    if(line.key!==key)return line;
    const rule=getRule(line.item_id,f.vehicle_id);
    const km=Number(f.odometer);
    if(!rule?.interval_km||!Number.isSafeInteger(km)||km<0)return line;
    return {...line,next_due_km:String(km+Number(rule.interval_km)),kmManual:false};
  })}));
 }
 function updateLine(key,field,value){
  setForm(f=>({...f,items:f.items.map(x=>{
    if(x.key!==key)return x;
    if(field==='item_id')return suggestLine({...x,item_id:value,side:'none',
      next_due_km:'',next_due_date:'',kmManual:false,dateManual:false},f,true);
    if(field==='next_due_km')return {...x,next_due_km:value,kmManual:true};
    if(field==='next_due_date')return {...x,next_due_date:value,dateManual:true};
    return {...x,[field]:value};
  })}));
 }
 async function saveCatalog(e){
  e.preventDefault();if(!admin||saving)return;
  setSaving(true);setError('');
  const {error:err}=await client.rpc('fenix_maintenance_create_catalog_item',{p_name:newItemName.trim(),p_description:null});
  setSaving(false);
  if(err){setError(err.message);return}
  setNewItemName('');notify('Item cadastrado.');await refresh();
 }

 function beginCatalogEdit(item){
   setCatalogConfirmDelete(null);
   setCatalogEditId(item.id);setCatalogEditName(item.name);setCatalogEditDescription(item.description||'');setError('');
 }
 async function manageCatalog(action,item){
   if(!admin||saving)return;
   if(action==='edit'&&(!catalogEditName.trim()||catalogEditName.trim().length<2))return setError('Informe um nome de item válido.');
   setSaving(true);setError('');
   const {error:err}=await client.rpc('fenix_maintenance_manage_catalog_item',{
     p_item_id:item.id,p_action:action,
     p_name:action==='edit'?catalogEditName.trim():null,
     p_description:action==='edit'?catalogEditDescription.trim():null
   });
   setSaving(false);
   if(err){setError(err.message);return}
   setCatalogEditId(null);setCatalogConfirmDelete(null);
   notify(action==='edit'?'Item de manutenção atualizado.':action==='archive'?'Item excluído do catálogo ativo; histórico preservado.':'Item reativado.');
   window.dispatchEvent(new Event('fenix:maintenance-updated'));
   await refresh();
 }

 function openRules(item){
   setRuleItemId(item.id);setCatalogEditId(null);setCatalogConfirmDelete(null);setRuleVehicleId('');
   setRuleForm({interval_km:String(item.interval_km??''),interval_months:String(item.interval_months??''),
     alert_first_km:String(item.alert_first_km??2000),alert_second_km:String(item.alert_second_km??1000),
     alert_days:String(item.alert_days??30),requires_side:!!item.requires_side});
   setVehicleRuleForm({interval_km:'',interval_months:'',alert_first_km:'',alert_second_km:'',alert_days:''});
 }
 function changeVehicleRuleSelection(vehicleId,itemId){
   setRuleVehicleId(vehicleId);
   const old=vehicleRules.find(v=>v.item_id===itemId&&v.vehicle_id===vehicleId);
   setVehicleRuleForm({interval_km:String(old?.interval_km??''),interval_months:String(old?.interval_months??''),
    alert_first_km:String(old?.alert_first_km??''),alert_second_km:String(old?.alert_second_km??''),
    alert_days:String(old?.alert_days??'')});
 }
 async function saveItemRules(e,item){
   e.preventDefault();if(!admin||saving)return;
   const first=Number(ruleForm.alert_first_km),second=Number(ruleForm.alert_second_km);
   if(!Number.isSafeInteger(first)||!Number.isSafeInteger(second)||first<=second||second<0)
    return setError('O primeiro aviso deve ter mais quilômetros de antecedência do que o segundo.');
   setSaving(true);setError('');
   const {error:err}=await client.rpc('fenix_maintenance_set_item_rules',{
     p_item_id:item.id,p_interval_km:asOptional(ruleForm.interval_km),
     p_interval_months:asOptional(ruleForm.interval_months),
     p_alert_first_km:first,p_alert_second_km:second,
     p_alert_days:Number(ruleForm.alert_days),p_requires_side:ruleForm.requires_side
   });
   setSaving(false);
   if(err){setError(err.message);return}
   notify('Regras padrão do item atualizadas.');window.dispatchEvent(new Event('fenix:maintenance-updated'));await refresh();
 }
 async function saveVehicleRule(e,item){
   e.preventDefault();if(!admin||saving||!ruleVehicleId)return;
   setSaving(true);setError('');
   const {error:err}=await client.rpc('fenix_maintenance_set_vehicle_rules',{
     p_item_id:item.id,p_vehicle_id:ruleVehicleId,
     p_interval_km:asOptional(vehicleRuleForm.interval_km),
     p_interval_months:asOptional(vehicleRuleForm.interval_months),
     p_alert_first_km:asOptional(vehicleRuleForm.alert_first_km),
     p_alert_second_km:asOptional(vehicleRuleForm.alert_second_km),
     p_alert_days:asOptional(vehicleRuleForm.alert_days)
   });
   setSaving(false);
   if(err){setError(err.message);return}
   notify('Exceção do caminhão salva. Campos em branco herdam o padrão do item.');
   window.dispatchEvent(new Event('fenix:maintenance-updated'));await refresh();
 }

 const fileTypes=['image/jpeg','image/png','image/webp','image/heic','application/pdf',
  'video/mp4','video/quicktime','video/webm','audio/mpeg','audio/mp4','audio/wav',
  'audio/webm','audio/ogg','audio/x-m4a','application/octet-stream'];
 const fileMime=(file)=>{
  const ext=(file.name.split('.').pop()||'').toLowerCase();
  const supported={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',heic:'image/heic',
    pdf:'application/pdf',mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm',
    mp3:'audio/mpeg',m4a:'audio/mp4',wav:'audio/wav',ogg:'audio/ogg'};
  const expected=supported[ext];
  if(!expected)return '';
  if(file.type&&file.type!=='application/octet-stream'&&!fileTypes.includes(file.type))return '';
  return expected;
 };
 const fileSize=bytes=>bytes>=1024*1024?(bytes/(1024*1024)).toFixed(1)+' MB':Math.ceil(bytes/1024)+' KB';
 async function uploadFiles(recordId,files){
  const all=Array.from(files||[]);
  if(!all.length)return {ok:0,fail:[]};
  const {data:userData,error:userError}=await client.auth.getUser();
  if(userError||!userData?.user?.id)return {ok:0,fail:['Sessão expirada. Faça login novamente para enviar os arquivos.']};
  const fails=[];let ok=0;
  for(const file of all){
   const mime=fileMime(file);
   if(!mime||!file.size||file.size>50*1024*1024){
    fails.push(file.name+': tipo inválido, vazio ou superior a 50 MB.');continue;
   }
   const ext=(file.name.split('.').pop()||'bin').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,8)||'bin';
   const id=crypto.randomUUID?crypto.randomUUID():String(Date.now())+'-'+Math.random().toString(36).slice(2);
   const path=recordId+'/'+id+'.'+ext;
   const {error:upErr}=await client.storage.from('fenix-maintenance').upload(path,file,{
     contentType:mime,upsert:false,cacheControl:'3600'
   });
   if(upErr){fails.push(file.name+': '+upErr.message);continue;}
   const {error:metaErr}=await client.from('fenix_maintenance_attachments').insert({
     record_id:recordId,storage_path:path,filename:file.name.slice(0,240),
     mime_type:mime,byte_size:file.size,uploaded_by:userData.user.id
   });
   if(metaErr){
    await client.storage.from('fenix-maintenance').remove([path]);
    fails.push(file.name+': '+metaErr.message);continue;
   }
   ok++;
  }
  return {ok,fail:fails};
 }
 async function attachToRecord(recordId,files){
  if(!files?.length||uploadingRecord)return;
  setUploadingRecord(recordId);setError('');
  const result=await uploadFiles(recordId,files);
  setUploadingRecord(null);
  if(result.ok)notify(result.ok+' arquivo(s) anexado(s) à manutenção.');
  await refresh();
  if(result.fail.length)setError('Falha em alguns anexos: '+result.fail.join(' | '));
 }

 async function removeAttachment(attachment){
  if(!admin||deletingAttachment||!attachment)return;
  setDeletingAttachment(attachment.id);setError('');
  const {data:removedPath,error:dbError}=await client.rpc('fenix_maintenance_remove_attachment',{
   p_attachment_id:attachment.id
  });
  if(dbError){
   setDeletingAttachment(null);
   setError('Não foi possível excluir o anexo: '+dbError.message);
   return;
  }
  // O metadado é removido antes porque o armazenamento só permite apagar arquivos não vinculados.
  const {error:storageError}=await client.storage.from('fenix-maintenance').remove([removedPath]);
  setDeletingAttachment(null);setConfirmAttachmentDelete(null);
  await refresh();
  if(storageError){
   setError('O anexo foi retirado do histórico, mas não foi possível apagar o arquivo do armazenamento. '+storageError.message);
  }else{
   notify('Anexo excluído. A alteração ficou registrada na auditoria.');
  }
 }
 async function openFile(attachment){
  setError('');
  const preview=window.open('about:blank','_blank');
  if(preview)preview.opener=null;
  const {data,error:err}=await client.storage.from('fenix-maintenance').createSignedUrl(
    attachment.storage_path,180
  );
  if(err||!data?.signedUrl){
   if(preview)preview.close();
   setError('Não foi possível abrir o anexo: '+(err?.message||'sem endereço'));return;
  }
  if(preview)preview.location.replace(data.signedUrl);
  else {
   const link=document.createElement('a');link.href=data.signedUrl;link.target='_blank';link.rel='noopener noreferrer';
   document.body.appendChild(link);link.click();link.remove();
  }
 }
 async function saveRecord(e){
  e.preventDefault();if(saving||!form.vehicle_id||editingRecordId&&!admin)return;
  const odometer=Number(form.odometer);
  if(form.labor_cost!==''&&(!Number.isFinite(Number(form.labor_cost))||Number(form.labor_cost)<0||Number(form.labor_cost)>9999999999.99)){
   setError('Informe um valor válido para a mão de obra.');return;
  }
  if(form.items.some(line=>line.cost!==''&&(!Number.isFinite(Number(line.cost))||Number(line.cost)<0))){
   setError('Informe valores válidos para as peças.');return;
  }
  if(!Number.isSafeInteger(odometer)||odometer<0){setError('Informe quilometragem válida.');return}
  if(form.items.some(x=>!x.item_id||!Number.isSafeInteger(Number(x.next_due_km))||Number(x.next_due_km)<=odometer)){
   setError('Selecione cada item e indique sua próxima troca em km, maior que o km do serviço.');return;
  }
  const chosen=new Set();
  for(const line of form.items){
   const item=catalog.find(i=>i.id===line.item_id);
   if(!item){setError('Selecione um item válido.');return}
   if(item.requires_side&&!['left','right','both'].includes(line.side)){
     setError('Selecione lado esquerdo, direito ou ambos para '+item.name);return;
   }
   const sides=item.requires_side?(line.side==='both'?['left','right']:[line.side]):['none'];
   for(const side of sides){
    const key=line.item_id+':'+side;
    if(chosen.has(key)){setError('O item '+item.name+' possui lado repetido no mesmo registro.');return}
    chosen.add(key);
   }
  }
  setSaving(true);setError('');
  const itemsPayload=form.items.map(x=>({item_id:x.item_id,side:x.side,next_due_km:Number(x.next_due_km),
    next_due_date:x.next_due_date||null,skip_date:!!(x.dateManual&&!x.next_due_date),
    cost:x.cost===''?null:Number(x.cost),purchase_location:x.purchase_location?.trim()||null,notes:x.notes||null}));
  const {data:recordId,error:err}=editingRecordId
   ?await client.rpc('fenix_maintenance_update_record',{
     p_record_id:editingRecordId,p_performed_on:form.performed_on,p_odometer:odometer,
     p_labor_cost:form.labor_cost===''?0:Number(form.labor_cost),
     p_workshop:form.workshop||null,p_notes:form.notes||null,p_items:itemsPayload
    })
   :await client.rpc('fenix_maintenance_save_record_with_labor',{
     p_labor_cost:form.labor_cost===''?0:Number(form.labor_cost),
     p_vehicle_id:form.vehicle_id,p_performed_on:form.performed_on,p_odometer:odometer,
     p_workshop:form.workshop||null,p_notes:form.notes||null,p_items:itemsPayload
    });
  if(err){setSaving(false);setError(err.message);return}
  let uploaded={ok:0,fail:[]};
  if(newFiles.length)uploaded=await uploadFiles(recordId,newFiles);
  setSaving(false);setNewFiles([]);setFormOpen(false);
  notify((editingRecordId?'Manutenção atualizada.':'Manutenção registrada.')+(uploaded.ok?' '+uploaded.ok+' anexo(s) enviado(s).':''));
  setEditingRecordId(null);
  window.dispatchEvent(new Event('fenix:maintenance-updated'));
  await refresh();
  if(uploaded.fail.length)setError('Manutenção salva, mas alguns anexos falharam. Abra o histórico para reenviar: '+uploaded.fail.join(' | '));
 }
 function openRecord(){
  setEditingRecordId(null);setNewFiles([]);
  const vehicle=selectedVehicle==='all'?'':selectedVehicle;
  setForm({vehicle_id:vehicle,performed_on:localToday(),odometer:String(vehicles.find(x=>x.id===vehicle)?.odometer||''),
   workshop:'',labor_cost:'',notes:'',items:[blankLine()]});setError('');setFormOpen(true)
 }
 function editRecord(record){
   if(!admin||saving)return;
   setEditingRecordId(record.id);setCatalogOpen(false);setNewFiles([]);setError('');
   const items=(record.fenix_maintenance_record_items||[]).map(ri=>({
    key:ri.id,item_id:ri.item_id,side:ri.side||'none',
    next_due_km:String(ri.next_due_km),next_due_date:ri.next_due_date||'',
    cost:ri.cost==null?'':String(ri.cost),purchase_location:ri.purchase_location||'',notes:ri.notes||'',kmManual:!getRule(ri.item_id,record.vehicle_id)?.interval_km,dateManual:true
   }));
   setForm({vehicle_id:record.vehicle_id,performed_on:record.performed_on,odometer:String(record.odometer),
    workshop:record.workshop||'',labor_cost:record.labor_cost==null?'':String(record.labor_cost),
    notes:record.notes||'',items:items.length?items:[blankLine()]});
   setFormOpen(true);
   requestAnimationFrame(()=>document.querySelector('.fenix-maint-form-panel')?.scrollIntoView({behavior:'smooth',block:'start'}));
 }
 const sideLabel={none:'',left:'Esquerdo',right:'Direito'};
 const statusLabel={overdue:'Vencida',upcoming_1000:'Segundo aviso',upcoming_2000:'Primeiro aviso',ok:'Em dia'};
 return <section className="content fenix-maintenance-page">
   <div className="page-heading">
    <div><p className="eyebrow">CONTROLE PREVENTIVO</p><h1>Manutenções</h1>
     <p className="muted">Vários itens por manutenção, alertas configuráveis por item e caminhão, prazos por km/data e identificação de lados.</p></div>
    <div className="fenix-maint-actions">
      {admin&&<button type="button" className="secondary" onClick={()=>{setCatalogOpen(v=>!v);setFormOpen(false)}}>{catalogOpen?'Fechar itens':'Cadastrar item'}</button>}
      {(admin||manager)&&<button type="button" className="primary" onClick={openRecord}><Plus size={16}/> Nova manutenção</button>}
    </div>
   </div>
   {error&&<div className="fenix-alert-error" role="alert">{error}</div>}
   {catalogOpen&&admin&&<div className="panel fenix-maint-catalog">
    <h2>Catálogo de serviços</h2><p className="muted">Somente o administrador pode cadastrar, editar, configurar regras ou excluir itens. Padrões são sugestões editáveis em cada serviço; exclusões preservam o histórico.</p>
    <form onSubmit={saveCatalog} className="fenix-maint-inline"><input required minLength={2} maxLength={100} placeholder="Ex.: Troca de óleo do motor" value={newItemName} onChange={e=>setNewItemName(e.target.value)}/>
    <button className="primary" disabled={saving||!newItemName.trim()}>Adicionar item</button></form>
    <div className="fenix-maint-catalog-list">
      {catalog.length===0&&<p className="muted">Nenhum item cadastrado.</p>}
      {catalog.map(item=><article key={item.id} className={'fenix-maint-catalog-item'+(item.active?'':' is-archived')}>
        <div className="fenix-maint-catalog-item-content">
         <strong>{item.name}</strong>
         {item.description&&<small>{item.description}</small>}
         <small>Regra padrão: {item.interval_km?Number(item.interval_km).toLocaleString('pt-BR')+' km':'KM manual'}
         {item.interval_months?' · '+item.interval_months+' meses':''}
         {item.requires_side?' · Identificar esquerda/direita':''}</small>
         {!item.active&&<span className="fenix-maint-archived-badge">Excluído do cadastro ativo</span>}
        </div>
        {catalogEditId===item.id?
          <form className="fenix-maint-catalog-edit" onSubmit={e=>{e.preventDefault();manageCatalog('edit',item)}}>
           <label>Nome do item<input required minLength={2} maxLength={100} value={catalogEditName}
             onChange={e=>setCatalogEditName(e.target.value)}/></label>
           <label>Descrição (opcional)<input maxLength={1000} value={catalogEditDescription}
             onChange={e=>setCatalogEditDescription(e.target.value)}/></label>
           <div className="fenix-maint-catalog-actions">
             <button type="button" className="secondary" disabled={saving} onClick={()=>setCatalogEditId(null)}>Cancelar</button>
             <button type="submit" className="primary" disabled={saving||catalogEditName.trim().length<2}>Salvar alterações</button>
           </div>
          </form>:
          <div className="fenix-maint-catalog-actions">
           {item.active?<><button type="button" className="secondary" disabled={saving}
               onClick={()=>ruleItemId===item.id?setRuleItemId(null):openRules(item)}><Wrench size={14}/> {ruleItemId===item.id?'Fechar regras':'Regras'}</button>
             <button type="button" className="secondary" disabled={saving}
               onClick={()=>beginCatalogEdit(item)}><Pencil size={14}/> Editar</button>
             <button type="button" className="secondary fenix-maint-danger" disabled={saving}
               onClick={()=>{setCatalogEditId(null);setCatalogConfirmDelete(item.id)}}><Trash2 size={14}/> Excluir</button>
           </>:<button type="button" className="secondary" disabled={saving}
             onClick={()=>manageCatalog('restore',item)}>Reativar</button>}
          </div>}
         {ruleItemId===item.id&&<section className="fenix-maint-rule-config" aria-label={'Regras de '+item.name}>
          <h3>Regras padrão · {item.name}</h3>
          <p className="muted">Padrões sugeridos ao registrar uma manutenção. Os campos de km e data continuam editáveis a cada serviço.</p>
          <form onSubmit={e=>saveItemRules(e,item)}>
           <div className="fenix-maint-grid">
            <label>Intervalo padrão (km) · opcional<input type="number" min="1" step="1" value={ruleForm.interval_km}
              onChange={e=>setRuleForm(f=>({...f,interval_km:e.target.value}))} placeholder="Ex.: 10000"/></label>
            <label>Intervalo padrão (meses) · opcional<input type="number" min="1" max="240" step="1" value={ruleForm.interval_months}
              onChange={e=>setRuleForm(f=>({...f,interval_months:e.target.value}))} placeholder="Ex.: 6"/></label>
            <label>Primeiro alerta (km antes) *<input required type="number" min="1" step="1" value={ruleForm.alert_first_km}
              onChange={e=>setRuleForm(f=>({...f,alert_first_km:e.target.value}))}/></label>
            <label>Segundo alerta (km antes) *<input required type="number" min="0" step="1" value={ruleForm.alert_second_km}
              onChange={e=>setRuleForm(f=>({...f,alert_second_km:e.target.value}))}/></label>
            <label>Alerta por data (dias antes) *<input required type="number" min="0" max="365" step="1" value={ruleForm.alert_days}
              onChange={e=>setRuleForm(f=>({...f,alert_days:e.target.value}))}/></label>
            <label className="fenix-maint-rule-check"><input type="checkbox" checked={ruleForm.requires_side}
              onChange={e=>setRuleForm(f=>({...f,requires_side:e.target.checked}))}/>
              Identificar lado esquerdo, direito ou ambos no serviço</label>
           </div>
           <div className="fenix-maint-catalog-actions"><button className="primary" disabled={saving}>Salvar regras do item</button></div>
          </form>
          <div className="fenix-maint-rule-vehicle">
           <h3>Exceção por caminhão</h3>
           <p className="muted">Selecione o caminhão e preencha somente os valores diferentes do padrão. Deixe em branco para herdar o padrão do item.</p>
           <select value={ruleVehicleId} aria-label="Caminhão para regra específica" onChange={e=>changeVehicleRuleSelection(e.target.value,item.id)}>
             <option value="">Selecionar caminhão</option>
             {vehicles.map(v=><option key={v.id} value={v.id}>{v.plate} · {v.model}</option>)}
           </select>
           {ruleVehicleId&&<form onSubmit={e=>saveVehicleRule(e,item)}>
            <div className="fenix-maint-grid">
             <label>Intervalo km<input type="number" min="1" step="1" placeholder="Herdar padrão" value={vehicleRuleForm.interval_km}
              onChange={e=>setVehicleRuleForm(f=>({...f,interval_km:e.target.value}))}/></label>
             <label>Intervalo meses<input type="number" min="1" max="240" step="1" placeholder="Herdar padrão" value={vehicleRuleForm.interval_months}
              onChange={e=>setVehicleRuleForm(f=>({...f,interval_months:e.target.value}))}/></label>
             <label>Primeiro alerta (km)<input type="number" min="0" step="1" placeholder="Herdar padrão" value={vehicleRuleForm.alert_first_km}
              onChange={e=>setVehicleRuleForm(f=>({...f,alert_first_km:e.target.value}))}/></label>
             <label>Segundo alerta (km)<input type="number" min="0" step="1" placeholder="Herdar padrão" value={vehicleRuleForm.alert_second_km}
              onChange={e=>setVehicleRuleForm(f=>({...f,alert_second_km:e.target.value}))}/></label>
             <label>Aviso por data (dias)<input type="number" min="0" max="365" step="1" placeholder="Herdar padrão" value={vehicleRuleForm.alert_days}
              onChange={e=>setVehicleRuleForm(f=>({...f,alert_days:e.target.value}))}/></label>
            </div>
            <div className="fenix-maint-catalog-actions"><button className="primary" disabled={saving}>Salvar regra do caminhão</button></div>
           </form>}
          </div>
         </section>}
         {catalogConfirmDelete===item.id&&<div className="fenix-maint-catalog-confirm" role="group" aria-label={'Confirmar exclusão de '+item.name}>
           <p>Excluir <b>{item.name}</b> da lista de novos serviços? O histórico e os prazos das manutenções já registradas serão preservados.</p>
           <div className="fenix-maint-catalog-actions">
             <button type="button" className="secondary" disabled={saving} onClick={()=>setCatalogConfirmDelete(null)}>Cancelar</button>
             <button type="button" className="primary fenix-maint-danger-button" disabled={saving} onClick={()=>manageCatalog('archive',item)}>Confirmar exclusão</button>
           </div>
         </div>}
       </article>)}
     </div>
   </div>}
   {formOpen&&<div className="panel fenix-maint-form-panel">
     <div className="fenix-maint-head"><h2>{editingRecordId?'Editar manutenção registrada':'Registrar manutenção realizada'}</h2><button type="button" className="secondary" onClick={()=>{setFormOpen(false);setEditingRecordId(null)}}>Fechar</button></div>
     <form onSubmit={saveRecord}>
      <div className="fenix-maint-grid">
       <label>Caminhão *<select required disabled={!!editingRecordId} value={form.vehicle_id} onChange={e=>setForm(f=>{const next={...f,vehicle_id:e.target.value,odometer:String(vehicles.find(v=>v.id===e.target.value)?.odometer||'')};next.items=f.items.map(x=>suggestLine(x,next));return next})}><option value="">Selecione</option>{vehicles.map(v=><option key={v.id} value={v.id}>{v.plate} — {v.model}</option>)}</select></label>
       <label>Data do serviço *<input type="date" required value={form.performed_on} onChange={e=>reviseForm('performed_on',e.target.value)}/></label>
       <label>Hodômetro no serviço *<input type="number" min="0" step="1" required value={form.odometer} onChange={e=>reviseForm('odometer',e.target.value)}/></label>
       <label>Oficina / responsável<input value={form.workshop} maxLength={150} onChange={e=>setForm(f=>({...f,workshop:e.target.value}))}/></label>
      </div>
      <h3>Itens realizados</h3>
      <p className="muted">{editingRecordId?'Você está corrigindo um registro já existente. Ao alterar o hodômetro, a próxima troca será recalculada para itens com intervalo padrão, salvo se você alterar manualmente o campo de próxima troca. Também há um botão para recalcular cada item. As correções ficam na auditoria. ':' '}Os prazos são sugeridos pelas regras do item ou caminhão, mas podem ser alterados. A data sugerida é calculada a partir da data desta manutenção: uma nova troca reinicia o prazo em meses. Você também pode remover o prazo temporal neste serviço. Para itens laterais, escolha esquerdo, direito ou ambos.</p>
      {form.items.map((line,index)=><div className="fenix-maint-line" key={line.key}>
       <label>Item {index+1} *<select required value={line.item_id} onChange={e=>updateLine(line.key,'item_id',e.target.value)}><option value="">Selecione</option>{catalog.filter(c=>c.active||editingRecordId&&form.items.some(line=>line.item_id===c.id)).map(c=><option key={c.id} value={c.id}>{c.name}{!c.active?' (arquivado)':''}</option>)}</select></label>
       {catalog.find(i=>i.id===line.item_id)?.requires_side&&
        <label>Lado do caminhão *<select required value={line.side} onChange={e=>updateLine(line.key,'side',e.target.value)}>
         <option value="none">Selecione o lado</option><option value="left">Esquerdo</option>
         <option value="right">Direito</option><option value="both">Ambos (esquerdo e direito)</option>
        </select></label>}
       <label>Próxima troca (km) *<input type="number" step="1" min="1" required value={line.next_due_km} onChange={e=>updateLine(line.key,'next_due_km',e.target.value)}/>
        {editingRecordId&&getRule(line.item_id,form.vehicle_id)?.interval_km&&<button type="button" className="secondary fenix-maint-recalc" onClick={()=>recalculateMaintenanceLine(line.key)}>Recalcular pelo intervalo de {Number(getRule(line.item_id,form.vehicle_id).interval_km).toLocaleString('pt-BR')} km</button>}
       </label>
       <label>Próxima troca (data) · opcional<input type="date" value={line.next_due_date}
        onChange={e=>updateLine(line.key,'next_due_date',e.target.value)}/>
        <small>Regra de meses: sempre contada da data deste serviço. Apague para não programar por data.</small>
       </label>
       <label>Valor da peça (R$) · opcional<input type="number" min="0" step="0.01" value={line.cost} onChange={e=>updateLine(line.key,'cost',e.target.value)}/></label>
       <label>Onde a peça foi comprada · opcional<input type="text" maxLength={200} placeholder="Ex.: Autopeças Central, Mercado Livre..." value={line.purchase_location||''} onChange={e=>updateLine(line.key,'purchase_location',e.target.value)}/></label>
       <label className="fenix-maint-line-note">Observação do item<input value={line.notes} onChange={e=>updateLine(line.key,'notes',e.target.value)}/></label>
       {form.items.length>1&&<button type="button" className="secondary" onClick={()=>setForm(f=>({...f,items:f.items.filter(x=>x.key!==line.key)}))}>Remover</button>}
      </div>)}
      <button type="button" className="secondary" onClick={()=>setForm(f=>({...f,items:[...f.items,blankLine()]}))}><Plus size={15}/> Adicionar outro item</button>
      <div className="fenix-maint-financial">
       <h3>Custos desta manutenção</h3>
       <p className="muted">Informe o preço de cada peça acima e, abaixo, um único valor de mão de obra para todos os itens deste serviço.</p>
       <label>Mão de obra total (R$) · opcional
        <input type="number" min="0" max="9999999999.99" step="0.01" value={form.labor_cost}
         onChange={e=>setForm(f=>({...f,labor_cost:e.target.value}))} placeholder="Ex.: 350,00"/>
       </label>
       <div className="fenix-maint-financial-summary">
        <span>Peças <strong>{priceBRL(newPartsTotal)}</strong></span>
        <span>Mão de obra <strong>{priceBRL(newLabor)}</strong></span>
        <span className="fenix-maint-financial-total">Total da manutenção <strong>{priceBRL(newTotal)}</strong></span>
       </div>
      </div>
      <label className="fenix-maint-notes">Observações gerais<textarea rows={3} value={form.notes} onChange={e=>setForm(f=>({...f,notes:e.target.value}))}/></label>
      <div className="fenix-maint-file-field">
        <label>Anexos da manutenção — opcional (até 50 MB por arquivo)
          <input type="file" multiple accept="image/*,video/*,audio/*,.pdf,.heic,.m4a"
            onChange={e=>setNewFiles(Array.from(e.target.files||[]))}/>
        </label>
        <small>Notas fiscais, fotos, PDFs, vídeos e áudios. Arquivos privados, vinculados a este registro.</small>
        {newFiles.length>0&&<ul>{newFiles.map((f,i)=><li key={i}>{f.name} · {fileSize(f.size)}</li>)}</ul>}
      </div>
      <div className="fenix-maint-submit"><button type="button" className="secondary" onClick={()=>{setFormOpen(false);setEditingRecordId(null)}}>Cancelar</button><button className="primary" disabled={saving||catalog.length===0}>{saving?'Salvando…':editingRecordId?'Salvar alterações':'Registrar manutenção'}</button></div>
     </form>
   </div>}
   <div className="fenix-maint-stats">
    <article className="panel"><small>Vencidas</small><strong className="is-overdue">{counts.overdue}</strong></article>
    <article className="panel"><small>Primeiro aviso</small><strong className="is-upcoming">{counts.at2000}</strong></article>
    <article className="panel"><small>Segundo aviso</small><strong className="is-upcoming">{counts.at1000}</strong></article>
    <article className="panel"><small>Em dia</small><strong className="is-ok">{counts.ok}</strong></article>
   </div>
   <div className="panel">
    <div className="panel-heading fenix-alert-collapsible-heading fenix-maint-due-head">
     <div className="fenix-maint-due-title">
      <h2>Próximas trocas por item</h2>
      <p className="muted">Em ordem de urgência: vencidas primeiro, depois as mais próximas do limite por km ou data. Até 10 itens por página.</p>
     </div>
     <div className="fenix-maint-due-actions">
      {dueExpanded&&<select aria-label="Filtrar caminhão" value={selectedVehicle} onChange={e=>setSelectedVehicle(e.target.value)}>
       <option value="all">Todos os caminhões</option>
       {vehicles.map(v=><option key={v.id} value={v.id}>{v.plate} — {v.model}</option>)}
      </select>}
      <button type="button" className="secondary"
       aria-expanded={dueExpanded} aria-controls="fenix-maint-due-content"
       onClick={()=>setDueExpanded(value=>!value)}>
       {dueExpanded?'Ocultar próximas trocas':'Consultar próximas trocas'}
      </button>
     </div>
    </div>
    {dueExpanded&&<div id="fenix-maint-due-content">
    {loading?<p className="muted">Carregando…</p>:shown.length===0?<p className="muted">Nenhuma manutenção programada. Cadastre um item e registre o serviço realizado.</p>:
    <div className="table-wrap"><table><thead><tr><th>CAMINHÃO</th><th>ITEM</th><th>KM DA MANUTENÇÃO</th><th>KM ATUAL</th><th>PRÓXIMA TROCA</th><th>DATA OPCIONAL</th><th>SITUAÇÃO</th></tr></thead><tbody>{duePageRows.map(x=><tr key={x.record_id+'-'+x.item_id+'-'+x.side}>
      <td><b>{x.plate}</b><small>{x.model}</small></td><td>{x.item_name}{x.side!=='none'&&<small>Lado {sideLabel[x.side]||x.side}</small>}</td><td>{Number(x.service_km).toLocaleString('pt-BR')}</td><td>{Number(x.current_km).toLocaleString('pt-BR')}</td>
      <td>{Number(x.next_due_km).toLocaleString('pt-BR')} km <small>{Number(x.remaining_km).toLocaleString('pt-BR')} km restantes</small></td>
      <td>{x.next_due_date?new Date(x.next_due_date+'T12:00:00').toLocaleDateString('pt-BR'):'—'}<small>{x.next_due_date?'Contado da manutenção registrada':''}</small></td>
      <td><span className={'fenix-maint-status '+x.status}>{statusLabel[x.status]}</span></td>
     </tr>)}</tbody></table></div>}
    {!loading&&shown.length>0&&<div className="fenix-maint-due-pagination">
      <small>Exibindo {(currentDuePage-1)*duePageSize+1}–{Math.min(currentDuePage*duePageSize,shown.length)} de {shown.length} itens</small>
      <div className="fenix-maint-due-page-controls">
       <button type="button" className="secondary" disabled={currentDuePage===1}
        onClick={()=>setDuePage(p=>Math.max(1,p-1))}>Anterior</button>
       <span>Página {currentDuePage} de {duePageCount}</span>
       <button type="button" className="secondary" disabled={currentDuePage===duePageCount}
        onClick={()=>setDuePage(p=>Math.min(duePageCount,p+1))}>Próxima</button>
      </div>
    </div>}
    </div>}
   </div>
   <div className="panel">
    <h2>Histórico de serviços e comprovantes</h2><p className="muted">Pesquise uma manutenção e consulte os detalhes, valores e anexos quando precisar.</p>
    <div className="fenix-maint-history-search">
     <Search size={17} aria-hidden="true"/>
     <input type="search" value={historySearch} onChange={e=>setHistorySearch(e.target.value)}
      placeholder="Buscar por caminhão, item, oficina, data ou km..." aria-label="Pesquisar histórico de manutenções"/>
     {historySearch&&<button type="button" className="secondary" onClick={()=>setHistorySearch('')}>Limpar</button>}
    </div>
    <p className="muted fenix-maint-history-count">{showRecords.length} {showRecords.length===1?'manutenção encontrada':'manutenções encontradas'}</p>
    {showRecords.length===0?<p className="muted">{historySearch.trim()?'Nenhuma manutenção corresponde à pesquisa.':'Nenhum serviço registrado.'}</p>:
    <div className="fenix-maint-history">{showRecords.map(r=>{
     const recordFiles=attachments.filter(a=>a.record_id===r.id);
     const items=r.fenix_maintenance_record_items||[];
     const detailsOpen=expandedHistoryIds.has(r.id);
     return <article key={r.id} className="fenix-maint-service-card">
      <header className="fenix-maint-service-header">
       <div className="fenix-maint-service-ident">
        <div className="fenix-maint-service-plate">{vehicleNamed(r.vehicle_id)}</div>
        <div className="fenix-maint-service-meta">
         <span>{new Date(r.performed_on+'T12:00:00').toLocaleDateString('pt-BR')}</span>
         <span aria-hidden="true">·</span>
         <span>{Number(r.odometer).toLocaleString('pt-BR')} km</span>
         <span aria-hidden="true">·</span>
         <span>{items.length} {items.length===1?'item':'itens'}</span>
        </div>
       </div>
       <div className="fenix-maint-history-actions">
        <button type="button" className="secondary fenix-maint-details-toggle" aria-expanded={detailsOpen}
         aria-controls={'fenix-maint-details-'+r.id} onClick={()=>toggleHistory(r.id)}>
         {detailsOpen?'Menos informações':'Mais informações'}
        </button>
        {admin&&<button type="button" className="fenix-maint-service-edit" disabled={saving}
         title="Editar dados desta manutenção" aria-label={'Editar manutenção do '+vehicleNamed(r.vehicle_id)}
         onClick={()=>editRecord(r)}><Pencil size={14}/><span>Editar</span></button>}
       </div>
      </header>
      <div className="fenix-maint-history-lines">
       {items.map(ri=><div key={ri.id} className="fenix-maint-history-item">
        <strong>{named(ri.item_id)}{ri.side&&ri.side!=='none'?' · '+(sideLabel[ri.side]||ri.side):''}</strong>
        <div className="fenix-maint-item-detail"><span>Próxima: <b>{Number(ri.next_due_km).toLocaleString('pt-BR')} km</b></span>

        </div>
        {detailsOpen&&(ri.purchase_location||ri.cost!=null)&&<div className="fenix-maint-item-extra">
         {ri.purchase_location&&<span title={ri.purchase_location}>Compra: {ri.purchase_location}</span>}
         {ri.cost!=null&&<span>Peça: {priceBRL(ri.cost)}</span>}
        </div>}
       </div>)}
      </div>
      {detailsOpen&&<div id={'fenix-maint-details-'+r.id} className="fenix-maint-history-details">
      <div className="fenix-maint-service-footer">
       {r.workshop&&<div className="fenix-maint-service-workshop">Oficina <strong>{r.workshop}</strong></div>}
       <div className="fenix-maint-history-cost">
        <span>Peças <strong>{priceBRL(recordPartsTotal(r))}</strong></span>
        <span>Mão de obra <strong>{priceBRL(r.labor_cost)}</strong></span>
        <span className="fenix-maint-history-total">Total <strong>{priceBRL(recordPartsTotal(r)+Number(r.labor_cost||0))}</strong></span>
       </div>
      </div>
      <section className="fenix-maint-attachments" aria-label="Anexos da manutenção">
       <div className="fenix-maint-attachments-heading">
        <div><strong>Comprovantes e anexos</strong><small>{recordFiles.length} {recordFiles.length===1?'arquivo':'arquivos'}</small></div>
        <label className="fenix-maint-attach-existing">
         <Plus size={14}/><span>{uploadingRecord===r.id?'Enviando…':'Adicionar arquivos'}</span>
         <input type="file" multiple disabled={!!uploadingRecord} accept="image/*,video/*,audio/*,.pdf,.heic,.m4a"
          onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value='';attachToRecord(r.id,files)}}/>
        </label>
       </div>
       {recordFiles.length>0&&<div className="fenix-maint-attachment-grid">
        {recordFiles.map(a=>{
         const isImage=a.mime_type?.startsWith('image/');
         const isVideo=a.mime_type?.startsWith('video/');
         const isAudio=a.mime_type?.startsWith('audio/');
         const deleting=deletingAttachment===a.id;
         return <div className="fenix-maint-attachment-card" key={a.id}>
          <button type="button" className="fenix-maint-attachment-open" onClick={()=>openFile(a)}
            title={'Abrir '+a.filename}>
           <span className="fenix-maint-attachment-preview">
            {isImage&&imagePreviews[a.storage_path]?
             <img src={imagePreviews[a.storage_path]} alt="" loading="lazy"/>:
             <FileText size={21}/>}
           </span>
           <span className="fenix-maint-attachment-info">
            <strong title={a.filename}>{a.filename}</strong>
            <small>{isImage?'Imagem':isVideo?'Vídeo':isAudio?'Áudio':a.mime_type==='application/pdf'?'PDF':'Arquivo'} · {fileSize(a.byte_size)}</small>
           </span>
          </button>
          {admin&&<button type="button" className="fenix-maint-attachment-delete" disabled={!!deletingAttachment}
            title={'Excluir '+a.filename} aria-label={'Excluir '+a.filename}
            onClick={()=>setConfirmAttachmentDelete(a.id)}><Trash2 size={15}/></button>}
          {confirmAttachmentDelete===a.id&&<div className="fenix-maint-attachment-confirm" role="group" aria-label="Confirmar exclusão do anexo">
            <p>Excluir permanentemente este arquivo? Esta ação não poderá ser desfeita.</p>
            <div><button type="button" className="secondary" disabled={deleting} onClick={()=>setConfirmAttachmentDelete(null)}>Cancelar</button>
            <button type="button" className="primary fenix-maint-danger-button" disabled={deleting}
             onClick={()=>removeAttachment(a)}>{deleting?'Excluindo…':'Excluir arquivo'}</button></div>
          </div>}
         </div>
        })}
       </div>}
      </section>
      </div>}
     </article>
    })}</div>}

   </div>
 </section>;
}
function App(){
 const [theme,setTheme]=useState(()=>{
   try{return localStorage.getItem('fenix_theme')==='dark'?'dark':'light'}catch{return 'light'}
 });
 useEffect(()=>{
   document.documentElement.setAttribute('data-fenix-theme',theme);
   try{localStorage.setItem('fenix_theme',theme)}catch{}
 },[theme]);
 const [session,setSession]=useState(null); const [profile,setProfile]=useState(null); const [authReady,setAuthReady]=useState(!supabase); const [vehicles,setVehicles]=useState(readLocal); const [page,setPage]=useState('Painel'); const [search,setSearch]=useState(''); const [statusFilter,setStatusFilter]=useState('Todos'); const [showForm,setShowForm]=useState(false); const [editing,setEditing]=useState(null); const [mobileNav,setMobileNav]=useState(false); const [toast,setToast]=useState(''); const [busy,setBusy]=useState(false); const [form,setForm]=useState({plate:'',model:'',kind:'Guincho plataforma',fuel:'Diesel S500',fuel_types:['Diesel S500'],status:'Em operação',notes:''});
  const [recoveringPassword,setRecoveringPassword]=useState(() => window.location.hash.includes('type=recovery'));
  const [showForgotPassword,setShowForgotPassword]=useState(false);
  const [authNotice,setAuthNotice]=useState('');
  const [authBusy,setAuthBusy]=useState(false);
  const [fuelings,setFuelings]=useState([]);
  const [isFuelingAdmin,setIsFuelingAdmin]=useState(false);
  const [driverEditedFuelingIds,setDriverEditedFuelingIds]=useState(()=>new Set());
  const [fuelingDriverOptions,setFuelingDriverOptions]=useState([]);
  const [selectedFuelingForDriver,setSelectedFuelingForDriver]=useState(()=>new Set());
  const [bulkFuelingDriver,setBulkFuelingDriver]=useState('');
  const [assigningFuelingDriver,setAssigningFuelingDriver]=useState(false);

  const [alertSettings,setAlertSettings]=useState([]);
  const [maintenanceDueAlerts,setMaintenanceDueAlerts]=useState([]);
  const [persistentAlerts,setPersistentAlerts]=useState([]);
  const persistentAlertsLoadSerialRef=useRef(0);
  const [persistentAlertEvents,setPersistentAlertEvents]=useState([]);
  const [alertActorNames,setAlertActorNames]=useState({});
  const [alertFuelingAudit,setAlertFuelingAudit]=useState([]);
  const [persistentAlertError,setPersistentAlertError]=useState('');
  const [alertHistoryFilter,setAlertHistoryFilter]=useState('ativos');
  const [alertConfigOpen,setAlertConfigOpen]=useState(false);
  const [alertHistoryOpen,setAlertHistoryOpen]=useState(false);
  const [alertOccurrencesPage,setAlertOccurrencesPage]=useState(1);
  const [whatsappAlertsOptIn,setWhatsappAlertsOptIn]=useState(false);
  const [whatsappAlertsSaving,setWhatsappAlertsSaving]=useState(false);
  const [whatsappAlertsError,setWhatsappAlertsError]=useState('');
  const [alertDrafts,setAlertDrafts]=useState({});
  const [alertSavingVehicle,setAlertSavingVehicle]=useState(null);
  const [alertLoadError,setAlertLoadError]=useState('');
  const [alertVehicleFilter,setAlertVehicleFilter]=useState('Todos');
  const [alertCategory,setAlertCategory]=useState('abastecimentos');
  const [alertReadFilter,setAlertReadFilter]=useState('todos');
  const [readAlertKeys,setReadAlertKeys]=useState(()=>new Set());
  const [alertReadsReady,setAlertReadsReady]=useState(false);
  const [alertReadsError,setAlertReadsError]=useState('');
  const [alertReadBusy,setAlertReadBusy]=useState(false);
  const alertReadsSerialRef=useRef(0);
  const [liveSyncStatus,setLiveSyncStatus]=useState('connecting');
  const [liveSoundEnabled,setLiveSoundEnabled]=useState(false);
  const [liveAlertNotice,setLiveAlertNotice]=useState(null);
  const [newFuelingRevision,setNewFuelingRevision]=useState(0);
  const audioContextRef=useRef(null);
  const knownFuelingIdsRef=useRef(null);
  const pendingFuelingIdsRef=useRef(new Set());
  const fuelingLoadSerialRef=useRef(0);
  const [selectedAlertFueling,setSelectedAlertFueling]=useState(null);
  const [editingFueling,setEditingFueling]=useState(null);
  const [fuelingAverageSavingId,setFuelingAverageSavingId]=useState(null);
  const [editFuelingForm,setEditFuelingForm]=useState(null);
  const [replacementReceipt,setReplacementReceipt]=useState(null);
  const [replacementOdometer,setReplacementOdometer]=useState(null);
  const [deletingFueling,setDeletingFueling]=useState(null);
  const [deletingReason,setDeletingReason]=useState('');
  const [historyVehicleFilter,setHistoryVehicleFilter]=useState('Todos');
  const [historyFuelFilter,setHistoryFuelFilter]=useState('Todos');
  const [historyDriverFilter,setHistoryDriverFilter]=useState('Todos');
  const [historyDriverMetrics,setHistoryDriverMetrics]=useState(null);
  const [historyDriverMetricsLoading,setHistoryDriverMetricsLoading]=useState(false);
  const [historyDriverMetricsError,setHistoryDriverMetricsError]=useState('');
  const [historyPeriodPreset,setHistoryPeriodPreset]=useState('current');
  const [historyMonthFilter,setHistoryMonthFilter]=useState(()=>localMonthKey());
  const [priceAnalysisFuel,setPriceAnalysisFuel]=useState('Diesel S10');
  const [historyStartDate,setHistoryStartDate]=useState(()=>monthDateRange(new Date()).start);
  const [historyEndDate,setHistoryEndDate]=useState(()=>monthDateRange(new Date()).end);
  const [historyPage,setHistoryPage]=useState(1);
  const [photoPreview,setPhotoPreview]=useState(null);
  const [photoLoading,setPhotoLoading]=useState(false);
  const [receiptPhoto,setReceiptPhoto]=useState(null);
  const [odometerPhoto,setOdometerPhoto]=useState(null);
  const receiptPhotoInput=useRef(null);
  const odometerPhotoInput=useRef(null);
  const [showFuelingForm,setShowFuelingForm]=useState(false);
  const [fuelingForm,setFuelingForm]=useState(()=>({vehicle_id:'',odometer:'',liters:'',unit_price:'',total_amount:'',fueling_at:currentLocalDateTime(),fuel_type:'Diesel S500',driver_id:'',station:'',full_tank:false,tank_fill_status:'partial',notes:''}));
  // Quando o motorista entra no módulo com um formulário vazio, registra aquele instante.
  useEffect(()=>{
    if(page!=='Abastecimentos'||!showFuelingForm)return;
    setFuelingForm(previous=>previous.vehicle_id||previous.odometer||previous.liters||previous.unit_price||previous.total_amount
      ? previous : {...previous,fueling_at:currentLocalDateTime()});
  },[page,showFuelingForm]);
  // Ao voltar à seção, mostrar diretamente o histórico; um rascunho não enviado continua preservado.
  useEffect(()=>{if(page!=='Abastecimentos')setShowFuelingForm(false)},[page]);
  function changeFuelQuantity(quantity){
    setFuelingForm(previous=>{
      const total=totalFromQuantityAndPrice(quantity,previous.unit_price);
      return {...previous,liters:quantity,total_amount:total===null?previous.total_amount:total};
    });
  }
  function changeUnitPrice(price){
    setFuelingForm(previous=>{
      const total=totalFromQuantityAndPrice(previous.liters,price);
      return {...previous,unit_price:price,total_amount:total===null?previous.total_amount:total};
    });
  }
 const onlineMode=!!supabase;
 const isDriver=onlineMode&&profile?.role==='driver';
 const isManager=profile?.role==='manager'&&profile?.active===true;
 useEffect(()=>{
  if(!supabase||!session?.user?.id||!['admin','manager'].includes(profile?.role))return;
  let cancelled=false;setWhatsappAlertsError('');
  supabase.from('fenix_notification_preferences').select('whatsapp_opt_in').eq('user_id',session.user.id).maybeSingle()
   .then(({data,error})=>{
    if(cancelled)return;
    if(error)setWhatsappAlertsError('Não foi possível consultar a preferência: '+error.message);
    else setWhatsappAlertsOptIn(data?.whatsapp_opt_in===true);
   });
  return()=>{cancelled=true};
 },[session?.user?.id,profile?.role]);
 async function updateWhatsappAlerts(enabled){
  if(!supabase||!session?.user?.id||whatsappAlertsSaving)return;
  setWhatsappAlertsSaving(true);setWhatsappAlertsError('');
  const {error}=await supabase.from('fenix_notification_preferences')
   .upsert({user_id:session.user.id,whatsapp_opt_in:enabled,updated_at:new Date().toISOString()},{onConflict:'user_id'});
  if(error)setWhatsappAlertsError('Não foi possível salvar a preferência: '+error.message);
  else setWhatsappAlertsOptIn(enabled);
  setWhatsappAlertsSaving(false);
 }

 const driverCanEditOnce=isDriver&&profile?.active===true&&profile?.permissions?.edit_fueling_once===true;
 const canEditFueling=isFuelingAdmin||isManager||driverCanEditOnce;
 const mayEditFueling=(record)=>Boolean(record&&(
   isFuelingAdmin||isManager||(driverCanEditOnce&&record.created_by===session?.user?.id
     &&!driverEditedFuelingIds.has(String(record.id)))));
 useEffect(()=>{
   let cancelled=false;
   if(!supabase||!session?.user?.id||!driverCanEditOnce){setDriverEditedFuelingIds(new Set());return}
   supabase.rpc('fenix_driver_used_fueling_edits').then(({data,error})=>{
     if(cancelled)return;
     if(error){console.warn('Não foi possível consultar edições únicas:',error.message);return}
     setDriverEditedFuelingIds(new Set((data||[]).map(String)));
   });
   return()=>{cancelled=true};
 },[session?.user?.id,driverCanEditOnce]);
 useEffect(()=>{
   if(!supabase){setAuthReady(true);return;}
   let mounted=true;
   // A sessão salva é restaurada automaticamente ao abrir o app, sem pedir a senha.
   supabase.auth.getSession().then(async({data,error})=>{
     if(!mounted)return;
     if(error)console.warn('Falha ao restaurar sessão:',error.message);
     setSession(data?.session||null);
     if(data?.session)await loadProfile(data.session.user.id);
   }).catch(error=>console.warn('Falha ao consultar sessão salva:',error.message))
     .finally(()=>{if(mounted)setAuthReady(true);});
   const {data:{subscription}}=supabase.auth.onAuthStateChange((event,s)=>{
     if(!mounted)return;
     if(event==='PASSWORD_RECOVERY')setRecoveringPassword(true);
     setSession(s);
     if(s)void loadProfile(s.user.id);
     else setProfile(null);
   });
   return()=>{mounted=false;subscription.unsubscribe();};
 },[]);
 async function loadProfile(uid){
    const cacheKey='fenix-offline-driver-profile:'+uid;
    let cached=null;
    try{cached=JSON.parse(localStorage.getItem(cacheKey)||'null')}catch{}
    // A cópia local só habilita preencher rascunhos. Toda gravação ainda é autorizada pelo Supabase.
    if(!navigator.onLine){
      setProfile(cached?.role==='driver'&&cached.active?cached:null);return;
    }
    try{
      const {data,error}=await supabase.from('profiles').select('*').eq('id',uid).maybeSingle();
      if(error)throw error;
      setProfile(data||null);
      try{
       if(data?.role==='driver'&&data.active){
        const {id,full_name,role,active,permissions,phone,avatar_path,job_title}=data;
        localStorage.setItem(cacheKey,JSON.stringify({id,full_name,role,active,permissions,phone,avatar_path,job_title}));
       }else localStorage.removeItem(cacheKey);
      }catch{}
    }catch(error){
      console.warn('Não foi possível carregar perfil:',error.message);
      if(!navigator.onLine&&cached?.role==='driver'&&cached.active)setProfile(cached);
      else setProfile(null);
    }
  }
 // Permissão vem exclusivamente do Supabase; nomes e e-mails não concedem privilégios.
 useEffect(()=>{
   let active=true;
   setIsFuelingAdmin(false);
   if(!supabase||!session?.user?.id)return ()=>{active=false};
   supabase.rpc('fenix_is_admin').then(({data,error})=>{
     if(!active)return;
     if(error){console.warn('Não foi possível verificar permissão administrativa:',error.message);return;}
     setIsFuelingAdmin(data===true);
   });
   return ()=>{active=false};
 },[session?.user?.id]);

 async function loadMaintenanceDueAlerts(){
   if(!supabase||!session?.user?.id)return;
   const {data,error}=await supabase.rpc('fenix_maintenance_due_summary');
   if(error){console.warn('Avisos de manutenção:',error.message);return;}
   setMaintenanceDueAlerts(data||[]);
 }
 useEffect(()=>{
   if(!supabase||!session?.user?.id){setMaintenanceDueAlerts([]);return;}
   loadMaintenanceDueAlerts();
   const updated=()=>loadMaintenanceDueAlerts();
   window.addEventListener('fenix:maintenance-updated',updated);
   return()=>window.removeEventListener('fenix:maintenance-updated',updated);
 },[session?.user?.id]);
 async function loadAlertSettings(){
   if(!supabase||!session)return;
   const {data,error}=await supabase.from('fenix_fuel_alert_settings')
     .select('vehicle_id,min_km_l,max_km_l');
   if(error){setAlertLoadError('Não foi possível carregar os limites: '+error.message);return;}
   setAlertLoadError('');
   setAlertSettings(data||[]);
   setAlertDrafts(Object.fromEntries((data||[]).map(item=>[item.vehicle_id,{
     min:String(item.min_km_l),max:String(item.max_km_l)
   }])));
 }
 useEffect(()=>{
   if(supabase&&session)loadAlertSettings();
   else{setAlertSettings([]);setAlertDrafts({});}
 },[session?.user?.id,page]);
 async function saveAlertSettings(e,vehicle){
   e.preventDefault();
   if(!supabase||!session||!isFuelingAdmin){
     notify('Somente o administrador pode alterar os limites de consumo.');return;
   }
   const current=alertSettings.find(s=>s.vehicle_id===vehicle.id);
   const initial=alertDefaults(vehicle.plate);
   const draft=alertDrafts[vehicle.id]||{
     min:String(current?.min_km_l??initial.min),
     max:String(current?.max_km_l??initial.max)
   };
   const min=Number(String(draft.min).replace(',','.'));
   const max=Number(String(draft.max).replace(',','.'));
   if(!Number.isFinite(min)||!Number.isFinite(max)||min<=0||min>=max||max>100){
     notify('Confira os limites: mínimo maior que zero e inferior ao máximo (até 100 km/L).');return;
   }
   setAlertSavingVehicle(vehicle.id);
   const {data,error}=await supabase.from('fenix_fuel_alert_settings')
     .upsert({
       vehicle_id:vehicle.id,min_km_l:min,max_km_l:max,
       updated_at:new Date().toISOString(),updated_by:session.user.id
     },{onConflict:'vehicle_id'})
     .select('vehicle_id,min_km_l,max_km_l').single();
   setAlertSavingVehicle(null);
   if(error){notify('Não foi possível salvar os parâmetros: '+error.message);return;}
   setAlertSettings(old=>[...old.filter(item=>item.vehicle_id!==vehicle.id),data]);
   setAlertDrafts(old=>({...old,[vehicle.id]:{min:String(data.min_km_l),max:String(data.max_km_l)}}));
   notify('Limites de '+vehicle.plate+' atualizados. Alertas recalculados sem modificar os abastecimentos.');
 }

 async function loadAlertReads(){
   if(!supabase||!session?.user?.id)return;
   const serial=++alertReadsSerialRef.current;
   const {data,error}=await supabase.from('fenix_alert_reads')
     .select('alert_key').eq('user_id',session.user.id);
   if(serial!==alertReadsSerialRef.current)return;
   if(error){
     setAlertReadsError('Não foi possível carregar os alertas lidos: '+error.message);
     setAlertReadsReady(false);
     return;
   }
   setReadAlertKeys(new Set((data||[]).map(x=>x.alert_key)));
   setAlertReadsReady(true);
   setAlertReadsError('');
 }
 useEffect(()=>{
   alertReadsSerialRef.current++;
   setReadAlertKeys(new Set());
   setAlertReadsError('');
   setAlertReadsReady(false);
   if(supabase&&session?.user?.id)loadAlertReads();
 },[session?.user?.id]);
 async function markAlertRead(key,markAsRead){
   if(!supabase||!session?.user?.id||!alertReadsReady||alertReadBusy)return;
   setAlertReadBusy(true);
   const query=markAsRead
     ?supabase.from('fenix_alert_reads').upsert({
       user_id:session.user.id,alert_key:key
     },{onConflict:'user_id,alert_key',ignoreDuplicates:true})
     :supabase.from('fenix_alert_reads').delete()
       .eq('user_id',session.user.id).eq('alert_key',key);
   const {error}=await query;
   setAlertReadBusy(false);
   if(error){notify('Falha ao alterar a leitura do alerta: '+error.message);return;}
   alertReadsSerialRef.current++;
   setReadAlertKeys(current=>{
     const next=new Set(current);
     if(markAsRead)next.add(key);else next.delete(key);
     return next;
   });
   notify(markAsRead?'Alerta marcado como lido. O problema continua registrado.':'Alerta marcado como não lido.');
 }
 async function markAllCurrentAlertsRead(){
   if(!supabase||!session?.user?.id||!alertReadsReady||alertReadBusy)return;
   const keys=alertCategory==='abastecimentos'
     ?alertEvents.map(fuelingAlertKey)
     :maintenanceAttention.map(maintenanceAlertKey);
   const unread=[...new Set(keys)].filter(key=>!readAlertKeys.has(key));
   if(unread.length===0)return;
   setAlertReadBusy(true);
   const {error}=await supabase.from('fenix_alert_reads').upsert(
     unread.map(key=>({user_id:session.user.id,alert_key:key})),
     {onConflict:'user_id,alert_key',ignoreDuplicates:true}
   );
   setAlertReadBusy(false);
   if(error){notify('Não foi possível marcar todos como lidos: '+error.message);return;}
   alertReadsSerialRef.current++;
   setReadAlertKeys(current=>new Set([...current,...unread]));
   notify(unread.length+' alerta(s) marcado(s) como lidos, sem apagar ou resolver as ocorrências.');
 }
 async function loadVehicles(){
   if(!supabase||!session)return;
   const {data,error}=await supabase.from('vehicles').select('*').order('plate');
   if(error){console.warn('Atualização dos veículos:',error.message);return;}
   setVehicles(data||[]);
 }
 async function loadAlertCaseSummaries(){
   if(!supabase||!session?.user?.id)return;
   const serial=++persistentAlertsLoadSerialRef.current;
   const {data,error}=await supabase.from('fenix_fuel_alert_cases')
     .select('id,fueling_id,vehicle_id,driver_id,kind,status,severity,title,description,observed_average,first_detected_at,resolved_at')
     .order('first_detected_at',{ascending:false}).limit(800);
   if(serial!==persistentAlertsLoadSerialRef.current)return;
   if(error){setPersistentAlertError(error.message);return;}
   setPersistentAlerts(data||[]);
   setPersistentAlertError('');
 }
 async function loadPersistentAlerts(){
   if(!supabase||!session?.user?.id)return;
   const [cases,events,actors,changes]=await Promise.all([
     supabase.from('fenix_fuel_alert_cases').select('*').order('first_detected_at',{ascending:false}).limit(800),
     supabase.from('fenix_fuel_alert_case_events').select('*').order('happened_at',{ascending:false}).limit(1000),
     supabase.from('profiles').select('id,full_name').limit(500),
     supabase.from('fenix_fueling_audit').select('fueling_id,actor_id,changed_at,action,old_record,new_record').order('changed_at',{ascending:false}).limit(1000)
   ]);
   if(cases.error||events.error){setPersistentAlertError(cases.error?.message||events.error?.message);return;}
   setPersistentAlertError('');
   // Não deixar uma consulta anterior à sincronização sobrescrever os dados novos.
   persistentAlertsLoadSerialRef.current++;
   setPersistentAlerts(cases.data||[]);
   setPersistentAlertEvents(events.data||[]);
   if(!actors.error)setAlertActorNames(Object.fromEntries((actors.data||[]).map(p=>[p.id,p.full_name])));
   if(!changes.error)setAlertFuelingAudit(changes.data||[]);
 }
 async function loadFuelings(){
   if(!supabase||!session)return;
   const serial=++fuelingLoadSerialRef.current;
   const {data,error}=await supabase.from('fuelings')
     .select('*, vehicles(plate, model)').is('deleted_at',null).order('created_at',{ascending:false});
   if(serial!==fuelingLoadSerialRef.current)return;
   if(error){console.warn('Atualização dos abastecimentos:',error.message);return;}
   const records=(data||[]).slice().sort((a,b)=>new Date(fuelingTime(b))-new Date(fuelingTime(a)));
   const currentIds=new Set(records.map(record=>String(record.id)));
   if(knownFuelingIdsRef.current===null){
     // Histórico anterior não dispara som nem aviso ao abrir o sistema.
     knownFuelingIdsRef.current=currentIds;
   }else{
     const added=records.filter(record=>!knownFuelingIdsRef.current.has(String(record.id)));
     knownFuelingIdsRef.current=currentIds;
     if(added.length){
       for(const record of added)pendingFuelingIdsRef.current.add(String(record.id));
       setNewFuelingRevision(version=>version+1);
     }
   }
   setFuelings(records);
 }
  // O KM atual é calculado a partir do abastecimento mais recente, não do cadastro do veículo.
  // Isso inclui registros antigos, novas inclusões e correções; registros excluídos não contam.
  const currentKmByVehicle=useMemo(()=>{
    const latest=new Map();
    for(const fueling of fuelings){
      if(fueling.deleted_at||fueling.odometer===null||fueling.odometer===undefined||fueling.odometer==='')continue;
      const km=Number(fueling.odometer);
      const when=new Date(fuelingTime(fueling)).getTime();
      if(!Number.isFinite(km)||km<0||!Number.isFinite(when))continue;
      const prior=latest.get(fueling.vehicle_id);
      if(!prior||when>prior.when||(when===prior.when&&String(fueling.id)>prior.id)){
        latest.set(fueling.vehicle_id,{km,when,id:String(fueling.id)});
      }
    }
    return new Map([...latest].map(([vehicleId,record])=>[vehicleId,record.km]));
  },[fuelings]);
  const historyFuelTypes=useMemo(()=>[...new Set(fuelings.map(f=>f.fuel_type).filter(Boolean))]
    .sort((a,b)=>a.localeCompare(b,'pt-BR')),[fuelings]);
  // Atalho por mês: oferecer os meses existentes no histórico, do mais recente ao mais antigo.
  const historyMonths=useMemo(()=>{
    const now=new Date();
    const previousMonth=localMonthKey(new Date(now.getFullYear(),now.getMonth()-1,1));
    const values=[localMonthKey(now),previousMonth,...fuelings.map(f=>{
      const date=new Date(fuelingTime(f));
      return Number.isFinite(date.getTime())?localMonthKey(date):null;
    })];
    return [...new Set(values.filter(Boolean))].sort().reverse();
  },[fuelings]);
  function chooseHistoryMonth(value){
    setHistoryMonthFilter(value);
    if(value==='Todos'){
      setHistoryPeriodPreset('all');
      setHistoryStartDate('');setHistoryEndDate('');
      return;
    }
    if(value==='Personalizado'){setHistoryPeriodPreset('custom');return;}
    const [year,month]=value.split('-').map(Number);
    if(!Number.isInteger(year)||!Number.isInteger(month)||month<1||month>12)return;
    const dates=monthDateRange(new Date(year,month-1,1));
    setHistoryPeriodPreset('specific');
    setHistoryStartDate(dates.start);setHistoryEndDate(dates.end);
  }
  function chooseHistoryPeriod(preset){
    if(preset==='specific'){
      const selected=/^[0-9]{4}-[0-9]{2}$/.test(historyMonthFilter)
        ?historyMonthFilter:localMonthKey();
      chooseHistoryMonth(selected);
      return;
    }
    setHistoryPeriodPreset(preset);
    if(preset==='custom'){setHistoryMonthFilter('Personalizado');return;}
    const range=historyPresetDates(preset);
    if(!range)return;
    setHistoryMonthFilter(range.month);
    setHistoryStartDate(range.start);setHistoryEndDate(range.end);
  }
  // Carregar a mesma média individual exibida no aplicativo do motorista.
  // A consulta é autorizada no servidor somente para administradores.
  useEffect(()=>{
    if(!supabase||!isFuelingAdmin||historyDriverFilter==='Todos'||historyDriverFilter==='NaoIdentificado'){
      setHistoryDriverMetrics(null);setHistoryDriverMetricsError('');setHistoryDriverMetricsLoading(false);return;
    }
    let cancelled=false;
    setHistoryDriverMetricsLoading(true);setHistoryDriverMetrics(null);setHistoryDriverMetricsError('');
    supabase.rpc('fenix_admin_driver_consumption_metrics',{p_driver_id:historyDriverFilter})
      .then(({data,error})=>{
        if(cancelled)return;
        if(error){setHistoryDriverMetricsError('Não foi possível consultar as médias individuais: '+error.message);return;}
        setHistoryDriverMetrics(data||{monthly:[],annual:[],arla:[]});
      }).catch(error=>{
        if(!cancelled)setHistoryDriverMetricsError('Não foi possível consultar as médias individuais: '+(error?.message||'erro de conexão'));
      }).finally(()=>{if(!cancelled)setHistoryDriverMetricsLoading(false)});
    return()=>{cancelled=true};
  },[supabase,isFuelingAdmin,historyDriverFilter]);
  // Mudar qualquer filtro sempre volta para o início do histórico.
  useEffect(()=>setHistoryPage(1),[
    historyVehicleFilter,historyFuelFilter,historyDriverFilter,historyStartDate,historyEndDate
  ]);
  const filteredFuelings=useMemo(()=>fuelings.filter(f=>{
    const d=new Date(fuelingTime(f));
    const date=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    const vehicleMatch=historyVehicleFilter==='Todos'||f.vehicle_id===historyVehicleFilter;
    const fuelMatch=historyFuelFilter==='Todos'||f.fuel_type===historyFuelFilter;
    const driverMatch=historyDriverFilter==='Todos'
      ||(historyDriverFilter==='NaoIdentificado'?!f.driver_id:f.driver_id===historyDriverFilter);
    const startMatch=!historyStartDate||date>=historyStartDate;
    const endMatch=!historyEndDate||date<=historyEndDate;
    return vehicleMatch&&fuelMatch&&driverMatch&&startMatch&&endMatch;
  }),[fuelings,historyVehicleFilter,historyFuelFilter,historyDriverFilter,historyStartDate,historyEndDate]);
  // Paginação é somente da lista visível. Indicadores, totais e alertas continuam
  // calculados sobre todos os registros aplicáveis, nunca apenas uma página.
  const historyPageSize=20;
  const historyPageCount=Math.max(1,Math.ceil(filteredFuelings.length/historyPageSize));
  const visibleHistoryPage=Math.min(historyPage,historyPageCount);
  const pagedFuelings=useMemo(()=>filteredFuelings.slice(
    (visibleHistoryPage-1)*historyPageSize,visibleHistoryPage*historyPageSize
  ),[filteredFuelings,visibleHistoryPage]);

  // Alertas informativos calculados com lançamentos reais; Arla-32 não entra no km/L.
  // Um tanque parcial pode distorcer o valor aparente: isso NÃO comprova falha mecânica.
  const calculatedAlertEvents=useMemo(()=>{
    const results=[];
    const fuelTypes=['Diesel S10','Diesel S500','Gasolina','Etanol','GNV'];
    for(const vehicle of vehicles){
      const stored=alertSettings.find(s=>s.vehicle_id===vehicle.id);
      const defaults=alertDefaults(vehicle.plate);
      const min=Number(stored?.min_km_l??defaults.min),max=Number(stored?.max_km_l??defaults.max);
      const rows=fuelings.filter(f=>f.vehicle_id===vehicle.id&&!f.deleted_at&&fuelTypes.includes(f.fuel_type)
         &&Number.isFinite(Number(f.odometer))&&Number.isFinite(new Date(fuelingTime(f)).getTime()))
        .slice().sort((a,b)=>new Date(fuelingTime(a))-new Date(fuelingTime(b))||
          String(a.id).localeCompare(String(b.id)));
      for(let i=1;i<rows.length;i++){
        const previous=rows[i-1],record=rows[i];
        const oldKm=Number(previous.odometer),newKm=Number(record.odometer);
        const distance=newKm-oldKm;
        const base={
          id:String(record.id),vehicleId:vehicle.id,plate:vehicle.plate,
          date:new Date(fuelingTime(record)),oldKm,newKm,distance,liters:Number(record.liters),
          fuelType:record.fuel_type
        };
        if(distance<=0){
          results.push({...base,kind:'km',severity:'critical',
            title:distance<0?'Quilometragem menor que a anterior':'Quilometragem repetida',
            message:'Confira as fotos do hodômetro e as datas dos dois registros. A diferença é '+distance.toLocaleString('pt-BR')+' km.'});
          continue;
        }
        // Não comparar volumes de combustíveis diferentes.
        if(record.fuel_type!==previous.fuel_type||!(Number(record.liters)>0))continue;
        const average=distance/Number(record.liters);
        if(average<min){
          results.push({...base,kind:'high-consumption',severity:'critical',average,limit:min,
            title:'Consumo excessivo de combustível',
            message:'O consumo aparente ficou abaixo do mínimo configurado. Pode ser um abastecimento parcial ou um dado incorreto.'});
        }else if(average>max){
          results.push({...base,kind:'unusually-low-consumption',severity:'warning',average,limit:max,
            title:'Consumo anormalmente baixo de combustível',
            message:'O km/L aparente ficou acima do máximo configurado. Confira se os tanques eram cheios e se todos os abastecimentos foram registrados.'});
        }
      }
    }
    return results.sort((a,b)=>b.date-a.date);
  },[vehicles,fuelings,alertSettings]);
  const alertEvents=useMemo(()=>{
    const detected=new Map(calculatedAlertEvents.map(a=>[String(a.id)+':'+a.kind,a]));
    return persistentAlerts.filter(c=>c.status!=='resolved').map(c=>{
      const old=detected.get(String(c.fueling_id)+':'+c.kind);
      const fueling=fuelings.find(f=>String(f.id)===String(c.fueling_id));
      const vehicle=vehicles.find(v=>v.id===c.vehicle_id);
      return {
       ...(old||{}),id:String(c.fueling_id),kind:c.kind,caseId:c.id,
       status:c.status,severity:c.severity,title:c.title,message:c.description,
       plate:vehicle?.plate||'Veículo',vehicleId:c.vehicle_id,
       date:new Date(fuelingTime(fueling||{})||c.first_detected_at),
       fuelType:fueling?.fuel_type||'—',
       oldKm:old?.oldKm??Number(fueling?.odometer||0),
       newKm:old?.newKm??Number(fueling?.odometer||0),
       average:c.observed_average==null?undefined:Number(c.observed_average),
       limit:old?.limit
      };
    }).sort((a,b)=>b.date-a.date);
  },[persistentAlerts,calculatedAlertEvents,fuelings,vehicles]);
  // O botão de cada alerta identifica o registro por ID, não por posição na lista.
  // Assim a conferência continua apontando para o abastecimento correto após atualizações ao vivo.
  const detailFueling=selectedAlertFueling
    ?fuelings.find(record=>String(record.id)===selectedAlertFueling.id):null;
  const detailActiveAlert=selectedAlertFueling
    ?alertEvents.find(event=>event.id===selectedAlertFueling.id&&event.kind===selectedAlertFueling.kind)
      ||alertEvents.find(event=>event.id===selectedAlertFueling.id)
    :null;
  const filteredAlertEvents=useMemo(()=>alertEvents.filter(a=>
    (alertVehicleFilter==='Todos'||a.vehicleId===alertVehicleFilter)&&
    (alertReadFilter==='todos'||(alertReadFilter==='lidos'
      ?readAlertKeys.has(fuelingAlertKey(a))
      :!readAlertKeys.has(fuelingAlertKey(a))))
  ),[alertEvents,alertVehicleFilter,alertReadFilter,readAlertKeys]);
  const alertOccurrencesPages=Math.max(1,Math.ceil(filteredAlertEvents.length/10));
  const pagedAlertEvents=filteredAlertEvents.slice((alertOccurrencesPage-1)*10,alertOccurrencesPage*10);
  useEffect(()=>setAlertOccurrencesPage(1),[alertVehicleFilter,alertReadFilter]);
  useEffect(()=>{
    if(alertOccurrencesPage>alertOccurrencesPages)setAlertOccurrencesPage(alertOccurrencesPages);
  },[alertOccurrencesPage,alertOccurrencesPages]);
  // A revisão mais recente de cada item substitui seu prazo antigo; a auditoria histórica permanece.
  const maintenanceAttention=useMemo(()=>{
    const automatic=(maintenanceDueAlerts||[]).filter(d=>d.status!=='ok').map(d=>({
      id:d.vehicle_id,plate:d.plate,model:d.model,
      status:d.status==='overdue'?'Vencida':d.status==='upcoming_1000'?'Segundo aviso':'Primeiro aviso',
      notes:'',kind:'schedule',maintenanceItemId:d.item_id,recordId:d.record_id,
      itemName:d.item_name,side:d.side,nextDueKm:d.next_due_km,nextDueDate:d.next_due_date,
      currentKm:d.current_km,remainingKm:d.remaining_km,remainingDays:d.remaining_days
    }));
    const manual=vehicles.filter(v=>v.status==='Manutenção próxima'||v.status==='Em manutenção');
    return [...automatic,...manual].sort((a,b)=>{
      const score=x=>x.status==='Vencida'?0:x.status==='Segundo aviso'?1:x.status==='Primeiro aviso'?2:x.status==='Manutenção próxima'?3:4;
      return score(a)-score(b)||String(a.plate).localeCompare(String(b.plate));
    });
  },[vehicles,maintenanceDueAlerts]);
  const unreadFuelAlertCount=alertEvents.filter(a=>!readAlertKeys.has(fuelingAlertKey(a))).length;
  const unreadMaintenanceAlertCount=maintenanceAttention.filter(a=>!readAlertKeys.has(maintenanceAlertKey(a))).length;
  const unreadAlertCount=unreadFuelAlertCount+unreadMaintenanceAlertCount;
  const filteredMaintenanceAttention=maintenanceAttention.filter(vehicle=>
    alertReadFilter==='todos'||(alertReadFilter==='lidos'
      ?readAlertKeys.has(maintenanceAlertKey(vehicle))
      :!readAlertKeys.has(maintenanceAlertKey(vehicle)))
  );
  const currentCategoryUnread=alertCategory==='abastecimentos'
    ?unreadFuelAlertCount:unreadMaintenanceAlertCount;
  const currentCategoryTotal=alertCategory==='abastecimentos'
    ?alertEvents.length:maintenanceAttention.length;
  const filteredFuelingTotal=useMemo(()=>filteredFuelings.reduce((sum,f)=>sum+Number(f.total_amount||0),0),[filteredFuelings]);

  // Indicadores financeiros: somente os abastecimentos ativos da seleção.
  // Não misturar líquidos (L) com GNV (m³), nem preços de combustíveis diferentes.
  const volumeSummary=useMemo(()=>{
    let liters=0,cubicMeters=0;
    for(const fueling of filteredFuelings){
      const quantity=Number(fueling.liters);
      if(!Number.isFinite(quantity)||quantity<=0)continue;
      if(fueling.fuel_type==='GNV')cubicMeters+=quantity;
      else liters+=quantity;
    }
    return {liters,cubicMeters};
  },[filteredFuelings]);
  const selectedPriceFuel=historyFuelFilter!=='Todos'
    ?historyFuelFilter
    :historyFuelTypes.includes(priceAnalysisFuel)?priceAnalysisFuel:(historyFuelTypes[0]||'');
  const pricingSummary=useMemo(()=>{
    const unit=selectedPriceFuel==='GNV'?'m³':'L';
    const source=filteredFuelings.filter(f=>{
      const qty=Number(f.liters),total=Number(f.total_amount),price=fuelingUnitPrice(f);
      return f.fuel_type===selectedPriceFuel&&Number.isFinite(qty)&&qty>0&&
        Number.isFinite(total)&&total>=0&&Number.isFinite(price)&&price>0;
    });
    const totalLiters=source.reduce((acc,f)=>acc+Number(f.liters),0);
    const totalCost=source.reduce((acc,f)=>acc+Number(f.total_amount),0);
    const weightedPrice=totalLiters>0?totalCost/totalLiters:null;
    const sortedByPrice=source.slice().sort((a,b)=>fuelingUnitPrice(a)-fuelingUnitPrice(b));
    const min=sortedByPrice[0]||null,max=sortedByPrice[sortedByPrice.length-1]||null;
    const stationMap=new Map();
    for(const fueling of source){
      const raw=String(fueling.station||'').trim().replace(/\s+/g,' ');
      const key=raw?raw.toLocaleUpperCase('pt-BR'):'SEM POSTO';
      if(!stationMap.has(key))stationMap.set(key,{key,name:raw||'Não informado',count:0,liters:0,cost:0});
      const station=stationMap.get(key);
      station.count++;
      station.liters+=Number(fueling.liters);
      station.cost+=Number(fueling.total_amount);
    }
    const stations=[...stationMap.values()].map(row=>({
      ...row,weightedPrice:row.liters>0?row.cost/row.liters:null
    })).sort((a,b)=>a.weightedPrice-b.weightedPrice);
    return {unit,count:source.length,totalLiters,totalCost,weightedPrice,min,max,stations};
  },[filteredFuelings,selectedPriceFuel]);
  const monthlyFuelSpend=useMemo(()=>{
    const months=new Map();
    for(const fueling of filteredFuelings){
      const date=new Date(fuelingTime(fueling)),total=Number(fueling.total_amount);
      if(!Number.isFinite(date.getTime())||!Number.isFinite(total))continue;
      const key=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`;
      months.set(key,(months.get(key)||0)+total);
    }
    return [...months].sort(([a],[b])=>a.localeCompare(b)).slice(-12).map(([key,total])=>({
      key,total,label:new Date(Number(key.slice(0,4)),Number(key.slice(5,7))-1,1)
        .toLocaleDateString('pt-BR',{month:'short',year:'numeric'})
    }));
  },[filteredFuelings]);
  const monthlyFuelMaximum=Math.max(0,...monthlyFuelSpend.map(item=>item.total));
  // Se o intervalo selecionado cabe inteiramente no mesmo mês, a evolução
  // mensal acrescentaria apenas uma barra repetindo o total do período.
  // O comparativo de postos continua disponível normalmente.
  const isSingleHistoryMonth=Boolean(
    historyStartDate&&historyEndDate&&
    historyStartDate<=historyEndDate&&
    historyStartDate.slice(0,7)===historyEndDate.slice(0,7)
  );
  // As médias administrativas consideram apenas os ciclos encerrados dentro
  // do período filtrado, preservando o abastecimento anterior como referência
  // para calcular a distância do primeiro ciclo selecionado.
  const consumptionSummary=useMemo(()=>{
    if(historyDriverFilter==='Todos'){
      const inPeriod=date=>{
        const key=localDateKey(new Date(date));
        return (!historyStartDate||key>=historyStartDate)&&(!historyEndDate||key<=historyEndDate);
      };
      const intervals=calculateFleetFuelIntervals(fuelings,vehicles);
      const groups=new Map();
      const add=(vehicleId,fuelType,kind,km,liters,estimated)=>{
        const key=vehicleId+'|'+fuelType;
        const vehicle=vehicles.find(v=>v.id===vehicleId);
        const row=groups.get(key)||{
          vehicleId,plate:vehicle?.plate||'Veículo',model:vehicle?.model||'',
          fuelType,kind,km:0,liters:0,intervals:0,estimated:false
        };
        row.km+=km;row.liters+=liters;row.intervals++;
        row.estimated=row.estimated||estimated;
        groups.set(key,row);
      };
      for(const cycle of intervals){
        if(cycle.excluded||!inPeriod(cycle.date))continue;
        if(historyVehicleFilter!=='Todos'&&cycle.vehicleId!==historyVehicleFilter)continue;
        if(historyFuelFilter!=='Todos'&&cycle.fuelType!==historyFuelFilter)continue;
        add(cycle.vehicleId,cycle.fuelType,
          cycle.fuelType==='GNV'?'gnv':'distanceFuel',
          cycle.distance,cycle.liters,cycle.estimated);
      }
      // ARLA usa L/100 km e a distância dos ciclos de Diesel S10.
      // Mantém a mesma base de odômetro, sem alterar qualquer registro.
      if(historyFuelFilter==='Todos'||historyFuelFilter==='Arla-32'){
        for(const vehicle of vehicles){
          if(vehicle.fuel!=='Diesel S10')continue;
          if(historyVehicleFilter!=='Todos'&&vehicle.id!==historyVehicleFilter)continue;
          const diesel=fuelings.filter(f=>f.vehicle_id===vehicle.id&&f.fuel_type==='Diesel S10'
            &&f.odometer!=null&&Number.isFinite(Number(f.odometer)))
            .sort((a,b)=>new Date(fuelingTime(a))-new Date(fuelingTime(b)));
          const full=diesel.filter(f=>f.tank_fill_status
            ?f.tank_fill_status==='full':Boolean(f.full_tank));
          const anchors=full.length>=2?full:diesel;
          const arla=fuelings.filter(f=>f.vehicle_id===vehicle.id&&f.fuel_type==='Arla-32');
          for(let i=1;i<anchors.length;i++){
            const previous=Number(anchors[i-1].odometer),current=Number(anchors[i].odometer);
            if(!(current>previous)||!inPeriod(fuelingTime(anchors[i])))continue;
            const liters=arla.filter(f=>Number(f.odometer)>previous&&Number(f.odometer)<=current)
              .reduce((sum,f)=>sum+Number(f.liters||0),0);
            if(liters>0)add(vehicle.id,'Arla-32','arla',current-previous,liters,full.length<2);
          }
        }
      }
      return [...groups.values()].filter(row=>row.km>0&&row.liters>0).map(row=>({
        ...row,average:row.kind==='arla'?row.liters/row.km*100:row.km/row.liters
      }));
    }
    if(historyDriverFilter==='NaoIdentificado'||!historyDriverMetrics)return [];
    const periodStart=historyStartDate||'0000-01-01';
    const periodEnd=historyEndDate||'9999-12-31';
    const rows=[...(historyDriverMetrics.monthly||[]),
      ...(historyDriverMetrics.arla||[]).map(row=>({...row,fuel_type:'Arla-32'}))];
    const grouped=new Map();
    for(const row of rows){
      if(!row.month||row.month+'-31'<periodStart||row.month+'-01'>periodEnd)continue;
      if(historyVehicleFilter!=='Todos'&&row.vehicle_id!==historyVehicleFilter)continue;
      if(historyFuelFilter!=='Todos'&&row.fuel_type!==historyFuelFilter)continue;
      const vehicle=vehicles.find(v=>v.id===row.vehicle_id);
      const key=row.vehicle_id+'|'+row.fuel_type;
      const current=grouped.get(key)||{vehicleId:row.vehicle_id,plate:vehicle?.plate||'Veículo',model:vehicle?.model||'',fuelType:row.fuel_type,kind:row.fuel_type==='Arla-32'?'arla':row.fuel_type==='GNV'?'gnv':'distanceFuel',km:0,liters:0,months:0};
      const km=Number(row.km),liters=Number(row.liters);
      if(Number.isFinite(km)&&Number.isFinite(liters)&&km>0&&liters>0){
        current.km+=km;current.liters+=liters;
      }else if(Number.isFinite(Number(row.average))&&Number(row.average)>0){
        // As médias individuais são originadas do servidor; não criar médias fictícias.
        current.lastAverage=Number(row.average);
      }
      current.months++;
      grouped.set(key,current);
    }
    return [...grouped.values()].map(row=>({
      ...row,average:row.liters>0
        ?row.kind==='arla'?row.liters/row.km*100:row.km/row.liters
        :row.lastAverage??null
    })).filter(row=>row.average!==null&&Number.isFinite(row.average));
  },[fuelings,vehicles,historyVehicleFilter,historyFuelFilter,historyDriverFilter,
     historyDriverMetrics,historyStartDate,historyEndDate]);

  // Somente apresentação: reúna as médias já calculadas por veículo.
  // Nenhuma regra de cálculo, histórico ou quantidade é alterada.
  const consumptionGroups=useMemo(()=>{
    const groups=new Map();
    for(const item of consumptionSummary){
      if(!groups.has(item.vehicleId))groups.set(item.vehicleId,{
        vehicleId:item.vehicleId,plate:item.plate,model:item.model,items:[]
      });
      groups.get(item.vehicleId).items.push(item);
    }
    return [...groups.values()];
  },[consumptionSummary]);

 // Escuta as mudanças de outros usuários pelo Supabase. Se a conexão oscilar,
 // a verificação periódica e a volta à aba recuperam os dados sem F5.
 useEffect(()=>{
   if(!supabase||!session?.user?.id){setLiveSyncStatus('offline');return;}
   let active=true,timerToRefresh=null;
   // Atualizações frequentes não devem sobrescrever parâmetros que o administrador está digitando.
   const syncAll=()=>{if(active){loadFuelings();loadVehicles();loadAlertReads();loadAlertCaseSummaries();loadMaintenanceDueAlerts();}};
   const syncFuelings=()=>{
     if(!active)return;
     clearTimeout(timerToRefresh);
     timerToRefresh=setTimeout(()=>{if(active){loadFuelings();loadAlertCaseSummaries();loadMaintenanceDueAlerts();}},180);
   };
   const channel=supabase.channel('fenix-monitor-'+session.user.id)
     .on('postgres_changes',{event:'*',schema:'public',table:'fuelings'},syncFuelings)
     .on('postgres_changes',{event:'*',schema:'public',table:'vehicles'},()=>{if(active)loadVehicles();})
     .on('postgres_changes',{event:'*',schema:'public',table:'fenix_fuel_alert_settings'},()=>{if(active)loadAlertSettings();})
     .on('postgres_changes',{event:'*',schema:'public',table:'fenix_alert_reads'},()=>{if(active)loadAlertReads();})
     .on('postgres_changes',{event:'*',schema:'public',table:'fenix_fuel_alert_cases'},()=>{if(active)loadAlertCaseSummaries();})
     .subscribe(status=>{
       if(!active)return;
       setLiveSyncStatus(status==='SUBSCRIBED'?'live':'reconnecting');
       if(status==='SUBSCRIBED'){syncAll();loadAlertSettings();}
     });
   const fallback=setInterval(syncAll,30000);
   const visibility=()=>{if(!document.hidden)syncAll();};
   document.addEventListener('visibilitychange',visibility);
   return ()=>{
     active=false;clearTimeout(timerToRefresh);clearInterval(fallback);
     document.removeEventListener('visibilitychange',visibility);
     supabase.removeChannel(channel);
   };
 },[session?.user?.id]);

 // Notificar apenas novos registros com divergência; limites antigos ou alterações
 // administrativas não devem disparar uma enxurrada de avisos históricos.
 useEffect(()=>{
   if(!session?.user?.id||pendingFuelingIdsRef.current.size===0||!vehicles.length)return;
   const pending=new Set(pendingFuelingIdsRef.current);
   const newAlerts=alertEvents.filter(event=>pending.has(String(event.id)));
   pendingFuelingIdsRef.current.clear();
   if(newAlerts.length===0)return;
   const first=newAlerts[0];
   const summary=newAlerts.length===1
     ? first.plate+' · '+first.title
     : newAlerts.length+' divergências identificadas em novos abastecimentos';
   setLiveAlertNotice({text:summary,id:Date.now()});
   if(!liveSoundEnabled)return;
   try{
     const context=audioContextRef.current;
     if(context){
       if(context.state==='running')playLiveFuelingSound(context);
       else context.resume().then(()=>playLiveFuelingSound(context)).catch(()=>{});
     }
   }catch(error){console.warn('Som de aviso indisponível:',error);}
   if('Notification' in window&&Notification.permission==='granted'){
     try{
       const notification=new Notification('Fênix · Alerta de abastecimento',{
         body:summary,tag:'fenix-abastecimento-'+first.id,
         icon:import.meta.env.BASE_URL+'fenix-logo-escuro.png'
       });
       notification.onclick=()=>{
         window.focus();setAlertCategory('abastecimentos');setPage('Alertas');notification.close();
       };
     }catch(error){console.warn('Notificação do navegador indisponível:',error);}
   }
 },[alertEvents,newFuelingRevision,session?.user?.id]);

 function toggleLiveSound(){
   if(liveSoundEnabled){setLiveSoundEnabled(false);notify('Avisos sonoros desativados neste navegador.');return;}
   // Iniciar o áudio e solicitar permissão durante o clique.
   try{
     const AudioCtor=window.AudioContext||window.webkitAudioContext;
     if(AudioCtor){
       if(!audioContextRef.current)audioContextRef.current=new AudioCtor();
       audioContextRef.current.resume().then(()=>playLiveFuelingSound(audioContextRef.current)).catch(()=>{});
     }
   }catch(error){console.warn('Liberação de áudio indisponível:',error);}
   if('Notification' in window&&Notification.permission==='default'){
     Promise.resolve(Notification.requestPermission()).catch(()=>{});
   }
   setLiveSoundEnabled(true);
   notify('Avisos ativados! As notificações do computador dependem da permissão do navegador.');
 }
  async function openFuelingPhoto(path,label){if(!path){notify('Esta foto não tem caminho registrado.');return}setPhotoLoading(true);try{const {data,error}=await supabase.storage.from('abastecimentos').createSignedUrl(path,300);if(error)throw error;setPhotoPreview({url:data.signedUrl,label})}catch(error){notify('Não foi possível abrir a foto: '+(error.message||'erro desconhecido'))}finally{setPhotoLoading(false)}}
  useEffect(()=>{if(supabase&&session&&(page==='Abastecimentos'||page==='Painel'||page==='Veículos'||page==='Alertas'))loadFuelings()},[session?.user?.id,page]);
 useEffect(()=>{
   // O contador da barra lateral precisa existir desde o login, sem abrir a página Alertas.
   persistentAlertsLoadSerialRef.current++;
   if(!supabase||!session?.user?.id){setPersistentAlerts([]);return;}
   loadAlertCaseSummaries();
 },[session?.user?.id]);
 useEffect(()=>{
   if(!supabase||!session?.user?.id)return;
   if(page==='Alertas')loadPersistentAlerts();
 },[session?.user?.id,page]);
 useEffect(()=>{
   if(!supabase||!session?.user?.id||page!=='Alertas')return;
   loadPersistentAlerts();
 },[newFuelingRevision,alertSettings]);

 useEffect(()=>{if(supabase&&session)loadVehicles()},[session?.user?.id]);
 useEffect(()=>{
   knownFuelingIdsRef.current=null;
   pendingFuelingIdsRef.current.clear();
   fuelingLoadSerialRef.current++;
   setLiveAlertNotice(null);
 },[session?.user?.id]);
 useEffect(()=>{if(!onlineMode)localStorage.setItem('fenix_vehicles',JSON.stringify(vehicles))},[vehicles,onlineMode]);
 function notify(msg){setToast(msg);setTimeout(()=>setToast(''),4500)}
 function openNew(){setEditing(null);setForm({plate:'',model:'',kind:'Guincho plataforma',fuel:'Diesel S500',fuel_types:['Diesel S500'],status:'Em operação',notes:''});setShowForm(true)}
 function openEdit(v){setEditing(v);setForm({plate:v.plate,model:v.model,kind:v.kind||'Guincho plataforma',fuel:fuelsForVehicle(v)[0],fuel_types:fuelsForVehicle(v),status:v.status||'Em operação',notes:v.notes||''});setShowForm(true)}
 async function saveVehicle(e){e.preventDefault();const plate=form.plate.trim().toUpperCase().replace(/\s/g,'');if(!plate||!form.model.trim()){notify('Preencha placa e modelo válidos.');return}if(vehicles.some(v=>v.plate===plate&&v.id!==editing?.id)){notify('Já existe um veículo cadastrado com essa placa.');return}setBusy(true);const selectedFuels=vehicleFuelChoices.filter(f=>form.fuel_types?.includes(f));
 if(selectedFuels.length===0){notify('Selecione pelo menos um combustível para o veículo.');return}
 const primary=selectedFuels.includes(form.fuel)?form.fuel:selectedFuels[0];
 const payload={plate,model:form.model.trim(),kind:form.kind,fuel:primary,fuel_types:selectedFuels,status:form.status,notes:form.notes.trim()};
 if(supabase&&session){let result;if(editing)result=await supabase.from('vehicles').update(payload).eq('id',editing.id).select().single();else result=await supabase.from('vehicles').insert({...payload,created_by:session.user.id}).select().single();if(result.error){notify('Erro ao salvar no banco: '+result.error.message);setBusy(false);return}if(editing)setVehicles(old=>old.map(v=>v.id===editing.id?result.data:v));else setVehicles(old=>[result.data,...old]);}
 else {if(onlineMode&&!session){notify('Entre com seu usuário para cadastrar veículos.');setBusy(false);return}const record={...payload,id:editing?.id||crypto.randomUUID(),created_at:editing?.created_at||new Date().toISOString()};setVehicles(old=>editing?old.map(v=>v.id===editing.id?record:v):[record,...old]);}
 setBusy(false);setShowForm(false);notify(onlineMode?'Veículo salvo no banco de dados online.':'Veículo salvo neste navegador. Para uso em equipe, conecte o banco online.');}
 async function saveFueling(e){
    e.preventDefault();
    if(!fuelingForm.vehicle_id||fuelingForm.odometer===''||!Number.isFinite(Number(fuelingForm.odometer))||Number(fuelingForm.odometer)<0||!Number.isFinite(Number(fuelingForm.liters))||Number(fuelingForm.liters)<=0||fuelingForm.unit_price===''||!Number.isFinite(Number(fuelingForm.unit_price))||Number(fuelingForm.unit_price)<=0||fuelingForm.total_amount===''||!Number.isFinite(Number(fuelingForm.total_amount))||Number(fuelingForm.total_amount)<0){notify('Confira veículo, quilometragem, quantidade, preço unitário e valor total.');return}
    const fuelingDate=new Date(fuelingForm.fueling_at);
    if(!fuelingForm.fueling_at||!Number.isFinite(fuelingDate.getTime())){notify('Informe uma data e hora válidas para o abastecimento.');return}
    if(!receiptPhoto||!odometerPhoto){notify('Anexe o comprovante e a foto do hodômetro. Ambos são obrigatórios.');return}
    for(const [label,file] of [['Comprovante',receiptPhoto],['Foto do hodômetro',odometerPhoto]]){
      if(!file.type.startsWith('image/')){notify(`${label}: selecione um arquivo de imagem.`);return}
      if(file.size>5*1024*1024){notify(`${label}: a imagem deve ter no máximo 5 MB.`);return}
    }
    if(!supabase||!session){notify('Entre com seu usuário para salvar abastecimentos online.');return}
    setBusy(true);
    const uploadedPaths=[];
    try {
      const safeName=(file)=>file.name.replace(/[^a-zA-Z0-9._-]/g,'_');
      const uploadPhoto=async(file,kind)=>{
        const path=`${session.user.id}/${Date.now()}-${crypto.randomUUID()}-${kind}-${safeName(file)}`;
        const {error:uploadError}=await supabase.storage.from('abastecimentos').upload(path,file,{cacheControl:'3600',upsert:false,contentType:file.type});
        if(uploadError) throw new Error(`Falha ao enviar ${kind==='comprovante'?'o comprovante':'a foto do hodômetro'}: ${uploadError.message}`);
        uploadedPaths.push(path);
        return path;
      };
      const receiptPath=await uploadPhoto(receiptPhoto,'comprovante');
      const odometerPath=await uploadPhoto(odometerPhoto,'hodometro');
      const payload={vehicle_id:fuelingForm.vehicle_id,odometer:Number(fuelingForm.odometer),liters:Number(fuelingForm.liters),unit_price:Number(fuelingForm.unit_price),total_amount:Number(fuelingForm.total_amount),fueling_at:fuelingDate.toISOString(),fuel_type:fuelingForm.fuel_type,driver_id:fuelingForm.driver_id||null,station:fuelingForm.station.trim(),full_tank:fuelingForm.tank_fill_status==='full',tank_fill_status:fuelingForm.tank_fill_status,notes:fuelingForm.notes.trim(),created_by:session.user.id,receipt_photo_path:receiptPath,odometer_photo_path:odometerPath};
      const {data,error}=await supabase.from('fuelings').insert(payload).select('*, vehicles(plate, model)').single();
      if(error) throw new Error(`Erro ao salvar abastecimento: ${error.message}`);
      setFuelings(old=>[data,...old].sort((a,b)=>new Date(fuelingTime(b))-new Date(fuelingTime(a))));
      setFuelingForm({vehicle_id:'',odometer:'',liters:'',unit_price:'',total_amount:'',fueling_at:currentLocalDateTime(),fuel_type:'Diesel S500',driver_id:'',station:'',full_tank:false,tank_fill_status:'partial',notes:''});
      setReceiptPhoto(null); setOdometerPhoto(null);
      if(receiptPhotoInput.current)receiptPhotoInput.current.value='';
      if(odometerPhotoInput.current)odometerPhotoInput.current.value='';
      setShowFuelingForm(false);
      notify('Abastecimento e as duas fotos foram salvos no Supabase.');
    } catch(error){
      if(uploadedPaths.length){const {error:cleanupError}=await supabase.storage.from('abastecimentos').remove(uploadedPaths);if(cleanupError)console.error('Não foi possível limpar fotos após falha:',cleanupError.message)}
      notify(error.message||'Não foi possível salvar o abastecimento.');
    } finally {setBusy(false)}
  }

  function openEditFueling(record){
    if(!mayEditFueling(record)){notify('Não há permissão ou a edição única deste abastecimento já foi utilizada.');return;}
    setEditingFueling(record);
    setEditFuelingForm({
      vehicle_id:record.vehicle_id,
      driver_id:record.driver_id||'',
      odometer:String(record.odometer??''),
      liters:String(record.liters??''),
      unit_price:fuelingUnitPrice(record)==null?'':String(fuelingUnitPrice(record)),
      total_amount:String(record.total_amount??''),
      fueling_at:localDateTimeInput(fuelingTime(record)),
      fuel_type:record.fuel_type||'Diesel S500',
      station:record.station||'',
      notes:record.notes||'',
      full_tank:!!record.full_tank,
      tank_fill_status:tankStatus(record),
      correction_reason:''
    });
    setReplacementReceipt(null);setReplacementOdometer(null);
  }
  function changeEditQuantity(quantity){
    setEditFuelingForm(previous=>{
      const total=totalFromQuantityAndPrice(quantity,previous.unit_price);
      return {...previous,liters:quantity,total_amount:total===null?previous.total_amount:total};
    });
  }
  function changeEditPrice(price){
    setEditFuelingForm(previous=>{
      const total=totalFromQuantityAndPrice(previous.liters,price);
      return {...previous,unit_price:price,total_amount:total===null?previous.total_amount:total};
    });
  }
  async function toggleFuelingAverage(record){
    if(!isFuelingAdmin||!supabase||!record||fuelingAverageSavingId)return;
    if(record.fuel_type==='Arla-32'){
      notify('ARLA-32 não tem média de abastecimento em km/L para desconsiderar.');return;
    }
    const exclude=record.exclude_from_adjusted_average!==true;
    const confirmMessage=exclude
      ?'Desconsiderar somente a média deste abastecimento nas médias do caminhão e do motorista? Os litros, valores e a quilometragem continuam intactos.'
      :'Voltar a considerar a média deste abastecimento nos cálculos do caminhão e do motorista?';
    if(!window.confirm(confirmMessage))return;
    setFuelingAverageSavingId(String(record.id));
    try{
      const {error}=await supabase.rpc('fenix_admin_set_fueling_average_exclusion',{
        p_fueling_id:record.id,p_excluded:exclude,p_reason:null
      });
      if(error)throw error;
      // Reflete imediatamente a decisão nas consultas administrativas; em seguida
      // reconcilia com o banco, sem mexer nos valores ou registros financeiros.
      setFuelings(old=>old.map(f=>String(f.id)===String(record.id)
        ?{...f,exclude_from_adjusted_average:exclude}:f));
      await loadFuelings();
      notify(exclude?'Média desconsiderada. Litros, valores e KM preservados.':'Média novamente considerada.');
    }catch(err){
      notify('Não foi possível alterar o uso da média: '+(err?.message||'falha desconhecida'));
    }finally{setFuelingAverageSavingId(null)}
  }
  async function saveEditedFueling(e){
    e.preventDefault();
    if(!mayEditFueling(editingFueling)||!session||!editingFueling||!editFuelingForm){notify('Sem permissão para editar abastecimentos.');return;}
    const f=editFuelingForm;
    const validDate=new Date(f.fueling_at);
    if(!f.vehicle_id||!Number.isFinite(Number(f.odometer))||Number(f.odometer)<0||
       !Number.isFinite(Number(f.liters))||Number(f.liters)<=0||
       !Number.isFinite(Number(f.unit_price))||Number(f.unit_price)<=0||
       !Number.isFinite(Number(f.total_amount))||Number(f.total_amount)<0||
       !Number.isFinite(validDate.getTime())||f.correction_reason.trim().length<5){
      notify('Confira todos os valores e informe o motivo da correção (mínimo 5 caracteres).');return;
    }
    for(const [label,file] of [['Comprovante',replacementReceipt],['Foto do hodômetro',replacementOdometer]]){
      if(!file)continue;
      if(!file.type.startsWith('image/')||file.size>5*1024*1024){notify(`${label}: envie imagem de até 5 MB.`);return;}
    }
    setBusy(true);
    const newPaths=[];
    try{
      const changes={
        vehicle_id:f.vehicle_id,odometer:Number(f.odometer),liters:Number(f.liters),
        unit_price:Number(f.unit_price),total_amount:Number(f.total_amount),
        fueling_at:validDate.toISOString(),fuel_type:f.fuel_type,
        station:f.station.trim(),notes:f.notes.trim(),full_tank:['full','assumed_full'].includes(f.tank_fill_status),tank_fill_status:f.tank_fill_status,
        correction_reason:f.correction_reason.trim()
      };
      if(isFuelingAdmin)changes.driver_id=f.driver_id||null;
      const uploadReplacement=async(file,kind)=>{
        const safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,'_');
        const path=`${session.user.id}/${Date.now()}-${crypto.randomUUID()}-correcao-${kind}-${safeName}`;
        const {error}=await supabase.storage.from('abastecimentos').upload(path,file,{cacheControl:'3600',upsert:false,contentType:file.type});
        if(error)throw new Error('Não foi possível enviar a nova foto: '+error.message);
        newPaths.push(path);return path;
      };
      if(replacementReceipt)changes.receipt_photo_path=await uploadReplacement(replacementReceipt,'comprovante');
      if(replacementOdometer)changes.odometer_photo_path=await uploadReplacement(replacementOdometer,'hodometro');
      const {data,error}=await supabase.from('fuelings')
        .update(changes).eq('id',editingFueling.id).is('deleted_at',null)
        .select('*, vehicles(plate, model)').maybeSingle();
      if(error)throw error;
      if(!data)throw new Error('O registro não foi atualizado. Confira suas permissões administrativas.');
      setFuelings(old=>old.map(item=>item.id===data.id?data:item)
        .sort((a,b)=>new Date(fuelingTime(b))-new Date(fuelingTime(a))));
      if(driverCanEditOnce)setDriverEditedFuelingIds(old=>new Set([...old,String(data.id)]));
      setEditingFueling(null);setEditFuelingForm(null);
      notify('Abastecimento corrigido. A alteração foi registrada na auditoria.');
    }catch(error){
      if(newPaths.length){const {error:cleanupError}=await supabase.storage.from('abastecimentos').remove(newPaths);if(cleanupError)console.warn('Limpeza de novas fotos falhou:',cleanupError.message)}
      notify('Falha na correção: '+(error.message||'erro desconhecido'));
    }finally{setBusy(false)}
  }
  async function confirmDeleteFueling(e){
    e.preventDefault();
    if(!isFuelingAdmin||!session||!deletingFueling){notify('Sem permissão para excluir abastecimentos.');return;}
    if(deletingReason.trim().length<5){notify('Explique o motivo da exclusão (mínimo 5 caracteres).');return;}
    setBusy(true);
    try{
      // Exclusão lógica: conserva registro e fotos para auditoria; não afeta outros abastecimentos.
      const {data,error}=await supabase.from('fuelings')
        .update({deleted_at:new Date().toISOString(),deleted_reason:deletingReason.trim()})
        .eq('id',deletingFueling.id).is('deleted_at',null).select('id').maybeSingle();
      if(error)throw error;
      if(!data)throw new Error('O registro não foi excluído. Confira suas permissões administrativas.');
      setFuelings(old=>old.filter(item=>item.id!==deletingFueling.id));
      setDeletingFueling(null);setDeletingReason('');
      notify('Abastecimento retirado do histórico. Registro e fotos preservados para auditoria.');
    }catch(error){notify('Falha na exclusão: '+(error.message||'erro desconhecido'));}
    finally{setBusy(false)}
  }
  async function deleteVehicle(v){if(!window.confirm(`Excluir o veículo ${v.plate}? Esta ação não pode ser desfeita.`))return;if(supabase&&session){const {error}=await supabase.from('vehicles').delete().eq('id',v.id);if(error){notify('Não foi possível excluir: '+error.message);return}}setVehicles(old=>old.filter(x=>x.id!==v.id));notify('Veículo removido.');}
 async function login(e){
   e.preventDefault();setAuthNotice('');setAuthBusy(true);
   try{
     const fd=new FormData(e.currentTarget);
     const {error}=await supabase.auth.signInWithPassword({email:String(fd.get('email')||'').trim(),password:String(fd.get('password')||'')});
     if(error)setAuthNotice('Falha no login: '+error.message);
   }catch(error){setAuthNotice('Não foi possível conectar ao Supabase: '+(error.message||'erro desconhecido'));}
   finally{setAuthBusy(false)}
 }
 async function requestPasswordReset(e){
   e.preventDefault();setAuthNotice('');setAuthBusy(true);
   try{
     const fd=new FormData(e.currentTarget);
     const email=String(fd.get('email')||'').trim();
     const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin+import.meta.env.BASE_URL});
     if(error)throw error;
     setAuthNotice('Se o e-mail estiver cadastrado, você receberá um link para redefinir sua senha. Abra o link neste mesmo computador, com a Fênix ligada.');
   }catch(error){setAuthNotice('Erro ao solicitar recuperação: '+(error.message||'erro desconhecido'));}
   finally{setAuthBusy(false)}
 }
 async function updatePassword(e){
   e.preventDefault();setAuthNotice('');
   const fd=new FormData(e.currentTarget);
   const password=String(fd.get('newPassword')||'');
   const confirm=String(fd.get('confirmPassword')||'');
   if(password.length<8){setAuthNotice('Use uma senha com pelo menos 8 caracteres.');return}
   if(password!==confirm){setAuthNotice('As duas senhas não são iguais.');return}
   setAuthBusy(true);
   try{
     const {error}=await supabase.auth.updateUser({password});
     if(error)throw error;
     const {error:signoutError}=await supabase.auth.signOut();
     setRecoveringPassword(false);
     setShowForgotPassword(false);
     setSession(null);
     setAuthNotice(signoutError?'Senha atualizada! Faça login novamente.':'Senha redefinida com sucesso! Entre com sua nova senha.');
   }catch(error){setAuthNotice('Falha ao alterar a senha: '+(error.message||'Verifique se o link ainda é válido.'));}
   finally{setAuthBusy(false)}
 }
 async function logout(){await supabase?.auth.signOut();setSession(null);setProfile(null)}
 const filtered=useMemo(()=>vehicles.filter(v=>(v.plate+' '+v.model+' '+(v.kind||'')).toLowerCase().includes(search.toLowerCase())&&(statusFilter==='Todos'||v.status===statusFilter)),[vehicles,search,statusFilter]);
 const active=vehicles.filter(v=>v.status==='Em operação').length; const needs=vehicles.filter(v=>v.status==='Manutenção próxima'||v.status==='Em manutenção').length;

 const monthKey = (d)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
 const monthNow = monthKey(new Date());
 const fuelingsThisMonth = fuelings.filter(f=>monthKey(new Date(fuelingTime(f)))===monthNow);
 const costThisMonth = fuelingsThisMonth.reduce((sum,f)=>sum+Number(f.total_amount||0),0);
 const monthlySummary = Array.from({length:6},(_,i)=>{
   const date=new Date(new Date().getFullYear(),new Date().getMonth()-5+i,1);
   const key=monthKey(date);
   return {key, label:date.toLocaleDateString('pt-BR',{month:'short'}).replace('.',''),
     cost:fuelings.filter(f=>monthKey(new Date(fuelingTime(f)))===key).reduce((a,f)=>a+Number(f.total_amount||0),0)};
 });
 // Calcular os intervalos antes de qualquer gráfico que dependa deles.
 const fleetFuelIntervals=useMemo(()=>calculateFleetFuelIntervals(fuelings,vehicles),[fuelings,vehicles]);
 const dashboardMonthlyConsumption=useMemo(()=>{
   const byMonth=new Map();
   for(const cycle of fleetFuelIntervals){
     if(cycle.excluded||cycle.fuelType==='GNV')continue;
     const month=monthKey(new Date(cycle.date));
     const aggregate=byMonth.get(month)||{distance:0,liters:0};
     aggregate.distance+=cycle.distance;
     aggregate.liters+=cycle.liters;
     byMonth.set(month,aggregate);
   }
   return monthlySummary.map(m=>{
     const totals=byMonth.get(m.key);
     return {key:m.key,label:m.label,average:totals?.liters>0?totals.distance/totals.liters:null};
   });
 },[fleetFuelIntervals,monthlySummary.map(m=>m.key).join('|')]);
 const validMonthlyConsumption=dashboardMonthlyConsumption.map((m,i)=>({...m,index:i})).filter(m=>m.average!==null);
 const chartTop=Math.max(1,...validMonthlyConsumption.map(m=>m.average));
 const consumptionPoints=validMonthlyConsumption.map(m=>`${28+m.index*108},${182-148*(m.average/chartTop)}`).join(' ');
 const latestMonthlyAverage=validMonthlyConsumption.length?validMonthlyConsumption[validMonthlyConsumption.length-1].average:null;
 const mostRecentConsumptionMonth=validMonthlyConsumption.length?validMonthlyConsumption[validMonthlyConsumption.length-1].label:null;
 const monthlyMax=Math.max(1,...monthlySummary.map(m=>m.cost));
 const dashboardPoints=monthlySummary.map((m,i)=>`${28+i*108},${182-148*(m.cost/monthlyMax)}`).join(' ');
 const palette=['#ff6600','#ffa344','#f1b56b','#657181','#95a0ab','#bdc4cb'];
 const fuelBreakdown = [...new Set(fuelingsThisMonth.map(f=>f.fuel_type))].map((name,i)=>({
   name,count:fuelingsThisMonth.filter(f=>f.fuel_type===name).length,color:palette[i%palette.length]
 })).sort((a,b)=>b.count-a.count);
 const totalFuelEntries=fuelingsThisMonth.length;
 let colorProgress=0;
 const fuelGradient=totalFuelEntries?`conic-gradient(${fuelBreakdown.map(entry=>{
   const start=colorProgress; colorProgress+=entry.count/totalFuelEntries*100;
   return `${entry.color} ${start}% ${colorProgress}%`;
 }).join(',')})`:'conic-gradient(#8c939e 0% 100%)';
 // Todas as telas administrativas usam os MESMOS ciclos e regras de exclusão.

 const historyAverageByFueling=useMemo(()=>{
  const result=new Map();
  for(const cycle of fleetFuelIntervals){
   const vehicle=vehicles.find(v=>v.id===cycle.vehicleId);
   const stored=alertSettings.find(item=>item.vehicle_id===cycle.vehicleId);
   const defaults=alertDefaults(vehicle?.plate);
   result.set(String(cycle.id),{
    average:cycle.average,unit:cycle.unit,
    min:Number(stored?.min_km_l??defaults.min),
    max:Number(stored?.max_km_l??defaults.max),
    estimated:cycle.estimated,excluded:cycle.excluded
   });
  }
  return result;
 },[fleetFuelIntervals,vehicles,alertSettings]);
 const recentEfficiency=historyAverageByFueling;

  useEffect(()=>{
    if(!supabase||!session||(!isFuelingAdmin&&!isManager)){setFuelingDriverOptions([]);return;}
    let disposed=false;
    supabase.from('profiles').select('id,full_name,active,role').eq('role','driver').order('full_name')
      .then(({data,error})=>{
        if(disposed)return;
        if(error){console.warn('Motoristas indisponíveis:',error.message);return;}
        setFuelingDriverOptions(data||[]);
      });
    return()=>{disposed=true};
  },[session?.user?.id,isFuelingAdmin,isManager]);
  const abbreviatedDriverName=(name)=>{
    const full=String(name||'').trim().replace(/\s+/g,' ');
    if(!full)return 'Não identificado';
    const parts=full.split(' ');
    if(parts.length<=2)return full;
    const normalized=full.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
    if(normalized.includes('ERICK')&&normalized.includes('CANANEA'))return parts[0]+' Cananea';
    if(normalized.includes('GABRIEL')&&normalized.includes('MARTINS'))return parts[0]+' Martins';
    if(normalized.includes('ATILA')&&normalized.includes('LIMA'))return parts[0]+' Lima';
    const particles=new Set(['DA','DE','DO','DAS','DOS','E']);
    const surname=[...parts].reverse().find(word=>!particles.has(word.toUpperCase())&&word!==parts[0])||parts[parts.length-1];
    return parts[0]+' '+surname;
  };
  const driverNameById=(id)=>id
    ?abbreviatedDriverName(fuelingDriverOptions.find(p=>p.id===id)?.full_name||'Motorista não localizado')
    :'Não identificado';
  const assignDriverToFuelings=async(ids,driverId)=>{
    if(!isFuelingAdmin||!supabase||!session?.user||!ids?.length)return;
    if(ids.length>200){notify('Selecione até 200 registros por vez.');return;}
    setAssigningFuelingDriver(true);
    try{
      const {data,error}=await supabase.rpc('fenix_assign_fueling_driver',{
        p_fueling_ids:ids,p_driver_id:driverId||null
      });
      if(error)throw error;
      setFuelings(old=>old.map(f=>ids.includes(String(f.id))
        ?{...f,driver_id:driverId||null}:f));
      setSelectedFuelingForDriver(new Set());
      setBulkFuelingDriver('');
      notify(data===0?'Os registros já estavam atribuídos a esse motorista.':
        data+' abastecimento(s) atribuído(s). Alteração registrada na auditoria.');
      await loadFuelings();
    }catch(error){notify('Não foi possível atribuir o motorista: '+(error?.message||'erro desconhecido'))}
    finally{setAssigningFuelingDriver(false)}
  };
 const money=(n)=>Number(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  const themeToggle=<button type="button" className="fenix-theme-toggle" onClick={()=>setTheme(current=>current==='light'?'dark':'light')} title={theme==='light'?'Ativar tema escuro':'Ativar tema claro'} aria-label={theme==='light'?'Ativar tema escuro':'Ativar tema claro'}>
   {theme==='light'?<Moon size={18}/>:<Sun size={18}/>} <span>{theme==='light'?'Modo escuro':'Modo claro'}</span>
 </button>;
 useEffect(()=>{if(isDriver&&page!=='Abastecimentos')setPage('Abastecimentos')},[isDriver,page]);
 if(!authReady)return <div className="loading">Carregando Fênix Gestão…</div>;
 if(onlineMode&&session&&profile?.active===false)return <main className="auth-screen"><section className="auth-card"><h2>Conta desativada</h2><p>Consulte o administrador.</p><button className="primary" onClick={logout}>Sair</button></section></main>;
 if(onlineMode&&session&&!profile)return <div className="loading">Verificando autorização da conta…</div>;
 if(onlineMode&&recoveringPassword)return <main className="auth-screen fenix-auth-screen"><BrandHero/><section className="auth-card fenix-auth-card"><div className="fenix-login-theme">{themeToggle}</div>
   <div className="fenix-login-brand"><span className="fenix-logo-pair fenix-login-logo"><img className="fenix-logo-light" src={`${import.meta.env.BASE_URL}fenix-logo-claro.png`} alt="Fênix Auto Socorro"/><img className="fenix-logo-dark" src={`${import.meta.env.BASE_URL}fenix-logo-escuro.png`} alt="Fênix Auto Socorro"/></span></div><p className="eyebrow">SISTEMA DE GESTÃO DE FROTA</p>
   <h1>Redefinir senha</h1>
   <p className="muted">Digite uma nova senha para sua conta.</p>
   <form onSubmit={updatePassword} className="stack">
     <label>Nova senha<input name="newPassword" type="password" autoComplete="new-password" minLength={8} required placeholder="Mínimo de 8 caracteres"/></label>
     <label>Confirmar nova senha<input name="confirmPassword" type="password" autoComplete="new-password" minLength={8} required placeholder="Repita a nova senha"/></label>
     <button className="primary" disabled={authBusy}>{authBusy?'Atualizando…':'Salvar nova senha'}</button>
   </form>
   {authNotice&&<p role="alert" style={{color:'#b91c1c',fontSize:14,marginTop:12}}>{authNotice}</p>}
 </section></main>;
 if(onlineMode&&!session)return <main className="auth-screen fenix-auth-screen"><BrandHero/><section className="auth-card fenix-auth-card"><div className="fenix-login-theme">{themeToggle}</div>
   <div className="fenix-login-brand"><span className="fenix-logo-pair fenix-login-logo"><img className="fenix-logo-light" src={`${import.meta.env.BASE_URL}fenix-logo-claro.png`} alt="Fênix Auto Socorro"/><img className="fenix-logo-dark" src={`${import.meta.env.BASE_URL}fenix-logo-escuro.png`} alt="Fênix Auto Socorro"/></span></div><p className="eyebrow">SISTEMA DE GESTÃO DE FROTA</p><h1>Sistema de Gestão de Frota</h1>
   {showForgotPassword ? <>
     <p className="muted">Recuperação de senha: informe seu e-mail cadastrado.</p>
     <form onSubmit={requestPasswordReset} className="stack">
       <label>E-mail<input name="email" type="email" required autoComplete="email" placeholder="voce@empresa.com"/></label>
       <button className="primary" disabled={authBusy}>{authBusy?'Enviando…':'Enviar link de recuperação'}</button>
       <button className="secondary" type="button" onClick={()=>{setShowForgotPassword(false);setAuthNotice('')}}>Voltar ao login</button>
     </form>
   </> : <>
     <p className="muted">Entre com seu usuário para acessar o sistema online.</p>
     <form onSubmit={login} className="stack">
       <label>E-mail<input name="email" type="email" autoComplete="email" required placeholder="voce@empresa.com"/></label>
       <label>Senha<input name="password" type="password" autoComplete="current-password" required placeholder="Sua senha"/></label>
       <button className="primary" disabled={authBusy}>{authBusy?'Entrando…':'Entrar'}</button>
       <button className="secondary" type="button" onClick={()=>{setShowForgotPassword(true);setAuthNotice('')}}>Esqueci minha senha</button>
     </form>
   </>}
   {authNotice&&<p role="alert" style={{color:'#b91c1c',fontSize:14,marginTop:12}}>{authNotice}</p>}
   <p className="tiny">A autenticação depende do projeto Supabase e dos usuários cadastrados pelo administrador.</p>
 </section></main>;
 if(isDriver)return <DriverWorkspace client={supabase} session={session} profile={profile} onLogout={logout} theme={theme} onToggleTheme={()=>setTheme(current=>current==='light'?'dark':'light')}/>;
 return <div className="app-shell fenix-premium-shell">
  <aside className={`sidebar ${mobileNav?'show':''}`}><div className="brand fenix-brand"><span className="fenix-logo-pair fenix-sidebar-logo"><img className="fenix-logo-light" src={`${import.meta.env.BASE_URL}fenix-logo-claro.png`} alt="Fênix Auto Socorro"/><img className="fenix-logo-dark" src={`${import.meta.env.BASE_URL}fenix-logo-escuro.png`} alt="Fênix Auto Socorro"/></span><button className="icon-btn close-nav" onClick={()=>setMobileNav(false)}><X/></button></div><div className="workspace-label">GESTÃO OPERACIONAL</div><nav>{nav.filter(([name])=>!isDriver||name==='Abastecimentos').map(([name,Icon])=><button key={name} className={`nav-item ${page===name?'selected':''}`} onClick={()=>{setPage(name);setMobileNav(false)}}><Icon size={18}/><span>{name}</span>{name==='Alertas'&&alertReadsReady&&unreadAlertCount>0&&
  <em title="Alertas não lidos">{unreadAlertCount>99?'99+':unreadAlertCount}</em>}</button>)}</nav><div className="sidebar-bottom"><div className="security-note"><ShieldCheck size={18}/><div><b>Acesso por perfil</b><span>Permissões da equipe</span></div></div>{onlineMode&&<button className="nav-item" onClick={logout}><LogOut size={18}/>Sair da conta</button>}<span className="version">Fênix Gestão · versão inicial</span></div></aside>
 <main className="main"><header className="topbar fenix-topbar">
  <button className="icon-btn mobile-menu" onClick={()=>setMobileNav(true)} aria-label="Abrir menu"><Menu/></button>
  <div className="fenix-topbar-title"><span className="fenix-topbar-overline">FÊNIX AUTO SOCORRO</span><b>{page==='Painel'?'Painel de Controle':page}</b></div>
  <div className="top-actions">
    {themeToggle}
    <span className={`fenix-live-status ${onlineMode?'online':'local'}`} title={onlineMode?'Supabase configurado':'Modo local'}><Cloud size={16}/><span>{onlineMode?'Online':'Local'}</span></span>
    <div className="fenix-user-chip"><span className="avatar">{profile?.full_name?.[0]||session?.user?.email?.[0]?.toUpperCase()||'F'}</span><span className="fenix-user-text"><b>{profile?.full_name||session?.user?.email?.split('@')[0]||'Usuário'}</b><small>{profile?.role==='admin'?'Administrador':profile?.role==='manager'?'Gestor de Pátio':profile?.role==='driver'?'Motorista':'Minha conta'}</small></span></div>
  </div>
 </header>
 <div className="fenix-live-notifications-bar">
   <div className="fenix-live-notifications-status">
     <span className={'fenix-live-presence '+(liveSyncStatus==='live'?'active':'fallback')}/>
     <strong>{liveSyncStatus==='live'?'Monitoramento ao vivo':'Monitoramento automático'}</strong>
     <small>{liveSyncStatus==='live'
       ?'Abastecimentos e status atualizados sem recarregar a página.'
       :'Verificação periódica ativa; conexão em tempo real indisponível ou reconectando.'}</small>
   </div>
   <button className={'fenix-live-toggle '+(liveSoundEnabled?'enabled':'')}
     type="button" onClick={toggleLiveSound} aria-pressed={liveSoundEnabled}>
     <Bell size={17}/>{liveSoundEnabled?'Som e avisos ativados':'Ativar som e notificações'}
   </button>
 </div>
 {liveAlertNotice&&<div className="fenix-live-alert-banner" role="alert">
   <AlertTriangle size={21}/>
   <div><b>Novo alerta recebido!</b><span>{liveAlertNotice.text}</span></div>
   <button type="button" className="secondary" onClick={()=>{
     setLiveAlertNotice(null);setAlertCategory('abastecimentos');setPage('Alertas');
   }}>Ver alerta</button>
   <button type="button" className="icon-btn" aria-label="Fechar aviso" onClick={()=>setLiveAlertNotice(null)}><X size={17}/></button>
 </div>}
 {page==='Painel'&&<section className="content fenix-dashboard">
  <div className="fenix-dashboard-intro">
    <div><p className="fenix-overline">GESTÃO DA FROTA</p><h1>Painel de Controle</h1><p>Acompanhe os veículos, abastecimentos e despesas da Fênix.</p></div>
  </div>
  <div className="fenix-kpi-grid">
    <article className="fenix-kpi fenix-kpi-charcoal"><div className="fenix-kpi-head"><Truck size={28}/><span>Veículos</span></div><strong>{vehicles.length}</strong><small>Cadastrados</small></article>
    <article className="fenix-kpi fenix-kpi-orange"><div className="fenix-kpi-head"><Fuel size={28}/><span>Abastecimentos</span></div><strong>{fuelingsThisMonth.length}</strong><small>Este mês</small></article>
    <article className="fenix-kpi fenix-kpi-charcoal"><div className="fenix-kpi-head"><Wrench size={28}/><span>Veículos em atenção</span></div><strong>{needs}</strong><small>Manutenção próxima / em andamento</small></article>
    <article className="fenix-kpi fenix-kpi-orange"><div className="fenix-kpi-head"><FileText size={28}/><span>Custo mensal</span></div><strong className="fenix-kpi-money">{money(costThisMonth)}</strong><small>Abastecimentos deste mês</small></article>
  </div>

  <div className="fenix-alert-dashboard-note">
    <Bell size={19}/>
    <div><b>{alertReadsReady
      ?unreadFuelAlertCount+' alerta(s) de abastecimento não lido(s) · '+unreadMaintenanceAlertCount+' de manutenção não lido(s)'
      :'Carregando alertas e marcações de leitura…'}</b>
      <small>{alertEvents.length} ocorrência(s) de abastecimento · {maintenanceAttention.length} de manutenção no total. Lido não significa resolvido.</small></div>
    <button type="button" className="secondary" onClick={()=>setPage('Alertas')}>Ver alertas</button>
  </div>
  <div className="fenix-analytics-grid">
    <article className="fenix-dash-panel fenix-line-panel">
      <div className="fenix-panel-title"><div><h2>Consumo da Frota</h2><p>Médias calculadas com os ciclos válidos · somente decisões administrativas desconsideram intervalos</p></div>
        <span className="fenix-panel-pill"><small>Média disponível</small><b>{latestMonthlyAverage===null?'—':`${latestMonthlyAverage.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})} km/L`}</b></span>
      </div>
      {validMonthlyConsumption.length ? <div className="fenix-chart-container">
        <div className="fenix-y-axis"><span>{chartTop.toLocaleString('pt-BR',{maximumFractionDigits:1})}</span><span>{(chartTop/2).toLocaleString('pt-BR',{maximumFractionDigits:1})}</span><span>0</span></div>
        <svg className="fenix-chart-svg" viewBox="0 0 600 210" preserveAspectRatio="none" role="img" aria-label="Estimativa mensal de consumo em quilômetros por litro, com tanque cheio não confirmado nos lançamentos históricos">
          <defs><linearGradient id="fenix-area-gradient" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#ff6b00" stopOpacity="0.25"/><stop offset="100%" stopColor="#ff6b00" stopOpacity="0.015"/></linearGradient></defs>
          <line x1="24" x2="572" y1="34" y2="34" className="fenix-grid-line"/>
          <line x1="24" x2="572" y1="108" y2="108" className="fenix-grid-line"/>
          <line x1="24" x2="572" y1="182" y2="182" className="fenix-grid-line"/>
          {validMonthlyConsumption.length>1&&<polygon points={`${consumptionPoints} ${28+validMonthlyConsumption[validMonthlyConsumption.length-1].index*108},182 ${28+validMonthlyConsumption[0].index*108},182`} className="fenix-chart-area"/>}
          {validMonthlyConsumption.length>1&&<polyline points={consumptionPoints} className="fenix-chart-line"/>}
          {validMonthlyConsumption.map(m=><circle key={m.key} cx={28+m.index*108} cy={182-148*(m.average/chartTop)} r="5" className="fenix-chart-point"><title>{m.label}: {m.average.toLocaleString('pt-BR',{maximumFractionDigits:2})} km/L</title></circle>)}
        </svg>
        <div className="fenix-x-axis">{dashboardMonthlyConsumption.map(m=><span key={m.key}>{m.label}</span>)}</div>
        <p className="fenix-chart-caption">{mostRecentConsumptionMonth?`Última média disponível: ${mostRecentConsumptionMonth}`:'Sem médias disponíveis'}</p>
      </div>:<p className="fenix-chart-empty">Ainda não há ciclos completos de abastecimento para calcular médias.</p>}
    </article>
    <article className="fenix-dash-panel fenix-donut-panel">
      <div className="fenix-panel-title"><div><h2>Combustíveis (este mês)</h2><p>Distribuição dos abastecimentos registrados</p></div></div>
      {totalFuelEntries ? <div className="fenix-donut-grid">
         <div className="fenix-donut" style={{background:fuelGradient}}><div className="fenix-donut-hole"><b>{totalFuelEntries}</b><small>registros</small></div></div>
         <div className="fenix-donut-legend">{fuelBreakdown.map(f=><div key={f.name}><span className="fenix-legend-dot" style={{background:f.color}}/><span>{f.name}</span><b>{Math.round(f.count/totalFuelEntries*100)}%</b></div>)}</div>
       </div>:<p className="fenix-chart-empty">Sem abastecimentos neste mês.</p>}
    </article>
  </div>
  <article className="fenix-dash-panel fenix-recent-panel">
    <div className="fenix-panel-title"><div><h2>Últimos abastecimentos</h2><p>Histórico recente da operação</p></div><button type="button" className="fenix-see-all" onClick={()=>setPage('Abastecimentos')}>Ver todos</button></div>
    {fuelings.length===0?<p className="fenix-chart-empty">Nenhum abastecimento registrado ainda.</p>:
      <div className="table-wrap"><table><thead><tr><th>DATA</th><th>VEÍCULO</th><th>COMBUSTÍVEL</th><th>QUANTIDADE</th><th>VALOR</th><th>MÉDIA</th></tr></thead>
      <tbody>{fuelings.slice(0,5).map(f=><tr key={f.id}>
        <td>{new Date(fuelingTime(f)).toLocaleDateString('pt-BR')}</td>
        <td>{f.vehicles?.plate||vehicles.find(v=>v.id===f.vehicle_id)?.plate||'—'}</td>
        <td>{f.fuel_type}</td>
        <td>{Number(f.liters||0).toLocaleString('pt-BR',{maximumFractionDigits:3})} {f.fuel_type==='GNV'?'m³':'L'}</td>
        <td>{money(f.total_amount)}</td>
        <td><FuelingAverageBadge record={f} metric={recentEfficiency.get(String(f.id))}/></td>
      </tr>)}</tbody></table></div>}
  </article>
 </section>}
 {page==='Veículos'&&<section className="content"><div className="page-heading"><div><p className="eyebrow">CADASTRO DA FROTA</p><h1>Veículos</h1><p className="muted">Cadastre e consulte a frota. O KM atual é preenchido automaticamente pelo último abastecimento.</p></div>{isFuelingAdmin&&<button className="primary" onClick={openNew}><Plus size={17}/> Novo veículo</button>}</div><div className="panel"><div className="filters"><div className="search-box"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar por placa, modelo ou tipo…"/></div><select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option>Todos</option><option>Em operação</option><option>Manutenção próxima</option><option>Em manutenção</option><option>Inativo</option></select><span className="result-count">{filtered.length} veículo(s)</span></div><VehicleTable vehicles={filtered} currentKmByVehicle={currentKmByVehicle} onEdit={isFuelingAdmin?openEdit:null} onDelete={isFuelingAdmin?deleteVehicle:null}/>{filtered.length===0&&<div className="empty">Nenhum veículo corresponde à busca.</div>}</div></section>}
 {page==='Equipe'&&<TeamPanel client={supabase} admin={isFuelingAdmin} manager={isManager} vehicles={vehicles} notify={notify}/>} 
 {page==='Abastecimentos'&&<section className="content">
   <div className="page-heading fenix-fuelings-heading">
     <div><p className="eyebrow">CONTROLE DE COMBUSTÍVEL</p><h1>Abastecimentos</h1>
       <p className="muted">Consulte o histórico da frota ou abra o formulário para registrar um novo abastecimento.</p>
     </div>
     {onlineMode&&session&&<button type="button" className={showFuelingForm?'secondary':'primary'}
       disabled={busy||vehicles.length===0} aria-expanded={showFuelingForm}
       aria-controls="fenix-new-fueling-form"
       onClick={()=>setShowFuelingForm(open=>!open)}>
       {showFuelingForm?<X size={17}/>:<Plus size={17}/>}
       {showFuelingForm?'Fechar formulário':'Novo abastecimento'}
     </button>}
   </div>
    {!onlineMode||!session ? <div className="notice"><div className="notice-icon"><AlertTriangle size={19}/></div><div><b>É necessário estar conectado ao banco online</b><p>Entre na conta e confirme a conexão com o Supabase para registrar abastecimentos compartilhados.</p></div></div> : <>
    {vehicles.length===0?<div className="panel"><p>Cadastre primeiro um veículo para registrar abastecimentos.</p></div>:showFuelingForm&&<div className="panel fenix-new-fueling-panel" id="fenix-new-fueling-form"><div className="panel-heading"><div><h2>Novo abastecimento</h2><p>Preencha os dados conforme o comprovante.</p></div></div>
    <form className="vehicle-form" onSubmit={saveFueling}>
      <label className="full fenix-tank-full-toggle">
        <span className="fenix-tank-full-copy">
          <b>Tanque cheio</b>
          <small>Marque somente se o motorista completou o tanque. Desmarcado = abastecimento parcial.</small>
        </span>
        <span className={'fenix-tank-full-state '+(fuelingForm.tank_fill_status==='full'?'is-full':'')}>
          {fuelingForm.tank_fill_status==='full'?'Cheio':'Parcial'}
        </span>
        <input type="checkbox" role="switch" aria-label="Tanque cheio"
          checked={fuelingForm.tank_fill_status==='full'}
          onChange={e=>setFuelingForm(previous=>({
            ...previous,tank_fill_status:e.target.checked?'full':'partial',full_tank:e.target.checked
          }))}/>
      </label>
      {isFuelingAdmin&&<label>Motorista responsável<select value={fuelingForm.driver_id||''} onChange={e=>setFuelingForm(previous=>({...previous,driver_id:e.target.value}))}>
        <option value="">Não identificado (atribuir posteriormente)</option>
        {fuelingDriverOptions.filter(p=>p.active).map(p=><option key={p.id} value={p.id}>{p.full_name}</option>)}
       </select><small>Identifique quem abasteceu, mesmo que o registro seja criado pelo administrador.</small></label>}
      <label>Veículo *<select required value={fuelingForm.vehicle_id} onChange={e=>setFuelingForm({...fuelingForm,vehicle_id:e.target.value})}><option value="">Selecione um veículo</option>{vehicles.map(v=><option key={v.id} value={v.id}>{v.plate} — {v.model}</option>)}</select></label>
      <label>Quilometragem (km) *<input type="number" min="0" step="1" required value={fuelingForm.odometer} onChange={e=>setFuelingForm({...fuelingForm,odometer:e.target.value})} placeholder="Ex.: 85420"/></label>
      <label>Combustível *<select required value={fuelingForm.fuel_type} onChange={e=>setFuelingForm({...fuelingForm,fuel_type:e.target.value})}><option>Diesel S500</option><option>Diesel S10</option><option>Arla-32</option><option>Gasolina</option><option>Etanol</option><option>GNV</option></select></label>
      <label>{fuelingForm.fuel_type==='GNV' ? 'Quantidade (m³) *' : 'Quantidade (litros) *'}<input type="number" min="0.001" step="0.001" required value={fuelingForm.liters} onChange={e=>changeFuelQuantity(e.target.value)} placeholder={fuelingForm.fuel_type==='GNV'?'Ex.: 15,5 m³':'Ex.: 80,5 litros'}/></label>
      <label>{fuelingForm.fuel_type==='GNV'?'Preço por m³ (R$) *':'Preço por litro (R$) *'}<input type="number" min="0.0001" step="0.0001" required value={fuelingForm.unit_price} onChange={e=>changeUnitPrice(e.target.value)} placeholder="Ex.: 5,8990"/></label>
      <label>Valor total (R$) *<input type="number" min="0" step="0.01" required value={fuelingForm.total_amount} onChange={e=>setFuelingForm({...fuelingForm,total_amount:e.target.value})} placeholder="Calculado automaticamente"/><small>Calculado pela quantidade × preço unitário. Você pode corrigir o total conforme o comprovante.</small></label>
      <label>Data e hora do abastecimento *<input type="datetime-local" required value={fuelingForm.fueling_at} onChange={e=>setFuelingForm({...fuelingForm,fueling_at:e.target.value})}/><small>Preenchida ao abrir o cadastro; pode ser ajustada se necessário.</small></label>
      <label>Posto de combustível<input value={fuelingForm.station} onChange={e=>setFuelingForm({...fuelingForm,station:e.target.value})} placeholder="Nome do posto"/></label>
      <label>Comprovante do abastecimento *<input ref={receiptPhotoInput} type="file" accept="image/*" capture="environment" required onChange={e=>setReceiptPhoto(e.target.files?.[0]||null)}/><small>Foto obrigatória · câmera ou galeria · máximo 5 MB</small>{receiptPhoto&&<small>Selecionado: {receiptPhoto.name}</small>}</label>
      <label>Foto do hodômetro *<input ref={odometerPhotoInput} type="file" accept="image/*" capture="environment" required onChange={e=>setOdometerPhoto(e.target.files?.[0]||null)}/><small>Foto obrigatória · câmera ou galeria · máximo 5 MB</small>{odometerPhoto&&<small>Selecionado: {odometerPhoto.name}</small>}</label>
      <label className="full">Observações<textarea rows="2" value={fuelingForm.notes} onChange={e=>setFuelingForm({...fuelingForm,notes:e.target.value})} placeholder="Opcional"/></label>
      <div className="form-actions">
         <button type="button" className="secondary" disabled={busy} onClick={()=>setShowFuelingForm(false)}>Fechar formulário</button>
         <button className="primary" disabled={busy}>{busy?'Salvando…':'Salvar abastecimento'}</button>
       </div>
    </form></div>}
    <section className="panel fenix-fuelings-overview" aria-label="Resumo e filtros dos abastecimentos">
      <div className="panel-heading fenix-fuelings-section-heading">
        <div><p className="eyebrow">VISÃO GERAL</p><h2>Resumo dos abastecimentos</h2>
          <p>Por padrão, você vê o mês atual. Mude o período, escolha um mês específico ou informe as datas para analisar toda a frota.</p></div>
        <button type="button" className="secondary" onClick={loadFuelings}>
          <FileText size={16}/> Atualizar dados
        </button>
      </div>
      <div className="filters fenix-fuelings-filters">
        {isFuelingAdmin&&<label>Motorista
          <select value={historyDriverFilter} onChange={e=>setHistoryDriverFilter(e.target.value)}>
            <option value="Todos">Todos os motoristas</option>
            <option value="NaoIdentificado">Não identificado</option>
            {fuelingDriverOptions.map(person=><option key={person.id} value={person.id}>
              {person.full_name||'Motorista'}{person.active?'':' (inativo)'}
            </option>)}
          </select>
        </label>}
        <label>Veículo
          <select value={historyVehicleFilter} onChange={e=>setHistoryVehicleFilter(e.target.value)}>
            <option value="Todos">Todos os veículos</option>
            {vehicles.map(v=><option key={v.id} value={v.id}>{v.plate} — {v.model}</option>)}
          </select>
        </label>
        <label>Combustível
          <select value={historyFuelFilter} onChange={e=>setHistoryFuelFilter(e.target.value)}>
            <option value="Todos">Todos os combustíveis</option>
            {historyFuelTypes.map(type=><option key={type} value={type}>{type}</option>)}
          </select>
        </label>
        <label className="fenix-fuelings-period-quick">Período
          <select value={historyPeriodPreset} onChange={e=>chooseHistoryPeriod(e.target.value)}
            title="Escolha o período dos abastecimentos">
            <option value="current">Mês atual</option>
            <option value="previous">Mês anterior</option>
            <option value="three">Últimos 3 meses</option>
            <option value="year">Ano atual</option>
            <option value="all">Todo o histórico</option>
            <option value="specific">Mês escolhido</option>
            <option value="custom">Intervalo personalizado</option>
          </select>
        </label>
        <label className="fenix-fuelings-month-quick">Mês rápido
          <select value={historyMonthFilter} onChange={e=>chooseHistoryMonth(e.target.value)}
            title="Escolha um mês para preencher automaticamente a data inicial e final">
            <option value="Todos">Todos os meses</option>
            <option value="Personalizado">Intervalo personalizado</option>
            {historyMonths.map(value=><option key={value} value={value}>
              {new Date(Number(value.slice(0,4)),Number(value.slice(5,7))-1,1)
                .toLocaleDateString('pt-BR',{month:'long',year:'numeric'})
                .replace(/^./,letter=>letter.toUpperCase())}
            </option>)}
          </select>
        </label>
        <label>Data inicial
          <input type="date" value={historyStartDate}
            onChange={e=>{setHistoryStartDate(e.target.value);setHistoryMonthFilter('Personalizado');setHistoryPeriodPreset('custom');}}/>
        </label>
        <label>Data final
          <input type="date" value={historyEndDate}
            onChange={e=>{setHistoryEndDate(e.target.value);setHistoryMonthFilter('Personalizado');setHistoryPeriodPreset('custom');}}/>
        </label>
        <button type="button" className="secondary" onClick={()=>{
          setHistoryVehicleFilter('Todos');setHistoryFuelFilter('Todos');setHistoryDriverFilter('Todos');
          chooseHistoryPeriod('current');
        }}>Limpar filtros</button>
      </div>
      <div className="fenix-fuelings-kpi-grid">
        <article className="fenix-fuelings-kpi">
          <span className="fenix-fuelings-kpi-icon"><Fuel size={21}/></span>
          <small>Total gasto no período</small>
          <strong>{filteredFuelingTotal.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</strong>
          <span>Somatório dos abastecimentos filtrados</span>
        </article>
        <article className="fenix-fuelings-kpi">
          <span className="fenix-fuelings-kpi-icon"><FileText size={21}/></span>
          <small>Abastecimentos</small>
          <strong>{filteredFuelings.length.toLocaleString('pt-BR')}</strong>
          <span>Registros no período selecionado</span>
        </article>
        <article className="fenix-fuelings-kpi">
          <span className="fenix-fuelings-kpi-icon"><Truck size={21}/></span>
          <small>Veículos abastecidos</small>
          <strong>{new Set(filteredFuelings.map(f=>f.vehicle_id)).size}</strong>
          <span>Caminhões com lançamentos no período</span>
        </article>
        <article className="fenix-fuelings-kpi">
          <span className="fenix-fuelings-kpi-icon"><Fuel size={21}/></span>
          <small>Volume abastecido</small>
          <strong>{volumeSummary.liters.toLocaleString('pt-BR',{maximumFractionDigits:3})} <span className="fenix-fuelings-unit">L</span></strong>
          <span>{volumeSummary.cubicMeters>0
            ?volumeSummary.cubicMeters.toLocaleString('pt-BR',{maximumFractionDigits:3})+' m³ de GNV contabilizados separadamente'
            :'Diesel, Arla e outros líquidos registrados no filtro'}</span>
        </article>
      </div>
    </section>


    <section className="panel fenix-fuelings-consumption" aria-label="Médias de consumo por veículo">
      <div className="panel-heading fenix-fuelings-section-heading">
        <div><p className="eyebrow">DESEMPENHO DA FROTA</p><h2>Médias de consumo</h2>
          <p>{historyDriverFilter==='Todos'
            ?'Médias de consumo por veículo calculadas conforme o período e os filtros selecionados.'
            :historyDriverFilter==='NaoIdentificado'
              ?'Selecione um motorista identificado para consultar médias individuais.'
              :'Médias individuais dos motoristas, por caminhão, no período selecionado (meses completos).'}</p>
        </div>
      </div>
      {historyDriverMetricsLoading&&<p className="muted">Consultando médias do motorista…</p>}
      {historyDriverMetricsError&&<p className="muted" role="alert">{historyDriverMetricsError}</p>}
      {!historyDriverMetricsLoading&&!historyDriverMetricsError&&(consumptionGroups.length===0?
        <div className="empty">{historyDriverFilter==='NaoIdentificado'
          ?'Sem motorista atribuído, não há média individual disponível.'
          :'Ainda não há médias suficientes para este filtro.'}</div>:
        <div className="fenix-fuelings-average-grid">
          {consumptionGroups.map(group=><article className="fenix-fuelings-average-card" key={group.vehicleId}>
            <header>
              <span className="fenix-fuelings-average-truck"><Truck size={20}/></span>
              <div><strong>{group.plate}</strong><small>{group.model}</small></div>
            </header>
            <div className="fenix-fuelings-average-list">
              {group.items.map(item=><div className="fenix-fuelings-average-line" key={item.fuelType}>
                <div className="fenix-fuelings-average-name">
                  <span className={'fenix-fuelings-fuel-tag '+(item.kind==='arla'?'is-arla':'')}>{item.fuelType}</span>
                  
                </div>
                <div className="fenix-fuelings-average-value">
                  <strong>{Number(item.average).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})}</strong>
                  <span>{item.kind==='arla'?'L/100 km':item.kind==='gnv'?'km/m³':'km/L'}</span>
                </div>
              </div>)}
            </div>
          </article>)}
        </div>)}
      <p className="fenix-fuelings-method-note">
        <AlertTriangle size={16}/>
        <span>{historyDriverFilter==='Todos'
          ?<>As médias só desconsideram intervalos marcados manualmente pelo administrador. Valores fora dos limites configurados permanecem visíveis como alertas, sem exclusão automática. Litros, valores e KM permanecem no histórico.</>
          :<>As médias individuais vêm do mesmo cálculo do aplicativo do motorista. Os filtros de mês e ano consideram meses completos; intervalos personalizados podem incluir o mês inteiro.</>}</span>
      </p>
    </section>

    <details className="panel fenix-fuelings-pricing fenix-fuelings-pricing-collapsible"
      aria-label="Análise de preços por tipo de combustível">
      <summary className="fenix-fuelings-price-disclosure">
        <span className="fenix-fuelings-price-disclosure-title">
          <span className="eyebrow">PREÇOS E ECONOMIA</span>
          <strong>Análise do preço do combustível</strong>
          <small>Abra quando quiser consultar preço médio, menor e maior preço e comparar postos.</small>
        </span>
        <span className="fenix-fuelings-price-disclosure-action" aria-hidden="true">
          <Fuel size={17}/><span className="fenix-fuelings-price-open-text">Abrir análise</span>
          <span className="fenix-fuelings-price-close-text">Fechar análise</span>
        </span>
      </summary>
      <div className="fenix-fuelings-price-body">
        <div className="fenix-fuelings-price-intro">
          <p>Compare preços de <b>um combustível de cada vez</b>, respeitando o veículo e o período selecionados.</p>
          {historyFuelFilter==='Todos'&&<label className="fenix-pricing-fuel-picker">
          Combustível para comparar
          <select value={selectedPriceFuel} onChange={e=>setPriceAnalysisFuel(e.target.value)}>
            {historyFuelTypes.map(type=><option key={type} value={type}>{type}</option>)}
          </select>
        </label>}
          {historyFuelFilter!=='Todos'&&<span className="fenix-pricing-fuel-selected">
            <Fuel size={15}/> {historyFuelFilter}
          </span>}
        </div>
      <div className="fenix-fuelings-price-grid">
        <article className="fenix-fuelings-price-card is-average">
          <div className="fenix-fuelings-price-title"><span>Preço médio ponderado</span><Fuel size={20}/></div>
          <strong>{pricingSummary.weightedPrice===null?'—':formatFuelPrice(pricingSummary.weightedPrice,pricingSummary.unit)}</strong>
          <small>{pricingSummary.count} abastecimento(s) · {pricingSummary.totalLiters.toLocaleString('pt-BR',{maximumFractionDigits:3})} {pricingSummary.unit}</small>
        </article>
        <article className={'fenix-fuelings-price-card is-min'+(pricingSummary.min?' fenix-fuelings-price-clickable':'')}
          role={pricingSummary.min?'button':undefined}
          tabIndex={pricingSummary.min?0:undefined}
          aria-label={pricingSummary.min?'Ver detalhes e corrigir abastecimento com menor preço registrado':undefined}
          onClick={()=>{if(pricingSummary.min)setSelectedAlertFueling({id:String(pricingSummary.min.id),kind:'history'});}}
          onKeyDown={e=>{if(pricingSummary.min&&(e.key==='Enter'||e.key===' ')){
            e.preventDefault();setSelectedAlertFueling({id:String(pricingSummary.min.id),kind:'history'});
          }}}>
          <div className="fenix-fuelings-price-title"><span>Menor preço registrado</span><CheckCircle2 size={20}/></div>
          <strong>{pricingSummary.min?formatFuelPrice(fuelingUnitPrice(pricingSummary.min),pricingSummary.unit):'—'}</strong>
          {pricingSummary.min?<small>
            {pricingSummary.min.station?.trim()||'Posto não informado'} · {new Date(fuelingTime(pricingSummary.min)).toLocaleDateString('pt-BR')}
            <br/>{pricingSummary.min.vehicles?.plate||vehicles.find(v=>v.id===pricingSummary.min.vehicle_id)?.plate||'Veículo'}
          </small>:<small>Sem abastecimentos para comparar.</small>}
        </article>
        <article className={'fenix-fuelings-price-card is-max'+(pricingSummary.max?' fenix-fuelings-price-clickable':'')}
          role={pricingSummary.max?'button':undefined}
          tabIndex={pricingSummary.max?0:undefined}
          aria-label={pricingSummary.max?'Ver detalhes e corrigir abastecimento com maior preço registrado':undefined}
          onClick={()=>{if(pricingSummary.max)setSelectedAlertFueling({id:String(pricingSummary.max.id),kind:'history'});}}
          onKeyDown={e=>{if(pricingSummary.max&&(e.key==='Enter'||e.key===' ')){
            e.preventDefault();setSelectedAlertFueling({id:String(pricingSummary.max.id),kind:'history'});
          }}}>
          <div className="fenix-fuelings-price-title"><span>Maior preço registrado</span><AlertTriangle size={20}/></div>
          <strong>{pricingSummary.max?formatFuelPrice(fuelingUnitPrice(pricingSummary.max),pricingSummary.unit):'—'}</strong>
          {pricingSummary.max?<small>
            {pricingSummary.max.station?.trim()||'Posto não informado'} · {new Date(fuelingTime(pricingSummary.max)).toLocaleDateString('pt-BR')}
            <br/>{pricingSummary.max.vehicles?.plate||vehicles.find(v=>v.id===pricingSummary.max.vehicle_id)?.plate||'Veículo'}
          </small>:<small>Sem abastecimentos para comparar.</small>}
        </article>
      </div>
      <p className="fenix-fuelings-price-footnote">
        <CheckCircle2 size={15}/> Preço médio = soma dos valores pagos ÷ soma dos {pricingSummary.unit==='L'?'litros':'metros cúbicos'} abastecidos.
        Clique nos cartões de menor e maior preço para conferir o abastecimento específico e, se necessário, corrigi-lo.
        Diesel, Arla e GNV nunca são misturados nesta análise.
      </p>

      <details className="fenix-fuelings-extra-analysis">
        <summary><span><FileText size={18}/>
            {isSingleHistoryMonth?'Ver comparativo de postos':'Ver comparativo de postos e evolução mensal dos gastos'}
          </span>
          <span className="fenix-fuelings-disclosure-hint">Abrir análise</span>
        </summary>
        <div className="fenix-fuelings-extra-content">
          <div className="fenix-fuelings-extra-block">
            <h3>Comparativo de postos · {selectedPriceFuel||'Sem combustível'}</h3>
            <p>Preços médios ponderados de cada posto para o combustível selecionado; valores históricos, não cotações atuais.</p>
            {pricingSummary.stations.length===0?
              <div className="empty">Nenhum abastecimento com preço válido para este combustível e período.</div>:
              <div className="table-wrap fenix-fuelings-stations-wrap">
                <table className="fenix-fuelings-stations-table">
                  <thead><tr><th>Posto / origem</th><th>Abastecimentos</th><th>Volume</th><th>Total pago</th><th>Preço médio</th></tr></thead>
                  <tbody>{pricingSummary.stations.map(station=><tr key={station.key}>
                    <td><b>{station.name}</b></td>
                    <td>{station.count}</td>
                    <td>{station.liters.toLocaleString('pt-BR',{maximumFractionDigits:3})} {pricingSummary.unit}</td>
                    <td>{station.cost.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</td>
                    <td><b>{formatFuelPrice(station.weightedPrice,pricingSummary.unit)}</b></td>
                  </tr>)}</tbody>
                </table>
              </div>}
            {pricingSummary.stations.length===1&&<div className="fenix-fuelings-station-caution">
              <AlertTriangle size={17}/>
              <span>Há apenas um posto/origem nos registros filtrados (<b>{pricingSummary.stations[0].name}</b>).
              Ainda não é possível comparar preços entre postos diferentes.</span>
            </div>}
            {pricingSummary.stations.length>1&&<div className="fenix-fuelings-station-caution">
              <CheckCircle2 size={17}/>
              <span>Diferença entre as médias registradas: <b>
                {formatFuelPrice(pricingSummary.stations[pricingSummary.stations.length-1].weightedPrice-
                  pricingSummary.stations[0].weightedPrice,pricingSummary.unit)}
              </b>. Isso não é economia garantida: preços, datas, locais e condições de compra podem ser diferentes.</span>
            </div>}
          </div>
          {!isSingleHistoryMonth&&<div className="fenix-fuelings-extra-block">
            <h3>Evolução mensal dos gastos</h3>
            <p>Totais por mês, considerando os filtros de veículo e combustível selecionados acima. Datas fora do período não entram.</p>
            {monthlyFuelSpend.length===0?
              <div className="empty">Ainda não há abastecimentos para mostrar a evolução.</div>:
              <div className="fenix-fuelings-monthly-bars">
                {monthlyFuelSpend.map(month=><div className="fenix-fuelings-month-row" key={month.key}>
                  <span>{month.label}</span>
                  <div className="fenix-fuelings-month-track"><div style={{
                    width:(monthlyFuelMaximum>0?month.total/monthlyFuelMaximum*100:0)+'%'
                  }}/></div>
                  <strong>{month.total.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</strong>
                </div>)}
              </div>}
          </div>}
        </div>
      </details>
      </div>
    </details>

    <section className="panel fenix-fuelings-history" aria-label="Histórico dos abastecimentos">
      <div className="panel-heading fenix-fuelings-section-heading">
        <div><p className="eyebrow">LANÇAMENTOS</p><h2>Histórico detalhado</h2>
          <p>Veja o registro completo, as fotos e as opções de correção em <b>Detalhes</b>.</p>
        </div>
        <span className="fenix-fuelings-history-count">{filteredFuelings.length} registro(s) no período</span>
      </div>
      {filteredFuelings.length===0?
        <div className="empty">Nenhum abastecimento neste período. Escolha outro mês, altere as datas ou selecione "Todo o histórico".</div>:
        <div className="table-wrap fenix-fuelings-table-wrap" role="region"
          aria-label="Histórico de abastecimentos - role para o lado em telas pequenas" tabIndex={0}>
          <table className="fenix-fuelings-history-table">
            <thead><tr>
               <th>Data / hora</th><th>Veículo</th><th>Motorista</th><th>KM</th><th>Combustível / tanque</th>
              <th className="fenix-fuelings-number">Quantidade</th>
              <th>Média</th>
              <th className="fenix-fuelings-number">Valor total</th>
              <th>Ações</th>
            </tr></thead>
            <tbody>{pagedFuelings.map(f=><tr key={f.id}>
              <td className="fenix-fuelings-date">
                <strong>{new Date(fuelingTime(f)).toLocaleDateString('pt-BR')}</strong>
                <small>{new Date(fuelingTime(f)).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}</small>
              </td>
              <td><b>{f.vehicles?.plate||vehicles.find(v=>v.id===f.vehicle_id)?.plate||'—'}</b>
                <small>{f.vehicles?.model||vehicles.find(v=>v.id===f.vehicle_id)?.model||''}</small></td>
               <td><span title={fuelingDriverOptions.find(p=>p.id===f.driver_id)?.full_name||'Motorista não identificado'}>{driverNameById(f.driver_id)}</span></td>
              <td className="fenix-fuelings-km">{Number(f.odometer).toLocaleString('pt-BR')} km</td>
              <td><div className="fenix-fuelings-fuel-stack">
                <span className="fenix-fuelings-fuel-tag" style={{color:'inherit',background:'transparent',borderColor:'transparent'}}>{f.fuel_type}</span>
                <FuelTankGauge record={f}/>
              </div></td>
              <td className="fenix-fuelings-number">{Number(f.liters).toLocaleString('pt-BR',{maximumFractionDigits:3})} {f.fuel_type==='GNV'?'m³':'L'}</td>
              <td className="fenix-fuelings-efficiency-cell">
                <FuelingAverageBadge record={f} metric={historyAverageByFueling.get(String(f.id))}/>
              </td>
              <td className="fenix-fuelings-number fenix-fuelings-money">{Number(f.total_amount).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</td>
              <td><div className="fenix-fuelings-row-actions">
                <button type="button" className="secondary" onClick={()=>setSelectedAlertFueling({id:String(f.id),kind:'history'})}>
                  <FileText size={14}/> Detalhes
                </button>
                {isFuelingAdmin&&f.fuel_type!=='Arla-32'&&<button type="button"
                  className="secondary" disabled={fuelingAverageSavingId!==null}
                  onClick={()=>toggleFuelingAverage(f)}
                  title={f.exclude_from_adjusted_average?'Retomar média no cálculo, sem alterar valores':'Desconsiderar apenas a média em todas as consultas'}>
                  {fuelingAverageSavingId===String(f.id)?'Salvando…':f.exclude_from_adjusted_average?'Considerar média':'Desconsiderar média'}
                </button>}
                {mayEditFueling(f)&&<>
                  <button type="button" className="secondary" onClick={()=>openEditFueling(f)}
                    aria-label={`Editar abastecimento de ${f.vehicles?.plate||'veículo'}`}><Pencil size={14}/> Editar</button>
                  {isFuelingAdmin&&<button type="button" className="secondary fenix-danger-action"
                    onClick={()=>{setDeletingFueling(f);setDeletingReason('')}}
                    aria-label={`Excluir abastecimento de ${f.vehicles?.plate||'veículo'}`}><Trash2 size={14}/> Excluir</button>}
                </>}
              </div></td>
            </tr>)}</tbody>
          </table>
        </div>}
      {filteredFuelings.length>0&&<nav className="fenix-fuelings-pagination"
        aria-label="Páginas do histórico de abastecimentos">
        <span>Exibindo <b>{(visibleHistoryPage-1)*historyPageSize+1}–{Math.min(visibleHistoryPage*historyPageSize,filteredFuelings.length)}</b>
          {' '}de <b>{filteredFuelings.length}</b> abastecimentos</span>
        <div className="fenix-fuelings-pagination-controls">
          <button type="button" className="secondary" disabled={visibleHistoryPage<=1}
            onClick={()=>setHistoryPage(p=>Math.max(1,p-1))}>← Anterior</button>
          <strong aria-live="polite">Página {visibleHistoryPage} de {historyPageCount}</strong>
          <button type="button" className="secondary" disabled={visibleHistoryPage>=historyPageCount}
            onClick={()=>setHistoryPage(p=>Math.min(historyPageCount,p+1))}>Próxima →</button>
        </div>
      </nav>}

      <p className="fenix-fuelings-table-tip">
        As faixas usam os limites de consumo definidos em <b>Alertas</b> para cada veículo.
        A média por abastecimento é <b>aparente</b>: os ciclos sem dois tanques cheios confirmados
        são estimativas, e abastecimentos parciais podem distorcer o km/L.
        O símbolo do tanque mostra <b>cheio</b>, <b>parcial</b> ou <b>não informado</b>;
        os registros antigos presumidos aparecem identificados.
        No celular, deslize a tabela para o lado. Clique em <b>Detalhes</b> para conferir os dados e as fotos.
      </p>
    </section>
    </>}</section>}
 {page==='Manutenção'&&<MaintenanceWorkspace client={supabase} vehicles={vehicles} admin={isFuelingAdmin} manager={isManager} notify={notify}/>}
 {page==='Relatórios'&&<FenixReports client={supabase} vehicles={vehicles} allowed={!!profile?.active&&['admin','manager'].includes(profile?.role)}/>}
 
 {page==='Alertas'&&<section className="content fenix-alert-center">
   <div className="page-heading">
     <div><p className="eyebrow">CONTROLE PREVENTIVO</p><h1>Central de Alertas</h1>
       <p className="muted">Abastecimentos e manutenções organizados em áreas separadas para facilitar a conferência.</p>
     </div>
     <button type="button" className="secondary" onClick={()=>{loadFuelings();loadAlertSettings();loadVehicles();loadAlertReads();loadPersistentAlerts();}}>Atualizar</button>
   </div>
   {isFuelingAdmin&&<div className="fenix-whatsapp-alert-preference">
      <div><b>WhatsApp — opção de recebimento</b>
       <p>Autorize avisos pelo telefone do seu perfil. O envio automático ainda não está ativo: será necessário conectar um provedor oficial de WhatsApp Business.</p>
      </div>
      <label><input type="checkbox" checked={whatsappAlertsOptIn} disabled={whatsappAlertsSaving}
        onChange={e=>updateWhatsappAlerts(e.target.checked)}/> Desejo receber quando disponível</label>
      {whatsappAlertsError&&<small role="alert">{whatsappAlertsError}</small>}
    </div>}
   <div className="fenix-alert-tabs" aria-label="Categorias de alertas">
     <button type="button" aria-pressed={alertCategory==='abastecimentos'}
       className={alertCategory==='abastecimentos'?'selected':''}
       onClick={()=>setAlertCategory('abastecimentos')}>
       <Fuel size={20}/><span>Abastecimentos</span><strong>{alertReadsReady?unreadFuelAlertCount:'…'} novos</strong>
     </button>
     <button type="button" aria-pressed={alertCategory==='manutencoes'}
       className={alertCategory==='manutencoes'?'selected':''}
       onClick={()=>setAlertCategory('manutencoes')}>
       <Wrench size={20}/><span>Manutenções</span><strong>{alertReadsReady?unreadMaintenanceAlertCount:'…'} novos</strong>
     </button>
   </div>

   {alertReadsError&&<div className="fenix-alert-error" role="alert">
     {alertReadsError} <button type="button" className="secondary" onClick={loadAlertReads}>Tentar novamente</button>
   </div>}
   {alertCategory==='abastecimentos'&&<div className="fenix-alert-section" aria-label="Alertas de abastecimentos">
   <div className="fenix-alert-stats">
     <div className="panel"><small>Alertas pendentes</small><strong>{alertEvents.length}</strong></div>
     <div className="panel"><small>Quilometragem irregular</small><strong>{alertEvents.filter(a=>a.kind==='km').length}</strong></div>
     <div className="panel"><small>Consumo excessivo (km/L baixo)</small><strong>{alertEvents.filter(a=>a.kind==='high-consumption').length}</strong></div>
     <div className="panel"><small>Consumo anormalmente baixo (km/L alto)</small><strong>{alertEvents.filter(a=>a.kind==='unusually-low-consumption').length}</strong></div>
   </div>
   <div className="panel">
     <div className="panel-heading fenix-alert-collapsible-heading">
       <div><h2>Parâmetros de consumo por veículo</h2>
         <p>Configure o mínimo e máximo de km/L por caminhão, quando necessário.</p>
       </div>
       <button type="button" className="secondary" aria-expanded={alertConfigOpen}
         onClick={()=>setAlertConfigOpen(open=>!open)}>{alertConfigOpen?'Ocultar parâmetros':'Mostrar parâmetros'}</button>
     </div>
     {alertConfigOpen&&<>
     {alertLoadError&&<div className="fenix-alert-error" role="alert">{alertLoadError}</div>}
     <div className="fenix-alert-config-grid">
       {vehicles.map(vehicle=>{
         const stored=alertSettings.find(s=>s.vehicle_id===vehicle.id);
         const defaults=alertDefaults(vehicle.plate);
         const draft=alertDrafts[vehicle.id]||{
           min:String(stored?.min_km_l??defaults.min),
           max:String(stored?.max_km_l??defaults.max)
         };
         return <form key={vehicle.id} className="fenix-alert-config-card" onSubmit={e=>saveAlertSettings(e,vehicle)}>
           <div className="fenix-alert-config-name"><Truck size={19}/><b>{vehicle.plate}</b>
             <span>{vehicle.model}</span>
           </div>
           <div className="fenix-alert-config-inputs">
             <label>Mínimo de km/L
               <input type="number" min="0.01" max="99.99" step="0.01" required
                 disabled={!isFuelingAdmin||!!alertSavingVehicle||!!alertLoadError}
                 value={draft.min}
                 onChange={e=>setAlertDrafts(old=>({...old,[vehicle.id]:{...draft,min:e.target.value}}))}/>
               <small>Abaixo: consumo excessivo</small>
             </label>
             <label>Máximo de km/L
               <input type="number" min="0.02" max="100" step="0.01" required
                 disabled={!isFuelingAdmin||!!alertSavingVehicle||!!alertLoadError}
                 value={draft.max}
                 onChange={e=>setAlertDrafts(old=>({...old,[vehicle.id]:{...draft,max:e.target.value}}))}/>
               <small>Acima: consumo anormalmente baixo</small>
             </label>
           </div>
           <div className="fenix-alert-config-footer">
             <small>{stored?'Configuração salva na nuvem':'Sugestão inicial · ainda não salva'}</small>
             {isFuelingAdmin&&<button type="submit" className="primary" disabled={!!alertSavingVehicle||!!alertLoadError}>
               {alertSavingVehicle===vehicle.id?'Salvando…':'Salvar parâmetros'}
             </button>}
           </div>
         </form>;
       })}
     </div>
     <p className="fenix-alert-footnote">Somente administradores podem alterar os limites. Os avisos são indicativos; tanque parcial, quilometragem ou abastecimento ausente podem distorcer o km/L. <strong>Limites de alerta não excluem médias automaticamente. Apenas o administrador pode desconsiderar ou voltar a considerar o intervalo nos detalhes do abastecimento.</strong></p>
     </>}
   </div>
   <div className="panel">
     <div className="panel-heading"><div><h2>Ocorrências pendentes</h2>
       <p>Comparação entre abastecimentos consecutivos do mesmo veículo; Arla-32 não participa do cálculo de km/L.</p>
     </div></div>
     <div className="filters fenix-alert-filter">
       <label>Veículo
         <select value={alertVehicleFilter} onChange={e=>setAlertVehicleFilter(e.target.value)}>
           <option value="Todos">Todos os veículos</option>
           {vehicles.map(v=><option key={v.id} value={v.id}>{v.plate} — {v.model}</option>)}
         </select>
       </label>
       <span className="result-count">{filteredAlertEvents.length} ocorrência(s)</span>
     </div>
     {filteredAlertEvents.length===0?<div className="empty">{alertReadFilter==='todos'
 ?'Nenhuma divergência encontrada com os parâmetros atuais.'
 :'Nenhum alerta de abastecimento corresponde ao filtro de leitura selecionado.'}</div>:
       <div className="fenix-alert-list">
         {pagedAlertEvents.map((item,index)=><article key={item.id+'-'+item.kind+'-'+index}
           className={'fenix-alert-item '+(item.severity==='critical'?'fenix-alert-critical':'fenix-alert-warning')+
 (readAlertKeys.has(fuelingAlertKey(item))?' fenix-alert-read':' fenix-alert-unread')}>
           <span className="fenix-alert-status"><AlertTriangle size={18}/>
             {item.kind==='km'?'KM inconsistente':item.kind==='high-consumption'?'Consumo excessivo':'Consumo muito baixo'}
           </span>
           <span className={'fenix-alert-read-pill '+(readAlertKeys.has(fuelingAlertKey(item))?'is-read':'is-unread')}>
             {alertReadsReady?(readAlertKeys.has(fuelingAlertKey(item))?'Lido':'Não lido'):'Carregando'}
           </span>
           <div className="fenix-alert-item-body">
             <strong>{item.plate} · {item.title}</strong>
             <span className={'fenix-case-status is-'+item.status}>{'🔴 Pendente'}</span>
             <p>{item.message}</p>
             <small>{item.date.toLocaleString('pt-BR')} · {item.fuelType} ·
               {item.oldKm.toLocaleString('pt-BR')} → {item.newKm.toLocaleString('pt-BR')} km
               {item.average!==undefined&&<> · <b>{formatKmL(item.average)}</b>{Number.isFinite(item.limit)&&<> · Limite: {formatKmL(item.limit)}</>}</>}
             </small>
           </div>
           <div className="fenix-alert-actions">
             <button type="button" className="secondary fenix-alert-toggle-read"
               disabled={!alertReadsReady||alertReadBusy}
               onClick={()=>markAlertRead(fuelingAlertKey(item),!readAlertKeys.has(fuelingAlertKey(item)))}>
               <CheckCircle2 size={16}/>{readAlertKeys.has(fuelingAlertKey(item))?'Marcar como não lido':'Marcar como lido'}
             </button>
             <button type="button" className="secondary" onClick={()=>setSelectedAlertFueling({id:String(item.id),kind:item.kind})}><FileText size={15}/> Ver detalhes</button>
           </div>
         </article>)}
       </div>}
     {filteredAlertEvents.length>0&&<div className="fenix-alert-pagination">
       <small>{(alertOccurrencesPage-1)*10+1}–{Math.min(alertOccurrencesPage*10,filteredAlertEvents.length)} de {filteredAlertEvents.length} ocorrências · 10 por página</small>
       <div><button type="button" className="secondary" disabled={alertOccurrencesPage<=1}
          onClick={()=>setAlertOccurrencesPage(p=>Math.max(1,p-1))}>Anterior</button>
         <span>Página {alertOccurrencesPage} de {alertOccurrencesPages}</span>
         <button type="button" className="secondary" disabled={alertOccurrencesPage>=alertOccurrencesPages}
          onClick={()=>setAlertOccurrencesPage(p=>Math.min(alertOccurrencesPages,p+1))}>Próxima</button></div>
     </div>}
     <p className="fenix-alert-footnote">Alertas persistentes são recalculados após alterações de abastecimento ou dos limites. Uma correção que normalize o problema marca a ocorrência como resolvida automaticamente e mantém a trilha de auditoria. Marcar como lido não significa resolver.</p>
   <div className="panel fenix-alert-case-history">
     <div className="panel-heading fenix-alert-collapsible-heading">
       <div><h2>Histórico permanente de alertas</h2>
         <p>Consulte situações anteriores, correções e resoluções sem perder registros.</p>
       </div>
       <button type="button" className="secondary" aria-expanded={alertHistoryOpen}
         onClick={()=>setAlertHistoryOpen(open=>!open)}>{alertHistoryOpen?'Ocultar histórico':'Consultar histórico'}</button>
     </div>
     {alertHistoryOpen&&<>
     {persistentAlertError&&<p role="alert" className="muted">Falha ao consultar histórico: {persistentAlertError}</p>}
     <div className="fenix-case-history-filters">
       <button type="button" className={alertHistoryFilter==='ativos'?'selected':''} onClick={()=>setAlertHistoryFilter('ativos')}>Pendentes</button>
       <button type="button" className={alertHistoryFilter==='resolvidos'?'selected':''} onClick={()=>setAlertHistoryFilter('resolvidos')}>Resolvidos ({persistentAlerts.filter(c=>c.status==='resolved').length})</button>
       <button type="button" className={alertHistoryFilter==='todos'?'selected':''} onClick={()=>setAlertHistoryFilter('todos')}>Todos</button>
     </div>
     <div className="fenix-case-history-list">
       {persistentAlerts.filter(c=>(alertHistoryFilter==='todos'||(alertHistoryFilter==='resolvidos'?c.status==='resolved':c.status!=='resolved'))&&(alertVehicleFilter==='Todos'||c.vehicle_id===alertVehicleFilter)).slice(0,100).map(c=>{
         const vehicle=vehicles.find(v=>v.id===c.vehicle_id);
         const changes=persistentAlertEvents.filter(e=>e.case_id===c.id);
         const last=changes[0];
         const correction=alertFuelingAudit.find(a=>a.fueling_id===String(c.fueling_id)&&c.resolved_at&&
           Math.abs(new Date(a.changed_at).getTime()-new Date(c.resolved_at).getTime())<120000&&a.action!=='insert');
         const changedFields=correction?Object.keys(correction.new_record||{}).filter(k=>
           JSON.stringify(correction.old_record?.[k])!==JSON.stringify(correction.new_record?.[k])&&
           !['edited_at','edited_by','correction_reason'].includes(k)).map(k=>
             ({odometer:'quilometragem',liters:'litros',fuel_type:'combustível',fueling_at:'data/hora',
               tank_fill_status:'tanque',vehicle_id:'caminhão',driver_id:'motorista',deleted_at:'exclusão'}[k]||k)):[];
         return <article className="fenix-case-history-item" key={c.id}>
           <div><b>{vehicle?.plate||'Veículo'} · {c.title}</b>
             <span className={'fenix-case-status is-'+c.status}>{c.status==='resolved'?'🟢 Resolvido':'🔴 Pendente'}</span></div>
           <small>Detectado: {new Date(c.first_detected_at).toLocaleString('pt-BR')}
            {c.resolved_at&&' · Resolvido: '+new Date(c.resolved_at).toLocaleString('pt-BR')}</small>
           <p>{c.status==='resolved'?(c.resolution_reason||'Normalizado automaticamente.'):c.description}</p>
           <small>Última movimentação: {last?(({'detected':'Detectado','in_review':'Em análise','resolved':'Resolvido automaticamente','reopened':'Reaberto','status_simplified':'Retornado a pendente'})[last.action]||last.action):'Sem movimentações'}
             {last?.happened_at&&' · '+new Date(last.happened_at).toLocaleString('pt-BR')}
             {last?.actor_id&&' · Responsável: '+(alertActorNames[last.actor_id]||'Usuário do sistema')}</small>
           {correction&&<small>Correção registrada por {alertActorNames[correction.actor_id]||'Usuário do sistema'} · Campos alterados: {changedFields.join(', ')||'dados de auditoria'}</small>}
         </article>;
       })}
       {!persistentAlerts.some(c=>(alertHistoryFilter==='todos'||(alertHistoryFilter==='resolvidos'?c.status==='resolved':c.status!=='resolved'))&&(alertVehicleFilter==='Todos'||c.vehicle_id===alertVehicleFilter))&&<p className="muted">Nenhum registro para os filtros selecionados.</p>}
     </div>
     </>}
   </div>
   </div>
   </div>}
   {alertCategory==='manutencoes'&&<div className="fenix-alert-section" aria-label="Alertas de manutenções">
    <div className="fenix-alert-stats fenix-maintenance-stats">
      <div className="panel"><small>Alertas de manutenção</small><strong>{maintenanceAttention.length}</strong></div>
      <div className="panel"><small>Vencidas</small><strong>{maintenanceAttention.filter(v=>v.status==='Vencida').length}</strong></div>
      <div className="panel"><small>Próximas</small><strong>{maintenanceAttention.filter(v=>['Primeiro aviso','Segundo aviso','Manutenção próxima'].includes(v.status)).length}</strong></div>
    </div>
    <div className="panel">
      <div className="panel-heading"><div><h2>Manutenções próximas e vencidas</h2>
        <p>Apenas a última manutenção de cada item conta para os avisos. O primeiro limite atingido (km ou data) gera alerta.</p>
      </div></div>
      {filteredMaintenanceAttention.length===0?<div className="empty">Nenhum alerta de manutenção ativo.</div>:
       <div className="fenix-maintenance-alert-list">
        {filteredMaintenanceAttention.map(item=><article key={maintenanceAlertKey(item)}
          className={'fenix-maintenance-alert-item '+(readAlertKeys.has(maintenanceAlertKey(item))?'fenix-alert-read':'fenix-alert-unread')}>
          <span className={'fenix-maintenance-alert-icon '+(item.status==='Vencida'?'active':'next')}><Wrench size={20}/></span>
          <div className="fenix-maintenance-alert-info">
            <strong>{item.plate} · {item.kind==='schedule'?item.itemName+(item.side&&item.side!=='none'?' · '+(item.side==='left'?'Esquerdo':'Direito'):''):item.model}</strong>
            <span className="fenix-maintenance-alert-pill">{item.status}</span>
            <span className={'fenix-alert-read-pill '+(readAlertKeys.has(maintenanceAlertKey(item))?'is-read':'is-unread')}>
              {readAlertKeys.has(maintenanceAlertKey(item))?'Lido':'Não lido'}
            </span>
            {item.kind==='schedule'?<small>Próxima troca: {Number(item.nextDueKm).toLocaleString('pt-BR')} km
              {item.nextDueDate&&' ou '+new Date(item.nextDueDate+'T12:00:00').toLocaleDateString('pt-BR')}
              {' · Atual: '+Number(item.currentKm).toLocaleString('pt-BR')+' km'}
            </small>:<small>Status registrado manualmente no cadastro do caminhão.</small>}
            {item.notes&&<p>{item.notes}</p>}
          </div>
          <div className="fenix-alert-actions">
            <button type="button" className="secondary" disabled={!alertReadsReady||alertReadBusy}
              onClick={()=>markAlertRead(maintenanceAlertKey(item),!readAlertKeys.has(maintenanceAlertKey(item)))}>
              <CheckCircle2 size={16}/>{readAlertKeys.has(maintenanceAlertKey(item))?'Marcar como não lido':'Marcar como lido'}
            </button>
            <button type="button" className="secondary" onClick={()=>setPage('Manutenção')}>Ver manutenções</button>
          </div>
        </article>)}
       </div>}
    </div>
   </div>}
 </section>}
}
 <footer className="footer">Fênix Auto Socorro · Gestão de Frota <span>Primeira etapa: cadastro de veículos</span></footer></main>
 {mobileNav&&<button className="scrim" aria-label="Fechar menu" onClick={()=>setMobileNav(false)}/>}
 {showForm&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowForm(false)}}><section className="modal"><div className="modal-heading"><div><p className="eyebrow">FROTA</p><h2>{editing?'Editar veículo':'Cadastrar veículo'}</h2><p className="muted">Os campos com * são obrigatórios.</p></div><button className="icon-btn" onClick={()=>setShowForm(false)}><X/></button></div><form className="vehicle-form" onSubmit={saveVehicle}><label>Placa *<input autoFocus value={form.plate} onChange={e=>setForm({...form,plate:e.target.value.toUpperCase()})} placeholder="ABC1D23" maxLength={8} required/></label><label>Modelo *<input value={form.model} onChange={e=>setForm({...form,model:e.target.value})} placeholder="Ex.: Iveco Daily" required/></label><label>Tipo de veículo<select value={form.kind} onChange={e=>setForm({...form,kind:e.target.value})}><option>Guincho leve</option><option>Guincho pesado</option><option>Carro</option><option>Moto</option><option>Outros</option></select></label><fieldset className="full fenix-vehicle-fuels">
 <legend>Combustíveis permitidos *</legend>
 <p className="muted">Marque todos os combustíveis usados neste veículo. O primeiro da lista selecionada será sugerido ao motorista.</p>
 <div className="fenix-vehicle-fuel-grid">{vehicleFuelChoices.map(type=><label key={type}><input type="checkbox" checked={form.fuel_types?.includes(type)||false}
 onChange={e=>setForm(current=>{
 const selected=e.target.checked?[...(current.fuel_types||[]),type]:(current.fuel_types||[]).filter(x=>x!==type);
 return {...current,fuel_types:selected,fuel:selected.includes(current.fuel)?current.fuel:(selected[0]||current.fuel)};
 })}/>{type}</label>)}</div>
 <label>Combustível preferencial<select value={form.fuel} onChange={e=>setForm({...form,fuel:e.target.value})}>
 {(form.fuel_types||[]).map(type=><option key={type}>{type}</option>)}</select></label>
 </fieldset><label>Status<select value={form.status} onChange={e=>setForm({...form,status:e.target.value})}><option>Em operação</option><option>Manutenção próxima</option><option>Em manutenção</option><option>Inativo</option></select></label><label className="full">Observações<textarea rows="3" value={form.notes} onChange={e=>setForm({...form,notes:e.target.value})} placeholder="Informações úteis sobre o veículo (opcional)"/></label><div className="form-actions"><button type="button" className="secondary" onClick={()=>setShowForm(false)}>Cancelar</button><button disabled={busy} className="primary">{busy?'Salvando…':editing?'Salvar alterações':'Cadastrar veículo'}</button></div></form></section></div>}

 {selectedAlertFueling&&!editingFueling&&!photoPreview&&(page==='Alertas'||page==='Abastecimentos')&&<div className="modal-backdrop fenix-fueling-detail-backdrop"
   onMouseDown={e=>{if(e.target===e.currentTarget)setSelectedAlertFueling(null)}}>
   <section className="modal fenix-fueling-detail-modal" role="dialog" aria-modal="true"
     aria-label="Detalhes do abastecimento" aria-labelledby="fenix-fueling-detail-title">
     <div className="modal-heading">
       <div><p className="eyebrow">CONFERÊNCIA DE ABASTECIMENTO</p>
         <h2 id="fenix-fueling-detail-title">{detailFueling
           ?(detailFueling.vehicles?.plate||vehicles.find(v=>v.id===detailFueling.vehicle_id)?.plate||'Veículo')+' · Abastecimento'
           :'Abastecimento não encontrado'}</h2>
         <p className="muted">{selectedAlertFueling.kind==='history'?'Confira os dados completos, comprovantes e fotos deste abastecimento.':'Registro específico relacionado ao alerta selecionado.'}</p>
       </div>
       <button type="button" className="icon-btn" aria-label="Fechar detalhes"
         onClick={()=>setSelectedAlertFueling(null)}><X size={19}/></button>
     </div>
     {!detailFueling?<div className="fenix-fueling-detail-missing">
       <AlertTriangle size={22}/>
       <p>Este abastecimento não está mais disponível no histórico ativo. Ele pode ter sido excluído logicamente ou alterado por outro usuário.</p>
       <button type="button" className="secondary" onClick={()=>{loadFuelings();setSelectedAlertFueling(null)}}>Voltar aos alertas</button>
     </div>:<>
       {detailActiveAlert?<div className={'fenix-fueling-detail-alert '+(detailActiveAlert.severity==='critical'?'critical':'warning')}>
         <AlertTriangle size={21}/>
         <div><b>{detailActiveAlert.title}</b>
           <p>{detailActiveAlert.message}</p>
           <small>KM anterior: {detailActiveAlert.oldKm.toLocaleString('pt-BR')} km ·
             KM informado: {detailActiveAlert.newKm.toLocaleString('pt-BR')} km ·
             Distância: {detailActiveAlert.distance.toLocaleString('pt-BR')} km
             {detailActiveAlert.average!==undefined&&<>
               {' '}· Média aparente: <strong>{formatKmL(detailActiveAlert.average)}</strong>
               {' '}· Limite configurado: {formatKmL(detailActiveAlert.limit)}
             </>}
           </small>
         </div>
       </div>:<div className="fenix-fueling-detail-ok"><CheckCircle2 size={19}/>
         <span>Nenhuma divergência ativa foi identificada para este registro com os parâmetros atuais.</span>
       </div>}
       <div className="fenix-fueling-detail-grid">
         <div><small>Veículo</small><strong>{detailFueling.vehicles?.plate||
           vehicles.find(v=>v.id===detailFueling.vehicle_id)?.plate||'—'}</strong>
           <span>{detailFueling.vehicles?.model||
             vehicles.find(v=>v.id===detailFueling.vehicle_id)?.model||''}</span></div>
         <div><small>Data e hora</small><strong>{new Date(fuelingTime(detailFueling)).toLocaleString('pt-BR')}</strong></div>
         <div><small>Quilometragem</small><strong>{Number(detailFueling.odometer).toLocaleString('pt-BR')} km</strong></div>
         <div><small>Combustível</small><strong>{detailFueling.fuel_type||'—'}</strong></div>
         <div><small>Quantidade</small><strong>{Number(detailFueling.liters).toLocaleString('pt-BR',{maximumFractionDigits:3})} {detailFueling.fuel_type==='GNV'?'m³':'L'}</strong></div>
         <div><small>Preço unitário</small><strong>{fuelingUnitPrice(detailFueling)==null?'—':
           fuelingUnitPrice(detailFueling).toLocaleString('pt-BR',{style:'currency',currency:'BRL',minimumFractionDigits:2,maximumFractionDigits:4})}
           /{detailFueling.fuel_type==='GNV'?'m³':'L'}</strong></div>
         <div><small>Valor total</small><strong>{Number(detailFueling.total_amount).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</strong></div>
         <div><small>Posto</small><strong>{detailFueling.station||'Não informado'}</strong></div>
         <div><small>Estado do tanque</small><strong>{tankStatusLabel(detailFueling)}</strong></div>
         <div><small>Uso da média</small><strong>{detailFueling.fuel_type==='Arla-32'?'Não aplicável (ARLA)':
           detailFueling.exclude_from_adjusted_average?'Desconsiderada por decisão administrativa':'Considerada no cálculo'}</strong></div>
         <div><small>Registro efetuado</small><strong>{new Date(detailFueling.created_at).toLocaleString('pt-BR')}</strong></div>
       </div>
       {detailFueling.notes&&<div className="fenix-fueling-detail-notes">
         <small>Observações do abastecimento</small><p>{detailFueling.notes}</p>
       </div>}
       {detailFueling.edited_at&&<div className="fenix-fueling-detail-notes">
         <small>Última correção: {new Date(detailFueling.edited_at).toLocaleString('pt-BR')}</small>
         <p>{detailFueling.correction_reason||'Correção registrada na auditoria.'}</p>
       </div>}
       <div className="fenix-fueling-detail-photos">
         <div><h3>Fotos do abastecimento</h3>
           <small>Imagens privadas, abertas com acesso temporário e seguro.</small></div>
         <div className="fenix-fueling-detail-photo-buttons">
           <button type="button" className="secondary" disabled={photoLoading||!detailFueling.receipt_photo_path}
             onClick={()=>openFuelingPhoto(detailFueling.receipt_photo_path,'Comprovante · '+(detailFueling.vehicles?.plate||''))}>
             <FileText size={17}/> Ver comprovante
           </button>
           <button type="button" className="secondary" disabled={photoLoading||!detailFueling.odometer_photo_path}
             onClick={()=>openFuelingPhoto(detailFueling.odometer_photo_path,'Hodômetro · '+(detailFueling.vehicles?.plate||''))}>
             <Truck size={17}/> Ver foto do hodômetro
           </button>
         </div>
         {(!detailFueling.receipt_photo_path||!detailFueling.odometer_photo_path)&&
           <small>Alguns registros antigos podem não ter as duas fotografias anexadas.</small>}
       </div>
       <div className="fenix-fueling-detail-footer">
         <small>Conferir o registro não o marca automaticamente como lido nem altera as médias.</small>
         <div className="fenix-fueling-detail-footer-actions">
           {isFuelingAdmin&&detailFueling.fuel_type!=='Arla-32'&&<button type="button"
             className="secondary" disabled={fuelingAverageSavingId!==null}
             onClick={()=>toggleFuelingAverage(detailFueling)}>
             {fuelingAverageSavingId===String(detailFueling.id)?'Salvando…':
               detailFueling.exclude_from_adjusted_average?'Voltar a considerar média':'Desconsiderar média'}
           </button>}
           <button type="button" className="secondary" onClick={()=>setSelectedAlertFueling(null)}>Fechar</button>
           {mayEditFueling(detailFueling)&&<button type="button" className="primary"
             onClick={()=>openEditFueling(detailFueling)}><Pencil size={17}/> Corrigir / Editar abastecimento</button>}
         </div>
         {!mayEditFueling(detailFueling)&&<small className="fenix-fueling-detail-admin-note">A edição depende da permissão do seu perfil. Motoristas autorizados podem corrigir uma única vez seus próprios registros.</small>}
       </div>
     </>}
   </section>
 </div>}
 {editingFueling&&editFuelingForm&&canEditFueling&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setEditingFueling(null)}}>
   <section className="modal fenix-admin-fueling-modal" role="dialog" aria-modal="true" aria-label="Editar abastecimento">
     <div className="modal-heading"><div><p className="eyebrow">CORREÇÃO AUDITADA</p><h2>Editar abastecimento</h2><p className="muted">Corrija os dados e registre o motivo. As fotos anteriores são preservadas para auditoria.</p></div><button type="button" className="icon-btn" disabled={busy} onClick={()=>setEditingFueling(null)} aria-label="Fechar edição"><X/></button></div>
     <form className="vehicle-form" onSubmit={saveEditedFueling}>
       {isFuelingAdmin&&<label>Motorista responsável
         <select value={editFuelingForm.driver_id||''}
           onChange={e=>setEditFuelingForm(previous=>({...previous,driver_id:e.target.value}))}>
           <option value="">Não identificado</option>
           {fuelingDriverOptions.map(p=><option key={p.id} value={p.id}>{abbreviatedDriverName(p.full_name)}{p.active?'':' (inativo)'}</option>)}
         </select>
         <small>Altere o motorista somente nesta edição. A mudança fica registrada na auditoria.</small>
       </label>}
       <label>Veículo *<select required value={editFuelingForm.vehicle_id} onChange={e=>setEditFuelingForm({...editFuelingForm,vehicle_id:e.target.value})}>{vehicles.map(v=><option key={v.id} value={v.id}>{v.plate} — {v.model}</option>)}</select></label>
       <label>Quilometragem (km) *<input type="number" min="0" step="1" required value={editFuelingForm.odometer} onChange={e=>setEditFuelingForm({...editFuelingForm,odometer:e.target.value})}/></label>
       <label>Combustível *<select required value={editFuelingForm.fuel_type} onChange={e=>setEditFuelingForm({...editFuelingForm,fuel_type:e.target.value})}><option>Diesel S500</option><option>Diesel S10</option><option>Arla-32</option><option>Gasolina</option><option>Etanol</option><option>GNV</option></select></label>
       <label className="full fenix-tank-full-toggle">
         <span className="fenix-tank-full-copy">
           <b>Tanque cheio</b>
           <small>Marque somente se o motorista completou o tanque. Desmarcado = abastecimento parcial.</small>
         </span>
         <span className={'fenix-tank-full-state '+(['full','assumed_full'].includes(editFuelingForm.tank_fill_status)?'is-full':'')}>
           {['full','assumed_full'].includes(editFuelingForm.tank_fill_status)?'Cheio':'Parcial'}
         </span>
         <input type="checkbox" role="switch" aria-label="Tanque cheio"
           checked={['full','assumed_full'].includes(editFuelingForm.tank_fill_status)}
           onChange={e=>setEditFuelingForm(previous=>({
             ...previous,tank_fill_status:e.target.checked?'full':'partial',full_tank:e.target.checked
           }))}/>
       </label>
       <label>{editFuelingForm.fuel_type==='GNV'?'Quantidade (m³) *':'Quantidade (litros) *'}<input type="number" min="0.001" step="0.001" required value={editFuelingForm.liters} onChange={e=>changeEditQuantity(e.target.value)}/></label>
       <label>{editFuelingForm.fuel_type==='GNV'?'Preço por m³ (R$) *':'Preço por litro (R$) *'}<input type="number" min="0.0001" step="0.0001" required value={editFuelingForm.unit_price} onChange={e=>changeEditPrice(e.target.value)}/></label>
       <label>Valor total (R$) *<input type="number" min="0" step="0.01" required value={editFuelingForm.total_amount} onChange={e=>setEditFuelingForm({...editFuelingForm,total_amount:e.target.value})}/></label>
       <label>Data e hora *<input type="datetime-local" required value={editFuelingForm.fueling_at} onChange={e=>setEditFuelingForm({...editFuelingForm,fueling_at:e.target.value})}/></label>
       <label>Posto de combustível<input value={editFuelingForm.station} onChange={e=>setEditFuelingForm({...editFuelingForm,station:e.target.value})}/></label>
       <label>Substituir comprovante (opcional)<input type="file" accept="image/*" onChange={e=>setReplacementReceipt(e.target.files?.[0]||null)}/><small>Se não selecionar, a foto atual continua. Máximo 5 MB.</small>{editingFueling.receipt_photo_path&&<button type="button" className="secondary fenix-edit-current-photo" disabled={photoLoading||busy} onClick={()=>openFuelingPhoto(editingFueling.receipt_photo_path,'Comprovante atual')}>Conferir foto atual</button>}</label>
       <label>Substituir foto do hodômetro (opcional)<input type="file" accept="image/*" onChange={e=>setReplacementOdometer(e.target.files?.[0]||null)}/><small>Se não selecionar, a foto atual continua. Máximo 5 MB.</small>{editingFueling.odometer_photo_path&&<button type="button" className="secondary fenix-edit-current-photo" disabled={photoLoading||busy} onClick={()=>openFuelingPhoto(editingFueling.odometer_photo_path,'Hodômetro atual')}>Conferir foto atual</button>}</label>
       <label className="full">Observações<textarea rows="2" value={editFuelingForm.notes} onChange={e=>setEditFuelingForm({...editFuelingForm,notes:e.target.value})}/></label>

       <label className="full">Motivo da correção *<textarea required minLength={5} rows="2" value={editFuelingForm.correction_reason} onChange={e=>setEditFuelingForm({...editFuelingForm,correction_reason:e.target.value})} placeholder="Ex.: Motorista informou a quilometragem incorreta"/></label>
       <div className="form-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>setEditingFueling(null)}>Cancelar</button><button type="submit" className="primary" disabled={busy}>{busy?'Salvando…':'Salvar correção'}</button></div>
     </form>
   </section>
 </div>}
 {deletingFueling&&isFuelingAdmin&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setDeletingFueling(null)}}>
   <section className="modal fenix-admin-delete-modal" role="dialog" aria-modal="true" aria-label="Excluir abastecimento">
     <div className="modal-heading"><div><p className="eyebrow">SOMENTE ADMINISTRADOR</p><h2>Excluir abastecimento do histórico?</h2><p className="muted">Veículo: {deletingFueling.vehicles?.plate||vehicles.find(v=>v.id===deletingFueling.vehicle_id)?.plate||'—'} · {new Date(fuelingTime(deletingFueling)).toLocaleString('pt-BR')}</p></div><button type="button" className="icon-btn" disabled={busy} onClick={()=>setDeletingFueling(null)} aria-label="Cancelar exclusão"><X/></button></div>
     <p>O lançamento não aparecerá mais nos totais e nas médias. <strong>O registro original e as fotos permanecerão armazenados para auditoria.</strong></p>
     <form className="fenix-delete-form" onSubmit={confirmDeleteFueling}>
       <label>Motivo da exclusão *<textarea required minLength={5} rows="3" value={deletingReason} onChange={e=>setDeletingReason(e.target.value)} placeholder="Ex.: Abastecimento lançado em duplicidade"/></label>
       <div className="form-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>setDeletingFueling(null)}>Cancelar</button><button type="submit" className="fenix-confirm-delete" disabled={busy}>{busy?'Excluindo…':'Confirmar exclusão'}</button></div>
     </form>
   </section>
 </div>}
 {photoPreview&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setPhotoPreview(null)}}><section className="modal" style={{maxWidth:900}}><div className="modal-heading"><div><p className="eyebrow">ABASTECIMENTOS</p><h2>{photoPreview.label}</h2><p className="muted">Link temporário e privado para visualização da imagem.</p></div><button className="icon-btn" onClick={()=>setPhotoPreview(null)} aria-label="Fechar foto"><X/></button></div><img src={photoPreview.url} alt={photoPreview.label} style={{display:'block',maxWidth:'100%',maxHeight:'70vh',objectFit:'contain',margin:'0 auto',borderRadius:12}}/></section></div>}
 {toast&&<div className="toast"><CheckCircle2 size={18}/>{toast}</div>}</div>
}
function BrandHero(){
 // As fotos são elementos reais da tela (não dependem de background-image).
 // Isso evita que regras globais do projeto ocultem a imagem no login.
 return <div className="fenix-auth-hero" role="img" aria-label="Iveco Tector da Fênix Auto Socorro com um carro sobre a prancha">
   <img className="fenix-truck-scene fenix-truck-day" src={`${import.meta.env.BASE_URL}fenix-tector-vertical-claro.jpg`} alt="" loading="eager" decoding="async"/>
   <img className="fenix-truck-scene fenix-truck-night" src={`${import.meta.env.BASE_URL}fenix-tector-vertical-escuro.jpg`} alt="" loading="eager" decoding="async"/>
   <div className="fenix-hero-copy"><span className="fenix-hero-accent"/><b>Gestão completa do seu serviço de <em>auto socorro</em></b></div>
 </div>;
}
function Stat({icon:Icon,label,value,note}){return <div className="stat-card"><div className="stat-top"><span>{label}</span><Icon size={19}/></div><strong>{value}</strong><small>{note}</small></div>}

function TeamPanel({client,admin,manager,vehicles,notify}){
 const canViewTeam=admin||manager;
 const empty=()=>({full_name:'',email:'',password:'',phone:'',job_title:'',role:'driver',active:true,vehicle_ids:[],permissions:{receive_fuel_alerts:true,edit_fueling_once:false,request_maintenance:false,view_reports:false,view_maintenance:false}});
 const flags={receive_fuel_alerts:'Receber alertas (configuração para a próxima etapa)',edit_fueling_once:'Permitir editar uma vez o próprio abastecimento',request_maintenance:'Solicitar manutenção (em preparação)',view_reports:'Relatórios (em preparação)',view_maintenance:'Registrar manutenções (sem acesso ao histórico ou edição)'};
 const [people,setPeople]=useState([]),[teamEvents,setTeamEvents]=useState([]),[form,setForm]=useState(empty),[editId,setEditId]=useState(null),[opened,setOpened]=useState(false),[busy,setBusy]=useState(false),[teamError,setTeamError]=useState('');
 const [peopleOpen,setPeopleOpen]=useState(false),[peoplePage,setPeoplePage]=useState(1);
 const [resetTarget,setResetTarget]=useState(null),[resetPassword,setResetPassword]=useState(''),[resetError,setResetError]=useState(''),[resetBusy,setResetBusy]=useState(false);
 const [teamEmails,setTeamEmails]=useState({}),[emailsError,setEmailsError]=useState('');
 const [teamVehicleIds,setTeamVehicleIds]=useState({}),[vehicleLinksLoaded,setVehicleLinksLoaded]=useState(false),[vehicleLinksError,setVehicleLinksError]=useState('');
 // Autorização WhatsApp: somente administradores podem modificar; sem envio automático ativo.
 const [teamWhatsappEnabled,setTeamWhatsappEnabled]=useState(false);
 const [teamWhatsappLoading,setTeamWhatsappLoading]=useState(false);
 const [teamWhatsappSaving,setTeamWhatsappSaving]=useState(false);
 const [teamWhatsappError,setTeamWhatsappError]=useState('');
 const [historyOpen,setHistoryOpen]=useState(false),[historyPage,setHistoryPage]=useState(1),[historyCount,setHistoryCount]=useState(0),[historyLoading,setHistoryLoading]=useState(false),[historyError,setHistoryError]=useState(''),[historyRevision,setHistoryRevision]=useState(0);
 const staffPages=Math.max(1,Math.ceil(people.length/20));
 const staffOnPage=people.slice((peoplePage-1)*20,peoplePage*20);
 async function reload(){
  if(!client||!canViewTeam)return;
  const [{data,error},linksResult]=await Promise.all([
    client.from('profiles').select('id,full_name,role,job_title,phone,active,permissions').order('created_at',{ascending:false}),
    admin?client.from('fenix_driver_vehicles').select('driver_id,vehicle_id'):Promise.resolve({data:[],error:null})
  ]);
  if(error)notify('Falha ao carregar a equipe: '+error.message);
  else setPeople(data||[]);
  if(linksResult.error){
    setVehicleLinksLoaded(false);
    setVehicleLinksError('Não foi possível consultar as vinculações: '+linksResult.error.message);
  }else{
    const mapping={};
    for(const row of linksResult.data||[])(mapping[row.driver_id]??=[]).push(row.vehicle_id);
    setTeamVehicleIds(mapping);setVehicleLinksLoaded(true);setVehicleLinksError('');
  }
 }
 useEffect(()=>{reload()},[canViewTeam]);
 useEffect(()=>{if(peoplePage>staffPages)setPeoplePage(staffPages)},[peoplePage,staffPages]);
 useEffect(()=>{
   if(!admin||!peopleOpen||!client)return;
   let cancelled=false;
   setEmailsError('');
   (async()=>{
     try{
       const {data:{session},error:sessionError}=await client.auth.getSession();
       if(sessionError||!session?.access_token)throw new Error('Sessão expirada. Entre novamente.');
       const {data,error}=await client.functions.invoke('fenix-team-admin',{
         headers:{Authorization:'Bearer '+session.access_token},
         body:{action:'list_team_emails'}
       });
       let details=data?.error||error?.message;
       if(error?.context?.json){try{const parsed=await error.context.json();details=parsed?.error||details}catch{}}
       if(error||data?.error)throw new Error(details||'Não foi possível consultar os e-mails.');
       if(!cancelled)setTeamEmails(data?.emails||{});
     }catch(e){if(!cancelled)setEmailsError(e?.message||'Erro ao consultar e-mails.')}
   })();
   return()=>{cancelled=true};
 },[admin,peopleOpen,client,people.length]);
 useEffect(()=>{
   if(!client||!canViewTeam||!historyOpen)return;
   let cancelled=false;
   setHistoryLoading(true);setHistoryError('');
   client.from('fenix_team_audit')
     .select('id,actor_id,member_id,action,before_data,after_data,created_at',{count:'exact'})
     .order('created_at',{ascending:false})
     .order('id',{ascending:false})
     .range((historyPage-1)*20,historyPage*20-1)
     .then(({data,error,count})=>{
       if(cancelled)return;
       setHistoryLoading(false);
       if(error){setHistoryError('Não foi possível consultar o histórico: '+error.message);return;}
       setTeamEvents(data||[]);
       setHistoryCount(count||0);
       if(historyPage>1&&count!==null&&(historyPage-1)*20>=count)setHistoryPage(Math.max(1,Math.ceil(count/20)));
     });
   return()=>{cancelled=true};
 },[client,canViewTeam,historyOpen,historyPage,historyRevision]);

 async function resetColleaguePassword(e){
   e.preventDefault();
   if(!admin||!resetTarget||resetBusy)return;
   setResetBusy(true);setResetError('');
   try{
     const {data:{user},error:userError}=await client.auth.getUser();
     if(userError||!user)throw new Error('Sua sessão expirou. Entre novamente como administrador.');
     const {data:{session}}=await client.auth.getSession();
     if(!session?.access_token)throw new Error('Sua sessão expirou. Entre novamente como administrador.');
     const {data,error}=await client.functions.invoke('fenix-team-admin',{
       headers:{Authorization:'Bearer '+session.access_token},
       body:{action:'reset_password',id:resetTarget.id,new_password:resetPassword}
     });
     let message=data?.error;
     if(error?.context?.json){try{const body=await error.context.json();message=body?.error||message}catch{}}
     if(error||data?.error)throw new Error(message||error?.message||'Não foi possível alterar a senha.');
     setResetTarget(null);setResetPassword('');notify('Senha redefinida. Informe a nova senha ao colaborador por um canal privado.');
     if(historyOpen){setHistoryPage(1);setHistoryRevision(v=>v+1)}
   }catch(err){setResetError(err?.message||'Falha ao redefinir senha.')}
   finally{setResetBusy(false)}
 }
 function openNew(){setEditId(null);setForm(empty());setTeamError('');setTeamWhatsappError('');setOpened(true)}
 function openEdit(p){
   if(admin&&!vehicleLinksLoaded){notify('A lista de veículos autorizados ainda não foi carregada. Atualize a página antes de editar.');return;}
   setEditId(p.id);
   setForm({...empty(),...p,vehicle_ids:teamVehicleIds[p.id]||[],permissions:{...empty().permissions,...p.permissions}});
   setTeamError('');setOpened(true);
   setTeamWhatsappEnabled(false);setTeamWhatsappError('');setTeamWhatsappLoading(true);
   client.from('fenix_notification_preferences')
     .select('whatsapp_opt_in').eq('user_id',p.id).maybeSingle()
     .then(({data,error})=>{
       if(error)setTeamWhatsappError('Não foi possível consultar a autorização do WhatsApp: '+error.message);
       else setTeamWhatsappEnabled(data?.whatsapp_opt_in===true);
     }).catch(err=>setTeamWhatsappError(err.message)).finally(()=>setTeamWhatsappLoading(false));
 }
 async function saveTeamWhatsappSetting(checked){
   if(!admin||!editId||teamWhatsappSaving||teamWhatsappLoading)return;
   setTeamWhatsappSaving(true);setTeamWhatsappError('');
   const {error}=await client.from('fenix_notification_preferences')
     .upsert({user_id:editId,whatsapp_opt_in:checked,updated_at:new Date().toISOString()},{onConflict:'user_id'});
   if(error)setTeamWhatsappError('Falha ao salvar autorização do WhatsApp: '+error.message);
   else setTeamWhatsappEnabled(checked);
   setTeamWhatsappSaving(false);
 }
 async function save(e){
  e.preventDefault();
  if(admin&&!vehicleLinksLoaded){setTeamError('Não foi possível carregar as vinculações. Atualize a página e tente novamente.');return;}
  setBusy(true);setTeamError('');
  const sessionError='Sua sessão de administrador não é mais válida. Saia da conta, entre novamente e repita o cadastro. Os dados preenchidos permanecerão neste formulário até você sair.';
  try{
   // A função administrativa valida a sessão no serviço Auth, não apenas o JWT local.
   // Restabeleça uma sessão confirmada antes de criar contas para evitar 401 silencioso.
   let {data:authData,error:authError}=await client.auth.getUser();
   if(authError||!authData?.user){
     const refreshed=await client.auth.refreshSession();
     if(refreshed.error||!refreshed.data?.session){
       setTeamError(sessionError);return;
     }
     const checked=await client.auth.getUser();
     if(checked.error||!checked.data?.user){setTeamError(sessionError);return;}
   }
   const submit=async()=>{
     const {data:{session:validSession},error:sessionErrorResult}=await client.auth.getSession();
     if(sessionErrorResult||!validSession?.access_token)return {data:null,error:new Error('Sessão inválida')};
     return await client.functions.invoke('fenix-team-admin',{
       headers:{Authorization:'Bearer '+validSession.access_token},
       body:{...form,action:editId?'update':'create',id:editId}
     });
   };
   let {data,error}=await submit();
   // Sessão pode ser revogada entre a conferência e o envio. Revalidar uma só vez.
   if(error?.context?.status===401){
     const refreshed=await client.auth.refreshSession();
     if(!refreshed.error&&refreshed.data?.session)({data,error}=await submit());
   }
   let message=data?.error||'';
   if(error?.context&&typeof error.context.json==='function'){
     try{const details=await error.context.json();message=details?.error||details?.message||message}catch{}
   }
   if(error||data?.error){
    if(error?.context?.status===401||/sessão inválida|session not found|invalid session/i.test(message)){
     setTeamError(sessionError);return;
    }
    setTeamError(message||error?.message||'Não foi possível salvar o colaborador.');
    return;
   }
   setOpened(false);notify(data?.message||'Colaborador salvo');reload();if(historyOpen){setHistoryPage(1);setHistoryRevision(v=>v+1)}
  }catch(ex){setTeamError('Não foi possível concluir o cadastro: '+(ex?.message||'erro de conexão'))}
  finally{setBusy(false)}
 }
 return <section className="content">
 <div className="page-heading"><div><p className="eyebrow">CONTROLE DE ACESSO</p><h1>Equipe</h1><p className="muted">Contas, permissões e caminhões autorizados por motorista.</p></div>{admin&&<button type="button" className="primary" onClick={openNew}><Plus size={17}/> Novo colaborador</button>}</div>
 {canViewTeam?<div className="panel" style={{padding:20}}>{admin&&vehicleLinksError&&<p role="alert" style={{color:'var(--fx-orange)'}}>{vehicleLinksError}</p>}<p><b>{people.filter(p=>p.active).length}</b> ativos · <b>{people.filter(p=>p.role==='driver').length}</b> motoristas · <b>{people.filter(p=>p.role==='manager').length}</b> gestores</p>

 <div className="fenix-team-list">
   <div className="fenix-team-list-heading">
     <div><h3>Lista de colaboradores</h3><p className="muted">Consulte os motoristas, gestores e suas situações de acesso.</p></div>
     <button type="button" className="secondary" aria-expanded={peopleOpen}
       onClick={()=>{setPeopleOpen(value=>!value);setPeoplePage(1)}}>
       {peopleOpen?'Fechar lista':'Abrir lista'}
     </button>
   </div>
   {peopleOpen&&<>
     {admin&&emailsError&&<p role="alert" className="muted">Não foi possível consultar os e-mails: {emailsError}</p>}
     <div className="table-wrap"><table><thead><tr><th>NOME</th><th>CARGO</th><th>PERFIL</th><th>SITUAÇÃO</th><th>AÇÕES</th></tr></thead><tbody>{staffOnPage.map(p=><tr key={p.id}><td><b>{p.full_name}</b>{admin&&p.role!=='admin'&&<small style={{overflowWrap:'anywhere'}}>{teamEmails[p.id]||'E-mail não disponível'}</small>}<small>{p.phone||'—'}</small></td><td>{p.job_title||'—'}</td><td>{p.role==='admin'?'Administrador':p.role==='manager'?'Gestor de Pátio':'Motorista'}</td><td>{p.active?'Ativo':'Desativado'}</td><td>{admin&&p.role!=='admin'&&<div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
      <button type="button" className="secondary" onClick={()=>openEdit(p)}><Pencil size={15}/> Editar</button>
      <button type="button" className="secondary" onClick={()=>{setResetTarget(p);setResetPassword('');setResetError('')}}>Redefinir senha</button>
     </div>}</td></tr>)}</tbody></table></div>
     {people.length===0?<p className="muted">Nenhum colaborador encontrado.</p>:
       <div className="fenix-team-pagination">
         <small>{(peoplePage-1)*20+1}–{Math.min(peoplePage*20,people.length)} de {people.length} colaboradores · 20 por página</small>
         <div><button type="button" className="secondary" disabled={peoplePage===1} onClick={()=>setPeoplePage(p=>Math.max(1,p-1))}>Anterior</button>
           <span>Página {peoplePage} de {staffPages}</span>
           <button type="button" className="secondary" disabled={peoplePage>=staffPages} onClick={()=>setPeoplePage(p=>p+1)}>Próxima</button></div>
       </div>}
   </>}
 </div>
 <div className="fenix-team-list">
   <div className="fenix-team-list-heading">
     <div><h3>Histórico de atividades da equipe</h3><p className="muted">Criação, alterações de permissões e bloqueios. Registros protegidos para auditoria.</p></div>
     <button type="button" className="secondary" aria-expanded={historyOpen}
       onClick={()=>{setHistoryOpen(value=>!value);setHistoryPage(1)}}>
       {historyOpen?'Fechar consulta':'Consultar histórico'}
     </button>
   </div>
   {historyOpen&&<>
     {historyLoading?<p className="muted">Carregando atividades…</p>:
       historyError?<div role="alert"><p>{historyError}</p><button type="button" className="secondary" onClick={()=>setHistoryRevision(v=>v+1)}>Tentar novamente</button></div>:
       teamEvents.length===0?<p className="muted">Nenhuma atividade registrada.</p>:
       <div className="table-wrap"><table><thead><tr><th>DATA</th><th>RESPONSÁVEL</th><th>COLABORADOR</th><th>AÇÃO</th><th>ALTERAÇÕES</th></tr></thead><tbody>
        {teamEvents.map(event=>{
          const findName=id=>people.find(p=>p.id===id)?.full_name||'Usuário do sistema';
          const changes=event.action==='create'?'Cadastro da conta':
            Object.keys(event.after_data||{}).filter(k=>JSON.stringify(event.after_data?.[k])!==JSON.stringify(event.before_data?.[k]))
              .map(k=>({role:'Hierarquia',active:'Situação',permissions:'Permissões',full_name:'Nome',phone:'Telefone',job_title:'Cargo'}[k]||k)).join(', ')||'Atualização';
          return <tr key={event.id}><td>{new Date(event.created_at).toLocaleString('pt-BR')}</td>
            <td>{findName(event.actor_id)}</td><td>{findName(event.member_id)}</td>
            <td>{({create:'Criou',update:'Editou',disable:'Desativou',enable:'Ativou'})[event.action]||event.action}</td>
            <td>{changes}</td></tr>;
        })}
       </tbody></table></div>}
     {!historyLoading&&!historyError&&historyCount>0&&<div className="fenix-team-pagination">
       <small>{(historyPage-1)*20+1}–{Math.min(historyPage*20,historyCount)} de {historyCount} atividades · 20 por página</small>
       <div><button type="button" className="secondary" disabled={historyPage===1} onClick={()=>setHistoryPage(p=>Math.max(1,p-1))}>Anterior</button>
         <span>Página {historyPage} de {Math.max(1,Math.ceil(historyCount/20))}</span>
         <button type="button" className="secondary" disabled={historyPage>=Math.ceil(historyCount/20)} onClick={()=>setHistoryPage(p=>p+1)}>Próxima</button></div>
     </div>}
   </>}
 </div>
 </div>:<div className="panel"><p>Não foi possível consultar a equipe com sua conta atual.</p></div>}
 {resetTarget&&admin&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!resetBusy)setResetTarget(null)}}>
  <section className="modal" role="dialog" aria-modal="true" aria-label="Redefinir senha do colaborador">
   <div className="modal-heading"><div><h2>Redefinir senha</h2><p className="muted">{resetTarget.full_name}</p></div>
    <button type="button" className="icon-btn" disabled={resetBusy} aria-label="Fechar" onClick={()=>setResetTarget(null)}><X/></button></div>
   <p className="muted">Por segurança, não é possível visualizar a senha atual. Defina uma nova senha temporária e informe-a diretamente ao funcionário.</p>
   <form onSubmit={resetColleaguePassword} style={{display:'grid',gap:14}}>
    <label style={{display:'grid',gap:8}}>Nova senha (mínimo 6 caracteres)
      <input type="password" minLength={6} maxLength={128} required autoComplete="new-password"
        value={resetPassword} onChange={e=>setResetPassword(e.target.value)}/>
    </label>
    {resetError&&<p role="alert" style={{color:'#ff976b'}}>{resetError}</p>}
    <div className="modal-actions">
     <button type="button" className="secondary" disabled={resetBusy} onClick={()=>setResetTarget(null)}>Cancelar</button>
     <button type="submit" className="primary" disabled={resetBusy||resetPassword.length<6}>{resetBusy?'Atualizando…':'Confirmar nova senha'}</button>
    </div>
   </form>
  </section>
 </div>}
 {opened&&admin&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setOpened(false)}}><section className="modal"><div className="modal-heading"><h2>{editId?'Editar colaborador':'Novo colaborador'}</h2><button type="button" className="icon-btn" onClick={()=>setOpened(false)}><X/></button></div>
 <form className="vehicle-form" onSubmit={save}>
 {teamError&&<div role="alert" style={{padding:12,borderRadius:9,border:'1px solid #dc683c',color:'#ff976b',fontWeight:600,gridColumn:'1 / -1'}}>{teamError}</div>}
 <label>Nome completo<input required minLength={3} maxLength={120} value={form.full_name} onChange={e=>setForm(f=>({...f,full_name:e.target.value}))}/></label>
 {!editId&&<><label>E-mail de acesso<input type="email" required value={form.email} onChange={e=>setForm(f=>({...f,email:e.target.value}))}/></label><label>Senha temporária (mínimo 6 caracteres)<input type="password" required minLength={6} autoComplete="new-password" value={form.password} onChange={e=>setForm(f=>({...f,password:e.target.value}))}/></label></>}
 <label>Telefone<input value={form.phone} onChange={e=>setForm(f=>({...f,phone:e.target.value}))}/></label>
 <label>Cargo<input maxLength={80} value={form.job_title} onChange={e=>setForm(f=>({...f,job_title:e.target.value}))}/></label>
 <label>Hierarquia<select value={form.role} onChange={e=>setForm(f=>({...f,role:e.target.value,vehicle_ids:e.target.value==='driver'?f.vehicle_ids:[]}))}><option value="driver">Motorista</option><option value="manager">Gestor de Pátio</option></select></label>
 {form.role==='driver'&&<fieldset className="full fenix-team-vehicle-access">
  <legend><Truck size={15}/> Caminhões autorizados</legend>
  <p className="muted">Selecione os caminhões que este motorista poderá escolher ao registrar abastecimentos. Os veículos não selecionados não aparecerão no cadastro.</p>
  {vehicles.length===0?<p className="muted">Nenhum caminhão cadastrado na frota.</p>:
   <div className="fenix-team-vehicle-grid">{vehicles.map(vehicle=><label key={vehicle.id} className={form.vehicle_ids.includes(vehicle.id)?'is-selected':''}>
    <input type="checkbox" checked={form.vehicle_ids.includes(vehicle.id)}
     onChange={e=>setForm(f=>({...f,vehicle_ids:e.target.checked?[...f.vehicle_ids,vehicle.id]:f.vehicle_ids.filter(id=>id!==vehicle.id)}))}/>
    <span><b>{vehicle.plate}</b><small>{vehicle.model}</small></span>
   </label>)}</div>}
  <small>{form.vehicle_ids.length} caminhão(ões) autorizado(s). Sem seleção, o motorista não poderá cadastrar abastecimentos até receber uma vinculação.</small>
 </fieldset>}
 {editId&&<label><input type="checkbox" checked={!!form.active} onChange={e=>setForm(f=>({...f,active:e.target.checked}))}/> Conta ativa</label>}
 <fieldset style={{border:'1px solid #8886',borderRadius:10,padding:12}}><legend>Permissões individuais</legend>{Object.entries(flags).map(([k,v])=><label key={k} style={{display:'flex',gap:8,margin:10}}><input type="checkbox" checked={!!form.permissions[k]} onChange={e=>setForm(f=>({...f,permissions:{...f.permissions,[k]:e.target.checked}}))}/>{v}</label>)}</fieldset>
 {editId&&form.role==='driver'&&<fieldset className="full" style={{border:'1px solid #8886',borderRadius:10,padding:12}}>
   <legend>WhatsApp (somente administrador)</legend>
   <label style={{display:'flex',alignItems:'center',gap:10}}>
     <input type="checkbox" checked={teamWhatsappEnabled} disabled={teamWhatsappLoading||teamWhatsappSaving}
       onChange={e=>saveTeamWhatsappSetting(e.target.checked)}/>
     {teamWhatsappLoading?'Consultando autorização…':teamWhatsappSaving?'Salvando autorização…':'Autorizar alertas por WhatsApp para este motorista'}
   </label>
   <small className="muted">Esta autorização é controlada exclusivamente pelo administrador e salva automaticamente. O envio de mensagens ainda depende da integração oficial.</small>
   {teamWhatsappError&&<small role="alert" style={{color:'#f97316'}}>{teamWhatsappError}</small>}
 </fieldset>}
 <div className="modal-actions"><button type="button" className="secondary" onClick={()=>setOpened(false)}>Cancelar</button><button className="primary" disabled={busy}>{busy?'Salvando…':'Salvar'}</button></div>
 </form></section></div>}</section>;
}

function VehicleTable({vehicles,currentKmByVehicle,onEdit,onDelete}){return <div className="table-wrap"><table><thead><tr><th>VEÍCULO</th><th>TIPO</th><th title="Quilometragem do último abastecimento registrado">KM ATUAL</th><th>COMBUSTÍVEL</th><th>STATUS</th><th>AÇÕES</th></tr></thead><tbody>{vehicles.map(v=><tr key={v.id}><td><div className="vehicle-cell"><span className="vehicle-icon"><Truck size={18}/></span><div><b>{v.plate}</b><small>{v.model}</small></div></div></td><td>{v.kind||'—'}</td><td title="Atualizado automaticamente a partir do último abastecimento registrado">{currentKmByVehicle.has(v.id)?`${currentKmByVehicle.get(v.id).toLocaleString('pt-BR')} km`:<span className="muted">Aguardando abastecimento</span>}</td><td>{fuelsForVehicle(v).join(' / ')}</td><td><span className={`pill ${v.status==='Em operação'?'pill-green':v.status==='Inativo'?'pill-gray':'pill-amber'}`}><i/>{v.status||'Em operação'}</span></td><td><div className="row-actions">{onEdit&&<button className="icon-btn" title="Editar veículo" onClick={()=>onEdit(v)}><Pencil size={16}/></button>}{onDelete&&<button className="icon-btn danger-hover" title="Excluir veículo" onClick={()=>onDelete(v)}><Trash2 size={16}/></button>}{!onEdit&&!onDelete&&<span className="muted">Consulta</span>}</div></td></tr>)}</tbody></table></div>}
function Coming({title,desc,items,online}){return <section className="content"><div className="page-heading"><div><p className="eyebrow">MÓDULO DO SISTEMA</p><h1>{title}</h1><p className="muted">{desc}</p></div><span className="coming-badge">Em desenvolvimento</span></div><div className="panel coming-panel"><div className="coming-illustration"><Wrench size={30}/></div><h2>Próxima etapa do projeto</h2><p>Este módulo está no plano de implementação, mas ainda não grava nem processa registros reais.</p><div className="feature-list">{items.map(x=><div key={x}><CheckCircle2 size={18}/><span>{x}</span></div>)}</div><div className="notice"><div className="notice-icon"><AlertTriangle size={19}/></div><div><b>{online?'Conexão online não significa módulo concluído':'Modo local de demonstração'}</b><p>{online?'Mesmo com banco configurado, este módulo precisa de tabelas, regras de acesso e testes antes de ser usado pela equipe.':'Para uso simultâneo pela equipe, conecte um banco de dados online e publique a aplicação.'}</p></div></div></div></section>}

function NativeUpdateBoot(){
 useEffect(()=>{startNativeUpdates()},[]);
 return null;
}
createRoot(document.getElementById('root')).render(<><App/><NativeUpdateBoot/></>);
// O service worker é usado somente pelo site: no APK o Capacitor Updater gerencia
// o bundle local e evita conflitos de cache durante atualizações OTA.
if(Capacitor.isNativePlatform()){
 if('serviceWorker' in navigator){
  navigator.serviceWorker.getRegistrations().then(regs=>Promise.all(regs.map(r=>r.unregister()))).catch(()=>{});
 }
 if('caches' in window){
  caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('fenix-app-shell-')).map(k=>caches.delete(k)))).catch(()=>{});
 }
}else if(import.meta.env.PROD && 'serviceWorker' in navigator){
 window.addEventListener('load',()=>{
  navigator.serviceWorker.register(import.meta.env.BASE_URL+'sw.js',{scope:import.meta.env.BASE_URL})
   .catch(error=>console.warn('Cache para uso offline indisponível:',error.message));
 });
}
