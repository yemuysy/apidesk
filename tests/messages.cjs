'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=file=>fs.readFileSync(file,'utf8');
const messages=vm.runInNewContext(read('ui/messages.js')+'\nmessages');
for(const [id,pair] of Object.entries(messages)){
 assert.equal(pair.length,2,id);
 assert.ok(pair.every(x=>x.trim()),id);
 const slots=s=>(s.match(/\{\w+\}/g)||[]).sort();
 assert.deepEqual(slots(pair[0]),slots(pair[1]),id);
}
const html=read('ui/index.html'),js=read('ui/app.js');
for(const found of (html+js).matchAll(/(?:data-(?:label|t)="|\bt\(')(\w+)/g))assert.ok(messages[found[1]],found[1]);
for(const found of js.matchAll(/\$\('(\w+)'\)/g))assert.ok(html.includes('id="'+found[1]+'"'),found[1]);
for(const source of ['src/lib.rs','src/trust.rs','src/main.rs']){
 for(const found of read(source).matchAll(/(?:Err\(|ok_or\(|map_err\(\|_\|\s*)"(\w+)"/g))assert.ok(messages[found[1]],found[1]);
}
assert.deepEqual([...js.matchAll(/localStorage\.setItem\('([^']+)'/g)].map(m=>m[1]),['language']);
assert.ok(!/innerHTML|outerHTML|\.insertAdjacentHTML\(|fetch\(/.test(js));
console.log(messages?'Bilingual strings / 双语文案 '+Object.keys(messages).length:'');
