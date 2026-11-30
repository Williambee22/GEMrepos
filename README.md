# GEM — Pressboxd-style data synchronization

The Railway backend now includes a direct Node.js historical sync modeled on the approach in Pressboxd's `historical_show_data.js`:
- Native Node.js `fetch()`
- Wikipedia MediaWiki API search and `action=parse`
- Cheerio table parsing, including basic rowspan expansion
- DCI final-score page URL candidates and table parsing
- Season-specific production, repertoire, competition and result staging
- Source URLs retained on staged records
- No Tavily, OpenAI API, Docker, Ollama, SearXNG, or separate Windows agent

## Railway
Keep the service Root Directory set to `/server`. Railway installs the existing server dependencies and runs `npm start`.

Run the SQL migrations automatically at server startup, including `003_historical_sync.sql`.

## Admin
Open the GEM Data Manager, connect with `ADMIN_API_KEY`, then use **Pressboxd-style historical sync**.
Start with DCI, one organization, and a small season range to validate records before scaling up.

## Important scope and source limitations
- The sync currently works against DCI organizations already present in GEM's `organizations` table.
- Wikipedia parsing is enabled and extracts structured facts, not article prose. Keep attribution and comply with Wikipedia's CC BY-SA terms if adapting text.
- DCI official score retrieval is gated by `DCI_PERMISSION_CONFIRMED=true`. Keep it false unless written permission covers GEM's collection and intended reuse.
- The DCI parser follows Pressboxd's championship score lookup pattern. It is not a full tour-event result importer.
- BOA-specific historical results are not yet implemented in this update; they require a separate parser for Music for All's result pages.
- Staff appointments are not inferred from Wikipedia show tables. Staff career records need separate source-specific parsers and evidence.
- Records are staged for review. Approve organizations/productions/competitions before dependent repertoire/results.
