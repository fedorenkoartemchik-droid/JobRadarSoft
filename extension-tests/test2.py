import asyncio, json, http.server, threading, functools
from playwright.async_api import async_playwright
EXT="/home/claude/job-radar-ext"; ROOT="/home/claude/ext-test/site"
srv=http.server.ThreadingHTTPServer(("127.0.0.1",8765),functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)); threading.Thread(target=srv.serve_forever,daemon=True).start()
async def main():
    async with async_playwright() as p:
        ctx=await p.chromium.launch_persistent_context("/tmp/jr-profile2", headless=False, args=["--headless=new",f"--disable-extensions-except={EXT}",f"--load-extension={EXT}","--no-sandbox"])
        sw=ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event("serviceworker")
        await asyncio.sleep(2)
        opened=[]; ctx.on("page", lambda pg: opened.append(pg.url))
        await sw.evaluate("JR.saveSettings({seeded:2,autoRun:false,searches:[{name:'Northlight',url:'http://127.0.0.1:8765/careers/index.html'},{name:'VCC',url:'http://127.0.0.1:8765/jobs/vcc.html'},{name:'Detail',url:'http://127.0.0.1:8765/jobs/detail.html'},{name:'Dead',url:'http://127.0.0.1:8765/nope.html'},{name:'LinkedIn',url:'https://www.linkedin.com/jobs/search/?keywords=vc'}]}).then(()=>setAlarm())")
        res=await sw.evaluate("runSearches('test')"); print("run:", json.dumps(res["sites"]), "added", res["added"], "skipped", res["skipped"], "secs", round((res["finishedAt"]-res["startedAt"])/1000))
        jobs=await sw.evaluate("chrome.storage.local.get('jobs').then(r=>Object.values(r.jobs||{}))")
        for j in sorted(jobs,key=lambda x:-x['fit']): print(" ", j['fit'], '|', j['title'], '|', j['company'], '|', j['location'], '| desc', len(j['desc']), '|', j['url'])
        print("tabs opened during run:", opened)
        a=await sw.evaluate("""ashbyJobs({jobs:[{id:'1',title:'Founders Associate Intern | Summer 2027',location:'Berlin',secondaryLocations:[{location:'London'}],isRemote:true,isListed:true,jobUrl:'https://jobs.ashbyhq.com/melotech/abc',descriptionPlain:'Right hand to the CEO.',publishedAt:'2026-10-15T10:00:00Z'},{title:'Hidden',isListed:false,jobUrl:'x'}]},'Melotech').map(j=>Object.assign(j,JR.score(j,JR.DEFAULTS)))""")
        print("ashby:", json.dumps(a))
        res2=await sw.evaluate("runSearches('again')"); print("second run added:", res2["added"])
        await ctx.close()
asyncio.run(main())
