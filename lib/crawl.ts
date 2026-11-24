import { fetchText, mapLimit, normHost, normPath } from "./http";
import { parseHtml, compactBlocks } from "./parse";
import { getJSON, putJSON, sitePath } from "./store";

export type IndexPage = { u: string; t: string; d: string; s: string; w: number; b: ReturnType<typeof compactBlocks> };
export type SiteIndex = {
  domain: string; status: "crawling" | "ready" | "failed"; error?: string;
  startedAt: string; crawledAt: string; cap: number;
  urls: string[]; next: number; failed: number; pages: IndexPage[];
};

export const MAX_AGE_DAYS = 30;
const SKIP_EXT = /\.(pdf|jpe?g|png|gif|webp|svg|zip|mp4|mp3|xml|json|txt|css|js|ico|csv|xlsx?|docx?|pptx?)$/i;
const SKIP_PATH = /\/(tag|tags|category|categories|author|authors|page\/\d+|feed|search|cart|checkout|account|login|signin|signup|register|wp-json|wp-admin|cdn-cgi|amp)(\/|$)|[?#]/i;

// Site presets: which paths count as content worth indexing.
const PRESETS: Record<string, { include?: RegExp; exclude?: RegExp; cap: number }> = {
  "moz.com": { include: /^\/(blog|learn|beginners-guide-to-[a-z0-9-]+|products)(\/|$)/, exclude: /^\/(community|blog\/category|blog\/author)(\/|$)/, cap: 2500 },
};
export const presetFor = (domain: string) => PRESETS[domain] || { cap: 500 };

export const isFresh = (s: SiteIndex | null) => !!s && s.status === "ready" && (Date.now() - Date.parse(s.crawledAt)) / 864e5 < MAX_AGE_DAYS;

async function robots(domain: string) {
  const out = { disallow: [] as string[], sitemaps: [] as string[] };
  try {
    const { text } = await fetchText(`https://${domain}/robots.txt`, { timeoutMs: 8000, maxBytes: 500_000, accept: "text/plain" });
    let applies = false;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.replace(/#.*/, "").trim(); if (!line) continue;
      const [k, ...rest] = line.split(":"); const v = rest.join(":").trim(); const key = k.toLowerCase();
      if (key === "sitemap") out.sitemaps.push(v);
      else if (key === "user-agent") applies = v === "*" || /mozonpagegrader/i.test(v);
      else if (key === "disallow" && applies && v) out.disallow.push(v);
    }
  } catch { /* no robots.txt */ }
  return out;
}
const disallowed = (path: string, rules: string[]) => rules.some(r => {
  if (r.includes("*") || r.endsWith("$")) { const re = new RegExp("^" + r.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$")); return re.test(path); }
  return path.startsWith(r);
});

async function sitemapUrls(domain: string, seeds: string[], max = 20000): Promise<{ loc: string; lastmod: string }[]> {
  const queue = [...new Set(seeds.length ? seeds : [`https://${domain}/sitemap.xml`, `https://${domain}/sitemap_index.xml`])];
  const seen = new Set<string>(); const out: { loc: string; lastmod: string }[] = [];
  let files = 0;
  while (queue.length && files < 60 && out.length < max) {
    const sm = queue.shift()!; if (seen.has(sm)) continue; seen.add(sm); files++;
    let xml = "";
    try { xml = (await fetchText(sm, { timeoutMs: 12000, maxBytes: 20_000_000, accept: "application/xml,text/xml,*/*" })).text; } catch { continue; }
    if (/<sitemapindex/i.test(xml)) {
      for (const m of xml.matchAll(/<sitemap>[\s\S]*?<loc>\s*([^<\s]+)\s*<\/loc>[\s\S]*?<\/sitemap>/gi)) queue.push(m[1].replace(/&amp;/g, "&"));
    } else {
      for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/gi)) {
        const loc = (m[1].match(/<loc>\s*([^<\s]+)\s*<\/loc>/i) || [])[1]; if (!loc) continue;
        const lastmod = (m[1].match(/<lastmod>\s*([^<\s]+)\s*<\/lastmod>/i) || [])[1] || "";
        out.push({ loc: loc.replace(/&amp;/g, "&"), lastmod });
      }
    }
  }
  return out;
}

async function homepageLinks(domain: string): Promise<string[]> {
  try {
    const { text, url } = await fetchText(`https://${domain}/`, { timeoutMs: 12000 });
    const hrefs = [...text.matchAll(/href="([^"#]+)"/gi)].map(m => { try { return new URL(m[1], url).toString(); } catch { return ""; } });
    return hrefs.filter(Boolean);
  } catch { return []; }
}

function mockIndex(domain: string): SiteIndex {
  const pages: IndexPage[] = [
    { u: "/blog/ai-search-tips", t: "AI Search Tips", d: "2025-06-01", s: "blog", w: 900, b: [[0, "Why AI search matters"], [2, "Many marketers now invest in generative engine optimization to win citations in AI answers."]] },
    { u: "/blog/generative-engine-optimization", t: "What Is Generative Engine Optimization", d: "2025-03-01", s: "blog", w: 1500, b: [[0, "What"], [2, "generative engine optimization is the practice..."]] },
    { u: "/explorer", t: "Keyword Research Tool", d: "", s: "explorer", w: 400, b: [[0, "Keyword research"], [2, "Find keywords"]] },
  ];
  const now = new Date().toISOString();
  return { domain, status: "ready", startedAt: now, crawledAt: now, cap: 3, urls: pages.map(p => p.u), next: pages.length, failed: 0, pages };
}

export async function startCrawl(domain: string): Promise<SiteIndex> {
  if (process.env.MOCK === "1") { const m = mockIndex(domain); await putJSON(sitePath(domain, "index.json"), m); await putJSON(sitePath(domain, "crawl.json"), { ...m, pages: [] }); return m; }
  const preset = presetFor(domain);
  const rb = await robots(domain);
  let found = await sitemapUrls(domain, rb.sitemaps);
  if (!found.length) found = (await homepageLinks(domain)).map(loc => ({ loc, lastmod: "" }));
  const seen = new Set<string>();
  const urls = found
    .filter(x => { try { const u = new URL(x.loc); return normHost(u.hostname) === domain; } catch { return false; } })
    .map(x => ({ path: normPath(x.loc), lastmod: x.lastmod }))
    .filter(x => x.path && !SKIP_EXT.test(x.path) && !SKIP_PATH.test(x.path) && !disallowed(x.path, rb.disallow))
    .filter(x => (!preset.include || preset.include.test(x.path)) && (!preset.exclude || !preset.exclude.test(x.path)))
    .filter(x => { if (seen.has(x.path)) return false; seen.add(x.path); return true; })
    .sort((a, b) => (b.lastmod || "").localeCompare(a.lastmod || ""))
    .slice(0, preset.cap)
    .map(x => x.path);
  const state: SiteIndex = { domain, status: urls.length ? "crawling" : "failed", error: urls.length ? undefined : "No content URLs found (no sitemap and no links on the homepage).", startedAt: new Date().toISOString(), crawledAt: "", cap: preset.cap, urls, next: 0, failed: 0, pages: [] };
  await putJSON(sitePath(domain, "crawl.json"), state);
  return state;
}

/** Crawl the next batch within a time budget; saves progress so the next call resumes. */
export async function crawlStep(domain: string, budgetMs = 45_000): Promise<SiteIndex> {
  // A new crawl is written to crawl.json and only replaces index.json when complete, so the old index stays usable meanwhile.
  let state = await getJSON<SiteIndex>(sitePath(domain, "crawl.json"), 0);
  const stale = state && state.status === "crawling" && Date.now() - Date.parse(state.startedAt) > 3 * 864e5;
  if (!state || state.status !== "crawling" || stale) state = await startCrawl(domain);
  if (state.status !== "crawling") return state;
  const t0 = Date.now();
  while (state.next < state.urls.length && Date.now() - t0 < budgetMs) {
    const batch = state.urls.slice(state.next, state.next + 24);
    const res = await mapLimit(batch, 8, async (path) => {
      try {
        const { text, url } = await fetchText(`https://${domain}${path}`, { timeoutMs: 12000, maxBytes: 3_000_000 });
        const pg = parseHtml(text, url);
        if (pg.words < 120) return null;
        return { u: path, t: pg.title, d: pg.published, s: path.split("/")[1] || "home", w: pg.words, b: compactBlocks(pg.blocks) } as IndexPage;
      } catch { return undefined; }
    });
    res.forEach(r => { if (r) state!.pages.push(r); else if (r === undefined) state!.failed++; });
    state.next += batch.length;
  }
  if (state.next >= state.urls.length) {
    state.status = "ready"; state.crawledAt = new Date().toISOString();
    await putJSON(sitePath(domain, "index.json"), { ...state, urls: [] });
  }
  await putJSON(sitePath(domain, "crawl.json"), state.status === "ready" ? { ...state, pages: [], urls: [] } : state);
  return state;
}

export async function getIndex(domain: string): Promise<SiteIndex | null> {
  return getJSON<SiteIndex>(sitePath(domain, "index.json"), 10 * 60_000);
}

export async function getCrawl(domain: string): Promise<SiteIndex | null> {
  return getJSON<SiteIndex>(sitePath(domain, "crawl.json"), 0);
}

export function siteSummary(index: SiteIndex | null, crawl: SiteIndex | null) {
  const crawling = crawl && crawl.status === "crawling" ? { done: crawl.next, total: crawl.urls.length, pages: crawl.pages.length, startedAt: crawl.startedAt } : null;
  const failed = crawl && crawl.status === "failed" ? crawl.error || "Crawl failed" : null;
  return {
    ready: !!index && index.status === "ready", fresh: isFresh(index),
    pages: index ? index.pages.length : 0, crawledAt: index ? index.crawledAt : null,
    crawling, failed,
  };
}
