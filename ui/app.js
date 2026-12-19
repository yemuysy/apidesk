'use strict';
const $=id=>document.getElementById(id);
const all=(selector,node=document)=>[...node.querySelectorAll(selector)];
const node=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n};
const invoke=window.__TAURI__?.core?.invoke;
const mac=!!invoke&&/^Mac/.test(navigator.platform);
const pane=mac&&window.__TAURI__?.window?.getCurrentWindow?.()?.label==='settings';
let pref='auto',input='params',output='preview',answer=null,issue='',flight=0,serial=0;
try{const p=localStorage.getItem('language');if(['zh','en'].includes(p))pref=p}catch{}
const zh=()=>pref==='zh'||(pref==='auto'&&navigator.language.toLowerCase().startsWith('zh'));
const t=(key,args={})=>messages[key][zh()?0:1].replace(/\{(\w+)\}/g,(_,s)=>String(args[s]));
const fieldNames=['params','headers'];
function labelRows(kind){
 all('.pair',$(kind)).forEach((row,i)=>{
   const [name,value,remove]=row.children;
   for(const [el,key] of [[name,'name'],[value,'value']]){
     el.setAttribute('aria-label',t(kind)+' '+(i+1)+' · '+t(key));
     el.disabled=!!flight;
   }
   remove.title=t('remove',{n:i+1});remove.setAttribute('aria-label',remove.title);
   remove.disabled=!!flight;
 });
}
function append(kind,focus=false){
 const list=$(kind);
 if(list.children.length>=32)return;
 const row=node('div');row.className='pair';
 const name=node('input'),value=node('input'),remove=node('button','×');
 for(const el of [name,value]){
   el.autocomplete='off';el.autocapitalize='off';el.spellcheck=false;el.maxLength=kind==='params'?8192:16384;
 }
 name.addEventListener('input',()=>{
   value.classList.toggle('secret',/auth|token|cookie|key|secret|password|session/i.test(name.value));
 });
 remove.onclick=()=>{
   const next=row.nextElementSibling||row.previousElementSibling;
   row.remove();labelRows(kind);$('add').disabled=false;
   (next?.firstElementChild||$('add')).focus();
 };
 row.append(name,value,remove);list.append(row);labelRows(kind);
 if(focus){name.focus();$('add').disabled=list.children.length>=32}
}
function read(kind){
 return all('.pair',$(kind)).map(r=>[r.children[0].value.trim(),r.children[1].value]).filter(([k,v])=>k||v);
}
function select(id,active){
 for(const button of all('button',$(id)))button.setAttribute('aria-pressed',String(button.dataset.view===active));
}
function showRequest(){
 select('requestMode',input);
 for(const kind of fieldNames){$(kind).hidden=input!==kind;labelRows(kind)}
 $('editFields').hidden=input==='body';$('body').hidden=input!=='body';
 $('requestHint').textContent=t(input+'Hint');
 $('add').textContent='+ '+t(input==='params'?'addParam':'addHeader');
 $('add').disabled=!!flight||$(input).children.length>=32;
 for(const id of ['url','method','timeout','body','clear'])$(id).disabled=!!flight;
 $('send').hidden=!!flight;$('cancel').hidden=!flight;
}
function showResponse(){
 select('responseMode',output);
 $('issue').hidden=!issue;$('issue').textContent=issue?t(issue):'';
 $('stats').replaceChildren();
 $('raw').hidden=!answer?.formatted;
 $('preview').textContent='';$('meta').replaceChildren();
 $('preview').hidden=$('meta').hidden=true;
 $('empty').hidden=!!answer;
 $('responseHint').textContent=t('secure');
 if(!answer){
   $('emptyTitle').textContent=t(flight?'busy':'waiting');
   $('emptyBody').textContent=flight?'':t('next');
   return;
 }
 const {status,elapsedMs,headers,bytes,preview,raw,truncated,binary,formatted}=answer;
 const code=node('b','HTTP '+status);
 if(status>=400)code.className='problem';
 $('stats').append(code,node('span',elapsedMs+' ms'),node('span',bytes.toLocaleString(zh()?'zh-CN':'en')+' B'));
 const hints=[];
 if(status>=300&&status<400)hints.push(t('redirect'));
 if(output==='meta'){
   $('meta').hidden=false;
   for(const [name,value] of headers)$('meta').append(node('dt',name),node('dd',value??t('masked')));
   if(!headers.length)$('meta').append(node('dt',t('noHeaders')));
   hints.push(t('hiddenHeaders'));
 }else{
   $('preview').hidden=false;
   $('preview').textContent=binary?t('binary'):(output==='raw'?raw:preview)||t('empty');
   if(truncated&&!binary)hints.push(t('truncated'));
   if(formatted&&output!=='raw')hints.push(t('formatted'));
 }
 $('responseHint').textContent=hints.join(' ')||t('secure');
}
function render(){
 const scroll=['preview','meta','editFields'].map(k=>[k,$(k).scrollTop]);
 document.documentElement.lang=zh()?'zh-CN':'en';
 for(const n of all('[data-t]'))n.textContent=t(n.dataset.t);
 for(const n of all('[data-label]'))n.setAttribute('aria-label',t(n.dataset.label));
 $('language').value=pref;
 if(mac)invoke('settings_language',{zh:zh()}).catch(()=>{if(!pane)$('settings').hidden=false});
 if(pane){document.title=t('prefsTitle');return}
 showRequest();showResponse();
 for(const [k,y] of scroll)$(k).scrollTop=y;
}
function openPrefs(){
 if(document.querySelector('dialog[open]'))return;
 $('saveError').hidden=true;$('prefs').showModal();
}
$('settings').onclick=openPrefs;
if(mac){
 $('settings').hidden=true;
 $('send').setAttribute('aria-keyshortcuts','Meta+Enter');
 document.querySelector('footer kbd').textContent='⌘';
 window.showLocalSettings=openPrefs;
 window.addEventListener('storage',e=>{
  if(e.key!=='language'||!['auto','en','zh'].includes(e.newValue))return;
  pref=e.newValue;$('saveError').hidden=true;render();
 });
 if(pane){
  document.body.classList.add('settings-pane');
  for(const el of all('header,main,footer'))el.hidden=true;
  $('prefs').addEventListener('close',()=>{
   invoke('dismiss_settings').catch(()=>{$('prefs').showModal();$('done').focus()});
  });
  window.addEventListener('load',()=>{$('prefs').showModal();$('language').focus()},{once:true});
 }
}
$('language').onchange=()=>{
 try{localStorage.setItem('language',$('language').value)}
 catch{$('language').value=pref;$('saveError').hidden=false;return}
 pref=$('language').value;$('saveError').hidden=true;render();
};
$('done').onclick=()=>$('prefs').close();
window.addEventListener('languagechange',()=>{if(pref==='auto')render()});
for(const b of all('#requestMode button'))b.onclick=()=>{input=b.dataset.view;showRequest()};
for(const b of all('#responseMode button'))b.onclick=()=>{output=b.dataset.view;showResponse()};
$('add').onclick=()=>{if(input!=='body')append(input,true)};
async function send(){
 if(pane||flight||document.querySelector('dialog[open]'))return;
 if(!invoke||!$('url').value.trim()){
    issue=invoke?'badUrl':'desktopOnly';showResponse();$('url').focus();return;
 }
 const draft={method:$('method').value,url:$('url').value.trim(),params:read('params'),headers:read('headers'),body:$('body').value,timeoutMs:Number($('timeout').value)};
 const id=++serial;
 answer=null;output='preview';issue='';flight=id;
 render();$('cancel').focus();
 try{answer=await invoke('request',{id,draft})}
 catch(e){issue=typeof e==='string'&&Object.hasOwn(messages,e)?e:'failed'}
 finally{
    const focus=document.activeElement===$('cancel')||document.activeElement===document.body;
    flight=0;render();if(focus&&!document.querySelector('dialog[open]'))$('send').focus();
 }
}
$('send').onclick=send;
$('cancel').onclick=async()=>{
 const id=flight;if(!id)return;
 try{await invoke('cancel',{id})}catch{if(flight===id){issue='failed';showResponse()}}
};
$('clear').onclick=()=>$('confirm').showModal();
$('keep').onclick=()=>$('confirm').close();
$('reset').onclick=()=>{
 for(const kind of fieldNames){$(kind).replaceChildren();append(kind)}
 $('method').value='GET';$('url').value=$('body').value='';$('timeout').value='10000';
 input='params';output='preview';answer=null;issue='';
 $('confirm').close();render();$('url').focus();
};
document.addEventListener('keydown',e=>{
 if(pane||e.isComposing||document.querySelector('dialog[open]'))return;
 if(e.key==='Escape'&&flight){e.preventDefault();$('cancel').click()}
 if((mac?!e.metaKey:!e.ctrlKey)||e.altKey||e.shiftKey)return;
 if(e.key===','&&(!mac||!$('settings').hidden)){e.preventDefault();openPrefs()}
 if(e.key==='Enter'&&!e.repeat){e.preventDefault();void send()}
});
window.addEventListener('drop',e=>e.preventDefault());
if(!pane)for(const kind of fieldNames)append(kind);
render();
