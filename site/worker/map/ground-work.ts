// The sun map's builder: a script of its own beside the page's (a Web Worker), so that fetching a neighbourhood, raising its houses and
// casting their shade never hold up a finger on the map. It is told which squares the frame is over and where the sun stands, and
// answers with what map/ground.ts draws: a square's houses and trees, and the shade over all of them. The sums are ground-kit.ts's.
//
// To it:    box [x, y, n]            the squares wanted, n by n from the south-west one (ground-kit.ts squaresFor)
//           sun [azimuth, height]    where the sun stands, on the land's own grid; n: the number the answer is to carry
//           outline [[x, y], ...]    a building's outline in the land's metres, to be told its roof's edge; of: whose it is
//           forget [keys] or 'all'   squares the page has let go of: they are sent again when they are wanted again
//           retry                    the squares that did not come, asked for at once
// From it:  square, points, ways, order, trees, tops     what stands in a square, once it and what its houses reach into have come
//           shade, box, cells, sun, n, open              the shade over the box, and how much of its ground the sun is on, 0 to 1
//           rim, of                                      the edge, point by point: x and y in the land's metres and its height; or null
//           left, failed                                 how many squares are still on their way, and how many did not come
//
// A square that does not come is drawn flat, and asked for again half a minute later at the soonest, when the map is moved.

import { named } from '../lib/named.ts';
import { groundKit } from './ground-kit.ts';
import { lean } from './place-client.ts';

const WORK = `
var LIVES=60,AT_ONCE=3,AGAIN=30000,FAR=3;
var kept=new Map(),box=null,sun=null,num=0,land=null,small=null,S=null,busy=0,dirty=false,shadeDue=false,timer=0,composed=-1e9,sent={},outline=null,going=false;
var key=function(x,y){return x+','+y},now=function(){return performance.now()};
function part(q,kind){
  return fetch('/tiles/'+kind+'/'+q.x+'/'+q.y,{credentials:'same-origin'}).then(function(r){
    if(r.status===404)return null;if(!r.ok)throw new Error(kind);
    return kind==='houses'?r.json():r.arrayBuffer().then(function(b){var v=K.unpacked(new Uint8Array(b),kind==='surface'?256:64);if(!v)throw new Error(kind);return v})});
}
/* One square: its heights, its ground and its houses, all three or none of it. */
function load(q){
  busy++;q.state=1;
  Promise.all([part(q,'surface'),part(q,'ground'),part(q,'houses')]).then(function(a){q.surface=a[0];q.ground=a[1];q.houses=a[2]||[];q.reach=reach(q);q.state=2}).catch(function(){q.state=3;q.at=now()})
    .then(function(){busy--;dirty=true;pump();soon()});
}
/* Which squares beside it its houses stand on too. */
function reach(q){
  var out={};q.houses.forEach(function(h){var x=0,y=0,r=h[0],a=1e9,b=-1e9,c=1e9,d=-1e9;for(var i=0;i+1<r.length;i+=2){x+=r[i];y+=r[i+1];a=Math.min(a,x);b=Math.max(b,x);c=Math.min(c,y);d=Math.max(d,y)}
    for(var j=c<0?-1:0;j<=(d>2560?1:0);j++)for(var k=a<0?-1:0;k<=(b>2560?1:0);k++)if(j||k)out[key(q.x+k,q.y+j)]=1});
  return Object.keys(out);
}
/* The squares of the box, the middle ones first. */
function wanted(){
  var out=[];if(!box)return out;var m=(box[2]-1)/2;
  for(var j=0;j<box[2];j++)for(var i=0;i<box[2];i++)out.push([key(box[0]+i,box[1]+j),box[0]+i,box[1]+j,Math.hypot(i-m,j-m)]);
  return out.sort(function(a,b){return a[3]-b[3]});
}
function pump(){
  wanted().forEach(function(w){
    var q=kept.get(w[0]);if(!q)kept.set(w[0],q={x:w[1],y:w[2],state:0,at:0});
    q.used=now();if(q.state===3&&now()-q.at>AGAIN)q.state=0;if(!q.state&&busy<AT_ONCE)load(q);
  });
  if(kept.size>LIVES)Array.from(kept.entries()).filter(function(e){return e[1].state!==1}).sort(function(a,b){return a[1].used-b[1].used}).slice(0,kept.size-LIVES).forEach(function(e){kept.delete(e[0])});
}
/* What is there is put together at once when all has come, and now and then while some is still on its way. */
function soon(){
  if(timer)return;var all=wanted().every(function(w){var q=kept.get(w[0]);return q&&q.state>1});
  timer=setTimeout(function(){timer=0;step()},all?0:Math.max(0,composed+400-now()));
}
function compose(){
  dirty=false;composed=now();land=K.landOf(box[0],box[1],box[2],function(x,y){var q=kept.get(key(x,y));return q&&q.state===2?q:null});
  small=K.coarser(land,box[2]>FAR?2:1);if(!S||S.length!==small.n*small.n)S=new Float32Array(small.n*small.n);shadeDue=true;edge();
}
function shade(){
  shadeDue=false;if(!sun||!small)return;var out=new Uint16Array(small.n*small.n),lit=0,of=0;if(sun[1]>0)K.shade(small,sun[0],sun[1],out,S);
  for(var i=3;i<out.length;i+=11){of++;if(!out[i]||out[i]&0x8000)lit++}
  postMessage({shade:out,box:[land.x,land.y,small.n*small.step/256],cells:small.n,sun:sun,n:num,open:lit/of},[out.buffer]);
}
/* The roof's edge of the building asked about, once its squares are there. */
function edge(){
  if(!outline||!land)return;var x=land.x*256,y=land.y*256,p=outline.at.map(function(q){return [q[0]-x,q[1]-y]});
  if(!p.every(function(q){return q[0]>1&&q[1]>1&&q[0]<land.n-1&&q[1]<land.n-1}))return;
  if(!outline.at.every(function(q){var s=kept.get(key(Math.floor(q[0]/256),Math.floor(q[1]/256)));return s&&s.state===2}))return;
  var rim=K.rimOf(p,land);postMessage({rim:rim&&rim.map(function(q){return [q[0]+x,q[1]+y,q[2]]}),of:outline.of});outline=null;
}
/* One thing at a time, so that a new hour never waits for a whole neighbourhood. */
function step(){
  going=false;if(!box)return;if(dirty)compose();if(shadeDue)shade();
  var W=wanted(),far=box[2]>FAR,done=function(q){return sent[key(q.x,q.y)]>=(far?1:2)},of=W.map(function(w){return kept.get(w[0])});
  var within=function(k){return W.some(function(w){return w[0]===k})},next=of.filter(function(q){return q&&q.state===2&&!done(q)&&q.reach.every(function(k){var n=kept.get(k);return !within(k)||n&&n.state>1})})[0];
  if(next){
    var m=null;try{m=K.meshOf(next.houses,next.x,next.y,land,far)}catch(e){next.state=3;next.at=now()}
    if(m){sent[key(next.x,next.y)]=far?1:2;postMessage({square:[next.x,next.y],points:m.points,ways:m.ways,order:m.order,trees:m.trees,tops:m.tops},[m.points.buffer,m.ways.buffer,m.order.buffer,m.trees.buffer,m.tops.buffer])}go();
  }
  postMessage({left:of.filter(function(q){return !q||q.state<2||q.state===2&&!done(q)}).length,failed:of.filter(function(q){return q&&q.state===3}).length});
}
var channel=new MessageChannel();channel.port1.onmessage=step;
function go(){if(!going){going=true;channel.port2.postMessage(0)}}
onmessage=function(e){
  var m=e.data;
  if(m.forget==='all')sent={};else if(m.forget)m.forget.forEach(function(k){delete sent[k]});
  if(m.sun){sun=m.sun;num=m.n;shadeDue=true}
  if(m.outline)outline={at:m.outline,of:m.of};
  if(m.box&&(!box||m.box.join()!==box.join())){box=m.box;dirty=true}
  if(m.retry)kept.forEach(function(q){if(q.state===3)q.at=-1e9});
  if(m.box||m.again||m.retry)pump();
  if(dirty)soon();else if(land){if(shadeDue)shade();edge();if(m.again)go()}
};
`;

/** The file, as it is sent. */
export const WORK_FILE = `'use strict';var __name=function(f){return f};var K=(${lean(String(groundKit))})();\n${lean(WORK)}`;
export const WORKER = named('ground', WORK_FILE);
export const WORK_PATH = WORKER.path;
