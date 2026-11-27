"""End-to-end browser test: python3 test/e2e/run.py  (needs: pip install playwright; playwright install chromium)
Starts the app with fake job feeds, then clicks through the whole product like a visitor would."""
import subprocess, sys, time, os, json, re, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
SHOTS = ROOT / "test/e2e/shots"; SHOTS.mkdir(exist_ok=True)
PORT = 8799; BASE = f"http://localhost:{PORT}"
CV = ("Final-year BBA student. Operations intern at a retail company, where I built Excel trackers and wrote SQL queries. "
      "Private clients intern at a bank: financial analysis and client presentations. Languages: English, Spanish, French. "
      "Skills: Excel, SQL, financial modelling, market research, project management. ") * 3
ROLES = ["Product Analyst", "Operations Associate", "Business Analyst", "Startup Growth", "Operations Analyst"]
fails = []
def check(name, ok, extra=""):
    print(("PASS " if ok else "FAIL ") + name + (" " + str(extra) if extra and not ok else ""))
    if not ok: fails.append(name)

srv = subprocess.Popen(["node", "test/e2e/serve.js"], cwd=ROOT, env={**os.environ, "PORT": str(PORT)}, stdout=subprocess.PIPE, text=True)
try:
    assert "ready" in srv.stdout.readline()
    with sync_playwright() as p:
        b = p.chromium.launch()
        for label, vp in [("desktop", {"width": 1280, "height": 900}), ("phone", {"width": 390, "height": 844})]:
            ctx = b.new_context(viewport=vp); page = ctx.new_page()
            errors, external, dialogs = [], [], []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            page.on("request", lambda r: external.append(r.url) if not r.url.startswith(BASE) and not r.url.startswith(("data:", "blob:")) else None)
            page.on("dialog", lambda d: (dialogs.append(d.message), d.dismiss()))

            t0 = time.time(); resp = page.goto(BASE, wait_until="networkidle"); load_ms = int((time.time() - t0) * 1000)
            h = resp.headers
            check(f"{label}: home loads with CSP", "default-src 'self'" in h.get("content-security-policy", ""))
            check(f"{label}: home loads fast ({load_ms} ms)", load_ms < 3000)
            page.wait_for_selector("h1.hero"); page.screenshot(path=str(SHOTS / f"{label}-1-home.png"), full_page=True)
            check(f"{label}: no sideways scroll on home", page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"))
            check(f"{label}: no cookie before any action", len(ctx.cookies()) == 0)

            page.click("[data-go=start] >> nth=0"); page.wait_for_selector("#cvText")
            page.click("[data-act=cv-next]"); check(f"{label}: empty CV is refused", page.locator(".err").count() == 1)
            page.fill("#cvText", CV); page.screenshot(path=str(SHOTS / f"{label}-2-cv.png"), full_page=True)
            page.click("[data-act=cv-next]"); page.wait_for_selector("[data-pick]")
            check(f"{label}: profile shown", "Final-year business student" in page.inner_text("#app"))
            ck = ctx.cookies(); check(f"{label}: session cookie is HttpOnly", len(ck) == 1 and ck[0]["httpOnly"] and ck[0]["sameSite"] == "Lax")
            check(f"{label}: page script cannot read the cookie", page.evaluate("document.cookie") == "")

            check(f"{label}: five roles suggested from the CV, all picked", page.locator("[data-pick]").count() == 5 and page.locator("[data-pick].on").count() == 5)
            for _ in range(5): page.click("[data-pick].on >> nth=0")
            page.click("[data-act=roles-next]"); check(f"{label}: cannot continue with no roles", "at least three" in page.inner_text(".err"))
            for r in ROLES[:3]: page.click(f"[data-pick='{r}']")
            check(f"{label}: tapping a suggestion picks it", page.locator("[data-pick].on").count() == 3 and "3 of 5" in page.inner_text("#count").lower())
            page.fill("#ownRole", "Startup Growth"); page.press("#ownRole", "Enter")
            page.fill("#ownRole", "Chief <b>Vibes</b> Officer"); page.click("[data-act=add-role]")
            check(f"{label}: own roles can be typed in", page.locator("[data-pick].on").count() == 5 and page.locator("[data-pick]").count() == 7 and page.locator("#app b >> text=Vibes").count() == 0)
            page.click("[data-pick]:not(.on) >> nth=0"); check(f"{label}: sixth role refused", "five is the limit" in page.inner_text(".err").lower() and page.locator("[data-pick].on").count() == 5)
            page.click("[data-pick='Chief bVibes/b Officer']"); page.click("[data-pick='Growth Analyst']")
            page.screenshot(path=str(SHOTS / f"{label}-3-roles.png"), full_page=True)
            page.click("[data-act=roles-next]"); page.wait_for_selector("[data-level]")
            check(f"{label}: experience is asked, with the CV's level pre-selected", page.locator("[data-level].on").count() == 1 and page.get_attribute("[data-level].on", "data-level") == "intern")
            page.click("[data-level=entry]"); page.screenshot(path=str(SHOTS / f"{label}-3b-experience.png"), full_page=True)
            page.click("[data-act=exp-next]"); page.wait_for_selector("[data-mode]")
            check(f"{label}: remote, hybrid and on-site are offered", page.locator("[data-mode]").count() == 3 and page.locator("[data-mode].on").count() == 3)
            page.click("[data-mode=remote]"); page.click("[data-act=search]")
            check(f"{label}: in-person work needs a place", "where you want to work" in page.inner_text(".err").lower())
            page.click("[data-mode=remote]"); page.click("[data-mode=hybrid]"); page.click("[data-mode=onsite]")
            check(f"{label}: remote only makes the place optional", "where do you live" in page.inner_text("label[for=city]").lower())
            page.screenshot(path=str(SHOTS / f"{label}-3c-where.png"), full_page=True)
            t0 = time.time(); page.click("[data-act=search]")
            page.wait_for_selector("progress"); time.sleep(0.5); page.screenshot(path=str(SHOTS / f"{label}-4-progress.png"), full_page=True)
            page.wait_for_selector("article.job", timeout=30000); took = time.time() - t0
            check(f"{label}: search finishes ({took:.1f}s with slow fake feeds)", took < 20)
            page.screenshot(path=str(SHOTS / f"{label}-5-results.png"), full_page=True)
            cards = page.locator("article.job"); n = cards.count()
            check(f"{label}: results listed ({n})", n >= 3)
            fits = [int(x) for x in page.locator("article.job .pill b").all_inner_texts()]
            check(f"{label}: best match first", fits == sorted(fits, reverse=True), fits)
            hrefs = page.eval_on_selector_all("article.job a.btn", "els => els.map(a => [a.href, a.rel, a.target])")
            check(f"{label}: job links are https, open safely", all(h[0].startswith("https://") and "noopener" in h[1] and h[2] == "_blank" for h in hrefs) and len(hrefs) >= 3)
            check(f"{label}: hostile job text shown as text, not run", page.locator("#app img, #app script, #app b >> text=markup").count() == 0 and not dialogs and "<b>markup</b>" in page.inner_text("#app"))
            check(f"{label}: no sideways scroll on results", page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"))
            check(f"{label}: direct company links are labelled", page.locator("article.job .src:has-text('Direct link')").count() >= 1)
            check(f"{label}: source credits shown", "Himalayas" in page.inner_text("footer"))
            if n > 4:
                page.fill("#q", "zzzz"); check(f"{label}: filter works", page.locator("article.job").count() == 0); page.fill("#q", "")

            page.reload(wait_until="networkidle"); page.click("[data-go=start] >> nth=0"); page.wait_for_selector("article.job")
            check(f"{label}: results survive a reload", page.locator("article.job").count() == n)
            check(f"{label}: trial clock running", "left" in page.inner_text(".trial").lower())

            r = page.goto(BASE + "/privacy", wait_until="networkidle"); check(f"{label}: privacy page", r.status == 200 and "Privacy, in plain words" in page.inner_text("h1"))
            page.screenshot(path=str(SHOTS / f"{label}-7-privacy.png"), full_page=True)
            check(f"{label}: path traversal blocked", page.request.get(BASE + "/..%2f..%2fpackage.json").status in (403, 404) and page.request.get(BASE + "/%2e%2e/server.js").status in (403, 404))
            check(f"{label}: cross-site POST refused", page.request.post(BASE + "/api/waitlist", data=json.dumps({"email": "a@b.co"}), headers={"content-type": "application/json", "origin": "https://evil.example"}).status == 403)

            page.goto(BASE, wait_until="networkidle"); page.click("[data-act=erase]"); page.click("[data-act=erase-yes]"); page.wait_for_selector(".banner")
            check(f"{label}: delete my data clears the session", len(ctx.cookies()) == 0 and "Find my matches" in page.inner_text("#app"))
            check(f"{label}: no browser errors", not errors, errors[:3])
            check(f"{label}: no requests to other sites", not external, external[:3])
            ctx.close()
        b.close()
finally:
    srv.terminate()

# Trial-over view: a server whose trial lasts ~4 seconds.
srv = subprocess.Popen(["node", "test/e2e/serve.js"], cwd=ROOT, env={**os.environ, "PORT": str(PORT), "TRIAL_HOURS": "0.0012"}, stdout=subprocess.PIPE, text=True)
try:
    assert "ready" in srv.stdout.readline()
    with sync_playwright() as p:
        b = p.chromium.launch(); page = b.new_page(viewport={"width": 1280, "height": 900})
        page.goto(BASE); page.click("[data-go=start] >> nth=0"); page.fill("#cvText", CV); page.click("[data-act=cv-next]"); page.wait_for_selector("[data-pick]")
        page.click("[data-act=roles-next]"); page.click("[data-act=exp-next]"); page.click("[data-mode=hybrid]"); page.click("[data-mode=onsite]")
        page.click("[data-act=search]"); page.wait_for_selector(".rhead", timeout=30000); time.sleep(5)
        page.reload(wait_until="networkidle"); page.click("[data-go=start] >> nth=0"); page.wait_for_selector(".gate")
        body = page.inner_text("#app")
        check("trial over: locked screen shown", "free trial ended" in body.lower())
        check("trial over: no company names or links leak", page.locator(".blur a").count() == 0 and "Northwind" not in page.content() and "Lumen" not in page.content())
        api = page.evaluate("fetch('/api/me').then(r => r.json())")
        check("trial over: API itself withholds results", all(set(j.keys()) == {"title", "fit"} for j in api["search"]["results"]))
        page.fill("#wlEmail", "tester@example.com"); page.click("#wlForm button"); page.wait_for_selector(".okline")
        check("trial over: waitlist sign-up works", "tester@example.com" in page.inner_text(".okline"))
        page.screenshot(path=str(SHOTS / "desktop-6-locked.png"), full_page=True)
        b.close()
finally:
    srv.terminate()

print("\n%d failed" % len(fails) if fails else "\nAll browser checks passed")
sys.exit(1 if fails else 0)
