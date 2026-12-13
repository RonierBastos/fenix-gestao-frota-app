import React,{useRef} from 'react';
import {Camera,Image as ImageIcon} from 'lucide-react';
import './driver-photo-picker.css';

// capture="environment" solicita a câmera traseira em celulares compatíveis.
// Sem capture, o seletor nativo permite escolher fotos salvas no aparelho.
export default function DriverPhotoPicker({title,value,onSelect,disabled=false,multiple=false,accept='image/*',cameraOnly=false}){
 const cameraRef=useRef(null),galleryRef=useRef(null);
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
  {value&&<small>{typeof value==='string'?value:Array.isArray(value)?value.map(f=>f.name).join(', '):value.name}</small>}
 </div>;
}
