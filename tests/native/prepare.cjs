'use strict';
// Prepare a distinct test application. Never patch the distributable source.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const out=path.resolve('target','native-fixture');
fs.mkdirSync('target',{recursive:true});
fs.mkdirSync(out); // Refuse to overwrite even previous test runs.
for(const file of ['Cargo.lock','build.rs','icons','src','ui']){
 fs.cpSync(file,path.join(out,file),{recursive:true,errorOnExist:true});
}
const write=(file,content)=>fs.writeFileSync(path.join(out,file),content);
const change=(name,oldText,newText)=>{
 const src=fs.readFileSync(name,'utf8');assert.equal(src.split(oldText).length,2,name);
 write(name,src.replace(oldText,newText));
};
change('Cargo.toml','name = "ApiDesk"','name = "ApiDeskNativeSmoke"');
const cfg=JSON.parse(fs.readFileSync('tauri.conf.json','utf8'));
cfg.identifier='io.github.yemuysy.apidesk.synthetictest';
cfg.productName='ApiDeskNativeSmoke';
Object.assign(cfg.app.windows[0],{title:cfg.productName,create:false,visible:false,focus:false,skipTaskbar:true});
write('tauri.conf.json',JSON.stringify(cfg,null,2));
const source=fs.readFileSync('src/main.rs','utf8');
assert.ok(source.includes('tauri::generate_handler![request, cancel]'));
assert.ok(source.includes('.manage(Desk::default())'));
write('src/main.rs',source.replace('tauri::generate_handler![request, cancel]','tauri::generate_handler![request, cancel, fixture_port, fixture_complete]')
 .replace('.manage(Desk::default())','.manage(Desk::default())\n.setup(start_fixture)')+
 fs.readFileSync('tests/native/fixture.rs','utf8'));
change('ui/index.html','</head>','<script src="fixture.js" defer></script>\n</head>');
fs.copyFileSync('tests/native/fixture.js',path.join(out,'ui','fixture.js'));
console.log('Isolated test tree ready / 已生成独立测试副本');
