// The sun on a home's page, in script: the picture of a room's year (pages/sun.ts). The sums are the site's own (sun-kit.ts), sent whole, so a
// picture never disagrees with the words beside it. It is a file of its own, asked for only by a page that holds a sun (lib/scripts.ts), named by
// what is in it and kept by the browser. Without it every hour has its words.

import { lean } from '../map/place-client.ts';
import { named } from './named.ts';
import { sunKit } from './sun-kit.ts';

/** What both calendars are drawn from, this page's and the sun map's (map/sun-tab.ts): a year of the sun over a place, how far it stands
 *  above a room's skyline, and the picture of that. They want K, the sums (sun-kit.ts), beside them. */
export const SUN_YEAR = `
var doc=document,DN=365,T0=5,T1=22.5,TN=211,AZ=null,AL=null,sunAt='',dark=matchMedia('(prefers-color-scheme:dark)');
var all=function(root,q){return Array.prototype.slice.call(root.querySelectorAll(q))};
var make=function(tag,cls,text){var e=doc.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e};
var low=function(t){return t.charAt(0).toLowerCase()+t.slice(1)};
var hex=function(host,name){var v=getComputedStyle(host).getPropertyValue(name).trim().slice(1);if(v.length===3)v=v.replace(/./g,'$&$&');return [0,2,4].map(function(i){return parseInt(v.slice(i,i+2),16)})};

// ---- a room's year: the months across, the hours down, yellow while the sun reaches it

// Where the sun stands, every five minutes from 5:00 to 22:30 of every day.
function stand(lat,lon){
  var key=lat.toFixed(1)+' '+lon.toFixed(1);if(sunAt===key)return;sunAt=key;AZ=new Float32Array(DN*TN);AL=new Float32Array(DN*TN);
  for(var d=0;d<DN;d++){var c=K.course(d+1,13);for(var i=0;i<TN;i++){var s=K.stands(c[0],c[1],d+1,T0+i/12,lat,lon);AZ[d*TN+i]=s[0];AL[d*TN+i]=s[1]}}
}
// How far the sun stands above a room's skyline, in degrees, smoothed a little, never across a change of the clocks.
function above(sky){
  var F=new Float32Array(DN*TN),T=new Float32Array(DN*TN),cut=[0,K.SUMMER[0]-1,K.SUMMER[1]-1,DN],p,g,d,i,q,e,v,n;
  for(p=0;p<F.length;p++)F[p]=K.clamp(K.clear(sky,AZ[p],AL[p]),-6,6);
  for(g=0;g<3;g++)for(d=cut[g];d<cut[g+1];d++)for(i=0;i<TN;i++){v=0;n=0;for(q=-4;q<=4;q++){e=d+q;if(e>=cut[g]&&e<cut[g+1]){v+=F[e*TN+i];n++}}T[d*TN+i]=v/n}
  for(d=0;d<DN;d++)for(i=0;i<TN;i++){v=0;n=0;for(q=-2;q<=2;q++)if(i+q>=0&&i+q<TN){v+=T[d*TN+i+q];n++}F[d*TN+i]=v/n}
  return F;
}
// The picture: white while the sun is down, grey while it is up and does not reach the room, yellow while it does.
function sheet(host,F,w,h){
  var c=make('canvas');c.width=w;c.height=h;var g=c.getContext('2d'),I=g.createImageData(w,h),o=I.data,s=hex(host,'--shade'),y=hex(host,'--sun');
  for(var i=0;i<w;i++){var D=Math.round(i/(w-1)*(DN-1))*TN;for(var j=0;j<h;j++){var q=j/(h-1)*(TN-1),k=Math.min(q|0,TN-2),f=q-k;
    var up=K.clamp((K.lerp(AL[D+k],AL[D+k+1],f)+.8)/.9+.5,0,1);if(!up)continue;var on=F?K.clamp(K.lerp(F[D+k],F[D+k+1],f)/.55+.5,0,1):0,p=(j*w+i)*4;
    for(var n=0;n<3;n++)o[p+n]=K.lerp(s[n],y[n],on);o[p+3]=up*255}}
  g.putImageData(I,0,0);return c;
}
`;

const CLIENT = `
var years=[];
function Year(host){
  var data=JSON.parse(host.dataset.year),rooms=data.rooms,now=0,made=[],pic=null,near=false,wide=0,tall=0;
  var pick=make('div','s-who'),cv=make('canvas'),x=cv.getContext('2d');cv.setAttribute('role','img');
  // The way to the sun map, just under it: with the room he chose here, and from a touch on the year at that day and hour.
  var go=host.parentNode.querySelector('a.s-map'),to=function(w){var u=new URL(go.href);for(var k in w)u.searchParams.set(k,w[k]);return u.pathname+u.search};
  if(rooms.length>1){pick.setAttribute('role','group');pick.setAttribute('aria-label','Whose sun');rooms.forEach(function(r,i){var b=make('button','',r.name);b.type='button';b.setAttribute('aria-pressed',String(!i));
    b.addEventListener('click',function(){now=i;if(go)go.setAttribute('href',to({room:r.room}));all(pick,'button').forEach(function(q,j){q.setAttribute('aria-pressed',String(j===i))});pic=null;paint()});pick.append(b)})}
  else pick.append(make('p','',rooms[0].name));
  var key=make('p','s-key');[['s-on','Sun'],['s-no','Shade'],['','The two steps are summer time']].forEach(function(q){key.append(make('span',q[0],q[1]),' ')});
  host.replaceChildren(pick,cv,key);
  // For who does not see the picture: when the sun is there on four days of the year, to ten minutes.
  function times(m){
    var sky=K.unpack(rooms[now].sky),day=K.dayOf(m,21),c=K.course(day,13),out=[],on=null;
    for(var i=30;i<=136;i++){var t=i/6,s=K.stands(c[0],c[1],day,t,data.lat,data.lon);if(K.clear(sky,s[0],s[1])>0){if(on)on[1]=t;else out.push(on=[t,t])}else if(on&&t-on[1]>.4)on=null}
    out=out.filter(function(q){return q[1]>q[0]}).map(function(q){return K.clock(q[0])+' to '+K.clock(q[1])});return '21 '+K.MONTHS[m]+': '+(out.join(' and ')||'none');
  }
  var size=function(){return K.clamp(parseFloat(getComputedStyle(doc.documentElement).fontSize)/16,1,1.6)};
  function picture(w,h){stand(data.lat,data.lon);return sheet(host,made[now]=made[now]||above(K.unpack(rooms[now].sky)),w,h)}
  function paint(){
    var w=host.clientWidth;if(!near||!w)return;var z=size(),r=Math.min(devicePixelRatio||1,3),L=Math.round(46*z),R=4,M=Math.round(20*z),B=Math.round(120*z),S=Math.round(22*z),H=M+B+S;
    if(wide!==w||tall!==H){pic=null;wide=w;tall=H;cv.width=Math.round(w*r);cv.height=Math.round(H*r);cv.style.height=H+'px'}
    if(!pic)pic=picture(Math.max(2,Math.round((w-L-R)*Math.min(r,2))),Math.round(B*Math.min(r,2)));
    cv.setAttribute('aria-label','The sun through the year, '+rooms[now].name.toLowerCase()+': '+low(rooms[now].say)+'. '+[11,2,5,8].map(times).join('. ')+'.');
    var X=function(d){return L+(d-1)/(DN-1)*(w-L-R)},Y=function(t){return M+(t-T0)/(T1-T0)*B},soft='rgb('+hex(host,'--soft')+')',q;
    x.setTransform(r,0,0,r,0,0);x.clearRect(0,0,w,H);x.drawImage(pic,L,M,w-L-R,B);
    x.lineWidth=1;x.strokeStyle=dark.matches?'rgba(255,255,255,.22)':'rgba(20,24,31,.2)';x.beginPath();
    [9,12,18].forEach(function(t){q=Math.round(Y(t))+.5;x.moveTo(X(1),q);x.lineTo(X(DN),q)});
    [2,5,8,11].forEach(function(m){q=Math.round(X(K.dayOf(m,1)))+.5;x.moveTo(q,M);x.lineTo(q,M+B+4)});x.stroke();
    x.font='500 '+12*z+'px system-ui,-apple-system,sans-serif';x.fillStyle=soft;x.textBaseline='middle';x.textAlign='center';
    for(var m=0;m<12;m++)x.fillText('JFMAMJJASOND'.charAt(m),X(K.dayOf(m,16)),8*z);
    x.textAlign='left';[9,12,18].forEach(function(t){x.fillText(t+':00',0,Y(t))});
    // The seasons' names, all of one size, small enough for the narrowest.
    var S4=[['Winter',0,2],['Spring',2,5],['Summer',5,8],['Autumn',8,11]].map(function(s){return [s[0],X(K.dayOf(s[1],1)),X(K.dayOf(s[2],1))]}),fit=S4.reduce(function(v,s){return Math.min(v,(s[2]-s[1]-5)/x.measureText(s[0]).width)},1);
    x.font='500 '+(12*z*fit).toFixed(1)+'px system-ui,-apple-system,sans-serif';x.textAlign='center';S4.forEach(function(s){x.fillText(s[0],(s[1]+s[2])/2,M+B+13*z)});
  }
  // It is worked out when it is about to be seen.
  if(window.IntersectionObserver)new IntersectionObserver(function(es,io){if(es.some(function(e){return e.isIntersecting})){near=true;io.disconnect();paint()}},{rootMargin:'500px'}).observe(host);else near=true;
  if(window.ResizeObserver)new ResizeObserver(function(){paint()}).observe(host);
  if(go){cv.className='s-go';cv.addEventListener('click',function(e){
    var b=cv.getBoundingClientRect(),z=size(),L=Math.round(46*z),d=K.clamp(Math.round(1+(e.clientX-b.left-L)/(b.width-L-4)*(DN-1)),1,DN),t=K.clamp(Math.round((T0+(e.clientY-b.top-Math.round(20*z))/Math.round(120*z)*(T1-T0))*6)/6,T0,T1);
    location.href=to({sun:K.asWord(d,t)})})}
  this.host=host;this.again=function(){pic=null;wide=0;paint()};paint();
}

// ---- what is on the page now, and what is put on it later
function init(){
  years=years.filter(function(y){return y.host.isConnected});
  all(doc,'[data-sun] [data-year]').forEach(function(h){if(!h._sun){h._sun=1;years.push(new Year(h))}});
}
init();['shown','listed','swapped'].forEach(function(n){doc.addEventListener(n,init)});
var turned=function(){years.forEach(function(y){y.again()})};if(dark.addEventListener)dark.addEventListener('change',turned);
/* Its building was pointed out: the home's own page, kept whole by the browser, is then older than what is kept of it. */
doc.addEventListener('submit',function(e){var on=e.target.closest&&e.target.closest('.rs[data-of]');if(on)try{sessionStorage.setItem('sun:'+on.dataset.of,String(Date.now()))}catch(x){}});
/* A touch that was still on its way when the page of its rooms was left has been kept (lib/html.ts LIVE): the home's part is drawn anew, and
   nothing else on the page moves. Not under a finger that is down. */
doc.addEventListener('late',function(e){
  var mine=function(root){return all(root,'.sun[data-of]').filter(function(s){return s.dataset.of===e.detail})[0]};
  if(mine(doc))fetch(location.href,{credentials:'same-origin',cache:'no-store'}).then(function(r){return r.ok?r.text():''}).then(function put(h){
    var t=doc.createElement('template'),now=mine(doc),then;if(now&&now.matches(':active')){setTimeout(function(){put(h)},200);return}
    t.innerHTML=h;then=mine(t.content);if(now&&then){now.replaceWith(then);init()}
  }).catch(function(){});
});
/* Back on a page the browser had kept whole: when a room was set since, it is asked for again. */
var born=Date.now();addEventListener('pageshow',function(e){
  if(!e.persisted)return;var stale=all(doc,'.sun[data-of]').some(function(s){try{return Number(sessionStorage.getItem('sun:'+s.dataset.of))>born}catch(x){return false}});if(stale)location.reload();
});
`;

/** The file, as it is sent. `__name` is the bundler's helper for function names, which the kit's source calls once it is bundled. */
export const SUN_FILE = `(function(){'use strict';var __name=function(f){return f};var K=(${lean(String(sunKit))})();\n${lean(SUN_YEAR)}\n${lean(CLIENT)}\n})();`;

export const SUN_SCRIPT = named('sun', SUN_FILE);
