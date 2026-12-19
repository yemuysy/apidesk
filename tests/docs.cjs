'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const read=file=>fs.readFileSync(file,'utf8');
const config=JSON.parse(read('tauri.conf.json'));
const cargo=read('Cargo.toml').split('[features]')[0];
assert.equal(cargo.match(/^version\s*=\s*"([^"]+)"/m)[1],config.version);
assert.match(config.version,/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
assert.equal(config.identifier,'io.github.yemuysy.apidesk');
const locked=read('Cargo.lock').match(/(?:^|\n)name = "apidesk"\r?\nversion = "([^"]+)"/);
assert.equal(locked?.[1],config.version,'Cargo.lock');
for(const tool of ['scripts/unix-package.sh','src/settings_menu.rs','tests/mac-settings.cjs'])assert.ok(fs.existsSync(tool),tool);
for(const suffix of ['windows-x64.zip','linux-x64.tar.gz','macOS-arm64.zip','macOS-x86_64.zip']){
 for(const doc of ['README.md','README.zh-CN.md','.github/workflows/check.yml'])assert.ok(read(doc).includes(suffix),doc+' / '+suffix);
}
assert.ok(config.app.windows[0].visible!==false);
for(const file of ['src/main.rs','ui/index.html'])assert.doesNotMatch(read(file),/fixture\.js|fixture_port|fixture_complete|ApiDeskNativeSmoke/);
const files=['en','zh'].flatMap(lang=>['response','settings'].map(view=>lang+'-'+view+'.png'));
const sizes={en:[840,550],zh:[1140,740]};
const hashes={};
for(const name of files){
 const target='docs/'+name;
 const buf=fs.readFileSync(target);
 const lang=name.slice(0,2);
 assert.equal(buf.subarray(0,8).toString('hex'),'89504e470d0a1a0a',target);
 assert.deepEqual([buf.readUInt32BE(16),buf.readUInt32BE(20)],sizes[lang],target);
 assert.ok(buf.length>10000,target);
 const md=read(lang==='zh'?'README.zh-CN.md':'README.md');
 assert.ok(md.includes(']('+target+')'),target);
 hashes[name]=crypto.createHash('sha256').update(buf).digest('hex');
}
if(process.argv.includes('--record'))fs.writeFileSync('docs/screenshots.json',JSON.stringify(hashes,null,2)+'\n');
else assert.deepEqual(JSON.parse(read('docs/screenshots.json')),hashes);
for(const file of ['README.md','README.zh-CN.md']){
 for(const m of read(file).matchAll(/\]\(([^)]+)\)/g))if(!/^(?:https:|#)/.test(m[1]))assert.ok(fs.existsSync(m[1]),m[1]);
}
console.log('Verified version, production sources and four images / 已核对版本、正式源码与四张截图',config.version);