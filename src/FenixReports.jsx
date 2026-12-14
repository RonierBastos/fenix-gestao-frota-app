import React,{useCallback,useEffect,useMemo,useState} from 'react';
import {CalendarDays,Download,Printer,RefreshCw,Truck,Fuel,Wrench,BarChart3,AlertCircle} from 'lucide-react';
import './FenixReports.css';
import {calculateFleetFuelAverages} from './fenix-fuel-averages.js';

const money=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const number=(v,d=0)=>Number(v||0).toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d});
const currentMonth=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')};
const monthRange=month=>{
 const [y,m]=month.split('-').map(Number);
 return {start:month+'-01',end:y+'-'+String(m).padStart(2,'0')+'-'+String(new Date(y,m,0).getDate()).padStart(2,'0')};
};
const localDay=date=>{
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(date));
 const get=kind=>parts.find(p=>p.type===kind)?.value||'';
 return get('year')+'-'+get('month')+'-'+get('day');
};
const dateLabel=iso=>iso?iso.slice(8,10)+'/'+iso.slice(5,7)+'/'+iso.slice(0,4):'—';
const numeric=v=>Number(v||0);
const fuelName=v=>/arla/i.test(String(v||''))?'ARLA 32':String(v||'Combustível');
const arla=v=>/arla/i.test(String(v||''));
const filled=f=>['full','assumed_full'].includes(f.tank_fill_status)||(f.tank_fill_status==null&&f.full_tank===true);
const confirmed=f=>f.tank_fill_status==='full'||(f.tank_fill_status==null&&f.full_tank===true);
const presumed=f=>f.tank_fill_status==='assumed_full';
const isTankFull=(f,estimated)=>confirmed(f)||(estimated&&presumed(f));
const sortByDate=(a,b)=>new Date(a.fueling_at||a.created_at)-new Date(b.fueling_at||b.created_at)||numeric(a.odometer)-numeric(b.odometer);
const csvValue=value=>{
 const raw=String(value??'');
 // Protege a abertura de CSV em planilhas contra fórmulas em textos de cadastro.
 const safe=/^[\s]*[=+@-]/.test(raw)&&isNaN(Number(raw))?"'"+raw:raw;
 return '"'+safe.replaceAll('"','""')+'"';
};
const makeCsv=rows=>rows.map(line=>line.map(csvValue).join(';')).join('\r\n');
function downloadCsv(name,rows){
 const blob=new Blob(['\ufeff'+makeCsv(rows)],{type:'text/csv;charset=utf-8;'});
 const url=URL.createObjectURL(blob),anchor=document.createElement('a');
 anchor.href=url;anchor.download=name;document.body.appendChild(anchor);anchor.click();anchor.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function fetchAll(makeQuery){
 const records=[];
 for(let from=0;from<30000;from+=500){
  const {data,error}=await makeQuery().range(from,from+499);
  if(error)throw error;
  records.push(...(data||[]));
  if(!data||data.length<500)return records;
 }
 throw new Error('O período possui mais de 30 mil registros. Selecione um intervalo menor.');
}
function safeFuelAverage(fuels,plate,start,end,estimated=false){
 // Inclui o abastecimento cheio imediatamente anterior ao período, se existir.
 // Só contabiliza intervalos que se encerram dentro do período selecionado.
 const entries=fuels.filter(f=>!arla(f.fuel_type)).slice().sort(sortByDate);
 let previous=null,intermediateLiters=0,validLiters=0,km=0,intervals=0,excluded=0;
 const normalized=String(plate||'').replace(/[^A-Z0-9]/gi,'').toUpperCase();
 for(const f of entries){
  const day=localDay(f.fueling_at||f.created_at);
  if(day>end)break;
  if(isTankFull(f,estimated)){
   if(previous){
    const distance=numeric(f.odometer)-numeric(previous.odometer);
    const qty=intermediateLiters+numeric(f.liters);
    if(distance>0&&qty>0&&day>=start){
     const average=distance/qty;
     const disallowed=Boolean(f.exclude_from_adjusted_average)||
      (normalized==='SQZ0G45'&&average>15);
     if(disallowed)excluded++;
     else{km+=distance;validLiters+=qty;intervals++}
    }
   }
   previous=f;intermediateLiters=0;
  }else if(previous){
   intermediateLiters+=numeric(f.liters);
  }
 }
 return {average:intervals&&validLiters>0?km/validLiters:null,km,liters:validLiters,intervals,excluded,estimated};
}
function makeReport(fuelings,maintenance,vehicles,fuelingHistory,start,end){
 const byVehicle=vehicles.map(vehicle=>{
  const fuel=fuelings.filter(f=>f.vehicle_id===vehicle.id);
  const services=maintenance.filter(r=>r.vehicle_id===vehicle.id);
  const regularFuel=fuel.filter(f=>!arla(f.fuel_type)),additive=fuel.filter(f=>arla(f.fuel_type));
  const partCosts=services.reduce((sum,r)=>sum+(r.fenix_maintenance_record_items||[]).reduce((acc,item)=>acc+numeric(item.cost),0),0);
  const labor=services.reduce((sum,r)=>sum+numeric(r.labor_cost),0);
  const kmMarkers=[...regularFuel.map(f=>numeric(f.odometer)),...services.map(r=>numeric(r.odometer))].filter(k=>k>0);
  const difference=kmMarkers.length>1?Math.max(0,Math.max(...kmMarkers)-Math.min(...kmMarkers)):null;
  return {vehicle,regularFuel,additive,services,partCosts,labor,
   fuelCost:regularFuel.reduce((sum,f)=>sum+numeric(f.total_amount),0),
   arlaCost:additive.reduce((sum,f)=>sum+numeric(f.total_amount),0),
   fuelLiters:regularFuel.reduce((sum,f)=>sum+numeric(f.liters),0),
   arlaLiters:additive.reduce((sum,f)=>sum+numeric(f.liters),0),
   avg:safeFuelAverage(fuelingHistory.filter(f=>f.vehicle_id===vehicle.id),vehicle.plate,start,end),
   avgEstimated:safeFuelAverage(fuelingHistory.filter(f=>f.vehicle_id===vehicle.id),vehicle.plate,start,end,true),
   kmDifference:difference};
 });
 return byVehicle;
}
export default function FenixReports({client,vehicles,allowed=true}){
 const [month,setMonth]=useState(currentMonth);
 const [mode,setMode]=useState('month');
 const [year,setYear]=useState(()=>String(new Date().getFullYear()));
 const [period,setPeriod]=useState(()=>monthRange(currentMonth()));
 const annualRange=y=>({start:y+'-01-01',end:y+'-12-31'});
 const [vehicleId,setVehicleId]=useState('all');
 const [fuelings,setFuelings]=useState([]),[maintenance,setMaintenance]=useState([]),[fuelingHistory,setFuelingHistory]=useState([]);
 const [loading,setLoading]=useState(false),[error,setError]=useState(''),[lastLoaded,setLastLoaded]=useState(null);
 const [refreshKey,setRefreshKey]=useState(0),[details,setDetails]=useState('maintenance');
 const [limit,setLimit]=useState(20);
 const load=useCallback(async()=>{
  if(!client||!allowed)return;
  if(!period.start||!period.end||period.start>period.end){setError('Informe um período válido.');return}
  setLoading(true);setError('');
  try{
   const [history,m]=await Promise.all([
    fetchAll(()=>client.from('fuelings')
     .select('id,vehicle_id,odometer,liters,total_amount,fuel_type,full_tank,tank_fill_status,exclude_from_adjusted_average,fueling_at,created_at,station')
     .is('deleted_at',null)
     .order('fueling_at',{ascending:false}).order('id')),
    fetchAll(()=>client.from('fenix_maintenance_records')
     .select('id,vehicle_id,performed_on,odometer,workshop,labor_cost,notes,fenix_maintenance_record_items(id,item_id,cost,purchase_location,notes)')
     .gte('performed_on',period.start).lte('performed_on',period.end)
     .order('performed_on',{ascending:false}).order('id'))
   ]);
   const f=history.filter(item=>{
    const day=localDay(item.fueling_at||item.created_at);
    return day>=period.start&&day<=period.end;
   });
   setFuelings(f);setFuelingHistory(history);setMaintenance(m);setLastLoaded(new Date());
  }catch(err){setError('Não foi possível carregar os relatórios: '+(err?.message||'erro desconhecido'))}
  finally{setLoading(false)}
 },[client,allowed,period.start,period.end,refreshKey]);
 useEffect(()=>{load()},[load]);
 useEffect(()=>{setLimit(20)},[vehicleId,details,period.start,period.end]);
 const all=useMemo(()=>makeReport(fuelings,maintenance,vehicles,fuelingHistory,period.start,period.end),[fuelings,maintenance,vehicles,fuelingHistory,period.start,period.end]);
 const selected=useMemo(()=>all.filter(r=>vehicleId==='all'||r.vehicle.id===vehicleId),[all,vehicleId]);
 const sum=key=>selected.reduce((total,r)=>total+numeric(r[key]),0);
 const costFuel=sum('fuelCost'),costArla=sum('arlaCost'),parts=sum('partCosts'),labor=sum('labor');
 const allFuel=selected.flatMap(r=>r.regularFuel.map(f=>({...f,plate:r.vehicle.plate,kind:'fuel',date:localDay(f.fueling_at||f.created_at)})));
 const allArla=selected.flatMap(r=>r.additive.map(f=>({...f,plate:r.vehicle.plate,kind:'arla',date:localDay(f.fueling_at||f.created_at)})));
 const allMaintenance=selected.flatMap(r=>r.services.map(service=>({...service,plate:r.vehicle.plate,kind:'maintenance',date:service.performed_on,
  partCost:(service.fenix_maintenance_record_items||[]).reduce((total,i)=>total+numeric(i.cost),0)})));
 const timeline=[...allFuel,...allArla,...allMaintenance].sort((a,b)=>b.date.localeCompare(a.date));
 const total=costFuel+costArla+parts+labor;
 const averages=selected.filter(r=>r.avg.intervals>0);
 const weightedLiters=averages.reduce((acc,r)=>acc+r.avg.liters,0);
 const weightedKm=averages.reduce((acc,r)=>acc+r.avg.km,0);
 const confirmedAverage=weightedLiters?weightedKm/weightedLiters:null;
 const estimatedTotals=selected.reduce((acc,r)=>({km:acc.km+r.avgEstimated.km,liters:acc.liters+r.avgEstimated.liters,intervals:acc.intervals+r.avgEstimated.intervals}),{km:0,liters:0,intervals:0});
 const avg=confirmedAverage??(estimatedTotals.liters?estimatedTotals.km/estimatedTotals.liters:null);
 const isEstimated=confirmedAverage==null&&avg!=null;
 // Mesma média histórica que aparece em Abastecimentos: uma única implementação,
 // sem confundir o histórico do caminhão com o consumo do período financeiro.
 const historicalAverages=useMemo(()=>calculateFleetFuelAverages(fuelingHistory,vehicles),[fuelingHistory,vehicles]);
 const historicalByVehicle=useMemo(()=>{
  const mapped=new Map();
  for(const value of historicalAverages){
   if(value.kind==='arla')continue;
   const rows=mapped.get(value.vehicleId)||[];
   rows.push(value);
   mapped.set(value.vehicleId,rows);
  }
  return mapped;
 },[historicalAverages]);
 const referenceForVehicle=r=>{
  const rows=historicalByVehicle.get(r.vehicle.id)||[];
  return rows.find(item=>item.fuelType===r.vehicle.fuel)||rows.find(item=>item.kind!=='gnv')||rows[0]||null;
 };
 const perTruckAverage=r=>referenceForVehicle(r)?.average??null;
 const monthly=useMemo(()=>{
  const keys=[];
  const start=new Date(period.start+'T12:00:00'),end=new Date(period.end+'T12:00:00');
  if(Number.isNaN(start.getTime())||Number.isNaN(end.getTime()))return [];
  const pointer=new Date(start.getFullYear(),start.getMonth(),1);
  for(let index=0;pointer<=end&&index<36;index++,pointer.setMonth(pointer.getMonth()+1)){
   const key=pointer.getFullYear()+'-'+String(pointer.getMonth()+1).padStart(2,'0');
   const rows=allFuel.filter(f=>f.date.startsWith(key));
   const arlaRows=allArla.filter(f=>f.date.startsWith(key));
   const maintRows=allMaintenance.filter(f=>f.date.startsWith(key));
   keys.push({key,label:pointer.toLocaleDateString('pt-BR',{month:'short',year:mode==='year'?undefined:'numeric'}),
    fuel:rows.reduce((x,f)=>x+numeric(f.total_amount),0),
    arla:arlaRows.reduce((x,f)=>x+numeric(f.total_amount),0),
    maintenance:maintRows.reduce((x,m)=>x+m.partCost+numeric(m.labor_cost),0)});
  }
  return keys;
 },[allFuel,allArla,allMaintenance,period.start,period.end,mode]);

 // Histórico de despesas agrupado por caminhão e mês, sempre sobre os registros
 // já filtrados por data e por veículo. Não usa abastecimentos de fora do período.
 const expenseHistoryByVehicle=useMemo(()=>selected.map(row=>{
  const months=new Map();
  const ensureMonth=key=>{
   if(!months.has(key))months.set(key,{key,fuel:0,arla:0,parts:0,labor:0,total:0});
   return months.get(key);
  };
  for(const fueling of row.regularFuel){
   const key=localDay(fueling.fueling_at||fueling.created_at).slice(0,7);
   ensureMonth(key).fuel+=numeric(fueling.total_amount);
  }
  for(const additive of row.additive){
   const key=localDay(additive.fueling_at||additive.created_at).slice(0,7);
   ensureMonth(key).arla+=numeric(additive.total_amount);
  }
  for(const service of row.services){
   const key=String(service.performed_on||'').slice(0,7);
   const item=ensureMonth(key);
   item.parts+=(service.fenix_maintenance_record_items||[]).reduce((n,part)=>n+numeric(part.cost),0);
   item.labor+=numeric(service.labor_cost);
  }
  const history=[...months.values()].map(month=>({
   ...month,total:month.fuel+month.arla+month.parts+month.labor
  })).sort((a,b)=>a.key.localeCompare(b.key));
  return {vehicle:row.vehicle,history,total:history.reduce((n,month)=>n+month.total,0)};
 }),[selected]);
 const expenseHistoryMax=Math.max(1,...expenseHistoryByVehicle.map(row=>row.total));
 const chartMax=Math.max(1,...monthly.map(m=>m.fuel+m.arla+m.maintenance));
 const exportSummary=()=>downloadCsv('fenix-resumo-'+period.start+'-'+period.end+'.csv',[
  ['Placa','Modelo','Abastecimentos','Litros combustível','Combustível (R$)','ARLA (L)','ARLA (R$)','Manutenções','Peças (R$)','Mão de obra (R$)','Total (R$)','Consumo histórico km/L','Intervalos válidos'],
  ...selected.map(r=>[r.vehicle.plate,r.vehicle.model,r.regularFuel.length,r.fuelLiters.toFixed(2),r.fuelCost.toFixed(2),
   r.arlaLiters.toFixed(2),r.arlaCost.toFixed(2),r.services.length,r.partCosts.toFixed(2),r.labor.toFixed(2),
   (r.fuelCost+r.arlaCost+r.partCosts+r.labor).toFixed(2),perTruckAverage(r)?.toFixed(2)||'',r.avg.intervals||r.avgEstimated.intervals])
 ]);
 const exportDetails=()=>downloadCsv('fenix-lancamentos-'+period.start+'-'+period.end+'.csv',[
  ['Data','Caminhão','Tipo','Descrição','Hodômetro','Litros','Peças (R$)','Mão de obra (R$)','Total (R$)'],
  ...timeline.map(row=>row.kind==='maintenance'?
   [dateLabel(row.date),row.plate,'Manutenção',row.workshop||'Não informada',row.odometer,'',row.partCost.toFixed(2),numeric(row.labor_cost).toFixed(2),(row.partCost+numeric(row.labor_cost)).toFixed(2)]:
   [dateLabel(row.date),row.plate,row.kind==='arla'?'ARLA':'Abastecimento',row.fuel_type+' — '+(row.station||'Posto não informado'),
    row.odometer,numeric(row.liters).toFixed(2),'','',numeric(row.total_amount).toFixed(2)])
 ]);
 const exportPrint=()=>window.print();
 const displayAverage=r=>perTruckAverage(r)==null?'—':number(perTruckAverage(r),2);
 if(!allowed)return <section className="content"><p>Você não possui permissão para consultar os relatórios.</p></section>;
 return <section className="content fenix-report">
  <div className="page-heading fenix-report-heading"><div><p className="eyebrow">ANÁLISE OPERACIONAL</p><h1>Relatórios da frota</h1>
   <p className="muted">Custos de abastecimentos e manutenções com base nos lançamentos registrados no sistema.</p></div>
   <div className="fenix-report-header-actions">
    <button type="button" className="secondary" disabled={loading} onClick={()=>setRefreshKey(k=>k+1)}><RefreshCw size={16}/> Atualizar</button>
    <button type="button" className="secondary" onClick={exportPrint}><Printer size={16}/> Imprimir / PDF</button>
   </div>
  </div>
  <div className="panel fenix-report-filter">
   <label>Visualização<select value={mode} onChange={e=>{
    const next=e.target.value;setMode(next);
    if(next==='month')setPeriod(monthRange(month));
    if(next==='year')setPeriod(annualRange(year));
   }}>
    <option value="month">Mensal</option><option value="year">Ano inteiro</option><option value="custom">Período personalizado</option>
   </select></label>
   {mode==='month'&&<label>Mês de referência<input type="month" value={month} onChange={e=>{
    setMonth(e.target.value);if(e.target.value)setPeriod(monthRange(e.target.value));
   }}/></label>}
   {mode==='year'&&<label>Ano de referência<select value={year} onChange={e=>{
    setYear(e.target.value);setPeriod(annualRange(e.target.value));
   }}>{Array.from({length:8},(_,i)=>String(new Date().getFullYear()+1-i)).map(y=><option key={y} value={y}>{y}</option>)}</select></label>}
   {mode==='custom'&&<>
    <label>Data inicial<input type="date" value={period.start} onChange={e=>setPeriod(p=>({...p,start:e.target.value}))}/></label>
    <label>Data final<input type="date" value={period.end} onChange={e=>setPeriod(p=>({...p,end:e.target.value}))}/></label>
   </>}
   <label>Caminhão<select value={vehicleId} onChange={e=>setVehicleId(e.target.value)}>
    <option value="all">Toda a frota</option>{vehicles.map(v=><option key={v.id} value={v.id}>{v.plate} · {v.model}</option>)}
   </select></label>
  </div>
  {error&&<div className="fenix-report-error" role="alert"><AlertCircle size={16}/>{error}</div>}
  <div className="fenix-report-subtitle">
   <span><CalendarDays size={15}/> {dateLabel(period.start)} a {dateLabel(period.end)}</span>
   {loading?<span>Carregando dados...</span>:<span>{lastLoaded?'Atualizado '+lastLoaded.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):'Sem atualização'}</span>}
  </div>
  <div className="fenix-report-metrics">
   <article><small>Despesas registradas</small><strong>{money(total)}</strong><span>Combustível + ARLA + manutenção</span></article>
   <article><small>Combustível</small><strong>{money(costFuel)}</strong><span>{number(sum('fuelLiters'),2)} L · {allFuel.length} registros</span></article>
   <article><small>ARLA 32</small><strong>{money(costArla)}</strong><span>{number(sum('arlaLiters'),2)} L · {allArla.length} registros</span></article>
   <article><small>Manutenções</small><strong>{money(parts+labor)}</strong><span>{allMaintenance.length} serviços · peças {money(parts)} · mão de obra {money(labor)}</span></article>
   <article><small>{isEstimated?'Consumo estimado no período':'Consumo confirmado no período'}</small><strong>{avg==null?'—':number(avg,2)+' km/L'}</strong><span>{isEstimated?'Baseado em tanques cheios presumidos do histórico · '+estimatedTotals.intervals+' intervalos':avg==null?'Sem intervalos entre tanques cheios disponíveis':averages.reduce((x,r)=>x+r.avg.intervals,0)+' intervalos confirmados'}</span></article>
  </div>
  <div className="fenix-report-charts">
   <section className="panel fenix-report-graph"><h2>Evolução mensal das despesas</h2><p className="muted">Combustível, ARLA e manutenção no período selecionado.</p>
    <div className="fenix-report-chart-legend"><span><i className="fuel"/> Combustível</span><span><i className="arla"/> ARLA</span><span><i className="maintenance"/> Manutenção</span></div>
    <div className="fenix-report-columns">{monthly.map(m=><div className="fenix-report-column" key={m.key} title={m.label+' · '+money(m.fuel+m.arla+m.maintenance)}>
     <div className="fenix-report-stacked" style={{height:'180px'}}>
      <div className="maintenance" style={{height:(m.maintenance/chartMax*100)+'%'}}/>
      <div className="arla" style={{height:(m.arla/chartMax*100)+'%'}}/>
      <div className="fuel" style={{height:(m.fuel/chartMax*100)+'%'}}/>
     </div><small>{m.label}</small></div>)}</div>
   </section>
   <section className="panel fenix-report-graph"><h2>Distribuição dos custos</h2><p className="muted">Participação de cada categoria no total de despesas.</p>
    <div className="fenix-report-cost-bars">{[['Combustível',costFuel,'fuel'],['ARLA 32',costArla,'arla'],['Peças',parts,'maintenance'],['Mão de obra',labor,'labor']].map(([label,value,color])=>
     <div className="fenix-report-cost-row" key={label}><div><b>{label}</b><span>{money(value)} · {total?number(value/total*100,1):'0'}%</span></div>
      <div className="fenix-report-bar-track"><i className={color} style={{width:(total?value/total*100:0)+'%'}}/></div></div>)}</div>
   </section>
   <section className="panel fenix-report-graph fenix-report-consumption">
    <div className="fenix-report-comparison-heading"><span className="fenix-report-comparison-icon consumption"><Fuel size={20}/></span><div><h2>Consumo histórico por caminhão</h2><p className="muted">Média geral em km/L, igual à de Abastecimentos. O caminhão selecionado acima é respeitado.</p></div></div>
    <div className="fenix-report-comparison-list">{selected.map(r=>{
     const value=perTruckAverage(r),max=Math.max(1,...selected.map(x=>perTruckAverage(x)||0));
     return <div className="fenix-report-comparison-row" key={r.vehicle.id}>
      <div className="fenix-report-comparison-label"><strong>{r.vehicle.plate}</strong><span>{value==null?'Sem média disponível':number(value,2)+' km/L'}</span></div>
      <div className="fenix-report-comparison-track"><div className="fenix-report-comparison-fill is-consumption" style={{width:(value==null?0:value/max*100)+'%'}}/></div>
     </div>
    })}</div>
    <small className="fenix-report-comparison-note">Média histórica do caminhão: não muda com o filtro de datas, somente com a seleção de veículo.</small>
   </section>
   <section className="panel fenix-report-graph fenix-report-maintenance-history">
    <div className="fenix-report-comparison-heading"><span className="fenix-report-comparison-icon maintenance"><Wrench size={20}/></span><div><h2>Manutenção histórica por caminhão</h2><p className="muted">Gastos com peças e mão de obra no período e nos caminhões filtrados.</p></div></div>
    <div className="fenix-report-comparison-list">{selected.map(r=>{
     const amount=r.partCosts+r.labor;
     const maximum=Math.max(1,...selected.map(x=>x.partCosts+x.labor));
     return <div className="fenix-report-comparison-row" key={r.vehicle.id}>
      <div className="fenix-report-comparison-label"><strong>{r.vehicle.plate}</strong><span>{money(amount)}</span></div>
      <div className="fenix-report-comparison-track"><div className="fenix-report-comparison-fill is-maintenance" style={{width:(amount/maximum*100)+'%'}}/></div>
      <div className="fenix-report-comparison-breakdown"><span>Peças: {money(r.partCosts)}</span><span>Mão de obra: {money(r.labor)}</span></div>
     </div>
    })}</div>
    <small className="fenix-report-comparison-note">Total de manutenção no período: <strong>{money(parts+labor)}</strong>.</small>
   </section>
  </div>
  <details className="panel fenix-report-expense-history">
   <summary className="fenix-report-expense-heading">
    <span><b>Despesa histórica por caminhão</b><small>Combustível, ARLA, peças e mão de obra, respeitando as datas e o caminhão selecionados acima.</small></span>
    <span className="fenix-report-expense-hint">Abrir histórico</span>
   </summary>
   <div className="fenix-report-expense-content">
    <p className="muted">Período: {dateLabel(period.start)} a {dateLabel(period.end)} · {vehicleId==='all'?'Toda a frota':selected[0]?.vehicle.plate||'Caminhão selecionado'}.</p>
    {expenseHistoryByVehicle.every(row=>row.total===0)?
     <p className="fenix-report-empty-expense">Nenhuma despesa registrada para os filtros selecionados.</p>:
     <>
      <div className="fenix-report-expense-comparison">
       {expenseHistoryByVehicle.filter(row=>row.total>0).map(row=><div className="fenix-report-cost-row" key={row.vehicle.id}>
        <div><b>{row.vehicle.plate}</b><span>{money(row.total)} · {total>0?number(row.total/total*100,1):'0'}% das despesas filtradas</span></div>
        <div className="fenix-report-bar-track"><i className="fuel" style={{width:(row.total/expenseHistoryMax*100)+'%'}}/></div>
       </div>)}
      </div>
      <div className="fenix-report-expense-vehicle-list">
       {expenseHistoryByVehicle.filter(row=>row.history.length>0).map(row=><section className="fenix-report-expense-vehicle" key={row.vehicle.id}>
        <div className="fenix-report-expense-vehicle-title"><strong><Truck size={17}/>{row.vehicle.plate}</strong><span>{money(row.total)} no período</span></div>
        <div className="table-wrap"><table>
         <thead><tr><th>MÊS</th><th>COMBUSTÍVEL</th><th>ARLA</th><th>PEÇAS</th><th>MÃO DE OBRA</th><th>TOTAL</th></tr></thead>
         <tbody>{row.history.map(month=><tr key={month.key}>
          <td>{new Date(month.key+'-01T12:00:00').toLocaleDateString('pt-BR',{month:'short',year:'numeric'})}</td>
          <td>{money(month.fuel)}</td><td>{money(month.arla)}</td><td>{money(month.parts)}</td><td>{money(month.labor)}</td><td><b>{money(month.total)}</b></td>
         </tr>)}</tbody>
        </table></div>
       </section>)}
      </div>
     </>}
   </div>
  </details>
  <div className="panel fenix-report-section">
   <div className="fenix-report-section-head"><div><h2>Resultado por caminhão</h2><p className="muted">Despesas no período selecionado e média histórica, igual à de Abastecimentos.</p></div>
    <button type="button" className="secondary" onClick={exportSummary}><Download size={16}/> Exportar CSV</button>
   </div>
   <div className="table-wrap"><table><thead><tr><th>CAMINHÃO</th><th>COMBUSTÍVEL</th><th>ARLA</th><th>PEÇAS</th><th>MÃO DE OBRA</th><th>TOTAL</th><th>MÉDIA HISTÓRICA km/L</th></tr></thead>
    <tbody>{selected.map(r=><tr key={r.vehicle.id}><td><b>{r.vehicle.plate}</b><small>{r.vehicle.model}</small></td><td>{money(r.fuelCost)}<small>{number(r.fuelLiters,2)} L</small></td><td>{money(r.arlaCost)}</td>
     <td>{money(r.partCosts)}</td><td>{money(r.labor)}</td><td><b>{money(r.fuelCost+r.arlaCost+r.partCosts+r.labor)}</b></td>
     <td>{displayAverage(r)}<small>{referenceForVehicle(r)?.fuelType||'Sem histórico suficiente'}</small></td></tr>)}
     {!selected.length&&<tr><td colSpan={7}>Nenhum caminhão disponível.</td></tr>}
    </tbody></table></div>
  </div>
  <div className="panel fenix-report-section">
   <div className="fenix-report-section-head"><div><h2>Lançamentos do período</h2><p className="muted">Histórico financeiro resumido dos abastecimentos e serviços realizados.</p></div>
    <button type="button" className="secondary" onClick={exportDetails}><Download size={16}/> Exportar CSV</button>
   </div>
   <div className="fenix-report-tabs">
    {[[ 'maintenance','Manutenções',allMaintenance.length],[ 'fuel','Abastecimentos',allFuel.length],[ 'arla','ARLA 32',allArla.length]].map(([key,label,count])=>
     <button type="button" key={key} aria-pressed={details===key} className={details===key?'active':''} onClick={()=>setDetails(key)}>{label} <small>{count}</small></button>)}
   </div>
   <div className="table-wrap"><table><thead><tr>{details==='maintenance'?
    <><th>DATA</th><th>CAMINHÃO</th><th>OFICINA / RESPONSÁVEL</th><th>KM</th><th>PEÇAS</th><th>MÃO DE OBRA</th><th>TOTAL</th></>:
    <><th>DATA</th><th>CAMINHÃO</th><th>COMBUSTÍVEL</th><th>KM</th><th>LITROS</th><th>VALOR</th></>}</tr></thead>
    <tbody>{(details==='maintenance'?allMaintenance:details==='arla'?allArla:allFuel).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,limit).map(r=>
     <tr key={r.id}>{details==='maintenance'?
      <><td>{dateLabel(r.date)}</td><td>{r.plate}</td><td>{r.workshop||'—'}</td><td>{number(r.odometer)}</td><td>{money(r.partCost)}</td><td>{money(r.labor_cost)}</td><td><b>{money(r.partCost+numeric(r.labor_cost))}</b></td></>:
      <><td>{dateLabel(r.date)}</td><td>{r.plate}</td><td>{fuelName(r.fuel_type)}<small>{r.station||'—'}</small></td><td>{number(r.odometer)}</td><td>{number(r.liters,2)}</td><td><b>{money(r.total_amount)}</b></td></>}</tr>)}
      {!(details==='maintenance'?allMaintenance:details==='arla'?allArla:allFuel).length&&<tr><td colSpan={7}>Nenhum lançamento nesse período.</td></tr>}</tbody></table></div>
   {(details==='maintenance'?allMaintenance:details==='arla'?allArla:allFuel).length>limit&&
    <button type="button" className="secondary fenix-report-more" onClick={()=>setLimit(n=>n+20)}>Mostrar mais 20 lançamentos</button>}
  </div>
  <p className="muted fenix-report-notes"><BarChart3 size={15}/> A média histórica por caminhão usa exatamente a mesma regra da aba Abastecimentos, independentemente do filtro de datas. O indicador de consumo médio no período considera somente os intervalos do intervalo selecionado e, portanto, pode ser diferente da média histórica. Valores são despesas registradas, não faturamento ou lucro.</p>
 </section>;
}
