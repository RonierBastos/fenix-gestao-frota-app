import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { hasUnsentLocalData } from './driver-offline.js';

const OTA_ORIGIN = 'https://ronierbastos.github.io/fenix-gestao-frota-app/ota/';
const SCHEMA = 1;
const CHECK_INTERVAL_MS = 6*60*60*1000;
const LAST_CHECK_KEY = 'fenix:ota-last-check';
let inFlight = null;
let started = false;

function compareVersions(a,b){
 const parts=s=>String(s||'0.0.0').split('.').map(n=>Number(n)||0);
 const x=parts(a),y=parts(b);
 for(let i=0;i<3;i++){if((x[i]||0)!==(y[i]||0))return (x[i]||0)>(y[i]||0)?1:-1}
 return 0;
}
function validManifest(m){
 if(!m||m.schema!==SCHEMA||m.channel!=='stable'||m.minNativeSchema!==1)return false;
 if(!/^\d+\.\d+\.\d+$/.test(m.version||''))return false;
 if(!/^[a-f0-9]{64}$/i.test(m.checksum||''))return false;
 if(typeof m.url!=='string'||!m.url.startsWith(OTA_ORIGIN+'bundles/'))return false;
 try{const url=new URL(m.url);return url.protocol==='https:'&&url.hostname==='ronierbastos.github.io'&&url.pathname.endsWith('.zip')}
 catch{return false}
}
async function checkForUpdate(){
 if(!Capacitor.isNativePlatform()||!navigator.onLine)return;
 if(inFlight)return inFlight;
 inFlight=(async()=>{
  try{
   // Falhar fechado caso a base local não possa ser verificada.
   if(await hasUnsentLocalData())return;
   const {bundle}=await CapacitorUpdater.current();
   const controller=new AbortController();
   const timer=setTimeout(()=>controller.abort(),8000);
   let manifest;
   try{
    const response=await fetch(OTA_ORIGIN+'manifest.json?t='+Date.now(),{
     cache:'no-store',signal:controller.signal,redirect:'error'
    });
    if(!response.ok)return;
    manifest=await response.json();
   }finally{clearTimeout(timer)}
   if(!validManifest(manifest))return;
   const current=bundle?.version&&bundle.version!=='builtin'?bundle.version:'0.0.0';
   if(compareVersions(manifest.version,current)<=0)return;
   // Reconfirma o estado para evitar começar download quando houve novos registros.
   if(await hasUnsentLocalData())return;
   const info=await CapacitorUpdater.download({
    version:manifest.version,url:manifest.url,checksum:manifest.checksum
   });
   // Se alguém criou registro ou rascunho enquanto baixávamos, não agendar troca.
   if(await hasUnsentLocalData())return;
   // A atualização não recarrega a tela em uso: só é aplicada após a saída do app.
   await CapacitorUpdater.next({id:info.id});
  }catch(e){console.warn('[Fenix OTA] Atualização não aplicada:',e?.message||e)}
  finally{try{localStorage.setItem(LAST_CHECK_KEY,String(Date.now()))}catch{}}
 })();
 try{await inFlight}finally{inFlight=null}
}
export function startNativeUpdates(){
 if(!Capacitor.isNativePlatform()||started)return;
 started=true;
 // Marca versão carregada: o plugin faz rollback sozinho se uma versão falhar ao abrir.
 CapacitorUpdater.notifyAppReady().catch(e=>console.warn('[Fenix OTA] Confirmação da abertura:',e));
 const maybeCheck=()=>{
  const last=Number(localStorage.getItem(LAST_CHECK_KEY)||0);
  if(navigator.onLine&&Date.now()-last>=CHECK_INTERVAL_MS)void checkForUpdate();
 };
 const onVisible=()=>{if(document.visibilityState==='visible')maybeCheck()};
 window.addEventListener('online',maybeCheck);
 document.addEventListener('visibilitychange',onVisible);
 setTimeout(maybeCheck,3500);
}
