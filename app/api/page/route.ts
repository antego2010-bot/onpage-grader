import { fetchText } from "@/lib/http";
import { parseHtml } from "@/lib/parse";
import { json, fail, body } from "@/lib/api";

export const runtime = "nodejs";
export const maxDuration = 30;

// Reads a live page: text blocks, images with alt text, links, publish date, schema types.
export async function POST(req: Request) {
  try {
    const { url } = await body<{ url: string }>(req);
    const { text, url: final, contentType } = await fetchText(url, { timeoutMs: 20000 });
    if (contentType && !/html|xml/.test(contentType)) return json({ error: { message: "That URL isn't an HTML page.", code: "not_html" } }, 400);
    return json({ page: parseHtml(text, final) });
  } catch (e) { return fail(e); }
}
