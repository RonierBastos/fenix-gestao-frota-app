import React,{useEffect,useRef,useState} from 'react';
import {Camera,Image as ImageIcon,CheckCircle2,Maximize2,X,Trash2} from 'lucide-react';
import './driver-photo-picker.css';

// A prévia confirma a seleção local; a sincronização com o servidor é separada.
export default function DriverPhotoPicker({title,value,onSelect,onRemove,disabled=false,multiple=false,accept='image/*',cameraOnly=false,compactPreview=false}){
 const cameraRef=useRef(null),galleryRef=useRef(null);
 const [previewUrl,setPreviewUrl]=useState(''),[enlarged,setEnlarged]=useState(false);
 const [preparing,setPreparing]=useState(false),[photoError,setPhotoError]=useState('');
 const photo=!Array.isArray(value)&&value instanceof Blob&&value.type?.startsWith('image/');
 useEffect(()=>{
  if(!photo){setPreviewUrl('');return}
  const url=URL.createObjectURL(value);
  setPreviewUrl(url);
  return()=>URL.revokeObjectURL(url);
 },[photo,value]);
 useEffect(()=>{if(!value)setEnlarged(false)},[value]);
 // O seletor do Android pode entregar JPEG/HEIC que o elemento Image do
 // WebView não decodifica, mesmo quando os bytes estão corretos.
 // Copiar os bytes primeiro: falha de prévia NÃO deve impedir o anexo.
 const makeDurablePhoto=async file=>{
  if(!file?.size)throw new Error('O arquivo da foto está vazio. Tire outra foto.');
  const type=file.type||(/\\.heic$/i.test(file.name)?'image/heic':/\\.heif$/i.test(file.name)?'image/heif':'image/jpeg');
  const original=new File([await file.arrayBuffer()],file.name||'foto.jpg',{
   type,lastModified:Date.now()
  });
  if(!type.startsWith('image/')||/heic|heif/i.test(type))return original;
  return new Promise(resolve=>{
   let finished=false;
   const src=URL.createObjectURL(original);
   const img=new Image();
   const stop=result=>{
    if(finished)return;
    finished=true;
    clearTimeout(timeout);
    URL.revokeObjectURL(src);
    resolve(result||original);
   };
   // A conversão serve apenas para reduzir tamanho. Se o WebView não
   // conseguir ler a prévia, o JPEG original continua sendo anexado.
   const timeout=setTimeout(()=>stop(original),4500);
   img.onload=()=>{
    try{
     const max=2560,scale=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));
     const canvas=document.createElement('canvas');
     canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
     canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
     const ctx=canvas.getContext('2d');
     if(!ctx){stop(original);return}
     ctx.drawImage(img,0,0,canvas.width,canvas.height);
     canvas.toBlob(blob=>{
      if(!blob){stop(original);return}
      const filename=(file.name||'foto').replace(/\\.[^.]+$/,'')+'.jpg';
      stop(new File([blob],filename,{type:'image/jpeg',lastModified:Date.now()}));
     },'image/jpeg',0.90);
    }catch{stop(original)}
   };
   img.onerror=()=>stop(original);
   img.src=src;
  });
 };
 const choose=async e=>{
  const selected=Array.from(e.target.files||[]);
  if(!selected.length)return;
  setPreparing(true);setPhotoError('');
  try{
   const copies=[];
   for(const file of selected)copies.push(await makeDurablePhoto(file));
   onSelect(multiple?copies:copies[0]);
  }catch(error){
   setPhotoError('Falha ao preparar foto: '+(error?.message||'Selecione a foto novamente.'));
  }finally{
   e.target.value='';
   setPreparing(false);
  }
 };
 return <div className={"fenix-photo-choice"+(compactPreview?" is-compact":"")}>
  <strong>{title}</strong>
  {compactPreview&&photo&&previewUrl&&<div className="fenix-photo-attached" role="status">
    <CheckCircle2 size={14}/> Foto anexada
   </div>}
  <div className={'fenix-photo-actions'+(cameraOnly?' camera-only':'')}>
   <button type="button" disabled={disabled||preparing} onClick={()=>cameraRef.current?.click()}><Camera size={17}/> Tirar foto</button>
   {!cameraOnly&&<button type="button" disabled={disabled||preparing} onClick={()=>galleryRef.current?.click()}><ImageIcon size={17}/> Escolher da galeria</button>}
  </div>
  {preparing&&<small role="status">Preparando foto para salvar com segurança…</small>}
  {photoError&&<small role="alert" style={{color:'#d55b54'}}>{photoError}</small>}
  <input ref={cameraRef} type="file" accept="image/*" capture="environment" onChange={choose} disabled={disabled} tabIndex={-1} aria-label={'Usar câmera: '+title}/>
  {!cameraOnly&&<input ref={galleryRef} type="file" accept={accept} multiple={multiple} onChange={choose} disabled={disabled} tabIndex={-1} aria-label={'Escolher arquivo: '+title}/>}
  {photo&&previewUrl&&(compactPreview?
   <div className="fenix-photo-preview is-compact-preview">
    <button type="button" className="fenix-photo-thumbnail" onClick={()=>setEnlarged(true)}
      aria-label={'Ampliar foto de '+title}>
     <img src={previewUrl} alt={'Foto selecionada: '+title}/><Maximize2 size={17}/>
    </button>
    {typeof onRemove==='function'&&<button type="button" className="fenix-photo-remove-icon"
      disabled={disabled} onClick={()=>{if(window.confirm('Remover a foto de '+title+'?'))onRemove()}} title={'Remover foto de '+title} aria-label={'Remover foto de '+title}>
     <Trash2 size={17}/>
    </button>}
   </div>:
   <div className="fenix-photo-preview">
    <button type="button" className="fenix-photo-thumbnail" onClick={()=>setEnlarged(true)} aria-label={'Ampliar foto de '+title}>
     <img src={previewUrl} alt={'Foto selecionada: '+title}/><Maximize2 size={17}/>
    </button>
    <div className="fenix-photo-preview-meta">
     <span><CheckCircle2 size={15}/> Foto anexada</span>
     <small>Pronta para salvar neste aparelho. O envio será confirmado após a sincronização.</small>
     {typeof onRemove==='function'&&<button type="button" onClick={onRemove} disabled={disabled}><Trash2 size={14}/> Remover foto</button>}
    </div>
   </div>)}
  {value&&!photo&&<small>{typeof value==='string'?value:Array.isArray(value)?value.map(f=>f.name).join(', '):value.name}</small>}
  {enlarged&&previewUrl&&<div className="fenix-photo-overlay" role="dialog" aria-modal="true" aria-label={'Visualizar foto de '+title}
     onClick={()=>setEnlarged(false)}>
     <button type="button" aria-label="Fechar foto" onClick={()=>setEnlarged(false)}><X size={24}/></button>
     <img src={previewUrl} alt={'Foto ampliada: '+title} onClick={e=>e.stopPropagation()}/>
   </div>}
 </div>;
}
