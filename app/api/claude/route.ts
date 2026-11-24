import { askJSON } from "@/lib/claude";
import { TASKS } from "@/lib/prompts";
import { getGuidance } from "@/lib/guidance";
import { json, fail, body, isMock } from "@/lib/api";
import { mockClaude } from "@/lib/mock";

export const runtime = "nodejs";
export const maxDuration = 300;

// Runs one review task with the caller's own Anthropic key. Prompts live on the server (lib/prompts.ts).
export async function POST(req: Request) {
  try {
    const { task, ctx, model, webSearch } = await body<{ task: string; ctx: Record<string, unknown>; model: string; webSearch?: boolean }>(req);
    const t = TASKS[task];
    if (!t) return json({ error: { message: "Unknown task", code: "bad_task" } }, 400);
    if (isMock()) return json({ json: mockClaude(task), sources: [], searches: 0 });
    const key = req.headers.get("x-claude-key") || "";
    if (!key) return json({ error: { message: "Add your Claude API key in Settings.", code: "no_key" } }, 401);
    if (!model) return json({ error: { message: "Choose a Claude model in Settings.", code: "no_model" } }, 400);
    const web = webSearch && t.web ? (task === "refresh" ? 5 : 6) : 0;
    const full = { ...ctx, webSearch: web };
    if (["value_trust", "intent_structure", "refresh"].includes(task)) {
      const g = await getGuidance().catch(() => null);
      if (g) (full as Record<string, unknown>).guidance = { fetchedAt: g.fetchedAt.slice(0, 10), text: g.text.slice(0, 14000) };
    }
    const out = await askJSON(key, model, t.build(full), { webSearch: web, maxTokens: t.maxTokens });
    return json(out);
  } catch (e) { return fail(e); }
}
