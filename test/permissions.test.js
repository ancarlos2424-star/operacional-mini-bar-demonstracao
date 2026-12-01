'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const p=require('../permissions');
function fixture(){
 const users=[
  {id:1,username:'owner',sector:'Gerência',role:'admin',active:true,isOwner:true},
  {id:2,username:'reception',sector:'Recepção',role:'staff',active:true},
  {id:3,username:'governance',sector:'Governança',role:'staff',active:true},
  {id:4,username:'minibar',sector:'Mini Bar',role:'staff',active:true},
  {id:5,username:'management',sector:'Gerência',role:'staff',active:true},
  {id:6,username:'disabled',sector:'Recepção',role:'staff',active:false},
 ];
 const db={users,settings:{ownerUserId:1}};
 p.ensureMatrix(db.settings);
 return {db,users};
}
test('matriz é inicializada sem substituir concessões explícitas',()=>{
 const {db}=fixture();
 db.settings.permissions.sectors['Recepção']['requests.create.exit']=false;
 p.ensureMatrix(db.settings);
 assert.equal(db.settings.permissions.sectors['Recepção']['requests.create.exit'],false);
});
test('normalização de setores antigos e acentuados',()=>{
 assert.equal(p.normalizeSector('recepcao'),'Recepção');
 assert.equal(p.normalizeSector('MINI-BAR'),'Mini Bar');
 assert.equal(p.normalizeSector('Governança'),'Governança');
 assert.equal(p.normalizeSector('Gerencia'),'Gerência');
});
test('Recepção pode criar solicitações e saídas, mas não respondê-las',()=>{
 const {db,users}=fixture();
 for(const key of ['requests.create.operational','requests.create.exit','conferences.create','extensions.create'])assert.equal(p.can(db,users[1],key),true,key);
 assert.equal(p.can(db,users[1],'requests.update.exit'),false);
 assert.equal(p.canRoute(db,users[1],'POST','/api/requests'),true);
});
test('Governança responde saídas pendentes e não administra usuários',()=>{
 const {db,users}=fixture();
 assert.equal(p.can(db,users[2],'requests.update.exit'),true);
 assert.equal(p.can(db,users[2],'requests.update.operational'),false);
 assert.equal(p.canRoute(db,users[2],'PATCH','/api/requests/17'),true);
 assert.equal(p.canRoute(db,users[2],'GET','/api/admin/users'),false);
});
test('Mini Bar atende solicitações operacionais e conferências',()=>{
 const {db,users}=fixture();
 for(const key of ['requests.update.operational','conferences.update','occurrences.create'])assert.equal(p.can(db,users[3],key),true,key);
 assert.equal(p.can(db,users[3],'requests.update.exit'),false);
});
test('Gerência consulta relatórios, não modifica permissões por padrão',()=>{
 const {db,users}=fixture();
 assert.equal(p.can(db,users[4],'losses.read'),true);
 assert.equal(p.can(db,users[4],'permissions.update'),false);
});
test('proprietário tem todas as capacidades, independentemente do setor',()=>{
 const {db,users}=fixture();
 users[0].sector='Recepção';
 for(const cap of Object.keys(p.CAPABILITIES))assert.equal(p.can(db,users[0],cap),true,cap);
 assert.equal(p.canRoute(db,users[0],'PATCH','/api/admin/permissions'),true);
});
test('usuário admin sem ser proprietário não recebe acesso integral',()=>{
 const {db,users}=fixture();
 users[4].role='admin'; users[4].isOwner=true; // legacy stale flag must not bypass pinned owner id
 assert.equal(p.isOwner(users[4],db),false);
 assert.equal(p.can(db,users[4],'permissions.update'),false);
});
test('usuário bloqueado não herda permissões, e rotas desconhecidas são negadas',()=>{
 const {db,users}=fixture();
 assert.equal(p.can(db,users[5],'requests.read'),false);
 assert.equal(p.canRoute(db,users[1],'DELETE','/api/requests/7'),false);
 assert.equal(p.canRoute(db,users[0],'GET','/api/private/unknown'),false);
});
test('proprietário modifica concessões por setor e é persistido no estado',()=>{
 const {db,users}=fixture();
 p.applyGrantChanges(db,users[0],{sector:'Recepção',grants:{'requests.create.exit':false}});
 assert.equal(p.can(db,users[1],'requests.create.exit'),false);
 const restored=structuredClone(db);
 assert.equal(p.can(restored,restored.users[1],'requests.create.exit'),false);
 p.applyGrantChanges(restored,restored.users[0],{sector:'Recepção',grants:{'requests.create.exit':true}});
 assert.equal(p.can(restored,restored.users[1],'requests.create.exit'),true);
});
test('exceção individual se sobrepõe à regra do setor',()=>{
 const {db,users}=fixture();
 p.applyGrantChanges(db,users[0],{userId:3,grants:{'requests.update.exit':false,'conferences.read':true}});
 assert.equal(p.can(db,users[2],'requests.update.exit'),false);
 assert.equal(p.can(db,users[2],'conferences.read'),true);
 assert.equal(p.can(db,users[1],'conferences.read'),true);
});
test('não proprietário não altera matriz, mesmo recebendo permissões elevadas',()=>{
 const {db,users}=fixture();
 p.applyGrantChanges(db,users[0],{sector:'Gerência',grants:{'permissions.update':true}});
 assert.equal(p.can(db,users[4],'permissions.update'),true);
 assert.throws(()=>p.applyGrantChanges(db,users[4],{sector:'Recepção',grants:{'requests.read':false}}),/proprietária/);
});
test('conta proprietária não pode ser rebaixada por exceção individual',()=>{
 const {db,users}=fixture();
 assert.throws(()=>p.applyGrantChanges(db,users[0],{userId:1,grants:{'permissions.update':false}}),/proprietário/);
});
test('dados inválidos são rejeitados e não alteram a matriz',()=>{
 const {db,users}=fixture();
 const before=JSON.stringify(db.settings.permissions);
 assert.throws(()=>p.applyGrantChanges(db,users[0],{sector:'Recepção',grants:{'fake.permission':true}}),/inválido/);
 assert.throws(()=>p.applyGrantChanges(db,users[0],{sector:'Recepção',grants:{'requests.read':'true'}}),/inválido/);
 assert.equal(JSON.stringify(db.settings.permissions),before);
});
