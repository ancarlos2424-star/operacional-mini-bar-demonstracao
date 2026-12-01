'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

test('JavaScript da interface administrativa tem sintaxe válida',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
 const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
 assert.ok(scripts.length>0,'A interface precisa incluir JavaScript');
 scripts.forEach((match,i)=>assert.doesNotThrow(()=>new vm.Script(match[1],{filename:'index.html:script-'+i})));
});
