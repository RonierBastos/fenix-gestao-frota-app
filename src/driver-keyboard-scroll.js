import {useEffect} from 'react';

// Mantém o campo que está sendo digitado acima do teclado virtual Android.
// Funciona tanto quando o WebView redimensiona a página quanto quando apenas
// a viewport visual diminui.
export function useDriverKeyboardScroll(){
 useEffect(()=>{
  const root=document.querySelector('.driver-root');
  if(!root)return;
  const viewport=window.visualViewport;
  const body=root.querySelector('.driver-body');
  const originalRootPadding=root.style.paddingBottom;
  const originalBodyPadding=body?.style.paddingBottom||'';
  const originalScrollPadding=document.documentElement.style.scrollPaddingBottom;
  let raf=0;
  let timers=[];
  let keyboardOpen=false;
  const editable=el=>el instanceof HTMLElement&&el.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="hidden"]), textarea, select');
  const active=()=>{
   const el=document.activeElement;
   return editable(el)&&root.contains(el)?el:null;
  };
  const cancel=()=>{
   cancelAnimationFrame(raf);
   timers.forEach(clearTimeout);
   timers=[];
  };
  const positionField=()=>{
   const el=active();
   if(!el)return;
   const visibleHeight=viewport?.height||window.innerHeight;
   const visibleTop=viewport?.offsetTop||0;
   const visibleBottom=visibleTop+visibleHeight;
   // O valor é diferente conforme o WebView usa adjustResize ou sobreposição.
   const covered=Math.max(0,window.innerHeight-visibleBottom);
   const reserved=Math.max(115,covered+115);
   root.style.paddingBottom=reserved+'px';
   if(body)body.style.paddingBottom=reserved+'px';
   document.documentElement.style.scrollPaddingBottom='115px';

   // Centralizar evita o campo ficar rente ao teclado e também atende
   // celulares que não enviam o evento resize durante a abertura.
   const rect=el.getBoundingClientRect();
   const safeTop=visibleTop+22;
   const safeBottom=visibleBottom-110;
   if(rect.bottom>safeBottom||rect.top<safeTop){
    const desiredTop=visibleTop+Math.max(60,(visibleHeight-rect.height)*0.36);
    const shift=rect.top-desiredTop;
    if(Math.abs(shift)>2){
     window.scrollBy({top:shift,behavior:'instant'});
     // Se houver contêiner com rolagem própria, este fallback também o move.
     timers.push(setTimeout(()=>{
      const after=el.getBoundingClientRect();
      if(after.bottom>visibleBottom-75||after.top<visibleTop+12){
       el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
      }
     },70));
    }
   }
  };
  const adjust=()=>{
   cancel();
   if(!active())return;
   raf=requestAnimationFrame(positionField);
   // Teclados Android animam sua altura; acompanhar o fim da animação.
   [100,250,450,700].forEach(ms=>timers.push(setTimeout(positionField,ms)));
  };
  const onFocus=e=>{
   if(!editable(e.target)||!root.contains(e.target))return;
   keyboardOpen=true;
   root.classList.add('driver-keyboard-open');
   adjust();
  };
  const onBlur=()=>{
   timers.push(setTimeout(()=>{
    if(active()){adjust();return}
    keyboardOpen=false;
    root.classList.remove('driver-keyboard-open');
    root.style.paddingBottom=originalRootPadding;
    if(body)body.style.paddingBottom=originalBodyPadding;
    document.documentElement.style.scrollPaddingBottom=originalScrollPadding;
   },180));
  };
  document.addEventListener('focusin',onFocus);
  document.addEventListener('focusout',onBlur);
  viewport?.addEventListener('resize',adjust);
  viewport?.addEventListener('scroll',adjust);
  window.addEventListener('resize',adjust);
  return ()=>{
   document.removeEventListener('focusin',onFocus);
   document.removeEventListener('focusout',onBlur);
   viewport?.removeEventListener('resize',adjust);
   viewport?.removeEventListener('scroll',adjust);
   window.removeEventListener('resize',adjust);
   cancel();
   root.classList.remove('driver-keyboard-open');
   root.style.paddingBottom=originalRootPadding;
   if(body)body.style.paddingBottom=originalBodyPadding;
   document.documentElement.style.scrollPaddingBottom=originalScrollPadding;
  };
 },[]);
}
