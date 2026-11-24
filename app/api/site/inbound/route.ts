import { getIndex } from "@/lib/crawl";
import { normDomain } from "@/lib/http";
import { searchInbound } from "@/lib/match";
import { json, fail, body } from "@/lib/api";

export const runtime = "nodejs";
export const maxDuration = 60;

// Existing pages whose body text mentions the topic and could link to this post.
export async function POST(req: Request) {
  try {
    const b = await body<{ domain: string; core: string[]; related: string[]; target: string }>(req);
    const index = await getIndex(normDomain(b.domain));
    if (!index || index.status !== "ready") return json({ ready: false });
    return json({ ready: true, ...searchInbound(index.pages, b.core || [], b.related || [], b.target || "") });
  } catch (e) { return fail(e); }
}
