// Cálculo compartilhado entre Abastecimentos e Relatórios, preservando a regra original da frota.
// Cada tipo de combustível é apurado separadamente e ARLA usa L/100 km.
const fuelingTime=record=>record.fueling_at||record.created_at;
function tankStatus(record){
 if(['full','partial','unknown','assumed_full','assumed_partial'].includes(record?.tank_fill_status))return record.tank_fill_status;
 return record?.full_tank?'full':'partial';
}
function excludeFromAdjustedFuelAverage(plate,record,km,liters){
 const normalizedPlate=String(plate||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
 if(normalizedPlate!=='SQZ0G45')return false;
 return record?.exclude_from_adjusted_average===true||(km>0&&liters>0&&km/liters>15);
}
export function calculateFleetFuelAverages(fuelings,vehicles){

    const distanceFuelTypes=['Diesel S10','Diesel S500','Gasolina','Etanol','GNV'];
    const vehicleIds=[...new Set(fuelings.map(f=>f.vehicle_id))];
    const results=[];
    for(const vehicleId of vehicleIds){
      const vehicle=vehicles.find(v=>v.id===vehicleId);
      const records=fuelings.filter(f=>f.vehicle_id===vehicleId).slice().sort((a,b)=>new Date(fuelingTime(a))-new Date(fuelingTime(b)));
      for(const fuelType of distanceFuelTypes){
        const fuelRecords=records.filter(f=>f.fuel_type===fuelType);
        const validRecords=fuelRecords.filter(f=>Number.isFinite(Number(f.odometer)));
        // Os registros anteriores ao campo 'tanque cheio' foram migrados como
        // 'assumed_full'. Eles NÃO podem desaparecer quando surgem dois novos
        // abastecimentos 'full'; isso apagava a média histórica do KZS.
        const confirmedFull=validRecords.filter(f=>tankStatus(f)==='full');
        const historicalFull=validRecords.filter(f=>['full','assumed_full'].includes(tankStatus(f)));
        const estimated=confirmedFull.length<2;
        // Se não houver duas âncoras cheias (confirmadas ou históricas),
        // preservamos o cálculo estimado entre os abastecimentos disponíveis.
        const anchors=historicalFull.length>=2?historicalFull:validRecords;
        let totalKm=0,totalQuantity=0,intervals=0,adjustedKm=0,adjustedQuantity=0,excludedIntervals=0;
        for(let i=1;i<anchors.length;i++){
          const previous=Number(anchors[i-1].odometer), current=Number(anchors[i].odometer);
          const distance=current-previous;
          if(distance<=0)continue;
          const quantity=fuelRecords.filter(f=>Number(f.odometer)>previous&&Number(f.odometer)<=current).reduce((sum,f)=>sum+Number(f.liters||0),0);
          if(quantity<=0)continue;
          totalKm+=distance;totalQuantity+=quantity;intervals++;
          // A exclusão é uma comparação opcional, não muda o consumo do histórico.
          if(excludeFromAdjustedFuelAverage(vehicle?.plate||records[0]?.vehicles?.plate,anchors[i],distance,quantity)){excludedIntervals++;}
          else{adjustedKm+=distance;adjustedQuantity+=quantity;}
        }
        const rawAverage=totalQuantity>0?totalKm/totalQuantity:null;
        const adjustedAverage=excludedIntervals>0&&adjustedQuantity>0?adjustedKm/adjustedQuantity:null;
        // Exibir a média sem o intervalo sinalizado no SQZ. Nos demais veículos, preservar a média original.
        if(fuelRecords.length)results.push({vehicleId,plate:vehicle?.plate||records[0]?.vehicles?.plate||'Veículo',model:vehicle?.model||records[0]?.vehicles?.model||'',fuelType,kind:fuelType==='GNV'?'gnv':'distanceFuel',average:adjustedAverage??rawAverage,rawAverage,intervals,estimated,excludedIntervals,adjustedAverage});
      }
      if(vehicle?.fuel==='Diesel S10'){
        const diesel=records.filter(f=>f.fuel_type==='Diesel S10'&&Number.isFinite(Number(f.odometer)));
        const verified=diesel.filter(f=>tankStatus(f)==='full');
        const eligible=diesel.filter(f=>['full','assumed_full'].includes(tankStatus(f)));
        const anchors=eligible.length>=2?eligible:diesel;
        let totalKm=0,totalArlaLiters=0,intervals=0;
        for(let i=1;i<anchors.length;i++){
          const previous=Number(anchors[i-1].odometer), current=Number(anchors[i].odometer);
          const distance=current-previous;
          if(distance<=0)continue;
          const arlaLiters=records.filter(f=>f.fuel_type==='Arla-32'&&Number(f.odometer)>previous&&Number(f.odometer)<=current).reduce((sum,f)=>sum+Number(f.liters||0),0);
          totalKm+=distance;totalArlaLiters+=arlaLiters;intervals++;
        }
        results.push({vehicleId,plate:vehicle?.plate||'Veículo',model:vehicle?.model||'',fuelType:'Arla-32',kind:'arla',estimated:verified.length<2,average:totalKm>0&&totalArlaLiters>0?totalArlaLiters/totalKm*100:null,intervals});
      }
    }
    return results.filter(r=>r.average!==null&&Number.isFinite(r.average)&&r.intervals>0);
}
