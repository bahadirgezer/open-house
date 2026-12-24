// The sun map in the hand: the map tab's other side. It lays the 3D drawing (ground.ts) over the flat
// map, puts a dot on every home, and moves the sheet that pages/map-sun.ts laid out: the calendar under a finger, the rooms, the three
// moments. The flat map under it is the map tab's own (place-client.ts), which it takes over by one hook (pm.take) and hands back where
// his own drawing stood. Where a browser has no WebGL2 the flat map stays and only its dots change.
//
// It is a file of its own, asked for the first time the sun is wanted (lib/scripts.ts). Everything he did stands in the address, so a
// reload and Back come back to it: the place, how it is turned and leans, the moment (or that it is just now), the home, the room and
// the layers.

import { named } from '../lib/named.ts';
import { SUN_YEAR } from '../lib/sun-client.ts';
import { sunKit } from '../lib/sun-kit.ts';
import { groundKit } from './ground-kit.ts';
import { GROUND_SOURCE } from './ground.ts';
import { lambertKit } from './lambert.ts';
import { lean } from './place-client.ts';
import { sheetKit } from './sun-sheet.ts';

const CLIENT = String.raw`
var calm=matchMedia('(prefers-reduced-motion:reduce)'),GK=G.K;
var icon=function(d,dots){return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+d+'"/>'+(dots?'<path stroke-width="3.4" d="'+dots+'"/>':'')+'</svg>'};
// What stands in the page made as it should be, piece by piece: a button he is on stays the button he is on.
function morph(a,b){
  var A=a.childNodes,B=b.childNodes,same=A.length===B.length,i;for(i=0;same&&i<A.length;i++)same=A[i].nodeName===B[i].nodeName;
  if(!same){a.replaceChildren.apply(a,Array.prototype.slice.call(B));return}
  Array.prototype.slice.call(A).forEach(function(n,i){var m=B[i];if(n.nodeType!==1){if(n.data!==m.data)n.data=m.data;return}
    all(m,':scope').concat(m).forEach(function(){Array.prototype.forEach.call(m.attributes,function(t){if(n.getAttribute(t.name)!==t.value)n.setAttribute(t.name,t.value)})});
    Array.prototype.slice.call(n.attributes).forEach(function(t){if(!m.hasAttribute(t.name))n.removeAttribute(t.name)});morph(n,m)});
}
function put(e,h){if(!e||e.__was===h)return;e.__was=h;var t=make('template');t.innerHTML=h;morph(e,t.content)}

// ---- the calendar: the months across, the hours down, one finger on both
// o: day() and t() are the moment; to(day,t) while a finger moves it, rest(day,t) once it is let go; hold() as it is taken.
function Plane(host,o){
  var me=this,cv=make('canvas'),x=cv.getContext('2d'),pic=null,F=null,w=0,r=1,z=1,L=46,R=12,M=20,B=152,H=0,C={},hold=null,id=null,off=[0,0],trail=[];
  var slider=function(name,min,max,go){var i=make('input','vh');i.type='range';i.min=min;i.max=max;i.step=1;i.setAttribute('aria-label',name);i.addEventListener('input',function(){o.hold();go(Number(i.value))});return i};
  var rd=slider('Day',1,DN,function(v){o.rest(v,o.t())}),rt=slider('Hour',0,Math.round((T1-T0)*6),function(v){o.rest(Math.round(o.day()),T0+v/6)});
  cv.setAttribute('aria-hidden','true');host.replaceChildren(cv,rd,rt);
  // The hours run down the picture: so does the arrow. While the keys are on one of the two, its own line leads to it.
  rt.addEventListener('keydown',function(e){var by=e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0;if(!by)return;e.preventDefault();o.hold();o.rest(Math.round(o.day()),K.clamp(Math.round((o.t()-T0)*6)/6+by/6+T0,T0,T1))});
  [rd,rt].forEach(function(i){['focus','blur'].forEach(function(k){i.addEventListener(k,function(){me.paint()})})});
  var keys=function(i){return doc.activeElement===i&&i.matches(':focus-visible')};
  var X=function(d){return L+(d-1)/(DN-1)*(w-L-R)},Y=function(t){return M+(t-T0)/(T1-T0)*B},font=function(b,s){x.font=b+' '+s.toFixed(1)+'px system-ui,-apple-system,sans-serif'};
  // Its size and its colours, asked of the page when either may have changed.
  me.size=function(){
    w=host.clientWidth;if(!w)return;var css=getComputedStyle(host);r=Math.min(devicePixelRatio||1,3);z=K.clamp(parseFloat(getComputedStyle(doc.documentElement).fontSize)/16,1,1.6);
    L=Math.round(46*z);M=Math.round(20*z);B=parseFloat(css.getPropertyValue('--ms-h'))||152;H=M+B+Math.round(22*z);cv.width=Math.round(w*r);cv.height=Math.round(H*r);cv.style.height=H+'px';
    ['ink','soft','bg'].forEach(function(k){C[k]='rgb('+hex(host,'--'+k)+')'});pic=null;me.paint();
  };
  me.set=function(f){F=f;pic=null;host.classList.toggle('bare',!f)};
  me.say=function(words){var d=Math.round(o.day()),t=Math.round((o.t()-T0)*6);if(rd.value!==String(d))rd.value=d;if(rt.value!==String(t))rt.value=t;[rd,rt].forEach(function(i){if(i.getAttribute('aria-valuetext')!==words)i.setAttribute('aria-valuetext',words)})};
  me.paint=function(){
    if(!w)return;var day=o.day(),t=o.t(),m=K.monthOf(day),q,s;
    if(!pic)pic=sheet(host,F,Math.max(2,Math.round((w-L-R)*Math.min(r,2))),Math.round(B*Math.min(r,2)));
    x.setTransform(r,0,0,r,0,0);x.clearRect(0,0,w,H);x.drawImage(pic,L,M,w-L-R,B);
    x.lineWidth=1;x.strokeStyle=dark.matches?'rgba(255,255,255,.22)':'rgba(20,24,31,.2)';x.beginPath();
    [9,12,18].forEach(function(h){q=Math.round(Y(h))+.5;x.moveTo(X(1),q);x.lineTo(X(DN),q)});[2,5,8,11].forEach(function(n){q=Math.round(X(K.dayOf(n,1)))+.5;x.moveTo(q,M);x.lineTo(q,M+B+4)});x.stroke();
    x.textBaseline='middle';x.textAlign='center';font(500,12*z);for(var i=0;i<12;i++){x.fillStyle=i===m?C.ink:C.soft;x.fillText('JFMAMJJASOND'.charAt(i),X(K.dayOf(i,16)),8*z)}
    // The seasons, all of one size, small enough for the narrowest; the one he is in is dark.
    s=[['Winter',0,2],['Spring',2,5],['Summer',5,8],['Autumn',8,11]].map(function(n){return [n[0],X(K.dayOf(n[1],1)),X(K.dayOf(n[2],1)),n[1]===0?m<2||m===11:m>=n[1]&&m<n[2]]});
    font(500,12*z*s.reduce(function(v,n){return Math.min(v,(n[2]-n[1]-5)/x.measureText(n[0]).width)},1));s.forEach(function(n){x.fillStyle=n[3]?C.ink:C.soft;x.fillText(n[0],(n[1]+n[2])/2,M+B+13*z)});
    x.textAlign='left';font(500,12*z);x.fillStyle=C.soft;[9,12,18].forEach(function(h){if(!hold||Math.abs(h-t)>1.1*z)x.fillText(h+':00',0,Y(h))});
    // The moment, and while a finger is on it the lines that lead to its day and its hour.
    var a=X(day),b=K.clamp(Y(t),M+7,M+B-7);x.strokeStyle=C.ink;
    if(hold||keys(rd)||keys(rt)){x.lineWidth=1;x.globalAlpha=.55;x.beginPath();if(!keys(rt)||hold){x.moveTo(a,M);x.lineTo(a,M+B)}if(!keys(rd)||hold){x.moveTo(L,b);x.lineTo(w-R,b)}x.stroke();x.globalAlpha=1}
    if(hold){x.fillStyle=C.ink;font(600,12*z);x.fillText(K.clock(t),0,b)}
    x.beginPath();x.arc(a,b,hold?13:9.5,0,7);x.strokeStyle=C.bg;x.lineWidth=6;x.stroke();x.strokeStyle=C.ink;x.lineWidth=2.8;x.stroke();
  };
  // The months' letters move only the day and the hours only the hour; on the picture a finger that takes the ring moves the ring, and
  // one put down elsewhere brings it there.
  var at=function(e){var b=host.getBoundingClientRect();return [e.clientX-b.left,e.clientY-b.top]};
  var go=function(p){var d=o.day(),t=o.t();if(hold!=='hour')d=K.clamp(1+(p[0]+off[0]-L)/(w-L-R)*(DN-1),1,DN);if(hold!=='day')t=K.clamp(T0+(p[1]+off[1]-M)/B*(T1-T0),T0,T1);o.to(d,t)};
  host.addEventListener('pointerdown',function(e){
    if(e.button||id!==null||!w)return;e.preventDefault();id=e.pointerId;try{host.setPointerCapture(id)}catch(q){}o.hold();
    var p=at(e),a=X(o.day())-p[0],b=Y(o.t())-p[1];hold=p[1]<M-2||p[1]>M+B+2?'day':p[0]<L-4?'hour':'both';off=Math.hypot(a,b)<24?[a,b]:[0,0];trail=[];go(p);
  });
  host.addEventListener('pointermove',function(e){if(hold===null||e.pointerId!==id)return;trail.push([performance.now(),o.day(),o.t()]);if(trail.length>30)trail.shift();go(at(e))});
  // As a finger lifts it slips a little: where it stood just before is what he meant.
  var lift=function(e){
    if(e.pointerId!==id)return;id=null;if(hold===null)return;hold=null;var n=performance.now(),b=trail.filter(function(q){return n-q[0]>70}).pop(),d=o.day(),t=o.t();
    if(b&&Math.abs(b[1]-d)<4&&Math.abs(b[2]-t)<.4){d=b[1];t=b[2]}o.rest(Math.round(d),Math.round(t*6)/6);
  };
  host.addEventListener('pointerup',lift);host.addEventListener('pointercancel',lift);
}

// ---- the map
function SunMap(root,pm){
  var me=this,wrap=root.closest('.tm'),ms=wrap.querySelector('.ms'),cfg=JSON.parse(ms.querySelector('.ms-cfg').textContent),KIT=pm.kit,asked=new URLSearchParams(location.search);
  var part=function(k){return ms.querySelector('.ms-'+k)},hd=part('hd'),bd=part('bd'),grab=part('grab');
  var home=null,room=0,chose=asked.get('room')||'',day=1,t=12,own=false,dots=null,lost='',tries=0,again=0,seen=null,then=null,lay=(asked.get('lay')||'').replace(/[^anfp]/g,''),known={},years={},F=null;
  var g=null,gone=false,live=false,first=true,wait=false,near=false,until=0,due=0,trip=0,asking=0,P=null,toned='',shown=[],told='',before=null,landed=null,aim=false,kin=null;
  var came=wrap.classList.contains('from')&&cfg.home?cfg.home.id:'',shutting=false;
  me.over=false;
  /* The drawing, unless there is none or the phone took its graphics away for now: then the flat map is what he sees. */
  function drawing(){return gone?null:g}

  // ---- what it lays over the map: the drawing, the dots on it, and the buttons at the right
  var host=make('div','ms-3d'),gl=make('canvas'),pins=make('canvas'),x=pins.getContext('2d');host.tabIndex=0;host.setAttribute('role','application');
  host.setAttribute('aria-label','The map in 3D. Arrow keys move it, plus and minus zoom, Shift with the arrows turns and tilts it, Enter picks the home nearest to the middle.');host.append(gl,pins);
  ['focus','blur'].forEach(function(k){host.addEventListener(k,function(){aim=k==='focus'&&host.matches(':focus-visible');if(g)g.redraw()})});
  root.insertBefore(host,root.querySelector('.zm'));
  var btns=make('div','ms-btns'),menu=make('div','ms-lay'),notes=make('div','ms-notes'),note=make('div','ms-note'),find=make('button','ms-find');note.hidden=find.hidden=true;note.innerHTML='<span>Some houses did not load</span> <button type="button">Try again</button>';note.lastChild.addEventListener('click',function(){note.hidden=true;g.retry()});find.type='button';find.textContent='Show the home';find.addEventListener('click',seek);notes.append(find,note);btns.setAttribute('role','group');btns.setAttribute('aria-label','The map');menu.id='ms-lay';menu.setAttribute('role','group');menu.setAttribute('aria-label','Layers');menu.hidden=true;
  var button=function(name,h,f){var b=make('button');b.type='button';if(name){b.setAttribute('aria-label',name);b.title=name}b.innerHTML=h;b.addEventListener('click',f);btns.append(b);return b};
  var bLay=button('Layers',icon('M12 4l9 5-9 5-9-5zM4 13.500l8 4.500 8-4.500'),function(){layers(menu.hidden)}),bLean=button('See it in 3D','3D',leanBack);
  button('Show all homes',icon('M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5','M9.500 10h.01M15 11h.01M11 15h.01'),everything);
  var bNorth=button('Turn north up','<svg viewBox="0 0 30 30" aria-hidden="true"><path class="n" d="M15 3l4.500 12h-9z"/><path class="s" d="M15 27l4.500-12h-9z"/></svg>',function(){g.fly({turn:0},320)});bNorth.hidden=true;
  bLay.setAttribute('aria-expanded','false');bLay.setAttribute('aria-controls','ms-lay');root.after(btns,menu,notes);

  // ---- the moment
  function present(){
    var p={};new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Brussels',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date()).forEach(function(q){p[q.type]=Number(q.value)});
    var m=K.opening(Math.min(365,K.dayOf(p.month-1,p.day)),p.hour+p.minute/60,S.MID[0],S.MID[1]);day=m[0];t=m[1];
  }
  var said=K.ofWord(asked.get('sun')||'');if(said){own=true;day=said[0];t=said[1]}else present();
  function moment(d,h){day=d;t=h;update()}
  function halt(){cancelAnimationFrame(trip);trip=0}
  function travel(d,h){
    halt();own=true;var a=[day,t],t0=performance.now(),dur=calm.matches?0:560;h=K.clamp(h,T0,T1);
    var f=function(n){var q=dur?K.clamp((n-t0)/dur,0,1):1,e=q<.5?2*q*q:1-Math.pow(2-2*q,2)/2;moment(q===1?d:K.lerp(a[0],d,e),q===1?h:K.lerp(a[1],h,e));if(q<1)trip=requestAnimationFrame(f);else{trip=0;keep()}};trip=requestAnimationFrame(f);
  }
  stand(S.MID[0],S.MID[1]);
  var plane=new Plane(part('cal'),{day:function(){return day},t:function(){return t},hold:halt,to:function(d,h){own=true;moment(d,h)},rest:function(d,h){own=true;moment(d,h);keep()}});

  // ---- the homes: where each is, and what it is while the sun stands there
  function spots(){
    var s=pm.spots,n=s.length;if(P&&P.of===s)return P;P={of:s,n:n,u:new Float64Array(n),v:new Float64Array(n),ids:[],t:new Uint8Array(n),c:new Uint16Array(3*n),by:{}};
    s.forEach(function(q,i){var w=GK.worldOf(q[1],q[2]);P.u[i]=w[0];P.v[i]=w[1];P.ids.push(q[6]?[q[0]].concat(q[6]):[q[0]]);P.ids[i].forEach(function(id){P.by[id]=i})});toned='';return P;
  }
  function place(){if(home&&home.lat!==null)return [home.lat,home.lon];if(drawing())return GK.placeOf(g.cam.u,g.cam.v);return [pm.view.lat,pm.view.lon]}
  function sun(d,h){var l=place();return K.sunAt(d===undefined?day:d,h===undefined?t:h,l[0],l[1])}
  function tones(s){
    var p=spots(),key=[s[0].toFixed(2),s[1].toFixed(2),told].join(),n={lit:0,of:0,not:0};if(key===toned)return;toned=key;
    for(var i=0;i<p.n;i++){n.lit=n.of=n.not=0;p.t[i]=dots?S.tone(p.ids[i],dots,s[0],s[1],n):0;p.c[3*i]=n.lit;p.c[3*i+1]=n.of;p.c[3*i+2]=n.not}
  }
  /* The picked home's dot says what its room does, the one the sheet speaks of. */
  function mine(){if(!home||home.id!==pm.state.tap||!home.rooms[room]||!F)return -1;var on=K.then(today(),t)>0;return home.known?(on?2:1):on?4:3}
  function today(){return F.subarray((Math.round(day)-1)*TN,Math.round(day)*TN)}
  me.tone=function(s){spots();tones(sun());var i=P.by[s[0]];if(home&&P.by[home.id]===i&&mine()>=0)return mine();return i===undefined?0:P.t[i]};
  /* The homes of the picked one's building, and the spots they stand at. */
  function family(){var p=spots();if(!kin||kin.of!==home||kin.p!==p){var ids=home?S.mates(home,pm.spots,G.L.toLambert):[],at={};ids.forEach(function(id){if(p.by[id]!==undefined)at[p.by[id]]=1});kin={of:home,p:p,ids:ids,at:at}}return kin}

  // ---- the sheet
  function link(w){var u=new URL(location.href);Object.keys(w).forEach(function(k){if(w[k])u.searchParams.set(k,w[k]);else u.searchParams.delete(k)});return u.pathname+u.search}
  function here(){return home?S.nextOf(home,family().ids):null}
  function state(){return {home:home,room:room,day:day,t:t,seen:seen,then:then,here:here(),lost:lost,from:!!home&&home.id===came&&wrap.classList.contains('from')}}
  function head(){
    var s=state(),f=home&&F?today():undefined,now=K.MOMENTS.map(function(m){return Math.round(day)===m[1]&&Math.abs(t-m[2])<.02}).indexOf(true),key=[home?home.id+' '+room:'',then,now,location.search].join('|');
    put(part('who'),S.who(s,link,f));put(part('at'),S.when(s));part('rooms').classList.toggle('lit',S.lit(s,f));if(ms.__mo!==key){ms.__mo=key;put(part('mo'),S.moments(s,link))}
    var a=S.at(s),w=S.says(s,f);plane.say(a[0]+', '+a[1]+'. '+(home?w[1]:w[0]));
  }
  function update(){if(!due)due=requestAnimationFrame(function(){due=0;if(live)paint()})}
  function paint(){var s=sun();tones(s);head();plane.paint();if(g){g.moment(s[0],s[1]);g.redraw()}if(!drawing()){pm.redraw();me.drawn()}}
  ms.addEventListener('click',function(e){
    var a=e.target.closest&&e.target.closest('a[role=button]');if(!a||e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();
    if(a.dataset.room!==undefined){room=Number(a.dataset.room);chose=home.rooms[room].key;rooms();turn();keep()}
    else if(a.dataset.next)pick(a.dataset.next);
    else if(a.dataset.again!==undefined){lost='';tries=0;update();load()}
    else{var m=K.MOMENTS[Number(a.dataset.moment)];if(m)travel(m[1],m[2])}
  });
  ms.addEventListener('keydown',function(e){var a=e.target;if(e.key===' '&&a.matches&&a.matches('a[role=button]')){e.preventDefault();a.click()}});

  // ---- a home is picked
  function rooms(){
    var r=home&&home.rooms[room],k=r&&home.id+' '+room,ks=Object.keys(years);then=null;
    if(!r)F=null;else{stand(home.lat,home.lon);if(!years[k]){if(ks.length>11)delete years[ks[0]];years[k]=above(K.unpack(r.sky))}F=years[k]}
    if(!r)stand(S.MID[0],S.MID[1]);plane.set(F);put(part('rooms'),S.rooms(state(),link));walls();update();
    var a=ms.querySelector('.ms-rooms [aria-pressed=true]'),b=a&&a.parentNode;if(!b||b.scrollWidth<=b.clientWidth)return;
    var x=a.getBoundingClientRect(),y=b.getBoundingClientRect();b.scrollTo({left:b.scrollLeft+x.left+x.width/2-y.left-y.width/2,behavior:calm.matches?'auto':'smooth'});
  }
  function walls(){if(!g)return;g.home(home&&home.ring.length?{id:home.id,x:home.x,y:home.y,ring:home.ring,walls:home.rooms[room]?home.rooms[room].walls:[]}:null)}
  function where(h){if(h.lat!==null)return [h.lat,h.lon];var i=spots().by[h.id];return i===undefined?null:[P.of[i][1],P.of[i][2]]}
  /* From in front of the side his room has most of its walls on, and of another beside it: from the corner of a corner room. Of any side,
     from in front of the one the sheet names. */
  function facing(h){
    var r=h.rooms[room],ws=(r?(r.sides&&S.names(state(),today())||r).walls:[]).map(function(w){return {l:Math.hypot(w[2]-w[0],w[3]-w[1]),x:w[6],y:w[7],s:0}}),b=null,x=0,y=0;
    ws.forEach(function(a){ws.forEach(function(c){if(a.x*c.x+a.y*c.y>.9)a.s+=c.l});if(!b||a.s>b.s)b=a});if(!b)return undefined;
    ws.forEach(function(c){if(b.x*c.x+b.y*c.y>-.2){x+=c.x*c.l;y+=c.y*c.l}});return Math.atan2(x,y)*180/Math.PI+180;
  }
  function clear(p){return [Math.max(80,root.clientWidth-p.l-p.r),Math.max(80,root.clientHeight-p.t-p.b)]}
  /* The zoom at which a home and its street fill the clear part of the frame: some 110 m on a phone, twice that on a Mac. */
  function closeTo(v,p){var c=clear(p),n=Math.min(c[0],c[1]*1.3);return Math.log2(GK.metresAt(v,0)*n/K.clamp(.28*n,90,220))}
  /* To a home, as from its own page: in 3D, in front of the room. The view he had is kept: 2D brings him back to it. */
  function goTo(h){
    var at=where(h),p=pads(),w,z;if(!at)return;w=GK.worldOf(at[0],at[1]);z=closeTo(w[1],p);if(!drawing()){pm.put(flatten(w,Math.max(pm.view.z,Math.min(z,18.5)),p),500);return}
    off(w,z);g.fly({u:w[0],v:w[1],z:z,tilt:52,turn:facing(h),pad:p},1000);
  }
  function off(w,z){if(g.view().tall<.5)before=Object.assign({},g.cam);landed={u:w[0],v:w[1],z:z}}
  /* The flat map's view as a camera, over the whole frame. */
  function level(){var c=GK.worldOf(pm.view.lat,pm.view.lon);return {u:c[0],v:c[1],z:pm.view.z,turn:0,tilt:0}}
  function whole(){var W=root.clientWidth,H=root.clientHeight;return {w:W,h:H,x:W/2,y:H/2}}
  /* A home he tapped: the map stays as it is, so that one home can be held against the next and a second tap finds the same dot. It moves
     only as far as brings the home, its foot and its roof, out from under the sheet or the edge. */
  function come(h){
    var at=where(h),p=pads(),W=root.clientWidth,H=root.clientHeight,d=drawing(),v=d&&g.view(),c=d?v.cam:level(),f=d?g.frame(p):whole(),w,up,i,e,q,r,a,b,to=null;if(!at)return;
    w=GK.worldOf(at[0],at[1]);up=d&&v.tall>0?g.top(w[0],w[1]):0;up=up?(up+1)/v.m*v.tall:0;
    for(i=0;i<3;i++){
      e=GK.eye(c,f);q=GK.onScreen(e,w[0],w[1],0);r=GK.onScreen(e,w[0],w[1],up);a=q[0]<p.l+36?p.l+36-q[0]:q[0]>W-p.r-68?W-p.r-68-q[0]:0;b=q[1]>H-p.b-36?H-p.b-36-q[1]:r[1]<p.t+36?p.t+36-r[1]:0;
      if(Math.hypot(a,b)<1)break;to=c=GK.held(c,f,q[0]+a,q[1]+b,w);
    }
    if(!to)return;if(d){if(landed){landed.u=to.u;landed.v=to.v}g.fly({u:to.u,v:to.v,pad:p},420)}else{at=GK.placeOf(to.u,to.v);pm.put({lat:at[0],lon:at[1],z:to.z},420)}
  }
  /* He moved the map away from the home that is picked, and the sheet still speaks of it: a way back to it, once the map rests. */
  function stray(){
    var at=live&&home&&home.id===pm.state.tap?where(home):null,is=false,p,w,e,q;
    if(at){p=pads();w=GK.worldOf(at[0],at[1]);e=drawing()?g.view().e:GK.eye(level(),whole());q=GK.onScreen(e,w[0],w[1],0);is=q[2]<=e.d/8||q[0]<p.l||q[0]>root.clientWidth-p.r||q[1]<p.t||q[1]>root.clientHeight-p.b}
    if(find.hidden===is)find.hidden=!is;
  }
  function seek(){var at=home&&where(home),p=pads(),w;find.hidden=true;host.focus({preventScroll:true});if(!at)return;w=GK.worldOf(at[0],at[1]);if(drawing())g.fly({u:w[0],v:w[1],pad:p},700);else pm.put(flatten(w,pm.view.z,p),500)}
  /* Among the houses, round to the walls of the room he picks. */
  function turn(){var v=drawing()&&me.over&&g.view(),f=home&&facing(home);if(v&&v.tall>.5&&v.cam.tilt>8&&f!==undefined)g.fly({turn:f},700)}
  /* The room it opens on: the one asked for by its name, else its first. */
  function set(h,key){home=h;pm.state.tap=h?h.id:null;room=0;find.hidden=true;if(h){room=key?S.asked(h,key):-1;chose=room<0?'':h.rooms[room].key;room=Math.max(0,room)}rooms()}
  function pick(id,close){
    var n=++asking;if(!id){if(home||pm.state.tap){set(null);keep()}return}
    pm.state.tap=id;if(g)g.redraw();
    var land=function(h){known[id]=h;if(n!==asking||!live)return;set(h);if(close)goTo(h);else come(h);keep();speak(S.says(state(),F?today():undefined).join('. '))};
    if(known[id]){land(known[id]);return}update();
    fetchHome(id).then(land,function(e){if(n!==asking)return;if(!(e instanceof TypeError)){location.href=link({tap:id,room:''});return}pm.state.tap=home?home.id:null;update();pm.offline()});
  }
  function speak(w){doc.dispatchEvent(new CustomEvent('say',{detail:w}))}
  function fetchHome(id){return fetch(cfg.one+encodeURIComponent(id),{credentials:'same-origin',cache:'no-store'}).then(function(r){if(!r.ok)throw new Error('home');return r.json()})}
  me.pick=pick;
  /* A tap on the flat map: the home of the dot there, or none. */
  me.tap=function(id){if(id)touch(spots().by[id]);else pick(null)};
  /* Of several homes at one address, the one there is most to say of. */
  function best(ids){var d=function(id){var q=dots&&dots.get(id);return q?q[0]?2:1:0};return ids.slice().sort(function(a,b){return d(b)-d(a)})[0]}
  function hit(px,py){
    if(shutting)return true;
    var i=null,by=24,e,v=g.now;shown.forEach(function(q){var d=Math.hypot(q[0]-px,q[1]-py);if(d<by){by=d;i=q[2]}});
    if(i===null&&home&&v.tall>.5){e=g.edge();if(e&&inside(e,px,py))i=spots().by[home.id]}
    if(i===null||i===undefined)return i===undefined;touch(i);return true;
  }
  /* A tap on a dot: its home. On the one that is picked, or from further off on another of its building that a thumb cannot tell from it:
     to it, and among the houses the next home of its building. */
  function touch(i){
    var close=!!drawing()&&g.now.tall>.5,own=home&&home.id===pm.state.tap?spots().by[home.id]:undefined,n;
    if(own===undefined||own!==i&&!(family().at[i]&&(close||one(own,i)))){pick(best(spots().ids[i]));return}
    if(!close)goTo(home);else{n=here();if(n)pick(n[1])}
  }
  function one(i,j){var a=null,b=null;shown.forEach(function(q){if(q[2]===i)a=q;if(q[2]===j)b=q});return !!a&&!!b&&Math.hypot(a[0]-b[0],a[1]-b[1])<16}
  /* The dot nearest to the middle of the clear part, or null. */
  function middle(){var f=g.now&&g.now.f,c=g.pad,i=null,by=1e9;if(f)shown.forEach(function(q){var d=Math.hypot(q[0]-f.x,q[1]-f.y);if(d<by&&q[0]>=c.l&&q[0]<=f.w-c.r&&q[1]>=c.t&&q[1]<=f.h-c.b){by=d;i=q[2]}});return i}
  function enter(){var i=middle();if(i===null)return;touch(i)}
  function inside(e,px,py){var c=false;for(var i=0,j=e.length-1;i<e.length;j=i++)if((e[i][1]>py)!==(e[j][1]>py)&&px<(e[j][0]-e[i][0])*(py-e[i][1])/(e[j][1]-e[i][1])+e[i][0])c=!c;return c}
  /* The homes' dots. While they do not come nothing is said of the sun over them, and they are asked for again: by itself, and by his tap. */
  function load(){
    clearTimeout(again);return fetch(cfg.dots,{credentials:'same-origin'}).then(function(r){if(!r.ok||!/^text\/plain/.test(r.headers.get('content-type')||''))throw new Error('dots');return r.text()})
      .then(function(h){dots=S.dotsOf(h);lost='';tries=0;told=String(Math.random())},function(e){if(dots)return;lost=e instanceof TypeError?'No connection':'The sun did not load';if(tries<4)again=setTimeout(load,[4,15,45,120][tries++]*1000)})
      .then(function(){if(live)update()});
  }
  window.addEventListener('online',function(){if(!dots&&live)load()});

  // ---- the dots on the drawing
  var stamps={key:'',of:[]},ORDER=[0,3,1,4,2];
  function stamp(R,r){
    var key=[R,r,dark.matches].join();if(stamps.key===key)return stamps;var css=getComputedStyle(wrap),v=function(k){return css.getPropertyValue(k).trim()},half=Math.ceil(R+2.5);
    stamps={key:key,half:half,of:[0,1,2,3,4].map(function(n){
      var c=make('canvas'),q=c.getContext('2d'),s=n?R:R*.6,disc=function(by,fill){q.beginPath();q.arc(half,half,by,0,7);q.fillStyle=v(fill);q.fill()};c.width=c.height=Math.ceil(2*half*r);q.scale(r,r);
      // As the flat map draws them (place-kit.ts drawSun): an edge, for the yellow ones a thin dark line, the colour, the hole of a ring.
      disc(s+1.4,'--sd-edge');if(n&&n%2===0)disc(s+.7,'--sd-rim');disc(s,n===0?'--sd-dim':n%2?'--sd-no':'--sd-yes');if(n>2)disc(s/2,'--sd-none');return c})};return stamps;
  }
  function dotted(v){
    var f=v.f,r=Math.min(devicePixelRatio||1,2.5),w=Math.round(f.w*r),h=Math.round(f.h*r),p=spots(),R=v.m>60?3.2:v.m>4?5:6.5,st=stamp(R,r),c=g.pad,rows=[[],[],[],[],[]],n={lit:0,of:0,not:0},tap=pm.state.tap,its=!!home&&home.id===tap,edge=its&&v.tall>.12&&home.ring.length>2,at=tap?p.by[tap]:undefined,hid=edge?family().at:{},own=null,i,q,up;
    if(pins.width!==w||pins.height!==h){pins.width=w;pins.height=h}x.setTransform(r,0,0,r,0,0);x.clearRect(0,0,f.w,f.h);if(lay.indexOf('p')>=0)places(v);shown=[];
    var raise=function(u,vv){var a=GK.onScreen(v.e,u,vv,0);if(a[2]<=v.e.d/8||a[0]<-24||a[0]>f.w+24||a[1]<-24||a[1]>f.h+90)return null;if(v.tall>0){up=g.top(u,vv);if(up)a=GK.onScreen(v.e,u,vv,(up+1)/v.m*v.tall)}return a};
    for(i=0;i<p.n;i++){
      q=raise(p.u[i],p.v[i]);if(!q)continue;shown.push([q[0],q[1],i]);if(clearAt(c,q)){n.lit+=p.c[3*i];n.of+=p.c[3*i+1];n.not+=p.c[3*i+2]}
      if(i===at)own=q;else if(!hid[i])rows[p.t[i]].push(q);
    }
    if(dots||lost)ORDER.forEach(function(k){rows[k].forEach(function(q){x.drawImage(st.of[k],q[0]-st.half,q[1]-st.half,st.of[k].width/r,st.of[k].height/r)})});
    // The home that is picked, or is on its way: close by its own roof has an edge (ground.ts), further out a ring stands round its dot.
    if(its&&!own&&at===undefined){q=where(home);if(q){q=GK.worldOf(q[0],q[1]);own=raise(q[0],q[1])}}
    x.strokeStyle=getComputedStyle(host).color;
    if(own&&!edge){i=mine();i=i<0?at===undefined?0:p.t[at]:i;x.drawImage(st.of[i],own[0]-st.half,own[1]-st.half,st.of[i].width/r,st.of[i].height/r);x.lineWidth=2.6;x.beginPath();x.arc(own[0],own[1],R+5,0,7);x.stroke()}
    // The middle, where Enter picks: only for who is on the map with the keys.
    if(aim){x.lineWidth=2;x.beginPath();[[1,0],[-1,0],[0,1],[0,-1]].forEach(function(k){x.moveTo(f.x+k[0]*6,f.y+k[1]*6);x.lineTo(f.x+k[0]*15,f.y+k[1]*15)});x.stroke()}
    if(!seen||seen.lit!==n.lit||seen.of!==n.of||seen.not!==n.not){seen=dots?n:null;if(!home)head()}
  }
  /* The hunt's places: each point with its name, and the line round them that his homes are to be within. A name stands right of its
     point, left of it by the frame's edge, and is left out where it would lie over another: closer by there is room for both. From so far
     that a town is a thumb wide, the map's own names say enough. */
  function places(v){
    var ink=getComputedStyle(wrap),blue=ink.getPropertyValue('--blue').trim(),bg=ink.getPropertyValue('--bg').trim(),z=K.clamp(parseFloat(getComputedStyle(doc.documentElement).fontSize)/16,1,1.6),taken=[];
    (cfg.places||[]).forEach(function(pl){
      var pts=pl[2].map(function(q){var w=GK.worldOf(q[1],q[2]);return {w:w,k:GK.metresAt(w[1],0)*256}}),lim=pl[1]===null?0:pl[1]*1000;x.lineWidth=1.8;x.strokeStyle=blue;
      if(lim){x.setLineDash([7,5]);x.beginPath();pts.forEach(function(a){var pen=false;for(var i=0;i<=180;i++){var e=i*Math.PI/90,u=a.w[0]+Math.cos(e)*lim/a.k,vv=a.w[1]+Math.sin(e)*lim/a.k,
        free=pts.every(function(b){return b===a||Math.hypot(u-b.w[0],vv-b.w[1])*b.k>=lim-1}),q=free?GK.onScreen(v.e,u,vv,0):null;if(!q||q[2]<=v.e.d/8){pen=false;continue}if(pen)x.lineTo(q[0],q[1]);else x.moveTo(q[0],q[1]);pen=true}});x.stroke();x.setLineDash([])}
      pts.forEach(function(a,i){var q=GK.onScreen(v.e,a.w[0],a.w[1],0);if(q[2]<=v.e.d/8||q[0]<-200||q[0]>v.f.w+200||q[1]<-20||q[1]>v.f.h+20)return;
        x.beginPath();x.arc(q[0],q[1],6,0,7);x.fillStyle=blue;x.fill();x.strokeStyle=bg;x.lineWidth=2;x.stroke();if(v.cam.z<10.5)return;x.font='650 '+13*z+'px system-ui,-apple-system,sans-serif';x.textAlign='left';x.textBaseline='middle';x.lineWidth=4;x.lineJoin='round';
        var name=pl[2][i][0]||pl[0],n=x.measureText(name).width,l=q[0]+11+n>v.f.w-6&&q[0]-11-n>6?q[0]-11-n:q[0]+11,b=[l-3,q[1]-9*z,l+n+3,q[1]+9*z];
        if(taken.some(function(t){return t[0]<b[2]&&t[2]>b[0]&&t[1]<b[3]&&t[3]>b[1]}))return;taken.push(b);x.strokeText(name,l,q[1]);x.fillText(name,l,q[1])});
    });
  }

  // ---- round the drawing
  /* What lies over the map leaves this much of it clear: a bar across it, a sheet at its foot, a panel at its left. */
  function pads(){
    var b=root.getBoundingClientRect(),p={l:0,r:0,t:0,b:0},wide=.8*b.width;
    ['.tm-top>.filters','.tm-top>.head','.tm-vw'].forEach(function(k){var e=wrap.querySelector(k);if(!e||!e.getClientRects().length)return;var q=e.getBoundingClientRect();if(q.width>=wide)p.t=Math.max(p.t,q.bottom-b.top);else p.l=Math.max(p.l,q.right-b.left)});
    if(foot()){if(ms.offsetWidth>=wide)p.b=shut?peek():ms.offsetHeight;else p.l=Math.max(p.l,ms.getBoundingClientRect().right-b.left)}
    var c=live?null:wrap.querySelector('.tm-card');if(c&&c.offsetWidth>=wide)p.b=b.bottom-c.getBoundingClientRect().top;return p;
  }
  /* A panel at the left that comes down to the foot: the scale and the credits stand beside it. */
  function low(){var e=wrap.querySelector('.tm-vw'),b=root.getBoundingClientRect(),q=e&&e.getBoundingClientRect();return foot()?true:!!q&&q.width<.8*b.width&&q.bottom>b.bottom-64}
  /* A home counts where its dot can be seen, as the Homes side counts (place-client.ts tabFree): also under the panel, where that ends. */
  var ends=1e9;
  function ended(){var e=wrap.querySelector('.tm-vw'),was=ends;ends=low()||!e?1e9:Math.round(e.getBoundingClientRect().bottom-root.getBoundingClientRect().top);return ends!==was}
  function clearAt(c,q){return q[0]>=(q[1]>ends?0:c.l)&&q[0]<=root.clientWidth-c.r&&q[1]>=c.t&&q[1]<=root.clientHeight-c.b}
  function settle(dur){
    var p=pads();ended();btns.style.top=menu.style.top=(p.t+12)+'px';btns.classList.toggle('along',root.clientHeight-p.t-p.b<236);wrap.style.setProperty('--ms-b',p.b+'px');wrap.style.setProperty('--ms-l',(low()?p.l:0)+'px');if(!live)return;
    if(g)g.slide(p,dur||0);if(!drawing())pm.redraw();
  }
  /* The sheet at a phone's foot: its handle and its first line pull it down to that line and up again. */
  var shut=false,pull=null,still=0;
  function foot(){return getComputedStyle(ms).position==='fixed'}
  function peek(){return bd.offsetTop}
  function fold(v){shut=v&&foot();ms.classList.toggle('shut',shut);ms.style.transform=shut?'translateY('+(ms.offsetHeight-peek())+'px)':'';bd.inert=shut;grab.setAttribute('aria-expanded',String(!shut));settle(360)}
  grab.addEventListener('click',function(){if(performance.now()-still>80)fold(!shut)});
  hd.addEventListener('pointerdown',function(e){if(e.button||!foot()||ms.offsetWidth<.8*root.clientWidth)return;pull={id:e.pointerId,y:e.clientY,from:shut?ms.offsetHeight-peek():0,on:false}});
  hd.addEventListener('pointermove',function(e){
    if(!pull||e.pointerId!==pull.id)return;if(!(e.buttons&1)&&!pull.on){pull=null;return}var d=e.clientY-pull.y,y;if(!pull.on){if(Math.abs(d)<6)return;pull.on=true;ms.classList.add('drag');try{hd.setPointerCapture(e.pointerId)}catch(q){}}
    y=K.clamp(pull.from+d,0,ms.offsetHeight-peek());ms.style.transform='translateY('+y+'px)';if(g&&live){var p=pads();p.b=ms.offsetHeight-y;wrap.style.setProperty('--ms-b',p.b+'px');g.slide(p,0)}
  });
  var drop=function(e){if(!pull||e.pointerId!==pull.id)return;var q=pull,d=e.clientY-q.y;pull=null;if(!q.on)return;still=performance.now();ms.classList.remove('drag');fold(shut?d>-40:d>50)};
  hd.addEventListener('pointerup',drop);hd.addEventListener('pointercancel',drop);hd.addEventListener('click',function(e){if(performance.now()-still<80){e.preventDefault();e.stopPropagation()}},true);

  /* The layers. */
  function layers(open){menu.hidden=!open;bLay.setAttribute('aria-expanded',String(open));if(open)listed()}
  function on(k){return lay.indexOf(k)>=0}
  /* What a layer's colours mean, under its switch while it is on: the noise in five steps of one scale, the floods in the map's own three. */
  function key(k){
    if(!on(k))return '';if(k==='n')return '<div class="ms-scale" role="img" aria-label="Lightest at 55 decibels, darkest at 75 and more"><i class="n"></i><span>55 dB</span><span>75 and more</span></div>';
    return '<ul class="ms-scale">'+['a small chance, with climate change','a small chance','a medium chance'].map(function(w,i){return '<li><i class="f'+i+'"></i>'+w+'</li>'}).join(' ')+'</ul>';
  }
  function listed(){
    // A place whose spot is private is drawn on no map (pages/map.ts): its name says why it is missing.
    var far=!!g&&(on('n')||on('f'))&&g.cam.z<15.5,no=(cfg.unseen||[]).map(S.esc),without=on('p')&&no.length?'<p>Not '+(no.length>1?no.slice(0,-1).join(', ')+' and '+no[no.length-1]+': their spots are':no[0]+': its spot is')+' private.</p>':'',row=function(k,name){return '<button type="button" role="switch" class="ms-tog" data-lay="'+k+'" aria-checked="'+on(k)+'">'+name+'<i></i></button>'};
    put(menu,'<div class="ms-two" role="group" aria-label="The ground"><button type="button" data-air="" aria-pressed="'+!on('a')+'">Map</button><button type="button" data-air="a" aria-pressed="'+on('a')+'">Aerial</button></div>'
      +((cfg.places||[]).some(function(p){return p[2].length})?row('p','My places')+without:'')+row('n','Road noise')+key('n')+row('f','Rain floods')+key('f')+'<p'+(far?'':' hidden')+'>Come closer to see noise and floods.</p>');
  }
  menu.addEventListener('click',function(e){
    var b=e.target.closest&&e.target.closest('button');if(!b)return;var k=b.dataset.lay;if(k)lay=on(k)?lay.replace(k,''):lay+k;else lay=lay.replace('a','')+b.dataset.air;lay='anfp'.split('').filter(on).join('');ground();listed();g.redraw();keep();
  });
  function ground(){if(!g)return;g.layer=on('a')?'aerial':'map';g.noise=on('n');g.flood=on('f');g.loud=['--ns-lo','--ns-hi'].map(function(k){return hex(host,k).map(function(v){return v/255})})}
  // A tap beside the panel closes it and does nothing else; a finger that goes on to move the map moves it.
  doc.addEventListener('pointerdown',function(e){shutting=false;if(menu.hidden||menu.contains(e.target)||bLay.contains(e.target))return;layers(false);shutting=host.contains(e.target)},true);
  doc.addEventListener('keydown',function(e){if(e.key==='Escape'&&!menu.hidden){layers(false);bLay.focus()}});

  /* 3D: the houses in the frame leaned back, or from further off those round the home that is picked, else round the one nearest to the
     middle. 2D: while he is still where 3D brought him, back to the view he had, else straight down on what he looks at. */
  function leanBack(){
    var v=g.view(),c=v.cam,b=before,q,i,w,z;
    if(c.tilt>8){
      q=b&&landed&&GK.onScreen(v.e,landed.u,landed.v,0);if(!q||Math.abs(c.z-landed.z)>.4||Math.hypot(q[0]-v.f.x,q[1]-v.f.y)>160){g.fly({tilt:0},420);return}
      before=landed=null;g.fly({u:b.u,v:b.v,z:b.z,turn:b.turn,tilt:0,pad:pads()},900);return;
    }
    if(v.tall>.5){g.fly({tilt:52},420);return}if(home&&where(home)){goTo(home);return}
    i=middle();w=i===null?[c.u,c.v]:[P.u[i],P.v[i]];z=Math.log2(GK.metresAt(w[1],0)/(GK.whole(v.f)*.9));off(w,z);g.fly({u:w[0],v:w[1],z:z,tilt:52,pad:pads()},1200);
  }
  /* A view of the flat map with a place in the middle of the clear part. */
  function flatten(w,z,p){var W=root.clientWidth,H=root.clientHeight,c=clear(p),q=GK.onGround(GK.eye({u:w[0],v:w[1],z:z,turn:0,tilt:0},{w:W,h:H,x:p.l+c[0]/2,y:p.t+c[1]/2}),W/2,H/2),l=GK.placeOf(q[0],q[1]);return {lat:l[0],lon:l[1],z:z}}
  function everything(){
    var p=pads(),c=clear(p),v=KIT.fitAll(pm.spots.map(function(s){return [s[1],s[2]]}),{x0:24-c[0]/2,y0:24-c[1]/2,x1:c[0]/2-24,y1:c[1]/2-24},8,16),w=GK.worldOf(v.lat,v.lon);
    before=landed=null;if(drawing())g.fly({u:w[0],v:w[1],z:v.z,turn:0,tilt:0,pad:p},1100);else pm.put(flatten(w,v.z,p),500);
  }
  me.zoom=function(by){g.zoom(KIT.pressed(g.cam.z,by)-g.cam.z,undefined,undefined,260)};
  function chrome(v){
    var c=v.cam,n=Math.abs(c.turn)<.6,l=c.tilt>8,scl=root.querySelector('svg.scl'),q,h,e,s;if(bNorth.hidden!==n){if(n&&doc.activeElement===bNorth)bLean.focus();bNorth.hidden=n}if(!n)bNorth.firstChild.style.transform='rotate('+(-c.turn).toFixed(1)+'deg)';
    if(bLean.__was!==l){bLean.__was=l;bLean.textContent=l?'2D':'3D';bLean.title=l?'Look straight down':'See it in 3D';bLean.setAttribute('aria-label',bLean.title)}
    q=GK.placeOf(c.u,c.v);h=KIT.scaleSvg(q[0],c.z);if(scl&&scl.__was!==h){e=make('template');e.innerHTML=h;s=e.content.firstChild;s.__was=h;scl.replaceWith(s)}
    s=root.querySelector('.attr');h=credit(v,{lat:q[0],lon:q[1],z:c.z});if(s&&s.textContent!==h)s.textContent=h;
  }
  function credit(v,flat){
    var f={w:v.f.w,h:v.f.h},out=KIT.shown(cfg.layers[on('a')?'aerial':'map'],flat,f).map(function(s){return s.credit});
    [['n','noise'],['f','flood']].forEach(function(k){if(on(k[0]))cfg.layers[k[1]].forEach(function(s){if(KIT.tilesFor(s,flat,f).length)out.push(s.credit)})});
    if(v.tall>0)out.push('Houses and heights, Bron: Digitaal Vlaanderen, Paradigm','Bron: Grootschalig Referentie Bestand Vlaanderen, Digitaal Vlaanderen');
    return out.filter(function(s,i){return out.indexOf(s)===i}).join(', ');
  }

  // ---- the address, and the flat map told of it all
  me.words=function(){var v=g&&g.view().cam;return {sun:own?K.asWord(Math.round(day),t):'now',look:v?Math.round(v.turn)+','+Math.round(v.tilt):'',room:home&&chose&&home.rooms[room]&&home.rooms[room].key===chose?chose:'',lay:lay,back:wrap.classList.contains('from')?'1':''}};
  function view(){var v=g.view(),q=GK.onGround(v.e,v.f.w/2,v.f.h/2),l=GK.placeOf(q[0],q[1]);return {lat:l[0],lon:l[1],z:v.cam.z}}
  function keep(){if(!live)return;if(me.over)pm.told(view());pm.write()}
  /* While nothing is picked, the three moments say how many of the homes in view would have sun. */
  function counts(){
    if(home||!dots||!live)return;var d=drawing(),p=spots(),c=d?g.pad:pads(),W=root.clientWidth,H=root.clientHeight,l=d?shown.filter(function(q){return clearAt(c,q)}).map(function(q){return q[2]}):null;
    if(!l){l=[];KIT.spotsIn(pm.spots,pm.view,{x0:-W/2,y0:c.t-H/2,x1:W/2-c.r,y1:H/2-c.b},c.l?[{x0:-W/2,y0:-H/2,x1:c.l-W/2,y1:Math.min(ends,H)-H/2}]:[]).forEach(function(s){l.push(p.by[s[0]])})}
    then=K.MOMENTS.map(function(m){var s=sun(m[1],m[2]),n={lit:0,of:0,not:0};l.forEach(function(i){S.tone(p.ids[i],dots,s[0],s[1],n)});return n.lit});
    if(!d){tones(sun());var n={lit:0,of:0,not:0};l.forEach(function(i){n.lit+=p.c[3*i];n.of+=p.c[3*i+1];n.not+=p.c[3*i+2]});seen=n}head();
  }
  var later=0;
  me.drawn=function(){if(drawing())return;clearTimeout(later);later=setTimeout(function(){if(live&&!drawing()){counts();stray()}},200)};
  function drawn(v){
    if(!live&&!me.over)return;chrome(v);dotted(v);if(me.over)return;
    if((g.holes===0&&dots&&!wait&&!pm.moving)||performance.now()>until)reveal();else g.redraw();
  }
  function reveal(){
    var v=pm.view,c;if(!near&&(v.lat!==me.from.lat||v.lon!==me.from.lon||v.z!==me.from.z)){c=seat(v,0,0);g.cam.u=c.u;g.cam.v=c.v;g.cam.z=c.z}
    me.over=true;host.classList.add('up');if(near&&home){near=false;goTo(home)}else g.redraw();
  }
  /* The phone took its graphics away, as it does behind another app: the flat map, with its own dots and count, until they are back. */
  function away(){gone=true;if(!me.over)return;pm.told(view());me.over=false;me.from=pm.view;host.classList.remove('up');if(live)paint()}
  function back(){gone=false;walls();until=performance.now()+1500;if(live)update()}
  /* Houses that did not come: said over the map, with a way to ask for them again. n: how many squares of them; none said, the lot. */
  function fault(n){var is=n!==0&&live;if(note.hidden===!is)return;note.hidden=!is;if(is)speak('Some houses did not load')}
  /* The camera that shows what the flat map shows: the same place in the middle of the whole frame. */
  function seat(v,turn,tilt){var w=GK.worldOf(v.lat,v.lon),f=g.frame(),z=Math.max(7.5,v.z);return GK.held({u:0,v:0,z:z,turn:turn,tilt:Math.min(tilt,GK.lean(GK.metresAt(w[1],z)))},f,f.w/2,f.h/2,w)}
  function build(){
    var b=cfg.hold.box,a=GK.worldOf(b[3],b[0]),c=GK.worldOf(b[1],b[2]),w=GK.worldOf(pm.view.lat,pm.view.lon),q;
    try{q=new G.Ground(gl,host,{u:w[0],v:w[1],z:pm.view.z,kit:KIT,work:cfg.work,hold:[a[0],a[1],c[0],c[1]],zmin:7.5,zmax:cfg.zmax,layers:cfg.layers,hit:hit,miss:function(){pick(null)},enter:enter,fault:fault,drawn:drawn,settled:function(){if(live){keep();counts();stray()}},lost:away,again:back})}catch(e){q=null}
    if(q&&q.ok){g=q;ground()}else{host.remove();bLay.remove();bLean.remove();bNorth.remove()}
  }

  // ---- on and off
  me.on=function(id){
    var look=first&&/^(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?)$/.exec(asked.get('look')||''),c;live=true;if(!own)present();
    var h=null,key=first||home&&home.id===pm.state.tap?chose:'';if(first&&cfg.home){known[cfg.home.id]=cfg.home;h=cfg.home}else if(pm.state.tap)h=known[pm.state.tap]||null;
    if(first)build();id=id||(first?pm.near:null);var want=id||pm.state.tap;near=!!id||(first&&!!h&&!look);root.setAttribute('role','group');
    fold(shut);plane.size();set(h,key);if(!h)pm.state.tap=want;
    if(g&&!me.over){g.pad=pads();me.from=pm.view;c=seat(pm.view,look?Number(look[1]):0,look?Number(look[2]):0);['u','v','z','turn','tilt'].forEach(function(k){g.cam[k]=c[k]});until=performance.now()+1500}
    if(g){g.hold();g.start()}if(!drawing()&&near&&home){near=false;goTo(home)}
    wait=!!want&&(!home||home.id!==want);
    if(wait){var n=++asking;fetchHome(want).then(function(h){known[want]=h;if(n!==asking||!live)return;wait=false;set(h,key);if(near&&(me.over||!drawing())){near=false;goTo(h)}},function(e){wait=false;if(n!==asking)return;pm.state.tap=null;update();if(e instanceof TypeError)pm.offline()})}
    if(!dots)load();first=false;update();
  };
  /* Back to the homes: the view is turned straight, and the flat map comes up where it stands. down: how far the middle of what is
     left of the frame lies under that of now, on a phone. */
  me.off=function(was,its,down){
    live=false;halt();layers(false);asking++;root.setAttribute('role','img');if(!me.over){if(g)g.stop();return}
    // The home he looked at comes to stand clear of its card. Without one, on a phone, what stands in the middle comes down as the sheet
    // goes, by what it went up on the way in (place-client.ts turnTo); beside a panel nothing moves, the frame only got narrower.
    var c=g.view().cam,W=root.clientWidth,dur=its||W===was||Math.abs(c.turn)>.5||c.tilt>.5?420:0,to={turn:0,tilt:0},w=its&&GK.worldOf(its[0],its[1]);
    if(W!==was)g.slide(Object.assign({},g.pad,{r:g.pad.r-(was-W)}),0);if(w){to.u=w[0];to.v=w[1];to.pad=pads()}else if(W===was)to.pad={l:g.pad.l,r:g.pad.r,t:g.pad.t+down,b:g.pad.b-down};g.fly(to,dur);
    setTimeout(function(){if(live)return;me.over=false;pm.put(view());host.classList.remove('up');setTimeout(function(){if(!live)g.stop()},260)},dur?dur+40:0);
  };
  // Filters changed in place: the page brought a sheet of its own, and his stays.
  doc.addEventListener('listed',function(){var n=wrap.querySelector('.tm-vw .ms');if(n&&n!==ms)n.replaceWith(ms);wrap.classList.remove('from');then=null;if(live){settle(0);update();if(g)g.redraw()}});
  // Back from Rooms and sides, or after a while away: what was said since, and the hour it is now.
  window.addEventListener('pageshow',function(e){
    if(!e.persisted)return;known={};years={};load();if(!live||!home)return;var id=home.id,key=home.rooms[room]?home.rooms[room].key:'',n=++asking;
    fetchHome(id).then(function(h){known[id]=h;if(n===asking&&live)set(h,key)},function(){});
  });
  doc.addEventListener('visibilitychange',function(){if(!doc.hidden&&live&&!own){present();update()}});
  if(dark.addEventListener)dark.addEventListener('change',function(){plane.size();ground();if(g)g.redraw()});
  if(window.ResizeObserver){var seenSize='',ro=new ResizeObserver(function(){if(!live||pull)return;if(ended()){if(drawing())g.redraw();else me.drawn()}var p=pads(),k=[p.l,p.r,p.t,p.b,root.clientWidth,root.clientHeight,part('cal').clientWidth].join();if(k===seenSize)return;var turned=seenSize!==''&&seenSize.split(',').slice(4).join()!==k.split(',').slice(4).join();seenSize=k;if(turned||!part('cal').firstChild.width)plane.size();if(shut)fold(true);else settle(turned?0:200)});ro.observe(root);ro.observe(ms);ro.observe(wrap.querySelector('.tm-top'));ro.observe(doc.documentElement)}
  me.ground=function(){return g};
  /* Where a home's dot stands on the frame just now. */
  me.at=function(id){var o=null;shown.forEach(function(x){if(P.ids[x[2]].indexOf(id)>=0)o=[x[0],x[1]]});return o};
  pm.take(me);me.on(null);
}

function start(){var root=doc.querySelector('.tm.insun .tm-map[data-map]');if(root&&root.__pm&&!root.__sun)root.__sun=new SunMap(root,root.__pm)}
start();doc.addEventListener('shown',start);
`;

/** The whole of it: the sums of the sun and of the drawing, the sheet, and this. */
const FILE = `(function(){'use strict';var __name=function(f){return f};
var K=(${lean(String(sunKit))})(),S=(${lean(String(sheetKit))})(K);
var G=(function(){var K=(${lean(String(groundKit))})(),L=(${lean(String(lambertKit))})();\n${lean(GROUND_SOURCE)}\nreturn {Ground:Ground,K:K,L:L}})();
${lean(SUN_YEAR)}\n${lean(CLIENT)}\n})();`;
export const MAP_SUN = named('map-sun', FILE);
