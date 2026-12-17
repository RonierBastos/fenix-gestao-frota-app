const base='https://lagqcyzboczcxwhezrhp.supabase.co';
const apikey='sb_publishable_EpJjWatupAJKvXUc5KrSCA_pFOE-Ysc';
let session,revision,renewing;
const sessionKey='fenix.cartoes.session.v1';
function remember(){
 try{sessionStorage.setItem(sessionKey,JSON.stringify(session))}catch{}
}
function forget(){
 session=null;
 try{sessionStorage.removeItem(sessionKey)}catch{}
}
function restore(){
 try{
  const saved=JSON.parse(sessionStorage.getItem(sessionKey));
  if(typeof saved?.token==='string'&&saved.token&&typeof saved.refresh==='string'&&saved.refresh&&Number.isFinite(saved.until))return saved;
 }catch{}
 forget();
 return null;
}
async function auth(type,payload){
 const res=await fetch(base+'/auth/v1/token?grant_type='+type,{method:'POST',headers:{apikey,'Content-Type':'application/json'},body:JSON.stringify(payload),cache:'no-store'});
 if(type==='refresh_token'&&[400,401,403].includes(res.status))forget();
 if(!res.ok&&res.status>=500)throw Error('Serviço temporariamente indisponível. Atualize a página para tentar de novo.');
 if(!res.ok)throw Error(res.status===429?'Muitas tentativas. Aguarde alguns minutos.':type==='password'?'Confira o e-mail e a senha usados na Gestão de Frota.':'Sessão expirada. Entre novamente.');
 const value=await res.json();
 if(type==='refresh_token'&&!session)throw Error('Sessão encerrada.');
 session={token:value.access_token,refresh:value.refresh_token,until:Date.now()+value.expires_in*1000};
 if(type==='refresh_token')remember();
}
async function query(method='GET',dados){
 if(!session)throw Error('Entre novamente.');
 if(session.until<Date.now()+60000){
  renewing??=auth('refresh_token',{refresh_token:session.refresh}).finally(()=>renewing=null);
  await renewing;
 }
 const write=method==='PATCH';
 const res=await fetch(base+'/rest/v1/fenix_cartoes_privado?select=rev'+(write?'&rev=eq.'+revision:',dados'),{method,headers:{apikey,Authorization:'Bearer '+session.token,'Content-Type':'application/json',Prefer:'return=representation'},body:write?JSON.stringify({rev:revision+1,dados}):undefined,cache:'no-store'});
 if([401,403].includes(res.status))forget();
 if(!res.ok)throw Error('Sem acesso aos cartões. Verifique a conexão e entre novamente.');
 const list=await res.json();
 if(!write&&list.length!==1)forget();
 if(list.length!==1)throw Error(write?'Os dados mudaram em outro aparelho. Atualize a página e refaça a edição.':'Esta conta não tem acesso aos cartões.');
 revision=list[0].rev;
 return list[0].dados;
}
export const persist=data=>query('PATCH',data);
export const refreshData=()=>query();
export async function start(){
 const form=document.querySelector('#signin'),error=document.querySelector('#loginError');
 function unlock(data){
  remember();
  form.reset();document.body.classList.remove('locked');form.remove();
  return data;
 }
 session=restore();
 if(session){
  form.inert=true;
  error.textContent='Verificando acesso…';
  try{return unlock(await query())}
  catch(err){
   error.textContent=err instanceof TypeError?'Confira a conexão e atualize a página para tentar novamente.':err.message;
   session=null;
  }finally{form.inert=false}
 }
 return new Promise(resolve=>{
  form.onsubmit=async e=>{
   e.preventDefault();const btn=form.querySelector('button');btn.disabled=true;error.textContent='Entrando…';
   try{
    forget();
    await auth('password',{email:form.email.value.trim(),password:form.password.value});
    const data=await query();
    resolve(unlock(data));
   }catch(err){error.textContent=err instanceof TypeError?'Não foi possível conectar. Confira sua internet.':err.message;form.password.value='';session=null}
   finally{btn.disabled=false}
  }
 });
}
export async function logout(){
 const token=session?.token;forget();document.body.classList.add('locked');
 try{if(token)await fetch(base+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey,Authorization:'Bearer '+token},signal:AbortSignal.timeout(3500)})}finally{location.reload()}
}
