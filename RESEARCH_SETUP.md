# Enable GEM's automated web research

This is a first-generation, source-aware research worker. It is not a promise to crawl the entire internet. It discovers and visits allowlisted public pages, checks robots.txt, applies a delay, stores short source-linked excerpts, and (when an OpenAI key is configured) extracts factual candidates into the existing administrator review queue.

## 1. Update Railway from this package

Keep the repository layout and Railway service Root Directory `/server`. Replace the existing `server/` directory with the `server/` directory from this package, commit and push to GitHub, then redeploy the server service.

## 2. Railway variables

Keep existing `DATABASE_URL` and `ADMIN_API_KEY`. Add:

- `TAVILY_API_KEY` — required for broad web discovery beyond seed-domain links.
- `OPENAI_API_KEY` — required for structured extraction of people, roles, organizations, productions, repertoire, competitions and results.
- `GEM_RESEARCH_MODEL=gpt-4.1-mini` — optional model override.
- `GEM_AUTO_RESEARCH=true`
- `GEM_RESEARCH_MAX_PAGES=40`
- `GEM_CRAWL_DELAY_MS=3000`
- `SYNC_INTERVAL_MINUTES=360`

Without Tavily, the worker only follows links within enabled seed domains. Without OpenAI, it stores page metadata and short excerpts but does not create structured candidate records. Both services have their own usage costs and terms.

## 3. Open Data Manager

Open the Railway public domain. Enter `ADMIN_API_KEY`, then find **Automated web research**. Start a test run with DCI or BOA and 10 pages. Review the source list and recent job status.

## 4. Source controls and safeguards

- `research_only`: eligible for discovery and concise factual extraction.
- `review_required`: disabled from crawling until explicitly changed.
- `blocked_pending_permission`: blocked until permission is obtained and status is changed by an administrator.
- Every fetched page must pass robots.txt. If robots.txt cannot be checked, the page is skipped.
- Only the listed allowlisted hosts are fetched. No login, paywall or anti-bot bypass is implemented.
- Extracted records go into the staging/review queue, not directly into public records.
- Staff tenure is not inferred from a single season mention. Ambiguous identities must be reviewed.
- The DCI official scores source is intentionally blocked pending express written permission. Do not enable it until that permission is documented.
- The independent DCI Archive is not affiliated with DCI. Use it as a cited research lead; do not reproduce its photos, logos, full articles or protected creative content.
- BOA result pages are used for short factual data with attribution. Do not reproduce recap PDFs, score sheets, program books or other protected material without reviewing Music for All's terms and obtaining any required authorization.

## 5. Verify deployment

- `GET /health` should return `{ "ok": true, "database": "ready" }`.
- The admin dashboard should show source rows and research job history.
- Start a 10-page run and confirm the job changes from queued/running to completed.
- Inspect staged records and their `source_url` and `evidence_quote` fields before approving them.

## Limitations

The initial extractor uses an LLM and page text. It will miss JavaScript-only content, image-only scans and many PDFs. Source-specific PDF/OCR adapters, robust identity resolution, authenticated staff/admin accounts, and production monitoring are future work. This version deliberately favors traceable partial data over guessed complete histories.
