'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const exe=path.resolve(process.argv[2]||'target/release/ApiDeskNativeSmoke.exe');
assert.equal(path.basename(exe),'ApiDeskNativeSmoke.exe');
assert.equal(process.platform,'win32');
const base=path.resolve(process.env.APIDESK_RESULTS||'work');
fs.mkdirSync(base,{recursive:true});
const dir=fs.mkdtempSync(path.join(base,'webview-'));
const errors=[],requests=[],closed=[];
const server=http.createServer(async(req,res)=>{
 try{
   const addr=new URL(req.url,'http://127.0.0.1');
   requests.push(addr.pathname);
   switch(addr.pathname){
    case '/echo':{
      let payload='';
      for await(const part of req){payload+=part;if(payload.length>2048)throw Error('limit')}
      assert.equal(req.method,'POST');assert.equal(req.headers['x-test'],'local');
      assert.equal(addr.searchParams.get('query'),'A + 示例');
      assert.deepEqual(JSON.parse(payload),{message:'回环'});
      res.writeHead(201,{'Content-Type':'application/json','Set-Cookie':'fixture-hidden'});
      res.write('{"ok":true,');res.end('"reply":"回环"}');break;
    }
    case '/redirect':res.writeHead(307,{Location:'/never'}).end();break;
    case '/too-large':res.writeHead(200);res.end(Buffer.alloc(1048577,65));break;
    case '/timeout':
    case '/cancel':
      res.once('close',()=>closed.push(addr.pathname));
      res.writeHead(200,{'Content-Length':100});res.write('partial');break;
    case '/retry':res.writeHead(200,{'Content-Type':'text/plain'});res.end('ok');break;
    default:throw Error('unexpected path');
   }
 }catch{errors.push('bad-request');res.destroy()}
});
(async()=>{
 const start=Date.now();
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const env={...process.env,APIDESK_FIXTURE_PORT:String(server.address().port),
 WEBVIEW2_USER_DATA_FOLDER:path.join(dir,'webview2'),
 WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--disable-background-networking --disable-component-update --disable-sync --no-first-run'};
 for(const name of ['USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP']){
   env[name]=path.join(dir,name);fs.mkdirSync(env[name]);
 }
 const app=spawn(exe,[],{cwd:dir,env,windowsHide:true,stdio:'ignore'});
 const timer=setTimeout(()=>app.kill(),45000);
 let exit;
 try{[exit]=await once(app,'exit')}finally{clearTimeout(timer)}
 const details=fs.existsSync(path.join(dir,'checks.json'))?JSON.parse(fs.readFileSync(path.join(dir,'checks.json'),'utf8')):null;
 const report={exit,details,requests,closed,errors,elapsedMs:Date.now()-start};
 fs.writeFileSync(path.join(base,'native.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify(report));
 assert.equal(exit,0);assert.equal(details?.passed,true);assert.equal(details.visible,false);
 assert.deepEqual(errors,[]);
 assert.deepEqual(requests,['/echo','/redirect','/too-large','/timeout','/cancel','/retry']);
 assert.deepEqual(closed.sort(),['/cancel','/timeout']);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
 server.close();server.closeAllConnections();
});
