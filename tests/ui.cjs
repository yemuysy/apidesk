'use strict';
const {chromium}=require(process.env.APIDESK_PLAYWRIGHT||'playwright');
const {pathToFileURL}=require('node:url'),{resolve}=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const url=pathToFileURL(resolve('ui/index.html')).href;
const report={date:new Date().toISOString(),runs:[],errors:[],blocked:[]};
const out=process.env.APIDESK_RESULTS||'work';fs.mkdirSync(resolve(out,'screens'),{recursive:true});
async function run(browser,lang,width,height,scheme){
 const context=await browser.newContext({offline:true,locale:lang==='zh'?'zh-CN':'en-US',viewport:{width,height},colorScheme:scheme,reducedMotion:'reduce',serviceWorkers:'block'});
 try{
 const page=await context.newPage();page.setDefaultTimeout(2100);
 page.on('pageerror',err=>{report.errors.push(String(err));console.error(err.message)});
 await context.route('**/*',r=>{if(r.request().url().startsWith('file:'))return r.continue();report.blocked.push(r.request().url());return r.abort()});
 await page.addInitScript(()=>{
   window.fixture={mode:'ok',calls:0};
   window.__TAURI__={core:{invoke:async(cmd,args)=>{
       const f=fixture;
       if(cmd==='cancel'){if(args.id===f.id)f.reject('cancelled');return}
       if(cmd!=='request')throw 'failed';
       f.id=args.id;f.calls++;f.draft=args.draft;
       if(f.mode==='pending')return new Promise((_,reject)=>{f.reject=reject});
       if(f.mode!=='ok')throw f.mode;
       const raw='{"workspace":"Local","count":2,"ok":true}';
       return {status:200,elapsedMs:9,headers:[['content-type','application/json'],['set-cookie',null]],bytes:raw.length,preview:JSON.stringify(JSON.parse(raw),null,2),formatted:true,raw,binary:false,truncated:false};
   }}};
   const save=Storage.prototype.setItem;
   Storage.prototype.setItem=function(k,v){if(fixture.deny)throw Error('denied');save.call(this,k,v)};
 });
 const click=sel=>page.locator(sel).click();
 const fill=(sel,text)=>page.locator(sel).fill(text);
 const shot=name=>page.screenshot({path:resolve(out,'screens',lang+'-'+width+'-'+name+'.png')});
 await page.goto(url);
 const data={lang,width,height,scheme};
 assert.equal(await page.evaluate(()=>document.documentElement.lang),lang==='zh'?'zh-CN':'en');
 assert.equal(await page.evaluate(()=>fixture.calls),0);
 await shot('start');
 await click('#send');assert.equal(await page.evaluate(()=>$('issue').textContent===t('badUrl')),true);
 await fill('#url','http://127.0.0.1:8080/api/notes');
 await page.selectOption('#method','POST');await page.selectOption('#timeout','5000');
 await fill('#params input:first-child','q');await fill('#params input:nth-child(2)','alpha + 示例');
 await click('#add');await click('#params .pair:last-child button');
 await click('[data-view="headers"]');await fill('#headers input:first-child','Authorization');await fill('#headers input:nth-child(2)','fixture-only');
 assert.equal(await page.evaluate(()=>document.querySelector('#headers input.secret')!==null),true);
 await click('[data-view="body"]');await fill('#body','{\n  "name": "Demo",\n  "active": true\n}');
 await page.keyboard.press('Control+Enter');
 assert.equal(await page.evaluate(()=>fixture.calls===1&&fixture.draft.params[0][1]==='alpha + 示例'&&fixture.draft.headers[0][0]==='Authorization'&&fixture.draft.body.includes('Demo')&&fixture.draft.timeoutMs===5000),true);
 await shot('response');
 await click('#raw');assert.equal(await page.evaluate(()=>$('preview').textContent===answer.raw),true);
 await click('[data-view="meta"]');assert.equal(await page.evaluate(()=>$('meta').textContent.includes(t('masked'))),true);
 await click('[data-view="preview"]');
 await page.keyboard.press('Control+,');await shot('settings');
 await page.evaluate(()=>fixture.deny=true);
 await page.selectOption('#language',lang==='zh'?'en':'zh');
 assert.equal(await page.evaluate(()=>!$('saveError').hidden&&$('language').value==='auto'),true);
 await page.evaluate(()=>fixture.deny=false);
 await page.selectOption('#language',lang==='zh'?'en':'zh');
 await page.keyboard.press('Escape');
 assert.equal(await page.evaluate(()=>$('body').value.includes('Demo')&&$('preview').textContent.includes('Local')),true);
 await page.evaluate(()=>fixture.mode='pending');await click('#send');
 await page.keyboard.press('Control+Enter');assert.equal(await page.evaluate(()=>fixture.calls),2);
 await page.keyboard.press('Escape');
 assert.equal(await page.evaluate(()=>$('issue').textContent===t('cancelled')&&!flight),true);
 for(const key of ['timeout','invalidJson','tls','responseLarge','internal fixture-only']){
   await page.evaluate(k=>fixture.mode=k,key);await click('#send');
   assert.equal(await page.evaluate(k=>$('issue').textContent===t(k==='internal fixture-only'?'failed':k),key),true);
 }
 await page.evaluate(()=>fixture.mode='ok');await click('#send');
 const timings=await page.evaluate(()=>{
    const samples=[];answer.preview='A'.repeat(131072);answer.truncated=true;answer.formatted=false;
    const full=answer.preview;
    for(let i=0;i<31;i++){
       const start=performance.now();answer.preview=(i%2?'1':'2')+full.slice(1);showResponse();$('preview').getBoundingClientRect();
       if(i)samples.push(+(performance.now()-start).toFixed(2));
    }
    samples.sort((a,b)=>a-b);return {p95:samples[28],max:samples[29],samples};
 });
 data.layout=timings;
 assert.equal(await page.evaluate(()=>document.body.scrollWidth<=innerWidth&&['requestMode','responseMode'].every(id=>$(id).scrollWidth<=$(id).clientWidth)),true);
 await click('#clear');await click('#keep');assert.ok(await page.inputValue('#url'));
 await click('#clear');await click('#reset');
 assert.equal(await page.evaluate(()=>!answer&&!$('url').value&&!$('body').value&&!read('headers').length&&Object.keys(localStorage).join(',')==='language'),true);
 await page.reload();assert.equal(await page.evaluate(()=>pref),lang==='zh'?'en':'zh');
 data.passed=true;report.runs.push(data);console.log(lang,width,'ok',timings.p95);
 }catch(e){console.error(lang,width,e);throw e}finally{await context.close()}
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.APIDESK_CHROME||undefined,headless:true,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run']});
 report.browser=browser.version();
 try{
   for(const args of [['zh',1140,740,'light'],['en',840,550,'dark'],['zh',840,550,'dark'],['en',1140,740,'light']])await run(browser,...args);
   assert.deepEqual(report.errors,[]);assert.deepEqual(report.blocked,[]);
   if(process.argv.includes('--readme')){
      fs.mkdirSync('docs',{recursive:true});
      for(const [lang,width] of [['zh',1140],['en',840]])for(const view of ['response','settings']){
        fs.copyFileSync(resolve(out,'screens',lang+'-'+width+'-'+view+'.png'),resolve('docs',lang+'-'+view+'.png'));
      }
      require('node:child_process').execFileSync(process.execPath,['tests/docs.cjs','--record'],{stdio:'inherit'});
   }
 }finally{fs.writeFileSync(resolve(out,'qa.json'),JSON.stringify(report,null,2));await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
