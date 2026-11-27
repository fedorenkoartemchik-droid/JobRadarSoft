// Reads job listings out of a page that was fetched in the background (no tab is opened).
const JRX = (() => {
  const { clean } = JR;
  const BLOCK = /^(DIV|P|LI|UL|OL|H[1-6]|TR|TD|TH|SECTION|ARTICLE|HEADER|FOOTER|BR|DT|DD|TABLE|MAIN|ASIDE|FIGURE|BLOCKQUOTE|PRE|HR|FORM|NAV)$/;
  const SKIP = /^(SCRIPT|STYLE|SVG|NOSCRIPT|TEMPLATE)$/;
  const ATS = /(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|teamtailor\.com|recruitee\.com|personio\.(de|com)|bamboohr\.com|factorialhr\.com|factorial\.com|breezy\.hr|join\.com)$/i;
  const JOB_PATH = /\/(jobs?|careers?|vacanc(y|ies)|openings?|positions?|join(-us)?|work-with-us|internships?|opportunit(y|ies))(\/|$|\?|\.)/i;
  const ROLE_WORD = /(intern|analyst|associate|manager|specialist|coordinator|officer|consultant|trainee|graduate|fellow|assistant|strategist|researcher|operations|strategy|venture|investment|product|partnerships|chief of staff|founder|business|growth|marketing|finance|engineer|developer|designer|lead|director|head of|scientist|recruiter|executive|representative|advisor|student|pr[aá]cticas|becari|stagiaire|praktik)/i;

  // Text of an element split into visual lines, without needing the page to be drawn.
  function linesOf(el, cap) {
    const out = []; let cur = "";
    const flush = () => { const t = clean(cur, cap || 200); if (t) out.push(t); cur = ""; };
    (function walk(n) {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) cur += c.nodeValue;
        else if (c.nodeType === 1) {
          const tag = c.tagName.toUpperCase();
          if (SKIP.test(tag)) continue;
          const block = BLOCK.test(tag);
          if (block) flush(); walk(c); if (block) flush();
        }
      }
    })(el);
    flush();
    if (out.length < 3) {
      const leaves = [...el.querySelectorAll("*")].filter(x => !x.children.length && !SKIP.test(x.tagName.toUpperCase())).map(x => clean(x.textContent, 200)).filter(Boolean);
      if (leaves.length >= 3) return leaves;
    }
    return out;
  }
  const strip = html => { const d = new DOMParser().parseFromString("<body>" + String(html || "") + "</body>", "text/html"); d.querySelectorAll("script,style").forEach(x => x.remove()); return clean(d.body.textContent, 6000); };
  const siteName = (doc, host) => clean((doc.querySelector('meta[property="og:site_name"]') || { getAttribute: () => "" }).getAttribute("content"), 80) || (host.split(".").slice(-2, -1)[0] || host).replace(/^\w/, c => c.toUpperCase());

  function jsonLd(doc, pageUrl, host) {
    const out = [];
    doc.querySelectorAll('script[type="application/ld+json"]').forEach(s => {
      let data; try { data = JSON.parse(s.textContent); } catch (e) { return; }
      const walk = n => {
        if (!n || typeof n !== "object") return;
        if (Array.isArray(n)) return n.forEach(walk);
        if (n["@graph"]) walk(n["@graph"]);
        if (n.itemListElement) walk(n.itemListElement);
        if (n.item) walk(n.item);
        if (![].concat(n["@type"] || []).includes("JobPosting") || !n.title) return;
        const locs = [].concat(n.jobLocation || []).map(l => { const a = (l && l.address) || {}; return typeof a === "string" ? a : [a.addressLocality, a.addressRegion, typeof a.addressCountry === "object" ? a.addressCountry.name : a.addressCountry].filter(Boolean).join(", "); }).filter(Boolean);
        const remote = /TELECOMMUTE/i.test(String(n.jobLocationType || ""));
        out.push({ title: clean(n.title, 160), company: clean((n.hiringOrganization || {}).name, 100) || siteName(doc, host), location: (remote ? "Remote" + (locs.length ? " · " : "") : "") + locs.slice(0, 2).join(" / "), remote, url: /^https?:/.test(n.url || "") ? n.url : pageUrl, desc: strip(n.description), posted: clean(n.datePosted, 30), deadline: clean(n.validThrough, 30) });
      };
      walk(data);
    });
    return out;
  }

  function links(doc, pageUrl, host) {
    const out = [];
    doc.querySelectorAll("a[href]").forEach(a => {
      let u; try { u = new URL(a.getAttribute("href"), pageUrl); } catch (e) { return; }
      if (!/^https?:$/.test(u.protocol)) return;
      const lines = linesOf(a);
      const head = a.querySelector("h1,h2,h3,h4,h5,strong,[class*='title' i]");
      const okTitle = x => x && x.length >= 6 && x.length <= 110 && x.split(" ").length <= 14 && ROLE_WORD.test(x);
      const title = clean(head && okTitle(clean(head.textContent, 160)) ? head.textContent : lines.slice(0, 4).find(okTitle), 160);
      if (!okTitle(title)) return;
      const jobLink = JOB_PATH.test(u.pathname) || /(job|career|position|opening|posting|vacanc|role)/i.test(u.pathname + u.search) || ATS.test(u.hostname);
      if (!jobLink) return;
      if (/^(view|see|browse|all|open|our|search|find|explore|apply|join|post|careers?|jobs?)\b/i.test(title) && title.split(" ").length <= 4) return;
      let parts;
      if (lines.length >= 3) parts = lines;
      else {
        let box = a;
        for (let i = 0; i < 3 && box.parentElement; i++) { const p = box.parentElement; if ((p.textContent || "").length > 500 || p.querySelectorAll("a[href]").length > 4) break; box = p; }
        parts = linesOf(box);
      }
      parts = parts.filter(x => x !== title);
      const ctx = clean(parts.join(" | "), 240);
      const loc = parts.find(x => x.length <= 80 && (JR.REMOTE.test(x) || /\((on-?site|hybrid|remote)\)/i.test(x) || /^[A-Z][A-Za-zÀ-ÿ .'-]{1,28},\s?[A-Z]/.test(x)));
      const slug = (u.pathname.match(/\/(?:compan(?:y|ies)|organizations)\/([^/]+)/) || [])[1];
      const company = slug ? decodeURIComponent(slug).replace(/[-_]+/g, " ").replace(/\b\w/g, c => c.toUpperCase()) : siteName(doc, host);
      out.push({ title, company, location: loc ? clean(loc, 80) : "", context: ctx, url: u.href });
    });
    return out;
  }

  function parseList(html, pageUrl) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    let host = ""; try { host = new URL(pageUrl).hostname.replace(/^www\./, ""); } catch (e) {}
    return jsonLd(doc, pageUrl, host).concat(links(doc, pageUrl, host));
  }

  function parseAd(html) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    let desc = "";
    const ld = jsonLd(doc, "", "");
    if (ld.length && ld[0].desc) desc = ld[0].desc;
    if (!desc) {
      const meta = clean((doc.querySelector('meta[property="og:description"], meta[name="description"]') || { getAttribute: () => "" }).getAttribute("content"), 1500);
      doc.querySelectorAll("script,style,noscript,nav,header,footer,svg,form").forEach(x => x.remove());
      const main = doc.querySelector("main, article, [role='main']") || doc.body;
      const body = main ? clean(linesOf(main, 6000).join(" "), 6000) : "";
      desc = body.length > 400 ? body : clean(meta + " " + body, 6000);
    }
    return desc.length > 80 ? desc : "";
  }

  return { parseList, parseAd, linesOf };
})();
