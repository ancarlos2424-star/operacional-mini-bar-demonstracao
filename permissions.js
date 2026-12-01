// Central authorization policy. The effective matrix is stored in db.settings.permissions
// (inside the existing Supabase app_state JSONB document), not hard-coded per request.
'use strict';

const SECTORS = ['Recepção', 'Mini Bar', 'Governança', 'Gerência'];
const CAPABILITIES = Object.freeze({
  'bootstrap.read':'Abrir dados básicos',
  'dashboard.read':'Ver indicadores iniciais',
  'events.subscribe':'Receber notificações',
  'requests.read':'Consultar solicitações',
  'requests.create.operational':'Enviar solicitação ao Mini Bar',
  'requests.create.exit':'Encaminhar saída pendente à Governança',
  'requests.update.operational':'Atender solicitação do Mini Bar',
  'requests.update.exit':'Responder saída pendente',
  'conferences.read':'Consultar conferências',
  'conferences.create':'Solicitar conferência',
  'conferences.update':'Realizar conferência',
  'losses.read':'Consultar perdas',
  'losses.create':'Registrar perda',
  'occurrences.read':'Consultar ocorrências',
  'occurrences.create':'Criar ocorrência',
  'occurrences.update':'Responder ocorrência',
  'extensions.read':'Consultar prorrogações',
  'extensions.create':'Registrar prorrogação',
  'chat.read':'Ler comunicação',
  'chat.send':'Enviar mensagens',
  'chat.markRead':'Confirmar leitura de mensagens',
  'floors.read':'Consultar divisão de andares',
  'users.read':'Consultar contas',
  'users.create':'Criar conta',
  'users.update':'Editar conta',
  'staff.read':'Consultar equipe',
  'staff.create':'Cadastrar funcionário',
  'staff.update':'Editar funcionário',
  'audit.read':'Consultar auditoria',
  'config.read':'Consultar personalização',
  'config.create':'Criar personalização',
  'config.update':'Editar personalização',
  'floors.update':'Editar divisão de andares',
  'products.update':'Editar produtos e preços',
  'permissions.read':'Consultar matriz de permissões',
  'permissions.update':'Alterar matriz de permissões'
});
const DEFAULT_GRANTS = Object.freeze({
  'Recepção':['bootstrap.read','dashboard.read','events.subscribe','requests.read','requests.create.operational','requests.create.exit','conferences.read','conferences.create','losses.read','losses.create','occurrences.read','extensions.read','extensions.create','chat.read','chat.send','chat.markRead'],
  'Mini Bar':['bootstrap.read','dashboard.read','events.subscribe','requests.read','requests.update.operational','conferences.read','conferences.update','losses.read','losses.create','occurrences.read','occurrences.create','extensions.read','chat.read','chat.send','chat.markRead','floors.read'],
  'Governança':['bootstrap.read','dashboard.read','events.subscribe','requests.read','requests.update.exit','losses.read','occurrences.read','occurrences.update','chat.read','chat.send','chat.markRead'],
  'Gerência':['bootstrap.read','dashboard.read','events.subscribe','requests.read','losses.read','extensions.read','chat.read','chat.send','chat.markRead']
});
function normalizeSector(value) {
  const key = String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
  return {recepcao:'Recepção',minibar:'Mini Bar',governanca:'Governança',gerencia:'Gerência'}[key] || '';
}
function defaultMatrix() {
  return {version:1,sectors:Object.fromEntries(SECTORS.map(s => [s,Object.fromEntries(DEFAULT_GRANTS[s].map(k=>[k,true]))])),users:{}};
}
function ensureMatrix(settings) {
  if (!settings.permissions || typeof settings.permissions !== 'object' || Array.isArray(settings.permissions)) settings.permissions=defaultMatrix();
  const m=settings.permissions;
  if (!m.sectors || typeof m.sectors !== 'object' || Array.isArray(m.sectors)) m.sectors={};
  if (!m.users || typeof m.users !== 'object' || Array.isArray(m.users)) m.users={};
  for (const sector of SECTORS) {
    if (!m.sectors[sector] || typeof m.sectors[sector] !== 'object' || Array.isArray(m.sectors[sector])) m.sectors[sector]={};
    // Add only missing default keys. Explicit false is always preserved.
    for (const cap of DEFAULT_GRANTS[sector]) if (!Object.hasOwn(m.sectors[sector],cap)) m.sectors[sector][cap]=true;
  }
  m.version=1;
  return m;
}
function isOwner(user, state) {
  if (!user || user.active===false) return false;
  const configured=Number(state?.settings?.ownerUserId);
  if (configured>0) return Number(user.id)===configured;
  // Transitional fallback until startup pins the sole owner in persisted state.
  return user.isOwner===true;
}
function effectivePermissions(state,user) {
  if (!user || user.active===false) return {};
  const matrix=ensureMatrix(state.settings);
  if (isOwner(user,state)) return Object.fromEntries(Object.keys(CAPABILITIES).map(k=>[k,true]));
  const sector=normalizeSector(user.sector);
  const grants=matrix.sectors[sector]||{};
  const overrides=matrix.users[String(user.id)]||{};
  return Object.fromEntries(Object.keys(CAPABILITIES).map(k=>[k,
    typeof overrides[k]==='boolean' ? overrides[k] : grants[k]===true
  ]));
}
function can(state,user,key) {
  if (!Object.hasOwn(CAPABILITIES,key)) return false;
  return effectivePermissions(state,user)[key]===true;
}
const ROUTES = [
  ['GET',/^\/api\/bootstrap$/,'bootstrap.read'],
  ['GET',/^\/api\/dashboard$/,'dashboard.read'],
  ['GET',/^\/api\/events$/,'events.subscribe'],
  ['GET',/^\/api\/requests$/,'requests.read'],
  ['POST',/^\/api\/requests$/,['requests.create.operational','requests.create.exit']],
  ['PATCH',/^\/api\/requests\/\d+$/,['requests.update.operational','requests.update.exit']],
  ['GET',/^\/api\/conferences$/,'conferences.read'],
  ['POST',/^\/api\/conferences$/,'conferences.create'],
  ['PATCH',/^\/api\/conferences\/\d+$/,'conferences.update'],
  ['GET',/^\/api\/losses$/,'losses.read'],
  ['POST',/^\/api\/losses$/,'losses.create'],
  ['GET',/^\/api\/occurrences$/,'occurrences.read'],
  ['POST',/^\/api\/occurrences$/,'occurrences.create'],
  ['PATCH',/^\/api\/occurrences\/\d+$/,'occurrences.update'],
  ['GET',/^\/api\/extensions$/,'extensions.read'],
  ['POST',/^\/api\/extensions$/,'extensions.create'],
  ['GET',/^\/api\/chat$/,'chat.read'],
  ['POST',/^\/api\/chat$/,'chat.send'],
  ['POST',/^\/api\/chat\/read$/,'chat.markRead'],
  ['GET',/^\/api\/floors$/,'floors.read'],
  ['GET',/^\/api\/admin\/users$/,'users.read'],
  ['POST',/^\/api\/admin\/users$/,'users.create'],
  ['PATCH',/^\/api\/admin\/users\/\d+$/,'users.update'],
  ['GET',/^\/api\/staff\/all$/,'staff.read'],
  ['POST',/^\/api\/staff$/,'staff.create'],
  ['PATCH',/^\/api\/staff\/\d+$/,'staff.update'],
  ['GET',/^\/api\/admin\/audit$/,'audit.read'],
  ['GET',/^\/api\/admin\/config-items$/,'config.read'],
  ['POST',/^\/api\/admin\/config-items$/,'config.create'],
  ['PATCH',/^\/api\/admin\/config-items\/\d+$/,'config.update'],
  ['POST',/^\/api\/admin\/floors$/,'floors.update'],
  ['POST',/^\/api\/admin\/products$/,'products.update'],
  ['GET',/^\/api\/admin\/permissions$/,'permissions.read'],
  ['PATCH',/^\/api\/admin\/permissions$/,'permissions.update'],
  ['GET',/^\/api\/auth\/permissions$/,'bootstrap.read']
];
function canRoute(state,user,method,path) {
  const match=ROUTES.find(([m,p])=>m===method && p.test(path));
  if (!match) return false;
  return (Array.isArray(match[2])?match[2]:[match[2]]).some(k=>can(state,user,k));
}
function applyGrantChanges(state,actor,body) {
  if (!isOwner(actor,state)) throw new Error('Apenas a conta proprietária pode alterar a matriz.');
  if (!body || typeof body!=='object' || Array.isArray(body)) throw new Error('Alteração inválida.');
  const keys=body.grants;
  if (!keys || typeof keys!=='object' || Array.isArray(keys) || !Object.keys(keys).length) throw new Error('Informe as permissões a modificar.');
  if (Object.keys(keys).some(k=>!Object.hasOwn(CAPABILITIES,k) || (keys[k]!==null && typeof keys[k]!=='boolean'))) throw new Error('Permissão ou valor inválido.');
  const matrix=ensureMatrix(state.settings);
  let target;
  if (body.sector && body.userId!==undefined) throw new Error('Selecione somente setor ou usuário.');
  if (body.sector) {
    const sector=normalizeSector(body.sector);
    if (!sector) throw new Error('Setor inválido.');
    target=matrix.sectors[sector];
  } else if (Number.isSafeInteger(Number(body.userId)) && Number(body.userId)>0) {
    const user=state.users.find(u=>u.id===Number(body.userId));
    if (!user) throw new Error('Usuário inexistente.');
    if (isOwner(user,state)) throw new Error('Os privilégios do proprietário não podem ser reduzidos.');
    target=matrix.users[String(user.id)]||={};
  } else throw new Error('Selecione um setor ou usuário.');
  for (const [key,value] of Object.entries(keys)) {
    if (value===null) delete target[key];
    else target[key]=value;
  }
  return matrix;
}
module.exports={SECTORS,CAPABILITIES,defaultMatrix,ensureMatrix,isOwner,normalizeSector,effectivePermissions,can,canRoute,applyGrantChanges};
