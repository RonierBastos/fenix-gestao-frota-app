import React,{useCallback,useEffect,useMemo,useState} from 'react';
import {CalendarDays,Download,Printer,RefreshCw,Truck,Fuel,Wrench,BarChart3,AlertCircle} from 'lucide-react';
import './FenixReports.css';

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
function safeFuelAverage(fuels,plate){
 // Média somente nos intervalos entre abastecimentos com tanque cheio CONFIRMADO.
 // Somar litros dos abastecimentos intermediários; ARLA não participa.
 const entries=fuels.filter(f=>!arla(f.fuel_type)).slice().sort(sortByDate);
 let previous=null,intermediateLiters=0,validLiters=0,km=0,intervals=0,excluded=0;
 const normalized=String(plate||'').replace(/[^A-Z0-9]/gi,'').toUpperCase();
 for(const f of entries){
  if(confirmed(f)){
   if(previous){
    const distance=numeric(f.odometer)-numeric(previous.odometer);
    const qty=intermediateLiters+numeric(f.liters);
    if(distance>0&&qty>0){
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
 return {average:intervals&&validLiters>0?km/validLiters:null,km,liters:validLiters,intervals,excluded};
}
function makeReport(fuelings,maintenance,vehicles){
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
   avg:safeFuelAverage(fuel,vehicle.plate),kmDifference:difference};
 });
 return byVehicle;
}
export default function FenixReports({client,vehicles,allowed=true}){
 const [month,setMonth]=useState(currentMonth);
 const [period,setPeriod]=useState(()=>monthRange(currentMonth()));
 const [vehicleId,setVehicleId]=useState('all');
 const [fuelings,setFuelings]=useState([]),[maintenance,setMaintenance]=useState([]);
 const [loading,setLoading]=useState(false),[error,setError]=useState(''),[lastLoaded,setLastLoaded]=useState(null);
 const [refreshKey,setRefreshKey]=useState(0),[details,setDetails]=useState('maintenance');
 const [limit,setLimit]=useState(20);
 const load=useCallback(async()=>{
  if(!client||!allowed)return;
  if(!period.start||!period.end||period.start>period.end){setError('Informe um período válido.');return}
  setLoading(true);setError('');
  try{
   const [f,m]=await Promise.all([
    fetchAll(()=>client.from('fuelings')
     .select('id,vehicle_id,odometer,liters,total_amount,fuel_type,full_tank,tank_fill_status,exclude_from_adjusted_average,fueling_at,created_at,station')
     .is('deleted_at',null)
     .gte('fueling_at',period.start+'T00:00:00-03:00')
     .lte('fueling_at',period.end+'T23:59:59.999-03:00')
     .order('fueling_at',{ascending:false}).order('id')),
    fetchAll(()=>client.from('fenix_maintenance_records')
     .select('id,vehicle_id,performed_on,odometer,workshop,labor_cost,notes,fenix_maintenance_record_items(id,item_id,cost,purchase_location,notes)')
     .gte('performed_on',period.start).lte('performed_on',period.end)
     .order('performed_on',{ascending:false}).order('id'))
   ]);
   setFuelings(f);setMaintenance(m);setLastLoaded(new Date());
  }catch(err){setError('Não foi possível carregar os relatórios: '+(err?.message||'erro desconhecido'))}
  finally{setLoading(false)}
 },[client,allowed,period.start,period.end,refreshKey]);
 useEffect(()=>{load()},[load]);
 useEffect(()=>{setLimit(20)},[vehicleId,details,period.start,period.end]);
 const all=useMemo(()=>makeReport(fuelings,maintenance,vehicles),[fuelings,maintenance,vehicles]);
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
 const avg=weightedLiters?weightedKm/weightedLiters:null;
 const exportSummary=()=>downloadCsv('fenix-resumo-'+period.start+'-'+period.end+'.csv',[
  ['Placa','Modelo','Abastecimentos','Litros combustível','Combustível (R$)','ARLA (L)','ARLA (R$)','Manutenções','Peças (R$)','Mão de obra (R$)','Total (R$)','Consumo km/L','Intervalos válidos'],
  ...selected.map(r=>[r.vehicle.plate,r.vehicle.model,r.regularFuel.length,r.fuelLiters.toFixed(2),r.fuelCost.toFixed(2),
   r.arlaLiters.toFixed(2),r.arlaCost.toFixed(2),r.services.length,r.partCosts.toFixed(2),r.labor.toFixed(2),
   (r.fuelCost+r.arlaCost+r.partCosts+r.labor).toFixed(2),r.avg.average?.toFixed(2)||'',r.avg.intervals])
 ]);
 const exportDetails=()=>downloadCsv('fenix-lancamentos-'+period.start+'-'+period.end+'.csv',[
  ['Data','Caminhão','Tipo','Descrição','Hodômetro','Litros','Peças (R$)','Mão de obra (R$)','Total (R$)'],
  ...timeline.map(row=>row.kind==='maintenance'?
   [dateLabel(row.date),row.plate,'Manutenção',row.workshop||'Não informada',row.odometer,'',row.partCost.toFixed(2),numeric(row.labor_cost).toFixed(2),(row.partCost+numeric(row.labor_cost)).toFixed(2)]:
   [dateLabel(row.date),row.plate,row.kind==='arla'?'ARLA':'Abastecimento',row.fuel_type+' — '+(row.station||'Posto não informado'),
    row.odometer,numeric(row.liters).toFixed(2),'','',numeric(row.total_amount).toFixed(2)])
 ]);
 const exportPrint=()=>window.print();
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
   <label>Mês de referência<input type="month" value={month} onChange={e=>{
    setMonth(e.target.value);if(e.target.value)setPeriod(monthRange(e.target.value));
   }}/></label>
   <label>Data inicial<input type="date" value={period.start} onChange={e=>setPeriod(p=>({...p,start:e.target.value}))}/></label>
   <label>Data final<input type="date" value={period.end} onChange={e=>setPeriod(p=>({...p,end:e.target.value}))}/></label>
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
   <article><small>Consumo médio válido</small><strong>{avg==null?'—':number(avg,2)+' km/L'}</strong><span>{averages.reduce((x,r)=>x+r.avg.intervals,0)} intervalos entre tanques cheios confirmados</span></article>
  </div>
  <div className="panel fenix-report-section">
   <div className="fenix-report-section-head"><div><h2>Resultado por caminhão</h2><p className="muted">Comparativo de despesas e consumo por veículo no período selecionado.</p></div>
    <button type="button" className="secondary" onClick={exportSummary}><Download size={16}/> Exportar CSV</button>
   </div>
   <div className="table-wrap"><table><thead><tr><th>CAMINHÃO</th><th>COMBUSTÍVEL</th><th>ARLA</th><th>PEÇAS</th><th>MÃO DE OBRA</th><th>TOTAL</th><th>MÉDIA km/L</th></tr></thead>
    <tbody>{selected.map(r=><tr key={r.vehicle.id}><td><b>{r.vehicle.plate}</b><small>{r.vehicle.model}</small></td><td>{money(r.fuelCost)}<small>{number(r.fuelLiters,2)} L</small></td><td>{money(r.arlaCost)}</td>
     <td>{money(r.partCosts)}</td><td>{money(r.labor)}</td><td><b>{money(r.fuelCost+r.arlaCost+r.partCosts+r.labor)}</b></td>
     <td>{r.avg.average==null?'—':number(r.avg.average,2)}<small>{r.avg.intervals} intervalos válidos</small></td></tr>)}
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
  <p className="muted fenix-report-notes"><BarChart3 size={15}/> O consumo médio considera apenas intervalos completos entre abastecimentos com tanque cheio confirmado, somando os litros intermediários. ARLA não entra no cálculo. Intervalos assinalados como excluídos não participam; no SQZ0G45, médias superiores a 15 km/L também são descartadas. A média não deve ser confundida com a variação de hodômetro no período. Valores exibidos são despesas registradas, não faturamento nem lucro.</p>
 </section>;
}
