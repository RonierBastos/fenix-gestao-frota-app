import React,{useCallback,useEffect,useState} from 'react';
import {Cloud,CloudOff,RefreshCw} from 'lucide-react';
import {listJobs,syncJobs} from './driver-offline.js';
import './driver-offline-status.css';

export default function OfflineQueueStatus({client,userId,onSent}){
 const [count,setCount]=useState(0),[online,setOnline]=useState(navigator.onLine);
 const [sending,setSending]=useState(false),[notice,setNotice]=useState('');
 const refresh=useCallback(async()=>{
  if(!userId){setCount(0);return}
  try{setCount((await listJobs(userId)).length)}
  catch(e){setNotice('Armazenamento local indisponível: '+e.message)}
 },[userId]);
 const send=useCallback(async()=>{
  if(!client||!userId||!navigator.onLine){await refresh();return}
  setSending(true);
  try{
   const result=await syncJobs(client,userId);
   setCount(result.pending);
   if(result.sent){setNotice(result.sent+' registro(s) sincronizado(s) com sucesso.');onSent?.()}
   else if(result.errors?.length)setNotice('Envio pendente: '+result.errors[0]);
   else if(!result.pending)setNotice('');
  }catch(e){setNotice('Fila ainda armazenada no aparelho: '+(e?.message||'Erro de sincronização'))}
  finally{setSending(false)}
 },[client,userId,refresh,onSent]);
 useEffect(()=>{
  if(!userId)return;
  const onlineHandler=()=>{setOnline(navigator.onLine);if(navigator.onLine)send()};
  const queueHandler=()=>{refresh();if(navigator.onLine)send()};
  const visible=()=>{if(document.visibilityState==='visible'){refresh();if(navigator.onLine)send()}};
  window.addEventListener('online',onlineHandler);
  window.addEventListener('offline',onlineHandler);
  window.addEventListener('fenix:offline-queue-updated',queueHandler);
  document.addEventListener('visibilitychange',visible);
  refresh();if(navigator.onLine)send();
  const timer=window.setInterval(()=>{if(navigator.onLine)send();else refresh()},30000);
  return()=>{
   clearInterval(timer);window.removeEventListener('online',onlineHandler);window.removeEventListener('offline',onlineHandler);
   window.removeEventListener('fenix:offline-queue-updated',queueHandler);document.removeEventListener('visibilitychange',visible);
  };
 },[userId,client,refresh,send]);
 if(!count&&!notice&&online)return null;
 return <div className={'driver-offline-status '+(!online?'is-offline':'')} role="status" aria-live="polite">
  <span>{online?<Cloud size={17}/>:<CloudOff size={17}/>}</span>
  <div><strong>{online?count?'Registros aguardando sincronização':'Sincronização':'Sem internet — dados salvos no aparelho'}</strong>
   {count>0&&<small>{count} registro(s) com fotos guardados localmente. Não desinstale o app nem limpe os dados do navegador.</small>}
   {notice&&<small>{notice}</small>}
  </div>
  {online&&count>0&&<button type="button" onClick={send} disabled={sending} title="Tentar sincronizar agora"><RefreshCw size={17}/>{sending?'Enviando':'Enviar'}</button>}
 </div>;
}
