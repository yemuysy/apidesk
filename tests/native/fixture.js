'use strict';
// Embedded only in ApiDeskNativeSmoke. No external URLs or account data.
window.addEventListener('load',async()=>{
 const steps=[];
 const check=(state,label)=>{if(!state)throw Error(label);steps.push(label)};
 let passed=false;
 try{
  const port=await invoke('fixture_port');
  const endpoint='http://127.0.0.1:'+port;
  check(Number.isInteger(port)&&port>1024,'ephemeral-loopback');
  check(!localStorage.length,'empty-profile');
  function language(lang){
    $('settings').click();$('language').value=lang;
    $('language').dispatchEvent(new Event('change'));$('done').click();
  }
  language('zh');check(document.documentElement.lang==='zh-CN','zh');
  $('method').value='POST';$('url').value=endpoint+'/echo';
  document.querySelector('#params input').value='query';
  document.querySelectorAll('#params input')[1].value='A + 示例';
  document.querySelector('#headers input').value='X-Test';
  document.querySelectorAll('#headers input')[1].value='local';
  $('body').value='{"message":"回环"}';
  await send();
  check(!issue&&answer?.status===201&&answer.formatted&&JSON.parse(answer.raw).ok,'real-post');
  check($('preview').textContent.includes('回环')&&$('stats').textContent.includes('201'),'json-and-stats');
  document.querySelector('[data-view="meta"]').click();
  check($('meta').textContent.includes(t('masked'))&&!$('meta').textContent.includes('fixture-hidden'),'redacted-header');
  language('en');
  check(document.documentElement.lang==='en'&&$('body').value.includes('回环'),'language-preserves-draft');
  $('clear').click();$('reset').click();
  $('url').value=endpoint+'/redirect';
  await send();check(answer?.status===307&&!answer.headers.some(([k,v])=>k==='location'&&v),'no-follow');
  $('url').value=endpoint+'/too-large';await send();
  check(!answer&&issue==='responseLarge','oversize');
  $('url').value=endpoint+'/timeout';$('timeout').value='1000';await send();
  check(!answer&&issue==='timeout','timeout');
  $('url').value=endpoint+'/cancel';$('timeout').value='10000';
  const running=send();
  await new Promise(r=>setTimeout(r,300));$('cancel').click();await running;
  check(!answer&&issue==='cancelled'&&!flight,'cancel');
  $('url').value=endpoint+'/retry';await send();
  check(answer?.status===200&&answer.preview==='ok','retry');
  check(Object.keys(localStorage).join()==='language','language-only');
  passed=true;
 }catch(e){
  steps.push('failed-'+String(e?.message||issue||'unknown').replace(/[^a-z0-9-]/gi,'').slice(0,50));
 }
 await invoke('fixture_complete',{steps,passed});
});
