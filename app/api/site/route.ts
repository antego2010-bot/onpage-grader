import { crawlStep, getCrawl, getIndex, siteSummary, isFresh } from "@/lib/crawl";
import { normDomain } from "@/lib/http";
import { mozRpc } from "@/lib/moz";
import { json, fail, body, isMock } from "@/lib/api";

export const runtime = "nodejs";
export const maxDuration = 60;

// GET ?domain= : index status. POST {domain}: crawl the next batch (needs a valid Moz token, to tie crawling to real users).
export async function GET(req: Request) {
  try {
    const domain = normDomain(new URL(req.url).searchParams.get("domain") || "");
    if (!domain) return json({ error: { message: "Enter your site's domain in Settings.", code: "no_domain" } }, 400);
    const [index, crawl] = await Promise.all([getIndex(domain), getCrawl(domain)]);
    return json({ domain, ...siteSummary(index, crawl) });
  } catch (e) { return fail(e); }
}

const verified = new Map<string, number>();
export async function POST(req: Request) {
  try {
    const { domain: raw } = await body<{ domain: string }>(req);
    const domain = normDomain(raw);
    if (!domain) return json({ error: { message: "Enter your site's domain in Settings.", code: "no_domain" } }, 400);
    const token = req.headers.get("x-moz-token") || "";
    if (!isMock()) {
      if (!token) return json({ error: { message: "Add your Moz API token in Settings to index a site.", code: "no_token" } }, 401);
      const k = token.slice(-12);
      if (!verified.has(k)) { await mozRpc(token, "quota.lookup", { path: "api.limits.data.rows" }); verified.set(k, Date.now()); }
    }
    const index = await getIndex(domain);
    const crawl = await getCrawl(domain);
    if (isFresh(index) && !(crawl && crawl.status === "crawling")) return json({ domain, ...siteSummary(index, crawl) });
    await crawlStep(domain, 40_000);
    const [i2, c2] = await Promise.all([getIndex(domain), getCrawl(domain)]);
    return json({ domain, ...siteSummary(i2, c2) });
  } catch (e) { return fail(e); }
}
