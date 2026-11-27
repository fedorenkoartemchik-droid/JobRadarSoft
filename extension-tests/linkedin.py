# Loads the extension in real Chrome and shows it a fake LinkedIn results page (the request is answered locally).
import asyncio, json, datetime
from playwright.async_api import async_playwright
EXT="/home/claude/job-radar-ext"
d=lambda n:(datetime.date.today()-datetime.timedelta(days=n)).isoformat()
CARDS=[("4000000001","Venture Analyst Intern","Platvix","United Kingdom (Remote)",d(3)),
       ("4000000002","Investment Analyst Intern","Robinhood","Menlo Park, CA (Hybrid)",d(2)),
       ("4000000003","Strategy Intern","Usco","United States (Remote)",d(4)),
       ("4000000004","Founders Associate Intern","Tinyco","European Union (Remote)",d(1)),
       ("4000000005","Senior Strategy Manager","Bigco","Spain (Remote)",d(1)),
       ("4000000006","Operations Intern","Oldco","Spain (Remote)",d(50)),
       ("4000000007","Software Engineering Intern","Devco","Spain (Remote)",d(2))]
def page(detail=None):
    lis="".join(f'<li><div><a href="/jobs/view/{i}/?trk=x"><span>{t}</span></a><div>{c}</div><div>{l}</div><time datetime="{p}">x</time></div></li>' for i,t,c,l,p in CARDS)
    det=""
    if detail=="usco": det='<div class="jobs-search__job-details"><h1>Strategy Intern</h1><div class="job-details-jobs-unified-top-card__company-name">Usco</div><div class="job-details-jobs-unified-top-card__primary-description-container">United States · 4 days ago · 12 applicants</div><div class="job-details-fit-level-preferences">Remote Internship</div><div id="job-details">Remote internship at our startup. Work with the founders on strategy. Applicants must be authorized to work in the United States. We are unable to sponsor visas.</div></div>'
    if detail=="platvix": det='<div class="jobs-search__job-details"><h1>Venture Analyst Intern</h1><div class="job-details-jobs-unified-top-card__company-name">Platvix</div><div class="job-details-jobs-unified-top-card__primary-description-container">United Kingdom · 3 days ago · 30 applicants</div><div class="job-details-fit-level-preferences">Remote Internship</div><div id="job-details">Research early-stage startups and write investment insights. Design AI workflows. Map accelerators and seed investors. Mentoring with the founding team. This is an unpaid internship. Final-year student or recent graduate. Daily user of Claude.</div></div>'
    return f'<html><head><title>Jobs | LinkedIn</title></head><body><main><ul>{lis}</ul>{det}</main></body></html>'
async def main():
    async with async_playwright() as p:
        ctx=await p.chromium.launch_persistent_context("/tmp/jr-li-"+str(datetime.datetime.now().timestamp()), headless=False, args=["--headless=new",f"--disable-extensions-except={EXT}",f"--load-extension={EXT}","--no-sandbox"], viewport={"width":1200,"height":800})
        reqs=[]
        async def route(r):
            u=r.request.url
            if u.startswith("https://www.linkedin.com/jobs/search"):
                reqs.append(u); k="usco" if "currentJobId=4000000003" in u else ("platvix" if "currentJobId=4000000001" in u else None)
                await r.fulfill(content_type="text/html", body=page(k))
            elif u.startswith("chrome-extension://"): await r.continue_()
            else:
                if "linkedin.com" in u: reqs.append(u)
                await r.abort()
        await ctx.route("**/*", route)
        sw=ctx.service_workers[0] if ctx.service_workers else await ctx.wait_for_event("serviceworker")
        await asyncio.sleep(2)
        jobs=lambda: sw.evaluate("chrome.storage.local.get('jobs').then(x=>Object.values(x.jobs||{}).map(j=>({t:j.title,c:j.company,l:j.location,f:j.fit,p:j.posted,d:(j.desc||'').length,fl:j.flags})))")
        pg=await ctx.new_page(); errs=[]; pg.on("pageerror", lambda e: errs.append(str(e)))
        await pg.goto("https://www.linkedin.com/jobs/search/?keywords=intern"); await pg.wait_for_timeout(5000)
        a=await jobs(); print("LIST ONLY"); [print("  ",j) for j in sorted(a,key=lambda j:-j["f"])]
        t=[j["t"] for j in a]
        assert "Venture Analyst Intern" in t and "Founders Associate Intern" in t, t
        assert not any(x in t for x in ["Investment Analyst Intern","Senior Strategy Manager","Operations Intern","Software Engineering Intern"]), t
        assert "Strategy Intern" not in t, "listed under the US: waits until he opens the ad"
        assert all(j["c"] and j["l"] and j["p"] for j in a), "company, place and date read from plain markup"
        await pg.goto("https://www.linkedin.com/jobs/search/?keywords=intern&currentJobId=4000000003"); await pg.wait_for_timeout(5000)
        b=await jobs(); tb=[j["t"] for j in b]; print("AFTER OPENING THE US AD:", tb)
        assert "Strategy Intern" not in tb, "the ad says US work authorisation: dropped"
        await pg.goto("https://www.linkedin.com/jobs/search/?keywords=intern&currentJobId=4000000001"); await pg.wait_for_timeout(5000)
        c=await jobs(); pv=[j for j in c if j["t"]=="Venture Analyst Intern"][0]; print("AFTER OPENING PLATVIX:", pv)
        assert pv["d"]>100 and pv["f"]>=80
        extra=[u for u in reqs if "/jobs/view/" in u]; print("requests the extension made to LinkedIn job pages:", len(extra)); assert not extra
        print("page errors:", errs); assert not errs
        pop=await ctx.new_page(); await pop.goto(sw.url.rsplit("/",1)[0]+"/popup.html"); await pop.wait_for_timeout(800)
        links=await pop.eval_on_selector_all("#li a","els=>els.map(e=>e.href)"); print("popup LinkedIn links:", len(links), links[0][:110]); assert len(links)==8
        await ctx.close(); print("LINKEDIN OK")
asyncio.run(main())
