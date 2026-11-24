import { fetchText } from "./http";
import { parseHtml } from "./parse";
import { getJSON, putJSON } from "./store";

// Google's guidance, re-read on a schedule so prompts follow the current wording.
export const GUIDE_URLS = [
  "https://developers.google.com/search/docs/fundamentals/ai-optimization-guide",
  "https://developers.google.com/search/docs/fundamentals/creating-helpful-content",
];
export type Guidance = { fetchedAt: string; changedAt: string; hash: string; pages: { url: string; title: string; text: string }[]; text: string };

function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

export async function refreshGuidance(): Promise<Guidance | null> {
  const prev = await getJSON<Guidance>("guidance.json", 0);
  const pages: Guidance["pages"] = [];
  for (const url of GUIDE_URLS) {
    try {
      const { text, url: final } = await fetchText(url, { timeoutMs: 15000 });
      const pg = parseHtml(text, final);
      const body = pg.blocks.filter(b => b.k !== "img" && b.k !== "table").map(b => (/^h/.test(b.k) ? "## " : b.k === "li" ? "- " : "") + b.text).join("\n");
      pages.push({ url, title: pg.title, text: body.slice(0, 9000) });
    } catch { /* keep previous copy of this page */ const old = prev?.pages.find(p => p.url === url); if (old) pages.push(old); }
  }
  if (!pages.length) return prev;
  const text = pages.map(p => `# ${p.title} (${p.url})\n${p.text}`).join("\n\n");
  const h = hash(text);
  const now = new Date().toISOString();
  const g: Guidance = { fetchedAt: now, changedAt: prev && prev.hash === h ? prev.changedAt : now, hash: h, pages, text };
  await putJSON("guidance.json", g);
  return g;
}

export async function getGuidance(): Promise<Guidance | null> {
  return getJSON<Guidance>("guidance.json", 6 * 3600_000);
}
