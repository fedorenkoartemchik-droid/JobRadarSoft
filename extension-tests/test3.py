import asyncio, json
from playwright.async_api import async_playwright
BOARD=open("/home/claude/job-radar/index.html").read()
STUB="""
const ad='Founders Associate Intern, Summer 2027. '+'You support the CEO on strategy, market research and data. '.repeat(8);
const store={'jobs/j1':{title:'Founders Associate Intern',company:'Melotech',location:'Remote',pay:'Paid',fit:72,status:'new',url:'https://jobs.example.com/a',pros:['Remote'],flags:['Selective'],why:'Good.',adText:ad,addedAt:'2026-11-18'},
 'jobs/j2':{title:'VC Intern',company:'Fund',location:'Remote',fit:60,status:'new',url:'https://jobs.example.com/b',addedAt:'2026-11-18'}};
const subs=[]; window.__store=store; const fire=()=>subs.forEach(f=>f());
const db={collection:n=>({onSnapshot(cb){const f=()=>cb({docs:Object.keys(store).filter(k=>k.startsWith(n+'/')).map(k=>({id:k.split('/')[1],data:()=>store[k]}))});subs.push(f);setTimeout(f,200);}}),
 doc:p=>({set:async d=>{store[p]=d;fire();},update:async d=>{Object.assign(store[p],d);fire();},onSnapshot(cb){const f=()=>cb({exists:!!store[p],data:()=>store[p]});subs.push(f);setTimeout(f,200);}})};
const sample={json:async pr=>({title:'Founders Associate Intern',company:'Melotech',location:'Remote',pay:'Paid',deadline:'',fit:74,pros:['Remote','Paid'],flags:['Selective'],why:'Apply.',matched:['strategy'],missing:['music'],plan:{headline:'Business Strategy | Startups | Operations',lead:'experience',projectOrder:['project-a','project-b','project-c'],strategyLabel:'Strategy',strategy:[],productAi:[],tools:[]},coverLetter:'Dear hiring team,\\nTest letter.\\nBest regards,\\nTest Person'})};
window.claude={use:async n=>n==='db'?db:(n==='sample'?sample:null)};
"""
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={"width":1280,"height":900}); await ctx.add_init_script(STUB)
        async def route(r):
            if r.request.url.startswith("https://board.example.test/"): await r.fulfill(content_type="text/html", body=BOARD)
            else: await r.abort()
        await ctx.route("**/*", route)
        pg=await ctx.new_page(); errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("https://board.example.test/"); await pg.wait_for_timeout(1500)
        await pg.screenshot(path="shots/b1.png")
        await pg.locator('[data-act="prep"][data-id="j1"]').click(); await pg.wait_for_timeout(1500)
        st=await pg.evaluate("window.__store['jobs/j1']"); print("j1 after prep:", bool(st.get('cvPlan')), st.get('coverLetter','')[:20], st.get('fit'), st.get('preparedAt'))
        await pg.screenshot(path="shots/b2.png")
        await pg.locator('[data-act="ws-applied"]').click(); await pg.wait_for_timeout(600)
        st=await pg.evaluate("window.__store['jobs/j1']"); print("j1 applied:", st.get('status'), st.get('followUpAt'), st.get('log','')[:90].replace("\\n"," / "))
        await pg.locator('[data-tab="new"]').click(); await pg.wait_for_timeout(400)
        await pg.locator('[data-act="prep"][data-id="j2"]').click(); await pg.wait_for_timeout(600)
        print("j2 message:", await pg.locator(".chip.flag").first.inner_text())
        print("errors:", errs); await b.close()
asyncio.run(main())
