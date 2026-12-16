// Cálculo compartilhado entre Abastecimentos e Relatórios, preservando a regra original da frota.
// Cada tipo de combustível é apurado separadamente. ARLA usa apenas registros de ARLA em km/L.
const fuelingTime=record=>record.fueling_at||record.created_at;
function tankStatus(record){
 if(['full','partial','unknown','assumed_full','assumed_partial'].includes(record?.tank_fill_status))return record.tank_fill_status;
 return record?.full_tank?'full':'partial';
}
// A exclusão de médias é exclusivamente manual e registrada pelo administrador.
// O alerta de consumo fora do padrão é independente: nunca exclui automaticamente.
function excludeFromAdjustedFuelAverage(plate,record,km,liters){
 return record?.exclude_from_adjusted_average===true;
}
// ÚNICA regra de ciclos do painel administrativo: mesma referência para
// cartões históricos, últimos abastecimentos, evolução mensal e histórico completo.
// Motoristas continuam com médias próprias apuradas no servidor por driver_id.
export function calculateFleetFuelIntervals(fuelings,vehicles){
 const groups=new Map(),types=new Set(['Diesel S10','Diesel S500','Gasolina','Etanol','GNV']);
 for(const record of fuelings){
  if(!types.has(record.fuel_type))continue;
  const odometer=Number(record.odometer),liters=Number(record.liters);
  if(record.deleted_at||record.odometer==null||record.liters==null||!Number.isFinite(odometer)||!Number.isFinite(liters))continue;
  const key=String(record.vehicle_id)+'|'+record.fuel_type;
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(record);
 }
 const intervals=[];
 for(const records of groups.values()){
  const sorted=records.slice().sort((a,b)=>Number(a.odometer)-Number(b.odometer)
   ||new Date(fuelingTime(a))-new Date(fuelingTime(b))||String(a.id).localeCompare(String(b.id)));
  const confirmed=sorted.filter(f=>tankStatus(f)==='full');
  const anchors=confirmed.length>=2?confirmed:sorted;
  const estimated=confirmed.length<2;
  const vehicle=vehicles.find(v=>v.id===sorted[0].vehicle_id);
  for(let i=1;i<anchors.length;i++){
   const prior=Number(anchors[i-1].odometer),current=Number(anchors[i].odometer);
   if(!(current>prior))continue;
   const distance=current-prior;
   const liters=sorted.filter(f=>Number(f.odometer)>prior&&Number(f.odometer)<=current)
    .reduce((sum,f)=>sum+Number(f.liters||0),0);
   if(!(liters>0))continue;
   const record=anchors[i],average=distance/liters;
   if(!Number.isFinite(average))continue;
   intervals.push({
    id:String(record.id),vehicleId:record.vehicle_id,fuelType:record.fuel_type,
    date:fuelingTime(record),distance,liters,average,
    unit:record.fuel_type==='GNV'?'km/m³':'km/L',
    estimated,excluded:excludeFromAdjustedFuelAverage(vehicle?.plate||record.vehicles?.plate,record,distance,liters)
   });
  }
 }
 // ARLA: cada abastecimento usa o hodômetro do ARLA anterior do mesmo veículo
 // e divide a distância somente pelos litros lançados no ARLA atual.
 // Tanque cheio e abastecimentos de diesel não interferem nessa média.
 const arlaByVehicle=new Map();
 for(const record of fuelings){
  if(record.deleted_at||record.fuel_type!=='Arla-32')continue;
  const km=Number(record.odometer),liters=Number(record.liters);
  if(record.odometer==null||record.liters==null||!Number.isFinite(km)||!Number.isFinite(liters)||liters<=0)continue;
  const key=String(record.vehicle_id);
  if(!arlaByVehicle.has(key))arlaByVehicle.set(key,[]);
  arlaByVehicle.get(key).push(record);
 }
 for(const records of arlaByVehicle.values()){
  const sorted=records.slice().sort((a,b)=>new Date(fuelingTime(a))-new Date(fuelingTime(b))
   ||String(a.id).localeCompare(String(b.id)));
  for(let i=1;i<sorted.length;i++){
   const record=sorted[i],prior=sorted[i-1];
   const distance=Number(record.odometer)-Number(prior.odometer);
   const liters=Number(record.liters);
   if(!(distance>0))continue;
   intervals.push({
    id:String(record.id),vehicleId:record.vehicle_id,fuelType:'Arla-32',
    date:fuelingTime(record),distance,liters,average:distance/liters,
    unit:'km/L',estimated:false,
    excluded:record.exclude_from_adjusted_average===true
   });
  }
 }
 return intervals;
}

export function calculateFleetFuelAverages(fuelings,vehicles){

    const distanceFuelTypes=['Diesel S10','Diesel S500','Gasolina','Etanol','GNV'];
    const vehicleIds=[...new Set(fuelings.map(f=>f.vehicle_id))];
    const results=[];
    const allIntervals=calculateFleetFuelIntervals(fuelings,vehicles);
    for(const vehicleId of vehicleIds){
      const vehicle=vehicles.find(v=>v.id===vehicleId);
      const records=fuelings.filter(f=>f.vehicle_id===vehicleId).slice().sort((a,b)=>new Date(fuelingTime(a))-new Date(fuelingTime(b)));
      for(const fuelType of distanceFuelTypes){
        const fuelRecords=records.filter(f=>f.fuel_type===fuelType);
        const cycles=allIntervals.filter(x=>x.vehicleId===vehicleId&&x.fuelType===fuelType);
        let totalKm=0,totalLiters=0,adjustedKm=0,adjustedLiters=0,excludedIntervals=0;
        for(const cycle of cycles){
          totalKm+=cycle.distance;totalLiters+=cycle.liters;
          if(cycle.excluded)excludedIntervals++;
          else{adjustedKm+=cycle.distance;adjustedLiters+=cycle.liters;}
        }
        const rawAverage=totalLiters>0?totalKm/totalLiters:null;
        const adjustedAverage=excludedIntervals>0&&adjustedLiters>0?adjustedKm/adjustedLiters:null;
        if(fuelRecords.length)results.push({
          vehicleId,plate:vehicle?.plate||records[0]?.vehicles?.plate||'Veículo',
          model:vehicle?.model||records[0]?.vehicles?.model||'',
          fuelType,kind:fuelType==='GNV'?'gnv':'distanceFuel',
          average:adjustedAverage??(excludedIntervals===cycles.length?null:rawAverage),
          rawAverage,intervals:cycles.length,estimated:cycles.some(c=>c.estimated),
          excludedIntervals,adjustedAverage
        });
      }
      const arlaCycles=allIntervals.filter(x=>x.vehicleId===vehicleId&&x.fuelType==='Arla-32');
      const validArla=arlaCycles.filter(x=>!x.excluded);
      const arlaKm=validArla.reduce((sum,x)=>sum+x.distance,0);
      const arlaLiters=validArla.reduce((sum,x)=>sum+x.liters,0);
      if(arlaCycles.length&&arlaLiters>0)results.push({
        vehicleId,plate:vehicle?.plate||'Veículo',model:vehicle?.model||'',
        fuelType:'Arla-32',kind:'arla',estimated:false,average:arlaKm/arlaLiters,
        intervals:validArla.length,excludedIntervals:arlaCycles.length-validArla.length
      });
    }
    return results.filter(r=>r.average!==null&&Number.isFinite(r.average)&&r.intervals>0);
}
