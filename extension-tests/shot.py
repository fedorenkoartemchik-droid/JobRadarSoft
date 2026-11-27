import asyncio, os, sys
from playwright.async_api import async_playwright
BOARD=open("/home/claude/job-radar/index.html").read()
F="/home/claude/fonts/node_modules/@fontsource"
FACES=[("Newsreader","newsreader","400"),("Newsreader","newsreader","500"),("DM Sans","dm-sans","400"),("DM Sans","dm-sans","500"),("DM Sans","dm-sans","600"),("DM Mono","dm-mono","400"),("DM Mono","dm-mono","500")]
CSS="".join(f'@font-face{{font-family:"{n}";font-weight:{w};src:url(https://fonts.test/{d}/{d}-latin-{w}-normal.woff2) format("woff2");}}' for n,d,w in FACES)
STUB="""
const ad='Founders Associate Intern. '+'You support the CEO on strategy, market research and data. '.repeat(8);
const store={'jobs/j1':{title:'Founders Associate Intern, Summer 2027',company:'Melotech',location:'Remote (Berlin / New York / London)',pay:'Paid',fit:72,status:'new',url:'https://jobs.example.com/a',pros:['Founder\\'s office role','Fully remote','Paid full-time'],flags:['Wants top-of-cohort students','Asks for grades'],why:'Paid, remote founder\\'s associate internship at an AI music startup, timed around the university calendar for summer 2027.',adText:ad,addedAt:'2026-11-18',source:'Melotech careers',verifiedAt:'2026-11-18',posted:'15 Oct 2026',cvPlan:{headline:'Business Strategy | Venture & Startups | Operations'}},
 'jobs/j2':{title:'AI & Automation Intern',company:'Axo Longevity',location:'Remote',pay:'Paid',fit:78,status:'new',url:'https://jobs.example.com/b',pros:['100% remote','Paid','Six months'],flags:['Healthtech, not an AI product company'],why:'Asks for a project you built yourself instead of a CS degree, which is exactly what you have built.',addedAt:'2026-11-17',source:'Wellfound',verifiedAt:'2026-11-18'},
 'jobs/j3':{title:'Research & Operations Intern',company:'VALSEA',location:'Singapore · Remote',fit:70,status:'applied',stage:'Applied',appliedAt:'2026-11-16',followUpAt:'2026-11-26'},
 'jobs/j4':{title:'Visiting Analyst',company:'DN Capital',location:'Remote',fit:66,status:'queued'}};
const subs=[]; window.__store=store; const fire=()=>subs.forEach(f=>f());
const db={collection:n=>({onSnapshot(cb){const f=()=>cb({docs:Object.keys(store).filter(k=>k.startsWith(n+'/')).map(k=>({id:k.split('/')[1],data:()=>store[k]}))});subs.push(f);setTimeout(f,200);}}),
 doc:p=>({set:async d=>{store[p]=d;fire();},update:async d=>{Object.assign(store[p],d);fire();},onSnapshot(cb){const f=()=>cb({exists:!!store[p],data:()=>store[p]});subs.push(f);setTimeout(f,200);}})};
window.claude={use:async n=>n==='db'?db:null};
"""
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={"width":1280,"height":1000}); await ctx.add_init_script(STUB)
        async def route(r):
            u=r.request.url
            if u.startswith("https://board.example.test/"): await r.fulfill(content_type="text/html", body=BOARD)
            elif u.startswith("https://fonts.test/"):
                d,f=u.split("/")[3],u.split("/")[4]; await r.fulfill(path=f"{F}/{d}/files/{f}", content_type="font/woff2", headers={"access-control-allow-origin":"*"})
            else: await r.abort()
        await ctx.route("**/*", route)
        pg=await ctx.new_page(); errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("https://board.example.test/"); await pg.add_style_tag(content=CSS); await pg.wait_for_timeout(1800)
        await pg.screenshot(path="shots/v4-jobs.png")
        await pg.locator('[data-tab="applied"]').click(); await pg.wait_for_timeout(500); await pg.screenshot(path="shots/v4-applied.png")
        await pg.set_viewport_size({"width":420,"height":900}); await pg.locator('[data-tab="new"]').click(); await pg.wait_for_timeout(500); await pg.screenshot(path="shots/v4-mobile.png")
        print("errors:", errs); await b.close()
asyncio.run(main())
