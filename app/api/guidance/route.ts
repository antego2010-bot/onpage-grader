import { getGuidance } from "@/lib/guidance";
import { json } from "@/lib/api";
export const runtime = "nodejs";
export async function GET() {
  const g = await getGuidance().catch(() => null);
  return json(g ? { fetchedAt: g.fetchedAt, changedAt: g.changedAt, pages: g.pages.map(p => ({ url: p.url, title: p.title })) } : { fetchedAt: null });
}
