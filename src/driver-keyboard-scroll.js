import {useEffect} from 'react';

// Mantém o campo ativo visível quando o teclado virtual cobre o formulário.
export function useDriverKeyboardScroll(){
 useEffect(()=>{
  const root=document.querySelector('.driver-root');
  if(!root)return;
  const viewport=window.visualViewport;
  let pending=0;
  let delayed=0;
  const originalPadding=root.style.paddingBottom;
  const editable=el=>el instanceof HTMLElement&&el.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="file"]), textarea, select');
  const focused=()=>{
   const el=document.activeElement;
   return editable(el)&&root.contains(el)?el:null;
  };
  const ensureVisible=()=>{
   const el=focused();
   if(!el){root.style.paddingBottom=originalPadding;return}
   const visibleBottom=viewport?viewport.offsetTop+viewport.height:window.innerHeight;
   const hidden=Math.max(0,window.innerHeight-visibleBottom);
   // Deixa espaço para o último campo poder subir acima do teclado.
   root.style.paddingBottom=Math.max(48,hidden+48)+'px';
   const rect=el.getBoundingClientRect();
   const safeBottom=visibleBottom-28;
   const safeTop=(viewport?.offsetTop||0)+12;
   if(rect.bottom>safeBottom){
    window.scrollBy({top:rect.bottom-safeBottom,behavior:'instant'});
   }else if(rect.top<safeTop){
    window.scrollBy({top:rect.top-safeTop,behavior:'instant'});
   }
  };
  const schedule=()=>{
   cancelAnimationFrame(pending);
   clearTimeout(delayed);
   pending=requestAnimationFrame(ensureVisible);
   // O teclado Android pode terminar a animação depois do foco.
   delayed=setTimeout(ensureVisible,260);
  };
  const onFocus=e=>{if(editable(e.target)&&root.contains(e.target))schedule()};
  const onBlur=()=>{setTimeout(()=>{if(!focused())root.style.paddingBottom=originalPadding},120)};
  document.addEventListener('focusin',onFocus);
  document.addEventListener('focusout',onBlur);
  viewport?.addEventListener('resize',schedule);
  viewport?.addEventListener('scroll',schedule);
  window.addEventListener('resize',schedule);
  return ()=>{
   document.removeEventListener('focusin',onFocus);
   document.removeEventListener('focusout',onBlur);
   viewport?.removeEventListener('resize',schedule);
   viewport?.removeEventListener('scroll',schedule);
   window.removeEventListener('resize',schedule);
   cancelAnimationFrame(pending);clearTimeout(delayed);
   root.style.paddingBottom=originalPadding;
  };
 },[]);
}
