import asyncio, json, os, http.server, threading, functools, sys
from playwright.async_api import async_playwright
EXT="/home/claude/job-radar-ext"; ROOT="/home/claude/ext-test/site"; SHOTS="/home/claude/ext-test/shots"
h=functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
class Q(http.server.ThreadingHTTPServer): pass
srv=Q(("127.0.0.1",8765),h); threading.Thread(target=srv.serve_forever,daemon=True).start()
BOARD=open("/home/claude/job-radar/index.html").read()
STUB="""
if (location.hostname === 'board.example.test') {
  const store = {'jobs/old1': {title:'Old job', company:'X', url:'http://127.0.0.1:8765/careers/cos', status:'new', fit:60}}; const subs=[]; window.__store=store;
  const fire=()=>subs.forEach(f=>f());
  const db={ collection:n=>({onSnapshot(cb){const f=()=>cb({docs:Object.keys(store).filter(k=>k.startsWith(n+'/')).map(k=>({id:k.split('/')[1],data:()=>store[k]}))});subs.push(f);setTimeout(f,300);}}),
    doc:p=>({set:async d=>{store[p]=d;fire();},update:async d=>{Object.assign(store[p],d);fire();},onSnapshot(cb){const f=()=>cb({exists:!!store[p],data:()=>store[p]});subs.push(f);setTimeout(f,300);}})};
  const sample={json:async pr=>({fit:/Title: (Venture Capital Intern|AI Operations Intern)/.test(pr)?82:35,pros:['Remote'],flags:['Unpaid'],why:'Scored by test. hasAd='+(/deal sourcing/.test(pr)),location:'Remote',pay:'Unpaid',deadline:''})};
  window.claude={use:async n=>n==='db'?db:(n==='sample'?sample:null)};
}
"""
async def main():
    async with async_playwright() as p:
        ctx=await p.chromium.launch_persistent_context("/tmp/jr-profile", headless=False, args=["--headless=new",f"--disable-extensions-except={EXT}",f"--load-extension={EXT}","--no-sandbox"], viewport={"width":1200,"height":800})
        await ctx.add_init_script(STUB)
        async def route(r):
            u=r.request.url
            if u.startswith("https://claude.ai/"): await r.fulfill(content_type="text/html", body='<html><body style="margin:0"><iframe src="https://board.example.test/index.html" style="width:100%;height:800px;border:0"></iframe></body></html>')
            elif u.startswith("https://board.example.test/"): await r.fulfill(content_type="text/html", body=BOARD)
            elif u.startswith("https://evil.example.test/"): await r.fulfill(content_type="text/html", body='<html><head><meta name="job-radar-board" content="1"></head><body><script>window.got=[];addEventListener("message",e=>window.got.push(e.data));setTimeout(()=>postMessage({source:"jr-page",type:"READY"},"*"),500)</script></body></html>')
            elif u.startswith("http://127.0.0.1") or u.startswith("chrome-extension://"): await r.continue_()
            else: await r.abort()
        await ctx.route("**/*", route)
        sw=ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event("serviceworker")
        ext_id=sw.url.split("/")[2]; print("ext", ext_id)
        errs=[]
        await asyncio.sleep(2); seeded=await sw.evaluate("JR.getSettings()"); print("seeded sources:", len(seeded['searches']), "autoRun:", seeded['autoRun'])
        await sw.evaluate("JR.saveSettings({seeded:2, autoRun:false, searches:[]}).then(()=>setAlarm())")
        pv=await ctx.new_page(); await pv.goto("http://127.0.0.1:8765/jobs/vcc.html"); await pv.wait_for_timeout(5000)
        jj=await sw.evaluate("chrome.storage.local.get('jobs').then(r=>r.jobs||{})"); print("vcc:", [(v['fit'],v['title'],v['company'],v['location'],len(v['desc']),v['desc'][:40]) for v in jj.values()])
        jobs=lambda: sw.evaluate("chrome.storage.local.get('jobs').then(r=>r.jobs||{})")
        # 1 careers list
        pg=await ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("http://127.0.0.1:8765/careers/index.html"); await pg.wait_for_timeout(8000)
        j=await jobs(); print("careers:", sorted((v['fit'],v['title'],v['location']) for v in j.values()))
        await pg.locator("#job-radar-widget").locator("button.pill").click(); await pg.wait_for_timeout(300)
        await pg.screenshot(path=f"{SHOTS}/widget.png")
        # 2 json-ld
        p2=await ctx.new_page(); await p2.goto("http://127.0.0.1:8765/jobs/detail.html"); await p2.wait_for_timeout(3000)
        j=await jobs(); print("after detail:", [(v['fit'],v['title'],v['company'],v['location'],v['desc'][:30]) for v in j.values() if 'Kestrel' in v['company']])
        # 3 plain page: nothing
        p3=await ctx.new_page(); await p3.goto("http://127.0.0.1:8765/plain.html"); await p3.wait_for_timeout(2500)
        print("plain widget count:", await p3.locator("#job-radar-widget").count(), "jobs:", len(await jobs()))
        # 4 evil page with marker gets nothing
        p4=await ctx.new_page(); await p4.goto("https://evil.example.test/x"); await p4.wait_for_timeout(2500)
        print("evil got:", await p4.evaluate("window.got.filter(m=>m.source==='jr-ext')"))
        # 5 board bridge
        p5=await ctx.new_page(); p5.on("pageerror", lambda e: errs.append("board:"+str(e)))
        await p5.goto("https://claude.ai/artifact/test"); await p5.wait_for_timeout(16000)
        fr=[f for f in p5.frames if "board.example.test" in f.url][0]
        store=await fr.evaluate("window.__store"); print("board docs:", [(k,v.get('fit'),v['title'],v.get('status'),v.get('why'),v.get('flags')) for k,v in store.items()])
        j=await jobs(); print("synced flags:", sorted((v['title'],v['synced']) for v in j.values()))
        await p5.screenshot(path=f"{SHOTS}/board.png")
        # 6 runner
        await sw.evaluate("chrome.storage.local.set({jobs:{}, settings:{seeded:2,autoRun:false,searches:[{name:'Northlight',url:'http://127.0.0.1:8765/careers/index.html'},{name:'LinkedIn x',url:'https://www.linkedin.com/jobs/search/?keywords=vc'}]}})")
        res=await sw.evaluate("runSearches('test')"); print("run:", json.dumps(res)[:400]); print("tabs after run:", len(ctx.pages))
        # 7 popup + options
        pp=await ctx.new_page(); await pp.set_viewport_size({"width":360,"height":600}); await pp.goto(f"chrome-extension://{ext_id}/popup.html"); await pp.wait_for_timeout(800); await pp.screenshot(path=f"{SHOTS}/popup.png")
        op=await ctx.new_page(); await op.goto(f"chrome-extension://{ext_id}/options.html"); await op.wait_for_timeout(800); await op.screenshot(path=f"{SHOTS}/options.png", full_page=True)
        print("errors:", errs)
        await ctx.close()
asyncio.run(main())
