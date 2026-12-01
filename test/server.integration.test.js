'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const net=require('node:net');

function tempPort(){
 return new Promise((resolve,reject)=>{
  const s=net.createServer();
  s.once('error',reject);
  s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});
 });
}
async function waitReady(url,child){
 for(let i=0;i<100;i++){
  if(child.exitCode!==null)throw new Error('Servidor encerrou antes de iniciar: '+child.exitCode);
  try{const r=await fetch(url+'/api/version');if(r.status===200)return;}catch{}
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 throw new Error('Servidor de teste não iniciou.');
}
test('fluxos reais de API, revogação e persistência entre reinicializações',{timeout:45000},async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'minibar-auth-'));
 const source=path.join(__dirname,'..');
 fs.copyFileSync(path.join(source,'server.js'),path.join(dir,'server.js'));
 fs.copyFileSync(path.join(source,'permissions.js'),path.join(dir,'permissions.js'));
 fs.mkdirSync(path.join(dir,'data'));
 fs.mkdirSync(path.join(dir,'public'));
 // Use the dependencies installed for the test runner, without copying any live credentials.
 fs.symlinkSync(path.join(source,'node_modules'),path.join(dir,'node_modules'),'dir');
 const port=await tempPort(),root='http://127.0.0.1:'+port;
 let child=null;
 const start=async()=>{
  child=spawn(process.execPath,['server.js'],{cwd:dir,env:{...process.env,PORT:String(port),DATABASE_URL:'',NODE_ENV:'test',ADMIN_USERNAME:'owner-test',ADMIN_PASSWORD:'teste-senha-segura-para-proprietario',ADMIN_NAME:'Proprietário de Teste'},stdio:'ignore'});
  await waitReady(root,child);
 };
 const stop=async()=>{
  if(!child || child.exitCode!==null)return;
  const proc=child;proc.kill('SIGTERM');
  await new Promise(resolve=>{proc.once('exit',resolve);setTimeout(resolve,3000);});
  child=null;
 };
 t.after(async()=>{await stop();fs.rmSync(dir,{recursive:true,force:true});});
 const req=async(method,url,data,cookie)=>{
  const response=await fetch(root+url,{method,headers:{...(data?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{})},...(data?{body:JSON.stringify(data)}:{})});
  const json=await response.json();
  return {status:response.status,json,cookie:response.headers.get('set-cookie')?.split(';')[0]};
 };
 await start();
 let result=await req('POST','/api/auth/login',{username:'owner-test',password:'teste-senha-segura-para-proprietario'});
 assert.equal(result.status,200);const ownerCookie=result.cookie;
 assert.equal((await req('GET','/api/admin/permissions',null,ownerCookie)).status,200);
 const roles={};
 for(const [sector,name] of [['Recepção','Recepcao Teste'],['Governança','Governanca Teste'],['Mini Bar','MiniBar Teste']]){
  const username='test'+Object.keys(roles).length;
  const created=await req('POST','/api/admin/users',{sector,name,username,password:'senha-de-testes-1234'},ownerCookie);
  assert.equal(created.status,201,JSON.stringify(created.json));roles[sector]={username,id:created.json.id};
  const login=await req('POST','/api/auth/login',{username,password:'senha-de-testes-1234'});
  assert.equal(login.status,200);roles[sector].cookie=login.cookie;
 }
 const reception=roles['Recepção'].cookie,gov=roles['Governança'].cookie,mini=roles['Mini Bar'].cookie;
 assert.equal((await req('GET','/api/admin/users',null,reception)).status,403);
 let exit=await req('POST','/api/requests',{kind:'saida_pendente',room:'601'},reception);
 assert.equal(exit.status,201,JSON.stringify(exit.json));
 let op=await req('POST','/api/requests',{kind:'operacional',room:'602'},reception);
 assert.equal(op.status,201);
 assert.equal((await req('PATCH','/api/requests/'+exit.json.id,{status:'respondida',situation:'APARTAMENTO VAGO LIMPO'},gov)).status,200);
 assert.equal((await req('PATCH','/api/requests/'+exit.json.id,{status:'respondida'},mini)).status,403);
 assert.equal((await req('PATCH','/api/requests/'+op.json.id,{status:'em atendimento'},mini)).status,200);
 assert.equal((await req('PATCH','/api/requests/'+op.json.id,{status:'concluida'},gov)).status,403);
 assert.equal((await req('POST','/api/conferences',{room:'603'},reception)).status,201);
 const change=await req('PATCH','/api/admin/permissions',{sector:'Recepção',grants:{'requests.create.exit':false}},ownerCookie);
 assert.equal(change.status,200);
 assert.equal((await req('POST','/api/requests',{kind:'saida_pendente',room:'604'},reception)).status,403);
 assert.equal((await req('POST','/api/requests',{kind:'operacional',room:'605'},reception)).status,201);
 assert.equal((await req('POST','/api/requests',{kind:'saida_pendente',room:'606'},ownerCookie)).status,201);
 const before=(await req('GET','/api/auth/permissions',null,ownerCookie));
 assert.equal(before.json.owner,true);
 await stop();
 await start();
 result=await req('POST','/api/auth/login',{username:'owner-test',password:'teste-senha-segura-para-proprietario'});
 assert.equal(result.status,200);
 assert.equal((await req('POST','/api/requests',{kind:'saida_pendente',room:'607'},reception)).status,403);
 assert.equal((await req('GET','/api/admin/permissions',null,result.cookie)).json.matrix.sectors['Recepção']['requests.create.exit'],false);
});
