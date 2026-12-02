/* Prompt builders. Every builder takes plain data sent by the browser (ctx) and returns a prompt string.
   Ported from the Claude artifact version, generalised from Moz to any site. */
/* eslint-disable @typescript-eslint/no-explicit-any */

const today = () => new Date().toISOString().slice(0, 10);
const fmt = (n: any) => (n == null || n === "" ? "?" : Number(n).toLocaleString("en-US"));
const domainOf = (u: string) => { try { return new URL(/^https?:/.test(u) ? u : "https://" + u).hostname.replace(/^www\./, ""); } catch { return u; } };
const isMoz = (ctx: any) => /(^|\.)moz\.com$/.test(String(ctx.site || ""));

function ownData(ctx: any) {
  return isMoz(ctx)
    ? "Moz's own data (Moz API / Moz Pro across many keywords or domains, Moz AI Visibility, STAT or Moz Local where relevant), Moz tool screenshots, Moz customers, Moz's subject-matter experts"
    : `${ctx.brand}'s own data, product, tools, customers, tests and subject-matter experts`;
}

export function voice(ctx: any) {
  const g = ctx.guidance ? `\nCURRENT GOOGLE GUIDANCE (fetched ${ctx.guidance.fetchedAt}, use it as the source of truth where it applies):\n${ctx.guidance.text}\n` : "";
  return `You are a senior editor for ${ctx.brand} (${ctx.site}), giving feedback to a writer on their content. Be specific, kind and direct, like a great editor's margin notes. Today is ${today()}.
Principles (from Google's "Optimizing for generative AI" and helpful-content guidance, plus research on what AI search cites):
- Reward people-first, non-commodity content: original insight, first-hand experience, ${ownData(ctx)}, real examples. Penalise rewording what already ranks.
- Do NOT recommend: keyword density or placement counts, word-count targets, llms.txt, special AI schema, chopping content into tiny chunks, or rewriting phrasing to match AI prompts. Google says none of these are needed.
- Every opportunity must quote the exact passage it is about (copied character for character from the draft, max ~25 words) and give a concrete fix the writer can apply, not a generic tip. Use the block id like B12 when the quote comes from a numbered block.
- "working" items are genuine strengths worth keeping, each with a quote where possible. Don't pad: 0–4 per factor.
- Priority: "high" = materially changes whether the piece helps readers or gets cited; "medium" = clear improvement; "low" = polish.
- Never invent URLs, statistics, studies or quotes.${g}`;
}

export function serpBrief(serp: any) {
  if (!serp) return "SERP: unavailable.";
  const intent = serp.intent && serp.intent.all_intents ? serp.intent.all_intents.map((i: any) => `${i.label} ${Math.round(i.score * 100)}%`).join(", ") : "unknown";
  return `Moz US SERP for "${serp.query}" (collected ${String(serp.collected || "").slice(0, 10)}), volume ${serp.volume ?? "?"}/mo, search intent: ${intent}.
SERP features: ${(serp.features || []).join(", ") || "none"}.
People Also Ask: ${(serp.paa || []).join(" | ") || "none"}.
Top organic results (position. title — domain (DA) — snippet):
${(serp.organic || []).map((o: any) => `${o.pos}. ${o.title} — ${domainOf(o.url)} (DA ${o.da ?? "?"}) — ${o.snippet}`).join("\n")}`;
}

function competitorBrief(comps: any[]) {
  if (!comps || !comps.length) return "Full text of ranking pages: unavailable (judge from snippets).";
  return "FULL TEXT OF THE TOP-RANKING PAGES (extracted; headings marked ##):\n" + comps.map((c: any) => `--- #${c.pos} ${c.title} (${domainOf(c.url)}${c.published ? ", published " + c.published : ""}) ---\n${c.text}`).join("\n\n");
}

export function understandPrompt(ctx: any) {
  return `Read this content outline and opening, and describe what it is about for search research.
TITLE AND OUTLINE:
${ctx.outline}
OPENING:
${String(ctx.intro || "").slice(0, 4000)}

Reply with only JSON:
{"topic": "the topic in 3-8 words",
 "main_query": "the single search query (2-6 words, lowercase, natural search phrasing) a reader would type to find this piece",
 "fanout": ["4 distinct follow-up searches (lowercase, natural phrasing) a searcher or an AI system would run to fully answer the main query"],
 "content_type": "one of: how-to, definition/explainer, comparison, list, opinion/thought leadership, case study, research/data, news, tool or product page, other",
 "audience": "who it is for, max 12 words",
 "angle": "one sentence: what the piece claims to add",
 "summary": "one sentence on what the article covers and who it helps",
 "core_phrases": ["4-10 phrases (1-5 words, lowercase) naming the MAIN topic the way other writers would mention it in passing: variants, synonyms, singular forms, abbreviations. Avoid broad terms like seo, content, google, ai, search"],
 "related_phrases": ["up to 8 narrower sub-topics this piece explains in depth, where it would be the best page to link to"]}`;
}

const SUMMARY = (ids: string[]) => `"summary":{${ids.map(i => `"${i}":{"status":"strong|mixed|needs work","headline":"max 16 words: the overall verdict for this section, plain language"}`).join(",")}},`;

function valueContext(ctx: any) {
  return `CONTEXT
Topic: ${ctx.u.topic} · Content type: ${ctx.u.content_type} · Audience: ${ctx.u.audience}
${serpBrief(ctx.serp)}

${competitorBrief(ctx.competitors)}

Existing ${ctx.brand} pages on similar topics: ${(ctx.siteMatches || []).map((m: any) => `${m.u} — ${m.t}`).join(" | ") || "none found"}

DRAFT (block ids in brackets; links shown as markdown):
${ctx.draftText}`;
}

export function valuePrompt(ctx: any) {
  return `${voice(ctx)}

TASK: Review UNIQUE VALUE ("value" section).
Factors to cover (use these exact ids):
- info_gain: Compare the draft with the FULL TEXT of the top-ranking pages below. Name concretely what every ranking page covers that the draft repeats (commodity), what the ranking pages cover that the draft misses, and what only the draft offers. Also check it doesn't simply restate existing ${ctx.brand} pages listed.
- experience: first-hand experience, ${ownData(ctx)}, tests, screenshots of real work. Point to generic passages that could become "here's what we saw when…".
- asset: would a net-new asset make this one of a kind (interactive tool, template, checklist, calculator, dataset, video walkthrough, Claude skill, downloadable)? Only suggest assets that fit the topic and audience. Example of the bar: Moz's keyword cannibalization article shipped with a working cannibalization checker built on the Moz API.

${valueContext(ctx)}

Reply with only JSON (no prose before or after). Keep each text field short (1-3 sentences):
{${SUMMARY(["value"])}
 "working":[{"factor":"info_gain|experience|asset","point":"what is working and why it matters","quote":"exact short quote or empty","block":"B12 or empty"}],
 "opportunities":[{"factor":"info_gain|experience|asset","priority":"high|medium|low","block":"B12 or empty","quote":"exact short quote","issue":"what's wrong, 1-2 sentences","suggestion":"the concrete fix, 1-3 sentences"}],
 "unique_points":["things this draft offers that the ranking pages don't (max 6, short)"],
 "commodity_points":["things this draft says that the ranking pages already say (max 6, short)"],
 "missing_points":["important things most ranking pages cover that the draft doesn't (max 6, short)"],
 "assets":[{"type":"tool|template|checklist|calculator|dataset|video|skill|download|interactive","title":"working title","what":"what it does for the reader, 1-2 sentences","why_unique":"why no ranking page has this","effort":"low|medium|high","moz_api":"which Moz API data could power it, or empty"}]}
Give 0-3 assets and as many opportunities as are genuinely useful (typically 4-8).`;
}

export function trustPrompt(ctx: any) {
  const web = ctx.webSearch;
  return `${voice(ctx)}

TASK: Review EVIDENCE & TRUST ("trust" section).
Factors to cover (use these exact ids):
- evidence: claims stated as fact without support; numbers without sources; places where a recent study, stat, or a known expert's published quote would strengthen the point.
- specificity: vague or hedged statements ("many experts say", "it can help") that should become concrete and checkable.
- freshness: outdated facts, years, product features or interfaces; statements that are wrong or easily disproved. Today is ${today()}.
- tone: promotional passages that pitch instead of help.
- author: does the author's own expertise show in the writing?
${web ? `
WEB SEARCH: You have a web_search tool. Use it (up to ${web} searches) to find REAL, current sources for the most important evidence gaps and to check claims that look outdated or wrong. Don't narrate your searches; go straight to the JSON when done. For each evidence item, set "source_url" ONLY to a URL you actually found in search results, with the exact figure/quote it supports in "source_quote". If you couldn't find one, leave both empty and describe what to look for.` : `
No web access: name a source organisation/domain only if you're confident it exists; leave source_url empty.`}

CONTEXT
Topic: ${ctx.u.topic} · Content type: ${ctx.u.content_type} · Audience: ${ctx.u.audience}

DRAFT (block ids in brackets; links shown as markdown):
${ctx.draftText}

Reply with only JSON (no prose before or after). Keep each text field short (1-3 sentences):
{${SUMMARY(["trust"])}
 "working":[{"factor":"evidence|specificity|freshness|tone|author","point":"what is working and why it matters","quote":"exact short quote or empty","block":"B12 or empty"}],
 "opportunities":[{"factor":"evidence|specificity|freshness|tone|author","priority":"high|medium|low","block":"B12 or empty","quote":"exact short quote","issue":"what's wrong, 1-2 sentences","suggestion":"the concrete fix, 1-3 sentences"}],
 "evidence":[{"block":"B12","claim":"exact quote of the unsupported claim","need":"stat|study|source link|expert quote|example|screenshot","suggestion":"what to add, concretely","source_name":"organisation, report or person","source_domain":"their domain","source_url":"URL found via search, else empty","source_quote":"the exact figure or quote from that source, else empty"}]}
Give 2-10 evidence items and as many opportunities as are genuinely useful (typically 5-10).`;
}

export function intentStructurePrompt(ctx: any) {
  const st = ctx.stats || {};
  const fq = (ctx.followupCandidates || []).map((f: any) => `- ${f.q} [${f.src}${f.volume != null ? `, ${fmt(f.volume)}/mo` : ""}]`).join("\n");
  const intent = ctx.serp && ctx.serp.intent && ctx.serp.intent.all_intents ? ctx.serp.intent.all_intents.map((i: any) => `${i.label} ${Math.round(i.score * 100)}%`).join(", ") : "unknown";
  const compOutlines = (ctx.competitors || []).map((c: any) => `#${c.pos} ${domainOf(c.url)}: ${(c.headings || []).slice(0, 14).join(" / ")}`).join("\n");
  return `${voice(ctx)}

TASK: Review SATISFYING SEARCH INTENT ("answer" section) and PASSAGES AI CAN QUOTE ("passages"), and suggest GRAPHIC IDEAS. (Reading experience is reviewed separately.)
Factors (use these exact ids):
- front_load: does the answer the reader came for appear in the first lines (title, intro, first lines of each section)? AI systems cite the top of pages most. Flag long throat-clearing intros.
- followups: which follow-up questions (list below, from Moz People Also Ask, Moz keyword suggestions and fan-out searches) the draft answers, partly answers or misses. Ignore off-topic candidates.
- intent_format: given the search intent, content type and how the ranking pages are structured (outlines below), is the format right (steps for how-to, tables for comparisons, a crisp definition near the top for "what is", examples for concepts)?
- done_test (shown to the writer as "Actionable advice"): can the reader act on this without searching again? Flag advice that says what to do but not how (missing steps, settings, examples or tools), and endings with no clear next step.
- self_contained: sections that only make sense with surrounding context ("as mentioned above", undefined references). Do NOT ask for artificially short chunks.
- headings: headings that don't say what the section answers.
- naming: tools, people, concepts named inconsistently; terms not defined on first use.
GRAPHIC IDEAS ("graphics"): passages that would land better as an on-brand graphic (comparison table, flowchart, framework diagram, stat callout, checklist, annotated screenshot, timeline, matrix, hub-and-spoke, pyramid). Give each a working title. The key point must also stay in the body text, since text inside images can't be quoted by search or AI.

CONTEXT
Topic: ${ctx.u.topic} · Main query: ${ctx.u.main_query} · Content type: ${ctx.u.content_type}
Search intent (Moz): ${intent}. SERP features: ${ctx.serp ? (ctx.serp.features || []).join(", ") || "none" : "unknown"}.
How the ranking pages are structured:
${compOutlines || "unavailable"}
Measured stats: ${fmt(st.words)} words; ${st.h2} H2s, ${st.h3} H3s; ${st.questionH2} H2s phrased as questions; intro before first H2: ${st.introWords} words; average paragraph ${st.avgPara} words; ${st.longParas} paragraphs over 110 words; longest stretch of prose without an image, list, table or subheading: ${st.longestRun} words (in "${st.longestRunAt || "intro"}"); ${st.lists} list items; ${st.tables} tables; images: ${st.images == null ? "unknown (don't judge image count)" : `${st.images} (${st.imagesNoAlt} without alt text)`}.

FOLLOW-UP QUESTION CANDIDATES:
${fq || "none"}

DRAFT (block ids in brackets; links shown as markdown):
${ctx.draftText}

Reply with only JSON (no prose before or after):
{${SUMMARY(["answer", "passages"])}
 "working":[{"factor":"front_load|followups|intent_format|done_test|self_contained|headings|naming","point":"...","quote":"exact short quote or empty","block":"B12 or empty"}],
 "opportunities":[{"factor":"...","priority":"high|medium|low","block":"B12 or empty","quote":"exact short quote","issue":"1-2 sentences","suggestion":"concrete fix, 1-3 sentences"}],
 "opening":{"verdict":"answers early|answers late|never answers directly","where":"B12 or heading where the core answer first appears","suggested_opening":"a 1-2 sentence direct answer the writer could adapt, in the draft's own voice and facts (no invented facts)"},
 "followups":[{"question":"...","source":"People Also Ask|Moz suggestion|Fan-out","covered":"yes|partly|no","where":"B12 or heading, if covered","suggestion":"if partly/no: where and how to answer it in 1 sentence"}],
 "graphics":[{"title":"working title","block":"B12","passage":"exact short quote","type":"comparison table|flowchart|framework diagram|stat callout|checklist|annotated screenshot|timeline|matrix|other","why":"1 sentence","keep_in_text":"the key point that must remain in the body text"}]}
Include only relevant follow-ups (max 12), 3-8 graphic ideas where the opportunity genuinely exists, and as many opportunities as are useful (typically 8-16).`;
}

export function readingPrompt(ctx: any) {
  const st = ctx.stats || {}, rd = st.read || {};
  const longS = (rd.longest || []).map((x: any) => `[${x.block}] ${x.words} words: ${x.text}`).join("\n");
  const secs = (rd.sections || []).slice(0, 8).map((x: any) => `${x.head} (from ${x.block}): grade ${x.grade}, ${x.avgSentence} words per sentence`).join("\n");
  return `${voice(ctx)}

TASK: Review the READING EXPERIENCE ("reading" section). Read the draft start to finish the way a real reader would after landing on it from a search: ${ctx.u.audience || "the target reader"}. Judge how easy it is to read at a base level, sentence by sentence. This is about the reading itself, not SEO.
1. "reader": your honest experience as that reader. How easy was it? Where did you speed up, where did you slow down or reread, where would you skim or stop? First person ("I..."), 3-5 sentences, specific to this draft.
2. "pauses": sentences and words that would make this reader pause, reread or lose the thread: sentences that are too long or carry too many clauses, jargon or acronyms not explained for this audience, vague references ("this", "it", "the above" with no clear subject), awkward or clunky phrasing, filler, stacked nouns, double negatives, passive voice that hides who does what, a word harder than it needs to be. Quote the exact sentence or phrase (copy it character for character, the whole sentence even if long) and give a rewrite with the same meaning and facts, in the writer's voice. Long is not always bad: only flag what actually slows the reader. Up to 15, worst first.
3. "show_me": places where the reader would want to SEE it rather than be told: a screenshot (of a tool, a setting, a SERP, a report), a real example, a worked example, a before-and-after, a template or sample. Name exactly what to show (which tool and which screen, which example). Skip places that already have an image right next to them. 3-8, most useful first.
4. "opportunities" and "working" for these factors only:
- ease: overall reading level and flow for this audience; sections much harder to read than the rest (see the section grades below); terms that need defining for this audience. Don't repeat single sentences already listed in "pauses".
- visuals: image coverage (long text-only stretches), images without useful alt text, images that add nothing. Designed graphics are suggested elsewhere; don't list them.
- scannability: overlong paragraphs, missing lists or tables, key info buried mid-paragraph.

MEASURED (computed from the draft text):
Flesch-Kincaid grade ${rd.grade ?? "?"} (US school grade; most blog content reads best around 8-10). Flesch reading ease ${rd.ease ?? "?"} (60-70 = plain English, higher is easier). ${fmt(rd.sentences)} sentences, average ${rd.avgSentence ?? "?"} words; ${fmt(rd.longSentences)} over 25 words, ${fmt(rd.veryLong)} over 35. ${rd.complexPct ?? "?"}% of words have 3+ syllables. About ${fmt(rd.passive)} sentences look passive.
The topic's own terms (e.g. "optimization") push the grade up; don't penalise necessary terms this audience knows.
Section grades (hardest first):
${secs || "n/a"}
Longest sentences:
${longS || "none over 25 words"}
Paragraphs: average ${st.avgPara ?? "?"} words, ${st.longParas ?? "?"} over 110 words. Longest text-only stretch: ${st.longestRun ?? "?"} words (in "${st.longestRunAt || "intro"}"). ${st.lists ?? "?"} list items, ${st.tables ?? "?"} tables. Images: ${st.images == null ? "unknown (a live page: don't judge image count)" : `${st.images} (${st.imagesNoAlt} without alt text)`}.
Content type: ${ctx.u.content_type}. Topic: ${ctx.u.topic}.

DRAFT (block ids in brackets; images shown as IMAGE):
${ctx.draftText}

Reply with only JSON (no prose before or after):
{${SUMMARY(["reading"])}
 "reader":{"ease":"easy|fairly easy|takes effort|hard","verdict":"3-5 sentences, first person, as this reader","drop_off":"B12 or heading where a reader is most likely to stop reading, or empty"},
 "pauses":[{"block":"B12","quote":"the exact sentence or phrase","type":"long sentence|too many clauses|jargon|unexplained acronym|vague reference|awkward phrasing|filler|stacked nouns|passive voice|double negative|hard word","why":"what trips the reader, 1 sentence","rewrite":"the rewrite"}],
 "show_me":[{"block":"B12","quote":"exact short quote of the passage","need":"screenshot|example|worked example|before and after|template|sample","what":"exactly what to show","why":"1 sentence"}],
 "working":[{"factor":"ease|visuals|scannability","point":"...","quote":"exact short quote or empty","block":"B12 or empty"}],
 "opportunities":[{"factor":"ease|visuals|scannability","priority":"high|medium|low","block":"B12 or empty","quote":"exact short quote","issue":"1-2 sentences","suggestion":"concrete fix, 1-3 sentences"}]}`;
}

export const LINK_RULES = `Internal linking rules (apply strictly):
- Never place a link in an introduction (blocks marked "intro paragraph"), in a conclusion section, or in a heading.
- Each destination URL is linked once per page. Don't link a page to itself. Skip destinations the draft already links to.
- Prefer prose paragraphs over list items; use a list item only when no prose placement exists.
- Anchors are descriptive and natural (usually 2–6 words) and say what the destination is about. Never "click here", "this post", "read more" or a bare brand name.
- Prefer product and pillar/guide pages over blog posts when several destinations fit the same spot.
- Only link when the destination clearly helps a reader at that exact point. Match on meaning, not shared words.`;

export function linksPrompt(ctx: any) {
  const lib = (ctx.libCands || []).map((r: any) => `${r.id}|${r.s}|${r.u}|${r.kw || ""}|${r.t}`).join("\n");
  const site = (ctx.siteMatches || []).map((m: any) => `${m.u} | ${m.t} | ranks for: ${m.kw || "?"} | match ${Math.round(m.score * 100)}%`).join("\n");
  const kws = (ctx.siteKeywords || []).map((k: any) => `"${k.keyword}" (${fmt(k.volume)}/mo): ${ctx.site} ranks ${k.url} at #${k.pos}`).join("\n");
  return `${voice(ctx)}

TASK: Review LINKING SUGGESTIONS ("connect" section): internal links from this draft, and overlap with existing ${ctx.brand} pages. (Links TO this post from other pages are found separately.)
${LINK_RULES}
- The anchor must be copied EXACTLY, character for character, from the text of the block you cite.
- Return every genuinely useful link without padding (typically 6-20 for a 2,000-word draft).
The draft is ${ctx.livePath ? "published at " + ctx.livePath : "unpublished"}. It already links to: ${(ctx.internal || []).join(", ") || "no pages on this site"}.

OVERLAP: Judge whether this content competes with existing pages on ${ctx.site}. "distinct" = different topic or intent; "overlapping" = shares sub-topics, needs a distinct angle and links between them; "duplicate" = same topic and intent, so updating the existing page may be better than publishing.
Existing pages that match the topic:
${site || "none"}
Keywords ${ctx.site} already ranks for that match this topic (Moz):
${kws || "none"}

LINK DESTINATION candidates (id|section|path|keyword it ranks for|title):
${lib || "none"}

DRAFT:
${ctx.draftText}

Reply with only JSON:
{${SUMMARY(["connect"])}
 "links":[{"block":"B12","anchor":"exact text from that block","lib":"L12","reason":"max 20 words"}],
 "overlap":{"verdict":"distinct|overlapping|duplicate","note":"1-3 sentences","pages":[{"url":"/path","relationship":"link to it|differentiate from|consider merging into|update instead","note":"1 sentence"}]},
 "working":[{"factor":"internal_links|overlap","point":"...","quote":"","block":""}],
 "opportunities":[{"factor":"internal_links|overlap","priority":"high|medium|low","block":"","quote":"","issue":"...","suggestion":"..."}]}`;
}

export function inboundPrompt(ctx: any) {
  return `We're adding internal links TO this article from existing pages on ${ctx.site}.

ARTICLE: ${ctx.title}
URL: ${ctx.url || "not published yet"}
ABOUT: ${ctx.summary}

${LINK_RULES}

For each passage below (from an existing page), decide whether a link to the article belongs there.
Keep it only when the passage is actually about the article's topic at that point, a reader would want to go deeper there, and the article is a better destination than a generic page. Drop passing, ironic or unrelated uses of the phrase, and passages where the topic is only listed among many.
"anchor" must be copied EXACTLY from the passage text: usually the matched phrase, or a slightly longer natural span around it.
If the sentence needs a light edit to carry the link well, put the full rewritten sentence in "edit" (it must contain the anchor); otherwise "edit" is "".

Passages:
${JSON.stringify(ctx.items)}

Reply with only JSON: {"results":[{"id":1,"keep":true,"anchor":"","edit":"","reason":"max 20 words","confidence":"high"|"medium"|"low"}]}`;
}

export function refreshPrompt(ctx: any) {
  const rank = (ctx.ranking || []).slice(0, 30).map((k: any) => `"${k.keyword}" #${k.pos} (${fmt(k.volume)}/mo)`).join("; ");
  const web = ctx.webSearch;
  return `${voice(ctx)}

TASK: This is an OLDER article being refreshed. It was originally published ${ctx.published || "at an unknown date (judge from the content)"}; today is ${today()}. Build a REFRESH PLAN.
Rules:
- Google's helpful-content guidance warns against changing dates or adding/removing content just to look fresh. A refresh must add real substance. Say honestly if a light refresh is enough.
- The most valuable updates are "net-new" information that doesn't exist anywhere online yet: original data from ${ownData(ctx)}, original tests or experiments, anonymised customer examples, quotes from in-house experts, before/after case studies, surveys. Be concrete: say exactly what to collect, how (which data, roughly how many keywords/sites, what to compare), and what finding it could produce. Never invent the result.
${web ? `- Use the web_search tool (up to ${web} searches) to find what has actually changed (don't narrate your searches; go straight to the JSON when done) in this topic since the publish date (product launches, Google announcements, new studies). Every "changed" item must cite a source_url you found; if you couldn't confirm something, leave it out.` : `- For "what's changed", use what you know up to your knowledge cutoff and the hints in the current top-ranking pages; flag every item for the writer to verify.`}
- Use the page's current rankings (if given) to find sections worth strengthening: keywords in positions 11-20 are the quickest wins.

CONTEXT
Topic: ${ctx.u.topic} · Content type: ${ctx.u.content_type}
${serpBrief(ctx.serp)}
${rank ? "What this page ranks for today (Moz, US): " + rank : "Current rankings: not available."}

ARTICLE (block ids in brackets):
${ctx.draftText}

Reply with only JSON (no prose before or after):
{"scope":{"verdict":"light refresh|substantial update|rewrite","why":"1-2 sentences","date_advice":"whether to change the published/updated date and why, 1 sentence"},
 "keep":["what still holds up and should stay (max 5, short)"],
 "outdated":[{"block":"B12","quote":"exact short quote","why":"why it's outdated or wrong now","update":"what to replace it with or check","source_url":"URL that confirms the update, if found, else empty"}],
 "changed":[{"development":"what has changed since publication","why_it_matters":"for this article's reader","where":"heading or block to add it","verify":"what to confirm before publishing","source_url":"URL found via search, else empty"}],
 "net_new":[{"idea":"short title","type":"original data study|original test|customer example|expert quote|survey|case study|tool demo|other","how":"concrete steps to produce it","finding":"the kind of finding it could produce (not an invented result)","where":"heading or block it belongs in","why_unique":"why no one else online has this","effort":"low|medium|high"}],
 "ranking_gaps":[{"keyword":"from the rankings list","position":12,"fix":"which section to strengthen and how"}]}
Give 3-6 net_new ideas, every outdated item you can find, and 2-6 changed items.`;
}

export function gapPrompt(ctx: any) {
  const comps = (ctx.competitors || []).map((c: any) => `#${c.pos} ${c.title} (${domainOf(c.url)}, ${c.words || "?"} words)\n${(c.headings || []).map((h: string) => "  - " + h).join("\n") || "  (no subheadings found)"}`).join("\n\n");
  const skipped = (ctx.skipped || []).map((x: any) => domainOf(x.url)).join(", ");
  const fc = (ctx.followupCandidates || []).map((f: any) => `${f.q} [${f.src}${f.volume != null ? ", " + f.volume + "/mo" : ""}]`).join(" | ");
  return `${voice(ctx)}

TASK: COMPETITIVE GAP ANALYSIS for "${ctx.u.main_query}" (topic: ${ctx.u.topic}; audience: ${ctx.u.audience}).
1. "topics": group the subheadings of the top-ranking pages below into shared subtopics. Different wording counts as the same subtopic when it covers the same thing ("What is GEO?" = "GEO explained" = "Generative engine optimization defined"). Only include subtopics that at least 3 of the pages cover. For each, list the ranking positions (#) of the pages that cover it, and judge the DRAFT: "covered" (a section or clear passage handles it), "partly" (mentioned but thin or buried), or "missing". Point to the draft block (B12) that covers it, if any. For partly/missing, give the fix in 1-2 sentences. Up to 15 topics, most common first.
2. "gaps": what the top-ranking pages have MISSED (covered by at most 2 of them) that this audience clearly wants. Use the People Also Ask questions and searches below as evidence where they apply, plus your judgement of what a reader would still be asking after reading the top 10. Say where it fits in the draft and what form it should take. Prefer things only this writer/brand can add (own data, real examples, a framework, a template or tool) over generic sections. 3-6 gaps; skip anything the draft already covers well.

TOP-RANKING PAGES (subheadings H2/H3, read from the live pages):
${comps || "none could be read"}
${skipped ? `\nCould not read: ${skipped}` : ""}

People Also Ask and related searches: ${fc || "none"}

DRAFT (block ids in brackets):
${ctx.draftText}

Reply with only JSON (no prose before or after):
{"topics":[{"topic":"short name of the subtopic (max 8 words)","positions":[1,3,4],"examples":["how 1-2 competitors word it"],"draft":"covered|partly|missing","block":"B12 or empty","note":"how the draft handles it, or what's missing (1 sentence)","suggestion":"the fix if partly or missing, else empty"}],
 "gaps":[{"idea":"short title","why":"why it gives the piece an edge, 1-2 sentences","evidence":"the PAA question or search it answers, or empty","covered_by":[],"where":"heading or block it belongs after","form":"section|example|data|framework|template|tool|faq|comparison"}]}`;
}

export function fixPrompt(ctx: any) {
  const f = ctx.fix || {}, u = ctx.u || {};
  const src = f.source_url ? ` Source to cite (use it as a markdown link): ${f.source_name || domainOf(f.source_url)} ${f.source_url}.` : f.source_name ? ` Suggested source (no URL known, so don't invent one; name it in plain text followed by [add link: domain]; never write a markdown link without a real https URL): ${f.source_name}${f.source_domain ? " (" + f.source_domain + ")" : ""}.` : "";
  const what: Record<string, string> = {
    opp: `From the "${f.group}" feedback (${f.factor}). Problem: ${f.issue}\nRecommended fix: ${f.suggestion}${f.quote ? `\nThe passage it's about (block ${f.block || "?"}): "${f.quote}"` : "\nNo passage was quoted: choose where the fix belongs."}`,
    evidence: `Unsupported claim in block ${f.block}: "${f.claim}". It needs: ${f.need}. Recommended fix: ${f.suggestion}.${src} Keep the claim's wording as far as possible and attach the evidence to it; if it can't be supported, soften it so it's accurate.`,
    gap_topic: `Most top-ranking pages cover the subtopic "${f.topic}", and this draft ${f.draft === "partly" ? "covers it only partly" : "doesn't cover it"}${f.block ? ` (closest block: ${f.block})` : ""}. ${f.note || ""} Recommended fix: ${f.suggestion}. ${f.draft === "partly" ? "Expand the existing passage (edits) and add a short paragraph if needed." : "Add it where it fits best, as a new H2 or H3 section if it deserves one, otherwise a paragraph."}`,
    gap_idea: `A gap the top-ranking pages miss that would give this piece an edge: "${f.idea}" (form: ${f.form}). Why: ${f.why}${f.evidence ? ` Searchers ask: "${f.evidence}".` : ""} Where it belongs: ${f.where || "your choice"}. Add it as a new section. Where it needs ${ctx.brand}'s own data, examples, a template or a tool, write the surrounding prose and leave clear [placeholders] for what only the writer can supply.`,
    hard_section: `The section "${f.head}" reads much harder than the rest of the draft (Flesch-Kincaid grade ${f.grade}, ${f.avgSentence} words per sentence). Rewrite its paragraphs and list items in plainer language: shorter sentences, everyday words, same facts and meaning. Return one edit per block you change, with "find" set to that block's whole current text. Leave headings alone.`,
  };
  return `You are a senior editor for ${ctx.brand} (${ctx.site}), applying ONE piece of feedback directly to a writer's draft. The writer will see the original crossed out and your text next to it, and accept or reject it.
Draft: "${ctx.title || u.topic || ""}" · topic: ${u.topic || "?"} · audience: ${u.audience || "?"} · content type: ${u.content_type || "?"}

THE FIX TO APPLY
${what[f.kind] || JSON.stringify(f)}

RULES
- Change only what the fix needs. Keep the writer's voice, tone, tense, spelling (US/UK) and formatting conventions.
- "find" must be copied exactly, character for character, from the CURRENT TEXT of the block you name (shown below). Use whole sentences, as short as possible. "replace" is the full replacement for "find".
- Never invent statistics, study results, quotes, customer names, examples presented as real, or URLs. Where the fix needs something only the writer has (their data, a screenshot, a real example, a source), write a clear placeholder in square brackets, e.g. [Add ${ctx.brand} data: share of …]. Use a link only if its URL is given above, as a markdown link [anchor](url).
- New text must be finished, publishable prose (not notes or advice to the writer), except for the bracketed placeholders.
- Use "insert" for new paragraphs, list items or sections: "after" is the block id they go after; "type" is h2, h3, p or li.

THE DRAFT (block ids in brackets; full text for the relevant section, the first words of the rest)
${ctx.outline || ""}

Reply with only JSON:
{"edits":[{"block":"B12","find":"exact current text","replace":"new text"}],
 "insert":{"after":"B12","blocks":[{"type":"p","text":"..."}]},
 "note":"one short sentence on what you changed"}
Either "edits" or "insert" may be empty, not both.`;
}

export const TASKS: Record<string, { build: (ctx: any) => string; web?: boolean; maxTokens?: number }> = {
  understand: { build: understandPrompt, maxTokens: 2000 },
  value: { build: valuePrompt, maxTokens: 16000 },
  gap: { build: gapPrompt, maxTokens: 12000 },
  trust: { build: trustPrompt, web: true, maxTokens: 24000 },
  intent_structure: { build: intentStructurePrompt, maxTokens: 20000 },
  reading: { build: readingPrompt, maxTokens: 14000 },
  fix: { build: fixPrompt, maxTokens: 6000 },
  links: { build: linksPrompt, maxTokens: 8000 },
  inbound: { build: inboundPrompt, maxTokens: 6000 },
  refresh: { build: refreshPrompt, web: true, maxTokens: 24000 },
};
