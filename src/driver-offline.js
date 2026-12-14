// Fila local persistente: dados e fotos ficam em IndexedDB até confirmação no servidor.
// Cada operação possui UUID estável para impedir cadastros duplicados após quedas de conexão.
const DB_NAME='fenix-driver-offline-v1';
const STORE='jobs';
const DRAFTS='drafts';
const DB_VERSION=2;
const openDb=()=>new Promise((resolve,reject)=>{
 if(!('indexedDB' in window)){reject(new Error('Este navegador não oferece armazenamento local de anexos.'));return}
 const req=indexedDB.open(DB_NAME,DB_VERSION);
 req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE,{keyPath:'id'});if(!db.objectStoreNames.contains(DRAFTS))db.createObjectStore(DRAFTS,{keyPath:'id'})};
 req.onsuccess=()=>resolve(req.result);
 req.onerror=()=>reject(req.error||new Error('Não foi possível abrir o armazenamento local.'));
});
async function dbRun(mode,operation,storeName=STORE){
 const db=await openDb();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(storeName,mode);
  const store=tx.objectStore(storeName);
  let result;
  try{result=operation(store)}catch(err){db.close();reject(err);return}
  tx.oncomplete=()=>{db.close();resolve(result)};
  tx.onerror=()=>{db.close();reject(tx.error||new Error('Não foi possível salvar o arquivo no dispositivo.'))};
  tx.onabort=()=>{db.close();reject(tx.error||new Error('Armazenamento local interrompido.'))};
 });
}
// Alguns Android WebViews falham ao gravar objetos File/Blob no IndexedDB
// ("Failed to write blobs"). Guardamos bytes em ArrayBuffer, sem perda de qualidade,
// e reconstituímos os arquivos na leitura/sincronização.
async function packFile(value){
 if(!(value instanceof Blob))return value;
 return {__fenix_binary_file:true,name:value.name||'anexo',type:value.type||'application/octet-stream',
   bytes:await value.arrayBuffer(),lastModified:value.lastModified||Date.now()};
}
function unpackFile(value){
 if(!value?.__fenix_binary_file)return value;
 return new File([value.bytes],value.name,{type:value.type,lastModified:value.lastModified});
}
async function packFiles(files){
 return Promise.all((files||[]).map(packFile));
}
function unpackFiles(files){
 return (files||[]).map(unpackFile);
}

export async function storeDraft(userId,kind,value){
 const id=userId+':'+kind;
 const safe={...value};
 if('receipt' in safe)safe.receipt=await packFile(safe.receipt);
 if('odometerPhoto' in safe)safe.odometerPhoto=await packFile(safe.odometerPhoto);
 if('files' in safe)safe.files=await packFiles(safe.files);
 await dbRun('readwrite',store=>store.put({id,...safe,updatedAt:Date.now()}),DRAFTS);
}
export async function loadDraft(userId,kind){
 const request=await dbRun('readonly',store=>store.get(userId+':'+kind),DRAFTS);
 const stored=request?.result;
 if(!stored)return null;
 return {...stored,
  ...('receipt' in stored?{receipt:unpackFile(stored.receipt)}:{}),
  ...('odometerPhoto' in stored?{odometerPhoto:unpackFile(stored.odometerPhoto)}:{}),
  ...('files' in stored?{files:unpackFiles(stored.files)}:{})
 };
}
export async function clearDraft(userId,kind){
 await dbRun('readwrite',store=>store.delete(userId+':'+kind),DRAFTS);
}
export async function queueJob(job){
 if(navigator.storage?.persist)navigator.storage.persist().catch(()=>{});
 const safeFiles=await packFiles(job.files);
 const row={...job,files:safeFiles,id:job.id||crypto.randomUUID(),createdAt:Date.now(),uploaded:[],recordId:null,lastError:'',status:'pending'};
 await dbRun('readwrite',store=>store.put(row));
 return {...row,files:unpackFiles(safeFiles)};
}
export async function listJobs(userId){
 const db=await openDb();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readonly'),req=tx.objectStore(STORE).getAll();
  req.onsuccess=()=>resolve((req.result||[]).filter(x=>x.userId===userId).sort((a,b)=>a.createdAt-b.createdAt).map(job=>({...job,files:unpackFiles(job.files)})));
  req.onerror=()=>reject(req.error);
  tx.oncomplete=()=>db.close();tx.onerror=()=>db.close();
 });
}
// OTA não deve ser aplicada enquanto houver registros ou rascunhos não enviados,
// mesmo que tenham sido criados por outro motorista neste dispositivo.
export async function hasUnsentLocalData(){
 const db=await openDb();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction([STORE,DRAFTS],'readonly');
  const jobs=tx.objectStore(STORE).count();
  const drafts=tx.objectStore(DRAFTS).count();
  tx.oncomplete=()=>{db.close();resolve(jobs.result>0||drafts.result>0)};
  tx.onerror=()=>{db.close();reject(tx.error||new Error('Não foi possível verificar registros pendentes'))};
  tx.onabort=()=>{db.close();reject(tx.error||new Error('Verificação local abortada'))};
 });
}
async function saveJob(row){const safe={...row,files:await packFiles(row.files)};await dbRun('readwrite',store=>store.put(safe))}
export async function discardJob(id){await dbRun('readwrite',store=>store.delete(id))}
const duplicate=e=>e?.code==='23505'||/already exists|duplicate key|resource already exists|the resource already exists/i.test(e?.message||'');
function photoPath(job,file,index,recordId){
 const ext=(file.name.split('.').pop()||'jpg').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,8)||'jpg';
 return (job.kind==='fuel'?job.userId:recordId)+'/'+job.id+'-'+index+'.'+ext;
}
async function uploadPhoto(client,bucket,path,file){
 const {error}=await client.storage.from(bucket).upload(path,file,{upsert:false,contentType:file.type||'application/octet-stream'});
 if(error&&!duplicate(error))throw new Error('Falha ao enviar '+file.name+': '+error.message);
}
async function sendFuel(client,job){
 const {payload,files=[]}=job;
 if(!job.userId||!payload.vehicle_id)throw new Error('Dados de abastecimento inválidos');
 if(!job.uploaded)job.uploaded=[];
 const [receipt,odometer]=files;
 if(!receipt||!odometer)throw new Error('As duas fotos obrigatórias não foram armazenadas.');
 for(let i=0;i<2;i++){
  const path=photoPath(job,files[i],i);
  if(!job.uploaded.includes(i)){
   await uploadPhoto(client,'abastecimentos',path,files[i]);
   job.uploaded.push(i);await saveJob(job);
  }
 }
 const record={...payload,id:job.id,created_by:job.userId,
  receipt_photo_path:photoPath(job,receipt,0),odometer_photo_path:photoPath(job,odometer,1)};
 const {error}=await client.from('fuelings').insert(record);
 if(error){
  if(!duplicate(error))throw new Error(error.message);
  // Um conflito só é confirmado como sucesso se o próprio registro foi localizado.
  const {data, error:readError}=await client.from('fuelings').select('id').eq('id',job.id).eq('created_by',job.userId).maybeSingle();
  if(readError||!data)throw new Error('Não foi possível confirmar o abastecimento já existente. '+(readError?.message||''));
 }
}
async function sendMaintenance(client,job){
 if(!job.recordId){
  const {data,error}=await client.rpc('fenix_maintenance_submit_offline',{...job.payload,p_request_id:job.id});
  if(error)throw new Error(error.message);
  job.recordId=data;await saveJob(job);
 }
 if(!job.uploaded)job.uploaded=[];
 for(let i=0;i<(job.files||[]).length;i++){
  if(job.uploaded.includes(i))continue;
  const file=job.files[i],path=photoPath(job,file,i,job.recordId);
  await uploadPhoto(client,'fenix-maintenance',path,file);
  const {error}=await client.from('fenix_maintenance_attachments').insert({
   record_id:job.recordId,storage_path:path,filename:file.name.slice(0,240),
   mime_type:file.type||'application/octet-stream',byte_size:file.size,uploaded_by:job.userId
  });
  if(error&&!duplicate(error))throw new Error('Falha ao registrar anexo '+file.name+': '+error.message);
  job.uploaded.push(i);await saveJob(job);
 }
}
let syncing=null;
export async function syncJobs(client,userId){
 if(syncing)return syncing;
 syncing=(async()=>{
  if(!client||!userId||!navigator.onLine)return {sent:0,pending:(await listJobs(userId)).length};
  let sent=0;const errors=[];
  const jobs=await listJobs(userId);
  for(const job of jobs){
   // Nunca tentar enviar registros de outro usuário nesta sessão.
   if(job.userId!==userId)continue;
   try{
    if(job.kind==='fuel')await sendFuel(client,job);
    else if(job.kind==='maintenance')await sendMaintenance(client,job);
    else throw new Error('Tipo de registro desconhecido.');
    await discardJob(job.id);sent++;
   }catch(err){
    job.lastError=err?.message||'Falha na sincronização';
    await saveJob(job);
    errors.push(job.lastError);
    if(!navigator.onLine)break;
   }
  }
  return {sent,pending:(await listJobs(userId)).length,errors};
 })();
 try{return await syncing}finally{syncing=null}
}
