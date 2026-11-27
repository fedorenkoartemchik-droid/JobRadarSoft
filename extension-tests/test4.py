import asyncio, json, http.server, threading, functools
from playwright.async_api import async_playwright
EXT="/home/claude/job-radar-ext"; ROOT="/home/claude/ext-test/site"
srv=http.server.ThreadingHTTPServer(("127.0.0.1",8765),functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)); threading.Thread(target=srv.serve_forever,daemon=True).start()
BOARD=open("/home/claude/job-radar/index.html").read()
STUB="""
if (location.hostname === 'board.example.test') {
  const store = {'jobs/old1': {title:'Chief of Staff  Intern', company:'northlight ventures', url:'https://other.example.com/x', status:'new', fit:60},
                 'jobs/old2': {title:'Other', company:'Z', url:'http://127.0.0.1:8765/careers/vc-intern?utm_source=zz', status:'closed', fit:10}}; const subs=[]; window.__store=store;
  const fire=()=>subs.forEach(f=>f());
  const db={ collection:n=>({onSnapshot(cb){const f=()=>cb({docs:Object.keys(store).filter(k=>k.startsWith(n+'/')).map(k=>({id:k.split('/')[1],data:()=>store[k]}))});subs.push(f);setTimeout(f,300);}}),
    doc:p=>({set:async d=>{store[p]=d;fire();},update:async d=>{Object.assign(store[p],d);fire();},onSnapshot(cb){const f=()=>cb({exists:!!store[p],data:()=>store[p]});subs.push(f);setTimeout(f,300);}})};
  const sample={json:async pr=>({fit:20,pros:[],flags:['Weak'],why:'Low.',location:'',pay:'',deadline:''})};
  window.claude={use:async n=>n==='db'?db:(n==='sample'?sample:null)};
}
"""
async def main():
    async with async_playwright() as p:
        ctx=await p.chromium.launch_persistent_context("/tmp/jr-profile4", headless=False, args=["--headless=new",f"--disable-extensions-except={EXT}",f"--load-extension={EXT}","--no-sandbox"], viewport={"width":1200,"height":800})
        await ctx.add_init_script(STUB)
        async def route(r):
            u=r.request.url
            if u.startswith("https://claude.ai/"): await r.fulfill(content_type="text/html", body='<html><body style="margin:0"><iframe src="https://board.example.test/index.html" style="width:100%;height:800px;border:0"></iframe></body></html>')
            elif u.startswith("https://board.example.test/"): await r.fulfill(content_type="text/html", body=BOARD)
            elif u.startswith("http://127.0.0.1") or u.startswith("chrome-extension://"): await r.continue_()
            else: await r.abort()
        await ctx.route("**/*", route)
        sw=ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event("serviceworker")
        ext_id=sw.url.split("/")[2]; await asyncio.sleep(2)
        a1=await sw.evaluate("chrome.alarms.get('daily').then(a=>a&&a.scheduledTime)")
        await sw.evaluate("JR.saveSettings({seeded:2,autoRun:true,searches:[{name:'Northlight',url:'http://127.0.0.1:8765/careers/index.html'},{name:'VCC',url:'http://127.0.0.1:8765/jobs/vcc.html'},{name:'Dead',url:'http://127.0.0.1:8765/nope.html'}]}).then(()=>setAlarm())")
        a2=await sw.evaluate("chrome.alarms.get('daily').then(a=>a&&a.scheduledTime)"); print("alarm unchanged after settings save:", a1==a2 and a1 is not None)
        res=await sw.evaluate("runSearches('test')"); print("run added:", res["added"])
        errs=[]; p5=await ctx.new_page(); p5.on("pageerror", lambda e: errs.append(str(e)))
        await p5.goto("https://claude.ai/artifact/test"); await p5.wait_for_timeout(14000)
        fr=[f for f in p5.frames if "board.example.test" in f.url][0]
        store=await fr.evaluate("window.__store")
        for k,v in store.items(): print(" ", k, "|", v['title'], "|", v.get('status'), "| fit", v.get('fit'), "| ad", len(v.get('adText','') or ''))
        op=await ctx.new_page(); await op.goto(f"chrome-extension://{ext_id}/options.html"); await op.wait_for_timeout(800)
        await op.locator("#runList").scroll_into_view_if_needed(); await op.screenshot(path="shots/options2.png", full_page=True)
        print("errors:", errs); await ctx.close()
asyncio.run(main())
