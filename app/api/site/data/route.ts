import { getIndex } from "@/lib/crawl";
import { normDomain } from "@/lib/http";
import { siteKeywords, keywordByUrl } from "@/lib/sitedata";
import { matchTopic, libraryCandidates, toks } from "@/lib/match";
import { json, fail, body, isMock } from "@/lib/api";

export const runtime = "nodejs";
export const maxDuration = 60;

// Site context for one review: link destinations, overlapping pages, keywords the site already ranks for, and the live page's own row.
export async function POST(req: Request) {
  try {
    const b = await body<{ domain: string; heads: string; text: string; query: string; queries: string[]; selfPath: string; internal: string[] }>(req);
    const domain = normDomain(b.domain);
    const index = await getIndex(domain);
    if (!index || index.status !== "ready") return json({ ready: false });
    let kw: Awaited<ReturnType<typeof siteKeywords>> = [], kwError = "";
    try { kw = await siteKeywords(domain, req.headers.get("x-moz-token") || "", isMock()); } catch (e) { kwError = e instanceof Error ? e.message : String(e); }
    const byUrl = keywordByUrl(kw);
    const exclude = new Set([...(b.internal || []), b.selfPath].filter(Boolean));
    const lib = libraryCandidates(index.pages, b.heads || "", b.text || "", exclude, byUrl).map((r, i) => ({ id: "L" + (i + 1), ...r }));
    const matches = matchTopic(index.pages, b.query || "", b.selfPath || "", byUrl);
    const qs = (b.queries || []).map(q => [...new Set(toks(q))]).filter(q => q.length);
    const siteKw = kw.map(k => { const t = new Set(toks(k.keyword)); const s = Math.max(0, ...qs.map(q => q.filter(x => t.has(x)).length / Math.max(q.length, t.size))); return { k, s }; })
      .filter(x => x.s >= 0.6).sort((a, b2) => b2.s - a.s || (b2.k.volume || 0) - (a.k.volume || 0)).slice(0, 10).map(x => x.k);
    const self = b.selfPath ? index.pages.find(p => p.u === b.selfPath) : null;
    const selfRanks = b.selfPath ? kw.filter(k => k.url === b.selfPath) : [];
    return json({ ready: true, pages: index.pages.length, crawledAt: index.crawledAt, library: lib, matches, siteKeywords: siteKw, self: self ? { u: self.u, t: self.t, d: self.d } : null, selfRanks, kwError });
  } catch (e) { return fail(e); }
}
