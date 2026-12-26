'use strict';
/* おとなモード。index.html の土台（cam / past / draw など）をそのまま使う。
   効果 = { g:分類, name, tip, k:つまみの名前, p:つまみの初期値, need:'pts'|'box'|'face', code:GLSL, over:上に描く関数 }
   GLSLで使えるもの: P つまみ0〜1 / uBox[8] 見つけた枠(x,y,幅,高さ) / mask(uv) 顔の範囲(r顔 g目 b口) / uEye uMouth (x,y,大きさ)
   追跡はすべて端末の中。映像はどこにも送らない。 */
(()=>{
const INK='#14121f',PAPER='#f1ebdc',RED='#ef4130',MONO='ui-monospace,Menlo,monospace';

/* ══════ 追跡：点（特徴点をつかんで追いかける） ══════ */
const small2d=()=>{const c=document.createElement('canvas');return c.getContext('2d',{willReadFrequently:true});};
const an=small2d(),fc=small2d();
let AW=0,AH=0,cur_=null,prev=null,rgba=null,tick=0,nextId=1;
let pts=[],boxes=[];
function grab(ctx,long){ // 画面に見えている構図のまま、小さく写し取る
  const asp=view.width/view.height,w=Math.round(asp>1?long:long*asp),h=Math.round(asp>1?long/asp:long),c=ctx.canvas;
  if(c.width!==w||c.height!==h){c.width=w;c.height=h;}
  const [cx,cy]=cover(srcAsp(),asp),W=src.videoWidth||src.width,H=src.videoHeight||src.height;
  ctx.setTransform(mirror?-1:1,0,0,1,mirror?w:0,0);
  ctx.drawImage(src,W*(1-cx)/2,H*(1-cy)/2,W*cx,H*cy,0,0,w,h);
  return [w,h];
}
function analyse(){
  const [w,h]=grab(an,240);rgba=an.getImageData(0,0,w,h).data;
  if(w!==AW||h!==AH){AW=w;AH=h;cur_=new Uint8Array(w*h);prev=new Uint8Array(w*h);pts=[];boxes=[];tick=0;}
  [cur_,prev]=[prev,cur_];
  for(let i=0,j=0;i<cur_.length;i++,j+=4)cur_[i]=(rgba[j]*77+rgba[j+1]*150+rgba[j+2]*29)>>8;
  tick++;
}
const R=3,S=7;
function follow(){
  for(const p of pts){
    const ox=Math.round(p.x),oy=Math.round(p.y),qx=Math.round(p.x+p.vx*.7),qy=Math.round(p.y+p.vy*.7);
    let best=1e9,bx=0,by=0;
    if(ox<R||oy<R||ox>=AW-R||oy>=AH-R){p.dead=1;continue;}
    for(let dy=-S;dy<=S;dy++)for(let dx=-S;dx<=S;dx++){
      const x=qx+dx,y=qy+dy;if(x<R||y<R||x>=AW-R||y>=AH-R)continue;
      let e=(dx*dx+dy*dy)*.6;
      for(let j=-R;j<=R&&e<best;j++){const a=(oy+j)*AW+ox,b=(y+j)*AW+x;for(let i=-R;i<=R;i++){const d=prev[a+i]-cur_[b+i];e+=d<0?-d:d;}}
      if(e<best){best=e;bx=x;by=y;}
    }
    if(best>49*20){p.dead=1;continue;}
    p.vx=bx-ox;p.vy=by-oy;p.x=bx;p.y=by;p.age++;
    p.u+=((bx+.5)/AW-p.u)*.5;p.v+=((by+.5)/AH-p.v)*.5;
    p.path.push(p.u,p.v);if(p.path.length>80)p.path.splice(0,2);
  }
  for(let i=0;i<pts.length;i++)for(let j=i+1;j<pts.length;j++)if(Math.abs(pts[i].x-pts[j].x)+Math.abs(pts[i].y-pts[j].y)<5)pts[j].dead=1;
  pts=pts.filter(p=>!p.dead);
}
function seek(max){ // 角になっている所を、画面全体から均等に拾う
  if(pts.length>max)pts.length=max;
  if(pts.length>=max||tick%4)return;
  const cs=15,c=cur_,found=[];
  for(let gy=4;gy<AH-cs;gy+=cs)for(let gx=4;gx<AW-cs;gx+=cs){
    let b=0,X=0,Y=0;
    for(let y=gy;y<gy+cs&&y<AH-4;y+=2)for(let x=gx;x<gx+cs&&x<AW-4;x+=2){
      let a=0,d=0,k=0;
      for(let j=-1;j<2;j++)for(let i=-1;i<2;i++){const o=(y+j)*AW+x+i,ix=c[o+1]-c[o-1],iy=c[o+AW]-c[o-AW];a+=ix*ix;d+=iy*iy;k+=ix*iy;}
      const r=(a+d)/2-Math.sqrt((a-d)*(a-d)/4+k*k);if(r>b){b=r;X=x;Y=y;}
    }
    if(b>900&&!pts.some(p=>Math.abs(p.x-X)+Math.abs(p.y-Y)<10))found.push([b*(.6+Math.random()*.4),X,Y]);
  }
  found.sort((a,b)=>b[0]-a[0]);
  for(const [,x,y] of found.slice(0,Math.min(12,max-pts.length)))
    pts.push({id:nextId++,x,y,vx:0,vy:0,age:0,u:(x+.5)/AW,v:(y+.5)/AH,path:[]});
}
/* ══════ 追跡：枠（色のまとまりを1つの物とみなす） ══════ */
function regions(max){
  if(tick%5===1){
    const gw=AW<AH?26:44,gh=Math.round(gw*AH/AW),n=gw*gh,col=new Float32Array(n*3),lab=new Int16Array(n).fill(-1),st=new Int32Array(n*4),out=[];
    for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){let r=0,g=0,b=0;
      for(const [i,j] of [[.25,.25],[.75,.25],[.25,.75],[.75,.75]]){const o=((((y+j)*AH/gh)|0)*AW+(((x+i)*AW/gw)|0))*4;r+=rgba[o];g+=rgba[o+1];b+=rgba[o+2];}
      col.set([r/4,g/4,b/4],(y*gw+x)*3);}
    const df=(a,b)=>Math.abs(col[a*3]-col[b*3])+Math.abs(col[a*3+1]-col[b*3+1])+Math.abs(col[a*3+2]-col[b*3+2]);
    for(let s=0;s<n;s++){if(lab[s]>=0)continue;
      let top=0,c=0,x0=gw,y0=gh,x1=0,y1=0;st[top++]=s;lab[s]=s;
      while(top){const q=st[--top],x=q%gw,y=(q/gw)|0;c++;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
        for(const [k,ok] of [[q-1,x>0],[q+1,x<gw-1],[q-gw,y>0],[q+gw,y<gh-1]])if(ok&&lab[k]<0&&df(q,k)<42&&df(s,k)<110){lab[k]=s;st[top++]=k;}}
      const w=(x1-x0+1)/gw,h=(y1-y0+1)/gh;if(c>n*.007&&w*h<.42&&w>.06&&h>.05)out.push({x:x0/gw,y:y0/gh,w,h,c});}
    out.sort((a,b)=>b.c-a.c);
    for(const b of boxes)b.ttl--;
    for(const o of out.slice(0,14)){
      let m=null,mi=.22;for(const b of boxes){const iw=Math.min(b.tx+b.tw,o.x+o.w)-Math.max(b.tx,o.x),ih=Math.min(b.ty+b.th,o.y+o.h)-Math.max(b.ty,o.y);
        if(iw>0&&ih>0){const I=iw*ih/(b.tw*b.th+o.w*o.h-iw*ih);if(I>mi){mi=I;m=b;}}}
      if(m){m.tx=o.x;m.ty=o.y;m.tw=o.w;m.th=o.h;m.ttl=5;}
      else if(boxes.length<max)boxes.push({id:nextId++,x:o.x+o.w/2,y:o.y+o.h/2,w:0,h:0,tx:o.x,ty:o.y,tw:o.w,th:o.h,ttl:5});
    }
    boxes=boxes.filter(b=>b.ttl>0).slice(0,max);
  }
  for(const b of boxes){b.x+=(b.tx-b.x)*.22;b.y+=(b.ty-b.y)*.22;b.w+=(b.tw-b.w)*.22;b.h+=(b.th-b.h)*.22;}
}
/* ══════ 追跡：顔（MediaPipe Face Mesh をこのサイト内から読み込む） ══════ */
const OVAL=[10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109],
 EYE_L=[263,249,390,373,374,380,381,382,362,398,384,385,386,387,388,466],EYE_R=[33,7,163,144,145,153,154,155,133,173,157,158,159,160,161,246],
 LIPS=[61,146,91,181,84,17,314,405,321,375,291,409,270,269,267,0,37,39,40,185];
let fm=null,fmState='',faces=[],busyFace=false,lastFace=0,mk=document.createElement('canvas').getContext('2d'),maskTex=null,maskDirty=true;
async function loadFace(){
  if(fm||fmState==='load')return;fmState='load';
  try{
    if(!window.FaceMesh)await new Promise((ok,ng)=>{const c=document.createElement('script');c.src='vendor/face_mesh/face_mesh.js';c.onload=ok;c.onerror=ng;document.head.append(c);});
    const m=new FaceMesh({locateFile:f=>'vendor/face_mesh/'+f});
    m.setOptions({maxNumFaces:2,refineLandmarks:false,minDetectionConfidence:.5,minTrackingConfidence:.5});
    m.onResults(r=>{
      const n=r.multiFaceLandmarks||[];
      faces=n.map((f,i)=>{const o=faces[i],near=o&&Math.hypot(o[1].x-f[1].x,o[1].y-f[1].y)<.12;return f.map((p,k)=>near?{x:o[k].x+(p.x-o[k].x)*.65,y:o[k].y+(p.y-o[k].y)*.65}:{x:p.x,y:p.y});});
      maskDirty=true;
    });
    await m.initialize();fm=m;fmState='ok';
  }catch(e){console.error(e);fmState='ng';}
}
function seeFace(ms){
  if(!fm||busyFace||ms-lastFace<45)return;busyFace=true;
  grab(fc,320);
  fm.send({image:fc.canvas}).catch(e=>{console.error(e);fm=null;fmState='ng';}).finally(()=>{busyFace=false;lastFace=performance.now();});
}
const mid=(f,ix)=>{let x=0,y=0;for(const i of ix){x+=f[i].x;y+=f[i].y;}return[x/ix.length,y/ix.length];};
const eyesOf=f=>{const a=view.width/view.height;return[EYE_L,EYE_R].map(e=>{const [x,y]=mid(f,e),A=f[e[0]],B=f[e[8]];return[x,y,Math.hypot((A.x-B.x)*a,A.y-B.y)*.5];});};
function poly(c,f,ix,W,H){c.beginPath();for(const i of ix)c.lineTo(f[i].x*W,f[i].y*H);c.closePath();}
function maskUp(){
  gl.activeTexture(gl.TEXTURE2);
  if(!maskTex||!gl.isTexture(maskTex)){maskTex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,maskTex);params(gl.TEXTURE_2D);maskDirty=true;}
  gl.bindTexture(gl.TEXTURE_2D,maskTex);
  if(!maskDirty)return;maskDirty=false;
  const a=view.width/view.height,w=Math.round(a>1?200:200*a),h=Math.round(a>1?200/a:200);
  mk.canvas.width=w;mk.canvas.height=h;mk.fillStyle='#000';mk.fillRect(0,0,w,h);mk.globalCompositeOperation='lighter';mk.lineJoin='round';
  for(const f of faces){poly(mk,f,OVAL,w,h);
    for(const lw of [7,4,1.5]){mk.strokeStyle='rgba(75,0,0,1)';mk.lineWidth=lw;mk.stroke();}mk.fillStyle='#f00';mk.fill(); // ふちを少しぼかす
    mk.fillStyle='#0f0';for(const e of [EYE_L,EYE_R]){poly(mk,f,e,w,h);mk.fill();}mk.fillStyle='#00f';poly(mk,f,LIPS,w,h);mk.fill();}
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,mk.canvas);
}

/* ══════ 上に描くもの（c:描画先 W,H:大きさ u:線の太さの単位） ══════ */
const label=(c,s,x,y,u,bg,fg,z=9)=>{c.font=`600 ${z*u}px ${MONO}`;const w=c.measureText(s).width+6*u;c.fillStyle=bg;c.fillRect(x,y,w,(z+5)*u);c.fillStyle=fg;c.textBaseline='top';c.fillText(s,x+3*u,y+3*u);return w;};
const hex=(n,l)=>(n>>>0).toString(16).toUpperCase().padStart(l,'0').slice(-l);
const pos=p=>`${(p.u*1000|0).toString().padStart(3,'0')},${(p.v*1000|0).toString().padStart(3,'0')}`;
function near(p,k,a){return pts.filter(q=>q!==p).map(q=>[Math.hypot((q.u-p.u)*a,q.v-p.v),q]).sort((x,y)=>x[0]-y[0]).slice(0,k);}
function delaunay(P){
  const n=P.length,V=P.concat([[-20,-20],[20,-20],[0,30]]),circ=(a,b,c)=>{
    const [ax,ay]=V[a],[bx,by]=V[b],[cx,cy]=V[c],d=2*(ax*(by-cy)+bx*(cy-ay)+cx*(ay-by))||1e-12,A=ax*ax+ay*ay,B=bx*bx+by*by,C=cx*cx+cy*cy,
    x=(A*(by-cy)+B*(cy-ay)+C*(ay-by))/d,y=(A*(cx-bx)+B*(ax-cx)+C*(bx-ax))/d;return{a,b,c,x,y,r:(ax-x)**2+(ay-y)**2};};
  let T=[circ(n,n+1,n+2)];
  for(let i=0;i<n;i++){const [x,y]=V[i],E=new Map(),K=[];
    for(const t of T){if((t.x-x)**2+(t.y-y)**2<t.r){for(const [p,q] of [[t.a,t.b],[t.b,t.c],[t.c,t.a]]){const k=p<q?p*999+q:q*999+p;E.has(k)?E.set(k,null):E.set(k,[p,q]);}}else K.push(t);}
    for(const e of E.values())if(e)K.push(circ(e[0],e[1],i));T=K;}
  return T.filter(t=>t.a<n&&t.b<n&&t.c<n);
}
const colorAt=(u,v)=>{const o=(Math.min(AH-1,Math.max(0,v*AH|0))*AW+Math.min(AW-1,Math.max(0,u*AW|0)))*4;return[rgba[o],rgba[o+1],rgba[o+2]];};
const OV={
 link(c,W,H,u){const a=W/H;
  c.strokeStyle=PAPER;c.lineWidth=.8*u;c.beginPath();
  for(const p of pts){for(const [,q] of near(p,2,a)){c.moveTo(p.u*W,p.v*H);c.lineTo(q.u*W,q.v*H);}const f=pts[(p.id*7)%pts.length];if(f&&p.id%3===0){c.moveTo(p.u*W,p.v*H);c.lineTo(f.u*W,f.v*H);}}c.stroke();
  for(const p of pts){const s=(7+p.id%5*3)*u,x=p.u*W,y=p.v*H;c.strokeRect(x-s,y-s*.7,s*2,s*1.4);if(p.id%2)label(c,pos(p),x+s,y-s*.7,u,'rgba(20,18,31,.7)',PAPER,7);}},
 tag(c,W,H,u,img){const cols=['#ffd21f','#7ff0c5','#ff8b7a'];
  for(const p of pts){const x=p.u*W,y=p.v*H,w=(34+p.id%4*12)*u,h=16*u,k=cols[p.id%3];
    c.imageSmoothingEnabled=false;const q=9*u;for(let i=0;i<3;i++){const [r,g,b]=colorAt(p.u+(i-1)*.02,p.v);c.fillStyle=`rgb(${r},${g},${b})`;c.fillRect(x+(i-1)*q*1.6-q,y+h*.5,q*1.6,q);}
    c.strokeStyle=k;c.lineWidth=1.2*u;c.strokeRect(x,y-h/2,w,h);c.fillStyle=k+'55';c.fillRect(x,y-h/2,w,h);
    c.fillStyle=k;c.beginPath();c.arc(x,y,2.6*u,0,7);c.fill();c.font=`700 ${8.5*u}px ${MONO}`;c.textBaseline='middle';c.fillStyle='#fff';c.fillText(hex(p.id*2654435761,w>50*u?7:4),x+5*u,y);}},
 trail(c,W,H,u){c.lineCap='round';c.lineJoin='round';
  for(const p of pts){const q=p.path,m=Math.hypot(p.vx,p.vy);c.strokeStyle=`hsl(${(p.id*47)%360} 95% 65%)`;c.lineWidth=(1.2+Math.min(3,m*.6))*u;c.beginPath();for(let i=0;i<q.length;i+=2)c.lineTo(q[i]*W,q[i+1]*H);c.stroke();
    c.fillStyle='#fff';c.beginPath();c.arc(p.u*W,p.v*H,2*u,0,7);c.fill();}},
 cut(c,W,H,u){for(const b of boxes){const x=b.x*W,y=b.y*H,w=b.w*W,h=b.h*H,s=9*u;c.strokeStyle=RED;c.lineWidth=2*u;c.beginPath();
    for(const [X,Y,i,j] of [[x,y,1,1],[x+w,y,-1,1],[x,y+h,1,-1],[x+w,y+h,-1,-1]]){c.moveTo(X+i*s,Y);c.lineTo(X,Y);c.lineTo(X,Y+j*s);}c.stroke();
    label(c,`${String(b.id).padStart(4,'0')} ${(b.w*100|0)}x${(b.h*100|0)}`,x,y-15*u,u,INK,PAPER,8);}},
 windows(c,W,H,u){const z=9*u;c.font=`600 ${z}px ${MONO}`;c.textBaseline='top';c.fillStyle='rgba(241,235,220,.62)';
  const L=[...pts.map(p=>`PT ${hex(p.id,4)}  X${(p.u).toFixed(4)}  Y${(p.v).toFixed(4)}  AGE ${p.age}`),...boxes.map(b=>`RG ${hex(b.id,4)}  ${b.x.toFixed(3)} ${b.y.toFixed(3)} ${b.w.toFixed(3)} ${b.h.toFixed(3)}`)];
  if(L.length)for(let y=0,i=0;y<H;y+=z*1.45,i++)c.fillText((L[(i*5+3)%L.length]+'   ').repeat(Math.ceil(W/(z*18))),4*u,y);
  for(const b of [...boxes].sort((a,b)=>b.w*b.h-a.w*a.h)){const x=b.x*W,y=b.y*H,w=b.w*W,h=b.h*H,t=17*u;c.clearRect(x,y,w,h);
    c.fillStyle=PAPER;c.fillRect(x-2*u,y-t,w+4*u,t);c.strokeStyle=PAPER;c.lineWidth=3*u;c.strokeRect(x,y,w,h);
    c.fillStyle=RED;c.beginPath();c.arc(x+8*u,y-t/2,3.6*u,0,7);c.fill();c.save();c.beginPath();c.rect(x,y-t,w,t);c.clip();c.fillStyle=INK;c.font=`700 ${9*u}px ${MONO}`;c.fillText(`gunya_${String(b.id).padStart(4,'0')}`,x+16*u,y-t+4.5*u);c.restore();c.font=`600 ${z}px ${MONO}`;c.fillStyle='rgba(241,235,220,.62)';}},
 loupe(c,W,H,u,img){const n=Math.round(2+knob*6),L=pts.filter(p=>p.age>6).sort((a,b)=>a.id-b.id).slice(0,n),r=Math.min(W,H)*(.2-n*.011);
  L.forEach((p,i)=>{const x=p.u*W,y=p.v*H,side=i%2,X=side?W-r*1.15:r*1.15,Y=H*(.16+.56*((i>>1)+.5)/Math.ceil(n/2)),s=r/3.2;
    c.strokeStyle=PAPER;c.lineWidth=1.2*u;c.beginPath();c.arc(x,y,s,0,7);c.stroke();const d=Math.hypot(X-x,Y-y)||1;c.beginPath();c.moveTo(x+(X-x)/d*s,y+(Y-y)/d*s);c.lineTo(X-(X-x)/d*r,Y-(Y-y)/d*r);c.stroke();
    c.save();c.beginPath();c.arc(X,Y,r,0,7);c.clip();c.drawImage(img,x-s,y-s,s*2,s*2,X-r,Y-r,r*2,r*2);c.restore();c.lineWidth=2.4*u;c.beginPath();c.arc(X,Y,r,0,7);c.stroke();label(c,pos(p),X-r*.5,Y+r-7*u,u,PAPER,INK,8);});},
 poly(c,W,H,u){const P=pts.map(p=>[p.u,p.v]);for(let i=0;i<=4;i++)P.push([i/4,-.001*(i+1)],[i/4+.0003,1.001+.0005*i],[-.001*(i+1),i/4+.001],[1.001+.0005*i,i/4+.002]);
  c.lineJoin='round';for(const t of delaunay(P)){const q=[P[t.a],P[t.b],P[t.c]],x=(q[0][0]+q[1][0]+q[2][0])/3,y=(q[0][1]+q[1][1]+q[2][1])/3;let r=0,g=0,b=0;
    for(const [i,j] of q){const k=colorAt(x*.55+i*.45,y*.55+j*.45),m=colorAt(x,y);r+=k[0]+m[0];g+=k[1]+m[1];b+=k[2]+m[2];}
    c.fillStyle=c.strokeStyle=`rgb(${r/6|0},${g/6|0},${b/6|0})`;c.lineWidth=.8*u;c.beginPath();for(const [i,j] of q)c.lineTo(i*W,j*H);c.closePath();c.fill();c.stroke();}},
 wire(c,W,H,u){const T=window.FACEMESH_TESSELATION||[];
  for(const f of faces){c.strokeStyle='rgba(241,235,220,.55)';c.lineWidth=.7*u;c.beginPath();for(const [a,b] of T){c.moveTo(f[a].x*W,f[a].y*H);c.lineTo(f[b].x*W,f[b].y*H);}c.stroke();
    c.strokeStyle=RED;c.lineWidth=1.8*u;for(const ix of [OVAL,EYE_L,EYE_R,LIPS]){poly(c,f,ix,W,H);c.stroke();}
    c.fillStyle=PAPER;for(let i=0;i<468;i+=6)c.fillRect(f[i].x*W-u,f[i].y*H-u,2*u,2*u);
    const e=f[454];label(c,'FACE 468pt',e.x*W+8*u,e.y*H,u,PAPER,INK,9);}},
 argus(c,W,H,u,img){const f=faces[0];if(!f)return;const E=eyesOf(f),n=Math.round(4+knob*8),cw=W/n,ch=cw*.72;
  for(let y=0,j=0;y<H;y+=ch,j++)for(let i=-1;i<=n;i++){const [ex,ey,er]=E[(i+j&1)],s=er*H*1.55,X=(i+.5+(j%2)*.5)*cw,Y=y+ch/2,w=cw*.94,h=ch*.9,k=s*2/w;
    if(j*31+i*17&1&&n<6)continue;c.save();c.beginPath();c.ellipse(X,Y,w/2,h/2,0,0,7);c.clip();c.translate(X,Y);c.rotate(Math.sin(now*1.5+i*2+j)*.18);c.drawImage(img,ex*W-s,ey*H-h*k/2,s*2,h*k,-w/2,-h/2,w,h);c.restore();}}
};

/* ══════ 効果 ══════ */
const GL=['.....|.....|.....|.....|..#..','.....|..#..|.....|..#..|.....','.....|.....|.###.|.....|.....','..#..|..#..|#####|..#..|..#..','#...#|.#.#.|..#..|.#.#.|#...#','####.|#...#|####.|#..#.|#...#','.#.#.|#####|.#.#.|#####|.#.#.','#####|#.#.#|#####|#.#.#|#####']
 .map(s=>[...s.replace(/\|/g,'')].reduce((a,x,i)=>a|(x==='#'?1<<i:0),0));
const MONOB='float v=lum(cam(uv));',INKV='vec3(.078,.07,.12)',PAPV='vec3(.945,.92,.863)';
const FXP=[
 {g:'トラッキング',name:'LINK',k:'点の数',p:.5,need:'pts',over:OV.link,tip:'特徴点を線でつなぐ',code:'vec3 c=cam(uv);return mix(vec3(lum(c)),c,.55)*.6;'},
 {g:'トラッキング',name:'TAG',k:'点の数',p:.55,need:'pts',over:OV.tag,tip:'動きを追って札をつける',code:'vec3 c=cam(uv);return mix(vec3(lum(c)),c,1.35)*1.05;'},
 {g:'トラッキング',name:'TRAIL',k:'点の数',p:.7,need:'pts',over:OV.trail,tip:'カメラを動かすと軌跡が残る',code:MONOB+'return vec3(v*v*.55);'},
 {g:'トラッキング',name:'CUT',k:'枠の数',p:.8,need:'box',over:OV.cut,tip:'見つけた物だけを切り抜く',code:`for(int i=0;i<8;i++){vec4 b=uBox[i];vec2 q=uv-b.xy;if(q.x>0.&&q.y>0.&&q.x<b.z&&q.y<b.w){vec3 c=cam(uv);return pow(mix(vec3(lum(c)),c,1.4),vec3(.85));}}return ${INKV};`},
 {g:'トラッキング',name:'NEGA',k:'枠の数',p:.8,need:'box',tip:'見つけた物の色を裏返す',code:`vec3 c=cam(uv);for(int i=0;i<8;i++){vec4 b=uBox[i];vec2 h=b.zw*.5*A,q=abs((uv-b.xy)*A-h)-h+.014;float d=length(max(q,0.))+min(max(q.x,q.y),0.)-.014;
   if(b.z>.01&&d<0.){if(d>-.004)return ${PAPV};float v=lum(cam(b.xy+b.zw*.5+(uv-b.xy-b.zw*.5)*.8)),m=float(i%4);
    return m<1.?1.-pow(cam(uv),vec3(.7)):m<2.?.5+.5*cos(6.283*(v*1.4+vec3(.0,.33,.67))):m<3.?mix(vec3(.05,.0,.3),vec3(.6,1.,1.),smoothstep(.1,.7,1.-v)):vec3(edges(uv)*2.2);}}return c;`},
 {g:'トラッキング',name:'WINDOW',k:'枠の数',p:.7,need:'both',over:OV.windows,tip:'背景の文字は本物の追跡データ',code:`for(int i=0;i<8;i++){vec4 b=uBox[i];vec2 q=uv-b.xy;if(q.x>0.&&q.y>0.&&q.x<b.z&&q.y<b.w){vec2 m=b.xy+b.zw*.5;return cam(m+(uv-m)*.86);}}return vec3(.16,.13,.42);`},
 {g:'トラッキング',name:'LOUPE',k:'ルーペの数',p:.4,need:'pts',over:OV.loupe,tip:'気になる点を拡大',code:'return cam(uv);'},
 {g:'トラッキング',name:'POLY',k:'細かさ',p:.75,need:'pts',over:OV.poly,tip:'点を結んでローポリに',code:'return cam(uv);'},
 {g:'顔',name:'WIRE',k:'暗さ',p:.6,need:'face',over:OV.wire,tip:'顔に468個の点を貼る',code:'vec3 c=cam(uv);return mix(c,vec3(lum(c))*.35,P);'},
 {g:'顔',name:'MOSAIC',k:'粗さ',p:.45,need:'face',tip:'顔だけモザイク',code:'vec2 g=mix(70.,14.,P)*A;vec2 q=(floor(uv*g)+.5)/g;return mask(q).r>.3?cam(q):cam(uv);'},
 {g:'顔',name:'SCATTER',k:'飛び散り',p:.5,need:'face',tip:'顔が粒になって飛んでいく',code:`vec2 g=68.*A;vec2 q=(floor(uv*g)+.5)/g;vec3 c=cam(uv);if(mask(q).r>.45)c=hash(floor(uv*g))<.3+P*.3?cam(q)*.35:cam(q);
   for(int i=0;i<7;i++){float n=float(i);vec2 gg=g*(1.+.22*n),id=floor(uv*gg+n*.37);float h=hash(id+n*17.),k=fract(h*7.+t*.16);if(h>.62)continue;
    vec2 d=vec2(hash(id+3.)-.5,hash(id+9.)-.62)*k*(.12+.55*P);vec2 s=(floor((uv-d/A)*gg)+.5)/gg;if(mask(s).r>.5&&k<.92)c=cam(s)*(1.1-k*.3);}return c;`},
 {g:'顔',name:'GALAXY',k:'星の数',p:.5,need:'face',tip:'顔の中が宇宙になる',code:`vec3 m=mask(uv);float f=smoothstep(.15,.85,m.r)*(1.-smoothstep(.2,.7,m.g));vec3 s=vec3(.012,.01,.03)+vec3(.12,.03,.2)*pow(.5+.5*sin(uv.x*9.+sin(uv.y*7.+t*.2)*2.),3.);
   for(int i=0;i<3;i++){float n=float(i);vec2 g=(uv*A+vec2(t*.006*(n+1.),0.))*(26.+n*22.),id=floor(g),q=fract(g)-.5;float h=hash(id+n*31.);if(h<.08+P*.4){q-=(vec2(hash(id+1.),hash(id+2.))-.5)*.5;float l=length(q),tw=.55+.45*sin(t*3.+h*90.);
    s+=mix(vec3(.6,.8,1.),vec3(1.,.8,.6),hash(id+5.))*tw*(.012/(l*l+.004)*smoothstep(.45,.0,l)*.5+smoothstep(.03,.0,min(abs(q.x),abs(q.y)))*smoothstep(.3,.0,l)*step(.93,1.-h));}}return mix(cam(uv),s,f);`},
 {g:'顔',name:'EYES',k:'大きさ',p:.6,need:'face',tip:'目と口を自動で追いかけて巨大化',code:`vec2 w=uv;for(int i=0;i<4;i++){vec3 e=uEye[i];if(e.z>0.){vec2 q=(w-e.xy)*A;float R=e.z*(2.6+4.*P),r=length(q)/R;if(r<1.)w=e.xy+q*mix(1.-P*.9,1.,r*r*(1.6-.6*r*r))/A;}}
   for(int i=0;i<2;i++){vec3 e=uMouth[i];if(e.z>0.){vec2 q=(w-e.xy)*A;float r=length(q)/(e.z*2.3);if(r<1.)w=e.xy+q*mix(1.-P*.75,1.,r*r*(1.6-.6*r*r))/A;}}return cam(w);`},
 {g:'顔',name:'ARGUS',k:'目の数',p:.45,need:'face',over:OV.argus,tip:'自分の目で画面を埋めつくす',code:'return cam(uv);'},
 {g:'顔',name:'SPOT',k:'網の粗さ',p:.4,need:'face',tip:'顔だけカラー、まわりは網点',code:`float n=mix(150.,45.,P);vec2 g=mat2(.7,.7,-.7,.7)*(uv*A)*n;float d=length(fract(g)-.5);float v=lum(cam(uv));vec3 b=mix(${INKV},${PAPV},smoothstep(-.06,.06,d-(1.-v)*.72));return mix(b,cam(uv),smoothstep(.3,.6,mask(uv).r));`},
 {g:'時間',name:'SLICE',k:'ずれの長さ',p:.8,tip:'切れはしごとに別の時間',code:`vec2 a=vec2(0.),b=vec2(1.);float h=.5;for(int i=0;i<6;i++){h=hash(a*13.+b*7.+float(i)+floor(t*.12));float s=.25+.5*hash(b*5.+a*3.+float(i));bool X=(b.x-a.x)*asp>(b.y-a.y)*(.6+h);
   if(X){float m=mix(a.x,b.x,s);if(uv.x<m)b.x=m;else a.x=m;}else{float m=mix(a.y,b.y,s);if(uv.y<m)b.y=m;else a.y=m;}if(h<.12)break;}
   vec2 e=min(uv-a,b-uv)*A;float k=hash(a+b*3.);vec3 c=past(uv+(vec2(hash(a*9.+1.),hash(b*9.))-.5)*.07*P,k*P);return mix(c,vec3(1.),step(min(e.x,e.y),.0011)*.45);`},
 {g:'時間',name:'CHRONO',k:'遅れ',p:.9,tip:'指の位置から時間が広がる',code:'return past(uv,min(1.,length((uv-T)*A)*1.5)*P);'},
 {g:'時間',name:'MOTION',k:'感度',p:.5,tip:'動いた所だけ光る',code:`vec3 o=vec3(0.);for(int i=0;i<5;i++){float a=float(i)*.12;float d=length(past(uv,a)-past(uv,a+.1));o+=smoothstep(.45-P*.38,.75-P*.4,d)*(.5+.5*cos(6.283*(float(i)*.16+vec3(.0,.35,.65))))*(1.-a);}return vec3(lum(cam(uv)))*.13+o;`},
 {g:'時間',name:'SORT',k:'しきい値',p:.5,tip:'明るい所が流れ出す',code:`float th=mix(.85,.25,P);vec3 c=cam(uv);if(lum(c)<th)return c;vec3 e=c;float s=.55+.45*hash(vec2(floor(uv.y*260.),3.));int n=0;for(int i=1;i<30;i++){vec3 k=cam(vec2(max(0.,uv.x-float(i)*.013*s),uv.y));if(lum(k)<th)break;e=k;n=i;}return mix(c,e,smoothstep(0.,5.,float(n)));`},
 {g:'印刷',name:'PAINT',k:'筆の太さ',p:.45,tip:'厚塗りの絵の具',code:`vec2 e=mix(.0015,.0062,P)/A;vec3 best=vec3(0.);float mv=9.;for(int k=0;k<4;k++){vec2 s=vec2(k%2==0?-1.:1.,k<2?-1.:1.);vec3 m=vec3(0.),q=vec3(0.);for(int y=0;y<4;y++)for(int x=0;x<4;x++){vec3 c=cam(uv+s*vec2(x,y)*e);m+=c;q+=c*c;}m/=16.;q=q/16.-m*m;float v=q.r+q.g+q.b;if(v<mv){mv=v;best=m;}}
   best=mix(vec3(lum(best)),best,1.45);return best+(lum(cam(uv-e))-lum(cam(uv+e)))*.35;`},
 {g:'印刷',name:'STIPPLE',k:'粒の大きさ',p:.4,tip:'点描',code:`float n=mix(150.,55.,P);vec2 g=uv*A*n,c=floor(g);float o=1.;for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){vec2 i=c+vec2(x,y),q=i+.5+(vec2(hash(i),hash(i+7.))-.5)*.75;float v=lum(cam(q/n/A)),r=.72*sqrt(max(0.,1.-smoothstep(.02,.95,v)));o=min(o,smoothstep(r-.09,r+.09,length(g-q)));}return mix(${INKV},${PAPV},o);`},
 {g:'印刷',name:'DITHER',k:'粗さ',p:.4,tip:'少ない色で無理やり',code:`vec2 g=floor(mix(330.,90.,P))*A,c=floor(uv*g),b=c;float m=0.,w=.5;for(int i=0;i<3;i++){vec2 q=mod(b,2.);m+=w*mod(q.x*2.+q.y*3.-q.x*q.y*4.+4.,4.)*.5;w*=.25;b=floor(b/2.);}
   vec3 k=pow(cam((c+.5)/g),vec3(.85));k=mix(vec3(lum(k)),k,1.5);return floor(k*2.+m)*.5;`},
 {g:'印刷',name:'CMYK',k:'網の粗さ',p:.4,tip:'版ずれした印刷物',code:`float n=mix(130.,38.,P);vec3 o=${PAPV};vec3 ink[4]=vec3[4](vec3(.0,.62,.85),vec3(.9,.1,.5),vec3(1.,.85,.0),vec3(.1));float an[4]=float[4](.26,1.31,.0,.785);
   for(int i=0;i<4;i++){float s=sin(an[i]),c=cos(an[i]);mat2 r=mat2(c,s,-s,c);vec2 g=r*(uv*A)*n,q=(floor(g)+.5);vec2 u=(transpose(r)*q)/n/A+float(i)*.0012;vec3 k=1.-cam(u);float b=min(k.r,min(k.g,k.b));float v=i==3?b*b*1.1:(i==0?k.r:i==1?k.g:k.b)-b*.45;float R=sqrt(max(v,0.))*.72;o*=mix(vec3(1.),ink[i],smoothstep(R+.07,R-.07,length(g-q)));}return o;`},
 {g:'印刷',name:'ASCII',k:'文字の大きさ',p:.4,tip:'映像を文字に置きかえる',code:`vec2 g=floor(mix(110.,30.,P))*A;vec2 i=floor(uv*g),f=fract(uv*g);vec3 c=cam((i+.5)/g);int n=int(clamp(pow(lum(c),.8)*9.,0.,8.));if(n==0)return ${INKV};int G[8]=int[8](${GL.join(',')});vec2 q=floor(f*6.5-.75);if(q.x<0.||q.y<0.||q.x>4.||q.y>4.)return ${INKV};
   float on=float((G[n-1]>>int(q.x+q.y*5.))&1);return mix(${INKV},c/max(.35,max(c.r,max(c.g,c.b))),on);`},
 {g:'印刷',name:'SHAPE',k:'大きさ',p:.4,tip:'明るさで形が変わる',code:`vec2 g=mix(70.,20.,P)*A;vec2 i=floor(uv*g),f=fract(uv*g)-.5;vec3 c=cam((i+.5)/g);float v=lum(c),d;if(v<.2)d=abs(length(f)-.1)-.05;else if(v<.4)d=max(abs(f.x*.7+f.y*.7)-.06,length(f)-.38);else if(v<.6)d=max(f.y-.25,max(f.x*.87-f.y*.5,-f.x*.87-f.y*.5)-.2);else if(v<.8)d=abs(length(f)-.3)-.06;else d=max(abs(f.x),abs(f.y))-.36;
   return mix(cam(uv)*.42,mix(c,${PAPV},.72),smoothstep(.04,-.04,d));`},
 {g:'印刷',name:'ARROW',k:'大きさ',p:.4,tip:'明暗の流れに矢印がならぶ',code:`float n=mix(34.,12.,P);vec3 o=cam(uv)*.8;vec2 g=uv*A*n,c=floor(g);for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){vec2 i=c+vec2(x,y),q=i+.5+(vec2(hash(i),hash(i+4.))-.5)*.6,u=q/n/A,e=vec2(.012)/A;vec2 d=vec2(lum(cam(u+vec2(e.x,0.)))-lum(cam(u-vec2(e.x,0.))),lum(cam(u+vec2(0.,e.y)))-lum(cam(u-vec2(0.,e.y))));float m=length(d);if(m<.035)continue;d/=m;vec2 p=g-q;p=vec2(dot(p,d),dot(p,vec2(-d.y,d.x)));
   float h=max(abs(p.y)-(.52-p.x)*.62,.02-p.x),s=max(abs(p.y)-.1,max(-p.x-.5,p.x-.05)),k=min(h,s);if(k<.07)o=k<.0?${PAPV}:${INKV};}return o;`},
 {g:'信号',name:'RIDGE',k:'高さ',p:.5,tip:'明るさが山脈になる',code:`float n=62.,a=.02+.13*P;float k0=ceil(uv.y*n);for(int i=11;i>=0;i--){float y0=(k0+float(i))/n;float v=(lum(cam(vec2(uv.x,y0)))+lum(cam(vec2(uv.x+.006,y0)))+lum(cam(vec2(uv.x-.006,y0))))/3.;float y=y0-v*a;if(uv.y>y-.0011){float l=smoothstep(.0022,.0008,abs(uv.y-y));return mix(${INKV}*(.6+v*.5),${PAPV}*(.35+v),l);}}return ${INKV}*.6;`},
 {g:'信号',name:'CRT',k:'走査線',p:.45,tip:'明るさで線が太る',code:`float n=mix(150.,45.,P),f=abs(fract(uv.y*n)-.5),y=(floor(uv.y*n)+.5)/n;vec3 o;for(int i=0;i<3;i++){float x=uv.x+(float(i)-1.)*.004+.002*sin(y*40.+t*5.);vec3 c=cam(vec2(x,y));float v=i==0?c.r:i==1?c.g:c.b;v=smoothstep(.05,.95,v);o[i]=smoothstep(v*.5+.04,v*.5-.06,f)*(.35+v);}return o;`},
 {g:'信号',name:'FM',k:'ゆがみ',p:.5,tip:'明るさで波の位相がずれる',code:`vec3 o;for(int i=0;i<3;i++){float v=lum(cam(uv+vec2(float(i)*.003,0.)));float s=sin(6.283*(uv.x*asp*70.+v*(1.+P*9.)+float(i)*.06)-t*2.);o[i]=smoothstep(-.1,.7,s)*(.12+v*1.1);}return o;`},
 {g:'信号',name:'CONTOUR',k:'線の数',p:.45,tip:'明るさの等高線',code:`float v=0.;for(int y=-1;y<2;y++)for(int x=-1;x<2;x++)v+=lum(cam(uv+vec2(x,y)*.006/A));v/=9.;float l=v*mix(5.,22.,P)-t*.25,w=fwidth(l),d=abs(fract(l+.5)-.5)/max(w,.0001);vec3 b=mix(vec3(.08,.07,.2),vec3(.94,.35,.25),v);return mix(b*.55,${PAPV},smoothstep(1.4,.3,d)*smoothstep(.9,.35,w));`}
];

/* ══════ つなぎこみ ══════ */
let knob=.5,hud,boxA=new Float32Array(32),eyeA=new Float32Array(12),mouthA=new Float32Array(6),values=new Map(),shownRead='';
const f=()=>FX[cur];
function ui(){
  if(hud)return;
  const c=document.createElement('canvas');c.id='hud';view.after(c);hud=c.getContext('2d');
  $('stage').insertAdjacentHTML('afterend','<div id="bar"><span id="read"></span><button id="quit">おわる</button></div><div id="tabs"></div><div id="dial"><span id="dn"></span><input id="knob" type="range" min="0" max="1" step=".01" aria-labelledby="dn"><output id="dv"></output></div>');
  for(const g of [...new Set(FXP.map(x=>x.g))]){const b=document.createElement('button');b.textContent=g;b.onclick=()=>pick(FXP.findIndex(x=>x.g===g));$('tabs').append(b);}
  $('knob').oninput=e=>{knob=+e.target.value;values.set(f(),knob);$('dv').value=Math.round(knob*100);};
  $('quit').onclick=()=>{if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;mode.leave();$('start').hidden=false;$('toast').classList.remove('on');};
}
const mode={
  enter(){ui();pro=mode;FX=FXP;cur=0;document.body.classList.add('pro');$('for').textContent='Pro';buttons();},
  leave(){pro=null;FX=KIDS;cur=0;fill=0;document.body.classList.remove('pro');$('for').textContent='for えーたん';buttons();},
  picked(i){
    const x=FX[i];knob=values.get(x)??x.p;$('knob').value=knob;$('dv').value=Math.round(knob*100);$('dn').textContent=x.k;
    [...$('tabs').children].forEach(b=>b.setAttribute('aria-pressed',b.textContent===x.g));
    hud.clearRect(0,0,hud.canvas.width,hud.canvas.height);boxes=[];
    if(x.need==='face')loadFace();
  },
  track(ms){
    const n=f().need;if(!n)return;
    if(n==='face')return seeFace(ms);
    analyse();
    if(n!=='box'){follow();seek(n==='both'?30:f().name==='LOUPE'?24:Math.round(8+knob*(f().name==='POLY'?120:62)));}
    if(n!=='pts')regions(Math.round(2+knob*6));
  },
  uniforms(u){
    maskUp();gl.uniform1i(u.uMask,2);gl.uniform1f(u.P,knob);
    if(u.uBox){boxA.fill(0);boxes.forEach((b,i)=>boxA.set([b.x,b.y,b.w,b.h],i*4));gl.uniform4fv(u.uBox,boxA);}
    if(u.uEye){eyeA.fill(0);mouthA.fill(0);const a=view.width/view.height;faces.forEach((q,i)=>{eyesOf(q).forEach((e,k)=>eyeA.set(e,(i*2+k)*3));const [x,y]=mid(q,LIPS);mouthA.set([x,y,Math.hypot((q[61].x-q[291].x)*a,q[61].y-q[291].y)*.5],i*3);});gl.uniform3fv(u.uEye,eyeA);gl.uniform3fv(u.uMouth,mouthA);}
  },
  live(){
    const c=hud.canvas;if(c.width!==view.width||c.height!==view.height){c.width=view.width;c.height=view.height;}
    hud.clearRect(0,0,c.width,c.height);mode.paint(hud,c.width,c.height);
    const n=f().need;let s=f().name;
    if(n==='face')s+=fmState==='load'?'  顔の追跡を準備中（初回は約10MB）':fmState==='ng'?'  顔の追跡を読み込めませんでした':faces.length?`  顔 ${faces.length}`:'  顔をさがしています';
    else{if(n==='pts'||n==='both')s+=`  点 ${pts.length}`;if(n==='box'||n==='both')s+=`  枠 ${boxes.length}`;}
    if(s!==shownRead)$('read').textContent=shownRead=s;
  },
  stamp(oc,w,h){if(!f().over)return;const c=document.createElement('canvas');c.width=w;c.height=h;mode.paint(c.getContext('2d'),w,h);oc.drawImage(c,0,0);}, // 写真用
  paint(c,W,H){const o=f().over;if(!o)return;c.save();o(c,W,H,Math.min(W,H)/390,view);c.restore();}
};
window.proMode=mode;
})();
