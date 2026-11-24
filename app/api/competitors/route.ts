import { fetchText, mapLimit } from "@/lib/http";
import { parseHtml } from "@/lib/parse";
import { json, fail, body, isMock } from "@/lib/api";

export const runtime = "nodejs";
export const maxDuration = 60;

const SKIP = /(^|\.)(youtube\.com|youtu\.be|reddit\.com|quora\.com|linkedin\.com|facebook\.com|x\.com|twitter\.com|instagram\.com|tiktok\.com|amazon\.[a-z.]+)$/;

// Fetches the full text of the top-ranking pages so Claude can judge information gain against the real articles.
export async function POST(req: Request) {
  try {
    const { results } = await body<{ results: { pos: number; url: string; title: string }[] }>(req);
    const list = (results || []).slice(0, 10);
    if (isMock()) return json({ competitors: list.map(r => ({ ...r, ok: true, published: "2026-08-01", headings: ["What is GEO", "How it works"], words: 1500, text: "## What is GEO\nGEO is the process of optimizing content for AI answers." })) });
    const out = await mapLimit(list, 6, async (r) => {
      let host = ""; try { host = new URL(r.url).hostname.replace(/^www\./, ""); } catch { return { ...r, ok: false, reason: "bad url" }; }
      if (SKIP.test(host)) return { ...r, ok: false, reason: "video, forum or social page" };
      try {
        const { text, url } = await fetchText(r.url, { timeoutMs: 12000, maxBytes: 3_000_000 });
        const pg = parseHtml(text, url);
        const lines = pg.blocks.filter(b => b.k !== "img" && b.k !== "table").map(b => (/^h[1-3]$/.test(b.k) ? "## " : b.k === "li" ? "- " : "") + b.text);
        let body = lines.join("\n"); if (body.length > 7000) body = body.slice(0, 7000) + "\n[…]";
        return { ...r, ok: true, published: pg.published || pg.modified, headings: pg.blocks.filter(b => /^h[23]$/.test(b.k)).map(b => b.text).slice(0, 25), words: pg.words, text: body };
      } catch (e) { return { ...r, ok: false, reason: e instanceof Error ? e.message : String(e) }; }
    });
    return json({ competitors: out });
  } catch (e) { return fail(e); }
}
