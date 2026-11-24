import { crawlStep, getCrawl, getIndex, isFresh } from "@/lib/crawl";
import { refreshGuidance, getGuidance } from "@/lib/guidance";
import { normDomain } from "@/lib/http";
import { json, fail } from "@/lib/api";

export const runtime = "nodejs";
export const maxDuration = 300;

// Daily (vercel.json): re-reads Google's guidance weekly and keeps pre-crawled sites (moz.com + PRECRAWL_DOMAINS) under 30 days old.
export async function GET(req: Request) {
  try {
    // With CRON_SECRET set, Vercel sends it as a Bearer token. Without it, only Vercel's cron user agent is accepted
    // (the job is idempotent: it only refreshes stale data, so this is low-risk).
    const secret = process.env.CRON_SECRET;
    const ok = secret ? req.headers.get("authorization") === `Bearer ${secret}` : /^vercel-cron\//.test(req.headers.get("user-agent") || "");
    if (!ok) return json({ error: { message: "unauthorized" } }, 401);
    const t0 = Date.now(); const log: string[] = [];
    const g = await getGuidance();
    if (!g || (Date.now() - Date.parse(g.fetchedAt)) / 864e5 > 7) { const n = await refreshGuidance(); log.push(`guidance ${n ? n.fetchedAt + (n.changedAt === n.fetchedAt ? " (changed)" : "") : "failed"}`); }
    const domains = [...new Set(["moz.com", ...(process.env.PRECRAWL_DOMAINS || "").split(",").map(normDomain).filter(Boolean)])];
    for (const d of domains) {
      if (Date.now() - t0 > 240_000) break;
      const [index, crawl] = await Promise.all([getIndex(d), getCrawl(d)]);
      if (isFresh(index) && !(crawl && crawl.status === "crawling")) { log.push(`${d}: fresh`); continue; }
      const s = await crawlStep(d, Math.max(10_000, 240_000 - (Date.now() - t0)));
      log.push(`${d}: ${s.status} ${s.next}/${s.urls.length}`);
    }
    return json({ ok: true, log });
  } catch (e) { return fail(e); }
}
