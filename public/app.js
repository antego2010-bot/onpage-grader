(() => {
"use strict";
// ================= constants =================
// On-page grader for SEO & AI Search (Vercel version). Keys are the user's own: kept in this browser, sent per request, never stored on the server.
const SQ = (keyword) => ({ keyword, locale: "en-US", device: "desktop", engine: "google" });
// On mozapitools.app the page is served through the shared domain; API calls go straight to this tool's own server.
const API_BASE = /(^|\.)mozapitools\.app$/.test(location.hostname) ? "https://onpage-grader.vercel.app" : "";
const CONCL_RE = /^\s*(in\s+)?(conclusion|conclusions|final thoughts|closing thoughts|wrapping (it )?up|wrap[- ]up|to sum (it )?up|summing up|in summary|summary|the bottom line|bottom line|over to you|tl;?dr|parting thoughts|last words)\b/i;
const TYPE_LABEL = {};

const GROUPS = [
  { id: "value", title: "Competitive gap analysis", q: "What do the top 10 cover, have you covered it, and what can only you add?", factors: { gap_topics: "What the top 10 cover", gap_missed: "What they missed", asset: "Net-new asset ideas" } },
  { id: "trust", title: "Evidence and trust", q: "Can a reader (and an AI system) trust and verify it?", factors: { evidence: "Evidence for claims", specificity: "Specific, direct claims", freshness: "Accuracy and freshness", tone: "Helpful, not promotional", author: "Author experience in the text" } },
  { id: "answer", title: "Satisfying search intent", q: "Does it give searchers what they came for, fast?", factors: { front_load: "Answer up front", followups: "Follow-up questions", intent_format: "Format matches intent", done_test: "Actionable advice" } },
  { id: "passages", title: "Passages AI can quote", q: "Could each section be lifted into an answer on its own?", factors: { self_contained: "Self-contained sections", headings: "Descriptive headings", naming: "Consistent naming" } },
  { id: "reading", title: "Reading experience", q: "If someone landed on this cold, how easy would it be to read?", factors: { ease: "Ease of reading", visuals: "Images and alt text", scannability: "Scannability" } },
  { id: "connect", title: "Linking suggestions", q: "Links from this post, links to it from existing pages on your site, and overlap with what you already have.", factors: { internal_links: "Internal links", overlap: "Overlap with existing pages" } },
];
const FACTOR_GROUP = {}; GROUPS.forEach(g => Object.keys(g.factors).forEach(f => FACTOR_GROUP[f] = g.id));
const FACTOR_HELP = {
  gap_topics: "The subtopics at least 3 of the top 10 cover, and whether your draft covers each one.",
  gap_missed: "What the ranking pages miss that your audience wants: the extra that sets the piece apart.",
  info_gain: "What the piece adds beyond the pages already ranking (compared with the full text of the US top 10 from Moz).",
  experience: "Your own data, tool screenshots, tests, customer examples, the author's own results.",
  asset: "A tool, template, video, dataset or skill that makes the piece one of a kind.",
  evidence: "Claims stated as fact without a source; with web search on, Claude finds real sources and Moz checks their Domain Authority and Spam Score.",
  specificity: "Concrete, checkable statements instead of vague or heavily hedged ones.",
  freshness: "Outdated stats, features or screenshots; easily checked errors.",
  tone: "Product mentions that help the reader rather than pitch.",
  author: "Whether the author's own expertise shows in the writing.",
  front_load: "The answer the reader came for appears in the first lines, not buried.",
  followups: "The follow-up questions searchers (and AI fan-out) ask: People Also Ask and Moz suggestions.",
  intent_format: "Steps for how-tos, tables for comparisons, a crisp definition for 'what is'.",
  done_test: "Can the reader act on it without searching again? Clear steps, specifics and a next step.",
  self_contained: "Each section makes sense when quoted alone: no 'as mentioned above'.",
  headings: "Headings say what the section answers.",
  naming: "Tools, people and concepts named the same way throughout; terms defined on first use.",
  ease: "Flesch-Kincaid grade and reading ease, sentence length, and sections that read much harder than the rest. Sentences that make a reader pause, with rewrites, are listed below.",
  visuals: "Image coverage, alt text and long text-only stretches. Specific graphic ideas get their own section.",
  scannability: "Paragraph length, lists, tables; important text not hidden.",
  internal_links: "Both ways: links this post should add, and existing pages on your site that should link to it (from your site index).",
  overlap: "Whether this competes with an existing page on your site (site index + Moz ranking keywords).",
};

// ================= helpers =================
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (v) => { if (v === "" || v == null) return null; const n = Number(String(v).replace(/,/g, "")); return Number.isFinite(n) ? n : null; };
const fmt = (n) => n == null || n === "" ? "–" : Number(n).toLocaleString("en-US", { maximumFractionDigits: 1 });
const normQ = (s) => String(s ?? "").replace(/[‘’‛]/g, "'").replace(/[“”]/g, '"').replace(/ /g, " ");
const words = (s) => (String(s).match(/\S+/g) || []).length;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const safeUrl = (u) => /^https:\/\//.test(String(u || "")) ? String(u) : "";
const linkTo = (u, label) => { const s = safeUrl(full(u)); return s ? `<a href="${esc(s)}" target="_blank" rel="noopener">${esc(label ?? u)}</a>` : esc(label ?? u); };
const domainOf = (u) => { try { return new URL(/^https?:/.test(u) ? u : "https://" + u).hostname.replace(/^www\./, ""); } catch (e) { return String(u || "").replace(/^www\./, ""); } };
function toast(msg) { const t = $("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 3200); }
function setStatus(kind, text) { $("status").innerHTML = `<span class="dot ${kind}"></span>${esc(text)}`; }
function pageNotice(kind, html) { const n = $("page-notice"); if (!html) { n.hidden = true; n.innerHTML = ""; return; } n.className = "notice " + (kind || ""); n.innerHTML = html; n.hidden = false; }
async function copyText(t) { try { await navigator.clipboard.writeText(t); toast("Copied."); } catch (e) { toast("Couldn't copy: your browser blocked it."); } }

// ================= state, settings and API =================
const S = { draft: null, review: null, running: false, site: null };
const SKEY = "og:settings";
function loadSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(SKEY) || sessionStorage.getItem(SKEY) || "{}"); } catch (e) {}
  return { moz: "", claude: "", model: "", domain: "", brand: "", web: true, remember: false, size: 500, sections: "", ...s };
}
let CFG = loadSettings();
function saveSettings() {
  const data = JSON.stringify(CFG);
  try { if (CFG.remember) { localStorage.setItem(SKEY, data); sessionStorage.removeItem(SKEY); } else { sessionStorage.setItem(SKEY, data); localStorage.removeItem(SKEY); } } catch (e) {}
}
const brand = () => CFG.brand || (CFG.domain ? CFG.domain.split(".")[0].replace(/^./, c => c.toUpperCase()) : "Your site");
const siteDomain = () => String(CFG.domain || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
const isMozHref = (h) => { const d = siteDomain(); return (/^\//.test(h) && !/^\/\//.test(h)) || (d && new RegExp("^https?://(www\\.)?" + d.replace(/\./g, "\\.") + "(/|$)", "i").test(h)); };
const normPath = (u) => { let s = String(u || "").trim(); try { if (/^https?:/i.test(s)) s = new URL(s).pathname; } catch (e) {} s = s.split(/[?#]/)[0].replace(/\/+$/, ""); return s || "/"; };
const full = (p) => /^https?:/.test(p) ? p : "https://" + (siteDomain() || "example.com") + p;

class ApiError extends Error { constructor(message, code, status) { super(message); this.code = code; this.status = status; } }
async function api(path, payload, opts = {}) {
  const headers = { "content-type": "application/json" };
  if (CFG.moz) headers["x-moz-token"] = CFG.moz;
  if (CFG.claude) headers["x-claude-key"] = CFG.claude;
  const res = await fetch(API_BASE + "/api/" + path, { method: payload === undefined ? "GET" : "POST", headers, body: payload === undefined ? undefined : JSON.stringify(payload), signal: opts.signal });
  let data = null; try { data = await res.json(); } catch (e) {}
  if (!res.ok) { const er = (data && data.error) || {}; throw new ApiError(er.message || `Request failed (${res.status})`, er.code || "http_" + res.status, res.status); }
  return data;
}

// ================= tabs =================
const VIEWS = ["content", "feedback", "editor", "how", "settings"];
function showTab(name) {
  if (!VIEWS.includes(name)) name = "content";
  document.querySelectorAll("nav.tabs a").forEach(a => a.setAttribute("aria-current", a.dataset.tab === name ? "page" : "false"));
  VIEWS.forEach(v => $("view-" + v).hidden = v !== name);
  if (name === "editor") edShow();
}
window.addEventListener("hashchange", () => showTab(location.hash.slice(1)));

// ================= settings view =================
function settingsReady() { return !!(CFG.moz && CFG.claude && CFG.model && siteDomain()); }
function renderSettings() {
  $("s-moz").value = CFG.moz; $("s-claude").value = CFG.claude; $("s-domain").value = CFG.domain; $("s-brand").value = CFG.brand;
  $("s-web").checked = CFG.web !== false; $("s-remember").checked = !!CFG.remember; $("s-sections").value = CFG.sections || ""; renderSizes();
  const sel = $("s-model");
  if (CFG.model && ![...sel.options].some(o => o.value === CFG.model)) sel.innerHTML = `<option value="${esc(CFG.model)}">${esc(CFG.model)}</option>` + sel.innerHTML;
  sel.value = CFG.model || "";
  updateStatus();
}
function updateStatus() {
  const missing = [!CFG.moz && "Moz API token", !CFG.claude && "Claude API key", !CFG.model && "Claude model", !siteDomain() && "your site's domain"].filter(Boolean);
  if (missing.length) setStatus("busy", "Settings needed: " + missing.join(", "));
  else setStatus(S.site && S.site.ready ? "ok" : "busy", `${siteDomain()} · ${S.site && S.site.ready ? `${fmt(S.site.pages)} pages indexed` : S.site && S.site.crawling ? "indexing…" : "site not indexed yet"} · model ${CFG.model}`);
  $("settings-cta").hidden = !missing.length;
}
async function loadModels() {
  const sel = $("s-model"), btn = $("s-models");
  if (!CFG.claude) { toast("Paste your Claude API key first."); return; }
  btn.disabled = true; btn.textContent = "Loading…";
  try {
    const { models } = await api("models");
    const pref = (m) => /opus/i.test(m.id) ? 0 : /sonnet/i.test(m.id) ? 1 : 2;
    const list = models.slice().sort((a, b) => pref(a) - pref(b));
    sel.innerHTML = list.map(m => `<option value="${esc(m.id)}">${esc(m.name)} (${esc(m.id)})</option>`).join("");
    if (!CFG.model || !list.some(m => m.id === CFG.model)) CFG.model = (list.find(m => /sonnet/i.test(m.id)) || list[0] || {}).id || "";
    sel.value = CFG.model; saveSettings(); updateStatus();
    toast(`${list.length} models available.`);
  } catch (e) { $("s-msg").textContent = e.message; }
  finally { btn.disabled = false; btn.textContent = "Load models"; }
}
async function refreshSite() {
  const d = siteDomain(); if (!d) { S.site = null; renderSite(); return; }
  try { S.site = await api("site?domain=" + encodeURIComponent(d)); } catch (e) { S.site = { error: e.message }; }
  renderSite(); updateStatus();
}
const SIZE_INFO = {
  500: { time: "2–4 min", usable: "about 1 min" },
  1000: { time: "5–8 min", usable: "about 1 min" },
  2500: { time: "12–20 min", usable: "about 1 min" },
  5000: { time: "25–40 min", usable: "about 1 min" },
};
function renderSizes() {
  const cur = Number(CFG.size) || 500;
  $("s-sizes").innerHTML = `<table class="mini"><thead><tr><th></th><th>Pages</th><th>Time to finish</th><th>Moz API</th><th>Claude API</th></tr></thead><tbody>${[500, 1000, 2500, 5000].map(n => `<tr><td><input type="radio" name="s-size" value="${n}" ${n === cur ? "checked" : ""} aria-label="${n} pages"></td><td><b>${fmt(n)}</b></td><td>${SIZE_INFO[n].time}</td><td>about 200 rows</td><td>none</td></tr>`).join("")}</tbody></table>
  <p class="hint" style="margin:6px 0 0">Every size costs the same in API usage: the crawl itself reads your public pages and uses no Moz or Claude calls. The only Moz cost is one look-up of the keywords your site ranks for (about 200 rows), shared by everyone and reused for 30 days. Bigger sizes just take longer. Reviews can start once ${fmt(300)} pages are in (${SIZE_INFO[500].usable}); the rest keeps indexing while this page is open, and the nightly run finishes anything left. A bigger index doesn't make reviews cost more either.</p>`;
  document.querySelectorAll('input[name="s-size"]').forEach(r => r.onchange = () => { CFG.size = Number(r.value); saveSettings(); renderSite(); });
}
function renderSite() {
  const el = $("s-site"), s = S.site;
  if (!siteDomain()) { el.innerHTML = '<span class="muted small">Enter your domain above.</span>'; $("s-index").hidden = true; return; }
  $("s-index").hidden = false;
  if (!s) { el.innerHTML = '<span class="muted small">Checking…</span>'; return; }
  if (s.error) { el.innerHTML = `<span class="src-bad small">${esc(s.error)}</span>`; return; }
  const parts = [];
  if (s.ready) parts.push(`<span class="pill ${s.fresh ? "good" : "warn"}">${fmt(s.pages)} pages indexed${s.partial ? " so far" : ""}</span> <span class="small muted">${s.partial ? "usable for reviews now, still indexing" : `crawled ${esc(String(s.crawledAt || "").slice(0, 10))}`}${s.cap ? ` · size ${fmt(s.cap)}` : ""}${(s.sections || []).length ? ` · sections ${esc(s.sections.join(", "))}` : ""}${s.fresh || s.partial ? "" : " · over 30 days old, re-index"}</span>`);
  else parts.push('<span class="pill warn">Not indexed yet</span> <span class="small muted">Linking suggestions and overlap need your site indexed once (reused by everyone for 30 days).</span>');
  if (s.crawling) parts.push(`<span class="progress"><span class="spinner"></span>${S.indexing ? "Indexing" : "Indexing paused (continues while this page is open, or tonight)"}: ${fmt(s.crawling.done)} of ${fmt(s.crawling.total)} URLs checked, ${fmt(s.crawling.pages)} pages kept</span>`);
  if (s.failed) parts.push(`<span class="src-bad small">${esc(s.failed)}</span>`);
  el.innerHTML = parts.join("<br>");
  const wantSize = Number(CFG.size) || 500, curSize = s.cap || 0;
  $("s-index").textContent = s.crawling && !S.indexing ? "Continue indexing" : s.ready && curSize === wantSize ? "Re-index now" : s.ready ? `Re-index at ${fmt(wantSize)} pages` : `Index my site (${fmt(wantSize)} pages)`;
  $("s-index").disabled = !!S.indexing;
}
/** Crawls in steps. Resolves as soon as the index is usable (opts.untilUsable) or complete; keeps going in the background meanwhile. */
function indexSite(onProgress, opts = {}) {
  const d = siteDomain(); if (!d) return Promise.reject(new ApiError("Enter your site's domain in Settings.", "no_domain"));
  const waitFor = (cond) => new Promise((resolve, reject) => {
    const check = () => { const s = S.site; if (s && cond(s)) return resolve(s); if (S.indexError) return reject(S.indexError); if (!S.indexing) return s && s.ready ? resolve(s) : reject(new ApiError("Indexing stopped.", "crawl_stopped")); setTimeout(check, 800); };
    check();
  });
  if (!S.indexing) {
    S.indexError = null;
    let first = !!opts.restart;
    S.indexing = (async () => {
      try {
        for (let i = 0; i < 400; i++) {
          const s = await api("site", { domain: d, cap: Number(CFG.size) || 500, sections: CFG.sections || "", restart: first });
          first = false;
          S.site = s; renderSite(); updateStatus();
          if (onProgress) onProgress(s);
          if (s.failed && !s.ready) throw new ApiError(s.failed, "crawl_failed");
          if (s.ready && !s.crawling) return s;
        }
      } catch (e) { S.indexError = e; throw e; }
      finally { S.indexing = null; renderSite(); }
    })();
    S.indexing.catch(() => {});
  }
  return opts.untilUsable ? waitFor(s => s.ready) : waitFor(s => s.ready && !s.crawling);
}
function confirmBox() { return true; }
function bindSettings() {
  const upd = () => {
    const domainChanged = siteDomain() !== $("s-domain").value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
    CFG.moz = $("s-moz").value.trim(); CFG.claude = $("s-claude").value.trim(); CFG.domain = $("s-domain").value.trim(); CFG.brand = $("s-brand").value.trim();
    CFG.model = $("s-model").value; CFG.web = $("s-web").checked; CFG.remember = $("s-remember").checked; CFG.sections = $("s-sections").value.trim();
    saveSettings(); updateStatus(); if (domainChanged) { S.site = null; refreshSite(); }
  };
  ["s-moz", "s-claude", "s-domain", "s-brand", "s-sections"].forEach(id => $(id).addEventListener("change", upd));
  ["s-model", "s-web", "s-remember"].forEach(id => $(id).addEventListener("change", upd));
  $("s-models").onclick = () => { upd(); loadModels(); };
  $("s-index").onclick = async () => {
    upd();
    const s = S.site || {};
    const restart = !(s.crawling && !S.indexing) && (!!s.ready || !!s.crawling);
    if (restart && s.ready && !confirmBox()) return;
    try { await indexSite(null, { restart }); toast("Site indexed."); } catch (e) { $("s-msg").textContent = e.message; }
  };
  $("s-forget").onclick = () => { try { localStorage.removeItem(SKEY); sessionStorage.removeItem(SKEY); } catch (e) {} CFG = loadSettings(); renderSettings(); toast("Keys removed from this browser."); };
}

// ================= draft parsing =================
async function inflateRaw(u8) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer()); }
async function unzip(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("That file isn't a .docx (no zip directory found).");
  const n = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true);
  const files = {};
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
    files[name] = { method, csize, off };
    p += 46 + nl + xl + cl;
  }
  return async (name) => {
    const f = files[name]; if (!f) return null;
    const lnl = dv.getUint16(f.off + 26, true), lxl = dv.getUint16(f.off + 28, true);
    const start = f.off + 30 + lnl + lxl, data = u8.subarray(start, start + f.csize);
    const out = f.method === 0 ? data : await inflateRaw(data);
    return new TextDecoder().decode(out);
  };
}
const kids = (el, name) => [...el.childNodes].filter(n => n.nodeType === 1 && n.localName === name);
const attr = (el, name) => { if (!el) return null; for (const a of el.attributes) if (a.localName === name) return a.value; return null; };
async function parseDocx(buf) {
  const get = await unzip(buf);
  const docXml = await get("word/document.xml"); if (!docXml) throw new Error("No document.xml in that file.");
  const relsXml = await get("word/_rels/document.xml.rels"), stylesXml = await get("word/styles.xml");
  const P = (s) => new DOMParser().parseFromString(s, "application/xml");
  const rels = {}; if (relsXml) for (const r of P(relsXml).getElementsByTagName("Relationship")) rels[r.getAttribute("Id")] = r.getAttribute("Target");
  const styles = {}; if (stylesXml) for (const s of P(stylesXml).getElementsByTagNameNS("*", "style")) { const nm = s.getElementsByTagNameNS("*", "name")[0]; styles[attr(s, "styleId")] = (attr(nm, "val") || "").toLowerCase(); }
  const doc = P(docXml), body = doc.getElementsByTagNameNS("*", "body")[0];
  const blocks = [];
  function paraText(p) {
    let text = ""; const links = [];
    const walk = (node) => {
      for (const c of node.childNodes) {
        if (c.nodeType !== 1) continue;
        const ln = c.localName;
        if (ln === "t") text += c.textContent;
        else if (ln === "tab" || ln === "br" || ln === "cr") text += " ";
        else if (ln === "hyperlink") { const id = attr(c, "id"); const h = id ? rels[id] : (attr(c, "anchor") ? "#" + attr(c, "anchor") : null); const s0 = text.length; walk(c); if (h) links.push({ href: h, text: text.slice(s0) }); }
        else if (ln === "pPr" || ln === "rPr" || ln === "instrText" || ln === "delText" || ln === "footnoteReference" || ln === "commentReference" || ln === "drawing" || ln === "pict") continue;
        else walk(c);
      }
    };
    walk(p);
    return { text, links };
  }
  function addPara(p, inTable) {
    // images: one block per drawing, with its alt text (docPr descr/title)
    for (const dp of p.getElementsByTagNameNS("*", "docPr")) blocks.push({ k: "img", text: "", alt: normQ(attr(dp, "descr") || attr(dp, "title") || "").trim(), links: [] });
    const pPr = kids(p, "pPr")[0];
    const sid = pPr ? attr(kids(pPr, "pStyle")[0], "val") : null;
    const sname = (sid && styles[sid]) || (sid || "").toLowerCase();
    const outl = pPr ? attr(kids(pPr, "outlineLvl")[0], "val") : null;
    const isList = pPr && kids(pPr, "numPr").length > 0;
    let k = inTable ? "td" : isList ? "li" : "p";
    const hm = sname.match(/heading\s*(\d)/) || (sid || "").match(/^Heading(\d)$/);
    if (sname === "title") k = "h1";
    else if (hm) k = "h" + Math.min(5, Number(hm[1]));
    else if (outl != null && !inTable) k = "h" + Math.min(5, Number(outl) + 1);
    const { text, links } = paraText(p);
    const t = text.replace(/\s+/g, " ").trim();
    if (!t) return;
    blocks.push({ k, text: t, links: links.filter(l => l.href && l.text.trim()).map(l => ({ href: l.href, text: l.text.replace(/\s+/g, " ").trim() })) });
  }
  for (const c of body.childNodes) {
    if (c.nodeType !== 1) continue;
    if (c.localName === "p") addPara(c, false);
    else if (c.localName === "tbl") { blocks.push({ k: "table", text: "", links: [] }); for (const p of c.getElementsByTagNameNS("*", "p")) addPara(p, true); }
    else if (c.localName === "sdt") for (const p of c.getElementsByTagNameNS("*", "p")) addPara(p, false);
  }
  return blocks;
}
function parsePaste(txt) {
  const blocks = []; let inTable = false;
  for (let line of String(txt).split(/\r?\n/)) {
    line = line.trim(); if (!line) { inTable = false; continue; }
    let k = "p", m;
    if ((m = line.match(/^!\[([^\]]*)\]\([^)]*\)$/))) { blocks.push({ k: "img", text: "", alt: m[1].trim(), links: [] }); continue; }
    if (/^\[(image|img|graphic|screenshot)[^\]]*\]$/i.test(line)) { blocks.push({ k: "img", text: "", alt: "", links: [] }); continue; }
    if (/^\|.*\|$/.test(line)) { if (/^\|[\s:|-]+\|$/.test(line)) continue; if (!inTable) blocks.push({ k: "table", text: "", links: [] }); inTable = true; k = "td"; line = line.replace(/^\||\|$/g, "").split("|").map(s => s.trim()).join(" · "); }
    else inTable = false;
    if ((m = line.match(/^(#{1,5})\s+(.*)$/))) { k = "h" + m[1].length; line = m[2]; }
    else if ((m = line.match(/^([-*•]|\d+[.)])\s+(.*)$/))) { k = "li"; line = m[2]; }
    const links = []; let text = "", last = 0, mm; const re = /\[([^\]]+)\]\(([^)\s]+)\)/g;
    while ((mm = re.exec(line))) { text += line.slice(last, mm.index); links.push({ href: mm[2], text: mm[1] }); text += mm[1]; last = re.lastIndex; }
    text += line.slice(last);
    blocks.push({ k, text: text.replace(/\s+/g, " ").trim(), links });
  }
  return blocks;
}
function toISODate(v) {
  if (v == null || v === "") return "";
  if (typeof v === "number" && v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
  const s = String(v).trim(); if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const t = Date.parse(s); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : "";
}
const isOld = (iso) => !!iso && (Date.now() - Date.parse(iso)) / 864e5 > 180;
function pageToBlocks(pg) {
  const K = ["h2", "h3", "p", "li"];
  const blocks = [{ k: "h1", text: String(pg.t || "").replace(/\s*[-|]\s*Moz$/, ""), links: [] }];
  pg.b.forEach(b => blocks.push({ k: K[b[0]] || "p", text: b[1], links: (b[2] || []).map(([h, t]) => ({ href: h, text: t })) }));
  return blocks;
}
function buildDraft(blocks, source, opts = {}) {
  blocks = blocks.map((b, i) => ({ ...b, id: "B" + (i + 1), text: normQ(b.text), links: (b.links || []).map(l => ({ ...l, text: normQ(l.text) })) }));
  let start = -1;
  blocks.forEach((b, i) => { if (b.k === "h1") start = i; });
  if (start < 0) { const f = blocks.findIndex(b => b.text.length > 3); if (f >= 0 && blocks[f].text.length < 140 && !/^h[2-5]$/.test(blocks[f].k)) { blocks[f].k = "h1"; start = f; } }
  const d = { blocks, source, start: Math.max(0, start), imagesKnown: opts.imagesKnown !== false, livePath: opts.livePath || "", published: opts.published || "" };
  zoneDraft(d);
  return d;
}
function zoneDraft(d) {
  const blocks = d.blocks, start = d.start, art = blocks.slice(start);
  d.title = art[0] ? art[0].text : "Untitled draft";
  let seenH2 = false, zone = "intro", head = "";
  const hasH2 = art.some(b => b.k === "h2");
  blocks.forEach((b, i) => {
    b.head = "";
    if (i < start) { b.zone = "brief"; return; }
    if (i === start && /^h/.test(b.k)) { b.zone = "title"; return; }
    if (b.k === "h1") { b.zone = "title"; return; }
    if (b.k === "h2" || (!hasH2 && b.k === "h3")) { seenH2 = true; head = b.text; zone = CONCL_RE.test(b.text) ? "concl" : "body"; b.zone = "head"; b.head = head; return; }
    if (/^h\d$/.test(b.k)) { b.zone = "head"; b.head = head; return; }
    b.zone = seenH2 ? zone : "intro"; b.head = head;
  });
  d.art = blocks.filter(b => b.zone !== "brief");
  const linksAll = d.art.flatMap(b => b.links.map(l => ({ ...l, block: b.id })));
  d.internal = [...new Set(linksAll.filter(l => isMozHref(l.href)).map(l => normPath(l.href)))];
  d.external = linksAll.filter(l => /^https?:/i.test(l.href) && !isMozHref(l.href));
  d.words = d.art.filter(b => !/^h/.test(b.k)).reduce((a, b) => a + words(b.text), 0);
  d.stats = draftStats(d);
  return d;
}
function draftStats(d) {
  const art = d.art;
  const paras = art.filter(b => b.k === "p");
  const longParas = paras.filter(b => words(b.text) > 110);
  // longest run of prose with no visual break (image, table, list, subheading)
  let run = 0, longest = 0, longestAt = "";
  art.forEach(b => {
    if (b.k === "p") { run += words(b.text); if (run > longest) { longest = run; longestAt = b.head; } }
    else if (b.k === "img" || b.k === "table" || b.k === "li" || /^h[2-5]$/.test(b.k)) run = 0;
  });
  const firstH2 = art.findIndex(b => b.k === "h2");
  const introWords = art.slice(1, firstH2 < 0 ? art.length : firstH2).filter(b => !/^h/.test(b.k)).reduce((a, b) => a + words(b.text), 0);
  const imgs = art.filter(b => b.k === "img");
  const h2s = art.filter(b => b.k === "h2");
  return {
    words: d.words, h2: h2s.length, h3: art.filter(b => b.k === "h3").length,
    paragraphs: paras.length, avgPara: paras.length ? Math.round(paras.reduce((a, b) => a + words(b.text), 0) / paras.length) : 0,
    longParas: longParas.length, longestRun: longest, longestRunAt: longestAt,
    lists: art.filter(b => b.k === "li").length, tables: art.filter(b => b.k === "table").length,
    images: d.imagesKnown ? imgs.length : null, imagesNoAlt: d.imagesKnown ? imgs.filter(b => !b.alt).length : null,
    wordsPerImage: d.imagesKnown && imgs.length ? Math.round(d.words / imgs.length) : null,
    internal: d.internal.length, external: d.external.length, introWords,
    questionH2: h2s.filter(b => /\?\s*$/.test(b.text) || /^(what|why|how|when|which|who|where|can|do|does|is|are|should)\b/i.test(b.text)).length,
    read: readability(art),
  };
}
// ---- readability (Flesch-Kincaid), computed from body paragraphs and list items ----
function syllables(w) {
  w = String(w).toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return 1;
  if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|[^laeiouy]ed|[^laeiouy]e)$/, m => m[0]).replace(/^y/, "");
  const m = w.match(/[aeiouy]{1,2}/g);
  return Math.max(1, m ? m.length : 1);
}
const wordList = (s) => String(s).match(/[A-Za-z0-9][A-Za-z0-9'’-]*/g) || [];
function sentencesOf(text) {
  const t = String(text).replace(/https?:\/\/\S+/g, "link").replace(/\b(e\.g|i\.e|etc|vs|Mr|Mrs|Ms|Dr|St|U\.S|U\.K|approx|incl)\./gi, m => m.replace(/\./g, ""));
  return t.split(/(?<=[.!?…])["'”’)]*\s+(?=["'“‘(]?[A-Z0-9])/).map(s => s.trim()).filter(s => wordList(s).length);
}
const PASSIVE_RE = /\b(am|is|are|was|were|be|been|being)\s+(\w+ly\s+)?(\w+ed|known|written|given|shown|seen|done|made|taken|built|found|chosen|driven|drawn|held|kept|left|lost|paid|sent|told|understood|bought|brought|caught|thought|taught|run|read|set|put|hidden|forgotten|begun|broken|spoken)\b/i;
function readability(art) {
  const body = art.filter(b => b.k === "p" || b.k === "li");
  let S = 0, W = 0, Y = 0, complex = 0, passive = 0;
  const sents = [], secs = new Map();
  body.forEach(b => {
    sentencesOf(b.text).forEach(s => {
      const ws = wordList(s); if (!ws.length) return;
      const sy = ws.map(syllables);
      const y = sy.reduce((a, n) => a + n, 0);
      S++; W += ws.length; Y += y; complex += sy.filter(n => n >= 3).length;
      if (PASSIVE_RE.test(s)) passive++;
      sents.push({ block: b.id, head: b.head || "", text: s, words: ws.length });
      const k = b.head || "Introduction";
      const o = secs.get(k) || { head: k, block: b.id, S: 0, W: 0, Y: 0 }; o.S++; o.W += ws.length; o.Y += y; secs.set(k, o);
    });
  });
  if (!S || W < 30) return null;
  const fk = (w, s, y) => 0.39 * w / s + 11.8 * y / w - 15.59;
  const fre = (w, s, y) => 206.835 - 1.015 * w / s - 84.6 * y / w;
  const r1 = n => Math.round(n * 10) / 10;
  const long = sents.filter(s => s.words > 25).sort((a, b) => b.words - a.words);
  const sections = [...secs.values()].filter(o => o.W >= 60).map(o => ({ head: o.head, block: o.block, words: o.W, grade: r1(Math.max(0, fk(o.W, o.S, o.Y))), ease: Math.round(Math.min(100, Math.max(0, fre(o.W, o.S, o.Y)))), avgSentence: Math.round(o.W / o.S) })).sort((a, b) => b.grade - a.grade);
  return {
    grade: r1(Math.max(0, fk(W, S, Y))), ease: Math.round(Math.min(100, Math.max(0, fre(W, S, Y)))),
    sentences: S, words: W, avgSentence: r1(W / S),
    longSentences: long.length, veryLong: sents.filter(s => s.words > 35).length,
    longest: long.slice(0, 12).map(s => ({ block: s.block, head: s.head, words: s.words, text: s.text.length > 600 ? s.text.slice(0, 600) + "…" : s.text })),
    complexPct: Math.round(complex / W * 100), passive, passivePct: Math.round(passive / S * 100), sections,
  };
}
const easeLabel = (e) => e == null ? "" : e >= 80 ? "Very easy" : e >= 70 ? "Easy" : e >= 60 ? "Plain English" : e >= 50 ? "Fairly hard" : e >= 30 ? "Hard" : "Very hard";
const gradeLabel = (g) => g == null ? "" : g <= 6 ? "very easy" : g <= 8 ? "easy" : g <= 10 ? "standard" : g <= 12 ? "fairly hard" : g <= 15 ? "hard" : "very hard";
// draft as numbered lines for Claude, with links inline as markdown
function blockWithLinks(b) {
  let t = b.text;
  for (const l of b.links) { const i = t.indexOf(l.text); if (i >= 0 && l.text) t = t.slice(0, i) + `[${l.text}](${l.href})` + t.slice(i + l.text.length); }
  return t;
}
function draftForClaude(d, maxChars = 70000) {
  const out = [];
  d.art.forEach(b => {
    if (b.k === "h1") out.push(`# ${b.text}`);
    else if (b.k === "h2") out.push(`\n## ${b.text}`);
    else if (/^h[34]$/.test(b.k)) out.push(`### ${b.text}`);
    else if (b.k === "img") out.push(`[${b.id}] (IMAGE${b.alt ? `, alt text: "${b.alt}"` : ", no alt text"})`);
    else if (b.k === "table") out.push(`[${b.id}] (TABLE starts)`);
    else out.push(`[${b.id}] (${b.k === "li" ? "list item" : b.k === "td" ? "table cell" : b.zone === "intro" ? "intro paragraph" : "paragraph"}) ${blockWithLinks(b)}`);
  });
  let s = out.join("\n");
  if (s.length > maxChars) s = s.slice(0, maxChars) + "\n[…draft truncated]";
  return s;
}

// ================= input UI =================
function setInput(kind) {
  document.querySelectorAll("[data-in]").forEach(b => b.setAttribute("aria-pressed", b.dataset.in === kind ? "true" : "false"));
  document.querySelectorAll("[data-pane]").forEach(p => p.hidden = p.dataset.pane !== kind);
}
function showDraft(d) {
  S.draft = d;
  $("draft-empty").hidden = true; $("draft-loaded").hidden = false;
  $("d-title").textContent = d.title;
  const st = d.stats;
  $("d-meta").textContent = `${fmt(st.words)} words · ${st.h2} H2 sections · ${st.images == null ? "images not available for live pages" : st.images + " image" + (st.images === 1 ? "" : "s")} · ${st.internal} internal and ${st.external} external links · from ${d.source}`;
  if (d.livePath) $("d-url").value = full(d.livePath);
  $("d-published").value = /^\d{4}-\d{2}-\d{2}/.test(d.published || "") ? d.published.slice(0, 10) : "";
  const old = isOld(d.published);
  $("d-refresh").checked = old;
  $("d-refresh-hint").textContent = d.published ? `Published ${d.published.slice(0, 10)}${old ? ": over 6 months old, so refresh feedback is on." : "."}` : "Tick this for an older article, or it turns on automatically when the live page shows it's over 6 months old.";
  const starts = d.blocks.map((b, i) => [b, i]).filter(([b]) => /^h[12]$/.test(b.k));
  $("d-start").innerHTML = starts.map(([b, i]) => `<option value="${i}" ${i === d.start ? "selected" : ""}>${b.k.toUpperCase()} · ${esc(b.text.slice(0, 90))}</option>`).join("");
  $("d-start-wrap").hidden = starts.length < 2;
  $("d-brief").textContent = d.start > 0 ? `${d.start} blocks above the article (brief or outline) are ignored.` : "";
  setTimeout(() => { try { renderCost(); } catch (e) {} }, 0);
  edFromDraft(d);
  $("d-outline").innerHTML = d.art.filter(b => /^h[2345]$/.test(b.k)).map(b => `<div class="${b.k === "h2" ? "h2" : "h3"}">${esc(b.text)}</div>`).join("") || '<div class="muted small">No headings found.</div>';
}
async function loadFile(file) {
  if (!file) return;
  if (!/\.docx$/i.test(file.name)) { toast("Choose a .docx file, or paste the text."); return; }
  try { showDraft(buildDraft(await parseDocx(await file.arrayBuffer()), file.name)); pageNotice(null, ""); toast("Draft loaded."); }
  catch (e) { pageNotice("err", `<p>Couldn't read that file: ${esc(e.message || e)}</p>`); }
}

// ================= live pages =================
async function loadLiveUrl() {
  const raw = $("live-url").value.trim();
  if (!/^https?:\/\//i.test(raw)) { toast("Paste a full URL starting with https://"); return; }
  const btn = $("url-btn"); btn.disabled = true; btn.textContent = "Loading…";
  try {
    const { page } = await api("page", { url: raw });
    let host = ""; try { host = new URL(page.url).hostname.replace(/^www\./, ""); } catch (e) {}
    const own = siteDomain() && host === siteDomain();
    showDraft(buildDraft(page.blocks, host + " (live)", { imagesKnown: true, livePath: own ? normPath(page.url) : "", published: page.published || "" }));
    if (!own) pageNotice("warn", `<p>This page is on ${esc(host)}, not ${esc(siteDomain() || "your site")}. Linking suggestions and overlap use ${esc(siteDomain() || "the site in Settings")}.</p>`); else pageNotice(null, "");
    S.draft.schema = page.schema || [];
    toast("Live page loaded.");
  } catch (e) { pageNotice("err", `<p>Couldn't load that page: ${esc(e.message)}. You can paste the text instead.</p>`); }
  finally { btn.disabled = false; btn.textContent = "Load"; }
}

// ================= Moz API (user's token, via /api/moz) =================
const moz = async (method, data) => (await api("moz", { method, data })).result;
function errCopy(e) { return (e && e.message) || String(e); }
async function getSerp(q) {
  let r;
  try { r = await moz("data.keyword.serp.fetch", { serp_query: SQ(q) }); if (!r || !r.serp || !(r.serp.results || []).length) throw new ApiError("empty", "empty"); }
  catch (e) { if (e.code === "auth" || e.code === "no_token") throw e; r = await moz("data.keyword.serp.generate", { serp_query: SQ(q) }); }
  return compactSerp(r);
}
const FEATURE_NAMES = { grid: "Image pack", images: "Image pack", video: "Video results", videos: "Video results", people_also_ask: "People Also Ask", accordion: "People Also Ask", featured_snippet: "Featured snippet", knowledge_panel: "Knowledge panel", top_stories: "Top stories", local_pack: "Local pack", shopping: "Shopping", related_searches: "Related searches", ai_overview: "AI Overview", discussions: "Discussions and forums", twitter: "X posts", sitelinks: "Sitelinks" };
function compactSerp(r) {
  const s = r.serp || r, results = s.results || [];
  const organic = [], paa = [], features = new Set(), related = [];
  for (const x of results) {
    const kids = x.results || [];
    if (x.type === "regular") {
      const tr = x.traits || [];
      organic.push({ pos: x.rank, title: x.title || "", url: x.url || "", snippet: String(x.description || "").replace(/\s*Read more\s*$/, ""), da: x.url_metrics ? x.url_metrics.domain_authority : null, ba: x.brand_authority, traits: tr });
      if (tr.includes("video")) features.add("Video results");
      continue;
    }
    if (kids.some(k => k.type === "people_also_ask") || x.type === "people_also_ask") { kids.forEach(k => k.question && paa.push(k.question)); if (x.question) paa.push(x.question); features.add("People Also Ask"); continue; }
    if ((x.related_searches || []).length) { x.related_searches.forEach(q => related.push(typeof q === "string" ? q : (q.query || q.title || ""))); features.add("Related searches"); continue; }
    const t = (kids[0] && kids[0].type) || x.type;
    features.add(FEATURE_NAMES[t] || FEATURE_NAMES[x.type] || (x.title ? x.title : String(x.type || "").replace(/_/g, " ")));
  }
  const m = s.metrics || {};
  return { query: (r.serp_query || {}).keyword || "", collected: (s.metadata || {}).collected_at || "", volume: m.volume ?? null, difficulty: m.difficulty ?? null, intent: m.intent || null, organic: organic.filter(o => o.pos != null).slice(0, 10), paa: [...new Set(paa)], features: [...features].filter(Boolean), related: related.filter(Boolean).slice(0, 10) };
}
async function getSuggestions(q) {
  const r = await moz("data.keyword.suggestion.list", { serp_query: SQ(q), page: { limit: 30 } });
  return ((r && r.suggestions) || []).map(x => x.keyword).filter(k => k && k.toLowerCase() !== q.toLowerCase());
}
async function getVolume(q) {
  try { const r = await moz("data.keyword.metrics.fetch", { serp_query: SQ(q) }); const m = r.keyword_metrics || {}; return { q, volume: m.volume ?? null }; }
  catch (e) { return { q, volume: null }; }
}
async function getRanking(path) {
  const r = await moz("data.site.ranking-keyword.list", { target_query: { query: siteDomain() + path, scope: "url", locale: "en-US" }, options: { sort: "volume" }, page: { limit: 50 } });
  return (r.ranking_keywords || []).map(k => ({ keyword: k.keyword, pos: k.rank_position, volume: k.volume }));
}
async function vetDomains(domains) {
  const list = [...new Set(domains.map(d => domainOf(d)).filter(d => d && d.includes(".")))].slice(0, 25);
  if (!list.length) return new Map();
  const r = await moz("data.site.metrics.fetch.multiple", { site_queries: list.map(d => ({ query: d, scope: "domain" })) });
  const out = new Map();
  (r.results_by_site || []).forEach(x => { const d = domainOf((x.site_query.original_site_query || x.site_query).query); const m = x.site_metrics || {}; out.set(d, { da: m.domain_authority, spam: m.spam_score }); });
  return out;
}

// ================= Claude (user's key, via /api/claude) =================
const siteCtx = () => ({ site: siteDomain(), brand: brand() });
async function task(name, ctx) {
  const out = await api("claude", { task: name, ctx: { ...siteCtx(), ...ctx }, model: CFG.model, webSearch: CFG.web !== false });
  const j = out.json || {}; j._sources = out.sources || []; j._searches = out.searches || 0;
  return j;
}
async function understand(d) {
  const outline = d.art.filter(b => /^h[1-3]$/.test(b.k)).map(b => (b.k === "h1" ? "# " : b.k === "h2" ? "## " : "### ") + b.text).join("\n");
  const intro = d.art.filter(b => !/^h/.test(b.k) && b.k !== "img").slice(0, 8).map(b => b.text).join("\n");
  const out = await task("understand", { outline, intro });
  return { summary: String(out.summary || ""), core: (out.core_phrases || []).map(String).filter(Boolean).slice(0, 12), related: (out.related_phrases || []).map(String).filter(Boolean).slice(0, 10), topic: String(out.topic || d.title), main_query: String(out.main_query || d.title).toLowerCase(), fanout: (out.fanout || []).slice(0, 4).map(s => String(s).toLowerCase()), content_type: String(out.content_type || ""), audience: String(out.audience || ""), angle: String(out.angle || "") };
}
function findAnchor(text, anchor) {
  if (!anchor) return -1;
  const a = normQ(anchor).trim();
  let i = text.indexOf(a); if (i >= 0) return i;
  return text.toLowerCase().indexOf(a.toLowerCase());
}
// Reading experience: keep pauses only when the quoted sentence really is in the draft.
function verifyReading(x, d) {
  x = x || {};
  const byId = new Map(d.blocks.map(b => [b.id, b]));
  const norm = (s) => normQ(String(s || "")).replace(/\s+/g, " ").trim().toLowerCase();
  const inB = (b, q) => b && (norm(b.text).includes(q) || norm(b.text).includes(q.split(" ").slice(0, 8).join(" ")));
  const locate = (blk, quote) => {
    const q = norm(quote).replace(/^["“]|["”]$/g, ""); if (q.length < 4) return null;
    const b = byId.get(String(blk || "").trim()); if (inB(b, q)) return b;
    return d.art.find(a => !/^h/.test(a.k) && inB(a, q)) || null;
  };
  const pauses = (x.pauses || []).map(p => { const b = locate(p.block, p.quote); return b && p.rewrite ? { block: b.id, head: b.head || "", quote: String(p.quote).trim(), type: String(p.type || ""), why: String(p.why || ""), rewrite: String(p.rewrite) } : null; }).filter(Boolean).slice(0, 15);
  const show_me = (x.show_me || []).filter(s => s && s.what).map(s => { const b = locate(s.block, s.quote); const b2 = b || byId.get(String(s.block || "").trim()); return { block: b2 ? b2.id : "", head: b2 ? b2.head || "" : "", quote: b ? String(s.quote).trim() : "", need: String(s.need || "example").toLowerCase(), what: String(s.what), why: String(s.why || "") }; }).slice(0, 8);
  const r = x.reader || {};
  return { summary: x.summary, working: x.working || [], opportunities: x.opportunities || [], reader: { ease: String(r.ease || "").toLowerCase(), verdict: String(r.verdict || ""), drop_off: String(r.drop_off || "") }, pauses, show_me };
}
// Competitive gap analysis: keep only what can be checked (real ranking positions, real draft blocks).
function verifyGap(x, d, R) {
  const read = new Set((R.competitors || []).map(c => Number(c.pos)));
  const byId = new Map(d.blocks.map(b => [b.id, b]));
  const st = (v) => { v = String(v || "").toLowerCase(); return /^cover/.test(v) ? "covered" : /part/.test(v) ? "partly" : "missing"; };
  const topics = ((x && x.topics) || []).map(t => {
    const pos = [...new Set((t.positions || []).map(Number).filter(p => read.has(p)))].sort((a, b) => a - b);
    const b = byId.get(String(t.block || "").trim());
    let draft = st(t.draft); if (draft !== "missing" && !b && t.block) draft = "partly";
    return { topic: String(t.topic || "").trim(), positions: pos, examples: (t.examples || []).map(String).slice(0, 2), draft, block: b ? b.id : "", head: b ? b.head || "" : "", note: String(t.note || ""), suggestion: draft === "covered" ? "" : String(t.suggestion || "") };
  }).filter(t => t.topic && t.positions.length >= 3).sort((a, b) => b.positions.length - a.positions.length || a.positions[0] - b.positions[0]);
  const gaps = ((x && x.gaps) || []).map(g => ({ idea: String(g.idea || "").trim(), why: String(g.why || ""), evidence: String(g.evidence || ""), covered_by: [...new Set((g.covered_by || []).map(Number).filter(p => read.has(p)))], where: String(g.where || ""), form: String(g.form || "section").toLowerCase() }))
    .filter(g => g.idea && g.covered_by.length <= 2);
  return { topics, gaps, read: read.size, skipped: (R.competitorsSkipped || []).length };
}
function verifyLinks(list, d, lib) {
  const byId = new Map(d.blocks.map(b => [b.id, b])), libById = new Map((lib || []).map(r => [r.id, r]));
  const excluded = new Set([...d.internal, d.livePath].filter(Boolean));
  const used = new Set(), rows = [];
  (list || []).forEach(s => {
    const b = byId.get(String(s.block || "").trim()), r = libById.get(String(s.lib || "").trim());
    if (!b || !r || excluded.has(r.u) || used.has(r.u)) return;
    if (b.zone !== "body" || /^h/.test(b.k) || b.k === "img") return;
    if (findAnchor(b.text, s.anchor) < 0) return;
    used.add(r.u);
    rows.push({ block: b.id, head: b.head, anchor: String(s.anchor).trim(), url: r.u, type: r.s, title: r.t, reason: String(s.reason || ""), context: b.text });
  });
  return rows.sort((a, b) => (Number(a.block.slice(1)) - Number(b.block.slice(1))));
}
async function checkInbound(cands, title, url, summary) {
  const BATCH = 15, out = [], batches = [];
  for (let i = 0; i < cands.length; i += BATCH) batches.push(cands.slice(i, i + BATCH));
  await Promise.all(batches.map(async (chunk) => {
    const items = chunk.map((r, j) => { const s0 = Math.max(0, r.ms - 350), e0 = Math.min(r.text.length, r.me + 350); return { id: j + 1, page_title: r.t, page_url: r.u, section: r.s, published: r.d, section_heading: r.head || "", text: (s0 > 0 ? "…" : "") + r.text.slice(s0, e0) + (e0 < r.text.length ? "…" : ""), matched_phrase: r.text.slice(r.ms, r.me) }; });
    const res = await task("inbound", { title, url: url ? full(url) : "", summary, items });
    const arr = Array.isArray(res) ? res : (res && res.results) || [];
    chunk.forEach((r, j) => {
      const o = arr.find(x => Number(x.id) === j + 1);
      if (!o || !o.keep) return;
      let i = findAnchor(r.text, o.anchor), a = i >= 0 ? r.text.slice(i, i + normQ(o.anchor).trim().length) : "";
      if (!a || words(a) > 8) { i = r.ms; a = r.text.slice(r.ms, r.me); }
      const edit = normQ(String(o.edit || "").trim());
      out.push({ url: r.u, title: r.t, type: r.s, year: String(r.d || "").slice(0, 4), clicks: null, head: r.head, text: r.text, as: i, anchor: a, edit: edit && edit.includes(a) ? edit : "", reason: String(o.reason || ""), conf: String(o.confidence || "").toLowerCase() });
    });
  }));
  const C = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => (C[a.conf] ?? 3) - (C[b.conf] ?? 3));
}

// ================= per-review cost estimate =================
function estimateCost(d) {
  const live = !!(($("d-url").value || "").trim() || d.livePath);
  const refresh = $("d-refresh").checked;
  const web = CFG.web !== false;
  const mozRows = { "SERP, intent and People Also Ask": 15, "Follow-up question suggestions": 30, "Search volume for 4 follow-up searches": 16, "Domain Authority and Spam Score for suggested sources": 10 };
  if (live) mozRows["What the page ranks for"] = 50;
  const rows = Object.values(mozRows).reduce((a, b) => a + b, 0);
  const draftTok = Math.round(draftForClaude(d).length / 4);
  const compTok = 18000, guideTok = 3500, libTok = 5000, inboundTok = 3 * 4500;
  const calls = [["understand", 1500, 400], ["value", draftTok + compTok + guideTok + 2500, 3500], ["trust", draftTok + guideTok + 2500, 4000], ["intent_structure", draftTok + 2500 + guideTok + 2500, 5000], ["links", draftTok + libTok + 1500, 2500]];
  if (refresh) calls.push(["refresh", draftTok + guideTok + 3000, 4000]);
  const inTok = calls.reduce((a, c) => a + c[1], 0) + inboundTok, outTok = calls.reduce((a, c) => a + c[2], 0) + 3 * 1200;
  const requests = calls.length + 3, searches = web ? 5 + (refresh ? 5 : 0) : 0;
  return { rows, mozRows, requests, searches, inTok, outTok };
}
function renderCost() {
  if (!S.draft) return;
  const c = estimateCost(S.draft);
  const k = (n) => (Math.round(n / 1000 / 5) * 5 || 1) + "k";
  $("d-cost").innerHTML = `<b>Estimated cost of one review</b>
  <div class="small">Moz API: about <b>${fmt(c.rows)} rows</b> (${Object.entries(c.mozRows).map(([l, n]) => `${esc(l)} ${n}`).join(" · ")}). Cached Moz data on a topic someone already reviewed costs less.</div>
  <div class="small">Claude API: <b>${c.requests} requests</b>, about <b>${k(c.inTok)} input</b> and <b>${k(c.outTok)} output tokens</b>${c.searches ? `, plus up to <b>${c.searches} web searches</b>` : ""}. The price depends on your model (${esc(CFG.model || "not chosen")}): see <a href="https://www.anthropic.com/pricing#api" target="_blank" rel="noopener">Anthropic's API pricing</a>.</div>
  <div class="small muted">Site indexing isn't included: it's shared and reused for 30 days.</div>`;
}

// ================= pipeline =================
const STEP_IC = { wait: "·", run: "", ok: "✓", err: "!", skip: "–" };
function stepsUI(list) {
  $("run-panel").hidden = false;
  $("run-steps").innerHTML = list.map(s => `<div class="st" id="st-${s.id}"><span class="ic wait">${STEP_IC.wait}</span><span>${esc(s.label)}</span><span class="small muted" data-msg></span></div>`).join("");
}
function step(id, state, msg) {
  const el = $("st-" + id); if (!el) return;
  const ic = el.querySelector(".ic");
  ic.className = "ic " + (state === "run" ? "" : state);
  ic.innerHTML = state === "run" ? '<span class="spinner"></span>' : STEP_IC[state] || "";
  el.querySelector("[data-msg]").textContent = msg ? " · " + msg : "";
}
async function runReview() {
  if (!S.draft || S.running) return;
  if (!settingsReady()) { toast("Add your keys, model and domain first."); location.hash = "#settings"; return; }
  const d = S.draft;
  const urlVal = $("d-url").value.trim();
  if (urlVal) { try { const u = new URL(urlVal); if (u.hostname.replace(/^www\./, "") === siteDomain()) d.livePath = normPath(urlVal); } catch (e) {} }
  S.running = true; $("run-btn").disabled = true; pageNotice(null, "");
  const steps = [
    { id: "u", label: "Claude: working out the topic and the questions it answers" },
    { id: "serp", label: "Moz API: US SERP, intent and People Also Ask" },
    { id: "comp", label: "Reading the full text of the top-ranking pages" },
    { id: "sugg", label: "Moz API: follow-up questions and their search volume" },
    ...(d.livePath ? [{ id: "rank", label: "Moz API: what this page ranks for today" }] : []),
    { id: "site", label: `Site index: ${siteDomain()} (pages, overlap, keywords it ranks for)` },
    { id: "a", label: `Claude${CFG.web !== false ? " + web search" : ""}: unique value, evidence and trust` },
    { id: "gap", label: "Claude: competitive gap analysis (subtopics the top 10 share, and what they missed)" },
    { id: "b", label: "Claude: search intent, passages and graphic ideas" },
    { id: "rd", label: "Claude: reading experience (reads it as your audience would: where they pause, what to show)" },
    { id: "c", label: "Claude: links from this post and overlap" },
    { id: "in", label: "Site index + Claude: existing pages that should link to this post" },
    { id: "f", label: `Claude${CFG.web !== false ? " + web search" : ""}: refresh plan (older articles)` },
    { id: "vet", label: "Moz API: Domain Authority and Spam Score for suggested sources" },
  ];
  stepsUI(steps);
  const R = { id: Date.now().toString(36), at: new Date().toISOString(), title: d.title, source: d.source, livePath: d.livePath, stats: d.stats, imagesKnown: d.imagesKnown, site: siteDomain(), brand: brand(), model: CFG.model, errors: [] };
  let published = $("d-published").value || d.published || "";
  const refreshTicked = $("d-refresh").checked;
  const fail = (id, e) => { const m = errCopy(e); step(id, "err", m); R.errors.push(m); };
  try {
    step("u", "run");
    try { R.u = await understand(d); step("u", "ok", `“${R.u.main_query}” · ${R.u.content_type}`); }
    catch (e) { fail("u", e); throw { fatal: true }; }

    const draftText = draftForClaude(d);
    const heads = d.art.filter(b => /^h/.test(b.k)).map(b => b.text).join(" \n");
    const bodyText = d.art.filter(b => !/^h/.test(b.k)).map(b => b.text).join(" \n").slice(0, 60000);

    // Moz + competitors
    step("serp", "run"); step("sugg", "run"); if (d.livePath) step("rank", "run");
    const pSerp = getSerp(R.u.main_query).then(async s => {
      R.serp = s; step("serp", "ok", `${s.organic.length} results · ${s.paa.length} PAA · ${s.features.length} features`);
      step("comp", "run", `${s.organic.length} pages`);
      try {
        const { competitors } = await api("competitors", { results: s.organic.map(o => ({ pos: o.pos, url: o.url, title: o.title })) });
        R.competitors = competitors.filter(c => c.ok);
        R.competitorsSkipped = competitors.filter(c => !c.ok).map(c => ({ url: c.url, reason: c.reason }));
        step("comp", "ok", `${R.competitors.length} read${R.competitorsSkipped.length ? `, ${R.competitorsSkipped.length} skipped (blocked, video or social)` : ""}`);
      } catch (e) { fail("comp", e); }
    }).catch(e => { fail("serp", e); step("comp", "skip", "no SERP"); });
    const pSugg = (async () => {
      const [sugg, vols] = await Promise.all([getSuggestions(R.u.main_query).catch(() => []), Promise.all(R.u.fanout.map(getVolume))]);
      R.suggestions = sugg; R.fanout = vols;
      step("sugg", "ok", `${sugg.length} suggestions · ${vols.length} fan-out searches`);
    })().catch(e => fail("sugg", e));
    const pRank = d.livePath ? getRanking(d.livePath).then(r => { R.ranking = r; step("rank", "ok", `${r.length} keywords`); }).catch(e => fail("rank", e)) : Promise.resolve();

    // Site index (crawls once if needed) → site data
    step("site", "run");
    const pSite = (async () => {
      let st = S.site;
      try { st = await api("site?domain=" + encodeURIComponent(siteDomain())); S.site = st; } catch (e) {}
      if (!st || !st.ready) {
        step("site", "run", `indexing your site for the first time (${fmt(Number(CFG.size) || 500)} pages; reviews start after the first ${fmt(300)})`);
        await indexSite(s => { if (s.crawling) step("site", "run", `indexing: ${fmt(s.crawling.pages)} pages so far`); }, { untilUsable: true });
      } else if (st.crawling && !S.indexing) { indexSite(null, {}).catch(() => {}); }
      const sd = await api("site/data", { domain: siteDomain(), heads, text: bodyText, query: `${R.u.topic} ${R.u.main_query}`, queries: [R.u.main_query, ...R.u.fanout], selfPath: d.livePath || "", internal: d.internal });
      if (!sd.ready) throw new ApiError("The site index isn't ready yet.", "not_ready");
      R.lib = sd.library; R.siteMatches = sd.matches; R.siteKeywords = (sd.siteKeywords || []).map(k => ({ keyword: k.keyword, volume: k.volume, url: k.url, pos: k.pos }));
      if (sd.self) { R.siteRow = { published: sd.self.d }; if (!published && sd.self.d) published = sd.self.d; }
      step("site", "ok", `${fmt(sd.pages)} pages${S.site && S.site.partial ? " (still indexing)" : ""} · ${R.siteMatches.length} related · ${R.siteKeywords.length} ranking keywords on this topic${sd.kwError ? " (Moz keywords unavailable)" : ""}`);
      return sd;
    })().catch(e => { R.lib = []; R.siteMatches = []; R.siteKeywords = []; fail("site", e); return null; });

    await Promise.all([pSerp, pSugg, pRank]);
    // follow-up candidates
    const fc = [], seen = new Set();
    const addF = (q, src, volume) => { const k = String(q || "").toLowerCase().trim(); if (!k || seen.has(k)) return; seen.add(k); fc.push({ q, src, volume }); };
    (R.serp ? R.serp.paa : []).forEach(q => addF(q, "People Also Ask"));
    (R.fanout || []).forEach(f => addF(f.q, "Fan-out", f.volume));
    (R.suggestions || []).filter(s => /^(what|why|how|when|which|who|where|can|do|does|is|are|should|will)\b/i.test(s) || s.split(" ").length >= 4).slice(0, 25).forEach(s => addF(s, "Moz suggestion"));
    if (!published && d.livePath) await Promise.race([pSite, sleep(20000)]);
    if (!published && R.siteRow && R.siteRow.published) published = R.siteRow.published;
    R.published = published;
    R.refresh = refreshTicked || isOld(published);
    const base = { u: R.u, serp: R.serp, draftText, competitors: R.competitors || [], stats: d.stats };

    step("a", "run"); step("b", "run");
    // Unique value and Evidence & trust run as two smaller requests in parallel, then merge into one result.
    const pA = Promise.allSettled([task("value", { ...base, siteMatches: R.siteMatches || [] }), task("trust", { ...base })]).then(([v, t]) => {
      const V = v.status === "fulfilled" ? v.value : null, T = t.status === "fulfilled" ? t.value : null;
      if (!V && !T) throw v.reason || t.reason;
      R.A = {
        summary: { ...((V && V.summary) || {}), ...((T && T.summary) || {}) },
        working: [...((V && V.working) || []), ...((T && T.working) || [])],
        opportunities: [...((V && V.opportunities) || []), ...((T && T.opportunities) || [])],
        unique_points: (V && V.unique_points) || [], commodity_points: (V && V.commodity_points) || [], missing_points: (V && V.missing_points) || [],
        assets: (V && V.assets) || [], evidence: (T && T.evidence) || [],
        _sources: (T && T._sources) || [], _searches: (T && T._searches) || 0,
      };
      if (!V) R.errors.push("Unique value: " + errCopy(v.reason)); if (!T) R.errors.push("Evidence and trust: " + errCopy(t.reason));
      step("a", V && T ? "ok" : "err", [V ? "" : "unique value failed", T ? (T._searches ? `${T._searches} web searches` : "") : "evidence and trust failed"].filter(Boolean).join(" · "));
    }).catch(e => fail("a", e));
    const pG = (R.competitors || []).length >= 3
      ? (step("gap", "run"), task("gap", { ...base, skipped: R.competitorsSkipped || [], followupCandidates: fc.slice(0, 40) }).then(x => { R.G = verifyGap(x, d, R); const c = R.G.topics.filter(t => t.draft === "covered").length; step("gap", "ok", `${R.G.topics.length} common subtopics, you cover ${c} · ${R.G.gaps.length} gaps they missed`); }).catch(e => fail("gap", e)))
      : (step("gap", "skip", "fewer than 3 ranking pages could be read"), Promise.resolve());
    step("rd", "run");
    const pRD = task("reading", { ...base }).then(x => { R.RD = verifyReading(x, d); const rd = (d.stats || {}).read; step("rd", "ok", `${rd ? `grade ${rd.grade}, reading ease ${rd.ease} · ` : ""}${R.RD.pauses.length} place${R.RD.pauses.length === 1 ? "" : "s"} a reader would pause · ${R.RD.show_me.length} thing${R.RD.show_me.length === 1 ? "" : "s"} to show`); }).catch(e => fail("rd", e));
    const pB = task("intent_structure", { ...base, followupCandidates: fc.slice(0, 40) }).then(x => { R.B = x; step("b", "ok"); }).catch(e => fail("b", e));
    const pF = R.refresh ? (step("f", "run"), task("refresh", { ...base, published, ranking: R.ranking || [] }).then(x => { R.F = x; step("f", "ok", `${(x.net_new || []).length} net-new ideas · ${(x.outdated || []).length} outdated passages${x._searches ? ` · ${x._searches} web searches` : ""}`); }).catch(e => fail("f", e))) : (step("f", "skip", published ? `published ${published}, under 6 months old` : "not marked as a refresh"), Promise.resolve());
    const pLinks = pSite.then(async sd => {
      if (!sd) { step("c", "skip", "site index unavailable"); step("in", "skip", "site index unavailable"); return; }
      step("c", "run"); step("in", "run", "searching the site index");
      await Promise.all([
        task("links", { draftText, livePath: d.livePath, internal: d.internal, libCands: R.lib, siteMatches: R.siteMatches, siteKeywords: R.siteKeywords }).then(x => { R.C = x; R.links = verifyLinks(x.links, d, R.lib); step("c", "ok", `${R.links.length} link suggestions`); }).catch(e => fail("c", e)),
        (async () => {
          const r = await api("site/inbound", { domain: siteDomain(), core: R.u.core.length ? R.u.core : [R.u.main_query], related: R.u.related, target: d.livePath || "" });
          if (!r.ready || !r.candidates.length) { R.inbound = []; R.inboundNote = "No other page mentions this topic in its body text."; step("in", "ok", "no pages mention the topic"); return; }
          step("in", "run", `Claude is checking the top ${r.candidates.length} of ${r.matched} pages that mention the topic`);
          R.inbound = await checkInbound(r.candidates, d.title, d.livePath, R.u.summary || R.u.angle);
          R.inboundNote = `${R.inbound.length} suggested from ${r.candidates.length} checked (${r.matched} pages mention the topic${d.livePath ? `; ${r.already} already link here` : ""})`;
          step("in", "ok", `${R.inbound.length} pages should link here`);
        })().catch(e => fail("in", e)),
      ]);
    });
    await Promise.all([pA, pB, pRD, pG, pF, pLinks]);

    const doms = ((R.A && R.A.evidence) || []).map(e => e.source_url || e.source_domain).filter(Boolean);
    if (doms.length) {
      step("vet", "run");
      try { const m = await vetDomains(doms); R.vetted = Object.fromEntries(m); step("vet", "ok", `${m.size} domains checked`); }
      catch (e) { fail("vet", e); }
    } else step("vet", "skip", "no sources to check");

    S.review = R; edAdopt(R, d); saveHistory(R); renderFeedback(R);
    location.hash = "#feedback";
    toast(R.errors.length ? "Feedback ready (some data was unavailable)." : "Feedback ready.");
  } catch (e) {
    if (!(e && e.fatal)) pageNotice("err", `<p>The review stopped: ${esc(errCopy(e))}</p>`);
  } finally { S.running = false; $("run-btn").disabled = false; }
}
const PRI = { high: 0, medium: 1, low: 2 };
const factorLabel = (f) => { const g = GROUPS.find(g => g.factors[f]); return g ? g.factors[f] : f; };
function allOpps(R) {
  return [R.A, R.B, R.RD, R.C].flatMap(x => (x && x.opportunities) || []).filter(o => o && FACTOR_GROUP[o.factor] && FACTOR_GROUP[o.factor] !== "value").map(o => ({ ...o, priority: PRI[o.priority] != null ? o.priority : "medium" }));
}
function allWorking(R) { return [R.A, R.B, R.RD, R.C].flatMap(x => (x && x.working) || []).filter(o => o && FACTOR_GROUP[o.factor] && FACTOR_GROUP[o.factor] !== "value"); }
function quoteHtml(o) { return o.quote ? `<div class="quote">${o.block ? `<span class="small" style="font-style:normal">${esc(o.block)} · </span>` : ""}“${esc(o.quote)}”</div>` : ""; }
function oppHtml(o, showGroup) {
  const g = GROUPS.find(g => g.id === FACTOR_GROUP[o.factor]);
  return `<div class="item ${esc(o.priority)}">
    <div class="row"><span class="pill ${o.priority === "high" ? "bad" : o.priority === "medium" ? "warn" : "neutral"}">${esc(o.priority)}</span><span class="lbl">${showGroup && g ? esc(g.title) + " · " : ""}${esc(factorLabel(o.factor))}</span></div>
    ${quoteHtml(o)}
    <p>${esc(o.issue)}</p>
    <div class="fix"><b>Fix:</b> ${esc(o.suggestion)}</div>
    ${g && FIX_GROUPS.has(g.id) ? fixBtn({ kind: "opp", group: g.title, factor: factorLabel(o.factor), block: o.block || "", quote: o.quote || "", issue: o.issue || "", suggestion: o.suggestion || "" }) : ""}
  </div>`;
}
function workHtml(w) { return `<div class="item good"><span class="lbl">${esc(factorLabel(w.factor))}</span><p>${esc(w.point)}</p>${quoteHtml(w)}</div>`; }
function intentBar(intent) {
  if (!intent || !intent.all_intents) return "";
  const C = { informational: "#1f5fd6", commercial: "#b4532a", transactional: "#1b7f55", navigational: "#a86a00" };
  const all = intent.all_intents.slice().sort((a, b) => b.score - a.score);
  return `<div class="intent" role="img" aria-label="Search intent">${all.map(i => `<i style="width:${Math.round(i.score * 100)}%;background:${C[i.label] || "#888"}" title="${esc(i.label)} ${Math.round(i.score * 100)}%"></i>`).join("")}</div>
  <div class="legend">${all.map(i => `<span style="--c:${C[i.label] || "#888"}">${esc(i.label)} ${Math.round(i.score * 100)}%</span>`).join("")}</div>`;
}
function serpPanel(R) {
  const s = R.serp;
  const rank = R.ranking && R.ranking.length ? `<div class="sub-h">What this page ranks for (Moz, US) <span class="small muted">positions 11–20 are the quickest wins</span></div>
    <div class="table-wrap"><table class="mini"><thead><tr><th>Keyword</th><th class="n">Position</th><th class="n">Volume</th></tr></thead><tbody>${R.ranking.slice(0, 15).map(k => `<tr${k.pos > 10 && k.pos <= 20 ? ' style="background:var(--warn-soft)"' : ""}><td>${esc(k.keyword)}</td><td class="n">${fmt(k.pos)}</td><td class="n">${fmt(k.volume)}</td></tr>`).join("")}</tbody></table></div>` : "";
  const row = R.siteRow && R.siteRow.published ? `<p class="small muted" style="margin:0">Your site index: this page was published ${esc(R.siteRow.published)}</p>` : "";
  const readSet = new Set((R.competitors || []).map(c => c.url));
  if (!s) return `<div class="panel pad stack"><h2>SERP overview</h2><p class="muted small" style="margin:0">Moz SERP data wasn't available for this review.</p>${row}${rank}</div>`;
  return `<div class="panel pad stack">
    <div class="row between"><h2>SERP overview <span class="small muted">· Moz API, US desktop</span></h2><span class="small muted">“${esc(s.query)}” · ${fmt(s.volume)} searches/mo · collected ${esc(s.collected.slice(0, 10))}</span></div>
    <div class="grid2">
      <div class="stack">
        <div><div class="sub-h">Search intent</div>${intentBar(s.intent) || '<span class="muted small">Unknown</span>'}</div>
        <div><div class="sub-h">SERP features</div><div class="chips">${s.features.map(f => `<span class="chip">${esc(f)}</span>`).join("") || '<span class="muted small">None</span>'}</div></div>
        <div><div class="sub-h">People Also Ask</div>${s.paa.length ? `<ul class="small" style="margin:0;padding-left:18px">${s.paa.map(q => `<li>${esc(q)}</li>`).join("")}</ul>` : '<span class="muted small">None shown</span>'}</div>
        ${row}
      </div>
      <div class="stack">
        <div class="sub-h">Top 10 (what the draft is compared with) <span class="small muted">${(R.competitors || []).length} full articles read</span></div>
        <div class="table-wrap"><table class="mini"><thead><tr><th class="n">#</th><th>Page</th><th class="n">DA</th></tr></thead><tbody>${s.organic.map(o => `<tr${R.site && domainOf(o.url) === R.site ? ' style="background:var(--accent-soft)"' : ""}><td class="n">${fmt(o.pos)}</td><td><span class="t">${safeUrl(o.url) ? `<a href="${esc(o.url)}" target="_blank" rel="noopener">${esc(o.title || domainOf(o.url))}</a>` : esc(o.title)}</span><span class="u">${esc(domainOf(o.url))}${o.traits && o.traits.includes("video") ? " · video" : ""}${readSet.has(o.url) ? " · full text read" : ""}</span></td><td class="n">${fmt(o.da)}</td></tr>`).join("")}</tbody></table></div>
      </div>
    </div>
    ${rank}
  </div>`;
}
const GAP_FORM = { section: "New section", example: "Real example", data: "Own data", framework: "Framework", template: "Template", tool: "Tool", faq: "FAQ", comparison: "Comparison" };
function gapPanel(R) {
  const G = R.G, T = G.topics, cov = T.filter(t => t.draft === "covered").length, part = T.filter(t => t.draft === "partly").length;
  const pos = (ps) => ps.map(p => `<span class="pill neutral" title="Ranks #${p}">#${p}</span>`).join(" ");
  return `<div class="card"><div class="row"><span class="pill ${cov === T.length ? "good" : cov >= T.length * 0.7 ? "warn" : "bad"}">${cov} of ${T.length} covered</span>${part ? `<span class="pill warn">${part} partly</span>` : ""}<span class="small muted">Subtopics at least 3 of the top 10 cover · ${G.read} ranking pages read${G.skipped ? `, ${G.skipped} skipped (blocked, video or social)` : ""}</span></div></div>
  ${T.length ? `<div><div class="row between"><div class="sub-h">What the top 10 cover</div><button class="btn small" type="button" id="copy-gap">Copy table</button></div><div class="table-wrap"><table class="mini"><thead><tr><th>Subtopic</th><th class="n">Top 10</th><th>Your draft</th><th>Fix</th></tr></thead><tbody>${T.map(t => {
    const cl = t.draft === "covered" ? "yes" : t.draft === "partly" ? "partly" : "no";
    return `<tr><td><b>${esc(t.topic)}</b>${t.examples.length ? `<div class="small muted">e.g. “${t.examples.map(esc).join("”, “")}”</div>` : ""}</td><td class="n" style="white-space:normal;min-width:120px"><b>${t.positions.length}</b> of ${G.read}<div class="small">${pos(t.positions)}</div></td><td><span class="tick ${cl}">${cl === "yes" ? "✓ covered" : cl === "partly" ? "~ partly" : "✗ missing"}</span>${t.block ? `<div class="small muted">${esc(t.block)}${t.head ? " · " + esc(clip(t.head, 60)) : ""}</div>` : ""}${t.note ? `<div class="small muted">${esc(t.note)}</div>` : ""}</td><td class="why" style="color:inherit">${esc(t.suggestion) || '<span class="muted">—</span>'}${t.draft !== "covered" ? `<div>${fixBtn({ kind: "gap_topic", topic: t.topic, draft: t.draft, block: t.block, note: t.note, suggestion: t.suggestion })}</div>` : ""}</td></tr>`;
  }).join("")}</tbody></table></div></div>` : '<p class="small muted">No subtopic is shared by 3 or more of the ranking pages that could be read.</p>'}
  ${G.gaps.length ? `<div><div class="sub-h">Gaps the top 10 missed <span class="small muted">what would give this piece something extra</span></div><div class="cards">${G.gaps.map(g => `<div class="card"><div class="row"><span class="pill claude">${esc(GAP_FORM[g.form] || g.form)}</span><span class="small muted">${g.covered_by.length ? `only ${pos(g.covered_by)} touch${g.covered_by.length === 1 ? "es" : ""} it` : "none of the top 10 cover it"}</span></div><h4>${esc(g.idea)}</h4><p>${esc(g.why)}</p>${g.evidence ? `<p class="small"><b>Searchers ask:</b> ${esc(g.evidence)}</p>` : ""}${g.where ? `<p class="small muted"><b>Where:</b> ${esc(g.where)}</p>` : ""}${fixBtn({ kind: "gap_idea", idea: g.idea, why: g.why, where: g.where, form: g.form, evidence: g.evidence })}</div>`).join("")}</div></div>` : ""}`;
}
function gapTSV(R) {
  const G = R.G; if (!G) return "";
  return ["Subtopic\tTop 10 pages covering it\tPositions\tYour draft\tBlock\tNote\tFix", ...G.topics.map(t => [t.topic, t.positions.length + " of " + G.read, t.positions.map(p => "#" + p).join(" "), t.draft, t.block, t.note, t.suggestion].map(v => String(v || "").replace(/[\t\n]+/g, " ")).join("\t"))].join("\n");
}
function readingTop(R) {
    const st = R.stats || {}, rd = st.read || {}, X = R.RD || {}, rr = X.reader || {}, pz = X.pauses || [], sh = X.show_me || [];
    const fact = (k, v, flag) => `<div class="fact${flag ? " flag" : ""}"><div class="k">${esc(k)}</div><div class="v">${v}</div></div>`;
    const ecls = /^easy/.test(rr.ease) ? "good" : /fairly/.test(rr.ease) ? "good" : /effort/.test(rr.ease) ? "warn" : rr.ease ? "bad" : "neutral";
    return `${rr.verdict ? `<div class="card"><div class="row"><span class="pill ${ecls}">${esc(rr.ease || "reader's take")}</span><span class="small muted">A first-time reader's take${rr.drop_off ? ` · most likely to stop reading at ${esc(rr.drop_off)}` : ""}</span></div><p style="margin:6px 0 0">${esc(rr.verdict)}</p></div>` : ""}
    <div class="facts">
      ${fact("Flesch-Kincaid grade", rd.grade == null ? "–" : `${fmt(rd.grade)} <span class="small muted">${esc(gradeLabel(rd.grade))}</span>`, rd.grade > 12)}
      ${fact("Reading ease", rd.ease == null ? "–" : `${fmt(rd.ease)} <span class="small muted">${esc(easeLabel(rd.ease))}</span>`, rd.ease != null && rd.ease < 50)}
      ${fact("Avg sentence", rd.avgSentence == null ? "–" : fmt(rd.avgSentence) + " words", rd.avgSentence > 22)}
      ${fact("Sentences over 25 words", rd.sentences ? `${fmt(rd.longSentences)} of ${fmt(rd.sentences)}` : "–", rd.sentences && rd.longSentences / rd.sentences > 0.2)}
      ${fact("Words with 3+ syllables", rd.complexPct == null ? "–" : rd.complexPct + "%", rd.complexPct > 20)}
      ${fact("Passive sentences", rd.passive == null ? "–" : fmt(rd.passive), rd.passivePct > 15)}
    </div>
    <p class="small muted" style="margin:0">Flesch-Kincaid grade is the US school grade needed to read it comfortably; most blog content reads best around 8–10. Reading ease of 60+ is plain English (higher is easier). The topic's own terms, like "optimization", push both scores toward harder.</p>`;
}
function groupExtras(gid, R) {
  const A = R.A || {}, B = R.B || {}, C = R.C || {};
  if (gid === "value") {
    const assets = A.assets || [];
    return `${R.G ? gapPanel(R) : '<p class="small muted">The competitive gap analysis didn\'t run for this review. Press Run again.</p>'}
    ${assets.length ? `<div><div class="sub-h">Net-new asset ideas</div><div class="cards">${assets.map(a => `<div class="card"><div class="row"><span class="pill claude">${esc(a.type)}</span><span class="pill ${a.effort === "low" ? "good" : a.effort === "high" ? "bad" : "warn"}">${esc(a.effort)} effort</span></div><h4>${esc(a.title)}</h4><p>${esc(a.what)}</p><p class="muted">${esc(a.why_unique)}</p>${a.moz_api ? `<p class="small"><b>Moz data:</b> ${esc(a.moz_api)}</p>` : ""}</div>`).join("")}</div></div>` : ""}`;
  }
  if (gid === "trust") {
    const ev = A.evidence || [];
    if (!ev.length) return "";
    return `<div><div class="sub-h">Evidence to add <span class="small muted">sources checked with Moz Domain Authority and Spam Score</span></div>
    <div class="table-wrap"><table class="mini"><thead><tr><th>Claim</th><th>Needs</th><th>What to add</th><th>Possible source</th></tr></thead><tbody>${ev.map(e => {
      const v = (e.source_url || e.source_domain) && R.vetted ? R.vetted[domainOf(e.source_url || e.source_domain)] : null;
      const badge = v ? `<div class="small">DA ${fmt(v.da)} · Spam <span class="${v.spam >= 31 ? "src-bad" : v.spam >= 11 ? "src-warn" : "src-ok"}">${v.spam < 0 ? "n/a" : fmt(v.spam) + "%"}</span></div>` : (e.source_domain ? '<div class="small muted">not checked</div>' : "");
      return `<tr><td class="sentence"><span class="small muted">${esc(e.block)}</span> “${esc(e.claim)}”</td><td><span class="pill neutral">${esc(e.need)}</span></td><td class="why" style="color:inherit">${esc(e.suggestion)}<div>${fixBtn({ kind: "evidence", block: e.block, claim: e.claim, need: e.need, suggestion: e.suggestion, source_name: e.source_name || "", source_url: safeUrl(e.source_url), source_domain: e.source_domain || "" })}</div></td><td>${safeUrl(e.source_url) ? `<a href="${esc(e.source_url)}" target="_blank" rel="noopener">${esc(e.source_name || domainOf(e.source_url))}</a>` : esc(e.source_name || "Find a primary source")}${e.source_quote ? `<div class="small">“${esc(e.source_quote)}”</div>` : ""}${e.source_domain || e.source_url ? `<div class="small muted">${esc(domainOf(e.source_url || e.source_domain))}</div>` : ""}${badge}</td></tr>`;
    }).join("")}</tbody></table></div><p class="small muted" style="margin:6px 0 0">${(R.A && R.A._searches) ? `Linked sources were found by Claude's web search (${R.A._searches} searches). Open each one and confirm the figure or quote before citing.` : "Web search was off: named sources come from Claude's knowledge. Confirm each one before citing."}</p></div>`;
  }
  if (gid === "answer") {
    const op = B.opening, fu = B.followups || [];
    const vcls = op && /early/.test(op.verdict) ? "good" : op && /late/.test(op.verdict) ? "warn" : "bad";
    return `${op ? `<div class="card"><div class="row"><span class="pill ${vcls}">${esc(op.verdict)}</span>${op.where ? `<span class="small muted">core answer first appears at ${esc(op.where)}</span>` : ""}</div>${op.suggested_opening ? `<p><b>A direct opening you could adapt:</b> ${esc(op.suggested_opening)}</p>` : ""}</div>` : ""}
    ${fu.length ? `<div><div class="sub-h">Follow-up questions</div><div class="table-wrap"><table class="mini"><thead><tr><th>Question</th><th>Source</th><th>Covered</th><th>Suggestion</th></tr></thead><tbody>${fu.map(f => { const c = String(f.covered || "").toLowerCase(); const cl = c === "yes" ? "yes" : c === "partly" ? "partly" : "no"; return `<tr><td>${esc(f.question)}</td><td class="small muted">${esc(f.source)}</td><td><span class="tick ${cl}">${cl === "yes" ? "✓ yes" : cl === "partly" ? "~ partly" : "✗ no"}</span>${f.where ? `<div class="small muted">${esc(f.where)}</div>` : ""}</td><td class="why" style="color:inherit">${esc(f.suggestion || "")}</td></tr>`; }).join("")}</tbody></table></div></div>` : ""}`;
  }
  if (gid === "reading") {
    const st = R.stats || {}, rd = st.read || {}, X = R.RD || {}, rr = X.reader || {}, pz = X.pauses || [], sh = X.show_me || [];
    const fact = (k, v, flag) => `<div class="fact${flag ? " flag" : ""}"><div class="k">${esc(k)}</div><div class="v">${v}</div></div>`;
    const ecls = /^easy/.test(rr.ease) ? "good" : /fairly/.test(rr.ease) ? "good" : /effort/.test(rr.ease) ? "warn" : rr.ease ? "bad" : "neutral";
    const hardSecs = (rd.sections || []).filter(x => rd.grade != null && x.grade >= rd.grade + 1.5).slice(0, 4);
    return `    ${hardSecs.length ? `<div><div class="sub-h">Sections that read harder than the rest</div><div class="table-wrap"><table class="mini"><thead><tr><th>Section</th><th class="n">Grade</th><th class="n">Avg sentence</th><th></th></tr></thead><tbody>${hardSecs.map(x => `<tr><td>${esc(x.head)} <span class="small muted">${esc(x.block)}</span></td><td class="n">${fmt(x.grade)}</td><td class="n">${fmt(x.avgSentence)} words</td><td>${fixBtn({ kind: "hard_section", head: x.head, block: x.block, grade: x.grade, avgSentence: x.avgSentence })}</td></tr>`).join("")}</tbody></table></div></div>` : ""}
    ${pz.length ? `<div><div class="row between"><div class="sub-h">Where a reader would pause <span class="small muted">${pz.length} sentence${pz.length === 1 ? "" : "s"} or word${pz.length === 1 ? "" : "s"}, with a rewrite</span></div><button class="btn small" type="button" id="copy-pauses">Copy table</button></div><div class="table-wrap"><table class="mini"><thead><tr><th>Where</th><th>As written</th><th>What trips the reader</th><th>Rewrite</th></tr></thead><tbody>${pz.map(p => `<tr><td class="small"><b>${esc(p.block)}</b><div class="muted">${esc(clip(p.head, 50))}</div></td><td class="sentence">“${esc(p.quote)}”</td><td class="why"><span class="pill neutral">${esc(p.type)}</span> ${esc(p.why)}</td><td class="why" style="color:inherit">${esc(p.rewrite)}<div>${fixBtn({ kind: "pause", block: p.block, quote: p.quote, rewrite: p.rewrite })}</div></td></tr>`).join("")}</tbody></table></div></div>` : (R.RD ? '<p class="small muted" style="margin:0">No sentences stood out as slowing the reader down.</p>' : "")}
    ${sh.length ? `<div><div class="sub-h">Show it, don't just tell it <span class="small muted">where a screenshot or example would help the reader</span></div><div class="cards">${sh.map(s => `<div class="card"><div class="row"><span class="pill claude">${esc(s.need)}</span>${s.block ? `<span class="small muted">${esc(s.block)}${s.head ? " · " + esc(clip(s.head, 50)) : ""}</span>` : ""}</div><h4>${esc(s.what)}</h4>${s.quote ? `<div class="quote">“${esc(s.quote)}”</div>` : ""}${s.why ? `<p>${esc(s.why)}</p>` : ""}${s.block ? fixBtn({ kind: "show", block: s.block, what: s.what, need: s.need }) : ""}</div>`).join("")}</div></div>` : ""}
    <div class="sub-h">Layout and images</div>
    <div class="facts">
      ${fact("Words", fmt(st.words))}
      ${fact("Avg paragraph", fmt(st.avgPara) + " words", st.avgPara > 80)}
      ${fact("Paragraphs over 110 words", fmt(st.longParas), st.longParas > 2)}
      ${fact("Longest text-only stretch", fmt(st.longestRun) + " words", st.longestRun > 450)}
      ${fact("Images", st.images == null ? "n/a" : fmt(st.images), st.images != null && st.words > 800 && (st.images === 0 || st.wordsPerImage > 500))}
      ${fact("Images without alt text", st.imagesNoAlt == null ? "n/a" : fmt(st.imagesNoAlt), st.imagesNoAlt > 0)}
      ${fact("Lists · tables", `${fmt(st.lists)} · ${fmt(st.tables)}`)}
    </div>
`;
  }
  if (gid === "connect") {
    const ov = C.overlap, links = R.links || [];
    const vcls = ov && ov.verdict === "distinct" ? "good" : ov && ov.verdict === "duplicate" ? "bad" : "warn";
    return `${ov ? `<div class="card"><div class="row"><span class="pill ${vcls}">${esc(ov.verdict)}</span><span class="small muted">vs ${esc(R.site || "your site")}</span></div><p>${esc(ov.note)}</p>${(ov.pages || []).length ? `<ul class="small" style="margin:0;padding-left:18px">${ov.pages.map(p => `<li>${linkTo(normPath(p.url), normPath(p.url))} · <b>${esc(p.relationship)}</b>: ${esc(p.note)}</li>`).join("")}</ul>` : ""}</div>` : ""}
    ${(R.siteKeywords || []).length ? `<details class="small"><summary>Keywords ${esc(R.site || "your site")} already ranks for on this topic (${R.siteKeywords.length})</summary><div class="table-wrap" style="margin-top:6px"><table class="mini"><thead><tr><th>Keyword</th><th class="n">Volume</th><th>Ranking page</th><th class="n">Pos</th></tr></thead><tbody>${R.siteKeywords.map(k => `<tr><td>${esc(k.keyword)}${k.cannibalized ? ' <span class="pill bad">cannibalized</span>' : ""}</td><td class="n">${fmt(k.volume)}</td><td>${linkTo(normPath(k.url), normPath(k.url))}</td><td class="n">${fmt(k.pos)}</td></tr>`).join("")}</tbody></table></div></details>` : ""}
    <div><div class="sub-h">Links from this post <span class="row"><span class="small muted">${links.length} from your site index</span>${links.length ? '<button class="btn small" type="button" id="copy-links">Copy as table</button>' : ""}</span></div>
    ${links.length ? `<div class="table-wrap"><table class="mini"><thead><tr><th>Where</th><th>Anchor in context</th><th>Link to</th><th>Why</th></tr></thead><tbody>${links.map(l => {
      const i = findAnchor(l.context, l.anchor); const ctxt = i < 0 ? esc(l.context.slice(0, 200)) : esc(l.context.slice(Math.max(0, i - 80), i)).replace(/^/, i > 80 ? "…" : "") + `<mark>${esc(l.context.slice(i, i + l.anchor.length))}</mark>` + esc(l.context.slice(i + l.anchor.length, i + l.anchor.length + 80)) + (i + l.anchor.length + 80 < l.context.length ? "…" : "");
      return `<tr><td class="small"><b>${esc(l.block)}</b><div class="muted">${esc(l.head)}</div></td><td class="sentence">${ctxt}</td><td><span class="pill ${esc(l.type)}">${esc(TYPE_LABEL[l.type] || l.type)}</span><span class="t">${esc(l.title)}</span><span class="u">${linkTo(l.url, l.url)}</span></td><td class="why">${esc(l.reason)}<div>${fixBtn({ kind: "link", block: l.block, anchor: l.anchor, url: full(l.url) })}</div></td></tr>`;
    }).join("")}</tbody></table></div>` : '<p class="small muted" style="margin:0">No new internal links suggested.</p>'}</div>
    <div><div class="sub-h">Links to this post <span class="row"><span class="small muted">${R.inboundNote ? esc(R.inboundNote) : `${(R.inbound || []).length} existing pages, checked by Claude`}</span>${(R.inbound || []).length ? '<button class="btn small" type="button" id="copy-inbound">Copy as table</button>' : ""}</span></div>
    ${(R.inbound || []).length ? `<div class="table-wrap"><table class="mini"><thead><tr><th>Existing page</th><th class="n">Clicks</th><th>Passage and anchor</th><th>Why</th></tr></thead><tbody>${R.inbound.map(l => {
      const i = l.as, a = l.anchor, t = l.text; const s0 = Math.max(0, i - 200), e0 = Math.min(t.length, i + a.length + 200);
      const sent = (s0 > 0 ? "…" : "") + esc(t.slice(s0, i)) + `<mark>${esc(t.slice(i, i + a.length))}</mark>` + esc(t.slice(i + a.length, e0)) + (e0 < t.length ? "…" : "");
      return `<tr><td style="min-width:220px;max-width:300px"><span class="t">${esc(l.title)}</span><span class="u">${linkTo(l.url, l.url)}</span><div class="small muted"><span class="pill ${esc(l.type)}">${esc(TYPE_LABEL[l.type] || l.type)}</span> ${esc(l.year)}</div></td><td class="n">${fmt(l.clicks)}</td><td class="sentence">${l.head ? `<div class="small muted">Under “${esc(l.head)}”</div>` : ""}${sent}${l.edit ? `<div class="small" style="margin-top:6px"><span class="pill claude">Suggested edit</span> ${esc(l.edit)}</div>` : ""}</td><td class="why">${l.conf ? `<span class="pill ${l.conf === "high" ? "good" : l.conf === "medium" ? "warn" : "neutral"}">${esc(l.conf)}</span> ` : ""}${esc(l.reason)}</td></tr>`;
    }).join("")}</tbody></table></div>` : '<p class="small muted" style="margin:0">No existing pages to link from were found.</p>'}</div>`;
  }
  return "";
}
function refreshPanel(R) {
  const F = R.F || {};
  const sc = F.scope || {};
  const scls = /light/.test(sc.verdict || "") ? "good" : /rewrite/.test(sc.verdict || "") ? "bad" : "warn";
  const ul = (arr) => `<ul class="small" style="margin:0;padding-left:18px;display:grid;gap:3px">${arr.join("")}</ul>`;
  return `<section class="group"><header><div><h2>Refresh plan</h2><p>For an older article: what to cut or correct, what's changed, and net-new information only ${esc(R.brand || "you")} can add.${R.published ? ` Originally published ${esc(R.published)}.` : ""}</p></div></header>
  <div class="body">
    ${sc.verdict ? `<div class="card scope"><div class="row"><span class="pill ${scls}">${esc(sc.verdict)}</span></div><p>${esc(sc.why)}</p>${sc.date_advice ? `<p class="small"><b>Dates:</b> ${esc(sc.date_advice)}</p>` : ""}</div>` : ""}
    ${(F.net_new || []).length ? `<div><div class="sub-h">Net-new information only ${esc(R.brand || "you")} can add <span class="small muted">this is what makes a refresh worth more than a new date</span></div><div class="cards">${F.net_new.map(n => `<div class="card"><div class="row"><span class="pill claude">${esc(n.type)}</span><span class="pill ${n.effort === "low" ? "good" : n.effort === "high" ? "bad" : "warn"}">${esc(n.effort)} effort</span></div><h4>${esc(n.idea)}</h4><p><b>How:</b> ${esc(n.how)}</p><p class="muted"><b>Could show:</b> ${esc(n.finding)}</p><p class="small"><b>Goes in:</b> ${esc(n.where)} · ${esc(n.why_unique)}</p></div>`).join("")}</div></div>` : ""}
    ${(F.outdated || []).length ? `<div><div class="sub-h">Outdated or wrong now</div><div class="table-wrap"><table class="mini"><thead><tr><th>Passage</th><th>Why</th><th>Update</th></tr></thead><tbody>${F.outdated.map(o => `<tr><td class="sentence"><span class="small muted">${esc(o.block)}</span> “${esc(o.quote)}”</td><td class="why" style="color:inherit">${esc(o.why)}</td><td class="why" style="color:inherit">${esc(o.update)}</td></tr>`).join("")}</tbody></table></div></div>` : ""}
    ${(F.changed || []).length ? `<div><div class="sub-h">What's changed since it was published <span class="small muted">${R.F && R.F._searches ? "found with web search: open the sources and verify" : "from Claude's knowledge: verify each before publishing"}</span></div><div class="cards">${F.changed.map(c => `<div class="card"><h4>${esc(c.development)}</h4><p>${esc(c.why_it_matters)}</p>${safeUrl(c.source_url) ? `<p class="small"><a href="${esc(c.source_url)}" target="_blank" rel="noopener">Source: ${esc(domainOf(c.source_url))}</a></p>` : ""}<p class="small"><b>Add to:</b> ${esc(c.where)}</p><p class="small muted"><b>Verify:</b> ${esc(c.verify)}</p></div>`).join("")}</div></div>` : ""}
    ${(F.ranking_gaps || []).length ? `<div><div class="sub-h">Quick ranking wins (Moz positions 11–20)</div>${ul(F.ranking_gaps.map(g => `<li><b>${esc(g.keyword)}</b> (#${fmt(g.position)}): ${esc(g.fix)}</li>`))}</div>` : ""}
    ${(F.keep || []).length ? `<div><div class="sub-h">Still holds up: keep</div>${ul(F.keep.map(k => `<li>${esc(k)}</li>`))}</div>` : ""}
  </div></section>`;
}
function graphicsPanel(R) {
  const gr = (R.B && R.B.graphics) || [];
  return `<section class="group"><header><div><h2>Graphic ideas</h2><p>Passages that would land better as a graphic. Keep the key point in the text too: search engines and AI can't quote text inside an image.</p></div><span class="small muted">${gr.length} idea${gr.length === 1 ? "" : "s"}</span></header>
  <div class="body">${gr.length ? `<div class="cards">${gr.map((g, i) => `<div class="card"><div class="row"><span class="pill claude">${esc(g.type)}</span><span class="small muted">${esc(g.block)}</span></div><h4>${i + 1}. ${esc(g.title)}</h4>${g.passage ? `<div class="quote">“${esc(g.passage)}”</div>` : ""}<p>${esc(g.why)}</p>${g.keep_in_text ? `<p class="small"><b>Keep in the text:</b> ${esc(g.keep_in_text)}</p>` : ""}</div>`).join("")}</div>` : '<p class="small muted" style="margin:0">No strong graphic opportunities found.</p>'}</div></section>`;
}
function groupPanel(g, R, work, opps) {
  if (g.id === "value") { const st = groupStatus(g.id, R, opps, work); return `<section class="group" id="g-${g.id}"><header><div><h2>${esc(g.title)}</h2><p>${esc(g.q)}</p></div><span class="status ${st.cls}">${esc(st.label)}</span></header><div class="body">${groupExtras(g.id, R)}</div></section>`; }
  const w = work.filter(x => FACTOR_GROUP[x.factor] === g.id), o = opps.filter(x => FACTOR_GROUP[x.factor] === g.id).sort((a, b) => PRI[a.priority] - PRI[b.priority]);
  const st = groupStatus(g.id, R, opps, work);
  return `<section class="group" id="g-${g.id}"><header><div><h2>${esc(g.title)}</h2><p>${esc(g.q)}</p></div><span class="status ${st.cls}">${esc(st.label)}</span></header>
    <div class="body">
      ${st.headline ? `<p style="margin:0;font-size:14.5px">${esc(st.headline)}</p>` : ""}
      ${g.id === "reading" ? readingTop(R) : ""}
      <div class="cols">
        <div class="col"><h3><span class="tick yes">✓</span> What's working</h3>${w.map(workHtml).join("") || '<p class="small muted">Nothing stood out here yet.</p>'}</div>
        <div class="col"><h3>Opportunities</h3>${o.map(x => oppHtml(x, false)).join("") || '<p class="small muted">No issues found.</p>'}</div>
      </div>
      ${groupExtras(g.id, R)}
    </div></section>`;
}
const GROUP_REVIEW = { value: "A", trust: "A", answer: "B", passages: "B", reading: "RD", connect: "C" };
function groupStatus(gid, R, opps, work) {
  if (gid === "value") {
    const G = R.G; if (!G) return { cls: "none", label: "Not reviewed", headline: "The competitive gap analysis didn't run for this review. Press Run again." };
    const T = G.topics, c = T.filter(t => t.draft === "covered").length, r = T.length ? c / T.length : 1;
    const cls = r >= 0.8 ? "strong" : r >= 0.5 ? "mixed" : "needs";
    return { cls, label: cls === "needs" ? "Needs work" : cls === "mixed" ? "Mixed" : "Strong", headline: `Covers ${c} of ${T.length} subtopics the top 10 share · ${G.gaps.length} gap${G.gaps.length === 1 ? "" : "s"} they missed` };
  }
  const rv = gid === "reading" ? (R.RD || R.B) : R[GROUP_REVIEW[gid]];
  if (!rv || (!rv.summary && !(rv.working || []).length && !(rv.opportunities || []).length && !(rv.links || []).length)) return { cls: "none", label: "Not reviewed", headline: "This part of the review didn't run. Press Run again." };
  const sm = [R.RD, R.A, R.B, R.C].map(x => x && x.summary && x.summary[gid]).find(Boolean) || {};
  const o = opps.filter(x => FACTOR_GROUP[x.factor] === gid), hi = o.filter(x => x.priority === "high").length;
  let s = String(sm.status || "").toLowerCase();
  if (!/strong|mixed|needs/.test(s)) s = hi ? "needs work" : o.length > 2 ? "mixed" : "strong";
  const cls = /needs/.test(s) ? "needs" : /mixed/.test(s) ? "mixed" : "strong";
  return { cls, label: cls === "needs" ? "Needs work" : cls === "mixed" ? "Mixed" : "Strong", headline: String(sm.headline || "") };
}
const clip = (s, n) => { s = String(s || ""); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s; };
function glanceRows(R, opps, work, hasF) {
  const rows = [];
  const s = R.serp;
  if (s) {
    const top = s.intent && s.intent.all_intents ? s.intent.all_intents.slice().sort((a, b) => b.score - a.score)[0] : null;
    rows.push({ go: "serp", st: { cls: "info", label: "Moz data" }, name: "SERP overview", hl: `${top ? `${top.label[0].toUpperCase() + top.label.slice(1)} intent (${Math.round(top.score * 100)}%) · ` : ""}${fmt(s.volume)} searches/mo · ${s.paa.length} People Also Ask questions`, tf: `Top 10 for “${s.query}”${s.features.length ? " · features: " + s.features.slice(0, 4).join(", ") : ""}${R.ranking && R.ranking.length ? ` · page ranks for ${R.ranking.length} keywords` : ""}`, ct: "" });
  } else rows.push({ go: "serp", st: { cls: "mixed", label: "Unavailable" }, name: "SERP overview", hl: "Moz SERP data wasn't available for this review.", tf: "", ct: "" });
  if (hasF) { const F = R.F, sc = F.scope || {}; rows.push({ go: "refresh", st: { cls: "refresh", label: sc.verdict ? sc.verdict[0].toUpperCase() + sc.verdict.slice(1) : "Refresh" }, name: "Refresh plan", hl: clip(sc.why, 150), tf: `${(F.net_new || []).length} net-new ideas only ${R.brand || "you"} can add · ${(F.outdated || []).length} outdated passages · ${(F.changed || []).length} industry changes to cover`, ct: "" }); }
  GROUPS.forEach(g => {
    const st = groupStatus(g.id, R, opps, work);
    const o = opps.filter(x => FACTOR_GROUP[x.factor] === g.id).sort((a, b) => PRI[a.priority] - PRI[b.priority]);
    const w = work.filter(x => FACTOR_GROUP[x.factor] === g.id);
    let tf = o[0] ? `Top fix: ${clip(o[0].suggestion, 140)}` : "No fixes needed.";
    let ct = `${w.length} working · ${o.length} to fix`;
    if (g.id === "connect") ct = `${(R.links || []).length} out · ${(R.inbound || []).length} in`;
    if (g.id === "reading" && R.RD) { const rd = (R.stats || {}).read; ct = `${rd ? "grade " + fmt(rd.grade) + " · " : ""}${R.RD.pauses.length} pauses · ${R.RD.show_me.length} to show`; if (!o[0] && R.RD.pauses[0]) tf = `Top fix: ${clip(R.RD.pauses[0].rewrite, 140)}`; }
    if (g.id === "value" && R.G && R.G.topics.length) { const c = R.G.topics.filter(t => t.draft === "covered").length; const m = R.G.topics.find(t => t.draft !== "covered"); tf = m ? `Top fix: ${clip(m.suggestion || m.topic, 140)}` : R.G.gaps[0] ? `Add: ${clip(R.G.gaps[0].idea, 140)}` : "No fixes needed."; ct = `covers ${c} of ${R.G.topics.length} common subtopics · ${R.G.gaps.length} gaps`; }
    rows.push({ go: g.id, st, name: g.title, hl: st.headline || (w[0] ? w[0].point : g.q), tf, ct });
    if (g.id === "reading") { const gr = (R.B && R.B.graphics) || []; rows.push({ go: "graphics", st: { cls: gr.length ? "info" : "strong", label: gr.length ? `${gr.length} idea${gr.length === 1 ? "" : "s"}` : "None" }, name: "Graphic ideas", hl: gr.length ? clip(gr.map(x => x.title).join(" · "), 160) : "No strong graphic opportunities found.", tf: gr.length ? "Passages that would land better as a graphic, with what to keep in the text." : "", ct: "" }); }
  });
  return `<div class="glance">${rows.map(r => `<button type="button" class="gr" data-go="${r.go}"><span class="status ${r.st.cls}">${esc(r.st.label)}</span><span class="nm">${esc(r.name)}</span><span><div class="hl">${esc(r.hl)}</div>${r.tf ? `<div class="tf">${esc(r.tf)}</div>` : ""}</span><span style="text-align:right">${r.ct ? `<div class="ct">${esc(r.ct)}</div>` : ""}<div class="go">Open →</div></span></button>`).join("")}</div>`;
}
function renderFeedback(R, keepSection) {
  $("fb-empty").hidden = true; $("fb").hidden = false;
  FIXES = [];
  const opps = allOpps(R), work = allWorking(R);
  $("count-fb").textContent = opps.length ? `(${opps.length})` : "";
  const when = new Date(R.at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const u = R.u || {};
  const hasF = !!(R.F && (R.F.scope || (R.F.net_new || []).length));
  const cnt = (gid) => { if (gid === "value") { const G = R.G; return G ? { n: G.topics.filter(t => t.draft !== "covered").length + G.gaps.length, hi: G.topics.filter(t => t.draft === "missing").length } : { n: 0, hi: 0 }; } const o = opps.filter(x => FACTOR_GROUP[x.factor] === gid); return { n: o.length, hi: o.filter(x => x.priority === "high").length }; };
  const nGr = ((R.B && R.B.graphics) || []).length;
  const secs = [
    { id: "overview", label: "At a glance" },
    { id: "serp", label: "SERP overview" },
    ...(hasF ? [{ id: "refresh", label: "Refresh plan", badge: (R.F.net_new || []).length + (R.F.outdated || []).length, hi: 0 }] : []),
    ...GROUPS.flatMap(g => { const c = cnt(g.id); const sec = { id: g.id, label: g.title, badge: g.id === "connect" ? (R.links || []).length + (R.inbound || []).length : c.n, hi: c.hi }; return g.id === "reading" ? [sec, { id: "graphics", label: "Graphic ideas", badge: nGr, hi: 0 }] : [sec]; }),
  ];
  const order = secs.map(s => s.id);
  const nextOf = (id) => { const i = order.indexOf(id); return i >= 0 && i < order.length - 1 ? secs[i + 1] : null; };
  const foot = (id) => { const n = nextOf(id); return n ? `<div class="sec-foot"><button class="btn" type="button" data-go="${n.id}">Next: ${esc(n.label)} →</button></div>` : ""; };
  $("fb").innerHTML = `
  <div class="panel pad fb-head">
    <div class="row between"><h2>${esc(R.title)}</h2><div class="row"><button class="btn" type="button" id="copy-fb">Copy feedback</button><button class="btn claude" type="button" id="rerun-btn"${S.draft ? "" : " disabled"}>Run again</button></div></div>
    <div class="meta-chips"><span class="pill neutral">Topic: ${esc(u.topic)}</span><span class="pill neutral">Reads as: “${esc(u.main_query)}”</span><span class="pill neutral">${esc(u.content_type)}</span>${u.audience ? `<span class="pill neutral">For: ${esc(u.audience)}</span>` : ""}${R.livePath ? `<span class="pill good">Live: ${esc(R.livePath)}</span>` : ""}${hasF ? `<span class="pill claude">Refresh${R.published ? " · published " + esc(R.published) : ""}</span>` : ""}</div>
    <p class="small muted" style="margin:0">Reviewed ${esc(when)} · ${work.length} things working · ${opps.length} opportunities (${opps.filter(o => o.priority === "high").length} high) · no score, on purpose${R.errors.length ? ` · <span class="src-warn">some data unavailable: ${esc(R.errors.join(" / "))}</span>` : ""}</p>
  </div></div>
  <div data-s="overview" class="stack">${glanceRows(R, opps, work, hasF)}</div>
  <div data-s="serp" class="stack">${serpPanel(R)}${foot("serp")}</div>
  ${hasF ? `<div data-s="refresh" class="stack">${refreshPanel(R)}${foot("refresh")}</div>` : ""}
  ${GROUPS.map(g => `<div data-s="${g.id}" class="stack">${groupPanel(g, R, work, opps)}${foot(g.id)}</div>${g.id === "reading" ? `<div data-s="graphics" class="stack">${graphicsPanel(R)}${foot("graphics")}</div>` : ""}`).join("")}`;
  document.querySelector("main").classList.add("has-side"); $("side").hidden = false;
  $("side").innerHTML = `<div class="side-top"><div class="side-h">Feedback sections</div><button type="button" class="side-x" id="side-hide" title="Hide this menu">«</button></div><div class="side-t" title="${esc(R.title)}">${esc(clip(R.title, 80))}</div><nav class="side-nav" aria-label="Feedback sections">${secs.map(s => `<button type="button" data-sec="${s.id}" aria-current="false"><span>${esc(s.label)}</span>${s.badge ? `<span class="b${s.hi ? " hi" : ""}" title="${s.badge} items${s.hi ? `, ${s.hi} high priority` : ""}">${s.badge}</span>` : ""}</button>`).join("")}<button type="button" class="all" data-sec="all" aria-current="false">Show everything</button></nav><p class="side-note">Blue badges: sections with high-priority fixes.</p>`;
  $("side-hide").onclick = () => sideSet(true); sideApply();
  const show = (id) => {
    S.fbSection = id;
    $("side").querySelectorAll("[data-sec]").forEach(b => b.setAttribute("aria-current", b.dataset.sec === id ? "true" : "false"));
    $("fb").querySelectorAll("[data-s]").forEach(el => { el.hidden = id === "all" ? el.dataset.s === "overview" : el.dataset.s !== id; });
    $("fb").querySelectorAll(".sec-foot").forEach(f => f.hidden = id === "all");
    const top = $("fb").getBoundingClientRect().top + window.scrollY - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ed-top")) || 0) - 14; if (window.scrollY > top) window.scrollTo({ top: Math.max(0, top) });
  };
  $("side").querySelectorAll("[data-sec]").forEach(b => b.onclick = () => { if (location.hash !== "#feedback") location.hash = "#feedback"; show(b.dataset.sec); });
  $("fb").querySelectorAll("[data-go]").forEach(b => b.onclick = () => show(b.dataset.go));
  show(keepSection && order.includes(keepSection) ? keepSection : "overview");
  $("copy-fb").onclick = () => copyText(feedbackText(R));
  $("rerun-btn").onclick = () => { location.hash = "#content"; runReview(); };
  fixBind($("fb"));
  const cl = $("copy-links"); if (cl) cl.onclick = () => copyText(["Block\tSection\tAnchor\tLink to\tWhy", ...(R.links || []).map(l => [l.block, l.head, l.anchor, full(l.url), l.reason].join("\t"))].join("\n"));
  const cg = $("copy-gap"); if (cg) cg.onclick = () => copyText(gapTSV(R));
  const cp = $("copy-pauses"); if (cp) cp.onclick = () => copyText(["Block\tSection\tAs written\tWhat trips the reader\tRewrite", ...((R.RD && R.RD.pauses) || []).map(p => [p.block, p.head, p.quote, p.type + ": " + p.why, p.rewrite].map(v => String(v || "").replace(/[\t\n]+/g, " ")).join("\t"))].join("\n"));
  const ci = $("copy-inbound"); if (ci) ci.onclick = () => copyText(["Page\tSection\tAnchor\tSuggested edit\tWhy", ...(R.inbound || []).map(l => [full(l.url), l.head, l.anchor, l.edit, l.reason].join("\t"))].join("\n"));
}
function feedbackText(R) {
  const lines = [`Content feedback: ${R.title}`, `Reviewed ${new Date(R.at).toLocaleDateString("en-GB")} · reads as "${(R.u || {}).main_query}"`, ""];
  const opps = allOpps(R), work = allWorking(R);
  GROUPS.forEach(g => {
    const w = work.filter(x => FACTOR_GROUP[x.factor] === g.id), o = opps.filter(x => FACTOR_GROUP[x.factor] === g.id).sort((a, b) => PRI[a.priority] - PRI[b.priority]);
    if (!w.length && !o.length) return;
    lines.push(`== ${g.title.toUpperCase()} ==`);
    w.forEach(x => lines.push(`+ ${factorLabel(x.factor)}: ${x.point}${x.quote ? ` ("${x.quote}")` : ""}`));
    o.forEach(x => lines.push(`- [${x.priority}] ${factorLabel(x.factor)}${x.block ? " · " + x.block : ""}: ${x.quote ? `"${x.quote}" — ` : ""}${x.issue} FIX: ${x.suggestion}`));
    lines.push("");
  });
  if ((R.links || []).length) { lines.push("== LINKS FROM THIS POST =="); R.links.forEach(l => lines.push(`${l.block}: "${l.anchor}" → ${full(l.url)} (${l.reason})`)); lines.push(""); }
  if ((R.inbound || []).length) { lines.push("== LINKS TO THIS POST =="); R.inbound.forEach(l => lines.push(`${full(l.url)} · "${l.anchor}"${l.edit ? ` · edit: ${l.edit}` : ""} (${l.reason})`)); lines.push(""); }
  const X = R.RD, rdS = (R.stats || {}).read;
  if (X && (rdS || X.reader.verdict || X.pauses.length || X.show_me.length)) {
    lines.push("== READING EXPERIENCE: DETAIL ==");
    if (rdS) lines.push(`Flesch-Kincaid grade ${rdS.grade} (${gradeLabel(rdS.grade)}) · reading ease ${rdS.ease} (${easeLabel(rdS.ease)}) · average sentence ${rdS.avgSentence} words · ${rdS.longSentences} of ${rdS.sentences} sentences over 25 words`);
    if (X.reader.verdict) lines.push(`Reader's take (${X.reader.ease}): ${X.reader.verdict}`);
    X.pauses.forEach(p => lines.push(`PAUSE · ${p.block} (${p.type}): "${p.quote}" — ${p.why} REWRITE: ${p.rewrite}`));
    X.show_me.forEach(s => lines.push(`SHOW · ${s.block || "?"} (${s.need}): ${s.what}${s.why ? " — " + s.why : ""}`));
    lines.push("");
  }
  if (R.G && (R.G.topics.length || R.G.gaps.length)) {
    lines.push("== COMPETITIVE GAP ANALYSIS ==");
    R.G.topics.forEach(t => lines.push(`${t.draft === "covered" ? "✓" : t.draft === "partly" ? "~" : "✗"} ${t.topic} (${t.positions.length} of ${R.G.read} top pages: ${t.positions.map(p => "#" + p).join(" ")})${t.block ? " · " + t.block : ""}${t.suggestion ? " FIX: " + t.suggestion : ""}`));
    R.G.gaps.forEach(g => lines.push(`GAP · ${g.idea} (${GAP_FORM[g.form] || g.form}): ${g.why}${g.evidence ? " Searchers ask: " + g.evidence : ""}${g.where ? " Where: " + g.where : ""}`));
    lines.push("");
  }
  const ev = (R.A && R.A.evidence) || []; if (ev.length) { lines.push("== EVIDENCE TO ADD =="); ev.forEach(e => lines.push(`${e.block}: "${e.claim}" — needs ${e.need}: ${e.suggestion}${e.source_name ? ` (try ${e.source_name}${e.source_domain ? ", " + e.source_domain : ""})` : ""}`)); lines.push(""); }
  const gr = (R.B && R.B.graphics) || []; if (gr.length) { lines.push("== GRAPHIC IDEAS =="); gr.forEach(g => lines.push(`${g.block}: ${g.title} (${g.type}) — ${g.why}`)); lines.push(""); }
  const F = R.F; if (F && (F.scope || (F.net_new || []).length)) {
    lines.push("== REFRESH PLAN ==");
    if (F.scope) lines.push(`Scope: ${F.scope.verdict}. ${F.scope.why} ${F.scope.date_advice || ""}`);
    (F.net_new || []).forEach(n => lines.push(`NET-NEW · ${n.idea} (${n.type}, ${n.effort} effort): ${n.how} Goes in: ${n.where}`));
    (F.outdated || []).forEach(o => lines.push(`OUTDATED · ${o.block}: "${o.quote}" — ${o.why} Update: ${o.update}`));
    (F.changed || []).forEach(c => lines.push(`CHANGED · ${c.development} — add to ${c.where} (verify: ${c.verify})`));
    (F.ranking_gaps || []).forEach(g => lines.push(`RANKING WIN · ${g.keyword} (#${g.position}): ${g.fix}`));
    lines.push("");
  }
  const as = (R.A && R.A.assets) || []; if (as.length) { lines.push("== ASSET IDEAS =="); as.forEach(a => lines.push(`${a.title} (${a.type}, ${a.effort} effort) — ${a.what}`)); }
  return lines.join("\n");
}

// ================= history (this browser) =================
const HKEY = "og:reviews";
function readHistory() { try { return JSON.parse(localStorage.getItem(HKEY) || "[]"); } catch (e) { return []; } }
function saveHistory(R) {
  try { const h = readHistory().filter(x => x.id !== R.id); h.unshift(R); let list = h.slice(0, 6); while (list.length) { try { localStorage.setItem(HKEY, JSON.stringify(list)); break; } catch (e) { list = list.slice(0, -1); } } } catch (e) {}
  renderHistory();
}
function renderHistory() {
  const h = readHistory();
  $("last-panel").hidden = !h.length;
  $("last-list").innerHTML = h.map(r => `<div class="row between"><div><b>${esc(r.title)}</b><div class="small muted">${esc(new Date(r.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))} · ${esc(r.source || "")}</div></div><button class="btn small" type="button" data-open="${esc(r.id)}">Open feedback</button></div>`).join("");
  $("last-list").querySelectorAll("[data-open]").forEach(b => b.onclick = () => { const r = readHistory().find(x => x.id === b.dataset.open); if (r) { S.review = r; edEnsure(r); renderFeedback(r); location.hash = "#feedback"; } });
}

// ================= init =================
// ================= editor =================
// The draft lives here as an editable document. "Implement fix" buttons in Feedback add their change here:
// the original text is crossed out (<del>) and the fix sits next to it (<ins>), so the writer can accept or reject each one.
const FIX_GROUPS = new Set(["value", "trust", "passages", "reading"]);
const ED = { key: null, draft: null, saveT: 0, range: null, pop: null };
const edDoc = () => $("ed-doc");
const edStoreKey = (k) => "og:ed:" + k;
function edLoad(k) { try { return localStorage.getItem(edStoreKey(k)); } catch (e) { return null; } }
function edPrune(n) {
  try {
    const keep = new Set(readHistory().slice(0, n).map(r => r.id)); keep.add("draft");
    for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith("og:ed:") && !keep.has(k.slice(6))) localStorage.removeItem(k); }
  } catch (e) {}
}
function edStore(k, html) {
  try { localStorage.setItem(edStoreKey(k), html); }
  catch (e) { edPrune(3); try { localStorage.setItem(edStoreKey(k), html); } catch (e2) { toast("The editor couldn't save in this browser (storage is full)."); } }
}
function edSave() { if (ED.key) edStore(ED.key, edDoc().innerHTML); }

// ---- draft blocks → editor HTML
const edHref = (h) => { h = String(h || ""); return /^https?:\/\//i.test(h) ? h : /^\//.test(h) ? full(h) : ""; };
function edInline(b) {
  const t = b.text || ""; const marks = [];
  (b.links || []).forEach(l => { if (!l.text) return; const i = t.indexOf(l.text); if (i >= 0 && !marks.some(m => i < m.e && i + l.text.length > m.s)) marks.push({ s: i, e: i + l.text.length, href: edHref(l.href) }); });
  marks.sort((a, b) => a.s - b.s);
  let html = "", pos = 0;
  marks.forEach(m => { html += esc(t.slice(pos, m.s)) + (m.href ? `<a href="${esc(m.href)}">${esc(t.slice(m.s, m.e))}</a>` : esc(t.slice(m.s, m.e))); pos = m.e; });
  return html + esc(t.slice(pos));
}
function edFromBlocks(d) {
  const out = []; let inList = false;
  d.art.forEach(b => {
    if (b.k !== "li" && inList) { out.push("</ul>"); inList = false; }
    if (/^h[1-5]$/.test(b.k)) out.push(`<${b.k} data-b="${b.id}">${edInline(b)}</${b.k}>`);
    else if (b.k === "li") { if (!inList) { out.push("<ul>"); inList = true; } out.push(`<li data-b="${b.id}">${edInline(b)}</li>`); }
    else if (b.k === "img") out.push(`<p class="ed-img" data-b="${b.id}">[Image${b.alt ? ": " + esc(b.alt) : ""}]</p>`);
    else if (b.k === "table") return;
    else out.push(`<p data-b="${b.id}"${b.k === "td" ? ' class="ed-cell"' : ""}>${edInline(b)}</p>`);
  });
  if (inList) out.push("</ul>");
  return out.join("\n");
}

// ---- which document is open
// ---- undo / redo for everything in the editor (typing, formatting, fixes, accept/reject)
const UNDO = { st: [], i: -1, t: 0 };
function edCaret() {
  const s = window.getSelection(), doc = edDoc(); if (!s.rangeCount || !doc.contains(s.anchorNode)) return null;
  const r = document.createRange(); r.selectNodeContents(doc); r.setEnd(s.anchorNode, s.anchorOffset); return r.toString().length;
}
function edSetCaret(off) {
  if (off == null) return; const doc = edDoc(); const w = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT); let pos = 0, last = null;
  while (w.nextNode()) { const n = w.currentNode, L = n.nodeValue.length; last = n; if (pos + L >= off) { const r = document.createRange(); r.setStart(n, Math.max(0, off - pos)); r.collapse(true); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); return; } pos += L; }
  if (last) { const r = document.createRange(); r.setStart(last, last.nodeValue.length); r.collapse(true); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); }
}
function edSnapReset() { UNDO.st = [{ h: edDoc().innerHTML, c: null }]; UNDO.i = 0; clearTimeout(UNDO.t); }
function edSnap() {
  clearTimeout(UNDO.t); const h = edDoc().innerHTML;
  if (UNDO.i >= 0 && UNDO.st[UNDO.i].h === h) return;
  UNDO.st = UNDO.st.slice(0, UNDO.i + 1); UNDO.st.push({ h, c: edCaret() });
  if (UNDO.st.length > 300) UNDO.st.shift(); UNDO.i = UNDO.st.length - 1;
}
function edHistory(dir) {
  edSnap();
  const j = UNDO.i + dir; if (j < 0 || j >= UNDO.st.length) { toast(dir < 0 ? "Nothing to undo." : "Nothing to redo."); return; }
  const caret = (dir < 0 ? UNDO.st[UNDO.i] : UNDO.st[j]).c;
  UNDO.i = j; edDoc().innerHTML = UNDO.st[j].h; edHidePop(); edDoc().focus(); edSetCaret(caret);
  edSave(); edRefresh();
}
const edUndo = () => edHistory(-1), edRedo = () => edHistory(1);
function edSet(key, html) {
  ED.key = key; edDoc().innerHTML = html; edSnapReset(); edRefresh();
}
function edFromDraft(d) {
  ED.draft = d; edSet("draft", edFromBlocks(d)); edSave();
}
// after a review finishes: the editor (with any edits made before the review) now belongs to that review
function edAdopt(R, d) {
  const html = ED.key === "draft" && ED.draft === d && edDoc().innerHTML.trim() ? edDoc().innerHTML : edFromBlocks(d);
  edSet(R.id, html); edSave(); edPrune(6);
}
function edEnsure(R) {
  if (!R) return !!(ED.key && edDoc().innerHTML.trim());
  if (ED.key === R.id) return true;
  const h = edLoad(R.id);
  if (h) { edSet(R.id, h); return true; }
  if (S.draft && S.draft.title === R.title) { edSet(R.id, edFromBlocks(S.draft)); edSave(); return true; }
  return false;
}
function edShow() {
  const hd = document.querySelector("header.top"); if (hd && getComputedStyle(hd).position === "sticky") document.documentElement.style.setProperty("--ed-top", hd.offsetHeight + "px");
  requestAnimationFrame(() => { const tb = $("ed-toolbar"); if (tb && tb.offsetHeight) document.documentElement.style.setProperty("--ed-tb", tb.offsetHeight + "px"); edSpy(); });
  const R = S.review;
  const ok = (ED.key === "draft" && !!S.draft) || (R ? edEnsure(R) : false);
  $("ed-empty").hidden = ok; $("ed-wrap").hidden = !ok;
  if (!ok && R) $("ed-empty").textContent = "The editor for this review isn't saved in this browser. Load the same content on the Content tab to edit it here.";
  edRefresh();
}
function edChanges() { return [...new Set([...edDoc().querySelectorAll("[data-c]")].map(e => e.dataset.c))]; }
function edRefresh() {
  const n = edChanges().length, doc = edDoc();
  const h1 = doc.querySelector("h1");
  $("ed-title").textContent = h1 ? h1.textContent.replace(/\s+/g, " ").trim().slice(0, 120) : "Editor";
  $("ed-count").textContent = n ? `${n} change${n === 1 ? "" : "s"} to review` : "No changes waiting";
  $("ed-accept-all").disabled = $("ed-reject-all").disabled = !n;
  $("count-ed").textContent = n ? `(${n})` : "";
  edToc();
}


// ---- outline (left of the editor): H2s and H3s, click to jump, highlights the section in view
function edToc() {
  const list = $("ed-toc-list"); if (!list) return;
  const hs = [...edDoc().querySelectorAll("h2,h3,h4,h5")].map(h => ({ h, t: edText(h) })).filter(x => x.t);
  ED.heads = hs.map(x => x.h);
  list.innerHTML = hs.length ? hs.map((x, i) => `<button type="button" class="ed-toc-i lv${x.h.tagName[1]}${x.h.closest(".ed-new") || x.h.querySelector("ins") ? " new" : ""}" data-i="${i}" title="${esc(x.h.tagName + " · " + x.t)}"><span class="ed-tag">${x.h.tagName}</span>${esc(x.t)}</button>`).join("") : '<p class="small muted" style="margin:0 8px">Your H2 to H5 headings show up here.</p>';
  list.querySelectorAll("[data-i]").forEach(b => b.onclick = () => edJump(ED.heads[Number(b.dataset.i)]));
  edSpy();
}
const edOffset = () => (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ed-top")) || 0) + ($("ed-toolbar") ? $("ed-toolbar").offsetHeight : 0) + 14;
function edJump(h) {
  if (!h) return;
  window.scrollTo({ top: h.getBoundingClientRect().top + window.scrollY - edOffset(), behavior: "smooth" });
  h.classList.add("ed-flash"); setTimeout(() => h.classList.remove("ed-flash"), 1200);
}
function edSpy() {
  const v = $("view-editor"); if (!v || v.hidden || !ED.heads) return;
  const off = edOffset() + 10; let cur = -1;
  ED.heads.forEach((h, i) => { if (h.getBoundingClientRect().top <= off) cur = i; });
  if (cur < 0 && ED.heads.length) cur = 0;
  $("ed-toc-list").querySelectorAll("[data-i]").forEach(b => b.classList.toggle("on", Number(b.dataset.i) === cur));
}

// ---- finding text in the editor (ignores crossed-out text)
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function edText(el) { const c = el.cloneNode(true); c.querySelectorAll("del").forEach(x => x.remove()); return c.textContent.replace(/\s+/g, " ").trim(); }
function edFind(root, needle) {
  needle = String(needle || "").trim(); if (!root || needle.length < 2) return null;
  const nodes = []; let s = "";
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement && n.parentElement.closest("del") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  while (w.nextNode()) { nodes.push({ n: w.currentNode, at: s.length }); s += w.currentNode.nodeValue; }
  const norm = (x) => normQ(x).replace(/\s/g, " ").toLowerCase();
  const words = norm(needle).replace(/^["“]|["”]$/g, "").split(/\s+/).filter(Boolean);
  const m = new RegExp(words.map(escRe).join("\\s+")).exec(norm(s));
  if (!m) return null;
  const at = (i, end) => {
    for (let k = 0; k < nodes.length; k++) { const n = nodes[k], len = n.n.nodeValue.length; if (end ? (i > n.at && i <= n.at + len) : (i >= n.at && i < n.at + len)) return { node: n.n, off: i - n.at }; }
    const last = nodes[nodes.length - 1]; return { node: last.n, off: last.n.nodeValue.length };
  };
  const a = at(m.index, false), b = at(m.index + m[0].length, true);
  const r = document.createRange(); r.setStart(a.node, a.off); r.setEnd(b.node, b.off);
  return r;
}
const edBlock = (id) => id ? edDoc().querySelector(`[data-b="${String(id).trim()}"]`) : null;
const edCid = () => "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function edMd(t) {
  return esc(String(t || "")).replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\[([^\]]+)\]\(\s*(?:link|url|add link|source)?\s*:?\s*([^)]*)\)/gi, (m, a, b) => `${a} [add link${b.trim() ? ": " + b.trim() : ""}]`)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}
function edReplace(range, text, cid) {
  const del = document.createElement("del"); del.dataset.c = cid;
  del.appendChild(range.extractContents()); range.insertNode(del);
  const ins = document.createElement("ins"); ins.dataset.c = cid; ins.innerHTML = edMd(text);
  del.after(ins);
}
function edInsertAfter(ref, items, cid) {
  if (!ref) { ref = edDoc().lastElementChild; }
  let at = ref; const isLi = (t) => t === "li";
  let list = null;
  items.forEach(it => {
    const type = /^(h2|h3|h4|h5|li|p)$/.test(String(it.type || "").toLowerCase()) ? it.type.toLowerCase() : "p";
    const inner = `<ins data-c="${cid}">${edMd(it.text)}</ins>`;
    if (isLi(type)) {
      if (at && at.tagName === "LI") { const li = document.createElement("li"); li.className = "ed-new"; li.dataset.c = cid; li.innerHTML = inner; at.after(li); at = li; list = null; return; }
      if (!list) { list = document.createElement("ul"); list.className = "ed-new"; list.dataset.c = cid; (at && at.closest("ul,ol") || at).after(list); at = list; }
      const li = document.createElement("li"); li.innerHTML = inner; list.appendChild(li); return;
    }
    list = null;
    const el = document.createElement(type); el.className = "ed-new"; el.dataset.c = cid; el.innerHTML = inner;
    const anchor = at && at.tagName === "LI" ? at.closest("ul,ol") : at;
    if (anchor) anchor.after(el); else edDoc().appendChild(el);
    at = el;
  });
}
function edSectionIds(id) {
  const els = [...edDoc().querySelectorAll("[data-b]")]; const i = els.findIndex(e => e.dataset.b === id); if (i < 0) return id ? [id] : [];
  let s = i; while (s > 0 && !/^H[12]$/.test(els[s].tagName)) s--;
  const out = []; for (let k = s; k < els.length; k++) { if (k > s && /^H[12]$/.test(els[k].tagName)) break; out.push(els[k].dataset.b); }
  return out;
}
// outline for Claude: every heading, full text for the focus section(s), the first words of everything else
function edSnapshot(focus) {
  const els = [...edDoc().querySelectorAll("[data-b]")];
  let sec = 0; const secOf = new Map(); els.forEach(el => { if (/^H[12]$/.test(el.tagName)) sec++; secOf.set(el, sec); });
  const fs = new Set(els.filter(el => focus.includes(el.dataset.b)).map(el => secOf.get(el)));
  const kind = (el) => /^H\d$/.test(el.tagName) ? el.tagName.toLowerCase() : el.tagName === "LI" ? "list item" : el.classList.contains("ed-img") ? "image" : "paragraph";
  return els.map(el => {
    const t = edText(el); const k = kind(el);
    if (/^h/.test(k) || fs.has(secOf.get(el)) || !focus.length && t.length < 160) return `[${el.dataset.b}] (${k}) ${t}`;
    const w = t.split(" "); return `[${el.dataset.b}] (${k}) ${w.slice(0, 20).join(" ")}${w.length > 20 ? " …" : ""}`;
  }).join("\n").slice(0, 60000);
}

// ---- implementing a fix
let FIXES = [];
function fixKey(f) { return [f.kind, f.block || "", f.quote || f.claim || f.topic || f.idea || f.head || f.anchor || f.what || ""].join("|").slice(0, 300); }
function fixBtn(f) {
  f.key = fixKey(f); const i = FIXES.push(f) - 1;
  const R = S.review, done = R && R.applied && R.applied[f.key];
  return `<button type="button" class="btn small fixbtn${done ? " done" : ""}" data-fix="${i}">${done ? "✓ In editor · View" : "Implement fix"}</button>`;
}
function fixBind(root) { root.querySelectorAll("[data-fix]").forEach(b => b.onclick = () => implementFix(Number(b.dataset.fix), b)); }
function edGoTo(cid) {
  location.hash = "#editor";
  setTimeout(() => { const el = cid && edDoc().querySelector(`[data-c="${cid}"]`); if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); el.classList.add("ed-flash"); setTimeout(() => el.classList.remove("ed-flash"), 1800); } }, 60);
}
async function implementFix(i, btn) {
  const f = FIXES[i], R = S.review;
  if (!f || !R) return;
  if (R.applied && R.applied[f.key]) { edGoTo(R.applied[f.key]); return; }
  if (!edEnsure(R)) { toast("Load the same content on the Content tab first, then implement fixes."); return; }
  btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Adding to editor…';
  try {
    edSnap();
    const cid = await applyFix(f);
    edSnap();
    R.applied = R.applied || {}; R.applied[f.key] = cid;
    edSave(); edRefresh(); saveHistory(R);
    document.querySelectorAll("[data-fix]").forEach(b => { const g = FIXES[Number(b.dataset.fix)]; if (g && g.key === f.key) { b.disabled = false; b.classList.add("done"); b.textContent = "✓ In editor · View"; } });
    toast("Added to the editor.");
  } catch (e) {
    btn.disabled = false; btn.textContent = "Implement fix";
    toast((e && e.message) || "Couldn't add this fix. Try again.");
  }
}
async function applyFix(f) {
  const cid = edCid();
  if (f.kind === "pause") {
    const r = edFind(edBlock(f.block), f.quote) || edFind(edDoc(), f.quote);
    if (!r) throw new Error("That sentence isn't in the editor any more (it may have been edited).");
    edReplace(r, f.rewrite, cid); return cid;
  }
  if (f.kind === "show") {
    edInsertAfter(edBlock(f.block), [{ type: "p", text: `[Add ${f.need || "example"}: ${f.what}]` }], cid); return cid;
  }
  if (f.kind === "link") {
    const r = edFind(edBlock(f.block), f.anchor) || edFind(edDoc(), f.anchor);
    if (!r) throw new Error("The anchor text isn't in the editor any more (it may have been edited).");
    const a = document.createElement("a"); a.href = f.url; a.className = "ed-link"; a.dataset.c = cid; a.dataset.link = "1";
    a.appendChild(r.extractContents()); r.insertNode(a); return cid;
  }
  const focus = f.kind === "hard_section" ? edSectionIds(f.block) : (f.block ? [f.block] : []);
  const out = await edAskFix({ fix: f, outline: edSnapshot(focus), title: (S.review && S.review.title) || "", u: (S.review && S.review.u) || {} });
  let n = 0;
  (out.edits || []).forEach(e => {
    if (!e || !e.find || e.replace == null) return;
    const r = edFind(edBlock(e.block), e.find) || edFind(edDoc(), e.find);
    if (r && !r.collapsed) { edReplace(r, e.replace, cid); n++; }
  });
  const ins = out.insert || {};
  if ((ins.blocks || []).length) { edInsertAfter(edBlock(ins.after) || edBlock(focus[focus.length - 1]), ins.blocks.filter(b => b && b.text), cid); n++; }
  if (!n) throw new Error("Claude's fix didn't line up with the text in the editor. Try again.");
  return cid;
}

// ---- accept / reject
function edUnwrap(el) { const p = el.parentNode; while (el.firstChild) p.insertBefore(el.firstChild, el); el.remove(); }
function edResolveIn(root, cid, accept) {
  root.querySelectorAll(`[data-c="${cid}"]`).forEach(el => {
    if (el.tagName === "DEL") accept ? el.remove() : edUnwrap(el);
    else if (el.tagName === "INS") accept ? edUnwrap(el) : el.remove();
    else if (el.dataset.link) { if (accept) { el.removeAttribute("data-c"); el.removeAttribute("data-link"); el.classList.remove("ed-link"); if (!el.className) el.removeAttribute("class"); } else edUnwrap(el); }
    else if (el.classList.contains("ed-new")) { if (accept) { el.classList.remove("ed-new"); el.removeAttribute("data-c"); if (!el.className) el.removeAttribute("class"); } else el.remove(); }
  });
  root.querySelectorAll("ul:empty,ol:empty").forEach(x => x.remove());
}
function edResolve(cid, accept) { edResolveIn(edDoc(), cid, accept); }
function edResolveAll(accept) { edChanges().forEach(c => edResolve(c, accept)); }

const xmlEsc = (s) => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function edZip(files) {
  const enc = new TextEncoder(), chunks = [], central = []; let off = 0;
  Object.entries(files).forEach(([name, text]) => {
    const nm = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, 0, true); h.setUint16(12, 33, true);
    h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
    chunks.push(new Uint8Array(h.buffer), nm, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, 0, true); c.setUint16(14, 33, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), nm);
    off += 30 + nm.length + data.length;
  });
  const cdSize = central.reduce((a, x) => a + x.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, Object.keys(files).length, true); e.setUint16(10, Object.keys(files).length, true); e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
  const all = [...chunks, ...central, new Uint8Array(e.buffer)];
  const out = new Uint8Array(all.reduce((a, x) => a + x.length, 0)); let p = 0; all.forEach(x => { out.set(x, p); p += x.length; });
  return out;
}
const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
function edFileName(suffix) { return (($("ed-title").textContent || "draft").replace(/[^\w\s-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "draft") + suffix + ".docx"; }
function edCleanClone() { const c = edDoc().cloneNode(true); [...new Set([...c.querySelectorAll("[data-c]")].map(e => e.dataset.c))].forEach(id => edResolveIn(c, id, true)); return c; }
// HTML for pasting into Google Docs: crossed-out and new text keep their look as formatting
function edPasteHtml() {
  const c = edDoc().cloneNode(true);
  c.querySelectorAll("del").forEach(d => { const s = document.createElement("s"); s.style.color = "#b42318"; s.innerHTML = d.innerHTML; d.replaceWith(s); });
  c.querySelectorAll("ins").forEach(d => { const s = document.createElement("span"); s.style.color = "#137333"; s.style.backgroundColor = "#e6f4ea"; s.innerHTML = d.innerHTML; d.replaceWith(s); });
  c.querySelectorAll(".ed-link").forEach(a => { a.style.backgroundColor = "#e6f4ea"; });
  c.querySelectorAll("[data-b],[data-c],[data-link],[class]").forEach(el => { el.removeAttribute("data-b"); el.removeAttribute("data-c"); el.removeAttribute("data-link"); el.removeAttribute("class"); });
  return `<html><body>${c.innerHTML}</body></html>`;
}

// ---- editor UI
const ED_STYLE = { P: "p", H1: "h1", H2: "h2", H3: "h3", H4: "h4", H5: "h5" };
function edCurBlock() {
  const sel = window.getSelection(); if (!sel.rangeCount) return null;
  let n = sel.anchorNode; if (!n || !edDoc().contains(n)) return null;
  if (n.nodeType === 3) n = n.parentElement;
  return n.closest("h1,h2,h3,h4,h5,p,li,div") ;
}
function edSyncStyle() {
  const b = edCurBlock(), selEl = $("ed-style"), lvl = $("ed-lvl");
  if (!b || !edDoc().contains(b)) { lvl.hidden = true; return; }
  const sel = window.getSelection(); if (sel.rangeCount) ED.lastRange = sel.getRangeAt(0).cloneRange();
  selEl.value = ED_STYLE[b.tagName] || "p";
  if (/^H[1-5]$/.test(b.tagName)) {
    const body = edDoc().parentElement, br = body.getBoundingClientRect(), hr = b.getBoundingClientRect();
    lvl.textContent = b.tagName; lvl.hidden = false;
    lvl.style.top = (hr.top - br.top + Math.max(0, (hr.height > 40 ? 6 : (hr.height - 20) / 2))) + "px";
    lvl.style.left = (edDoc().getBoundingClientRect().left - br.left + 6) + "px";
  } else lvl.hidden = true;
}
function edCmd(cmd, val) { edDoc().focus(); document.execCommand(cmd, false, val); edDoc().dispatchEvent(new Event("input")); }
function edHidePop() { $("ed-pop").hidden = true; ED.pop = null; }
function bindEditor() {
  const doc = edDoc();
  let spyRaf = 0; window.addEventListener("scroll", () => { if (spyRaf) return; spyRaf = requestAnimationFrame(() => { spyRaf = 0; edSpy(); }); }, { passive: true });
  doc.addEventListener("input", () => { clearTimeout(UNDO.t); UNDO.t = setTimeout(edSnap, 400); clearTimeout(ED.saveT); ED.saveT = setTimeout(() => { edSave(); edRefresh(); }, 500); });
  doc.addEventListener("click", (e) => {
    const ch = e.target.closest("[data-c]");
    if (!ch || !doc.contains(ch)) { edHidePop(); return; }
    if (e.target.closest("a") && (e.metaKey || e.ctrlKey)) { window.open(e.target.closest("a").href, "_blank", "noopener"); return; }
    ED.pop = ch.dataset.c;
    const pop = $("ed-pop"); pop.hidden = false;
    const wrap = (pop.offsetParent || doc.parentElement).getBoundingClientRect(), r = ch.getBoundingClientRect();
    pop.style.top = (r.bottom - wrap.top + 6) + "px"; pop.style.left = Math.max(8, Math.min(r.left - wrap.left, wrap.width - 220)) + "px";
  });
  $("ed-pop").querySelectorAll("[data-act]").forEach(b => b.onmousedown = (e) => { e.preventDefault(); if (!ED.pop) return; edSnap(); edResolve(ED.pop, b.dataset.act === "accept"); edSnap(); edHidePop(); edSave(); edRefresh(); });
  document.querySelectorAll("#ed-toolbar [data-cmd]").forEach(b => b.onmousedown = (e) => { e.preventDefault(); const [c, v] = b.dataset.cmd.split(":"); edCmd(c, v ? "<" + v + ">" : undefined); });
  document.addEventListener("selectionchange", () => { if (!$("view-editor").hidden) edSyncStyle(); });
  $("ed-style").onchange = () => {
    const v = $("ed-style").value; doc.focus();
    if (ED.lastRange) { const s = window.getSelection(); s.removeAllRanges(); s.addRange(ED.lastRange); }
    edCmd("formatBlock", "<" + v + ">"); edSyncStyle(); edToc();
  };
  $("ed-link").onmousedown = (e) => {
    e.preventDefault(); const sel = window.getSelection();
    if (!sel.rangeCount || sel.isCollapsed || !doc.contains(sel.anchorNode)) { toast("Select the words to link first."); return; }
    ED.range = sel.getRangeAt(0).cloneRange(); $("ed-linkbar").hidden = false; $("ed-link-url").value = "https://"; $("ed-link-url").focus();
  };
  const addLink = () => {
    const u = $("ed-link-url").value.trim(); if (!/^https?:\/\/\S+\.\S+/.test(u)) { toast("Enter a full link starting with https://"); return; }
    $("ed-linkbar").hidden = true; doc.focus(); const sel = window.getSelection(); sel.removeAllRanges(); if (ED.range) sel.addRange(ED.range); edCmd("createLink", u);
  };
  $("ed-link-ok").onclick = addLink;
  $("ed-link-url").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addLink(); } if (e.key === "Escape") $("ed-linkbar").hidden = true; });
  $("ed-link-cancel").onclick = () => { $("ed-linkbar").hidden = true; };
  $("ed-accept-all").onclick = () => { edSnap(); edResolveAll(true); edSnap(); edSave(); edRefresh(); toast("All changes accepted."); };
  $("ed-reject-all").onclick = () => { edSnap(); edResolveAll(false); edSnap(); edSave(); edRefresh(); toast("All changes rejected."); };
  $("ed-docx").onclick = () => edDownload(edDocx(edDoc(), true), edFileName(""));
  $("ed-docx-clean").onclick = () => edDownload(edDocx(edCleanClone(), false), edFileName("-clean"));
  $("ed-gdoc").onclick = edGoogleDoc;
  $("ed-unlink").onmousedown = (e) => { e.preventDefault(); $("ed-linkbar").hidden = true; if (ED.range) ED.lastRange = ED.range; edExec("unlink"); };
  bindFormatting();
}

// ---- Google Docs-style formatting (toolbar + Format menu)
const ED_ICON = {
  undo: '<path d="M9 7H5V3M5.5 7.5A8 8 0 1 1 4 13"/>',
  redo: '<path d="M15 7h4V3M18.5 7.5A8 8 0 1 0 20 13"/>',
  color: '<path d="M7 16 12 4l5 12M8.6 12h6.8"/>',
  mark: '<path d="m14 4 6 6-8.5 8.5H7.5v-4L14 4ZM6 21h8"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>',
  left: '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>', center: '<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>',
  right: '<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>', justify: '<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>',
  spacing: '<path d="M11 6h9M11 12h9M11 18h9M5 4v16M3 6l2-2 2 2M3 18l2 2 2-2"/>',
  check: '<path d="m4 6 1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17M11 6h9M11 12h9M11 18h9"/>',
  bullets: '<circle cx="5" cy="6" r="1.3"/><circle cx="5" cy="12" r="1.3"/><circle cx="5" cy="18" r="1.3"/><path d="M10 6h10M10 12h10M10 18h10"/>',
  numbers: '<path d="M4 5h1.5v4M4 9h3M4 13.5c0-1 2.8-1 2.8.4 0 .9-2.8 2.1-2.8 2.1h3M10 6h10M10 12h10M10 18h10"/>',
  outdent: '<path d="M4 6h16M11 10h9M11 14h9M4 18h16M8 9.5 5 12l3 2.5"/>',
  indent: '<path d="M4 6h16M11 10h9M11 14h9M4 18h16M5 9.5 8 12l-3 2.5"/>',
  clear: '<path d="M6 5h12M12 5l-3 14M4 4l16 16"/>',
};
const edIcon = (k) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ED_ICON[k]}</svg>`;
const ED_COLORS = ["#000000", "#434343", "#666666", "#999999", "#b7b7b7", "#ffffff", "#980000", "#ff0000", "#ff9900", "#ffff00", "#00ff00", "#00ffff", "#4a86e8", "#0000ff", "#9900ff", "#ff00ff", "#e6b8af", "#f4cccc", "#fce5cd", "#fff2cc", "#d9ead3", "#d0e0e3", "#c9daf8", "#cfe2f3", "#d9d2e9", "#ead1dc", "#cc4125", "#e06666", "#f6b26b", "#ffd966", "#93c47d", "#76a5af", "#6d9eeb", "#6fa8dc", "#8e7cc3", "#c27ba0", "#a61c00", "#cc0000", "#e69138", "#f1c232", "#6aa84f", "#45818e", "#3c78d8", "#3d85c6", "#674ea7", "#a64d79"];
function edRestore() { const d = edDoc(); d.focus(); if (ED.lastRange) { const s = window.getSelection(); s.removeAllRanges(); s.addRange(ED.lastRange); } }
function edKeepRange() { const s = window.getSelection(); if (s.rangeCount && edDoc().contains(s.anchorNode)) ED.lastRange = s.getRangeAt(0).cloneRange(); }
function edExec(cmd, val, css) { edSnap(); edRestore(); document.execCommand("styleWithCSS", false, !!css); document.execCommand(cmd, false, val); document.execCommand("styleWithCSS", false, false); edKeepRange(); edDoc().dispatchEvent(new Event("input")); edSyncStyle(); }
function edSelBlocks() {
  const s = window.getSelection(); if (!s.rangeCount) return [];
  const r = s.getRangeAt(0), doc = edDoc();
  const all = [...doc.querySelectorAll("p,h1,h2,h3,h4,h5,li,blockquote,div,td,th")].filter(el => el !== doc && ![...el.children].some(k => /^(P|H\d|LI|DIV|BLOCKQUOTE|UL|OL|TABLE)$/.test(k.tagName)));
  const hit = all.filter(el => r.intersectsNode(el));
  if (hit.length) return hit;
  let n = r.startContainer; if (n.nodeType === 3) n = n.parentElement; const b = n && n.closest("p,h1,h2,h3,h4,h5,li,blockquote,td,th"); return b && doc.contains(b) ? [b] : [];
}
function edSetSize(pt) {
  pt = Math.max(6, Math.min(96, Math.round(Number(pt) || 12)));
  edRestore();
  const s = window.getSelection();
  if (!s.rangeCount || s.isCollapsed) { toast("Select the text to resize first."); $("ed-size").value = pt; return; }
  document.execCommand("styleWithCSS", false, false); document.execCommand("fontSize", false, "7");
  edDoc().querySelectorAll('font[size="7"]').forEach(f => { const sp = document.createElement("span"); sp.style.fontSize = pt + "pt"; while (f.firstChild) sp.appendChild(f.firstChild); f.replaceWith(sp); });
  edKeepRange(); $("ed-size").value = pt; edDoc().dispatchEvent(new Event("input"));
}
function edLineSpacing(v) { edRestore(); edSelBlocks().forEach(b => { b.style.lineHeight = v; }); edDoc().dispatchEvent(new Event("input")); }
function edCase(kind) {
  edRestore(); const s = window.getSelection(); if (!s.rangeCount || s.isCollapsed) { toast("Select the text first."); return; }
  const t = s.toString();
  const out = kind === "upper" ? t.toUpperCase() : kind === "lower" ? t.toLowerCase() : t.toLowerCase().replace(/(^|[\s(“"'‘-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  document.execCommand("insertText", false, out); edDoc().dispatchEvent(new Event("input"));
}
function edChecklist() {
  edRestore();
  const inCheck = edSelBlocks().some(b => b.closest("ul.ed-check"));
  if (inCheck) { document.execCommand("insertUnorderedList"); }
  else {
    const inList = edSelBlocks().find(b => b.closest("ul,ol"));
    if (!inList || inList.closest("ol")) document.execCommand("insertUnorderedList");
    edSelBlocks().forEach(b => { const ul = b.closest("ul"); if (ul && edDoc().contains(ul)) ul.classList.add("ed-check"); });
  }
  edKeepRange(); edDoc().dispatchEvent(new Event("input"));
}
function edList(ordered) {
  edRestore();
  edSelBlocks().forEach(b => { const ul = b.closest("ul.ed-check"); if (ul && !ordered) ul.classList.remove("ed-check"); });
  document.execCommand(ordered ? "insertOrderedList" : "insertUnorderedList");
  edKeepRange(); edDoc().dispatchEvent(new Event("input"));
}
function edClear() {
  edRestore(); document.execCommand("removeFormat");
  edSelBlocks().forEach(b => { b.removeAttribute("style"); b.querySelectorAll("[style]").forEach(x => { if (!x.closest("del,ins")) x.removeAttribute("style"); }); });
  edKeepRange(); edDoc().dispatchEvent(new Event("input"));
}
function edInsertTable(rows, cols) {
  rows = Math.max(1, Math.min(20, rows | 0)); cols = Math.max(1, Math.min(8, cols | 0));
  const tr = "<tr>" + "<td><br></td>".repeat(cols) + "</tr>";
  edExec("insertHTML", `<table class="ed-table"><tbody>${tr.repeat(rows)}</tbody></table><p><br></p>`);
}
function edCloseMenus(except) { document.querySelectorAll(".ed-drop").forEach(m => { if (m !== except) m.hidden = true; }); }
function edToggleMenu(id, btn) {
  const m = $(id); const open = m.hidden; edCloseMenus(); if (!open) return;
  const tb = $("ed-toolbar").getBoundingClientRect(), r = btn.getBoundingClientRect();
  m.hidden = false; m.style.top = (r.bottom - tb.top + 4) + "px"; m.style.left = Math.max(4, Math.min(r.left - tb.left, tb.width - m.offsetWidth - 4)) + "px";
}
function edSyncFormat() {
  const s = window.getSelection(); if (!s.rangeCount || !edDoc().contains(s.anchorNode)) return;
  let n = s.anchorNode; if (n.nodeType === 3) n = n.parentElement;
  const px = parseFloat(getComputedStyle(n).fontSize) || 16; if (document.activeElement !== $("ed-size")) $("ed-size").value = Math.round(px * 0.75);
  const on = (c) => { try { return document.queryCommandState(c); } catch (e) { return false; } };
  [["bold", "ed-b"], ["italic", "ed-i"], ["underline", "ed-u"]].forEach(([c, id]) => $(id).classList.toggle("on", on(c)));
  const blk = n.closest("p,h1,h2,h3,h4,h5,li,td,th,div"); const al = blk ? getComputedStyle(blk).textAlign : "left";
  $("ed-align").innerHTML = edIcon(al === "center" ? "center" : al === "right" || al === "end" ? "right" : al === "justify" ? "justify" : "left") + '<span class="caret">▾</span>';
  const c = getComputedStyle(n).color; $("ed-color-bar").style.background = c;
}
function bindFormatting() {
  const doc = edDoc();
  // palettes
  const pal = (kind) => `<div class="ed-pal">${ED_COLORS.map(c => `<button type="button" data-${kind}="${c}" style="background:${c}" title="${c}"></button>`).join("")}</div>`;
  $("ed-color-menu").innerHTML = '<div class="ed-drop-h">Text colour</div>' + pal("fg");
  $("ed-mark-menu").innerHTML = '<div class="ed-drop-h">Highlight colour</div><button type="button" class="ed-mi" data-bg="transparent">✕ None</button>' + pal("bg");
  document.querySelectorAll("#ed-toolbar [data-fg]").forEach(b => b.onmousedown = (e) => { e.preventDefault(); edExec("foreColor", b.dataset.fg, true); edCloseMenus(); });
  document.querySelectorAll("#ed-toolbar [data-bg]").forEach(b => b.onmousedown = (e) => { e.preventDefault(); edExec("hiliteColor", b.dataset.bg, true); edCloseMenus(); });
  // dropdown openers
  [["ed-color", "ed-color-menu"], ["ed-mark", "ed-mark-menu"], ["ed-align", "ed-align-menu"], ["ed-spacing", "ed-spacing-menu"], ["ed-fmt-btn", "ed-fmt-menu"]].forEach(([b, m]) => {
    $(b).onmousedown = (e) => { e.preventDefault(); edKeepRange(); edToggleMenu(m, $(b)); };
  });
  // generic actions: data-act on any toolbar/menu button
  const ACT = {
    bold: () => edExec("bold"), italic: () => edExec("italic"), underline: () => edExec("underline"),
    strike: () => edExec("strikeThrough"), sup: () => edExec("superscript"), sub: () => edExec("subscript"),
    left: () => edExec("justifyLeft"), center: () => edExec("justifyCenter"), right: () => edExec("justifyRight"), justify: () => edExec("justifyFull"),
    indent: () => edExec("indent"), outdent: () => edExec("outdent"),
    bullets: () => edList(false), numbers: () => edList(true), check: () => edChecklist(),
    clear: () => edClear(), undo: () => edUndo(), redo: () => edRedo(),
    "ls-1": () => edLineSpacing("1"), "ls-115": () => edLineSpacing("1.15"), "ls-15": () => edLineSpacing("1.5"), "ls-2": () => edLineSpacing("2"),
    upper: () => edCase("upper"), lower: () => edCase("lower"), title: () => edCase("title"),
    "size-up": () => edSetSize(Number($("ed-size").value) + 1), "size-dn": () => edSetSize(Number($("ed-size").value) - 1),
    hr: () => edExec("insertHorizontalRule"),
    img: () => edExec("insertHTML", '<p class="ed-img">[Image: describe the image and its alt text]</p>'),
    table: () => { const r = Number($("ed-tbl-r").value), c = Number($("ed-tbl-c").value); edInsertTable(r, c); },
    "p-p": () => edExec("formatBlock", "<p>"), "p-h1": () => edExec("formatBlock", "<h1>"), "p-h2": () => edExec("formatBlock", "<h2>"), "p-h3": () => edExec("formatBlock", "<h3>"), "p-h4": () => edExec("formatBlock", "<h4>"), "p-h5": () => edExec("formatBlock", "<h5>"),
    link: () => $("ed-link").dispatchEvent(new MouseEvent("mousedown", { bubbles: true })),
  };
  document.querySelectorAll("#ed-toolbar [data-act]").forEach(b => b.onmousedown = (e) => {
    if (e.target.closest("input")) return;
    e.preventDefault(); const f = ACT[b.dataset.act]; if (!f) return;
    if (!b.closest(".ed-sub") || b.dataset.act !== "table") edCloseMenus();
    f(); edToc();
  });
  $("ed-tbl-go").onmousedown = (e) => { e.preventDefault(); edCloseMenus(); ACT.table(); };
  // font size box
  $("ed-size").addEventListener("mousedown", edKeepRange);
  $("ed-size").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); edSetSize($("ed-size").value); } });
  $("ed-size").addEventListener("change", () => edSetSize($("ed-size").value));
  // checklist ticks
  doc.addEventListener("mouseup", edKeepRange); doc.addEventListener("keyup", edKeepRange);
  doc.addEventListener("mousedown", (e) => {
    const li = e.target.closest("ul.ed-check > li"); if (!li) return;
    if (e.clientX < li.getBoundingClientRect().left + 2) { e.preventDefault(); li.dataset.checked = li.dataset.checked === "1" ? "0" : "1"; doc.dispatchEvent(new Event("input")); }
  });
  // shortcuts (as in Google Docs)
  doc.addEventListener("beforeinput", (e) => { if (e.inputType === "historyUndo") { e.preventDefault(); edUndo(); } else if (e.inputType === "historyRedo") { e.preventDefault(); edRedo(); } });
  doc.addEventListener("keydown", (e) => {
    const mod = e.metaKey || e.ctrlKey; if (!mod) return;
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) { e.preventDefault(); edUndo(); return; }
    if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); edRedo(); return; }
    if (k === "\\") { e.preventDefault(); edClear(); }
    else if (e.shiftKey && (e.code === "Digit7")) { e.preventDefault(); edList(true); }
    else if (e.shiftKey && (e.code === "Digit8")) { e.preventDefault(); edList(false); }
    else if (e.shiftKey && (e.code === "Digit9")) { e.preventDefault(); edChecklist(); }
    else if (e.altKey && /^Digit[0-5]$/.test(e.code)) { e.preventDefault(); const n = e.code.slice(-1); edExec("formatBlock", n === "0" ? "<p>" : "<h" + n + ">"); edToc(); }
    else if (k === "k") { e.preventDefault(); ACT.link(); }
    else if (e.shiftKey && k === "x") { e.preventDefault(); edExec("strikeThrough"); }
    else if (k === "." && !e.shiftKey) { e.preventDefault(); edExec("superscript"); }
    else if (k === ",") { e.preventDefault(); edExec("subscript"); }
    else if (e.shiftKey && (k === ">" || k === ".")) { e.preventDefault(); ACT["size-up"](); }
    else if (e.shiftKey && (k === "<" || k === ",")) { e.preventDefault(); ACT["size-dn"](); }
  });
  document.addEventListener("mousedown", (e) => { if (!e.target.closest(".ed-drop") && !e.target.closest("#ed-toolbar")) edCloseMenus(); });
  document.addEventListener("selectionchange", () => { if (!$("view-editor").hidden) { edKeepRange(); edSyncFormat(); } });
}

// ---- export: .docx built from the editor, keeping formatting (fixes as tracked changes, or clean)
const edHex = (c) => { if (!c) return ""; c = String(c).trim(); if (/^#?[0-9a-f]{6}$/i.test(c)) return c.replace("#", "").toUpperCase(); if (/^#[0-9a-f]{3}$/i.test(c)) return c.slice(1).split("").map(x => x + x).join("").toUpperCase(); const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/); if (!m || m[4] === "0") return ""; return [m[1], m[2], m[3]].map(x => Number(x).toString(16).padStart(2, "0")).join("").toUpperCase(); };
const edPt = (v) => { const m = String(v || "").match(/([\d.]+)(pt|px)/); return m ? (m[2] === "px" ? Number(m[1]) * 0.75 : Number(m[1])) : 0; };
function edItems(root) {
  const BLOCK = /^(P|H1|H2|H3|H4|H5|H6|LI|DIV|BLOCKQUOTE|UL|OL|TABLE|TBODY|THEAD|TR|TD|TH|SECTION|HR)$/;
  const inline = (node, st, segs) => {
    node.childNodes.forEach(c => {
      if (c.nodeType === 3) { if (c.nodeValue) segs.push({ ...st, t: c.nodeValue.replace(/\s+/g, " ") }); return; }
      if (c.nodeType !== 1 || BLOCK.test(c.tagName)) return;
      const tag = c.tagName, s2 = { ...st }, cs = c.style || {};
      if (tag === "BR") { segs.push({ ...st, br: true }); return; }
      if (tag === "STRONG" || tag === "B" || /^(bold|[6-9]00)$/.test(cs.fontWeight || "")) s2.b = true;
      if (tag === "EM" || tag === "I" || cs.fontStyle === "italic") s2.i = true;
      if (tag === "U" || /underline/.test(cs.textDecoration || cs.textDecorationLine || "")) s2.u = true;
      if (tag === "S" || tag === "STRIKE" || /line-through/.test(cs.textDecoration || cs.textDecorationLine || "")) s2.s = true;
      if (tag === "SUP" || cs.verticalAlign === "super") s2.va = "superscript";
      if (tag === "SUB" || cs.verticalAlign === "sub") s2.va = "subscript";
      if (tag === "FONT" && c.getAttribute("color")) s2.color = edHex(c.getAttribute("color"));
      if (cs.color) s2.color = edHex(cs.color) || s2.color;
      if (cs.backgroundColor) { const h = edHex(cs.backgroundColor); if (h) s2.bg = h; }
      if (cs.fontSize) { const p = edPt(cs.fontSize); if (p) s2.pt = p; }
      if (tag === "A" && /^https?:/i.test(c.getAttribute("href") || "")) s2.href = c.getAttribute("href");
      if (tag === "DEL") s2.chg = "del";
      if (tag === "INS") s2.chg = "ins";
      inline(c, s2, segs);
    });
    return segs;
  };
  const para = (el, ctx, out) => {
    const segs = inline(el, { i: el.classList && el.classList.contains("ed-img") }, []);
    if (!segs.some(s => (s.t && s.t.trim()) || s.br) && !ctx.cell) return;
    const st = el.style || {};
    out.push({ type: "p", style: /^H[1-5]$/.test(el.tagName) ? "Heading" + el.tagName[1] : "", list: ctx.list, align: st.textAlign || ctx.align || "", line: st.lineHeight || ctx.line || "", ind: ctx.ind || 0, segs });
  };
  const walk = (el, ctx, out) => {
    [...el.childNodes].forEach(c => {
      if (c.nodeType === 3) { if (c.nodeValue.trim()) out.push({ type: "p", segs: [{ t: c.nodeValue.replace(/\s+/g, " ") }], ind: ctx.ind || 0 }); return; }
      if (c.nodeType !== 1) return;
      const tag = c.tagName;
      if (tag === "HR") { out.push({ type: "hr" }); return; }
      if (tag === "TABLE") {
        out.push({ type: "table", rows: [...c.querySelectorAll("tr")].map(tr => [...tr.children].filter(td => /^T[DH]$/.test(td.tagName)).map(td => { const cell = []; if ([...td.children].some(k => BLOCK.test(k.tagName))) walk(td, { cell: true }, cell); else para(td, { cell: true }, cell); return cell; })) });
        return;
      }
      if (tag === "UL" || tag === "OL") {
        const kind = tag === "OL" ? "ol" : c.classList.contains("ed-check") ? "check" : "ul";
        const lvl = ctx.list ? Math.min(ctx.list.lvl + 1, 4) : 0;
        const listId = kind === "ol" ? (ctx.list && ctx.list.kind === "ol" ? ctx.list.id : (edItems.ol = (edItems.ol || 0) + 1)) : 0;
        [...c.children].forEach(li => {
          if (/^(UL|OL)$/.test(li.tagName)) { walk({ childNodes: [li] }, { ...ctx, list: { kind, lvl, id: listId } }, out); return; }
          if (li.tagName !== "LI") { walk(li, ctx, out); return; }
          const lctx = { ...ctx, list: { kind, lvl, id: listId, checked: li.dataset.checked === "1" } };
          const head = li.cloneNode(true); head.querySelectorAll("ul,ol").forEach(x => x.remove());
          if ([...head.children].some(k => BLOCK.test(k.tagName))) walk(head, lctx, out); else para(head, lctx, out);
          [...li.children].filter(k => /^(UL|OL)$/.test(k.tagName)).forEach(sub => walk({ childNodes: [sub] }, lctx, out));
        });
        return;
      }
      const ml = parseFloat((c.style && (c.style.marginLeft || c.style.paddingLeft)) || "0") || 0;
      const nctx = { ...ctx, ind: (ctx.ind || 0) + (tag === "BLOCKQUOTE" ? 1 : 0) + Math.round(ml / 40), align: (c.style && c.style.textAlign) || ctx.align, line: (c.style && c.style.lineHeight) || ctx.line };
      if ([...c.children].some(k => BLOCK.test(k.tagName))) walk(c, nctx, out); else para(c, nctx, out);
    });
  };
  edItems.ol = 0;
  const out = []; walk(root, {}, out); return out;
}
function edDocx(root, track) {
  const items = edItems(root), rels = [], date = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  let id = 1; const AUTH = "On-page grader"; let maxOl = 0;
  const runs = (segs) => segs.map(sg => {
    if (!track && sg.chg === "del") return "";
    const rpr = (sg.href ? '<w:rStyle w:val="Hyperlink"/>' : "") + (sg.b ? "<w:b/>" : "") + (sg.i ? "<w:i/>" : "") + (sg.s ? "<w:strike/>" : "") + (sg.color && !sg.href ? `<w:color w:val="${sg.color}"/>` : "") + (sg.pt ? `<w:sz w:val="${Math.round(sg.pt * 2)}"/><w:szCs w:val="${Math.round(sg.pt * 2)}"/>` : "") + (sg.u ? '<w:u w:val="single"/>' : "") + (sg.bg ? `<w:shd w:val="clear" w:color="auto" w:fill="${sg.bg}"/>` : "") + (sg.va ? `<w:vertAlign w:val="${sg.va}"/>` : "");
    const tt = track && sg.chg === "del" ? "delText" : "t";
    const content = sg.br ? "<w:br/>" : `<w:${tt} xml:space="preserve">${xmlEsc(sg.t)}</w:${tt}>`;
    let x = `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ""}${content}</w:r>`;
    if (track && sg.chg) x = `<w:${sg.chg} w:id="${id++}" w:author="${AUTH}" w:date="${date}">${x}</w:${sg.chg}>`;
    if (sg.href) { rels.push(sg.href); x = `<w:hyperlink r:id="rIdL${rels.length}" w:history="1">${x}</w:hyperlink>`; }
    return x;
  }).join("");
  const JC = { center: "center", right: "right", end: "right", justify: "both", left: "left", start: "left" };
  const paraXml = (p) => {
    if (p.type === "hr") return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="AAAAAA"/></w:pBdr></w:pPr></w:p>';
    if (p.type === "table") {
      const n = Math.max(1, ...p.rows.map(r => r.length)), w = Math.floor(9360 / n);
      const B = ["top", "left", "bottom", "right", "insideH", "insideV"].map(s => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`).join("");
      return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${B}</w:tblBorders></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${w}"/>`.repeat(n)}</w:tblGrid>${p.rows.map(r => `<w:tr>${r.map(cell => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr>${cell.map(paraXml).join("") || "<w:p/>"}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
    }
    const L = p.list;
    let num = "";
    if (L && L.kind === "ul") num = `<w:numPr><w:ilvl w:val="${L.lvl}"/><w:numId w:val="1"/></w:numPr>`;
    if (L && L.kind === "ol") { maxOl = Math.max(maxOl, L.id); num = `<w:numPr><w:ilvl w:val="${L.lvl}"/><w:numId w:val="${1 + L.id}"/></w:numPr>`; }
    const lh = parseFloat(p.line); const spacing = lh && lh < 5 ? `<w:spacing w:line="${Math.round(240 * lh)}" w:lineRule="auto"/>` : "";
    const indLvl = (p.ind || 0) + (L && L.kind === "check" ? L.lvl + 1 : 0);
    const ind = indLvl && !(L && L.kind !== "check") ? `<w:ind w:left="${720 * indLvl}"/>` : "";
    const jc = JC[p.align] && p.align !== "left" && p.align !== "start" ? `<w:jc w:val="${JC[p.align]}"/>` : "";
    const ppr = (p.style ? `<w:pStyle w:val="${p.style}"/>` : "") + num + spacing + ind + jc;
    const segs = L && L.kind === "check" ? [{ t: L.checked ? "☑ " : "☐ " }, ...p.segs] : p.segs;
    return `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ""}${runs(segs)}</w:p>`;
  };
  const body = items.map(paraXml).join("");
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const lvls = (fmt) => [0, 1, 2, 3, 4].map(l => `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="${fmt === "bullet" ? "bullet" : ["decimal", "lowerLetter", "lowerRoman", "decimal", "lowerLetter"][l]}"/><w:lvlText w:val="${fmt === "bullet" ? ["•", "◦", "▪", "•", "◦"][l] : "%" + (l + 1) + "."}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (l + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join("");
  const nums = '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>' + Array.from({ length: maxOl }, (_, i) => `<w:num w:numId="${2 + i}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`).join("");
  const files = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/_rels/document.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdN" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${rels.map((h, i) => `<Relationship Id="rIdL${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xmlEsc(h)}" TargetMode="External"/>`).join("")}</Relationships>`,
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    "word/styles.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${[1, 2, 3, 4, 5].map(n => `<w:style w:type="paragraph" w:styleId="Heading${n}"><w:name w:val="heading ${n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="${[0, 360, 280, 240, 200, 180][n]}" w:after="120"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${[0, 40, 32, 28, 24, 22][n]}"/></w:rPr></w:style>`).join("")}<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="1155CC"/><w:u w:val="single"/></w:rPr></w:style></w:styles>`,
    "word/numbering.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${lvls("bullet")}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${lvls("decimal")}</w:abstractNum>${nums}</w:numbering>`,
  };
  return edZip(files);
}

// ---- hide / show the section menu on the left
const SIDE_KEY = "og:side-hidden";
function sideApply() {
  const main = document.querySelector("main"); let hidden = false;
  try { hidden = localStorage.getItem(SIDE_KEY) === "1"; } catch (e) {}
  main.classList.toggle("side-off", hidden);
  $("side-open").hidden = !(main.classList.contains("has-side") && hidden);
}
function sideSet(hidden) { try { localStorage.setItem(SIDE_KEY, hidden ? "1" : "0"); } catch (e) {} sideApply(); }

// ---- platform: Vercel app
async function edAskFix(ctx) { return await task("fix", ctx); }
function edDownload(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: DOCX_TYPE }));
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
async function edGoogleDoc() {
  const html = edPasteHtml(), plain = edDoc().innerText;
  let copied = false;
  try { await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([plain], { type: "text/plain" }) })]); copied = true; } catch (e) {}
  window.open("https://docs.new", "_blank", "noopener");
  toast(copied ? "Copied. In the new Google Doc, press Ctrl+V (Cmd+V on a Mac) to paste." : "Couldn't copy automatically: select all in the editor, copy, then paste into the new Google Doc.");
}

// ================= init =================
function init() {
  $("factor-cards").innerHTML = GROUPS.map(g => `<div class="card"><h4>${esc(g.title)}</h4><p class="muted">${esc(g.q)}</p><ul>${Object.entries(g.factors).map(([f, l]) => `<li><b>${esc(l)}</b>: ${esc(FACTOR_HELP[f])}</li>`).join("")}</ul></div>`).join("");
  document.querySelectorAll("[data-in]").forEach(b => b.onclick = () => setInput(b.dataset.in));
  $("url-btn").onclick = loadLiveUrl;
  $("live-url").addEventListener("keydown", e => { if (e.key === "Enter") loadLiveUrl(); });
  $("paste-btn").onclick = () => { const t = $("paste").value; if (!t.trim()) { toast("Paste some text first."); return; } showDraft(buildDraft(parsePaste(t), "pasted text", { imagesKnown: /!\[|\[(image|img|graphic|screenshot)/i.test(t) })); toast("Text loaded."); };
  $("file").onchange = (e) => loadFile(e.target.files[0]);
  const drop = $("drop");
  ["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", e => loadFile(e.dataTransfer.files[0]));
  $("d-start").onchange = () => { if (!S.draft) return; const keep = [$("d-refresh").checked, $("d-published").value]; S.draft.start = Number($("d-start").value); zoneDraft(S.draft); showDraft(S.draft); $("d-refresh").checked = keep[0]; $("d-published").value = keep[1]; };
  $("d-published").onchange = () => { if (isOld($("d-published").value)) $("d-refresh").checked = true; };
  $("run-btn").onclick = runReview;
  bindEditor();
  $("side-open").onclick = () => sideSet(false);
  { const hd = document.querySelector("header.top"); const setTop = () => { if (hd) document.documentElement.style.setProperty("--ed-top", hd.offsetHeight + "px"); }; setTop(); window.addEventListener("resize", setTop); }
  ["d-url", "d-refresh"].forEach(id => $(id).addEventListener("change", () => renderCost()));
  bindSettings(); renderSettings();
  showTab(location.hash.slice(1) || (settingsReady() ? "content" : "settings"));
  renderHistory();
  const h = readHistory(); if (h.length) { S.review = h[0]; edEnsure(h[0]); renderFeedback(h[0]); }
  if (location.hash === "#editor") edShow();
  refreshSite();
  api("guidance").then(g => { if (g && g.fetchedAt) $("g-status").textContent = `Google guidance last re-read ${String(g.fetchedAt).slice(0, 10)}${g.changedAt ? `; last changed ${String(g.changedAt).slice(0, 10)}` : ""}.`; }).catch(() => {});
}
init();
})();
