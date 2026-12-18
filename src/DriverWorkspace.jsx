import React,{useEffect,useMemo,useState} from 'react';
import {Fuel,Plus,History,BarChart3,Wrench,UserRound,LogOut,ChevronLeft,ChevronRight,CalendarDays,MapPin,Gauge,Camera,Check,AlertCircle,Truck,RefreshCw,Pencil, X, Droplets,Moon,Sun,Bell,ShieldAlert} from 'lucide-react';
import './driver.css';
import {useDriverKeyboardScroll} from './driver-keyboard-scroll.js';
import DriverMaintenance from './DriverMaintenance.jsx';
import DriverPhotoPicker from './DriverPhotoPicker.jsx';
import OfflineQueueStatus from './OfflineQueueStatus.jsx';
import {queueJob,storeDraft,loadDraft,clearDraft} from './driver-offline.js';

const fuelOptions=['Diesel S10','Diesel S500','Arla-32','Gasolina','Etanol','GNV'];
const vehicleFuels=vehicle=>Array.isArray(vehicle?.fuel_types)&&vehicle.fuel_types.length
 ?vehicle.fuel_types.filter(f=>fuelOptions.includes(f))
 :vehicle?.fuel==='Flex'?['Gasolina','Etanol']:fuelOptions.includes(vehicle?.fuel)?[vehicle.fuel]:['Diesel S10'];
const preferredFuel=vehicle=>{const allowed=vehicleFuels(vehicle);return allowed.includes(vehicle?.fuel)?vehicle.fuel:allowed[0]||'Diesel S10'};
const fresh=()=>({vehicle_id:'',fuel_type:'Diesel S10',fueling_at:localNow(),station:'',odometer:'',liters:'',unit_price:'',total_amount:'',tank_fill_status:'full',notes:'',correction_reason:''});
function localNow(){const d=new Date(),p=v=>String(v).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':'+p(d.getMinutes())}
function fmt(n,d=2){return Number(n).toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d})}
function cash(n){return Number(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
const recordTime=f=>f.fueling_at||f.created_at;
const brazilMonthKey=(value)=>{const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit'}).formatToParts(new Date(value));return parts.find(x=>x.type==='year')?.value+'-'+parts.find(x=>x.type==='month')?.value};
const brazilMonthLabel=(value)=>{const label=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',month:'long',year:'numeric'}).format(new Date(value));return label.charAt(0).toLocaleUpperCase('pt-BR')+label.slice(1)};
const fuelUnit=t=>t==='GNV'?'m³':'L';
function useRecords(client,user){
 const [vehicles,setVehicles]=useState([]),[fuelings,setFuelings]=useState([]),[allowedVehicleIds,setAllowedVehicleIds]=useState([]),[metrics,setMetrics]=useState({per_record:[],monthly:[],arla:[],annual:[]}),[thresholds,setThresholds]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const accessCacheKey='fenix-driver-access:'+user?.id;
 const loadCachedAccess=()=>{
  if(!user?.id)return;
  try{
   const cached=JSON.parse(localStorage.getItem(accessCacheKey)||'null');
   if(cached&&Array.isArray(cached.vehicles)&&Array.isArray(cached.allowedVehicleIds)){
    setVehicles(cached.vehicles);setAllowedVehicleIds(cached.allowedVehicleIds);
   }
  }catch{}
 };
 const reload=async()=>{
  if(!client||!user)return;
  loadCachedAccess();
  if(!navigator.onLine){setLoading(false);setError('Sem internet: use os veículos autorizados armazenados neste aparelho.');return}
  const [v,f,access,metricResult,thresholdResult]=await Promise.all([
    client.from('vehicles').select('id,plate,model,fuel,fuel_types,status').order('plate'),
    client.from('fuelings').select('*,vehicles(plate,model)').eq('driver_id',user.id).is('deleted_at',null).order('fueling_at',{ascending:false}),
    client.from('fenix_driver_vehicles').select('vehicle_id').eq('driver_id',user.id),
    client.rpc('fenix_driver_consumption_metrics'),
    client.rpc('fenix_driver_alert_thresholds')
  ]);
  if(v.error||f.error||access.error||metricResult.error||thresholdResult.error){
    setError(v.error?.message||f.error?.message||access.error?.message||metricResult.error?.message||thresholdResult.error?.message||'Não foi possível atualizar os dados.');
    if(!v.error&&!access.error){
     setVehicles(v.data||[]);setAllowedVehicleIds((access.data||[]).map(x=>x.vehicle_id));
    }
  }else{
    setError('');setVehicles(v.data||[]);
    setFuelings((f.data||[]).sort((a,b)=>new Date(recordTime(b))-new Date(recordTime(a))));
    setAllowedVehicleIds((access.data||[]).map(x=>x.vehicle_id));
    setMetrics(metricResult.data||{per_record:[],monthly:[],arla:[],annual:[]});
    setThresholds(thresholdResult.data||[]);
  }
  if(!v.error&&!access.error){
   try{localStorage.setItem(accessCacheKey,JSON.stringify({
    vehicles:v.data||[],allowedVehicleIds:(access.data||[]).map(x=>x.vehicle_id)
   }))}catch{}
  }
  setLoading(false);
 };
 useEffect(()=>{reload()},[user?.id]);
 return {vehicles,fuelings,allowedVehicleIds,metrics,thresholds,loading,error,reload};
}
// Limites equivalentes ao painel administrativo Fênix (km/L).
const fuelLimits={
 KZS2C28:[4.5,9.5],SRJ0J93:[5.5,12],SQZ0G45:[6,15]
};
function averageLevel(value,plate,unit='km/L'){
 if(value==null||!Number.isFinite(Number(value)))return 'neutral';
 if(unit==='km/m³')return 'neutral';
 const normalized=String(plate||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
 const [min,max]=fuelLimits[normalized]||[4,15];
 if(value<min||value>max)return 'critical';
 const nearBand=Math.min(min*0.15,(max-min)/4);
 return value<=min+nearBand||value>=max-nearBand?'warning':'good';
}
const initialTab='history';
const editWithinFiveDays=record=>{
 const created=new Date(record?.created_at||'').getTime();
 return Number.isFinite(created)&&created<=Date.now()&&Date.now()-created<5*24*60*60*1000;
};
export default function DriverWorkspace({client,session,profile,onLogout,theme,onToggleTheme}){
 useDriverKeyboardScroll();
 const {vehicles,fuelings,allowedVehicleIds,metrics,thresholds,loading,error,reload}=useRecords(client,session?.user);
 const [tab,setTab]=useState(initialTab),[vehicleId,setVehicleId]=useState('all'),[chartVehicleId,setChartVehicleId]=useState(''),[formOpen,setFormOpen]=useState(false),[editRecord,setEditRecord]=useState(null);
 const [averagesView,setAveragesView]=useState('monthly');
 const [averagesYear,setAveragesYear]=useState(String(new Date().getFullYear()));
 const [form,setForm]=useState(fresh),[receipt,setReceipt]=useState(null),[odometerPhoto,setOdometerPhoto]=useState(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[usedEdits,setUsedEdits]=useState(new Set());
 const [profilePhotoPath,setProfilePhotoPath]=useState(profile?.avatar_path||null),[profilePhotoUrl,setProfilePhotoUrl]=useState('');
 const [uploadingAvatar,setUploadingAvatar]=useState(false),[accountNotice,setAccountNotice]=useState('');
 const [newPassword,setNewPassword]=useState(''),[repeatPassword,setRepeatPassword]=useState(''),[changingPassword,setChangingPassword]=useState(false);
 const [readAlerts,setReadAlerts]=useState(new Set()),[alertsLoaded,setAlertsLoaded]=useState(false),[alertsSaving,setAlertsSaving]=useState(false),[alertError,setAlertError]=useState('');
 const [persistentCases,setPersistentCases]=useState([]),[caseFilter,setCaseFilter]=useState('ativos');
 const alertsEnabled=profile?.permissions?.receive_fuel_alerts===true;
 const canEditOnce=profile?.permissions?.edit_fueling_once===true;
 const canMaintain=profile?.active===true&&profile?.permissions?.view_maintenance===true;
 useEffect(()=>{setProfilePhotoPath(profile?.avatar_path||null)},[profile?.avatar_path]);
 useEffect(()=>{
   let cancelled=false;
   if(!profilePhotoPath){setProfilePhotoUrl('');return}
   client.storage.from('fenix-avatars').createSignedUrl(profilePhotoPath,3600).then(({data,error})=>{
     if(!cancelled)setProfilePhotoUrl(error?'':(data?.signedUrl||''));
   });
   return()=>{cancelled=true};
 },[profilePhotoPath,client]);
 async function uploadAvatar(e){
   const file=e.target.files?.[0];
   e.target.value='';
   if(!file)return;
   setAccountNotice('');
   if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>3*1024*1024){
     setAccountNotice('Escolha uma imagem JPG, PNG ou WebP de até 3 MB.');return;
   }
   setUploadingAvatar(true);
   const ext=file.type==='image/png'?'png':file.type==='image/webp'?'webp':'jpg';
   const newPath=session.user.id+'/perfil-'+crypto.randomUUID()+'.'+ext;
   try{
     const {error:uploadError}=await client.storage.from('fenix-avatars').upload(newPath,file,{contentType:file.type,upsert:false});
     if(uploadError)throw uploadError;
     const {error:updateError}=await client.rpc('fenix_update_own_avatar',{p_path:newPath});
     if(updateError){await client.storage.from('fenix-avatars').remove([newPath]);throw updateError}
     setProfilePhotoPath(newPath);
     setAccountNotice('Foto de perfil atualizada com sucesso.');
     if(profilePhotoPath&&profilePhotoPath!==newPath)await client.storage.from('fenix-avatars').remove([profilePhotoPath]);
   }catch(error){setAccountNotice('Não foi possível atualizar a foto: '+(error?.message||'erro desconhecido'))}
   finally{setUploadingAvatar(false)}
 }
 async function changePassword(e){
   e.preventDefault();setAccountNotice('');
   if(newPassword.length<6){setAccountNotice('A senha precisa ter pelo menos 6 caracteres.');return}
   if(newPassword!==repeatPassword){setAccountNotice('As senhas não conferem.');return}
   setChangingPassword(true);
   try{
     const {error}=await client.auth.updateUser({password:newPassword});
     if(error)throw error;
     setNewPassword('');setRepeatPassword('');
     setAccountNotice('Sua senha foi alterada. Utilize a nova senha no próximo acesso.');
   }catch(error){setAccountNotice('Não foi possível alterar a senha: '+(error?.message||'erro desconhecido'))}
   finally{setChangingPassword(false)}
 }
 useEffect(()=>{
  if(!canEditOnce||!session?.user?.id)return;
  client.rpc('fenix_driver_used_fueling_edits').then(({data})=>setUsedEdits(new Set((data||[]).map(String))));
 },[canEditOnce,session?.user?.id]);
 // O filtro de consulta mostra apenas veículos com abastecimentos atribuídos a este motorista,
 // incluindo registros de meses anteriores. No formulário novo, todos seguem disponíveis.
 const allowedVehicles=useMemo(()=>vehicles.filter(v=>allowedVehicleIds.includes(v.id)),[vehicles,allowedVehicleIds]);
 const historyVehicleIds=useMemo(()=>new Set(fuelings.map(f=>f.vehicle_id)),[fuelings]);
 const historyVehicles=useMemo(()=>vehicles.filter(v=>historyVehicleIds.has(v.id)),[vehicles,historyVehicleIds]);
 useEffect(()=>{
   if(vehicleId!=='all'&&!historyVehicles.some(v=>v.id===vehicleId))setVehicleId('all');
 },[vehicleId,historyVehicles]);
 const today=new Date();
 const currentMonth=brazilMonthKey(today);
 // A aba Mês Atual só lista veículos que o próprio motorista abasteceu neste mês.
 // A consulta anual mantém todos os veículos do histórico.
 const currentMonthVehicleIds=useMemo(()=>new Set(fuelings.filter(f=>brazilMonthKey(recordTime(f))===currentMonth).map(f=>f.vehicle_id)),[fuelings,currentMonth]);
 const currentMonthVehicles=useMemo(()=>historyVehicles.filter(v=>currentMonthVehicleIds.has(v.id)),[historyVehicles,currentMonthVehicleIds]);
 const averageVehicles=averagesView==='monthly'?currentMonthVehicles:historyVehicles;
 useEffect(()=>{
   if(!averageVehicles.length){
     if(chartVehicleId)setChartVehicleId('');
     return;
   }
   if(!averageVehicles.some(v=>v.id===chartVehicleId))setChartVehicleId(averageVehicles[0].id);
 },[averageVehicles,chartVehicleId]);
 const shown=useMemo(()=>fuelings.filter(f=>(vehicleId==='all'||f.vehicle_id===vehicleId)&&brazilMonthKey(recordTime(f))===currentMonth),[fuelings,vehicleId,currentMonth]);
 const metricByRecord=useMemo(()=>new Map((metrics.per_record||[]).map(m=>[String(m.id),m])),[metrics]);
 const chartVehicle=historyVehicles.find(v=>v.id===chartVehicleId);
 const selected=chartVehicle;
 const availableYears=useMemo(()=>[...new Set([currentMonth.slice(0,4),...(metrics.annual||[]).map(row=>row.month?.slice(0,4)).filter(Boolean),...(metrics.arla||[]).map(row=>row.month?.slice(0,4)).filter(Boolean)])].sort((a,b)=>b.localeCompare(a)),[metrics,currentMonth]);
 const currentFuelMetrics=useMemo(()=>{
   const rows=(metrics.monthly||[]).filter(m=>m.vehicle_id===chartVehicleId&&m.month===currentMonth);
   if(!rows.length)return null;
   const primary=rows.find(m=>m.fuel_type===chartVehicle?.fuel)||rows.find(m=>m.fuel_type!=='GNV')||rows[0];
   return {...primary,unit:primary.fuel_type==='GNV'?'km/m³':'km/L'};
 },[metrics,chartVehicleId,currentMonth,chartVehicle?.fuel]);
 const monthlyChange=useMemo(()=>{
   const current=Number(currentFuelMetrics?.average);
   if(!currentFuelMetrics||!Number.isFinite(current)||current<=0)return null;
   const [year,month]=currentMonth.split('-').map(Number);
   const previousDate=new Date(Date.UTC(year,month-2,1));
   const previousMonth=previousDate.getUTCFullYear()+'-'+String(previousDate.getUTCMonth()+1).padStart(2,'0');
   const previous=(metrics.monthly||[]).find(m=>m.vehicle_id===chartVehicleId&&m.month===previousMonth&&m.fuel_type===currentFuelMetrics.fuel_type);
   const previousAverage=Number(previous?.average);
   if(!previous||!Number.isFinite(previousAverage)||previousAverage<=0)return null;
   const percent=(current-previousAverage)/previousAverage*100;
   return {percent,previousAverage,previousMonth};
 },[metrics,chartVehicleId,currentMonth,currentFuelMetrics]);
 const currentArla=useMemo(()=>((metrics.arla||[]).find(m=>m.vehicle_id===chartVehicleId&&m.month===currentMonth)||null),[metrics,chartVehicleId,currentMonth]);
 const annualChart=useMemo(()=>{
   const source=new Map((metrics.annual||[]).filter(m=>m.vehicle_id===chartVehicleId&&m.month.startsWith(averagesYear)).map(m=>[m.month,m]));
   return Array.from({length:12},(_,index)=>{
     const month=averagesYear+'-'+String(index+1).padStart(2,'0');
     return {month,index,average:source.get(month)?.average??null};
   });
 },[metrics,averagesYear,chartVehicleId]);
 const annualArlaChart=useMemo(()=>{
   const months=new Map((metrics.arla||[]).filter(m=>m.vehicle_id===chartVehicleId&&m.month?.startsWith(averagesYear)).map(m=>[m.month,m]));
   return Array.from({length:12},(_,index)=>{
     const month=averagesYear+'-'+String(index+1).padStart(2,'0');
     return {month,index,average:months.get(month)?.km_per_liter??null};
   });
 },[metrics.arla,averagesYear,chartVehicleId]);
 const arlaChartMaximum=Math.max(1,...annualArlaChart.map(m=>Number(m.average)||0));
 const annualArlaAverage=useMemo(()=>{
   const rows=(metrics.arla||[]).filter(m=>m.vehicle_id===chartVehicleId&&m.month?.startsWith(averagesYear));
   const km=rows.reduce((sum,m)=>sum+Number(m.km||0),0);
   const liters=rows.reduce((sum,m)=>sum+Number(m.liters||0),0);
   return km>0&&liters>0?km/liters:null;
 },[metrics.arla,averagesYear,chartVehicleId]);
 const chartMaximum=Math.max(1,...annualChart.map(m=>Number(m.average)||0));
 const annualAverage=useMemo(()=>{
   const entries=(metrics.annual||[]).filter(m=>m.vehicle_id===chartVehicleId&&m.month.startsWith(averagesYear));
   const km=entries.reduce((n,m)=>n+Number(m.km||0),0);
   const liters=entries.reduce((n,m)=>n+Number(m.liters||0),0);
   return liters>0?km/liters:null;
 },[metrics,averagesYear,chartVehicleId]);

 const driverAlerts=useMemo(()=>{
   if(!alertsEnabled)return [];
   return persistentCases.map(c=>{
     const vehicle=vehicles.find(v=>v.id===c.vehicle_id);
     const fueling=fuelings.find(f=>String(f.id)===String(c.fueling_id));
     const thresholdsForVehicle=thresholds.find(t=>t.vehicle_id===c.vehicle_id);
     return {
      key:'case:'+c.id,caseId:c.id,status:c.status,
      severity:c.severity,
      // Data da ocorrência é a do abastecimento, não a data em que o histórico de alertas foi inaugurado.
      date:Date.parse(fueling?recordTime(fueling):c.first_detected_at),
      detectedAt:Date.parse(c.first_detected_at),
      resolvedAt:c.resolved_at,plate:vehicle?.plate||fueling?.vehicles?.plate||'Veículo',
      title:c.title,detail:c.observed_average==null?'Conferir quilometragem':fmt(c.observed_average)+' km/L',
      description:c.status==='resolved'?(c.resolution_reason||'Ocorrência normalizada após correção.'):c.description,
      limit:thresholdsForVehicle
     };
   }).sort((a,b)=>b.date-a.date);
 },[alertsEnabled,persistentCases,vehicles,fuelings,thresholds]);
 const activeAlerts=driverAlerts.filter(a=>a.status!=='resolved');
 const visibleAlerts=driverAlerts.filter(a=>caseFilter==='todos'||(caseFilter==='resolvidos'?a.status==='resolved':a.status!=='resolved'));
 const unreadAlerts=alertsLoaded?activeAlerts.filter(a=>!readAlerts.has(a.key)).length:0;
 async function fetchPersistentCases(){
   if(!alertsEnabled||!client)return;
   const {data,error}=await client.from('fenix_fuel_alert_cases').select('*').order('first_detected_at',{ascending:false}).limit(250);
   if(error)setAlertError('Falha ao consultar histórico de alertas: '+error.message);
   else{setAlertError('');setPersistentCases(data||[])}
 }
 useEffect(()=>{if(alertsEnabled)fetchPersistentCases();else setPersistentCases([])},[alertsEnabled,client,session?.user?.id,fuelings]);
 useEffect(()=>{
   if(!client||!session?.user?.id)return;
   const refresh=()=>{if(document.visibilityState==='visible'){reload();if(alertsEnabled)fetchPersistentCases()}};
   const timer=setInterval(refresh,30000);
   document.addEventListener('visibilitychange',refresh);
   return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh)};
 },[client,session?.user?.id,alertsEnabled]);

 useEffect(()=>{
   if(!client||!session?.user?.id)return;
   let cancelled=false;setAlertsLoaded(false);setAlertError('');
   client.from('fenix_driver_alert_reads').select('alert_key').eq('user_id',session.user.id)
   .then(({data,error})=>{
     if(cancelled)return;
     if(error)setAlertError('Falha ao consultar alertas: '+error.message);
     else{setReadAlerts(new Set((data||[]).map(x=>x.alert_key)));setAlertsLoaded(true)}
   });
   return()=>{cancelled=true};
 },[client,session?.user?.id]);
 async function setAlertRead(key,shouldRead){
   if(alertsSaving)return;
   setAlertsSaving(true);setAlertError('');
   const query=shouldRead
     ?client.from('fenix_driver_alert_reads').upsert({user_id:session.user.id,alert_key:key},{onConflict:'user_id,alert_key'})
     :client.from('fenix_driver_alert_reads').delete().eq('user_id',session.user.id).eq('alert_key',key);
   const {error:err}=await query;
   if(err)setAlertError('Não foi possível atualizar a leitura: '+err.message);
   else setReadAlerts(prev=>{const next=new Set(prev);shouldRead?next.add(key):next.delete(key);return next});
   setAlertsSaving(false);
 }
 const formattedDate=(f,withTime=false)=>{const d=new Date(recordTime(f));return Number.isNaN(d.getTime())?'—':d.toLocaleDateString('pt-BR',withTime?{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}:{day:'2-digit',month:'short',year:'numeric'})};
 useEffect(()=>{
  if(formOpen){
   window.scrollTo({top:0,left:0,behavior:'instant'});
   document.scrollingElement?.scrollTo(0,0);
  }
 },[formOpen]);
 const startNew=async()=>{
  if(!allowedVehicles.length){setMessage('Nenhum caminhão autorizado para novos abastecimentos. Solicite a vinculação ao administrador.');setTab('history');return;}
  let draft=null;
  try{draft=await loadDraft(session.user.id,'fuel')}catch(err){setMessage('Não foi possível recuperar o rascunho: '+err.message)}
  const f=draft?.form||fresh();
  if(!draft){
    // Preferir o caminhão usado no último abastecimento do motorista.
    const lastVehicle=fuelings.find(row=>allowedVehicleIds.includes(row.vehicle_id))?.vehicle_id;
    const selectedId=lastVehicle||((vehicleId!=='all'&&allowedVehicleIds.includes(vehicleId))?vehicleId:null)||allowedVehicles[0]?.id;
    const selectedVehicle=vehicles.find(v=>v.id===selectedId);
    if(selectedVehicle){f.vehicle_id=selectedId;f.fuel_type=preferredFuel(selectedVehicle)}
  }else{
    const draftVehicle=vehicles.find(v=>v.id===f.vehicle_id);
    if(draftVehicle&&!vehicleFuels(draftVehicle).includes(f.fuel_type))f.fuel_type=preferredFuel(draftVehicle);
  }
  setForm(f);setEditRecord(null);setReceipt(draft?.receipt||null);setOdometerPhoto(draft?.odometerPhoto||null);
  setMessage(draft?'Rascunho e fotos recuperados deste aparelho.':'');
  setFormOpen(true);
  window.scrollTo(0,0);
 };
 const startEdit=f=>{
  if(f.created_by!==session.user.id||!canEditOnce||usedEdits.has(String(f.id))||!editWithinFiveDays(f)){setMessage('O prazo de 5 dias ou a edição única deste abastecimento já terminou.');return;}
  setEditRecord(f);setReceipt(null);setOdometerPhoto(null);setMessage('');
  setForm({vehicle_id:f.vehicle_id,fuel_type:f.fuel_type,fueling_at:localDateTime(recordTime(f)),station:f.station||'',odometer:String(f.odometer),liters:String(f.liters),unit_price:String(f.unit_price||Number(f.total_amount)/Number(f.liters)),total_amount:String(f.total_amount),tank_fill_status:f.tank_fill_status||'partial',notes:f.notes||'',correction_reason:''});
  setFormOpen(true);
 };
 const change=(key,value)=>setForm(f=>({...f,[key]:value,...(key==='liters'||key==='unit_price'?{total_amount:(Number(key==='liters'?value:f.liters)*Number(key==='unit_price'?value:f.unit_price)||0).toFixed(2)}:{})}));
 useEffect(()=>{
  if(!formOpen||editRecord||!session?.user?.id)return;
  const pristine=!form.vehicle_id&&!form.odometer&&!form.liters&&!form.station&&!form.unit_price&&!receipt&&!odometerPhoto;
  if(pristine)return;
  const timer=setTimeout(()=>{
   storeDraft(session.user.id,'fuel',{form,receipt,odometerPhoto})
    .then(()=>setMessage(previous=>previous.startsWith('Falha ao guardar rascunho neste aparelho:')?'':previous))
    .catch(err=>setMessage('Falha ao guardar rascunho neste aparelho: '+err.message));
  },700);
  return()=>clearTimeout(timer);
 },[session?.user?.id,formOpen,editRecord,form,receipt,odometerPhoto]);
 const save=async(e)=>{
  e.preventDefault();setMessage('');
  const count=Number(form.liters),unit=Number(form.unit_price);
  const total=Number((count*unit).toFixed(2));
  if(!editRecord){
    const currentVehicle=allowedVehicles.find(v=>v.id===form.vehicle_id);
    if(currentVehicle&&!vehicleFuels(currentVehicle).includes(form.fuel_type)){
      setMessage('Este combustível não está autorizado para o veículo. Selecione um dos cadastrados.');return;
    }
  }
  if(!editRecord&&!allowedVehicleIds.includes(form.vehicle_id)){setMessage('Esse veículo não está autorizado para sua conta. Consulte o administrador.');return;}
  if(!form.vehicle_id||!Number.isFinite(count)||count<=0||!Number.isFinite(unit)||unit<=0||!Number.isFinite(total)||total<0||!Number.isFinite(Number(form.odometer))||Number(form.odometer)<0||!form.fueling_at){setMessage('Confira veículo, quilometragem, quantidade, preço e data.');return}
  if(!editRecord&&(!receipt||!odometerPhoto)){setMessage('Anexe a foto do comprovante e a foto do hodômetro.');return}
  if(editRecord&&!editWithinFiveDays(editRecord)){setMessage('O prazo de 5 dias para corrigir este abastecimento terminou.');return}
  if(editRecord&&form.correction_reason.trim().length<5){setMessage('Informe o motivo da correção (mínimo 5 caracteres).');return}
  for(const file of [receipt,odometerPhoto])if(file&&(!file.type.startsWith('image/')||file.size>5*1024*1024)){setMessage('As fotos devem ser imagens de até 5 MB.');return}
  if(!editRecord){
   setBusy(true);
   try{
    const payload={vehicle_id:form.vehicle_id,odometer:Number(form.odometer),liters:count,unit_price:unit,total_amount:total,
     fueling_at:new Date(form.fueling_at).toISOString(),fuel_type:form.fuel_type,station:form.station.trim(),
     tank_fill_status:form.tank_fill_status,full_tank:form.tank_fill_status==='full',notes:form.notes.trim()};
    await queueJob({userId:session.user.id,kind:'fuel',payload,files:[receipt,odometerPhoto]});
    setFormOpen(false);setTab('history');setReceipt(null);setOdometerPhoto(null);
    await clearDraft(session.user.id,'fuel').catch(()=>{});
    setMessage('Abastecimento e fotos guardados neste aparelho. Envio automático quando houver conexão. Verifique a fila pendente.');
    window.dispatchEvent(new Event('fenix:offline-queue-updated'));
   }catch(ex){setMessage('Não foi possível guardar o registro no aparelho: '+(ex?.message||'erro desconhecido')+'. Não feche o formulário.')}
   finally{setBusy(false)}
   return;
  }
  if(!navigator.onLine){setMessage('Sem conexão: mantenha esta correção aberta e tente enviar quando a rede voltar.');return}
  setBusy(true);let uploaded=[];
  try{
   const upload=async(file,label)=>{
    if(!file)return null;
    const path=session.user.id+'/'+Date.now()+'-'+crypto.randomUUID()+'-'+label+'-'+file.name.replace(/[^a-zA-Z0-9._-]/g,'_');
    const {error}=await client.storage.from('abastecimentos').upload(path,file,{cacheControl:'3600',upsert:false,contentType:file.type});
    if(error)throw new Error('Falha ao enviar foto: '+error.message);
    uploaded.push(path);return path;
   };
   const receiptPath=await upload(receipt,'comprovante'),odoPath=await upload(odometerPhoto,'hodometro');
   const payload={vehicle_id:form.vehicle_id,odometer:Number(form.odometer),liters:count,unit_price:unit,total_amount:total,
    fueling_at:new Date(form.fueling_at).toISOString(),fuel_type:form.fuel_type,station:form.station.trim(),tank_fill_status:form.tank_fill_status,
    full_tank:form.tank_fill_status==='full',notes:form.notes.trim()};
   if(receiptPath)payload.receipt_photo_path=receiptPath;
   if(odoPath)payload.odometer_photo_path=odoPath;
   if(editRecord){
    payload.correction_reason=form.correction_reason.trim();
    const {data,error}=await client.from('fuelings').update(payload).eq('id',editRecord.id).is('deleted_at',null).select('id').maybeSingle();
    if(error||!data)throw new Error(error?.message||'Correção não autorizada.');
    setUsedEdits(old=>new Set([...old,String(editRecord.id)]));
   }else{
    payload.created_by=session.user.id;
    const {error}=await client.from('fuelings').insert(payload);
    if(error)throw new Error(error.message);
   }
   setFormOpen(false);setMessage(editRecord?'Correção registrada!':'Abastecimento salvo com sucesso!');setTab('history');await reload();
  }catch(ex){
   if(uploaded.length)await client.storage.from('abastecimentos').remove(uploaded);
   setMessage(ex?.message||'Não foi possível salvar o abastecimento.');
  }finally{setBusy(false)}
 };
 const name=(profile?.full_name||'Motorista').trim().split(' ')[0];
 return <div className="driver-root">
  <div className="driver-app">
   <OfflineQueueStatus client={client} userId={session?.user?.id} onSent={reload}/>
   <header className="driver-header">
    <div className={'driver-header-mark'+(theme==='dark'?' is-dark':'')} aria-label="Emblema Fênix"><img src={import.meta.env.BASE_URL+(theme==='dark'?'fenix-header-dark.svg':'fenix-header-light.svg')} alt="Emblema Fênix"/></div>
    <div className="driver-header-user"><span>Olá, {name} 👋</span><strong>Fênix Auto Socorro</strong></div>
    <button className="driver-header-theme" type="button" onClick={onToggleTheme} title={theme==='dark'?'Ativar modo claro':'Ativar modo escuro'}
      aria-label={theme==='dark'?'Ativar modo claro':'Ativar modo escuro'}>{theme==='dark'?<Sun size={20}/>:<Moon size={20}/>}</button>
    {alertsEnabled&&<button type="button" className="driver-header-alert" onClick={()=>{setTab('alerts');setFormOpen(false)}} aria-label={'Meus alertas'+(unreadAlerts?' ('+unreadAlerts+' novos)':'')} title="Meus alertas"><Bell size={20}/>{unreadAlerts>0&&<em>{unreadAlerts>9?'9+':unreadAlerts}</em>}</button>}
    <button className="driver-header-logout" onClick={onLogout} title="Sair"><LogOut size={20}/></button>
   </header>
   {!formOpen?<main className="driver-body">
    <div className="driver-welcome">
     <div className="driver-title-overline">MINHA OPERAÇÃO</div>
     <h1>{tab==='history'?'Abastecimentos':tab==='averages'?'Médias de consumo':tab==='alerts'?'Meus alertas':tab==='maintenance'?'Manutenções':'Minha conta'}</h1>
     {tab!=='account'&&<p>{tab==='maintenance'?'Registre novas manutenções dos caminhões autorizados.':'Registre e consulte os abastecimentos com facilidade.'}</p>}
    </div>
    {tab==='history'&&<label className="driver-vehicle-select"><Truck size={18}/><select value={vehicleId} onChange={e=>setVehicleId(e.target.value)}>
      <option value="all">Todos os meus veículos</option>{historyVehicles.map(v=><option key={v.id} value={v.id}>{v.plate} — {v.model}</option>)}
     </select><ChevronRight size={18}/></label>}
    {message&&tab==='history'&&<div className="driver-flash" role="status">{message}<button onClick={()=>setMessage('')}><X size={16}/></button></div>}
    {error&&<div className="driver-flash is-error">{error}</div>}
    {tab==='maintenance'&&canMaintain&&<DriverMaintenance client={client} userId={session?.user?.id} vehicles={vehicles} allowedVehicleIds={allowedVehicleIds}/>}
    {tab==='history'&&<>
     <div className="driver-section-title"><div><strong>Meus abastecimentos</strong><small className="driver-month-caption">{brazilMonthLabel(today)}</small></div><span>{shown.length} registros</span><button onClick={reload} title="Atualizar"><RefreshCw size={17}/></button></div>
     {loading?<div className="driver-empty">Carregando abastecimentos…</div>:shown.length===0?<div className="driver-empty"><Fuel size={30}/><strong>Nenhum abastecimento</strong><p>Você não possui abastecimentos registrados neste mês. Toque em + para adicionar.</p></div>:
     <div className="driver-history-list">{shown.map(f=>{
       const v=vehicles.find(v=>v.id===f.vehicle_id),avg=metricByRecord.get(String(f.id));
       const editable=canEditOnce&&f.created_by===session.user.id&&!usedEdits.has(String(f.id))&&editWithinFiveDays(f);
       return <article className="driver-fuel-card" key={f.id}>
        <div className="driver-fuel-top"><span className="driver-fuel-icon"><Fuel size={22}/></span><div><strong>{v?.plate||f.vehicles?.plate||'Veículo'}</strong><small>{f.station||'Posto não informado'}</small><em>{f.fuel_type}</em></div><time>{formattedDate(f)}</time></div>
        <div className="driver-dashline"/>
        <div className="driver-fuel-values">
         <div><span><CalendarDays size={15}/> Data</span><strong>{formattedDate(f,true)}</strong></div>
         <div><span>Valor total</span><strong>{cash(f.total_amount)}</strong></div>
         <div><span><Droplets size={15}/> Quantidade</span><strong>{fmt(f.liters,2)} {fuelUnit(f.fuel_type)}</strong></div>
         <div><span>Preço/{fuelUnit(f.fuel_type)}</span><strong>{cash(f.unit_price||Number(f.total_amount)/Number(f.liters))}</strong></div>
         <div><span><Gauge size={15}/> Hodômetro</span><strong>{Number(f.odometer).toLocaleString('pt-BR')} km</strong></div>
         <div><span>Média</span><strong className={'driver-avg-value is-'+averageLevel(avg?.average,v?.plate,avg?.unit)}>{avg?fmt(avg.average)+' '+avg.unit:'—'}</strong></div>
        </div>
        {editable&&<button className="driver-edit-entry" onClick={()=>startEdit(f)}><Pencil size={14}/> Corrigir (1 vez em até 5 dias)</button>}
       </article>
      })}</div>}
    </>}
    {tab==='averages'&&<section className="driver-metrics">
      <div className="driver-average-view-switch" role="group" aria-label="Escolher período das médias">
        <button type="button" className={averagesView==='monthly'?'selected':''} aria-pressed={averagesView==='monthly'} onClick={()=>setAveragesView('monthly')}>
          <CalendarDays size={19}/> Mês Atual
        </button>
        <button type="button" className={averagesView==='annual'?'selected':''} aria-pressed={averagesView==='annual'} onClick={()=>setAveragesView('annual')}>
          <BarChart3 size={19}/> Médias anuais
        </button>
      </div>
      <div className="driver-average-selection">
        <span>Selecionar caminhão</span>
        <div className="driver-year-vehicle-picker" role="group" aria-label="Escolher caminhão para as médias">
         {averageVehicles.map(v=><button type="button" key={v.id} aria-pressed={chartVehicleId===v.id}
           className={chartVehicleId===v.id?'selected':''} onClick={()=>setChartVehicleId(v.id)}>{v.plate}</button>)}
         {averageVehicles.length===0&&<span className="driver-average-no-vehicles">Nenhum caminhão abastecido {averagesView==='monthly'?'neste mês':'no histórico'}.</span>}
        </div>
      </div>
      {averagesView==='annual'&&<label className="driver-average-period">
        <span>Ano de referência</span>
        <select value={averagesYear} onChange={e=>setAveragesYear(e.target.value)}>{availableYears.map(y=><option key={y} value={y}>{y}</option>)}</select>
      </label>}
      {averageVehicles.length===0?null:averagesView==='annual'?
       <div className="driver-year-panels">
       <div className="driver-year-card">
        <div className="driver-year-heading"><div><span>EVOLUÇÃO DE CONSUMO</span><h2>Minha média anual · {averagesYear}</h2></div><BarChart3 size={25}/></div>
        <p className="driver-year-vehicle-name">{chartVehicle?chartVehicle.model+' · '+chartVehicle.fuel:'Nenhum caminhão com histórico'}</p>
        <div className="driver-year-summary"><strong>{annualAverage==null?'—':fmt(annualAverage)}</strong><span>km/L · minha média do ano neste caminhão</span></div>
        <div className="driver-year-bars" role="group" aria-label={'Médias mensais do caminhão '+(chartVehicle?.plate||'não selecionado')}>
         {annualChart.map(m=>{
           const label=new Intl.DateTimeFormat('pt-BR',{month:'short',timeZone:'UTC'}).format(new Date(Date.UTC(Number(averagesYear),m.index,1))).replace('.','');
           return <div className="driver-year-bar" key={m.month}
             role="img" aria-label={label+': '+(m.average==null?'sem média registrada':fmt(m.average)+' km por litro')}
             title={label+': '+(m.average==null?'Sem média':fmt(m.average)+' km/L')}>
             <div className="driver-bar-track">
               {m.average==null?<div className="driver-bar-empty" />:
                <div className="driver-bar-fill" style={{height:Math.max(22,Number(m.average)/chartMaximum*100)+'%'}}>
                 <span className="driver-bar-number">{fmt(m.average)}</span>
                </div>}
             </div>
             <span className="driver-bar-month">{label}</span>
            </div>;
         })}
        </div>
        <p className="driver-year-footnote">Cada barra mostra sua média do mês no caminhão selecionado. O cálculo usa o histórico completo do veículo, mas considera somente os intervalos atribuídos a você.</p>
       </div>
       <div className="driver-year-card driver-year-arla">
        <div className="driver-year-heading"><div><span>EVOLUÇÃO DE ARLA-32</span><h2>Minha média anual de ARLA · {averagesYear}</h2></div><Droplets size={25}/></div>
        <p className="driver-year-vehicle-name">{chartVehicle?.model||'Caminhão selecionado'} · ARLA-32</p>
        <div className="driver-year-summary"><strong>{annualArlaAverage==null?'—':fmt(annualArlaAverage)}</strong><span>km/L de ARLA · minha média do ano neste caminhão</span></div>
        <div className="driver-year-bars" role="group" aria-label={'Médias mensais de ARLA do caminhão '+(chartVehicle?.plate||'não selecionado')}>
          {annualArlaChart.map(m=>{
            const label=new Intl.DateTimeFormat('pt-BR',{month:'short',timeZone:'UTC'}).format(new Date(Date.UTC(Number(averagesYear),m.index,1))).replace('.','');
            return <div className="driver-year-bar" key={m.month} role="img"
              aria-label={label+': '+(m.average==null?'sem média de ARLA':fmt(m.average)+' km por litro de ARLA')}
              title={label+': '+(m.average==null?'Sem média de ARLA':fmt(m.average)+' km/L de ARLA')}>
              <div className="driver-bar-track">
               {m.average==null?<div className="driver-bar-empty"/>:
                <div className="driver-bar-fill" style={{height:Math.max(22,Number(m.average)/arlaChartMaximum*100)+'%'}}>
                 <span className="driver-bar-number">{fmt(m.average)}</span>
                </div>}
              </div>
              <span className="driver-bar-month">{label}</span>
            </div>;
          })}
        </div>
        <p className="driver-year-footnote">Média baseada somente nos abastecimentos de ARLA-32 do caminhão. O total anual divide a soma das distâncias válidas pela soma dos litros correspondentes aos seus abastecimentos.</p>
       </div>
       </div>:
       <div className="driver-monthly-panel">
        <header className="driver-monthly-header">
          <span className="driver-monthly-icon"><Truck size={23}/></span>
          <div><small>DESEMPENHO DO MÊS</small><h2>{selected?.plate||'Caminhão'}</h2><p>{selected?.model||''} · {brazilMonthLabel(today)}</p></div>
        </header>
        <div className="driver-average-hero">
          <span><Gauge size={18}/> MINHA MÉDIA NO MÊS</span>
          <strong className={'is-'+averageLevel(currentFuelMetrics?.average,selected?.plate,currentFuelMetrics?.unit)}>
            {currentFuelMetrics?.average==null?'—':fmt(currentFuelMetrics.average)}
          </strong>
          <small>{currentFuelMetrics?.unit||'km/L'}</small>
          {monthlyChange&&<div className={'driver-monthly-change '+(monthlyChange.percent>0.05?'is-up':monthlyChange.percent< -0.05?'is-down':'is-steady')}
            aria-label={'Variação em relação ao mês anterior: '+(monthlyChange.percent>0?'+':'')+fmt(monthlyChange.percent,1)+' por cento'}>
            <b>{monthlyChange.percent>0.05?'↗':monthlyChange.percent< -0.05?'↘':'→'} {monthlyChange.percent>0?'+':''}{fmt(monthlyChange.percent,1)}%</b>
            <span>vs. mês anterior</span>
          </div>}
          <div className="driver-fuel-name">{currentFuelMetrics?.fuel_type||selected?.fuel||'Combustível não informado'}</div>
        </div>
        <div className="driver-average-pair">
          <article className="best"><span>Melhor média</span><strong>{currentFuelMetrics?.best==null?'—':fmt(currentFuelMetrics.best)}</strong><small>{currentFuelMetrics?.unit||'km/L'}</small></article>
          <article className="worst"><span>Pior média</span><strong>{currentFuelMetrics?.worst==null?'—':fmt(currentFuelMetrics.worst)}</strong><small>{currentFuelMetrics?.unit||'km/L'}</small></article>
        </div>
        {currentArla&&<div className="driver-arla-card">
          <div><Droplets size={20}/><strong>Consumo de Arla-32</strong></div>
          <section><span><b>{fmt(currentArla.km_per_liter)}</b><small>km/L de Arla</small></span></section>
        </div>}
        {currentFuelMetrics==null&&<p className="driver-monthly-empty">Ainda não há intervalos de consumo suficientes para este caminhão neste mês.</p>}
       </div>}
    </section>}
    {tab==='alerts'&&<section className="driver-alert-page">
       <div className="driver-alert-heading"><div><h2>Alertas de abastecimento</h2><p>Ocorrências recentes dos seus próprios registros.</p></div>
         <button type="button" onClick={async()=>{await reload();await fetchPersistentCases()}} aria-label="Atualizar alertas" className="driver-alert-refresh"><RefreshCw size={18}/></button>
       </div>
       {alertsEnabled&&<div className="driver-alert-filters">
        <button type="button" className={caseFilter==='ativos'?'selected':''} onClick={()=>setCaseFilter('ativos')}>Pendentes ({activeAlerts.length})</button>
        <button type="button" className={caseFilter==='resolvidos'?'selected':''} onClick={()=>setCaseFilter('resolvidos')}>Resolvidos ({driverAlerts.filter(a=>a.status==='resolved').length})</button>
        <button type="button" className={caseFilter==='todos'?'selected':''} onClick={()=>setCaseFilter('todos')}>Todos</button>
       </div>}
       {!alertsEnabled?<p>Os alertas estão desativados para sua conta.</p>:
       !alertsLoaded?<p>Carregando alertas…</p>:
       visibleAlerts.length===0?<div className="driver-empty"><Bell size={27}/><strong>Nenhum alerta nesta categoria</strong><p>Os alertas resolvidos permanecem no histórico para consulta.</p></div>:
       <div className="driver-alert-list">{visibleAlerts.map(a=><article key={a.key} className={'driver-alert-item '+a.severity+(readAlerts.has(a.key)?' is-read':'')+(a.status==='resolved'?' is-resolved':'')}>
         <div className="driver-alert-item-top"><ShieldAlert size={19}/><strong>{a.title}</strong>
          <span className={'driver-alert-case-pill '+a.status}>{a.status==='resolved'?'Resolvido':'Pendente'}</span>
          {a.status!=='resolved'&&!readAlerts.has(a.key)&&<em>Novo</em>}</div>
         <small>{a.plate} · {new Date(a.date).toLocaleDateString('pt-BR',{day:'2-digit',month:'short',year:'numeric'})}</small>
         <b>{a.detail}</b><p>{a.description}</p>{a.resolvedAt&&<small>Resolvido em {new Date(a.resolvedAt).toLocaleString('pt-BR')}</small>}
         <button type="button" disabled={alertsSaving} onClick={()=>setAlertRead(a.key,!readAlerts.has(a.key))}>{readAlerts.has(a.key)?'Marcar como não lido':'Marcar como lido'}</button>
       </article>)}</div>}
       {alertError&&<div role="alert" className="driver-flash is-error">{alertError}</div>}
       <p className="driver-alert-note">Histórico preservado mesmo após correções. O status muda automaticamente quando a ocorrência desaparece. Marcar como lido não significa resolver.</p>
     </section>}
    {tab==='account'&&<section className="driver-account">
      <div className="driver-account-avatar">{profilePhotoUrl?<img src={profilePhotoUrl} alt="Minha foto de perfil"/>:<UserRound size={30}/>}</div>
      <h2>{profile?.full_name||'Motorista'}</h2><p>Motorista · Fênix Auto Socorro</p>
      {import.meta.env.VITE_FENIX_OTA_CHANNEL==='pilot'&&<small style={{display:'block',padding:'9px 11px',border:'1px solid var(--fx-border)',borderRadius:9,color:'var(--fx-orange)',fontWeight:750,fontSize:12}}>
        ✅ Atualização automática aplicada · {import.meta.env.VITE_FENIX_OTA_VERSION||'piloto'}
      </small>}
      <DriverPhotoPicker title={uploadingAvatar?'Enviando foto de perfil…':'Adicionar ou trocar foto'} disabled={uploadingAvatar}
       accept="image/jpeg,image/png,image/webp" onSelect={file=>uploadAvatar({target:{files:[file],value:''}})}/>
      {accountNotice&&<div className="driver-flash" role="status">{accountNotice}</div>}
      <div className="driver-account-field">E-mail<strong>{session?.user?.email||'—'}</strong></div>
      <div className="driver-account-field">Telefone<strong>{profile?.phone||'Não informado'}</strong></div>
      <form className="driver-password-form" onSubmit={changePassword}>
       <h3>Alterar minha senha</h3><p>Escolha sua própria senha. Mínimo de 6 caracteres.</p>
       <label>Nova senha<input type="password" autoComplete="new-password" minLength={6} required value={newPassword} onChange={e=>setNewPassword(e.target.value)}/></label>
       <label>Confirmar senha<input type="password" autoComplete="new-password" minLength={6} required value={repeatPassword} onChange={e=>setRepeatPassword(e.target.value)}/></label>
       <button type="submit" disabled={changingPassword}>{changingPassword?'Alterando…':'Salvar nova senha'}</button>
      </form>
      <button className="driver-account-exit" onClick={onLogout}><LogOut size={17}/> Sair da conta</button>
     </section>}
   </main>:<main className="driver-body driver-form-screen">
    <button className="driver-back" onClick={()=>!busy&&setFormOpen(false)}><ChevronLeft size={21}/> Voltar</button>
    <h1>{editRecord?'Corrigir abastecimento':'Novo abastecimento'}</h1><p className="driver-form-subtitle">Preencha os dados abaixo para salvar o registro.</p>
    <form onSubmit={save} className="driver-form">
     <label>Veículo *<select required value={form.vehicle_id} disabled={!!editRecord}
       onChange={e=>{const v=allowedVehicles.find(v=>v.id===e.target.value);setForm(f=>({...f,vehicle_id:e.target.value,fuel_type:preferredFuel(v)}))}}>
       <option value="">Selecione o caminhão</option>
       {(editRecord?vehicles:allowedVehicles).map(v=><option key={v.id} value={v.id}>{v.plate} — {v.model}</option>)}
      </select></label>
     <label>Data e hora *<input type="datetime-local" required value={form.fueling_at} onChange={e=>change('fueling_at',e.target.value)}/></label>
     <label>Posto de combustível<input value={form.station} placeholder="Nome do posto" onChange={e=>change('station',e.target.value)}/></label>
     <label>Combustível *<select required value={form.fuel_type} onChange={e=>change('fuel_type',e.target.value)}>
 {(editRecord?fuelOptions:vehicleFuels(vehicles.find(v=>v.id===form.vehicle_id))).map(t=><option key={t} value={t}>{t}</option>)}
 </select><small>{!editRecord&&vehicleFuels(vehicles.find(v=>v.id===form.vehicle_id)).length===1?'Combustível identificado automaticamente pelo veículo.':'Escolha entre os combustíveis permitidos para este veículo.'}</small></label>
     <div className="driver-form-two"><label>Quantidade ({fuelUnit(form.fuel_type)}) *<input required inputMode="decimal" type="number" min="0.001" step="0.001" placeholder="0,00" value={form.liters} onChange={e=>change('liters',e.target.value)}/></label>
     <label>Preço por {fuelUnit(form.fuel_type)} *<input required inputMode="decimal" type="number" min="0.0001" step="0.0001" value={form.unit_price} onChange={e=>change('unit_price',e.target.value)}/></label></div>
     <div className="driver-form-two"><label>Valor total (R$) · Automático<input required type="number" min="0" step="0.01" readOnly aria-readonly="true" tabIndex={-1} className="driver-calculated-total" value={form.total_amount} title="Calculado automaticamente: quantidade × preço unitário"/><small className="driver-calculated-hint">✓ Quantidade × preço por unidade</small></label>
     <label>Hodômetro (km) *<input required type="number" min="0" step="1" inputMode="numeric" value={form.odometer} onChange={e=>change('odometer',e.target.value)}/></label></div>
     <label className="driver-tank-toggle">
       <span className="driver-tank-copy"><strong>Tanque cheio</strong><small>Marque quando completar o tanque. Desmarcado significa abastecimento parcial.</small></span>
       <span className={'driver-tank-status '+(form.tank_fill_status==='full'?'is-full':'')}>{form.tank_fill_status==='full'?'Cheio':'Parcial'}</span>
       <input type="checkbox" role="switch" aria-label="Tanque cheio" checked={form.tank_fill_status==='full'}
         onChange={e=>change('tank_fill_status',e.target.checked?'full':'partial')}/>
     </label>
     <label>Observações<textarea rows="2" placeholder="Opcional" value={form.notes} onChange={e=>change('notes',e.target.value)}/></label>
     {editRecord&&<label>Motivo da correção *<textarea rows="2" minLength={5} required value={form.correction_reason} onChange={e=>change('correction_reason',e.target.value)} placeholder="Explique o que foi corrigido"/></label>}
     <div className="driver-photo-row">
      <DriverPhotoPicker title={'Comprovante'+(editRecord?' (opcional)':' *')} value={receipt} onSelect={setReceipt} onRemove={()=>setReceipt(null)} disabled={busy} compactPreview/>
      <DriverPhotoPicker title={'Hodômetro'+(editRecord?' (opcional)':' *')} value={odometerPhoto} onSelect={setOdometerPhoto} onRemove={()=>setOdometerPhoto(null)} disabled={busy} compactPreview/>
     </div>
     {message&&<div className="driver-flash is-error" role="alert"><AlertCircle size={17}/>{message}</div>}
     <button className="driver-save" disabled={busy}><Check size={19}/>{busy?'Salvando…':editRecord?'Salvar correção':'Salvar abastecimento'}</button>
    </form>
   </main>}
   {!formOpen&&<><nav className="driver-bottom" aria-label="Menu do motorista">
     <button className={tab==='history'?'selected':''} onClick={()=>setTab('history')}><History size={21}/><span>Histórico</span></button>
     <button className={tab==='averages'?'selected':''} onClick={()=>setTab('averages')}><BarChart3 size={21}/><span>Médias</span></button>
     {canMaintain&&<button className={tab==='maintenance'?'selected':''} onClick={()=>setTab('maintenance')}><Wrench size={21}/><span>Manutenção</span></button>}
     <button className={tab==='account'?'selected':''} onClick={()=>setTab('account')}><UserRound size={21}/><span>Perfil</span></button>
    </nav><button className="driver-fab" onClick={startNew} aria-label="Novo abastecimento" title="Registrar abastecimento"><Plus size={28}/></button></>}
  </div>
 </div>;
}
function localDateTime(value){const d=new Date(value),p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate())+'T'+p(d.getHours())+':'+p(d.getMinutes())}
