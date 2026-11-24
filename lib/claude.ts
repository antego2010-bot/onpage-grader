// Anthropic Messages API with the user's own key (never stored).
export class ClaudeError extends Error {
  code: string; status: number;
  constructor(message: string, code = "claude_error", status = 502) { super(message); this.code = code; this.status = status; }
}
export type Source = { url: string; title: string };

const API = "https://api.anthropic.com/v1";
const headers = (key: string) => ({ "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" });

function errFrom(status: number, body: any): ClaudeError {
  const m = body && body.error && body.error.message ? body.error.message : `Anthropic API answered ${status}`;
  if (status === 401) return new ClaudeError("Anthropic rejected the API key. Check it in Settings.", "auth", 401);
  if (status === 429) return new ClaudeError("Claude rate limit reached. Wait a minute and run again.", "rate_limited", 429);
  if (status === 529 || status === 503) return new ClaudeError("Claude is overloaded right now. Try again shortly.", "overloaded", 503);
  return new ClaudeError(m, "claude_" + status, status >= 400 && status < 500 ? 400 : 502);
}

export async function listModels(key: string): Promise<{ id: string; name: string }[]> {
  const res = await fetch(`${API}/models?limit=100`, { headers: headers(key) });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw errFrom(res.status, body);
  return (body.data || []).map((m: any) => ({ id: m.id, name: m.display_name || m.id }));
}

export function extractJSON(text: string): any {
  const t = text.replace(/```(?:json)?/g, "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b <= a) throw new ClaudeError("Claude's answer had no JSON in it. Run again.", "invalid_json", 502);
  try { return JSON.parse(t.slice(a, b + 1)); }
  catch { throw new ClaudeError("Claude's answer couldn't be read. Run again.", "invalid_json", 502); }
}

export async function askJSON(key: string, model: string, prompt: string, opts: { webSearch?: number; maxTokens?: number } = {}): Promise<{ json: any; sources: Source[]; searches: number }> {
  const tools = opts.webSearch ? [{ type: "web_search_20250305", name: "web_search", max_uses: opts.webSearch }] : undefined;
  const messages: any[] = [{ role: "user", content: prompt }];
  const sources = new Map<string, Source>(); let searches = 0; let text = "";
  for (let turn = 0; turn < 4; turn++) {
    const res = await fetch(`${API}/messages`, { method: "POST", headers: headers(key), body: JSON.stringify({ model, max_tokens: opts.maxTokens ?? 12000, messages, ...(tools ? { tools } : {}) }) });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      if (tools && res.status === 400 && body && /web.?search/i.test(JSON.stringify(body))) throw new ClaudeError("Web search isn't enabled for this Anthropic organization. An admin can turn it on in the Claude Console (Settings → Privacy / Tools), or untick 'Use web search' in Settings.", "web_search_disabled", 400);
      throw errFrom(res.status, body);
    }
    for (const c of body.content || []) {
      if (c.type === "text") {
        text += c.text;
        (c.citations || []).forEach((ct: any) => { if (ct.url) sources.set(ct.url, { url: ct.url, title: ct.title || ct.url }); });
      } else if (c.type === "server_tool_use") searches++;
      else if (c.type === "web_search_tool_result" && Array.isArray(c.content)) c.content.forEach((r: any) => { if (r.url && !sources.has(r.url)) sources.set(r.url, { url: r.url, title: r.title || r.url }); });
    }
    if (body.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: body.content }); text = ""; continue; }
    if (body.stop_reason === "max_tokens") throw new ClaudeError("Claude's answer was cut off. Try a shorter draft or run again.", "max_tokens", 502);
    break;
  }
  return { json: extractJSON(text), sources: [...sources.values()], searches };
}
