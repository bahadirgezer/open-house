// What the page of rooms does under a finger (pages/rooms.ts): which room is in view and has the question, a touch on a side or its wall, a photo made
// large, Undo, and what can be put right about a room. It draws with the very kit the server draws with (map/rooms-kit.ts), and sends each touch
// through the site's own queue (lib/html.ts LIVE, its door): that keeps it while there is no net, over a page that is left, and in order.
//
// `site` is the home as the server last told it; D is that with every touch that still waits laid over it, and all that is on the screen is made of D
// and V. So a touch shows at once, a page that is opened again shows it too, and an answer never has to put anything back by hand.

import { named } from '../lib/named.ts';
import { BESIDE, FLAT } from '../lib/rooms-style.ts';
import { lean } from './place-client.ts';
import { roomsKit } from './rooms-kit.ts';

const REST = 1500;      // ms after a take-back in which a slow second tap on Undo is not another one
const STAY = 80;        // px one scrolls before a room that was touched gives its question to another
const NEAR = 26;        // px from a wall that are still a touch on it
const AWAY = 60_000;    // ms after which a page that comes back to the front asks how its home stands

const CLIENT = String.raw`
var doc=document,box=doc.querySelector('[data-rooms]'),told=box&&doc.getElementById('rooms-is');if(!box||!told)return;
var is=JSON.parse(told.textContent),site=is.data,D=site,ID=site.id;
var V={here:is.here,cur:is.cur,opened:null,adding:false,all:false,naming:null,note:null,state:null,fail:false,told:'',pick:null,id:''};
var $=function(q,r){return (r||doc).querySelector(q)},all=function(q,r){return Array.prototype.slice.call((r||doc).querySelectorAll(q))},el=function(id){return doc.getElementById(id)};
var topEl=$('.rm-top',box),bar=$('.rm-bar',box),note=$('.rm-say',box),jump=$('.jump',box),side=$('.side',box),mp=$('.mp',box),dock=$('.dock',box),list=$('.ls',box);
var media=function(q){return matchMedia(q).matches},wide=function(){return media('${BESIDE}')},low=function(){return innerHeight<=520&&innerWidth>=640},flat=function(){return media('${FLAT}')},calm=function(){return media('(prefers-reduced-motion:reduce)')?'auto':'smooth'};
var say=function(w){if(w)doc.dispatchEvent(new CustomEvent('say',{detail:w}))},store=function(k,v){try{if(v===undefined)return sessionStorage.getItem(k);sessionStorage.setItem(k,v)}catch(e){}return null};
var born=Date.now(),heard=born,pad=0,sent={},mine={},past={},picks=[],unsent='',writes=null,newer=null,pin=null,aim=0,big=null,vw=null,base='air',lines=[],was='',dk=0,lost={},came={},shape={};

/* what stands after the rooms, and holds no question */
var APART=/^(others|newer|floor)$/;
var FILE=doc.currentScript&&doc.currentScript.src,turned=0,given=0,asked=null,begun='',about='',rests=0,last=null,way='mouse',down=0,rest=0,slid=0,broken={},asking=0,wait0=3000;

/* What stands on the page is made like what is to stand there, node by node: what did not change stays, a picture is not loaded twice, and a finger
   or the keyboard keeps the button it is on. Children are paired by their id, else in order. */
function same(o,n){
  if(o.nodeType!==1){if(o.data!==n.data)o.data=n.data;return}
  Array.prototype.slice.call(o.attributes).forEach(function(a){if(!n.hasAttribute(a.name)&&a.name!=='tabindex')o.removeAttribute(a.name)});
  Array.prototype.slice.call(n.attributes).forEach(function(a){if(o.getAttribute(a.name)!==a.value)o.setAttribute(a.name,a.value)});
  kids(o,n);
}
function kids(o,n){
  var old=Array.prototype.slice.call(o.childNodes),pairs=Array.prototype.slice.call(n.childNodes).map(function(k){
    for(var i=0;i<old.length;i++)if(old[i].nodeName===k.nodeName&&(old[i].id||'')===(k.id||''))return [old.splice(i,1)[0],k];
    return [null,k]});
  old.forEach(function(x){o.removeChild(x)});
  var at=o.firstChild;
  pairs.forEach(function(p){if(p[0])same(p[0],p[1]);var x=p[0]||p[1];if(x===at)at=at.nextSibling;else o.insertBefore(x,at)});
}
/* A name that is being written goes along when its room is drawn in another place, and never into the field of another room. writes: whose it is. */
function put(at,text){
  var t=doc.createElement('template'),q=el('nm'),on=!!q&&doc.activeElement===q,n;t.innerHTML=text;kids(at,t.content);n=el('nm');if(!n)return;
  if(writes!==V.naming)n.value=n.getAttribute('value');else if(q&&n!==q){n.value=q.value;if(on)n.focus({preventScroll:true})}writes=V.naming;
}

/* the touches that wait, laid over what the site said. past: the home as it stood before a touch the site has, by the number of the touch: so it will stand once its Undo is there. */
function readOf(body){return K.read(function(n){var v=body.get(n);return typeof v==='string'?v:null})}
function lay(){
  var d=site;door.wait().forEach(function(x){var t=readOf(x.body),was;if(typeof t==='string'||x.back||t.seen.of!==site.of)return;was=t.touch.do==='undo'?past[t.touch.undo]:null;d=was?Object.assign({},was,{at:site.at}):K.marked(d,t.touch)});return d;
}
/* What Undo takes back first: the last touch that waits and was not taken back. */
function newest(){return door.wait().filter(function(x){return !x.back&&x.body.get('do')!=='undo'}).pop()}
/* Nothing to take back for now: another Undo is under way, and what is the last then has no number yet; or the last touch is of rooms this page does not have. */
function undoing(){var x=newest();return x?x.body.get('of')!==site.of:door.wait().length>0}
/* What does not get through is said at the top too, for a receipt goes with the next scroll. */
function stuck(){
  var w=door.wait().map(function(x){return x.how}),top=function(act){return '<p>Not all of this is saved yet. '+act+'</p>'};
  return w.indexOf('login')>=0?top('<a class="link" data-login href="/login/?next='+encodeURIComponent(V.here)+'">Log in again</a>'):w.indexOf('net')>=0||w.indexOf('late')>=0?top('<button type="button" class="link" data-retry>Try again</button>'):'';
}

/* The photo one looks at stays where it is on the screen, whatever the words over it come to. */
function under(){var t=topEl.getBoundingClientRect().bottom;return wide()||flat()?over():dock.childElementCount?t-(K.sorted(D)?jump.offsetHeight:0)+dock.offsetHeight:t}
/* What one looks at, and should it go the next: the floor while one sets it, the line of a room that no photo shows while that is asked, a photo of the
   room that is asked, else the first there is under the question. */
function held(){
  if(big!==null)return null;var t=under(),s=el(V.cur),there=function(x){var b=x&&x.getBoundingClientRect();return !!b&&b.bottom>t&&b.top<innerHeight},its=all('.shot[id]',list).filter(there);
  return [V.note&&V.note.id==='floor'&&el('floor'),s&&s.classList.contains('np')&&s,its.filter(function(x){return s&&s.contains(x)})[0],its[0]].filter(there).map(function(x){return {id:x.id,y:x.getBoundingClientRect().top}});
}
/* The question lies over the top of the list: where its room is the first one, the list begins that much lower, until one is past it. */
function lower(n){pad=Math.max(0,Math.round(n));box.style.setProperty('--pad',pad+'px')}
/* At rest only what was really scrolled counts, for the list may end there; still on its way, the place one is led to moves with the list. */
function keep(all){
  var h=(all||[]).filter(function(q){return el(q.id)})[0],f=h&&el(h.id),d=f?Math.round(f.getBoundingClientRect().top-h.y):0;if(!d)return;
  var y=scrollY,on=pin!==null&&Date.now()<aim&&Math.abs(y-pin)>2;scrollBy({top:d,behavior:'auto'});if(!on)d=scrollY-y;
  if(pin!==null)pin=Math.max(0,pin+d);if(V.note)V.note.y=Math.max(0,V.note.y+d);if(on)scrollTo({top:pin,behavior:calm()});
}
/* So long as it lies there and no longer. What one looks at stays where it is, but at the very top: there the list goes down for it, and up again after.
   In a home without a building only what was done is said there, of whichever room, and of any length. */
function fitted(){
  var f=$('.sec[id]:not(#unseen),.np',list),asks=!wide()&&!flat()&&K.sorted(D)&&dock.childElementCount>0,none=!D.sides.length,n=!asks?0:pad&&!none?pad:none||K.unpictured(D)||f&&f.id===V.cur?Math.max(0,Math.max(dk,dock.offsetHeight)-jump.offsetHeight):0;
  if(big!==null||n===pad)return;var y=scrollY<2?0:Math.max(0,scrollY+n-pad),by=y-scrollY;lower(n);scrollTo({top:y,behavior:'auto'});if(pin!==null)pin+=by;if(V.note)V.note.y+=by;
}

/* drawing */
function draw(){
  var was=held();spot();D=lay();if(V.naming&&!K.room(D,V.naming))V.naming=null;picks=picks.filter(function(p){p.pick=K.meant(p.t,site,Object.assign({},site,{room:p.room}),p.not,p.seen);return p.pick});if(V.cur&&!K.room(D,V.cur)&&!APART.test(V.cur))V.cur=(K.opens(D)||{}).id||null;
  var c=K.shape(D);['loose','bare'].forEach(function(k){box.classList.toggle(k,c.split(' ').indexOf(k)>0)});
  put(note,K.stays(D)+(gone()?'<p>The portal has taken its photos away.</p>':'')+(newer?'<p>Its photos are sorted by room now. <button type="button" class="link" data-show>Show the rooms.</button></p>':'')+unsent);
  put(list,K.sections(D,V));graves();sizes();docked();keep(was);fitted();
}
function docked(scrolled){
  var was=flat()&&big===null&&!near()?held():null;
  spot();
  /* In one list the name is written where the question stands, and goes with it. */
  if(V.naming&&V.naming!==V.cur&&!K.sorted(D))named();
  /* Which room a touch meant is asked until it is said, but for a question somebody opened, or a name being written. */
  V.pick=!V.opened&&!V.naming&&picks[0]?picks[0].pick:null;
  put(jump,K.pills(D,V));
  /* Whoever is on a button by the keyboard is not left on it when it has become another one. */
  var on=doc.activeElement,had=dock.contains(on)&&on!==dock?kind(on)+about:'',now,high=choices();about=of();put(dock,K.dock(D,V));on=doc.activeElement;
  if(had&&!(dock.contains(on)&&kind(on)+about===had)&&dock.firstChild)dock.focus({preventScroll:true});
  now=about+all('a,button,select',dock).map(kind).filter(function(n){return !/^(retry|login)/.test(n)}).join();if(asked!==null&&now!==asked)turned=performance.now();
  /* The same question, moved by a line that came above it with the site's answer: a finger on its way means what stood there, and for 0.3 s nothing here counts. */
  else if(high!==null&&Math.abs(choices()-high)>4)turned=Math.max(turned,performance.now()-400);asked=now;
  /* Another question, and whatever is said, is read from its start. */
  now+=V.note?V.note.what:'';if(now!==begun){if(!flat())holds().scrollTop=0;else if(begun&&!scrolled)bring()}begun=now;ends();map();pads();if(was)keep(was);
}
function choices(){var q=$('.pick',dock);return q?q.getBoundingClientRect().top:null}
/* In a low window nothing stays: the question is a part of the page like any other. Whoever is at it, or asks for it, has it brought into sight when it
   asks or says something else, with the map where there is room for both; whoever is at the photos is left there. */
function near(){return topEl.getBoundingClientRect().bottom>40}
function bring(asked){
  if(!flat()||!dock.childElementCount||!asked&&(big!==null||!near()))return;var b=dock.getBoundingClientRect(),m=mp.getBoundingClientRect();
  if(big!==null)vw.scrollTop+=b.top;else roll(scrollY+(m.height&&innerHeight-b.top+m.top>=120?m.top:b.top),'smooth');
}
/* What the question scrolls in, where it is longer than its room: itself, the foot of a large photo, or the column of a phone on its side. */
function holds(){return dock.closest('.vw-d')||(low()?side:dock)}
/* What one sees of it: Undo stands in the receipt, and in the bar whenever that one is not whole in sight; what goes on below has a soft edge. After a
   take-back the bar has none until the site has answered, and a while longer: a slow second tap is not another take-back. */
function ends(){
  var h=holds(),b=h.getBoundingClientRect(),u=$('[data-undo]',dock),a=u&&u.getBoundingClientRect(),there=!!a&&a.top>=Math.max(b.top,0)-1&&a.bottom<=Math.min(b.bottom,innerHeight)+1;
  put($('.rm-u',box),undoing()||performance.now()<rests?'':K.undo(D,there?V:Object.assign({},V,{note:null})));
  [dock,vw&&$('.vw-d',vw)].forEach(function(q){if(q)q.classList.toggle('cut',q===h&&h.scrollHeight-h.clientHeight-h.scrollTop>6)});
}
/* For the keyboard, and for whoever has the page read out. hand: the last thing one used was a finger or a mouse: then no ring comes up by itself, and no
   menu is gone to, for on a phone it would open. */
var hand=true,where=null;
function by(h){hand=h;box.classList.toggle('hand',h)}
function to(x){if(x)x.focus({preventScroll:true});return !!x}
function title(id){var s=el(id),h=s&&$('h2,h3',s);if(h)h.tabIndex=-1;return h}
function nowhere(){var a=doc.activeElement;return !a||a===doc.body||a.disabled||!a.getClientRects().length}
/* What one was on may be gone once a touch has been drawn, or be switched off. It is looked at when all of it is drawn: one goes on at the room one was in;
   or, where that is gone or it was none, at the question, and on none of its choices: a second Enter would be an answer; or, where nothing is asked, at the
   room that is in view. where: of the first drawing. */
function spot(){
  var a=doc.activeElement;if(where||nowhere()||!box.contains(a))return;var s=a.closest('.ls .sec[id]:not(#unseen),.np');where={at:s?s.id:'',name:!!a.closest('[data-jump]')};
  Promise.resolve().then(function(){var q=where;where=null;if(!nowhere())return;
    var room=function(id){return !!id&&to(!hand&&$('[data-menu="'+id+'"]',list)||title(id))};
    room(q.at)||dock.firstChild&&to(dock)||room(V.cur)||to(jump.firstChild)});
}
/* One arrives at a room by its name in the list, from its name in the bar and from another page; in one list, in its question. */
function arrive(id){if(big===null&&!V.naming&&(where?where.name:nowhere()))to(K.sorted(D)?title(id):dock.firstChild&&dock)}
/* What the keyboard comes to in the list is brought in under what is stuck; under the tallest question too, for the next one may open once the list has moved. It is
   the room of the list's own controls and not of the page: what is stuck itself needs none, and the page would scroll at every name one passes. */
function pads(){
  var a=wide()?bar:topEl,h=over()-a.getBoundingClientRect().top,q=wide()||big!==null?0:Math.max(D.sides.length?dk:0,dock.offsetHeight);
  box.style.setProperty('--over',(getComputedStyle(a).position==='sticky'?Math.round(q?h+q-(K.sorted(D)?jump.offsetHeight:0):h):0)+'px');
}
/* What stands over the photos, and the tallest question of this home: the photos begin under it, and the walls are drawn under it, whichever room is asked. */
function sizes(){
  var h=0,s=note.offsetHeight,b=bar.offsetHeight,j=jump.offsetHeight||51;
  if(D.sides.length){
    var p=doc.createElement('div');p.className='dock';p.style.cssText='visibility:hidden;position:absolute;inset:0 0 auto;min-height:0;max-height:none';side.append(p);var bare=K.unasked(D);
    K.shown(bare).forEach(function(r){if(!r.asked)return;p.innerHTML=K.dock(bare,Object.assign({},V,{cur:r.id,opened:r.id,adding:false,all:false,naming:null,note:null,state:null,told:'',pick:null}));h=Math.max(h,p.offsetHeight)});p.remove();
    h=Math.min(h,Math.round(innerHeight*(wide()?.7:.45)));
  }
  dk=h;box.style.setProperty('--dk',h+'px');box.style.setProperty('--say',s+'px');box.style.setProperty('--top',(b+s+(low()?0:j))+'px');fit();pads();
}
var pen=doc.createElement('canvas').getContext('2d');
function size(t){var b=media('(min-width:960px)');pen.font='600 '+(b?14:13)+'px system-ui, -apple-system, "Segoe UI", sans-serif';return [Math.ceil(pen.measureText(t).width)+(b?25:21),b?34:28]}
function map(){
  if(!D.sides.length)return;var W=mp.clientWidth,H=mp.clientHeight;if(W<40||H<40)return;
  if(!mp.firstChild)mp.innerHTML='<div></div><div></div><div></div>';
  var small=W<440||H<420,c=K.chart(D,V,{w:W,h:H,lid:wide()&&!low()?dk:0,small:small,air:base==='air',size:size});lines=c.walls;
  if(mp.className!==c.cls)mp.className=c.cls;if(c.under!==was)mp.children[0].innerHTML=was=c.under;
  put(mp.children[1],c.over);put(mp.children[2],D.ground?K.bases(base==='air',small):'');
}

/* which room has the question */
function over(){return wide()?(low()?bar:jump).getBoundingClientRect().bottom:Math.max(flat()?0:-1e6,topEl.getBoundingClientRect().bottom)}
var had=null;
function set(id){
  if(id===V.cur)return;if(K.room(D,V.cur))had=V.cur;V.cur=id;V.told='';
  if(V.opened!==id){V.opened=null;V.adding=false}V.all=false;if(V.note&&V.note.id!==id)V.note=null;
  store('rooms:'+ID,JSON.stringify({of:site.of,cur:id}));
}
function mark(way){var on=$('[aria-current]',jump);if(on&&jump.scrollWidth>jump.clientWidth)jump.scrollTo({left:on.offsetLeft-60,behavior:way})}
function shows(id){var s=el(id),b=s&&s.getBoundingClientRect();return !!b&&b.bottom>over()&&b.top<innerHeight}
/* What holds the middle of the list: a room with photos, or what stands after the rooms; and the last one that is passed. */
function middling(d){
  var t=wide()||flat()?over():over()+Math.max(0,dk-jump.offsetHeight),ids=K.shown(d).filter(function(r){return r.photos.length}).map(function(r){return r.id}),m={mid:t+(innerHeight-t)/2*Math.min(1,scrollY/400)+1,now:null,past:ids[0]||null};
  ids.concat(K.unpictured(d)?[]:['others','newer','floor']).forEach(function(id){var s=el(id),q=s&&($('.shots',s)||s);if(q&&q.getBoundingClientRect().top<=m.mid){m.past=id;if(s.getBoundingClientRect().bottom>m.mid)m.now=id}});
  return m;
}
/* By scrolling a room comes to the question once its photos hold the middle of the list; the middle moves down there over the first of the scroll, so
   that none at the top is passed over. One that was touched keeps it until one has scrolled on. Past them all it is the last one's, however fast one
   came there; and where the floor would slide under that question it goes. Where no room has a photo it comes back, with its rooms, to the one that
   had it. A list that is not sorted changes nothing. */
function current(){
  if(flat())ends();if(!K.sorted(D)||big!==null||Date.now()<aim||V.naming||V.pick||flat()&&dock.childElementCount&&near())return;
  if(V.note&&V.note.id!=='floor'&&Math.abs(scrollY-V.note.y)>${STAY}){V.note=null;V.told='';docked(true)}
  if(pin!==null&&Math.abs(scrollY-pin)<=${STAY})return;
  var m=middling(D),now=m.now,end=el('floor'),rows=el('unseen');
  if(!now&&(pin===null||!shows(V.cur)))now=m.past;
  if(rows&&K.unpictured(D)&&!K.room(D,V.cur)&&rows.getBoundingClientRect().bottom>m.mid)now=(K.room(D,had)||K.opens(D)||{}).id;
  if(end&&!wide()&&dock.childElementCount&&end.getBoundingClientRect().top<under())now='floor';
  if(now&&now!==V.cur){pin=null;set(now);docked(true);mark(calm())}
}
/* To a room: its photos right under the question, or its name where it says itself in which photo to look, and right under the bar where nothing is
   asked. In one list nothing moves but the question. */
function go(id,way){
  var one=!K.sorted(D),room=K.room(D,id);if(room||!one)set(id);docked();mark(way||'auto');
  if(one&&room){pin=stand();if(V.note)V.note.y=pin;arrive(id);return}
  var s=el(id);if(!s)return;arrive(id);var beside=wide(),asks=!beside&&!flat()&&dock.childElementCount>0,on=asks&&!(room&&room.where)&&$('.shots',s)||s,b=under();
  /* What sticks is where it will be once one has scrolled: under the bar, and not lower for what stood over the page. */
  if(flat())b=0;else if(!beside)b-=topEl.getBoundingClientRect().top;else b-=bar.getBoundingClientRect().top;
  roll(scrollY+on.getBoundingClientRect().top-b-(asks?10:0),way);
}
/* Where the list is, or where it is on its way to: an answer may come before it is there, and what it says goes only once one scrolls on. */
function stand(){return Date.now()<aim&&pin!==null?pin:scrollY}
function roll(to,way){
  var y=Math.round(to);if(y<0&&!wide()&&dock.childElementCount)lower(pad-y);y=Math.max(0,y);var m=way&&Math.abs(y-scrollY)<innerHeight*1.5?calm():'auto';
  /* Whoever scrolls on before it is there is looked at once it would be. */
  var by=m==='auto'?60:700;pin=y;if(V.note)V.note.y=y;aim=Date.now()+by;scrollTo({top:y,behavior:m});setTimeout(current,by+20);
}
/* A photo, or the line of a room that has none, into sight: right under the question, and not at all where it stands whole under it. */
function sight(s,way){
  var b=s.getBoundingClientRect(),t=under()+10,y=scrollY+b.top-(flat()?10:t);if(b.top>=t-10&&b.bottom<=innerHeight){pin=scrollY;if(V.note)V.note.y=scrollY;return}
  roll(y>0?Math.max(0,y-Math.max(0,(innerHeight-t-b.height)/2)):y,way);
}
/* To a room that a touch was about: the list stays where a photo of it is whole in sight. */
function lead(id){
  var r=K.room(D,id),s=el(id),t=under();mark('auto');if(!s||!K.sorted(D))return go(id);
  if(r&&!r.photos.length)return sight(s,'smooth');
  if(all('.shot',s).some(function(x){var b=x.getBoundingClientRect();return b.top>=t-2&&b.bottom<=innerHeight})){pin=scrollY;if(V.note)V.note.y=scrollY}else go(id,'smooth');
}
/* What a touch was about may be gone, or be no matter of the room that is asked: then the question stays with that room, else it goes to what is in view. */
function stays(q,d){
  if(q.stay){var m=K.room(d,V.cur)||APART.test(V.cur)&&el(V.cur)?null:K.sorted(d)?middling(d):{};q.to=m?m.now||m.past||q.to||(K.opens(d)||{}).id||null:V.cur}
  if(q.note&&(q.stay||!q.note.id))q.note.id=q.to||'';
}

/* a touch: marked at once, sent, and said once the site has it. land: the room one was led to by it, whose words are not whole before the answer. */
var land=null;
function send(t){var h=$('h1 small',box),tap=door.send(V.here,K.fields(D,t),h?h.textContent:'');sent[tap]=Date.now();store('sun:'+ID,String(Date.now()));return tap}
/* A name that was written and not saved yet goes before whatever is touched next, or when one leaves, as if Save were tapped. */
function typed(){var q=V.naming&&el('nm'),r=q&&K.room(D,V.naming),name=q?q.value.replace(/\s+/g,' ').trim():'';return r&&name&&name!==r.name?{do:'name',room:r.id,name:name}:null}
function named(){var t=typed();V.naming=null;if(t){mine[send(t)]=t;D=lay()}}
/* The home as the site has it now. A name that is being written of a room that is not there any more goes first: the site finds whose it is, or says why not. */
function take(d){if(d.of!==site.of||V.naming&&!K.room(d,V.naming))named();site=d;newer=null;D=lay()}
function give(t){
  if(t.do!=='name')named();turned=given=performance.now();rests=0;
  var from=D,to=K.did(t,from,K.marked(from,t),t.do==='move'?null:t.do==='join'?t.into:t.do==='add'?t.id:t.room||null),n=to.note;
  stays(to,K.marked(from,t));
  V.opened=null;V.adding=false;V.all=false;V.told='';V.naming=null;
  if(n){n.then=t.do==='out'?n.then:'';n.undo=n.id!=='floor';n.y=stand()}V.note=n;
  var tap=send(t);mine[tap]=t;if(n)n.tap=tap;
  var at=to.to;if(n&&at&&at!==V.cur&&(big===null||K.sorted(D)))V.cur=at;
  draw();if(at&&big===null&&(t.do==='join'||t.do==='out')&&!to.stay&&!(flat()&&near())){go(at);land=at}else if(at&&big!==null){look(big);bring(true)}else{pin=stand();if(t.do==='add')lead(at)}
}
function sides(key){
  var r=K.room(D,V.cur);if(!r||!K.open(D,V,r)||V.adding&&r.sides.indexOf(key)>=0)return;
  var to=V.adding?K.round(D).map(function(s){return s.key}).filter(function(k){return k===key||r.sides.indexOf(k)>=0}):[key];
  if(r.by==='hand'&&r.sides.join()===to.join()){V.opened=null;V.adding=false;V.told='';docked();return}
  give({do:'sides',room:r.id,sides:to});
}
/* A wall or its name: an answer while that room's question is on the screen, and else that question. One that is built against writes nothing. */
function wall(key,free){
  var r=K.room(D,V.cur);if(!r||!r.asked||!r.can.length)return;
  if(!free){if(!K.open(D,V,r))V.opened=r.id;V.told='On the '+K.lower(K.floorName(r.level))+' floor this side is built against.';docked();say(V.told);return}
  if(K.open(D,V,r))return sides(key);
  var p=seen(r.id);V.opened=r.id;V.adding=false;V.note=null;V.told='';docked();clear(p,2);
}
/* Where the question comes over the photos, by more than so many px, the one of its room that is most in view begins right under it. */
function seen(id){
  var s=el(id),t=under(),best=0,p=null;if(!s||wide()||flat()||!K.sorted(D)||big!==null)return null;
  all('.shot[id]',s).forEach(function(x){var b=x.getBoundingClientRect(),n=Math.min(innerHeight,b.bottom)-Math.max(t,b.top);if(n>best){best=n;p={id:x.id,free:b.top>=t-2}}});return p;
}
function clear(q,by){var p=q&&dock.childElementCount&&el(q.id),b=p&&p.getBoundingClientRect();if(b&&b.top<under()-by)roll(scrollY+b.top-under()-10,'smooth')}
function ask(id,add){V.note=null;V.told='';V.all=false;if(V.cur!==id){if(flat())set(id);else go(id,'smooth')}V.opened=id;V.adding=!!add;docked();if(flat())bring(true);else if(!add)go(id,'smooth');dock.focus({preventScroll:true})}
/* The last thing that was said is taken back. What never left the phone is forgotten. Else its Undo goes behind it: what will stand is shown at once, with
   its question, and that it is taken back is said when it is. was: the page as it stood with it. */
function undo(){
  var x=newest(),from,tap='',q,since=x&&sent[x.tap];if(undoing()||!x&&!site.last)return;
  from=D=lay();var took=(V.note&&V.note.took||[]).concat((from.last||{words:'the last change'}).words);V.told='';V.note=null;rests=performance.now()+${REST};setTimeout(ends,${REST}+20);
  if(!x)tap=send({do:'undo',undo:site.at});else if(door.drop(x.tap))delete mine[x.tap];else tap=door.wait().filter(function(w){return w.tap===x.tap})[0].back;
  D=lay();q=K.did({do:'undo',undo:0},from,Object.assign({},D,{at:-1}),null);
  if(tap){
    mine[tap]={do:'undo',undo:0,was:from};sent[tap]=since||Date.now();
    q.said='';q.note={id:q.note?q.note.id:V.cur,what:'Undo: '+took[took.length-1]+'.',more:'',then:'',side:!!q.note&&q.note.side,undo:false,tap:tap};
  }
  show(row(q,took));if(tap)waiting();
}
function row(q,took){q=K.inARow(q,took);if(q.note)q.note.took=took;return q}
/* What a touch did, once it is known: said where the question stands, on the room it was of. */
function show(q){
  /* again: it was shown when it was touched, and whoever has scrolled since is not led there twice. */
  var still=!q.again||pin!==null&&(Date.now()<aim||Math.abs(scrollY-pin)<=2);
  stays(q,D);V.opened=null;V.adding=false;if(q.note)q.note.y=stand();V.note=q.note;
  var at=q.to,here=at===V.cur||!at;if(!here){V.cur=at;store('rooms:'+ID,JSON.stringify({of:site.of,cur:at}))}
  var led=at&&at===land&&pin!==null&&Math.abs(scrollY-pin)<2;land=null;
  var was=seen(V.cur);draw();if(flat()&&big===null&&near())return say(q.said);var ph=q.photo&&still&&el('ph'+q.photo);if(big!==null)look(big);else if(led)go(at);else if(ph)sight(ph,'smooth');else if(!here&&!q.stay)lead(at);else if(was&&was.free)clear(was,40);say(q.said);
}
/* x.back: this touch was taken back and nothing of it was kept, so that its Undo has nothing to do and this is the answer to both. */
function answered(x){
  heard=Date.now();var tap=x.back||x.tap,t=mine[tap],q=readOf(x.body),on=!!V.note&&V.note.tap===tap,from=site;[x.tap,tap].forEach(function(k){delete mine[k];delete sent[k]});
  if(!t){if(typeof q==='string')return draw();t=x.back?{do:'undo',undo:0}:q.touch}
  if(x.why!==undefined&&!x.back){failed('Not saved: '+String(x.why||'the site did not take it').replace(/\.$/,'')+'.',t.room||V.cur,t,q.seen);if(t.do==='undo'){heard=0;askAgain()}return}
  var now=x.why===undefined?x.data:site;if(!now||!now.rooms)return draw();
  if(now.id!==ID){location.replace(V.here.replace('/p/'+encodeURIComponent(ID)+'/','/p/'+encodeURIComponent(now.id)+'/')+(V.here.indexOf('?')<0?'?':'&')+'room='+encodeURIComponent(now.room||(K.heir(from,now,V.cur)||{}).id||'')+'&of='+encodeURIComponent(now.of));return}
  var anew=now.of!==from.of;take(now);
  if(x.status===409&&!x.back)return kept(t,from,now,q.seen);
  /* An Undo of an earlier page: what it was of is not known here, and what stands is on the page. */
  if(now.kept&&!anew)past[now.kept]=t.do==='undo'?past[(past[(q.touch||{}).undo]||from).at]:from;
  var id=now.room===undefined?t.room||null:now.room,r=t.do==='undo'&&!t.was?{note:null,to:null,said:'Taken back.'}:K.did(t,t.was||from,x.back?Object.assign({},now,{at:-1}):now,id);
  if(on||anew){if(on&&V.note.took)r=row(r,V.note.took);r.again=t.do==='undo'&&!anew;if(anew){r.stay=false;if(!r.to)r.to=(K.heir(from,now,V.cur)||K.opens(now)||{}).id||null}show(r);if(anew&&big!==null)again()}
  else{draw();if(big!==null)look(big);if(!V.note)say(r.said)}
}
/* Not kept: said, with the question of its side open again. Whoever looks at something else by then reads it over that, which stays as it is. Of several in
   a row, as after a while without a net, each is named: a room that is gone as the touch called it (seen). led: the question was opened by this and by
   nobody's hand. */
function failed(words,id,t,seen){
  D=lay();var r=K.room(D,id),ph=t.do==='move'?D.photos.filter(function(p){return K.key(p)===t.photo})[0]:null,last=V.note&&V.note.no?V.note:{no:[]};if(!K.room(D,V.cur)&&!(APART.test(V.cur)&&el(V.cur)))V.cur=r?id:(K.opens(D)||{}).id||null;
  var here=!!r&&id===V.cur,led=!!last.led,its=t.do==='move'?ph?'Photo '+ph.n:'A photo':!('room' in t)?'':r?K.brief(D,r):(seen&&seen.was||{}).name||'';
  var no=last.no.concat([its?K.lower(its):{floor:'the floor',add:'a new room',undo:'the Undo'}[t.do]||'one more']);
  if(no.length>1){words=no.length+' answers were not saved: '+K.list(no.filter(function(q,i){return no.indexOf(q)===i}))+'. This is how they stand now.';if(led){V.opened=null;led=false}}
  else if(here&&/^(sides|end|undo)$/.test(t.do)){V.opened=id;V.adding=false;led=true}
  else if(!here&&its&&/^Not /.test(words))words=its+', '+K.lower(words);
  turned=performance.now();V.note={id:V.cur,what:words,more:'',then:'',side:false,undo:false,y:stand(),no:no,led:led};draw();if(big!==null)look(big);say(words);
}
/* What is still to be asked outlives the page, as what is still to be sent does. */
function turns(){store('asks:'+ID,JSON.stringify(picks.map(function(p){return {t:p.t,seen:p.seen,not:p.not,room:p.room}})))}
/* Not kept, and why. Where the home has other rooms now and nobody can tell which was meant, that is asked, of one touch after the other. */
function kept(t,from,now,seen){
  var not=now.not||'Not kept.',anew=now.of!==from.of,gone=now.gone===undefined?!now.room:now.gone;
  if(anew){V.cur=(K.heir(from,now,V.cur)||K.opens(now)||{}).id||null;V.opened=null;if(big!==null)again()}
  if(!gone||!K.meant(t,from,now,not,seen))return failed(not,now.room||(t.do==='undo'?V.cur:null),t,seen);
  picks.push({t:t,seen:seen,not:not,room:now.room||null});turns();if(anew)V.note=null;
  draw();if(anew){if(K.sorted(D))scrollTo(0,0);pin=0}if(V.pick&&picks.length<2)say(not+' '+V.pick.ask);
}
/* The queue has moved: what waits, and how it is doing. */
function waiting(){
  var w=door.wait(),x=V.note&&V.note.tap&&w.filter(function(q){return q.tap===V.note.tap||q.back===V.note.tap})[0],how=x?x.how:'',slow=x&&Date.now()-(sent[V.note.tap]||0)>=1000,s=stuck();
  V.state=how==='net'?{words:'Not saved yet: no connection. It goes by itself when there is one.',act:'again'}:how==='late'?{words:'Not saved yet: the site had an error.',act:'again'}
    :how==='login'?{words:'Not saved yet: sign in again.',act:'login'}:slow?{words:'Saving…',act:''}:null;
  if(s!==unsent){unsent=s;V.fail=s!=='';draw()}else docked();
  /* What stands on the screen of it is what is read out. */
  var out=V.state&&V.state.act?V.state.words:s?'Not all of this is saved yet.':'';if(out&&out!==waiting.out)say(out);waiting.out=out;
}
/* The home as it stands, asked again when the page comes back to the front. Another reading of it is offered in one line and changes nothing by itself. */
function askAgain(){
  if(doc.visibilityState!=='visible'||Date.now()-heard<${AWAY}||door.wait().length)return;var n=heard=Date.now();
  fetch(V.here,{headers:{'x-live':'1'},credentials:'same-origin',cache:'no-store'}).then(function(r){return r.ok&&(r.headers.get('content-type')||'').indexOf('application/json')===0?r.json():null}).then(function(d){
    /* What was said meanwhile, and its answer, is later than this. */
    if(!d||!d.rooms||d.id!==ID||n!==heard||door.wait().length)return;if(d.of!==site.of&&d.read==='yes'){newer=d;draw()}else if(d.at!==site.at||d.read!==site.read||d.of!==site.of){take(d);draw();if(big!==null)look(big)}},function(){});
}

/* a photo, large: a step in the history, so that the phone's own Back leads to the list */
function larger(n,back){
  if(!K.photo(D,n))return;if(!vw){
    /* The way back leads to the photo that is in view then, and not, as the browser would have it, to where one was. */
    try{history.scrollRestoration='manual'}catch(e){}
    if(!back)history.pushState(Object.assign({},history.state,{big:n}),'');
    vw=doc.createElement('div');vw.className='vw';vw.setAttribute('role','dialog');vw.setAttribute('aria-label','Photos');vw.innerHTML=K.large(D);box.append(vw);$('.vw-d',vw).addEventListener('scroll',ends,{passive:true});place();
    var s=$('.film',vw),wait=0;
    s.addEventListener('scroll',function(){if(wait)return;wait=1;requestAnimationFrame(function(){wait=0;if(!vw||big===null)return;var c=s.scrollLeft+s.clientWidth/2,p=all('.pg',s).filter(function(q){return q.offsetLeft+q.offsetWidth+4>=c})[0],m=p&&Number(p.dataset.n);if(m&&m!==big)look(m)})},{passive:true});
    s.addEventListener('pointerdown',function(e){if(e.pointerType!=='mouse'||e.button)return;var x=e.clientX,from=s.scrollLeft,far=0;e.preventDefault();var on=function(q){far=Math.max(far,Math.abs(q.clientX-x));s.scrollLeft=from+x-q.clientX},off=function(){removeEventListener('pointermove',on);removeEventListener('pointerup',off);if(far<5)return;slid=Date.now();var p=$('.pg[data-n="'+big+'"]',s);if(p&&!p.classList.contains('up'))middle(big)};addEventListener('pointermove',on);addEventListener('pointerup',off)});
  }
  look(n);middle(n,'auto');$('[data-x]',vw).focus({preventScroll:true});
}
/* On a phone the question itself goes under the photo, and with one list the names of its rooms over it; beside the map both stay where they are. */
function place(){
  var w=wide(),flat=!K.sorted(D),at=dock.parentNode;if(vw&&!w){$('.vw-d',vw).append(dock);if(flat)$('header',vw).after(jump)}
  if(!vw||w){if(dock.parentNode!==side)side.append(dock);if(jump.parentNode!==topEl)topEl.insertBefore(jump,side)}
  if(dock.parentNode!==at)turned=performance.now();fit();cover();
}
/* What lies under a large photo is out of reach of the keyboard, and is not read out: all but what is said, and on a wide window the list alone. */
function cover(){
  all('[inert]').forEach(function(x){x.inert=false});if(!vw)return;var said=el('said'),off=function(x){if(!x.contains(said))x.inert=true};if(wide())return off(list);
  for(var e=vw;e!==doc.body;e=e.parentElement)Array.prototype.forEach.call(e.parentElement.children,function(x){if(x!==e)off(x)});
}
function fit(){if(!vw)return;var b=list.getBoundingClientRect();vw.style.setProperty('--l',b.left+'px');vw.style.setProperty('--w',b.width+'px');vw.style.setProperty('--t',over()+'px');foot()}
/* What is said under a photo is never cut; there is as much room for it under every one, so that none changes its size while one goes through them. */
function foot(){
  var f=$('.vw-f',vw),c=f.cloneNode(false),h=0,was='';c.style.cssText='position:absolute;left:0;right:0;visibility:hidden';c.innerHTML='<p></p><span><label class="mend"></label></span>';vw.append(c);
  all('.pg',vw).forEach(function(g){var l=K.look(D,Number(g.dataset.n)),b=/>([^<]*)</.exec(l.move)[1],now=l.words+b;if(now===was)return;was=now;$('p',c).textContent=l.words;$('label',c).textContent=b;h=Math.max(h,c.offsetHeight)});
  c.remove();f.style.minHeight=h+'px';
}
/* A touch on the photo makes it as high as there is room for, with what was touched where it was, and another makes it whole again. */
function grow(p,x){
  var s=$('.film',vw),n=Number(p.dataset.n),b=p.getBoundingClientRect(),at=(x-b.left)/(b.width||1);if(n!==big)return middle(n);
  if(p.classList.toggle('up')&&p.offsetWidth>b.width+4)s.scrollLeft=p.offsetLeft+at*p.offsetWidth-(x-s.getBoundingClientRect().left);else{p.classList.remove('up');middle(n,'auto')}
}
function middle(n,way){var s=vw&&$('.film',vw),p=s&&all('.pg',s).filter(function(q){return Number(q.dataset.n)===n})[0];if(p)s.scrollTo({left:p.offsetLeft+p.offsetWidth/2-s.clientWidth/2,behavior:way||calm()})}
function look(n){
  if(!vw)return;if(!K.photo(D,n)){return again()}var told=n===big&&V.note;big=n;var pages=all('.pg',vw),i=pages.map(function(p){return Number(p.dataset.n)}).indexOf(n),l=K.look(D,n),r=K.room(D,K.photo(D,n).in);
  $('h2 span',vw).textContent=l.name;$('h2 small',vw).textContent=l.place;$('header em',vw).textContent=pages.length>1?(i+1)+' of '+pages.length:'';$('.vw-f p',vw).textContent=l.words;put($('.vw-f span',vw),l.move);
  pages.forEach(function(p,j){if(Math.abs(i-j)<2&&!p.firstChild){var m=Number(p.dataset.n);p.innerHTML=K.look(D,m).img;ratio(p,m);if(lost[m])grave(p,m)}});
  all('.nx',vw).forEach(function(b){b.disabled=!pages[i+Number(b.dataset.by)]});if(vw.contains(doc.activeElement)&&doc.activeElement.disabled)to($('.film',vw));
  if(K.sorted(D)&&r&&r.id!==V.cur&&!told){set(r.id);mark('auto')}docked();
}
function ratio(p,n){if(!shape[n]||!p.classList.contains('any'))return;p.style.setProperty('--r',Math.min(4,Math.max(.4,shape[n])).toFixed(3));p.classList.remove('any')}
function turn(by){var a=vw?all('.pg',vw).map(function(p){return Number(p.dataset.n)}):[],n=a[a.indexOf(big)+by];if(n)middle(n)}
function shut(){if(history.state&&history.state.big)history.back();else close()}
function close(){var n=big;if(!vw)return;big=null;var v=vw;vw=null;place();v.remove();docked();fitted();var p=el('ph'+n);if(p){sight(p);var a=$('.im',p);if(a)a.focus({preventScroll:true})}else{pin=scrollY;if(V.note)V.note.y=scrollY}var f=then;then=null;if(f)f()}
var then=null;
/* The photos have another order now: the large view is made anew on the one in view. */
function again(){var n=big;if(!vw)return;vw.remove();vw=null;big=null;place();larger(K.photo(D,n)?n:K.inOrder(D)[0],1)}

/* photos whose address is dead, and the shape of those whose size nobody knew */
function gone(){var n=Object.keys(lost).length;return n>0&&!Object.keys(came).length&&n>=Math.min(3,D.photos.length)}
function grave(at,n){if($('.gone',at))return;at.classList.add('lost');var p=doc.createElement('p');p.className='gone';p.textContent='Photo '+n+' is no longer on the portal.';at.append(p)}
function graves(){[lost,broken].forEach(function(which){Object.keys(which).forEach(function(n){all('[data-big="'+n+'"].im,.pg[data-n="'+n+'"]',box).forEach(function(a){if(which===lost)grave(a,n);else a.classList.add('lost')})})})}
function photo(img,ok){
  var a=img.closest('.im,.pg');if(!a||!box.contains(a))return;var n=Number(a.dataset.big||a.dataset.n),before=gone();
  if(ok){came[n]=1;delete lost[n];if(img.naturalWidth&&img.naturalHeight)shape[n]=img.naturalWidth/img.naturalHeight;if(a.classList.contains('pg')&&vw){var s=$('.film',vw),w=a.offsetWidth,q=all('.pg',s).map(function(p){return Number(p.dataset.n)});ratio(a,n);w=a.offsetWidth-w;if(w)s.scrollLeft+=q.indexOf(n)<q.indexOf(big)?w:n===big?w/2:0}}
  else if(!lost[n]){broken[n]=1;a.classList.add('lost');missing()}
  if(before!==gone())draw();
}
/* A photo that does not come may be gone, or the net is: only when this site answers is it the portal that has it no more. Else it is asked for again. */
function missing(){
  if(asking)return;if(navigator.onLine===false)return later();asking=1;
  fetch(FILE||V.here,{method:'HEAD',cache:'no-store',credentials:'same-origin'}).then(function(){asking=0;wait0=3000;var before=gone();Object.keys(broken).forEach(function(n){lost[n]=1});broken={};graves();if(before!==gone())draw()},function(){asking=0;later()});
}
function later(){clearTimeout(later.t);later.t=setTimeout(retry,wait0);wait0=Math.min(60000,wait0*2)}
function retry(){
  clearTimeout(later.t);if(!Object.keys(broken).length)return;if(navigator.onLine===false)return later();
  broken={};all('.lost img',box).forEach(function(i){var a=i.closest('.im,.pg');if($('.gone',a))return;a.classList.remove('lost');i.src=i.src});
}

/* what can be put right */
function fresh(){var t='h';while(t.length<9)t+='abcdefghijklmnopqrstuvwxyz0123456789'.charAt(Math.floor(Math.random()*36));return t}
function menu(id,v){
  if(v==='side')return ask(id);
  if(v==='name'){V.note=null;if(V.naming!==id)named();if(V.cur!==id)set(id);V.naming=id;draw();var q=el('nm');if(q){var at=q.closest('.ls .sec-h');if(at)sight(at);q.focus({preventScroll:!!at});q.select()}return}
  if(v==='out')return give({do:'out',room:id});
  if(v.indexOf('is:')===0)return give(K.asOne(D,{do:'is',room:id,is:v.slice(3).split(',')}));
  if(v.indexOf('join:')!==0)return;
  /* Of two rooms the one that comes first in the home takes the other in. */
  var o=v.slice(5),at=K.ranked(D).map(function(r){return r.id});give(at.indexOf(id)<at.indexOf(o)?{do:'join',room:o,into:id}:{do:'join',room:id,into:o});
}
function called(){var t=typed();if(t)return give(t);V.naming=null;draw()}

/* What a press landed on, as the next one is weighed against it, and what is asked there: a choice of another room is another choice. */
function kind(a){var d=a.dataset,k=Object.keys(d)[0]||'';return k==='floor'||k==='by'?'step'+a.textContent:k+':'+(k?d[k]:a.href||'')}
function of(){return ' of '+V.cur+(V.adding?'+':'')+(V.pick?V.pick.what+V.pick.ask:'')}
/* Asked of every press before anything else hears of it: whether it means what stands there (K.meantIt). A list of the phone's own opens as the finger
   goes down, and not with the click. */
function press(e){
  var a=e.target.closest('a,button,select,.pg,.mp');if(!a||!e.isTrusted||e.button||(e.type==='click')===(a.tagName==='SELECT'))return;
  var on=a===mp||'wall' in a.dataset?'map'+(a.dataset.wall||''):kind(a),here=dock.contains(a)||/^map/.test(on)&&K.open(D,V,K.room(D,V.cur)),p={at:e.timeStamp,by:e.detail?way:'key',x:e.clientX,y:e.clientY,on:here&&!/^(undo|step)/.test(on)?on+of():on,asks:here||/^(out|step[^‹›])/.test(on)};
  /* A wall with no question open asks for one and says nothing; what one can say in the list moves with an answer, and not with the question. */
  if(K.meantIt(p,last,here?turned:given)){last=p;return}
  if(last)last.at=p.at;e.preventDefault();e.stopPropagation();
}
box.addEventListener('click',press,true);box.addEventListener('mousedown',press,true);
addEventListener('pointerdown',function(e){way=e.pointerType==='mouse'?'mouse':'touch'},{capture:true,passive:true});
addEventListener('pointermove',function(e){if(last&&e.pointerType==='mouse'&&Math.hypot(e.clientX-last.x,e.clientY-last.y)>24)last.left=true},{passive:true});
['wheel','keydown'].forEach(function(q){addEventListener(q,function(){if(last)last.left=true},{passive:true})});
box.addEventListener('click',function(e){
  /* Back to the home while a photo is large: its own step in the history goes first. */
  var h=e.target.closest('a.back');if(h){if(big!==null&&!(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)){e.preventDefault();e.stopPropagation();then=function(){h.click()};shut()}return}
  var a=e.target.closest('[data-jump],[data-next],[data-undo],[data-wall],[data-side],[data-ask],[data-more],[data-all],[data-keep],[data-end],[data-out],[data-join],[data-base],[data-big],[data-x],[data-by],[data-named],[data-floor],[data-show],[data-meant]');
  if(!a){
    var pg=vw&&e.target.closest('.pg');if(pg&&Date.now()-slid>60)grow(pg,e.clientX);
    if(!e.target.closest('.mp'))return;var b=mp.getBoundingClientRect(),x=e.clientX-b.left,y=e.clientY-b.top,near=lines.map(function(l){return [K.gap(x,y,l)+(l[5]?0:8),l]}).sort(function(p,q){return p[0]-q[0]})[0];
    if(near&&near[0]<${NEAR})wall(near[1][0],near[1][5]);return;
  }
  var d=a.dataset;if(a.tagName==='A'){if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault()}
  if('big' in d)larger(Number(d.big));
  else if('x' in d)shut();else if('by' in d)turn(Number(d.by));
  else if('jump' in d||'next' in d){var id=d.jump||d.next,on=function(){V.note=null;if('next' in d&&flat()){set(id);docked();mark('auto')}else go(id,'smooth')};if(big!==null&&(K.sorted(D)||!K.room(D,id))){then=on;shut()}else on()}
  else if('undo' in d)undo();else if('wall' in d)wall(d.wall,true);else if('side' in d)sides(d.side);
  else if('ask' in d)ask(d.ask);else if('more' in d)ask(V.cur,true);else if('all' in d){V.all=true;docked()}
  else if('keep' in d){V.opened=null;V.adding=false;V.told='';docked();fitted()}
  else if('end' in d)give({do:'end',room:V.cur,end:d.end});
  else if('out' in d)give({do:'out',room:d.out});else if('join' in d)give({do:'join',room:V.cur,into:d.join});
  else if('base' in d){base=d.base;map()}else if('named' in d)called();else if('floor' in d)give({do:'floor',floor:Number(d.floor)});
  else if('show' in d&&newer){var from=site,h;take(newer);h=K.heir(from,site,V.cur)||K.opens(site);V.note=null;V.opened=null;V.adding=false;if(big!==null)shut();if(h)V.cur=h.id;draw();if(h)go(h.id);else scrollTo(0,0)}
  else if('meant' in d){var p=picks.shift(),to={};turns();if(p&&d.meant){to[p.pick.of]=d.meant;give(Object.assign({},p.t,to))}else docked()}
});
box.addEventListener('change',function(e){
  var s=e.target,d=s.dataset||{},v=s.value;if(!v||s.tagName!=='SELECT')return;s.value='';s.selectedIndex=0;
  if('menu' in d)menu(d.menu,v);else if('add' in d)give({do:'add',is:v.split(','),id:fresh()});
  else if('move' in d){var p=K.photo(D,Number(d.move));if(p)give(v.indexOf('new:')===0?{do:'move',photo:K.key(p),to:v,id:fresh()}:{do:'move',photo:K.key(p),to:v})}
});
doc.addEventListener('keydown',function(e){
  /* A key that is held is one press. */
  if(e.repeat&&(e.key==='Enter'||e.key===' ')&&box.contains(e.target)&&!/^step/.test(kind(e.target))){e.preventDefault();return}
  if(e.target&&e.target.id==='nm'){if(e.key==='Enter'){e.preventDefault();called()}else if(e.key==='Escape'){V.naming=null;draw()}return}
  if(big===null||e.metaKey||e.ctrlKey||e.altKey)return;if(e.key==='Escape')shut();else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){if(e.target.tagName==='SELECT')return;e.preventDefault();turn(e.key==='ArrowLeft'?-1:1)}
});
/* A letter on a closed menu chooses at once, and what is chosen here is done: it opens instead, and so with the arrows where they choose too. */
box.addEventListener('keydown',function(e){
  var s=e.target,c=e.key.length===1&&e.key!==' ';if(s.tagName!=='SELECT'||e.metaKey||e.ctrlKey||e.altKey||!c&&!(s.showPicker&&/^(Arrow|Page|Home|End)/.test(e.key)))return;
  e.preventDefault();try{s.showPicker()}catch(x){}
});
addEventListener('pointerdown',function(){by(true)},true);
addEventListener('keydown',function(e){if(e.key==='Tab'||e.target.id!=='nm'&&!(e.metaKey||e.ctrlKey||e.altKey||/^(Shift|Control|Alt|Meta)$/.test(e.key)))by(false)},true);
/* A mouse over a choice lights its wall, and the other way round. */
box.addEventListener('pointerover',function(e){
  if(e.pointerType!=='mouse')return;var a=e.target.closest('[data-wall],[data-side]'),k=a?a.dataset.wall||a.dataset.side:'';
  all('.w,[data-wall],[data-side]',box).forEach(function(q){q.classList.toggle('hv',!!k&&(q.dataset.k||q.dataset.wall||q.dataset.side)===k)});
});
box.addEventListener('load',function(e){if(e.target.tagName==='IMG')photo(e.target,true)},true);
box.addEventListener('error',function(e){if(e.target.tagName==='IMG')photo(e.target,false)},true);
/* Once the list rests, and no finger holds it. */
function rested(){clearTimeout(rest);rest=setTimeout(function(){if(!down)fitted()},180)}
[['touchstart',1],['touchend',0],['touchcancel',0]].forEach(function(q){addEventListener(q[0],function(){down=q[1];if(!down)rested()},{passive:true})});
var frame=0;addEventListener('scroll',function(){rested();if(!frame)frame=requestAnimationFrame(function(){frame=0;current()})},{passive:true});
[dock,side].forEach(function(q){q.addEventListener('scroll',ends,{passive:true})});
/* A window of another width lays the list out anew: the room that is asked about comes back into sight. */
var broad=innerWidth;
addEventListener('resize',function(){
  var s=broad!==innerWidth&&K.sorted(D)&&dock.childElementCount>0&&el(V.cur),b,t;broad=innerWidth;if(wide()||flat())lower(0);place();sizes();map();ends();if(big!==null)return middle(big,'auto');
  s=s&&($('.shots',s)||s);b=s&&s.getBoundingClientRect();t=under();if(b&&!(flat()&&near())&&(b.top>(t+innerHeight)/2||b.bottom<t+60))sight(s,'auto');else current();
});
if(window.ResizeObserver)new ResizeObserver(function(){map()}).observe(mp);
addEventListener('popstate',function(){var b=history.state&&history.state.big;if(b&&!vw)larger(b,1);else if(!b&&vw)close()});
addEventListener('online',function(){wait0=3000;retry()});
addEventListener('pagehide',function(){if(typed()){named();draw()}});
doc.addEventListener('visibilitychange',askAgain);addEventListener('pageshow',function(e){if(e.persisted)askAgain()});

/* the first drawing: on the room that was asked for; where the page was before, when it is loaded again */
var door={part:box.id,got:answered,paint:waiting};doc.dispatchEvent(new CustomEvent('door',{detail:door}));if(!door.send)return;by(true);
var nav=(performance.getEntriesByType&&performance.getEntriesByType('navigation')[0]||{}).type,stood=null;try{stood=JSON.parse(store('rooms:'+ID)||'null');picks=JSON.parse(store('asks:'+ID)||'[]')}catch(e){}
var back0=(nav==='reload'||nav==='back_forward')&&stood&&stood.of===site.of&&(K.room(lay(),stood.cur)||APART.test(stood.cur)&&el(stood.cur));if(back0)V.cur=stood.cur;
draw();lower(!is.asked&&!back0&&!wide()&&!flat()&&K.sorted(D)&&dock.childElementCount?dock.offsetHeight-jump.offsetHeight:0);mark('auto');pin=back0&&!scrollY?null:scrollY;
if(!back0){if(location.hash==='#floor'&&el('floor'))go('floor');else if(is.asked&&V.cur){if(flat()&&K.open(D,V,K.room(D,V.cur)))bring(true);else go(V.cur)}}
all('img',box).forEach(function(i){if(i.complete&&i.currentSrc)photo(i,i.naturalWidth>0)});
if(history.state&&history.state.big)larger(history.state.big,1);
`;

const FILE = `(function(){'use strict';var __name=function(f){return f};var K=(${lean(String(roomsKit))})();\n${lean(CLIENT)}\n})();`;
/** The page of rooms' own script, asked for by the page that holds it (lib/scripts.ts). */
export const ROOMS_SCRIPT = named('rooms', FILE);
