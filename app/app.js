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
const siri=params.get('go'),mine0=(params.get('p')||'').trim();                      // «يا سيري، ودني البيت»: the shortcut's link carries this phone's own number
if(siri&&/^[A-Za-z0-9_-]{8,40}$/.test(mine0)){me=mine0;store.set('phoneId',me)}
if(!/^[A-Za-z0-9_-]{8,40}$/.test(me||'')){const a=new Uint8Array(12);crypto.getRandomValues(a);me=[...a].map(x=>x.toString(16).padStart(2,'0')).join('');store.set('phoneId',me)}
const iosVer=(()=>{const m=ua.match(/Version\/(\d+)/)||ua.match(/OS (\d+)_/);return m?+m[1]:0})();
const standalone=navigator.standalone===true||matchMedia('(display-mode: standalone)').matches;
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
let tab='drv',longest=0,longestTo='';
const REASONS={gps:'السيارة ما وصلها GPS للحين، جرب بعد شوي',net:'السيارة ما عندها نت الحين',gone:'المكان ما عاد موجود، ابحث مرة ثانية',short:'اكتب اسم اطول',
  perm:'اسمح لهالجوال من شاشة السيارة اول',
  moving:'السيارة تمشي، المقطع الجديد يفتح على شاشتها اذا وقفت',link:'هذا مو رابط يوتيوب',old:'حدث الواجهة في السيارة عشان تشتغل هذي',nomap:'الخريطة مو جاهزة',bad:'ما ضبطت، جرب مرة ثانية'};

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
    if(r!==''&&!q.opt.quiet&&!(r==='moving'&&q.opt.own))toast(r==='silent'?'السيارة ما ردت، تاكد انها شغالة وعلى الواجهة':REASONS[r]||REASONS.bad)}}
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
const IC='<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">',HO=IC+'<path d="M4 11l8-7 8 7v8.5a1 1 0 0 1-1 1h-4.5V14h-5v6.5H5a1 1 0 0 1-1-1z"/></svg>',WO=IC+'<rect x="3.5" y="8" width="17" height="11.5" rx="2"/><path d="M9 8V5.8a1.3 1.3 0 0 1 1.3-1.3h3.4A1.3 1.3 0 0 1 15 5.8V8M3.5 13h17"/></svg>',PB=IC+'<path d="M12 21.5s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9.5" r="2.6"/></svg>';
const PLAY='<svg width="42" height="42" viewBox="0 0 24 24" fill="#fff" stroke="#fff" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M8 5.5v13l10-6.5z"/></svg>',PAUSE='<svg width="42" height="42" viewBox="0 0 24 24" stroke="#fff" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M8.5 6.5v11M15.5 6.5v11"/></svg>';
let hold=0,holdP=false;                                   // what he pressed shows at once; the car's answer follows
function sound(q){show('snd',!!q);if(!q)return;                                              // an older launcher does not send it
  const p=Date.now()<hold?holdP:q.p;$('sndT').textContent=q.on||q.t?q.t||'صوت':'ما فيه شي شغال';$('sndA').textContent=q.a||'';html('sndP',p?PAUSE:PLAY);$('sndP').setAttribute('aria-label',p?'وقف':'تشغيل')}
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
  const st=$('stat');st.className='stat '+(ok?'on':(offline||(!linked&&tries>0))?'':'wait');
  $('statT').textContent=offline?'جوالك ما عنده نت':ok?(S.net===false?'متصلة، والسيارة ما عندها نت':S.front===false?'متصلة، وقدام الواجهة تطبيق ثاني':'سيارتك متصلة'):ask?'ننتظر موافقتك في السيارة':no?'ما انسمح لهالجوال':tries>0?'سيارتك طافية، او الواجهة مو قدام':'نتصل بسيارتك...';
  show('gate',ask||no||(!ok&&tries>0));
  if(ask){$('gateT').textContent='في شاشة السيارة اضغط «اسمح»';$('gateS').textContent='مرة وحدة بس لهالجوال.'}
  else if(no){$('gateT').textContent='السيارة رفضت هالجوال';$('gateS').textContent='يطلع السؤال مرة ثانية بعد 5 دقايق.'}
  else{$('gateT').textContent='شغل السيارة وخلها على الواجهة';$('gateS').textContent='اول ما تشتغل تتصل لحالها، وما يحتاج تسوي شي.'}
  
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('sel',b.dataset.tab===tab));
  show('tabDrv',tab==='drv');show('tabMap',tab==='map');show('tabLook',tab==='look');
  const nav=ok&&S.nav||{st:0},going=nav.st>0&&nav.name!==undefined;
  $('title').textContent=tab==='look'?'شكل الواجهة':tab==='map'?'الخريطة':going?(nav.st===4?'وصلت':'في الطريق'):'السواقة';
  show('trip',going);show('tripKeys',going);show('mine',ok&&!going);show('search',ok);show('ctl',ok);show('ytBox',ok);
  show('linkBox',!ask&&!no);show('offN',!ok);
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
  }
  if(ok){
    const m=S.mine||[],names=[m[0]?'البيت':'',m[1]?'الدوام':'',m[2],m[3]];
    html('mine',names.map((n,i)=>n?'<button type="button" class="b" data-go="'+i+'" data-w="mine">'+(i===0?HO:i===1?WO:PB)+esc(n)+'</button>':'').join(''));
    show('noPl',!going&&!names.some(Boolean));
    sound(S.snd);show('siri',ios&&!!m[0]);
    const r=S.res||{l:[]},on=!!r.q;
    show('resBox',on);places('res',r.l||[],'res');
    show('res',(r.l||[]).length>0);
    show('resN',on&&!(r.l||[]).length);$('resN').textContent=r.busy?'السيارة تبحث...':r.err?'ما قدرت السيارة تبحث، تاكد من نتها':'ما لقينا شي بهالاسم، جرب اسم ثاني';
    const rec=(S.rec||[]).map(n=>({n}));show('recBox',rec.length>0&&!on);places('rec',rec,'rec');
    $('full').textContent=S.map&&S.map.full?'صغر الخريطة':'افتح الخريطة كبيرة';
  }
  $('tabLook').classList.toggle('busy',!ok);
  look(ok?S.look:null);
  if(!ok){show('noPl',false);show('snd',false);show('siri',false);show('siriBox',false)}
  show('ytX',!!(ok&&S.tube&&S.tube.open));if(ok&&S.tube&&!S.tube.moving)show('ytW',false);
}

// ---- the look
const SHAPES=[['drive','القيادة'],['normal','العادي'],['right','الخريطة يمين'],['nomap','بدون خريطة'],['sky','الرمل']];
const TINT=[['dark','غامق'],['map','خريطة فاتحة'],['light','رصاصي فاتح'],['auto','مع النهار']];
const CARDS=[['pray','الصلاة والطقس'],['matches','الكورة'],['markets','الاسهم والذهب'],['news','الاخبار'],['countdown','العد التنازلي']];
const COLS=[['coral','#F2643F','مرجاني'],['gold','#C9A66B','ذهبي رملي'],['ice','#5BBDE8','ازرق ثلجي'],['white','#EDEDED','ابيض'],['red','#E5393D','احمر']];
const ARROWS=[['theme','مثل اللون'],['blue','ازرق'],['white','ابيض'],['green','اخضر'],['gold','ذهبي'],['red','احمر']];
const BLENDS=[['dark','غامق SE','linear-gradient(#0a0b0d,#3a3a3a)'],['silver','الظل','linear-gradient(#0a0b0f,#858a92)'],['sand','الرمال','linear-gradient(#14161c,#7c6652 60%,#afa5a2)'],['black','اسود','#000'],['dusk','كحلي','linear-gradient(#26365c,#7e90bc 45%,#17131f)'],['blue','ازرق','linear-gradient(#01133f,#0268e0 45%,#030713)'],['orange','برتقالي','linear-gradient(#2a170b,#9a5a24 45%,#080304)'],['purple','بنفسجي','linear-gradient(#7038b4,#d69a58 50%,#3c2c50)']];
const SIZES=[['0','صغير'],['1','وسط'],['2','كبير']];
$('shapes').innerHTML=SHAPES.map(s=>'<button type="button" class="shape" data-set="layout" data-v="'+s[0]+'"><img src="'+s[0]+'.webp" alt="" loading="lazy"><span>'+s[1]+'<em></em></span></button>').join('');
$('accent').innerHTML=COLS.map(c=>'<button type="button" data-set="accent" data-v="'+c[0]+'" style="background:'+c[1]+'" aria-label="'+c[2]+'"></button>').join('');
const seg=(id,w,l)=>$(id).innerHTML=l.map(c=>'<button type="button" data-set="'+w+'" data-v="'+c[0]+'">'+c[1]+'</button>').join('');
seg('arrow','arrow',ARROWS);seg('size','size',SIZES);seg('tint','tint',TINT);seg('cover','cover',[['1','تطلع'],['0','بدون صورة']]);seg('turn','turn',[['short','سهم ومسافة'],['full','كاملة']]);seg('route','route',[['stay','يبقى الثيم والسهم فيه'],['map','تطلع الخريطة']]);
$('blend').innerHTML=BLENDS.map(c=>'<button type="button" data-set="blend" data-v="'+c[0]+'"><u style="background:'+c[2]+'"></u>'+c[1]+'</button>').join('');
$('cardL').innerHTML=CARDS.map(c=>'<button type="button" class="k" data-card="'+c[0]+'">'+c[1]+'</button>').join('');
$('cardS').innerHTML=[10,20,30].map(n=>'<button type="button" data-sec="'+n+'">كل '+n+(n===10?' ثواني':' ثانية')+'</button>').join('');
const pending={};
function look(l){
  document.querySelectorAll('[data-set]').forEach(b=>{const w=b.dataset.set,v=pending[w]!==undefined?pending[w]:l?String(l[w]):'';const on=v===b.dataset.v;
    b.classList.toggle('sel',on);b.setAttribute('aria-pressed',on);const e=b.querySelector('em');if(e)e.textContent=on?(pending[w]!==undefined?'ينحط...':'شغال'):''});
  const neu=!l||l.tint!==undefined;                                       // an older launcher does not know these
  show('newBox',neu);show('newBox2',neu);show('oldN',!neu);show('blendBox',!l||l.blend!==undefined);
  const lay=pending.layout||(l&&l.layout);document.querySelector('[data-v="map"][data-set="tint"]').hidden=!l||l.route!==undefined||(!!lay&&lay!=='drive');     // only a launcher before 12 has a light map on a dark screen
  $('tint').className=document.querySelector('[data-v="map"][data-set="tint"]').hidden?'seg':'seg wrap two';
  show('routeBox',!!l&&l.route!==undefined&&(lay==='sky'||lay==='nomap'));show('turnBox',!l||lay!=='sky');show('blendN',!!l&&(l.tint==='light'||lay==='sky'));$('blendN').textContent=lay==='sky'?'ثيم الرمل خلفيته السما. اللي تختارها هنا تطلع مع باقي الثيمات.':'شاشتك الحين رصاصي. اذا اخترت خلفية تتحول للغامق عشان تطلع.';
  cards(pending.cards!==undefined?pending.cards:l&&l.cards);
}
// the cards at the right: "fix:pray" or "turn:pray,matches,markets:20"
let deck={turn:false,on:['pray'],sec:20};
function cards(v){
  if(v){const q=String(v).split(':');deck=q[0]==='turn'?{turn:true,on:(q[1]||'').split(','),sec:+q[2]||20}:{turn:false,on:[q[1]||'pray'],sec:deck.sec}}
  document.querySelectorAll('[data-cm]').forEach(b=>{const on=!!v&&(b.dataset.cm==='turn')===deck.turn;b.classList.toggle('sel',on);b.setAttribute('aria-pressed',on)});
  document.querySelectorAll('[data-card]').forEach(b=>{const on=!!v&&deck.on.includes(b.dataset.card);b.classList.toggle('on',on);b.setAttribute('aria-pressed',on)});
  document.querySelectorAll('[data-sec]').forEach(b=>{const on=+b.dataset.sec===deck.sec;b.classList.toggle('sel',on);b.setAttribute('aria-pressed',on)});
  show('cardS',deck.turn&&!!v);$('cardN').textContent=deck.turn?'تتبدل لحالها، وقبل الصلاة بربع ساعة تثبت على الصلاة.':'تختار وحدة وتبقى.';
}
let cardT;
function deal(){const v=deck.turn?'turn:'+CARDS.map(c=>c[0]).filter(k=>deck.on.includes(k)).join(',')+':'+deck.sec:'fix:'+deck.on[0];pending.cards=v;cards(v);clearTimeout(cardT);cardT=setTimeout(()=>set('cards',v),650)}
// a background shows on the dark screen only: on the grey one the screen turns dark with it, and the sand has its own
async function back(v){const l=S&&S.look;if(l&&l.tint==='light'&&l.layout!=='sky'){const r=await set('tint','dark',1);if(r!=='')return}
  const r=await set('blend',v,1);if(r==='')toast(l&&l.layout==='sky'?'انحفظت، وثيم الرمل خلفيته السما':l&&l.tint==='auto'?'انحفظت، وتطلع مع الغامق':l&&l.tint==='light'?'انحطت، وتحولت الشاشة للغامق عشان تطلع':'انحط في السيارة')}
async function set(w,v,quiet){pending[w]=v;look(S&&S.look);const r=await cmd({k:'set',w,v});if(pending[w]===v)delete pending[w];look(S&&S.look);if(r===''&&!quiet)toast('انحط في السيارة');return r}

// ---- keys
document.querySelector('nav').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(b){tab=b.dataset.tab;scrollTo(0,0);paint()}});
document.addEventListener('click',async e=>{
  const n=e.target.closest('[data-snd]');if(n){const d=n.dataset.snd;if(d==='play'){holdP=!(Date.now()<hold?holdP:S&&S.snd&&S.snd.p);hold=Date.now()+2500;sound(S&&S.snd)}cmd({k:'snd',d});return}
  const m=e.target.closest('[data-cm]');if(m){const t=m.dataset.cm==='turn';if(t!==deck.turn){deck=t?{turn:true,on:[...new Set(['pray',...deck.on,'matches','markets'])],sec:deck.sec}:{turn:false,on:[deck.on[0]],sec:deck.sec};deal()}return}
  const c=e.target.closest('[data-card]');if(c){const k=c.dataset.card;if(!deck.turn)deck.on=[k];else if(!deck.on.includes(k))deck.on=[...deck.on,k];else if(deck.on.length>2)deck.on=deck.on.filter(x=>x!==k);else{toast('المتغيرة تحتاج بطاقتين على الاقل');return}deal();return}
  const x=e.target.closest('[data-sec]');if(x){deck.sec=+x.dataset.sec;deal();return}
  const s=e.target.closest('[data-set]');if(s){s.dataset.set==='blend'?back(s.dataset.v):set(s.dataset.set,s.dataset.v);return}
  const g=e.target.closest('[data-go]');if(g){g.disabled=true;const r=await cmd({k:'go',w:g.dataset.w,i:+g.dataset.go});g.disabled=false;if(r===''){tab='drv';scrollTo(0,0);toast('بدا المسار في السيارة');paint()}return}
  const p=e.target.closest('.pl');if(p){const on=p.classList.contains('sel');document.querySelectorAll('.pl.sel').forEach(x=>x.classList.remove('sel'));if(!on)p.classList.add('sel')}
});
$('findF').addEventListener('submit',async e=>{e.preventDefault();const q=$('q').value.trim();if(q.length<2){toast(REASONS.short);return}$('q').blur();
  show('resBox',true);html('res','');show('resN',true);$('resN').textContent='السيارة تبحث...';await cmd({k:'find',q:q.slice(0,80)})});
const zoom=d=>cmd({k:'zoom',d},{merge:'zoom',join:(a,b)=>{a.d+=b.d}});
$('zin').addEventListener('click',()=>zoom(1));$('zout').addEventListener('click',()=>zoom(-1));
$('cen').addEventListener('click',()=>cmd({k:'centre'}));
$('full').addEventListener('click',()=>cmd({k:'map',o:!(S&&S.map&&S.map.full)}));
$('stop').addEventListener('click',async()=>{if(await cmd({k:'stop'})==='')toast('انلغى المسار')});
$('wa').addEventListener('click',()=>{const n=S&&S.nav;if(!n||n.eta===undefined)return;
  location.href='https://wa.me/?text='+encodeURIComponent('انا في الطريق الى '+n.name+'، باقي لي '+said(n.s)+' ('+dist(n.m)+')، واوصل تقريبا '+n.eta)});

const link=t=>{const m=(t||'').match(/https?:\/\/\S+/);return m?m[0]:(t||'').trim()};
const isTube=t=>/(youtu\.be\/|youtube\.com\/(watch|shorts|live|embed))/i.test(t);
const isPlace=t=>/(goo\.gl|share\.google|google\.[a-z.]+\/maps|maps\.google|maps\.apple|apple\.com\/maps|wa\.me|whatsapp|geo:|-?\d{1,2}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,})/i.test(t);
const called=()=>$('pname').value.trim().slice(0,40);
async function sendPlace(t,name,go){t=link(t);
  if(!t||!isPlace(t)||t.length>1500){toast('هذا مو رابط مكان. من قوقل ماب: «مشاركة» ثم «نسخ»');return false}
  try{const b={t,id:uid(),at:{'.sv':'timestamp'}};if(name)b.n=name.slice(0,40);if(go){b.go=1;b.p=me}
    while(busy)await wait(200);busy=true;try{await http(SLOT,'PUT',b);for(let i=0;linked&&i<8;i++){await wait(1000);const n=await http(SLOT);if(!n||n.id!==b.id)break}}finally{busy=false}pump();
    toast(!linked?'انرسل، يطلع اول ما تشغل السيارة':go?'وصل للسيارة، والمسار يبدا الحين':'وصل للسيارة، يطلع على الشاشة الحين');$('pasteI').value='';$('pname').value='';if(go&&linked){tab='drv';scrollTo(0,0);paint()}return true}
  catch(e){toast('ما انرسل، تاكد من النت');return false}}
async function give(go){let t=$('pasteI').value;
  if(!t.trim()){try{t=await navigator.clipboard.readText()}catch(e){toast('اضغط مطولا في الخانة واختر «لصق»');$('pasteI').focus();return}
    if(!t||!t.trim()){toast('ما فيه شي منسوخ. انسخ المكان من قوقل ماب اول');return}}
  await sendPlace(t,called(),go)}
$('pasteGo').addEventListener('click',()=>give(true));$('paste').addEventListener('click',()=>give(false));
// a clip: copied in YouTube, one key here, and the car opens it. While the car moves nothing new opens on its screen.
let clip='';
async function tube(t){t=link(t);if(!isTube(t)){toast('هذا مو رابط يوتيوب. في يوتيوب: «مشاركة» ثم «نسخ الرابط»');return false}
  clip=t.slice(0,500);const b=$('ytGo');b.disabled=true;const r=await cmd({k:'tube',u:clip},{own:1});b.disabled=false;
  show('ytW',r==='moving');if(r!=='')return false;toast('انفتح في السيارة');$('yt').value='';show('ytM',false);show('ytN',true);return true}
$('ytGo').addEventListener('click',async()=>{let t='';try{t=await navigator.clipboard.readText()}catch(e){show('ytM',true);show('ytN',false);toast('اضغط مطولا في الخانة واختر «لصق»');$('yt').focus();return}
  if(!t||!t.trim()){toast('ما فيه شي منسوخ. انسخ رابط المقطع من يوتيوب اول');return}tube(t)});
$('ytS').addEventListener('click',()=>tube($('yt').value));
$('ytP').addEventListener('click',()=>{if(clip)location.href=clip});
$('siri').addEventListener('click',()=>{const v=$('siriBox').hidden;show('siriBox',v);$('siri').setAttribute('aria-expanded',v)});
$('siriC').addEventListener('click',async()=>{const u=location.origin+location.pathname+'?k='+key+'&p='+me+'&go=0';try{await navigator.clipboard.writeText(u);toast('انتسخ الرابط، افتح الاختصارات والصقه هناك')}catch(e){prompt('انسخ الرابط',u)}});
$('ytX').addEventListener('click',()=>cmd({k:'tube',x:1}));

const I={
 menu:'<svg width="56" height="40" viewBox="0 0 56 40" aria-hidden="true"><rect x="1" y="1" width="54" height="38" rx="19" fill="#5b5f66"/><path d="M17 13h22M17 20h22M20 27h16" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>',
 share:'<svg width="40" height="44" viewBox="0 0 24 26" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 9H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V11a2 2 0 0 0-2-2h-2"/><path d="M12 15V2M8 6l4-4 4 4"/></svg>',
 more:'<svg width="46" height="46" viewBox="0 0 46 46" aria-hidden="true"><circle cx="23" cy="23" r="22" fill="#5b5f66"/><path d="M15 19l8 8 8-8" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
 plus:'<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 8v8M8 12h8"/></svg>',
 add:'<svg width="58" height="34" viewBox="0 0 58 34" aria-hidden="true"><rect width="58" height="34" rx="17" fill="#0A84FF"/><text x="29" y="22" text-anchor="middle" font-family="-apple-system,sans-serif" font-size="15" font-weight="600" fill="#fff">Add</text></svg>',
 dots:'<svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="12" fill="#3a3d43"/><circle cx="20" cy="11" r="2.6" fill="#fff"/><circle cx="20" cy="20" r="2.6" fill="#fff"/><circle cx="20" cy="29" r="2.6" fill="#fff"/></svg>',
 phoneHome:'<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M12 7v7M9 11l3 3 3-3"/></svg>',
 install:'<svg width="66" height="34" viewBox="0 0 66 34" aria-hidden="true"><rect width="66" height="34" rx="17" fill="#8ab4f8"/><text x="33" y="22" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="700" fill="#0b1a33">تثبيت</text></svg>'
};
// ---- keep the page on the phone, like an app
const HOW=ios?(iosVer>=26?[['اضغط زر الثلاث خطوط','تحت يمين، جنب رابط الصفحة',I.menu],['اختر <span class="en">Share</span>','او «مشاركة»',I.share],['اضغط <span class="en">View More</span>','او «عرض المزيد»',I.more],['اختر <span class="en">Add to Home Screen</span>','او «اضافة الى الشاشة الرئيسية»',I.plus],['اضغط <span class="en">Add</span> فوق','وتطلع الايقونة في شاشة جوالك',I.add]]
  :[['اضغط زر المشاركة تحت','المربع اللي فيه سهم لفوق',I.share],['انزل واختر <span class="en">Add to Home Screen</span>','او «اضافة الى الشاشة الرئيسية»',I.plus],['اضغط <span class="en">Add</span> فوق','وتطلع الايقونة في شاشة جوالك',I.add]])
 :/SamsungBrowser/.test(ua)?[['اضغط زر الثلاث خطوط تحت','تحت يمين الشاشة',I.menu],['اختر «اضافة صفحة الى»','او «Add page to»',I.plus],['اختر «الشاشة الرئيسية»','ثم «اضافة»',I.phoneHome]]
 :[['اضغط الثلاث نقاط فوق','في كروم، فوق الشاشة',I.dots],['اختر «اضافة الى الشاشة الرئيسية»','او «تثبيت التطبيق»',I.phoneHome],['اضغط «تثبيت» او «اضافة»','وتطلع الايقونة في شاشة جوالك',I.install]];
$('homeSteps').innerHTML=HOW.map(h=>'<li><span class="st">'+h[0]+'<small>'+h[1]+'</small></span><span class="ic">'+h[2]+'</span></li>').join('');
let ask=null;
const homeBox=()=>show('homeBox',!standalone&&!store.get('homeDone'));
addEventListener('beforeinstallprompt',e=>{e.preventDefault();ask=e;$('homeGo').textContent='حطها في جوالي'});
addEventListener('appinstalled',()=>{store.set('homeDone','1');homeBox()});
$('homeGo').addEventListener('click',async()=>{if(ask){const a=ask;ask=null;a.prompt();try{if((await a.userChoice).outcome==='accepted'){store.set('homeDone','1');homeBox();return}}catch(e){}}
  show('homeSteps',true);$('homeGo').hidden=true;$('homeDone').hidden=false});
$('homeDone').addEventListener('click',()=>{store.set('homeDone','1');homeBox()});
$('homeX').addEventListener('click',()=>show('homeBox',false));
homeBox();
// ---- where I am now
$('here').addEventListener('click',()=>{if(!navigator.geolocation){toast('الجوال ما يسمح بالموقع هنا');return}
  const b=$('here');b.disabled=true;toast('نحدد موقعك...');
  navigator.geolocation.getCurrentPosition(p=>{b.disabled=false;sendPlace('geo:'+p.coords.latitude.toFixed(6)+','+p.coords.longitude.toFixed(6),called())},
    ()=>{b.disabled=false;toast('ما قدرنا نحدد موقعك. اسمح للموقع من اعدادات الجوال')},{enableHighAccuracy:true,timeout:15000})});

// ---- shared straight from Google Maps or YouTube (Android)
const shared=[params.get('title'),params.get('text'),params.get('url')].filter(Boolean).join('\n');
if(shared){const u=link(shared);
  if(isTube(u))tube(u);
  else{const first=(params.get('title')||(params.get('text')||'').split('\n')[0]||'').replace(/https?:\/\/\S+/g,'').trim();sendPlace(shared,first)}}
if(/^[0-3]$/.test(siri||''))cmd({k:'go',w:'mine',i:+siri}).then(r=>{if(r===''){toast('بدا المسار في السيارة');paint()}});
paint();loop();
}
}
