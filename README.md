# On-page grader tool for SEO & AI Search

Editor-style feedback on a draft or live page for SEO and AI search, powered by the **Moz API** and **Claude**. There's no score and no target keyword: Claude works out what the page is about, Moz data shows what searchers and the SERP expect, and the feedback lists what's working plus specific fixes.

This is the Vercel version of the Claude artifact. On top of the artifact, it:

- reads the **full text of the top 10** ranking pages, so information gain is judged against the real articles
- reads **any live page** (text, headings, links, images and alt text, publish date, schema)
- uses **Claude web search** to find real sources for unsupported claims, and to find what's changed since an older post was published
- works for **any site**: crawls up to 5,000 pages from the sitemap once (cached 30 days) for links both ways and overlap, and uses Moz ranking keywords instead of Search Console
- re-reads **Google's guidance** weekly and feeds it into the prompts
- uses **bring-your-own keys**: each user's Moz token and Claude key stay in their browser and are sent only with their own requests. The server never stores them.

## Deploy (about 10 minutes)

1. **Put the code on GitHub.** Create a new repository (for example `onpage-grader`), then upload the contents of this folder (GitHub → *Add file* → *Upload files*, drag everything in, commit).
2. **Import it into Vercel.** Vercel → *Add New…* → *Project* → pick the repository → *Deploy*. No build settings needed.
3. **Add a Blob store** (for the site index cache). In the project: *Storage* → *Create* → *Blob* → connect it to the project. This adds `BLOB_READ_WRITE_TOKEN` automatically.
4. Optional: *Settings* → *Environment Variables* → `CRON_SECRET` (any long random string) to lock the daily job to Vercel's signed requests, and `PRECRAWL_DOMAINS` (comma-separated) for sites to keep pre-crawled besides moz.com. Redeploy after adding variables.
5. Open the site, go to **Settings and keys**, paste a Moz API token and a Claude API key, press **Load models**, enter your domain, and press **Index my site**.

The daily cron (`vercel.json`) keeps moz.com indexed and re-reads Google's guidance. The first moz.com crawl happens over the first few days of cron runs (or immediately when someone presses *Index my site* for moz.com).

### Claude web search

Web search must be enabled for the Anthropic organization that owns the key: in the [Claude Console](https://console.anthropic.com), an admin turns on web search under the organization's settings (Privacy / tools). If it's off, the tool shows a clear message; untick **Use web search** in Settings to run without it (sources then come from Claude's knowledge and are marked "verify").

### Plans and limits

- Review calls can run up to 300 seconds (`maxDuration`). New Vercel projects use Fluid compute, which allows this on current plans; if your plan has a lower limit, reviews with web search may time out.
- Vercel Hobby allows one cron run per day, which is all this needs.
- Users choose an index size of 500, 1,000, 2,500 or 5,000 pages (and optionally which sections). Pages the site ranks for (Moz) are crawled first. An index is usable after 300 pages; the rest continues while the page is open and on nightly runs. Crawls respect `robots.txt`, identify as `MozOnPageGrader/1.0`, and require a valid Moz token to start.

## Local development

```bash
npm install
cp .env.example .env.local     # leave BLOB_READ_WRITE_TOKEN empty to use memory storage
MOCK=1 npm run dev              # canned Moz/Claude answers, no keys needed
npm run dev                     # real APIs (paste your keys in Settings)
```

## How it's built

- `public/index.html`, `public/app.js`: the interface (ported from the Claude artifact; plain JS, no framework).
- `app/api/*`: Next.js route handlers.
  - `moz`: allow-listed Moz API v3 JSON-RPC methods, using the caller's token (polls async calls).
  - `claude`: runs one review task with the caller's key; prompts live in `lib/prompts.ts`.
  - `models`: lists the Claude models the caller's key can use.
  - `page`: fetches and parses a live page. `competitors`: fetches and extracts the top 10.
  - `site`, `site/data`, `site/inbound`: site index status and crawling, link and overlap data, inbound link candidates.
  - `cron/refresh`: daily upkeep (protected by `CRON_SECRET`). `guidance`: when Google's guidance was last read.
- `lib/crawl.ts`: sitemap discovery and resumable crawling into Vercel Blob. `lib/parse.ts`: HTML to content blocks.

### Moz API methods used

`data.keyword.serp.fetch` / `.generate`, `data.keyword.suggestion.list`, `data.keyword.metrics.fetch`, `data.site.ranking-keyword.list`, `data.site.metrics.fetch.multiple`, `async.call.lookup`, `quota.lookup`.

## Security notes

- Keys are never logged or stored server-side; they're forwarded only to `api.moz.com` and `api.anthropic.com`.
- Page fetching blocks localhost, private IP ranges and non-http(s) URLs.
- The site index is stored as public Blob files (it only contains public page text).
