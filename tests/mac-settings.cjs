'use strict';
// Simulate the Tauri bridge and platform, not AppKit or a native macOS build.
const {chromium}=require(process.env.APIDESK_PLAYWRIGHT||'playwright');
const {pathToFileURL}=require('node:url'),{resolve}=require('node:path'),assert=require('node:assert/strict');
const url=pathToFileURL(resolve('ui/index.html')).href;
async function run(browser,locale,colorScheme){
 const ctx=await browser.newContext({locale,colorScheme,offline:true,reducedMotion:'reduce',serviceWorkers:'block'});
 try{
  const errors=[];
  await ctx.route('**/*',r=>r.request().url().startsWith('file:')?r.continue():r.abort());
  async function page(label){
   const p=await ctx.newPage();
   p.setDefaultTimeout(3500);
   p.on('pageerror',e=>errors.push(String(e)));
   await p.setViewportSize(label==='settings'?{width:500,height:344}:{width:840,height:550});
   await p.addInitScript(label=>{
    Object.defineProperty(navigator,'platform',{value:'MacIntel'});
    window.qa={calls:[],langs:[]};
    window.__TAURI__={window:{getCurrentWindow:()=>({label})},core:{invoke:async(cmd,args)=>{
     qa.calls.push(cmd);
     if(cmd==='settings_language'){qa.langs.push(args.zh);return}
     if(cmd==='dismiss_settings'&&label==='settings')return;
     if(cmd==='request'&&label==='main')return new Promise((_,reject)=>{qa.abort=()=>reject('cancelled')});
     throw 'failed';
    }}};
   },label);
   await p.goto(url);
   return p;
  }
  const main=await page('main');
  const isZh=locale==='zh-CN';
  assert.ok(await main.locator('#settings').isHidden());
  assert.equal(await main.locator('footer kbd').first().textContent(),'⌘');
  await main.fill('#url','http://127.0.0.1:8080/synthetic');
  await main.keyboard.press('Meta+Enter');
  await main.waitForFunction(()=>flight>0);
  const prefs=await page('settings');
  assert.ok(await prefs.evaluate(()=>['header','main','footer'].every(x=>document.querySelector(x).hidden)));
  assert.ok(await prefs.evaluate(()=>$('prefs').open&&$('prefs').scrollWidth<=$('prefs').clientWidth&&document.activeElement.id==='language'));
  assert.equal(await prefs.title(),isZh?'ApiDesk 设置':'ApiDesk Settings');
  await prefs.keyboard.press('Meta+Enter');
  await prefs.selectOption('#language',isZh?'en':'zh');
  await main.waitForFunction(v=>zh()===v,!isZh);
  assert.ok(await main.evaluate(()=>flight>0&&$('url').value==='http://127.0.0.1:8080/synthetic'&&qa.calls.filter(x=>x==='request').length===1));
  assert.equal(await prefs.title(),!isZh?'ApiDesk 设置':'ApiDesk Settings');
  assert.equal(await prefs.evaluate(()=>qa.langs.at(-1)),!isZh);
  if(isZh)await prefs.keyboard.press('Escape');else await prefs.click('#done');
  await prefs.waitForFunction(()=>qa.calls.includes('dismiss_settings'));
  assert.deepEqual(await prefs.evaluate(()=>qa.calls.filter(x=>['request','cancel'].includes(x))),[]);
  await prefs.close();
  await main.evaluate(()=>qa.abort());
  await main.waitForFunction(()=>!flight&&issue==='cancelled');
  await main.reload();
  assert.equal(await main.evaluate(()=>zh()),!isZh);
  assert.equal(await main.evaluate(()=>qa.calls.includes('request')),false);
  assert.deepEqual(errors,[]);
  console.log(locale,colorScheme,'settings bridge OK / 设置交互模拟通过');
 }finally{await ctx.close()}
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.APIDESK_CHROME||undefined,headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run']});
 try{
  await run(browser,'zh-CN','light');
  await run(browser,'en-US','dark');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
