// The sun map's drawing: the ground with the map's own pictures on it, the houses and trees standing on that, and the shade over all
// of it, turned and leaned back by hand. WebGL2, no library. The sums are ground-kit.ts's; the houses and the shade are made in
// ground-work.ts, beside the page. What lies over it (the homes, the calendar) is map/sun-tab.ts's.
//
// new Ground(canvas, host, o): draws in `canvas`, takes the hands on `host`, and is told by `o` which pictures there are. One picture is
// drawn when something changed, never otherwise. Null-safe where a browser has no WebGL2: `ok` is then false and nothing is drawn.

/** What each shader says of light: whether a spot of the ground, or something `h` metres over it, is in the sun now. Beyond the edge of the
 *  squares that have come nobody knows: there it is as light as this ground is on the whole (uOpen), neither sun nor shade.
 *  `beside`: the same of a wall, the shade over four metres of it taken together, or its edge would be a saw's. */
const LIGHT = `precision highp float;precision highp sampler2D;
uniform sampler2D uS;uniform vec3 uSun,uLight,uShade,uSky;uniform float uDay,uShow,uSoft,uD,uOpen;
float within(vec2 g){vec2 e=min(g,1.-g);return smoothstep(0.,uSoft,min(e.x,e.y));}
float open(vec2 g,float over){return mix(1.,mix(uOpen,smoothstep(-.3,.45,over),within(g)),uShow)*uDay;}
float lit(vec2 g,float h){return open(g,h-texture(uS,g).r);}
float beside(vec2 g,vec2 n,float h,float m){vec2 t=vec2(-n.y,-n.x)*m;g+=vec2(n.x,-n.y)*.75*m;
return open(g,h-(2.*texture(uS,g).r+texture(uS,g+t).r+texture(uS,g-t).r+texture(uS,g+2.*t).r+texture(uS,g-2.*t).r)/6.);}
vec3 haze(vec3 c){return mix(c,uSky,smoothstep(1.6,3.2,1./(gl_FragCoord.w*uD))*.5);}`;
const SHADERS: Record<string, [string, string]> = {
  // A picture of the map, lying on the ground. uTone: how much of its colour stays, what it is multiplied by, what is added, how strong;
  // below nothing, the picture says how loud it is there (loud(), below) and is drawn from uLow to uHigh.
  ground: [`precision highp float;uniform mat4 uM;uniform vec3 uGx,uGy;layout(location=0) in vec2 aP;out vec2 vT,vG;
void main(){vT=aP;vG=vec2(dot(uGx,vec3(aP,1.)),dot(uGy,vec3(aP,1.)));gl_Position=uM*vec4(aP,0.,1.);}`,
  `${LIGHT}
in vec2 vT,vG;out vec4 o;uniform sampler2D uT;uniform vec4 uTone;uniform vec3 uLow,uHigh;
void main(){vec4 t=texture(uT,vT);vec3 c=uTone.x<0.?uLow*(t.a-t.r)+uHigh*t.r:mix(vec3(dot(t.rgb,vec3(.2126,.7152,.0722))),t.rgb,uTone.x)*uTone.y+uTone.z*t.a;
c*=mix(uShade,uLight,lit(vG,0.));o=vec4(haze(c),t.a)*uTone.w;}`],
  // Roofs and walls. uO: where its square lies in the shade's grid, and what a metre is there. They sink into the ground at its edge.
  house: [`precision highp float;uniform mat4 uM;uniform vec3 uO;uniform float uRise,uSoft;layout(location=0) in vec4 aP;layout(location=1) in vec4 aN;
out vec2 vG;out vec3 vN;out float vH,vW;
void main(){vec3 p=aP.xyz/64.;vG=vec2(uO.x+p.x*uO.z,uO.y-p.y*uO.z);vH=p.z;vN=aN.xyz;vW=aN.w*127.;
vec2 e=min(vG,1.-vG);p.z*=uRise*smoothstep(0.,uSoft,min(e.x,e.y));gl_Position=uM*vec4(p,1.);}`,
  `${LIGHT}
in vec2 vG;in vec3 vN;in float vH,vW;out vec4 o;uniform vec3 uO,uRoof,uWall;
void main(){vec3 n=normalize(vN);float r=1.-step(.5,vW),d=max(dot(n,uSun),0.);
float on=(r>.5?lit(vG+vec2(n.x,-n.y)*.75*uO.z,vH+.55):beside(vG,normalize(n.xy),vH,uO.z))*smoothstep(0.,.12,d+r*.1);vec3 c=mix(uRoof,uWall,1.-r);
o=vec4(haze(mix(c*uShade*(.91+.09*n.z+.06*dot(n.xy,normalize(uSun.xy))),c*uLight*(.86+.14*d),on)),1.);}`],
  // Trees: one round shape, many times.
  tree: [`precision highp float;precision highp sampler2D;uniform mat4 uM;uniform vec3 uO;uniform float uRise,uSoft,uDay,uShow;uniform sampler2D uS;
layout(location=0) in vec3 aP;layout(location=1) in vec4 aT;out vec3 vN;out float vL;
void main(){float r=aT.w,c=min(aT.z*.43,r*1.1);vec3 p=vec3(aT.xy+aP.xy*r,aT.z-c+aP.z*c);vec2 g=vec2(uO.x+aT.x*uO.z,uO.y-aT.y*uO.z),e=min(g,1.-g);
vN=normalize(vec3(aP.xy/r,aP.z/c));vL=mix(1.,smoothstep(-.4,1.2,aT.z-textureLod(uS,g,0.).r),uShow)*uDay;p.z*=uRise*smoothstep(0.,uSoft,min(e.x,e.y));gl_Position=uM*vec4(p,1.);}`,
  `precision highp float;in vec3 vN;in float vL;out vec4 o;uniform vec3 uLeaf,uDim;
void main(){vec3 n=normalize(vN);o=vec4(mix(uDim,uLeaf,vL)*(.94+.06*n.z),1.);}`],
  // The picked home's own walls, on its floor: yellow where the sun is, grey where it is not. As in the hours that are said of them, sun
  // that comes from more than 82 degrees aside only grazes the glass and is none (house/sun/sky.py SEES).
  own: [`precision highp float;uniform mat4 uM;uniform vec3 uO;layout(location=0) in vec3 aP;layout(location=1) in vec2 aN;out vec2 vG;out vec2 vN;out float vH;
void main(){vG=vec2(uO.x+aP.x*uO.z,uO.y-aP.y*uO.z);vN=aN;vH=aP.z;gl_Position=uM*vec4(aP,1.);}`,
  `${LIGHT}
in vec2 vG,vN;in float vH;out vec4 o;uniform vec3 uO,uYes,uNo;
void main(){vec2 n=normalize(vN);float on=beside(vG,n,vH,uO.z)*smoothstep(.12,.16,dot(n,normalize(uSun.xy)));o=vec4(mix(uNo,uYes,on),1.);}`],
  // The edge of the picked home's roof: a line of `uWide` pixels to either side, drawn a little nearer than it is, so that its own roof
  // and walls do not cover it and whatever stands before it does.
  rim: [`precision highp float;uniform mat4 uM;uniform vec2 uHalf;uniform float uWide,uNear;layout(location=0) in vec3 aA;layout(location=1) in vec3 aB;layout(location=2) in vec2 aS;
void main(){vec4 a=uM*vec4(aA,1.),b=uM*vec4(aB,1.),p=aS.y<0.?a:b;vec2 d=(b.xy/b.w-a.xy/a.w)*uHalf;d=length(d)<1e-4?vec2(1.,0.):normalize(d);
p.xy+=(vec2(-d.y,d.x)*aS.x+d*aS.y)*uWide/uHalf*p.w;float A=uM[2].z/uM[2].w,B=uM[3].z-A*uM[3].w;p.z=(A+B/max(p.w-uNear,1.))*p.w;gl_Position=p;}`,
  `precision highp float;out vec4 o;uniform vec3 uInk;void main(){o=vec4(uInk,1.);}`],
};

const VIEW = `
function Ground(canvas,host,o){
  var g=this,gl=null,P={},T=new Map(),Q=new Map(),W=null,shade=null,quad=null,ball=null,own=null,white=null,ready=[],busy=0,raf=0,settle=0,tick=0,on=false,anim=null,run=null,slide=null,box=null,asked=0,told=0,due=false,boxAt=0;
  var dark=matchMedia('(prefers-color-scheme:dark)'),still=matchMedia('(prefers-reduced-motion:reduce)');
  g.cam={u:o.u,v:o.v,z:o.z,turn:0,tilt:0};g.pad={l:0,r:0,t:0,b:0};g.layer='map';g.noise=g.flood=false;g.loud=[[.86,.8,.93],[.36,.1,.53]];g.sun=[180,30];g.now=null;g.left=0;g.holes=0;

  // ---- the drawing's own things, made anew when a phone took them away
  function make(k){
    var p=gl.createProgram(),u={};SHADERS[k].forEach(function(t,i){var s=gl.createShader(i?gl.FRAGMENT_SHADER:gl.VERTEX_SHADER);gl.shaderSource(s,'#version 300 es\\n'+t);gl.compileShader(s);gl.attachShader(p,s);p['s'+i]=s});gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(k+': '+(gl.getShaderInfoLog(p.s0)||gl.getShaderInfoLog(p.s1)||gl.getProgramInfoLog(p)));
    for(var i=0,n=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i<n;i++){var a=gl.getActiveUniform(p,i).name;u[a]=gl.getUniformLocation(p,a)}P[k]={p:p,u:u};
  }
  function buffer(kind,data){var b=gl.createBuffer();gl.bindBuffer(kind,b);gl.bufferData(kind,data,gl.STATIC_DRAW);return b}
  function field(i,b,n,type,norm,every){gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,n,type,!!norm,0,0);if(every)gl.vertexAttribDivisor(i,1)}
  function setup(){
    Object.keys(SHADERS).forEach(make);
    quad=gl.createVertexArray();gl.bindVertexArray(quad);field(0,buffer(gl.ARRAY_BUFFER,new Float32Array([0,0,1,0,0,1,1,1])),2,gl.FLOAT);
    ball=[round(1),round(2)].map(function(p){return {b:buffer(gl.ARRAY_BUFFER,new Float32Array(p)),n:p.length/3}});gl.bindVertexArray(null);
    shade={t:gl.createTexture(),box:null};gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,shade.t);
    [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]].forEach(function(q){gl.texParameteri(gl.TEXTURE_2D,q[0],q[1])});
    gl.texImage2D(gl.TEXTURE_2D,0,gl.R16F,1,1,0,gl.RED,gl.HALF_FLOAT,new Uint16Array(1));
    gl.disable(gl.CULL_FACE);gl.depthFunc(gl.LEQUAL);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  }
  /* A ball of 80 faces, or of 320 for trees close by, less those that only a mole would see. */
  function round(times){
    var t=(1+Math.sqrt(5))/2,unit=function(p){var l=Math.hypot(p[0],p[1],p[2]);return p.map(function(v){return v/l})},V=[[-1,t,0],[1,t,0],[-1,-t,0],[1,-t,0],[0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],[t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1]].map(unit),out=[],mid=function(p,q){return unit([p[0]+q[0],p[1]+q[1],p[2]+q[2]])};
    var F=[[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],[1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],[3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],[4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]].map(function(f){return f.map(function(i){return V[i]})});
    while(times--)F=[].concat.apply([],F.map(function(f){var d=mid(f[0],f[1]),e=mid(f[1],f[2]),h=mid(f[2],f[0]);return [[f[0],d,h],[f[1],e,d],[f[2],h,e],[d,e,h]]}));
    F.forEach(function(f){if(Math.max(f[0][2],f[1][2],f[2][2])>-.5)f.forEach(function(p){out.push(p[0],p[1],p[2])})});return out;
  }

  // ---- the map's pictures: asked for as they are wanted, some at a time, those nearest to the middle first; the ones last looked at kept
  function key(s,z,x,y){return s.name+'/'+z+'/'+x+'/'+y}
  function wanted(s,v,z){
    var wide={},k;for(k in v.e)wide[k]=v.e[k];wide.w+=96;wide.h+=96;wide.x+=48;wide.y+=48;
    return K.pictures(wide,z===undefined?v.cam.z:z,function(z){return o.kit.tileZoom(s,z)},function(z,x,y){return o.kit.servable(s,z,x,y)});
  }
  function load(p){
    var im=p.im=new Image(),done=function(){if(p.im===im){busy--;p.im=null}};busy++;
    im.onload=function(){ready.push([p,im]);g.redraw()};im.onerror=function(){done();p.bad=performance.now();g.redraw()};im.src='/tiles/'+p.k;
  }
  /* What a view still misses. On the way somewhere that is the place it goes to, not what flies past, and first the same from three steps
     further out, which is soon there and covers the way. */
  function asks(v,stack,now,going){
    var all=[],see=function(s,t,far){var k=key(s,t[0],t[1],t[2]),p=T.get(k),n=Math.pow(2,t[0]);if(!p){p={k:k,t:null,im:null,bad:-1e9,used:0};T.set(k,p)}p.used=tick;if(p.t||now-p.bad<15000)return;g.holes++;if(!p.im)all.push([far?0:Math.hypot((t[1]+.5)/n-v.cam.u,(t[2]+.5)/n-v.cam.v),p])};
    stack.forEach(function(s){if(going)wanted(s,v,v.cam.z-3).forEach(function(t){see(s,t,true)});wanted(s,v).forEach(function(t){see(s,t)})});
    all.sort(function(a,b){return a[0]-b[0]}).forEach(function(q){if(busy<18&&!q[1].im)load(q[1])});
  }
  function put(p,im){
    if(p.im!==im)return;busy--;p.im=null;if(T.get(p.k)!==p)return;p.t=gl.createTexture();gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,p.t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,p.k.slice(0,5)==='noise'?loud(im):im);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    var an=gl.getExtension('EXT_texture_filter_anisotropic');if(an)gl.texParameterf(gl.TEXTURE_2D,an.TEXTURE_MAX_ANISOTROPY_EXT,8);
  }
  /* A picture of the noise read back to how loud it is, from 55 dB (0) to 75 and more (255) in five steps, quieter left out: the two
     regions draw it in colours of their own, and here it is drawn in one scale. */
  function loud(im){
    var c=loud.c||(loud.c=document.createElement('canvas')),x,d,D,i,k,l,known={};c.width=im.naturalWidth;c.height=im.naturalHeight;x=c.getContext('2d',{willReadFrequently:true});x.drawImage(im,0,0);d=x.getImageData(0,0,c.width,c.height);D=d.data;
    for(i=0;i<D.length;i+=4){k=D[i]<<16|D[i+1]<<8|D[i+2];l=known[k];if(l===undefined)l=known[k]=K.loudness(D[i],D[i+1],D[i+2]);if(D[i+3]<128)l=0;D[i]=l?(l-1)*63.75:0;D[i+1]=D[i+2]=0;D[i+3]=l?255:0}
    return d;
  }
  function tidy(){
    T.forEach(function(p,k){if(p.im&&tick-p.used>8&&!p.im.complete){p.im.onload=p.im.onerror=null;p.im.src='';p.im=null;busy--}if(!p.t&&!p.im&&p.used<tick)T.delete(k)});
    if(T.size<240)return;Array.from(T.values()).filter(function(p){return p.t&&p.used<tick}).sort(function(a,b){return a.used-b.used}).slice(0,T.size-200).forEach(function(p){gl.deleteTexture(p.t);T.delete(p.k)});
  }
  /* A layer on the ground: each picture the frame wants, and until it is there the one further out, or those closer in, that are. */
  function lay(v,s,tone){
    var show=new Map(),add=function(z,x,y){var p=T.get(key(s,z,x,y));if(!p||!p.t)return false;p.used=tick;show.set(z+'/'+x+'/'+y,[z,x,y,p]);return true};
    wanted(s,v).forEach(function(t){
      var z=t[0],x=t[1],y=t[2],n;if(add(z,x,y))return;for(n=1;n<8&&z-n>=0;n++)if(add(z-n,x>>n,y>>n))break;for(n=0;n<4;n++)add(z+1,2*x+(n&1),2*y+(n>>1));
    });
    var u=P.ground.u;gl.uniform4f(u.uTone,tone[0],tone[1],tone[2],tone[3]);if(tone[0]<0){gl.uniform3fv(u.uLow,g.loud[0]);gl.uniform3fv(u.uHigh,g.loud[1])}gl.activeTexture(gl.TEXTURE1);
    Array.from(show.values()).sort(function(a,b){return a[0]-b[0]}).forEach(function(t){
      var n=Math.pow(2,t[0]),q=[t[1]/n,t[2]/n,1/n,0,0,1/n];gl.uniformMatrix4fv(u.uM,false,K.matrix(v.e,q,0));over(u,q);gl.bindTexture(gl.TEXTURE_2D,t[3].t);gl.drawArrays(gl.TRIANGLE_STRIP,0,4)});
  }
  /* Where a picture lies in the shade's grid: across from the west, down from the north. */
  function over(u,q){
    var b=shade.lay;if(!b){gl.uniform3f(u.uGx,0,0,-1);gl.uniform3f(u.uGy,0,0,-1);return}
    var D=b[2]*b[5]-b[4]*b[3],S=b.size,f=function(du,dv){return [(du*b[5]-dv*b[4])/D/S,(dv*b[2]-du*b[3])/D/S]},c=f(q[0]-b[0],q[1]-b[1]),e=f(q[2],q[3]),n=f(q[4],q[5]);
    gl.uniform3f(u.uGx,e[0],n[0],c[0]);gl.uniform3f(u.uGy,-e[1],-n[1],1-c[1]);
  }

  // ---- the houses, the trees and the shade, as the builder sends them
  function worker(){
    if(W)return;W=new Worker(o.work);W.onmessage=function(e){
      var m=e.data;
      if(m.shade){if(m.n===told)asked=0;if(gl&&!gl.isContextLost()){
        gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,shade.t);gl.texImage2D(gl.TEXTURE_2D,0,gl.R16F,m.cells,m.cells,0,gl.RED,gl.HALF_FLOAT,m.shade);
        if(!shade.box||shade.box.join()!==m.box.join()){shade.box=m.box;shade.lay=K.layOf(m.box[0],m.box[1],L.toWgs,m.box[2]*256);shade.lay.size=m.box[2]*256}g.sun=m.sun;shade.open=m.open;g.redraw()}
        if(due){due=false;ask()}}
      if(m.square){square(m);g.redraw()}
      if(m.rim!==undefined){if(own&&own.n===m.of){own.rim=m.rim&&m.rim.map(function(p){return [p[0]-own.x,p[1]-own.y,p[2]]});rim();g.redraw()}}
      if(m.left!==undefined){g.left=m.left;if(o.fault)o.fault(m.left?0:m.failed)}
    };
    // A script that did not come leaves none to ask: the next want() makes it anew. One that stumbled is still there.
    W.onerror=function(e){if(e.message===undefined){W.terminate();W=box=null;asked=0}if(o.fault)o.fault()};trace();
  }
  function trace(){if(own)W.postMessage({outline:own.ring.map(function(p){return [p[0]+own.x,p[1]+own.y]}),of:own.n})}
  /* The squares that did not come, asked for again. */
  g.retry=function(){if(W)W.postMessage({retry:1});else if(g.now)want(g.now)};
  function square(m){
    if(!gl||gl.isContextLost())return;var k=m.square.join(),was=Q.get(k),q={x:m.square[0],y:m.square[1],lay:K.layOf(m.square[0],m.square[1],L.toWgs),tops:m.tops,t0:was?was.t0:performance.now(),b:[],n:m.order.length,trees:m.trees.length/4,a:gl.createVertexArray(),w:gl.createVertexArray()};
    if(was)drop(was);gl.bindVertexArray(q.a);var p=buffer(gl.ARRAY_BUFFER,m.points),n=buffer(gl.ARRAY_BUFFER,m.ways),t=buffer(gl.ARRAY_BUFFER,m.trees);
    field(0,p,4,gl.SHORT);field(1,n,4,gl.BYTE,true);q.b.push(p,n,t,buffer(gl.ELEMENT_ARRAY_BUFFER,m.order));gl.bindVertexArray(q.w);field(0,ball[0].b,3,gl.FLOAT);field(1,t,4,gl.FLOAT,false,true);gl.bindVertexArray(null);Q.set(k,q);
  }
  function drop(q){q.b.forEach(function(b){gl.deleteBuffer(b)});gl.deleteVertexArray(q.a);gl.deleteVertexArray(q.w)}
  /* The squares the frame is over: only where houses stand, so not from far off. */
  function reach(v){
    if(!v.tall){return null}var f=v.f,c=L.toLambert.apply(null,K.placeOf(v.cam.u,v.cam.v)),x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
    [[0,0],[f.w,0],[f.w,f.h],[0,f.h]].forEach(function(p){var q=L.toLambert.apply(null,K.placeOf.apply(null,K.onGround(v.e,p[0],p[1]))),dx=q[0]-c[0],dy=q[1]-c[1],k=Math.min(1,700/Math.hypot(dx,dy));
      x0=Math.min(x0,c[0]+dx*k);x1=Math.max(x1,c[0]+dx*k);y0=Math.min(y0,c[1]+dy*k);y1=Math.max(y1,c[1]+dy*k)});
    return K.squaresFor(x0-70,y0-70,x1+70,y1+70);
  }
  function want(v){
    var b=reach(v),gone=[];if(!b)return;
    if(!anim)Q.forEach(function(q,k){if(q.x<b[0]-1||q.y<b[1]-1||q.x>b[0]+b[2]||q.y>b[1]+b[2]){drop(q);Q.delete(k);gone.push(k)}});
    if(box&&b.join()===box.join()&&!gone.length)return;box=b;worker();W.postMessage({box:b,forget:gone});ask();
  }
  /* The sun's place, on the land's own grid: one question at a time, and always the newest. */
  function ask(){
    if(!W||!box)return;if(asked){due=true;return}asked=1;var lon=K.placeOf(g.cam.u,g.cam.v)[1];W.postMessage({sun:[g.want[0]-L.gridTurn(lon),g.want[1]],n:++told});
  }
  g.want=[180,30];
  g.moment=function(az,alt){g.want=[az,alt];if(alt<=0||!box)g.sun=[az-L.gridTurn(K.placeOf(g.cam.u,g.cam.v)[1]),alt];ask();g.redraw()};
  /* The home that is picked: x and y in the land's metres, its outline and its walls from there in metres, a wall as from, to, and the two heights. */
  g.home=function(h){
    var was=own;if(own&&gl){[own,own.line].forEach(function(q){if(q){gl.deleteVertexArray(q.a);gl.deleteBuffer(q.b)}})}own=null;g.redraw();if(!h||!gl)return;
    var v=[];h.walls.forEach(function(w){var dx=w[2]-w[0],dy=w[3]-w[1],l=Math.hypot(dx,dy),a=w[6],b=w[7],n=Math.max(1,Math.ceil(l/1.5));if(l<.05)return;
      for(var i=0;i<n;i++){var p=[w[0]+dx*i/n+a*.14,w[1]+dy*i/n+b*.14],q=[w[0]+dx*(i+1)/n+a*.14,w[1]+dy*(i+1)/n+b*.14];[[p,w[4]],[q,w[4]],[q,w[5]],[p,w[4]],[q,w[5]],[p,w[5]]].forEach(function(c){v.push(c[0][0],c[0][1],c[1],a,b)})}});
    own={n:h.id,x:h.x,y:h.y,lay:K.layOf(h.x/256,h.y/256,L.toWgs),ring:h.ring,rim:was&&was.n===h.id?was.rim:null,line:null,k:v.length/5,a:gl.createVertexArray(),b:null};gl.bindVertexArray(own.a);own.b=buffer(gl.ARRAY_BUFFER,new Float32Array(v));
    gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,20,0);gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,2,gl.FLOAT,false,20,12);gl.bindVertexArray(null);rim();
    if(W)trace();else worker();
  };
  /* The edge of its roof as a line to draw: six corners for each of its stretches. Until its height is known it lies on the ground. */
  function edges(){return own.rim||own.ring.map(function(p){return [p[0],p[1],0]})}
  function rim(){
    if(!own||!gl)return;if(own.line){gl.deleteVertexArray(own.line.a);gl.deleteBuffer(own.line.b);own.line=null}var P=edges(),v=[];if(P.length<3)return;
    P.forEach(function(p,i){var q=P[(i+1)%P.length];if(Math.hypot(p[0]-q[0],p[1]-q[1])<.02)return;[[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]].forEach(function(s){v.push(p[0],p[1],p[2]+.1,q[0],q[1],q[2]+.1,s[0],s[1])})});
    own.line={k:v.length/8,a:gl.createVertexArray(),b:null};gl.bindVertexArray(own.line.a);own.line.b=buffer(gl.ARRAY_BUFFER,new Float32Array(v));
    [[0,3,0],[1,3,12],[2,2,24]].forEach(function(a){gl.enableVertexAttribArray(a[0]);gl.vertexAttribPointer(a[0],a[1],gl.FLOAT,false,32,a[2])});gl.bindVertexArray(null);
  }
  /* That edge in the frame, a line of points, for whoever asks what a finger is on. */
  g.edge=function(){
    var v=g.now;if(!own||!v||!v.tall||!own.ring.length)return null;var l=own.lay,m=Math.hypot(l[2],l[3])*v.e.s*v.tall;
    return edges().map(function(p){return K.onScreen(v.e,l[0]+p[0]*l[2]+p[1]*l[4],l[1]+p[0]*l[3]+p[1]*l[5],p[2]*m)});
  };
  /* How high what stands at a place is, in metres; 0 where that is not known. */
  g.top=function(u,v){var p=L.toLambert.apply(null,K.placeOf(u,v)),q=Q.get(Math.floor(p[0]/256)+','+Math.floor(p[1]/256));return q?q.tops[Math.floor((p[1]-q.y*256)/4)*64+Math.floor((p[0]-q.x*256)/4)]/2:0};

  // ---- a picture
  g.frame=function(pad){var w=host.clientWidth||1,h=host.clientHeight||1,p=pad||g.pad;return {w:w,h:h,x:p.l+(w-p.l-p.r)/2,y:p.t+(h-p.t-p.b)/2}};
  function seen(c,f){
    var m=K.metresAt(c.v,c.z),cam={u:c.u,v:c.v,z:c.z,turn:c.turn,tilt:Math.min(c.tilt,K.lean(m))},tall=K.grown(m,f);
    return {cam:cam,f:f,m:m,tall:tall*tall*(3-2*tall),e:K.eye(cam,f)};
  }
  g.view=function(){return seen(g.cam,g.frame())};
  function mix(a,b,t){return a.map(function(v,i){return K.lerp(v,b[i],t)})}
  function draw(now){
    g.holes=0;var f=g.frame(),r=Math.min(devicePixelRatio||1,2.5,Math.sqrt(7e6/(f.w*f.h))),w=Math.round(f.w*r),h=Math.round(f.h*r);if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    var v=g.now=g.view(),dk=dark.matches,alt=g.sun[1],az=g.sun[0]*Math.PI/180,up=Math.max(alt,.5)*Math.PI/180,day=K.clamp((alt+.5)/2.5,0,1),more=false;tick++;
    for(var n=0;n<8&&ready.length;n++)put.apply(null,ready.shift());if(ready.length)more=true;
    var sky=dk?[.075,.085,.105]:mix([.80,.82,.86],[.93,.935,.925],day),light=dk?[1,1,1]:[1.02,1.02,1.02],dim=dk?[.44,.47,.55]:mix([.55,.58,.65],[.70,.735,.795],day);
    gl.viewport(0,0,w,h);gl.clearColor(sky[0],sky[1],sky[2],1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    var b=shade.box,soft=b?60/(b[2]*256):1,use=function(k){
      var p=P[k],u=p.u;gl.useProgram(p.p);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,shade.t);gl.uniform1i(u.uS,0);gl.uniform3f(u.uSun,Math.sin(az)*Math.cos(up),Math.cos(az)*Math.cos(up),Math.sin(up));
      gl.uniform1f(u.uDay,day);gl.uniform1f(u.uShow,b?v.tall:0);gl.uniform1f(u.uSoft,soft);gl.uniform1f(u.uOpen,b?shade.open:1);gl.uniform1f(u.uD,v.e.d);gl.uniform3fv(u.uSky,sky);gl.uniform3fv(u.uLight,light);gl.uniform3fv(u.uShade,dim);return u};
    // The ground: the map's pictures, then what is laid over it.
    var u=use('ground');gl.uniform1i(u.uT,1);gl.bindVertexArray(quad);gl.disable(gl.DEPTH_TEST);gl.enable(gl.BLEND);
    var air=g.layer==='aerial',at=K.placeOf(v.cam.u,v.cam.v),flat={lat:at[0],lon:at[1],z:v.cam.z};
    // Leaned back it shows more of the country than looked at from above: a layer drawn over all of what is near may still leave some out.
    var over1=(g.noise?o.layers.noise:[]).concat(g.flood?o.layers.flood:[]),end=anim?anim.end:v,base=function(v,flat){return v.cam.tilt>1?o.layers[g.layer]:o.kit.shown(o.layers[g.layer],flat,{w:f.w+64,h:f.h+64})},stack=base(v,flat);
    if(anim){at=K.placeOf(end.cam.u,end.cam.v);asks(end,base(end,{lat:at[0],lon:at[1],z:end.cam.z}).concat(over1),now,true)}else asks(v,stack.concat(over1),now);
    stack.forEach(function(s){lay(v,s,air?dk?[1,.8,0,1]:[1,1,.02,1]:dk?[0,-.56,.87,1]:[0,.957,.0416,1])});
    if(g.noise)o.layers.noise.forEach(function(s){lay(v,s,[-1,1,0,.62])});if(g.flood)o.layers.flood.forEach(function(s){lay(v,s,[1,1,0,.6])});
    gl.disable(gl.BLEND);gl.enable(gl.DEPTH_TEST);
    if(v.tall>0&&b&&Q.size){
      var seen=[];Q.forEach(function(q){var t=still.matches?1:K.clamp((now-q.t0)/380,0,1);if(t<1)more=true;q.up=1-Math.pow(1-t,3);q.o=[(q.x-b[0])/b[2],1-(q.y-b[1])/b[2],1/(b[2]*256)];if(inFrame(v,q))seen.push(q)});
      u=use('house');gl.uniform3fv(u.uRoof,dk?[.47,.48,.50]:[.902,.890,.867]);gl.uniform3fv(u.uWall,dk?[.56,.57,.59]:[.957,.949,.933]);
      seen.forEach(function(q){q.m=K.matrix(v.e,q.lay,v.tall);gl.uniformMatrix4fv(u.uM,false,q.m);gl.uniform3fv(u.uO,q.o);gl.uniform1f(u.uRise,q.up);gl.bindVertexArray(q.a);gl.drawElements(gl.TRIANGLES,q.n,gl.UNSIGNED_INT,0)});
      var leaf=ball[v.m<.3?1:0];u=use('tree');gl.uniform3fv(u.uLeaf,dk?[.315,.355,.285]:[.700,.735,.635]);gl.uniform3fv(u.uDim,dk?[.17,.195,.18]:mix([.46,.49,.46],[.575,.612,.548],day));
      seen.forEach(function(q){if(!q.trees)return;gl.uniformMatrix4fv(u.uM,false,q.m);gl.uniform3fv(u.uO,q.o);gl.uniform1f(u.uRise,q.up);gl.bindVertexArray(q.w);gl.bindBuffer(gl.ARRAY_BUFFER,leaf.b);gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);gl.drawArraysInstanced(gl.TRIANGLES,0,leaf.n,q.trees)});
      if(own&&own.k){u=use('own');gl.uniform3f(u.uYes,1,.769,.18);gl.uniform3f(u.uNo,.365,.4,.45);gl.uniformMatrix4fv(u.uM,false,K.matrix(v.e,own.lay,v.tall));
        gl.uniform3f(u.uO,(own.x/256-b[0])/b[2],1-(own.y/256-b[1])/b[2],1/(b[2]*256));gl.bindVertexArray(own.a);gl.drawArrays(gl.TRIANGLES,0,own.k)}
      if(own&&own.line&&v.tall>.12){u=use('rim');gl.uniformMatrix4fv(u.uM,false,K.matrix(v.e,own.lay,v.tall));gl.uniform2f(u.uHalf,w/2,h/2);gl.uniform1f(u.uWide,1.15*r*K.clamp((v.tall-.12)*4,0,1));gl.uniform1f(u.uNear,1.1/v.m);
        gl.uniform3fv(u.uInk,dk?[.96,.97,.98]:[.08,.094,.122]);gl.bindVertexArray(own.line.a);gl.drawArrays(gl.TRIANGLES,0,own.line.k)}
    }
    gl.bindVertexArray(null);tidy();if(o.drawn)o.drawn(v);return more;
  }
  /* Whether any of a square, with what stands on it, can be in the frame. */
  function inFrame(v,q){
    var out=[0,0,0,0],l=q.lay,m=60*Math.hypot(l[2],l[3])*v.e.s,n=0;for(var i=0;i<8;i++){var x=i&1?256:0,y=i&2?256:0,p=K.onScreen(v.e,l[0]+x*l[2]+y*l[4],l[1]+x*l[3]+y*l[5],i&4?m:0);
      if(p[2]<=v.e.d/24)return true;if(p[0]<0)out[0]++;if(p[0]>v.f.w)out[1]++;if(p[1]<0)out[2]++;if(p[1]>v.f.h)out[3]++}
    return out.indexOf(8)<0;
  }

  // ---- in motion
  g.redraw=function(){if(on&&!raf)raf=requestAnimationFrame(step)};
  function step(now){
    raf=0;if(!on)return;if(!host.isConnected){g.stop();return}
    if(slide){var s=K.clamp((now-slide.t0)/slide.ms,0,1),e=1-Math.pow(1-s,3);['l','r','t','b'].forEach(function(k){g.pad[k]=K.lerp(slide.a[k],slide.b[k],e)});if(s>=1)slide=null}
    if(anim){var q=Math.min(1,(now-anim.t0)/anim.ms);anim.f(q<0?0:q);if(q>=1)anim=null}
    // After a flick, by the clock and not by the frame: on a screen that draws slowly it goes as far, and stops as soon.
    if(run){var k=Math.exp(-Math.max(0,now-run.t)/190);run.t=now;g.cam.u+=run.u*190*(1-k);g.cam.v+=run.v*190*(1-k);run.u*=k;run.v*=k;g.hold();if(Math.hypot(run.u,run.v)*256*Math.pow(2,g.cam.z)*1000<14)run=null}
    var more=false;if(gl&&!gl.isContextLost())more=draw(now);if(anim||run||slide||more)g.redraw();
    if(now-boxAt>260){boxAt=now;if(g.now)want(anim?anim.end:g.now)}
    clearTimeout(settle);settle=setTimeout(function(){if(!on||!g.now)return;want(g.now);if(o.settled)o.settled()},anim||run||slide?400:250);
  }
  g.hold=function(){
    var c=g.cam,b=o.hold;c.z=K.clamp(c.z,o.zmin,o.zmax);c.tilt=K.clamp(c.tilt,0,65);c.turn=((c.turn%360)+540)%360-180;c.u=K.clamp(c.u,b[0],b[2]);c.v=K.clamp(c.v,b[1],b[3]);
  };
  function pin(x,y,at){var c=K.held(g.view().cam,g.frame(),x,y,at);g.cam.u=c.u;g.cam.v=c.v;g.hold();g.redraw()}
  /* To another view, easing out: u, v, z, turn, tilt and pad, whichever are given. */
  g.fly=function(to,ms){
    run=null;if(to.pad)g.slide(to.pad,ms);var a={u:g.cam.u,v:g.cam.v,z:g.cam.z,turn:g.cam.turn,tilt:g.cam.tilt},turn=to.turn===undefined?0:((to.turn-a.turn)%360+540)%360-180,z1=to.z===undefined?a.z:K.clamp(to.z,o.zmin,o.zmax),big=Math.abs(z1-a.z)>1;
    var f=function(q){var e=q>=1?1:1-Math.pow(1-q,3),z=K.lerp(a.z,z1,e),m=big&&q<1?(Math.pow(2,-z)-Math.pow(2,-a.z))/(Math.pow(2,-z1)-Math.pow(2,-a.z)):e;g.cam.z=z;
      if(to.u!==undefined){g.cam.u=K.lerp(a.u,to.u,m);g.cam.v=K.lerp(a.v,to.v,m)}if(to.tilt!==undefined)g.cam.tilt=K.lerp(a.tilt,to.tilt,e);g.cam.turn=a.turn+turn*e;g.hold()};
    if(still.matches||!ms||!on){anim=null;f(1)}else anim={t0:performance.now(),ms:ms,f:f,end:seen({u:to.u===undefined?a.u:to.u,v:to.v===undefined?a.v:to.v,z:z1,turn:a.turn+turn,tilt:to.tilt===undefined?a.tilt:to.tilt},g.frame(to.pad))};g.redraw();
  };
  /* The clear part of the frame: what lies over it opens or closes, and the camera's place goes to the middle of what is left. */
  g.slide=function(p,ms){if(still.matches||!ms||!on){slide=null;g.pad=Object.assign({},p)}else slide={t0:performance.now(),ms:ms,a:g.pad,b:p};if(slide)g.pad=Object.assign({},g.pad);g.redraw()};
  /* Closer or further, a place in the frame staying where it is. */
  g.zoom=function(by,x,y,ms){var f=g.frame(),p=x===undefined?[f.x,f.y]:[x,y],v=g.view(),at=K.onGround(v.e,p[0],p[1]),z=K.clamp(g.cam.z+by,o.zmin,o.zmax),c={u:v.cam.u,v:v.cam.v,z:z,turn:v.cam.turn,tilt:Math.min(g.cam.tilt,K.lean(K.metresAt(g.cam.v,z)))},to=K.held(c,f,p[0],p[1],at);g.fly({u:to.u,v:to.v,z:z},ms)};

  // ---- hands, as Apple's and Google's maps: one finger moves, two pinch and turn, two side by side slid up or down lean it back,
  // a double tap comes closer, a double tap that slides zooms, two fingers tapped go further out
  function hands(){
    var F=new Map(),two=null,one=null,last=null,wait=0,spin=null,at=function(e){var r=host.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]},halt=function(){anim=null;run=null};
    var ground=function(p){return K.onGround(g.view().e,p[0],p[1])},deg=function(a,b){return Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI},mid=function(a,b){return [(a[0]+b[0])/2,(a[1]+b[1])/2]};
    var begin=function(){var p=Array.from(F.values()),a=p[0],b=p[1],m=mid(a,b);two={a:a,b:b,d:Math.hypot(a[0]-b[0],a[1]-b[1])||1,r:deg(a,b),cam:Object.assign({},g.cam),g:ground(m),kind:null,moved:0,seen:{},t:performance.now()}};
    var single=function(p,o1){one=Object.assign({p:p,g:ground(p),cam:Object.assign({},g.cam),orbit:false,moved:false,twice:false,trail:[[performance.now(),p[0],p[1]]]},o1)};
    var north=function(){if(Math.abs(g.cam.turn)<7&&Math.abs(g.cam.turn)>.01)g.fly({turn:0},180)};
    host.addEventListener('contextmenu',function(e){e.preventDefault()});
    host.addEventListener('pointerdown',function(e){
      if(e.button>0&&e.button!==2||F.size>1)return;e.stopPropagation();try{host.setPointerCapture(e.pointerId)}catch(x){}halt();var p=at(e),now=performance.now();F.set(e.pointerId,p);
      if(F.size===2){one=null;clearTimeout(wait);begin();return}
      var twice=!!last&&now-last.t<290&&Math.hypot(p[0]-last.p[0],p[1]-last.p[1])<30;if(twice)clearTimeout(wait);single(p,{orbit:e.shiftKey||e.altKey||e.ctrlKey||e.button===2,twice:twice});
    });
    host.addEventListener('pointermove',function(e){
      if(!F.has(e.pointerId))return;e.stopPropagation();var p=at(e);F.set(e.pointerId,p);
      if(two&&F.size===2){
        var q=Array.from(F.values()),a=q[0],b=q[1],m=mid(a,b),d=Math.hypot(a[0]-b[0],a[1]-b[1])||1,da=[a[0]-two.a[0],a[1]-two.a[1]],db=[b[0]-two.b[0],b[1]-two.b[1]],turn=((deg(a,b)-two.r)%360+540)%360-180;
        two.moved=Math.max(two.moved,Math.hypot(da[0],da[1]),Math.hypot(db[0],db[1]));
        // A phone tells of one finger at a time: what the two mean is settled once both have moved, or one alone for a while.
        two.seen[e.pointerId]=1;if(!two.kind&&Object.keys(two.seen).length<2&&performance.now()-two.t<140)return;
        if(!two.kind){
          var up=function(q){return Math.abs(q[1])>9&&Math.abs(q[1])>Math.abs(q[0])*1.4};
          if(up(da)&&up(db)&&da[1]*db[1]>0&&Math.abs(d-two.d)<14&&Math.abs(two.a[1]-two.b[1])<130){two.kind='lean';two.y=m[1]}
          else if(Math.abs(d-two.d)>12||Math.abs(turn)>10||two.moved>16)two.kind='move';
        }
        if(two.kind==='lean'){g.cam.tilt=Math.min(two.cam.tilt,65)-(m[1]-two.y)*.32;g.hold();g.redraw()}
        if(two.kind==='move'){
          if(!two.on&&Math.abs(turn)>10){two.on=true;two.from=turn>0?10:-10}
          g.cam.z=two.cam.z+Math.log2(d/two.d);g.cam.turn=two.cam.turn-(two.on?turn-two.from:0);g.hold();pin(m[0],m[1],two.g);
        }
        return;
      }
      if(!one)return;var dx=p[0]-one.p[0],dy=p[1]-one.p[1];if(!one.moved){if(Math.hypot(dx,dy)<(e.pointerType==='mouse'?4:6))return;one.moved=true;host.classList.add('dragging')}
      if(one.twice){g.cam.z=one.cam.z+dy/100;g.hold();pin(one.p[0],one.p[1],one.g);return}
      if(one.orbit){g.cam.turn=one.cam.turn+dx*.38;g.cam.tilt=one.cam.tilt-dy*.3;g.hold();g.redraw();return}
      pin(p[0],p[1],one.g);one.trail.push([performance.now(),p[0],p[1]]);if(one.trail.length>6)one.trail.shift();
    });
    var lift=function(e){
      if(!F.has(e.pointerId))return;e.stopPropagation();var p=F.get(e.pointerId),now=performance.now(),done=e.type==='pointerup';F.delete(e.pointerId);
      if(two){
        if(F.size===1){var was=two;two=null;if(done&&!was.kind&&now-was.t<260){g.zoom(-1,undefined,undefined,260);one=null}else{if(was.on)north();single(Array.from(F.values())[0],{moved:true})}}
        return;
      }
      host.classList.remove('dragging');var h=one;one=null;if(!h||F.size)return;
      if(!h.moved&&done){
        if(h.twice){last=null;g.zoom(1,p[0],p[1],280);return}
        last={t:now,p:p};if(o.hit(p[0],p[1]))return;clearTimeout(wait);wait=setTimeout(function(){o.miss()},300);return;
      }
      if(h.orbit){north();return}
      if(!h.twice&&done){var t=h.trail[0],z=h.trail[h.trail.length-1],dt=z[0]-t[0];if(dt>15&&now-z[0]<60&&!still.matches){
        // It slows from the finger's speed, 190 ms of it in all: no further than the frame is long, however quick (as on the other side, place-client.ts fling).
        var a=ground([t[1],t[2]]),b=ground([z[1],z[2]]),quick=Math.hypot(z[1]-t[1],z[2]-t[2])/dt,k=Math.min(1,Math.max(host.clientWidth,host.clientHeight)/190/quick)/dt;
        run=quick<.25?null:{u:(a[0]-b[0])*k,v:(a[1]-b[1])*k,t:now};g.redraw()}}
    };
    host.addEventListener('pointerup',lift);host.addEventListener('pointercancel',lift);
    ['touchstart','touchmove','touchend','click','dblclick','mousedown'].forEach(function(k){host.addEventListener(k,function(e){e.stopPropagation()},{passive:true})});
    host.addEventListener('wheel',function(e){
      e.preventDefault();e.stopPropagation();halt();var p=at(e),q=ground(p),dy=e.deltaMode===1?e.deltaY*33:e.deltaMode===2?e.deltaY*400:e.deltaY,dx=e.deltaMode===1?e.deltaX*33:e.deltaX;
      if(e.shiftKey||e.altKey){g.cam.turn+=(dx||dy)*.25;g.hold();g.redraw();return}
      g.cam.z-=dy*(e.ctrlKey?.016:.0032);g.hold();pin(p[0],p[1],q);
    },{passive:false});
    // Safari's own pinch and turn on a trackpad: gestures, with no fingers.
    host.addEventListener('gesturestart',function(e){e.preventDefault();e.stopPropagation();if(!F.size){halt();spin={z:g.cam.z,turn:g.cam.turn,on:0}}});
    host.addEventListener('gesturechange',function(e){e.preventDefault();e.stopPropagation();if(!spin||F.size)return;var p=at(e),q=ground(p);g.cam.z=spin.z+Math.log2(e.scale||1);if(!spin.on&&Math.abs(e.rotation)>8)spin.on=e.rotation>0?8:-8;
      if(spin.on)g.cam.turn=spin.turn-(e.rotation-spin.on);g.hold();pin(p[0],p[1],q)});
    host.addEventListener('gestureend',function(e){e.preventDefault();e.stopPropagation();if(spin&&spin.on)north();spin=null});
    host.addEventListener('keydown',function(e){
      if(e.metaKey||e.ctrlKey||e.altKey||e.target!==host)return;var go=function(x,y){var f=g.frame(),q=K.onGround(g.view().e,f.x+x*90,f.y+y*90);g.fly({u:q[0],v:q[1]},180)},s=e.shiftKey,c=g.cam;
      var does={ArrowLeft:function(){if(s)g.fly({turn:c.turn-15},180);else go(-1,0)},ArrowRight:function(){if(s)g.fly({turn:c.turn+15},180);else go(1,0)},ArrowUp:function(){if(s)g.fly({tilt:Math.min(65,c.tilt+10)},180);else go(0,-1)},
        ArrowDown:function(){if(s)g.fly({tilt:Math.max(0,c.tilt-10)},180);else go(0,1)},'+':function(){g.zoom(1,undefined,undefined,200)},'=':function(){g.zoom(1,undefined,undefined,200)},'-':function(){g.zoom(-1,undefined,undefined,200)},Enter:o.enter}[e.key];
      if(does){e.preventDefault();does()}
    });
  }

  g.start=function(){on=true;g.redraw()};
  g.stop=function(){on=false;anim=run=slide=null;if(raf)cancelAnimationFrame(raf);raf=0;clearTimeout(settle)};
  g.end=function(){g.stop();if(W)W.terminate();W=null};
  try{gl=canvas.getContext('webgl2',{antialias:true,alpha:false,powerPreference:'high-performance'});if(gl)setup()}catch(e){gl=null;if(window.console)console.warn(String(e))}
  g.ok=!!gl;if(!gl)return;hands();
  canvas.addEventListener('webglcontextlost',function(e){e.preventDefault();if(o.lost)o.lost()});
  canvas.addEventListener('webglcontextrestored',function(){
    T.forEach(function(p){if(p.im){p.im.onload=p.im.onerror=null;p.im=null}});T.clear();ready=[];busy=0;Q.clear();own=null;setup();if(W)W.postMessage({forget:'all',again:1});asked=0;ask();if(o.again)o.again();g.redraw()});
  if(window.ResizeObserver)new ResizeObserver(function(){g.redraw()}).observe(host);
  if(dark.addEventListener)dark.addEventListener('change',g.redraw);
  g.hold();
}
`;

/** The drawing, as it is sent: the shaders and the script. It wants K (ground-kit.ts) and L (lambert.ts) beside it. */
export const GROUND_SOURCE = `var SHADERS=${JSON.stringify(SHADERS)};\n${VIEW}`;
