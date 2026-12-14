import React,{useEffect,useMemo,useState} from 'react';
import {BarChart3,CalendarDays,ChevronDown,ChevronRight,RefreshCw,Truck,UserRound} from 'lucide-react';
import './driver-performance-admin.css';

const decimal=(value,digits=2)=>Number(value).toLocaleString('pt-BR',{minimumFractionDigits:digits,maximumFractionDigits:digits});
const monthKey=(date)=>{const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit'}).formatToParts(new Date(date));return parts.find(p=>p.type==='year')?.value+'-'+parts.find(p=>p.type==='month')?.value};
const monthLabel=(key)=>new Intl.DateTimeFormat('pt-BR',{timeZone:'UTC',month:'short'}).format(new Date(key+'-01T12:00:00Z')).replace('.','');
const moneylessAverage=(entries)=>{const km=entries.reduce((sum,x)=>sum+Number(x.km||0),0),liters=entries.reduce((sum,x)=>sum+Number(x.liters||0),0);return liters>0?km/liters:null};
const preferredRow=(rows,vehicle)=>rows.find(row=>row.fuel_type===vehicle?.fuel)||rows.find(row=>row.fuel_type!=='GNV')||rows[0]||null;
const validNumber=value=>value===null||value===undefined||!Number.isFinite(Number(value))?'—':decimal(value);
const unitOf=row=>row?.fuel_type==='GNV'?'km/m³':'km/L';

export default function DriverPerformanceAdmin({client,admin,vehicles=[]}){
 const [open,setOpen]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const [drivers,setDrivers]=useState([]),[fuelings,setFuelings]=useState([]),[byDriver,setByDriver]=useState({});
 const [selected,setSelected]=useState(null),[year,setYear]=useState(String(new Date().getFullYear())),[reloadKey,setReloadKey]=useState(0);
 const thisMonth=monthKey(new Date());

 useEffect(()=>{
  if(!open||!admin||!client)return;
  let cancelled=false;
  (async()=>{
   setLoading(true);setError('');
   try{
    const [profilesResult,fuelingsResult]=await Promise.all([
     client.from('profiles').select('id,full_name,role,active').eq('role','driver').eq('active',true).order('full_name'),
     client.from('fuelings').select('id,driver_id,vehicle_id,fueling_at,fuel_type').is('deleted_at',null)
    ]);
    if(profilesResult.error)throw profilesResult.error;
    if(fuelingsResult.error)throw fuelingsResult.error;
    const list=profilesResult.data||[],values={};
    // Consultar o mesmo motor de cálculo usado no aplicativo, sem fórmulas paralelas.
    for(let index=0;index<list.length;index+=4){
     const batch=list.slice(index,index+4);
     const results=await Promise.all(batch.map(async person=>{
      const {data,error}=await client.rpc('fenix_admin_driver_consumption_metrics',{p_driver_id:person.id});
      return {id:person.id,data,error};
     }));
     const fail=results.find(result=>result.error);
     if(fail)throw fail.error;
     for(const result of results)values[result.id]=result.data||{monthly:[],annual:[],per_record:[]};
    }
    if(!cancelled){setDrivers(list);setFuelings(fuelingsResult.data||[]);setByDriver(values)}
   }catch(err){if(!cancelled)setError('Não foi possível consultar as médias por motorista: '+(err?.message||'Erro de conexão.'))}
   finally{if(!cancelled)setLoading(false)}
  })();
  return()=>{cancelled=true};
 },[client,admin,open,reloadKey]);

 const results=useMemo(()=>{
  const rows=[];
  for(const driver of drivers){
   const records=fuelings.filter(f=>f.driver_id===driver.id);
   const ids=[...new Set(records.map(f=>f.vehicle_id))];
   const data=byDriver[driver.id]||{};
   for(const vehicleId of ids){
    const vehicle=vehicles.find(v=>v.id===vehicleId);
    const monthRows=(data.monthly||[]).filter(m=>m.vehicle_id===vehicleId&&m.month===thisMonth);
    const month=preferredRow(monthRows,vehicle);
    const annual=(data.annual||[]).filter(m=>m.vehicle_id===vehicleId&&m.month.startsWith(year));
    const thisMonthRecords=records.filter(f=>f.vehicle_id===vehicleId&&monthKey(f.fueling_at)===thisMonth);
    rows.push({
     id:driver.id+'|'+vehicleId,driver,vehicle,vehicleId,month,monthAverage:month?.average??null,
     annualAverage:moneylessAverage(annual),totalMonth:thisMonthRecords.length,
     allRecords:records.filter(f=>f.vehicle_id===vehicleId),data
    });
   }
  }
  return rows.sort((a,b)=>a.driver.full_name?.localeCompare(b.driver.full_name||'','pt-BR')||a.vehicle?.plate?.localeCompare(b.vehicle?.plate||'')||0);
 },[drivers,byDriver,fuelings,vehicles,thisMonth,year]);

 const selectedRow=results.find(r=>r.id===selected)||null;
 const availableYears=useMemo(()=>{
  const years=new Set([String(new Date().getFullYear())]);
  Object.values(byDriver).forEach(data=>(data.annual||[]).forEach(row=>years.add(String(row.month).slice(0,4))));
  return [...years].sort().reverse();
 },[byDriver]);
 const detail=useMemo(()=>{
  if(!selectedRow)return null;
  const {vehicleId,vehicle,data,allRecords}=selectedRow;
  const months=(data.monthly||[]).filter(row=>row.vehicle_id===vehicleId);
  const bars=Array.from({length:12},(_,index)=>{
   const key=year+'-'+String(index+1).padStart(2,'0');
   const row=preferredRow(months.filter(m=>m.month===key),vehicle);
   return {key,average:row?.average??null,km:row?.km??0,liters:row?.liters??0};
  });
  const current=preferredRow(months.filter(m=>m.month===thisMonth),vehicle);
  const [currentYear,currentMonthNumber]=thisMonth.split('-').map(Number);
  const previousDate=new Date(Date.UTC(currentYear,currentMonthNumber-2,1));
  const previousKey=previousDate.getUTCFullYear()+'-'+String(previousDate.getUTCMonth()+1).padStart(2,'0');
  const previous=months.find(m=>m.month===previousKey&&m.fuel_type===current?.fuel_type);
  const last=Number(previous?.average),now=Number(current?.average);
  const change=current&&previous&&last>0&&Number.isFinite(now)?(now-last)/last*100:null;
  const yearRows=months.filter(row=>row.month.startsWith(year)&&row.fuel_type===(current?.fuel_type||vehicle?.fuel));
  const km=yearRows.reduce((sum,row)=>sum+Number(row.km||0),0);
  const best=yearRows.length?Math.max(...yearRows.map(row=>Number(row.best)).filter(Number.isFinite)):null;
  const worst=yearRows.length?Math.min(...yearRows.map(row=>Number(row.worst)).filter(Number.isFinite)):null;
  const count=allRecords.filter(f=>monthKey(f.fueling_at).startsWith(year)).length;
  return {bars,change,current,previous,km,best,worst,count};
 },[selectedRow,year,thisMonth]);
 const maxBar=Math.max(1,...(detail?.bars||[]).map(row=>Number(row.average)||0));
 if(!admin)return null;
 return <details className="fenix-perf-root panel" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary className="fenix-perf-summary">
   <span className="fenix-perf-summary-icon"><UserRound size={21}/></span>
   <span><strong>Médias por motorista</strong><small>Consulte o desempenho individual sem alterar as médias gerais dos veículos.</small></span>
   <ChevronDown className="fenix-perf-chevron" size={19}/>
  </summary>
  <div className="fenix-perf-body">
   <div className="fenix-perf-toolbar">
    <div><b>Visão geral dos motoristas</b><small>Mesmos cálculos do aplicativo de cada motorista.</small></div>
    <label>Ano <select value={year} onChange={e=>setYear(e.target.value)}>{availableYears.map(y=><option key={y} value={y}>{y}</option>)}</select></label>
    <button type="button" className="secondary" title="Atualizar médias" onClick={()=>setReloadKey(n=>n+1)} disabled={loading}><RefreshCw size={17}/></button>
   </div>
   {loading&&<p className="fenix-perf-muted">Consultando médias individuais…</p>}
   {error&&<p className="fenix-perf-error" role="alert">{error}</p>}
   {!loading&&!error&&results.length===0&&<p className="fenix-perf-muted">Ainda não há abastecimentos atribuídos a motoristas.</p>}
   {!loading&&!error&&results.length>0&&<>
    <div className="fenix-perf-table-scroll">
     <table className="fenix-perf-table">
      <thead><tr><th>Motorista</th><th>Veículo</th><th>Mês atual</th><th>Ano {year}</th><th></th></tr></thead>
      <tbody>{results.map(row=><tr key={row.id} className={selected===row.id?'is-selected':''}>
       <td><strong>{row.driver.full_name||'Motorista'}</strong>{!row.driver.active&&<small>Inativo</small>}</td>
       <td><span className="fenix-perf-plate"><Truck size={15}/>{row.vehicle?.plate||'Veículo'}</span></td>
       <td><strong>{validNumber(row.monthAverage)}</strong><small>{unitOf(row.month)}</small></td>
       <td><strong>{validNumber(row.annualAverage)}</strong><small>km/L</small></td>
       <td><button type="button" className="fenix-perf-details-btn" onClick={()=>setSelected(selected===row.id?null:row.id)} aria-expanded={selected===row.id}>{selected===row.id?'Ocultar':'Detalhes'} <ChevronRight size={15}/></button></td>
      </tr>)}</tbody>
     </table>
    </div>
    {selectedRow&&detail&&<section className="fenix-perf-details">
     <header><div><span>DESEMPENHO INDIVIDUAL</span><h3>{selectedRow.driver.full_name||'Motorista'}</h3><p>{selectedRow.vehicle?.plate||'Veículo'} · {selectedRow.vehicle?.model||''}</p></div><button type="button" className="fenix-perf-close" onClick={()=>setSelected(null)}>Fechar</button></header>
     <div className="fenix-perf-stats">
      <article><small>Média do mês atual</small><strong>{validNumber(selectedRow.monthAverage)}</strong><span>{unitOf(selectedRow.month)}</span></article>
      <article><small>Média anual · {year}</small><strong>{validNumber(selectedRow.annualAverage)}</strong><span>km/L</span></article>
      <article><small>Melhor média · {year}</small><strong>{validNumber(detail.best)}</strong><span>km/L</span></article>
      <article><small>Pior média · {year}</small><strong>{validNumber(detail.worst)}</strong><span>km/L</span></article>
      <article><small>Abastecimentos · {year}</small><strong>{detail.count}</strong><span>registros</span></article>
      <article><small>Distância considerada · {year}</small><strong>{decimal(detail.km,0)}</strong><span>km</span></article>
     </div>
     <div className="fenix-perf-year-title"><BarChart3 size={18}/><b>Evolução mensal · {year}</b></div>
     <div className="fenix-perf-bars" aria-label={'Médias mensais de '+selectedRow.driver.full_name}>
      {detail.bars.map(bar=><div className="fenix-perf-bar" key={bar.key} title={bar.key+' · '+validNumber(bar.average)+' km/L'}>
       <div className="fenix-perf-track">{bar.average!==null&&<div className="fenix-perf-fill" style={{height:Math.max(8,Number(bar.average)/maxBar*100)+'%'}}><b>{decimal(bar.average,1)}</b></div>}</div>
       <span>{monthLabel(bar.key)}</span>
      </div>)}
     </div>
     <p className="fenix-perf-muted">Cada coluna representa a média individual do mês nesse veículo. Os intervalos sem média válida ficam vazios.</p>
     <div className="fenix-perf-evolution"><CalendarDays size={18}/>
      {detail.change===null?<span>Comparação com o mês anterior indisponível para este veículo.</span>:
      <span>Variação em relação ao mês anterior: <strong>{detail.change>0?'+':''}{decimal(detail.change,1)}%</strong></span>}
     </div>
     <p className="fenix-perf-muted">As médias são calculadas pela mesma função usada no aplicativo do motorista. O total de abastecimentos corresponde aos registros atribuídos ao motorista; a distância considera somente os intervalos válidos para média.</p>
    </section>}
   </>}
  </div>
 </details>;
}
