import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Armazena o shell do aplicativo (HTML, JS e CSS) para permitir reabertura sem rede.
// Os dados e as fotos dos formulários ficam separadamente no IndexedDB do aparelho.
function offlineShell(){
 const base=process.env.GITHUB_PAGES==='true'?'/fenix-gestao-frota-app/':'/';
 return {
  name:'fenix-offline-shell',
  apply:'build',
  generateBundle(options,bundle){
   const assets=Object.keys(bundle).filter(name=>/\.(?:js|css|svg|png|jpg|webp|woff2?)$/i.test(name));
   const urls=[base,base+'index.html',...assets.map(name=>base+name)];
   const cacheName='fenix-app-shell-'+Date.now();
   const source=`
const SHELL_CACHE=${JSON.stringify(cacheName)};
const PRECACHE=${JSON.stringify(urls)};
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(SHELL_CACHE).then(cache=>cache.addAll(PRECACHE)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
 event.waitUntil(Promise.all([
  caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('fenix-app-shell-')&&key!==SHELL_CACHE).map(key=>caches.delete(key)))),
  self.clients.claim()
 ]));
});
self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET'||new URL(request.url).origin!==self.location.origin)return;
 if(request.mode==='navigate'){
  event.respondWith(fetch(request).then(response=>{
   if(response.ok){const copy=response.clone();caches.open(SHELL_CACHE).then(cache=>cache.put(request,copy)).catch(()=>{});}
   return response;
  }).catch(async()=>await caches.match(request)||await caches.match(${JSON.stringify(base+'index.html')})||await caches.match(${JSON.stringify(base)})));
  return;
 }
 event.respondWith(caches.match(request).then(found=>found||fetch(request).then(response=>{
  if(response.ok){const copy=response.clone();caches.open(SHELL_CACHE).then(cache=>cache.put(request,copy)).catch(()=>{});}
  return response;
 })));
});
`;
   this.emitFile({type:'asset',fileName:'sw.js',source});
  }
 };
}
export default defineConfig({
 plugins:[react(),offlineShell()],
 base:process.env.GITHUB_PAGES==='true'?'/fenix-gestao-frota-app/':'/',
 server:{host:'127.0.0.1',port:5173}
});
