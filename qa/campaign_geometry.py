"""Keep TP-0217's independent diagonals distinguishable on the real map."""
import threading
from functools import partial
from http.server import ThreadingHTTPServer
from playwright.sync_api import sync_playwright
from browser_smoke import ROOT, Handler, open_contract

def check():
    assert (ROOT/"dist"/"index.html").is_file()
    results=ROOT/"qa"/"output"
    results.mkdir(parents=True,exist_ok=True)
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=ROOT/"dist")) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            for width,height in [(320,568),(1440,900)]:
                page=browser.new_page(viewport={"width":width,"height":height},reduced_motion="reduce")
                page.goto(f"http://127.0.0.1:{server.server_port}",wait_until="networkidle")
                open_contract(page,"TP-0217")
                info=page.locator("#map svg").evaluate("""svg => {
                    const group=svg.querySelector(":scope > g");
                    const lines=[...group.children].filter(el=>el.tagName==="path");
                    const islands=[...group.children].filter(el=>el.querySelector('path[fill="#e4d298"]'));
                    const origin=(name) => {
                       const island=islands.find(el=>el.querySelector("text").textContent===name);
                       const {e:x,f:y}=island.transform.baseVal.getItem(0).matrix;
                       return {x,y};
                    };
                    const coords=lines.map(l=>[l.getPointAtLength(0),l.getPointAtLength(l.getTotalLength())]);
                    const same=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)<.01;
                    const chord=(a,b)=>{
                       const A=origin(a), B=origin(b);
                       const i=coords.findIndex(([x,y])=>same(A,x)&&same(B,y)||same(B,x)&&same(A,y));
                       if(i<0) throw Error("Missing drawn chord "+a+" "+b);
                       return {i,A,B};
                    };
                    const d1=chord("Гавань","Яр"), d2=chord("Якорь","Маяк");
                    const hubLinks=[chord("Гавань","Рейд"),chord("Якорь","Рейд"),
                                    chord("Рейд","Яр"),chord("Рейд","Маяк")];
                    const cross=(u,v)=>u.x*v.y-u.y*v.x;
                    const minus=(u,v)=>({x:u.x-v.x,y:u.y-v.y});
                    const a=minus(d1.B,d1.A), b=minus(d2.B,d2.A), delta=minus(d2.A,d1.A);
                    const t=cross(delta,b)/cross(a,b), k=cross(delta,a)/cross(a,b);
                    if(!(t>0&&t<1&&k>0&&k<1)) throw Error("Diagonals do not cross inside");
                    const X=new DOMPoint(d1.A.x+t*a.x,d1.A.y+t*a.y);
                    const screen=svg.getScreenCTM();
                    const sx=X.matrixTransform(screen);
                    const onIsland=islands.some(el=>{
                       const shape=el.querySelector('path[fill="#e4d298"]');
                       return shape.isPointInFill(sx.matrixTransform(shape.getScreenCTM().inverse()));
                    });
                    const dist=(p,a,b)=>{
                       const d=minus(b,a), e=minus(p,a), dot=(a,b)=>a.x*b.x+a.y*b.y;
                       const t=Math.min(1,Math.max(0,dot(d,e)/dot(d,d)));
                       return Math.hypot(e.x-d.x*t,e.y-d.y*t);
                    };
                    const branchDistance=Math.min(...hubLinks.map(({A,B})=>
                       dist(sx,new DOMPoint(A.x,A.y).matrixTransform(screen),new DOMPoint(B.x,B.y).matrixTransform(screen))));
                    const labelDistance=Math.min(...islands.map(el=>{
                       const b=el.querySelector("text").getBoundingClientRect();
                       return Math.hypot(Math.max(b.left-sx.x,0,sx.x-b.right),Math.max(b.top-sx.y,0,sx.y-b.bottom));
                    }));
                    return {islands:islands.length, lanes:lines.length, onIsland, branchDistance,labelDistance};
                }""")
                assert info["islands"]==5 and info["lanes"]==6, info
                assert not info["onIsland"] and info["branchDistance"]>=12 and info["labelDistance"]>=12, (width,info)
                page.locator("#map svg").screenshot(path=results/f"tp0217-map-{width}.png")
                print(f"PASS {width}x{height}: visible X; branches and labels separate {info}")
                page.close()
            browser.close()
        server.shutdown()

if __name__=="__main__": check()
