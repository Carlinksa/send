'use strict';
{
const $=id=>document.getElementById(id);
const DB='https://carlink-send-default-rtdb.europe-west1.firebasedatabase.app';
const store={get(k){try{return localStorage.getItem(k)}catch(e){return null}},set(k,v){try{localStorage.setItem(k,v)}catch(e){}}};
const ua=navigator.userAgent;
const ios=/iPhone|iPad|iPod/.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

// ---- which car, which phone
const params=new URLSearchParams(location.search);
const good=k=>/^[A-Za-z0-9_-]{16,64}$/.test(k||'');
let key=location.hash.replace(/^#/,'').trim();
if(!good(key))key=(params.get('k')||'').trim();
if(good(key))store.set('carKey',key);else key=store.get('carKey')||'';
let me=store.get('phoneId');
if(!/^[A-Za-z0-9_-]{8,40}$/.test(me||'')){const a=new Uint8Array(12);crypto.getRandomValues(a);me=[...a].map(x=>x.toString(16).padStart(2,'0')).join('');store.set('phoneId',me)}
const device=ios?'ايفون':(/Android/.test(ua)?'جوال اندرويد':'جهاز');
if(!good(key)){$('nolink').hidden=false}else start();

function start(){
if(ios)history.replaceState(null,'',location.pathname+'?k='+key+'#'+key);
else{history.replaceState(null,'',location.pathname+'#'+key);const l=document.createElement('link');l.rel='manifest';l.href='manifest.webmanifest';document.head.appendChild(l);
  if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{})}
$('main').hidden=false;$('nav').hidden=false;

const SLOT=DB+'/m/'+key+'.json',STAT=DB+'/m/'+key+'-s.json';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
async function http(url,method,body){
  const c=new AbortController(),t=setTimeout(()=>c.abort(),9000);
  try{const r=await fetch(url,{method:method||'GET',signal:c.signal,cache:'no-store',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});
    if(!r.ok)throw new Error('HTTP '+r.status);return method==='DELETE'?null:await r.json()}finally{clearTimeout(t)}
}

// ---- state
let S=null;            // the car's last answer
let linked=false,seen=0,lastAt=0,tries=0,lastHi=0,busy=false,offline=false;
const queue=[];
let tab='map',picking=false,longest=0,longestTo='';
const REASONS={gps:'السيارة ما وصلها GPS للحين، جرب بعد شوي',net:'السيارة ما عندها نت الحين',gone:'المكان ما عاد موجود، ابحث مرة ثانية',short:'اكتب اسم اطول',
  perm:'اسمح لهالجوال من شاشة السيارة اول',
  moving:'السيارة تمشي، المقطع يشتغل اذا وقفت',link:'هذا مو رابط يوتيوب',old:'حدث الواجهة في السيارة عشان تشتغل هذي',nomap:'الخريطة مو جاهزة',bad:'ما ضبطت، جرب مرة ثانية'};

let toastT;
function toast(t){$('toast').textContent=t;$('toast').classList.add('up');clearTimeout(toastT);toastT=setTimeout(()=>$('toast').classList.remove('up'),3200)}

// ---- talking to the car: one command at a time, each waits for its answer
function cmd(c,opt){return new Promise(res=>{
  opt=opt||{};
  if(opt.merge){const q=queue.find(x=>x.opt.merge===opt.merge&&!x.id);if(q){opt.join(q.c,c);q.res.push(res);return}}
  queue.push({c,opt,res:[res],id:''});pump();
})}
async function pump(){
  if(busy)return;busy=true;
  try{while(queue.length){const q=queue[0];const r=await one(q);queue.shift();q.res.forEach(f=>f(r));
    if(r!==''&&!q.opt.quiet)toast(r==='silent'?'السيارة ما ردت، تاكد انها شغالة وعلى الواجهة':REASONS[r]||REASONS.bad)}}
  finally{busy=false}
}
async function one(q){
  try{
    if(!linked){const now=await http(SLOT);if(now&&now.t&&now.t!=='#cmd')return 'silent'}      // a place still waits there for the car: leave it
    q.id=uid();
    await http(SLOT,'PUT',{id:q.id,t:'#cmd',p:me,c:Object.assign({d:device},q.c),at:{'.sv':'timestamp'}});
    const end=Date.now()+(linked?9000:13000);
    while(Date.now()<end){await wait(linked?900:1300);const r=await http(STAT);
      if(r&&r.s&&r.s.ack===q.id&&r.s.to===me){S=r.s;lastAt=r.at;seen=Date.now();setLinked(true);return S.err||''}}
    const now=await http(SLOT);if(now&&now.id===q.id)await http(SLOT,'DELETE');
    setLinked(false);return 'silent';
  }catch(e){offline=!navigator.onLine;setLinked(false);return 'silent'}
}
async function read(){
  const r=await http(STAT);offline=false;
  if(r&&r.s&&r.at!==lastAt){lastAt=r.at;seen=Date.now();S=r.s;paint()}
  else if(Date.now()-seen>(r?28000:15000))setLinked(false);
}
function setLinked(v){if(linked!==v){linked=v;if(!v){S=null;http(STAT,'DELETE').catch(()=>{})}}paint()}

// the page says hello while it is open, and listens
async function loop(){
  for(;;){
    if(document.visibilityState==='visible'){
      const since=Date.now()-lastHi;
      if(!queue.length&&!busy&&(since>40000||(!linked&&since>6000))){lastHi=Date.now();await cmd({k:'hi'},{quiet:1});lastHi=Date.now();tries++;paint()}
      else if(linked&&!busy){try{await read()}catch(e){}}
    }
    await wait(linked?1700:900);
  }
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){lastHi=0;tries=0}});
addEventListener('online',()=>{offline=false;lastHi=0});addEventListener('offline',()=>{offline=true;paint()});

// ---- painting
const PL='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#a3aab2" stroke-width="1.9" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.6"/></svg>';
const last={};
function html(id,h){if(last[id]!==h){last[id]=h;$(id).innerHTML=h}}
function show(id,v){$(id).hidden=!v}
function places(id,list,w){html(id,list.map((p,i)=>'<button type="button" class="pl" data-i="'+i+'" data-w="'+w+'">'+PL+'<b>'+esc(p.n)+'</b><i>'+esc(p.d||'')+'</i>'+(p.s?'<small>'+esc(p.s)+'</small>':'')+'</button><div class="go"><button type="button" class="k main" data-go="'+i+'" data-w="'+w+'">ابدا المسار</button></div>').join(''))}
const mins=s=>Math.max(1,Math.round(s/60));
const dist=m=>m>=1000?(m/1000).toFixed(m<10000?1:0).replace(/\.0$/,'')+' كم':Math.round(m/50)*50+' متر';
function time(s){const m=mins(s);if(m<60)return m+'<span>'+(m===1||m>10?'دقيقة':m===2?'دقيقتين':'دقايق')+'</span>';const h=Math.floor(m/60),r=m%60;return h+(r?':'+String(r).padStart(2,'0'):'')+'<span>'+(h===1&&!r?'ساعة':'ساعات')+'</span>'}
function said(s){const m=mins(s),h=Math.floor(m/60),r=m%60;const mm=n=>n===1?'دقيقة':n===2?'دقيقتين':n<11?n+' دقايق':n+' دقيقة';const hh=h===1?'ساعة':h===2?'ساعتين':h<11?h+' ساعات':h+' ساعة';return !h?mm(m):r?hh+' و'+mm(r):hh}

function paint(){
  const ok=linked&&S&&S.to===me&&S.perm==='ok',ask=linked&&S&&S.to===me&&S.perm==='ask',no=linked&&S&&S.to===me&&S.perm==='no';
  const st=$('stat');st.className='stat '+(ok?'on':(offline||(!linked&&tries>1))?'':'wait');
  $('statT').textContent=offline?'جوالك ما عنده نت':ok?(S.net===false?'متصلة، والسيارة ما عندها نت':'سيارتك متصلة'):ask?'ننتظر موافقتك في السيارة':no?'ما انسمح لهالجوال':tries>1?'سيارتك طافية، او الواجهة مو قدام':'نتصل بسيارتك...';
  show('gate',ask||no||(!ok&&tries>1));
  if(ask){$('gateT').textContent='في شاشة السيارة اضغط «اسمح»';$('gateS').textContent='مرة وحدة بس لهالجوال.'}
  else if(no){$('gateT').textContent='السيارة رفضت هالجوال';$('gateS').textContent='يطلع السؤال مرة ثانية بعد 5 دقايق.'}
  else{$('gateT').textContent='شغل السيارة وخلها على الواجهة';$('gateS').textContent='اول ما تشتغل تتصل لحالها، وما يحتاج تسوي شي.'}
  
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('sel',b.dataset.tab===tab));
  show('tabMap',tab==='map');show('tabLook',tab==='look');
  const nav=ok&&S.nav||{st:0},going=nav.st>0&&nav.name!==undefined;
  if(!going)picking=false;
  $('title').textContent=tab==='look'?'شكل الواجهة':going?(nav.st===4?'وصلت':'في الطريق'):'الخريطة';
  show('trip',going);show('tripKeys',going);show('search',ok&&(!going||picking));show('ctl',ok);
  show('linkBox',!ask&&!no&&(!going||picking));show('offN',!ok);
  if(going){
    if(longestTo!==nav.name){const o=(store.get('trip')||'').split('|');longestTo=nav.name;longest=o[1]===nav.name?+o[0]||0:0}
    if((nav.m||0)>longest){longest=nav.m;store.set('trip',longest+'|'+nav.name)}
    $('to').textContent=nav.name;
    html('min',nav.st===4?'وصلت':nav.st===5?'<span style="margin:0">ما قدرت السيارة تحسب الطريق، تجرب لحالها كل شوي</span>':nav.s!==undefined?time(nav.s):'<span style="margin:0">نحسب الطريق...</span>');
    $('bar').style.width=(longest?Math.max(2,100*(1-(nav.m||0)/longest)):2)+'%';
    $('eta').textContent=nav.eta||'--';$('left').textContent=nav.m!==undefined?dist(nav.m):'--';
    show('next',!!nav.step);if(nav.step)html('next','بعد <b>'+esc(nav.in)+'</b>: '+esc(nav.step));
    show('jam',!!nav.jam);$('jam').textContent=nav.jam||'';
    $('wa').disabled=nav.eta===undefined;
    $('chg').textContent=picking?'ارجع للمسار':'غير الوجهة';
  }
  if(ok){
    const m=S.mine||[],names=[m[0]?'البيت':'',m[1]?'الدوام':'',m[2],m[3]];
    html('mine',names.map((n,i)=>n?'<button type="button" class="k" data-go="'+i+'" data-w="mine">'+esc(n)+'</button>':'').join(''));
    const r=S.res||{l:[]},on=!!r.q;
    show('resBox',on);places('res',r.l||[],'res');
    show('res',(r.l||[]).length>0);
    show('resN',on&&!(r.l||[]).length);$('resN').textContent=r.busy?'السيارة تبحث...':r.err?'ما قدرت السيارة تبحث، تاكد من نتها':'ما لقينا شي بهالاسم، جرب اسم ثاني';
    const rec=(S.rec||[]).map(n=>({n}));show('recBox',rec.length>0&&!on);places('rec',rec,'rec');
    $('full').textContent=S.map&&S.map.full?'صغر الخريطة':'افتح الخريطة كبيرة';
  }
  $('tabLook').classList.toggle('busy',!ok);
  look(ok?S.look:null);
  show('ytX',!!(ok&&S.tube&&S.tube.open));
}

// ---- the look
const SHAPES=[['normal','العادي'],['wide','الخريطة العريضة'],['right','الخريطة يمين'],['nomap','بدون خريطة']];
const COLS=[['coral','#F2643F','مرجاني'],['gold','#C9A66B','ذهبي رملي'],['ice','#5BBDE8','ازرق ثلجي'],['white','#EDEDED','ابيض'],['red','#E5393D','احمر']];
const ARROWS=[['theme','مثل اللون'],['blue','ازرق'],['white','ابيض'],['green','اخضر'],['gold','ذهبي'],['red','احمر']];
const BGS=[['factory','الوكالة'],['plain','سادة'],['sand','رمال'],['shade','رمادي'],['live','متغيرة']];
const SIZES=[['0','صغير'],['1','وسط'],['2','كبير']];
$('shapes').innerHTML=SHAPES.map(s=>'<button type="button" class="shape" data-set="layout" data-v="'+s[0]+'"><img src="'+s[0]+'.webp" alt="" loading="lazy"><span>'+s[1]+'<em></em></span></button>').join('');
$('accent').innerHTML=COLS.map(c=>'<button type="button" data-set="accent" data-v="'+c[0]+'" style="background:'+c[1]+'" aria-label="'+c[2]+'"></button>').join('');
const seg=(id,w,l)=>$(id).innerHTML=l.map(c=>'<button type="button" data-set="'+w+'" data-v="'+c[0]+'">'+c[1]+'</button>').join('');
seg('arrow','arrow',ARROWS);seg('bg','bg',BGS);seg('size','size',SIZES);
const pending={};
function look(l){
  document.querySelectorAll('[data-set]').forEach(b=>{const w=b.dataset.set,v=pending[w]!==undefined?pending[w]:l?String(l[w]):'';const on=v===b.dataset.v;
    b.classList.toggle('sel',on);b.setAttribute('aria-pressed',on);const e=b.querySelector('em');if(e)e.textContent=on?(pending[w]!==undefined?'ينحط...':'شغال'):''});
  show('back1',!!l&&l.layout!=='normal');
}
async function set(w,v){pending[w]=v;look(S&&S.look);const r=await cmd({k:'set',w,v});if(pending[w]===v)delete pending[w];look(S&&S.look);if(r==='')toast('انحط في السيارة')}

// ---- keys
document.querySelector('nav').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(b){tab=b.dataset.tab;scrollTo(0,0);paint()}});
document.addEventListener('click',async e=>{
  const s=e.target.closest('[data-set]');if(s){set(s.dataset.set,s.dataset.v);return}
  const g=e.target.closest('[data-go]');if(g){g.disabled=true;const r=await cmd({k:'go',w:g.dataset.w,i:+g.dataset.go});g.disabled=false;if(r===''){picking=false;scrollTo(0,0);toast('بدا المسار في السيارة');paint()}return}
  const p=e.target.closest('.pl');if(p){const on=p.classList.contains('sel');document.querySelectorAll('.pl.sel').forEach(x=>x.classList.remove('sel'));if(!on)p.classList.add('sel')}
});
$('findF').addEventListener('submit',async e=>{e.preventDefault();const q=$('q').value.trim();if(q.length<2){toast(REASONS.short);return}$('q').blur();
  show('resBox',true);html('res','');show('resN',true);$('resN').textContent='السيارة تبحث...';await cmd({k:'find',q:q.slice(0,80)})});
$('back1').addEventListener('click',()=>set('layout','normal'));
const zoom=d=>cmd({k:'zoom',d},{merge:'zoom',join:(a,b)=>{a.d+=b.d}});
$('zin').addEventListener('click',()=>zoom(1));$('zout').addEventListener('click',()=>zoom(-1));
$('cen').addEventListener('click',()=>cmd({k:'centre'}));
$('full').addEventListener('click',()=>cmd({k:'map',o:!(S&&S.map&&S.map.full)}));
$('stop').addEventListener('click',async()=>{if(await cmd({k:'stop'})==='')toast('انلغى المسار')});
$('chg').addEventListener('click',()=>{picking=!picking;paint();if(picking)$('q').focus()});
$('wa').addEventListener('click',()=>{const n=S&&S.nav;if(!n||n.eta===undefined)return;
  location.href='https://wa.me/?text='+encodeURIComponent('انا في الطريق الى '+n.name+'، باقي لي '+said(n.s)+' ('+dist(n.m)+')، واوصل تقريبا '+n.eta)});

const link=t=>{const m=(t||'').match(/https?:\/\/\S+/);return m?m[0]:(t||'').trim()};
const isTube=t=>/(youtu\.be\/|youtube\.com\/(watch|shorts|live|embed))/i.test(t);
const isPlace=t=>/(goo\.gl|share\.google|google\.[a-z.]+\/maps|maps\.google|maps\.apple|apple\.com\/maps|wa\.me|whatsapp|geo:|-?\d{1,2}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,})/i.test(t);
async function sendPlace(t,name){t=link(t);
  if(!t||!isPlace(t)||t.length>1500){toast('هذا مو رابط مكان. من قوقل ماب: «مشاركة» ثم «نسخ»');return false}
  try{const b={t,id:uid(),at:{'.sv':'timestamp'}};if(name)b.n=name.slice(0,40);
    while(busy)await wait(200);busy=true;try{await http(SLOT,'PUT',b);for(let i=0;linked&&i<8;i++){await wait(1000);const n=await http(SLOT);if(!n||n.id!==b.id)break}}finally{busy=false}pump();
    toast(linked?'وصل للسيارة، يطلع على الشاشة الحين':'انرسل، يطلع اول ما تشغل السيارة');$('pasteI').value='';return true}
  catch(e){toast('ما انرسل، تاكد من النت');return false}}
$('paste').addEventListener('click',async()=>{try{const t=await navigator.clipboard.readText();if(!t||!t.trim()){toast('ما فيه شي منسوخ. انسخ المكان من قوقل ماب اول');return}await sendPlace(t)}catch(e){toast('اضغط مطولا في الخانة واختر «لصق»');$('pasteI').focus()}});
$('pasteS').addEventListener('click',()=>sendPlace($('pasteI').value));
async function tube(t){t=link(t);if(!isTube(t)){toast(REASONS.link);return}if(await cmd({k:'tube',u:t.slice(0,500)})===''){toast('اشتغل في السيارة');$('yt').value=''}}
$('ytGo').addEventListener('click',async()=>{let t=$('yt').value;if(!t.trim()){try{t=await navigator.clipboard.readText();$('yt').value=link(t)}catch(e){$('yt').focus();return}}tube(t)});
$('ytX').addEventListener('click',()=>cmd({k:'tube',x:1}));

// ---- shared straight from Google Maps or YouTube (Android)
const shared=[params.get('title'),params.get('text'),params.get('url')].filter(Boolean).join('\n');
if(shared){const u=link(shared);
  if(isTube(u)){tab='look';tube(u)}
  else{const first=(params.get('title')||(params.get('text')||'').split('\n')[0]||'').replace(/https?:\/\/\S+/g,'').trim();sendPlace(shared,first)}}
paint();loop();
}
}
