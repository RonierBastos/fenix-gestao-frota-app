import React,{useEffect,useRef,useState} from 'react';
import {Camera,Image as ImageIcon,CheckCircle2,Maximize2,X,Trash2} from 'lucide-react';
import './driver-photo-picker.css';

// A prévia confirma a seleção local; a sincronização com o servidor é separada.
export default function DriverPhotoPicker({title,value,onSelect,onRemove,disabled=false,multiple=false,accept='image/*',cameraOnly=false}){
 const cameraRef=useRef(null),galleryRef=useRef(null);
 const [previewUrl,setPreviewUrl]=useState(''),[enlarged,setEnlarged]=useState(false);
 const photo=!Array.isArray(value)&&value instanceof Blob&&value.type?.startsWith('image/');
 useEffect(()=>{
  if(!photo){setPreviewUrl('');return}
  const url=URL.createObjectURL(value);
  setPreviewUrl(url);
  return()=>URL.revokeObjectURL(url);
 },[photo,value]);
 useEffect(()=>{if(!value)setEnlarged(false)},[value]);
 const choose=e=>{
  const selected=Array.from(e.target.files||[]);
  e.target.value='';
  if(selected.length)onSelect(multiple?selected:selected[0]);
 };
 return <div className="fenix-photo-choice">
  <strong>{title}</strong>
  <div className={'fenix-photo-actions'+(cameraOnly?' camera-only':'')}>
   <button type="button" disabled={disabled} onClick={()=>cameraRef.current?.click()}><Camera size={17}/> Tirar foto</button>
   {!cameraOnly&&<button type="button" disabled={disabled} onClick={()=>galleryRef.current?.click()}><ImageIcon size={17}/> Escolher da galeria</button>}
  </div>
  <input ref={cameraRef} type="file" accept="image/*" capture="environment" onChange={choose} disabled={disabled} tabIndex={-1} aria-label={'Usar câmera: '+title}/>
  {!cameraOnly&&<input ref={galleryRef} type="file" accept={accept} multiple={multiple} onChange={choose} disabled={disabled} tabIndex={-1} aria-label={'Escolher arquivo: '+title}/>}
  {photo&&previewUrl&&<div className="fenix-photo-preview">
   <button type="button" className="fenix-photo-thumbnail" onClick={()=>setEnlarged(true)} aria-label={'Ampliar foto de '+title}>
    <img src={previewUrl} alt={'Foto selecionada: '+title}/><Maximize2 size={17}/>
   </button>
   <div className="fenix-photo-preview-meta">
    <span><CheckCircle2 size={15}/> Foto anexada</span>
    <small>Pronta para salvar neste aparelho. O envio será confirmado após a sincronização.</small>
    {typeof onRemove==='function'&&<button type="button" onClick={onRemove} disabled={disabled}><Trash2 size={14}/> Remover foto</button>}
   </div>
  </div>}
  {value&&!photo&&<small>{typeof value==='string'?value:Array.isArray(value)?value.map(f=>f.name).join(', '):value.name}</small>}
  {enlarged&&previewUrl&&<div className="fenix-photo-overlay" role="dialog" aria-modal="true" aria-label={'Visualizar foto de '+title}
     onClick={()=>setEnlarged(false)}>
     <button type="button" aria-label="Fechar foto" onClick={()=>setEnlarged(false)}><X size={24}/></button>
     <img src={previewUrl} alt={'Foto ampliada: '+title} onClick={e=>e.stopPropagation()}/>
   </div>}
 </div>;
}
