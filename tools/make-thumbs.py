"""ボタンの絵 thumbs.jpg を作り直す。index.html の FX を変えたら実行する。
   pip install playwright && playwright install chromium && python3 tools/make-thumbs.py"""
import base64, functools, http.server, pathlib, threading
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent.parent
H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(root))
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
JS = r"""()=>{
  const S=132,W=400,c=document.createElement('canvas');c.width=c.height=W;const g=c.getContext('2d');
  const face=dx=>{
    g.fillStyle='#48b6c9';g.fillRect(0,0,W,W);g.fillStyle='#2f97ab';
    for(let y=0;y<W;y+=50)for(let x=(y/50%2)*25;x<W;x+=50){g.beginPath();g.arc(x,y,7,0,7);g.fill();}
    g.save();g.translate(200+dx,0);
    const e=(x,y,a,b,f)=>{g.fillStyle=f;g.beginPath();g.ellipse(x,y,a,b,0,0,7);g.fill();};
    g.fillStyle='#ef4130';g.beginPath();g.roundRect(-105,318,210,120,50);g.fill();
    e(0,185,132,150,'#3b2620');e(-112,215,24,30,'#f0b98d');e(112,215,24,30,'#f0b98d');e(0,215,112,126,'#ffd0a6');
    g.fillStyle='#3b2620';g.beginPath();g.moveTo(-114,185);g.quadraticCurveTo(-90,75,0,78);g.quadraticCurveTo(90,75,114,185);g.quadraticCurveTo(40,120,-20,150);g.quadraticCurveTo(-70,150,-114,185);g.fill();
    for(const x of [-44,44]){e(x,212,25,27,'#fff');e(x,214,13,15,'#1d1a33');e(x+5,208,5,5,'#fff');e(x*1.65,262,17,11,'#ff9f8a');}
    e(0,246,9,7,'#e8a57c');g.fillStyle='#a3221c';g.beginPath();g.arc(0,272,38,0,Math.PI);g.fill();e(0,300,19,9,'#ff8f8f');
    g.restore();
  };
  mirror=false;src=c;now=1.1;touch={x:.5,y:.5};view.width=view.height=S;
  const rows=Math.ceil(FX.length/6),o=document.createElement('canvas');o.width=S*6;o.height=S*rows;const k=o.getContext('2d');
  face(0);upload();sizeHistory(1);
  for(let i=0;i<N;i++){face(75*Math.sin((N-1-i)/N*5));upload();pushHistory();}
  FX.forEach((f,i)=>{draw(prog(i),S,S,true);k.drawImage(view,i%6*S,Math.floor(i/6)*S);if(gl.getError())throw Error(f.name);});
  return o.toDataURL('image/jpeg',.85);
}"""
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    g = b.new_page(); g.goto(f'http://127.0.0.1:{srv.server_port}/')
    (root / 'thumbs.jpg').write_bytes(base64.b64decode(g.evaluate(JS).split(',')[1]))
    b.close()
print('thumbs.jpg OK')
