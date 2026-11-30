# Pressboxd-style historical sync

This is the GEM equivalent of Pressboxd's direct historical lookup pattern. It uses `fetch()` + `cheerio`, calls Wikipedia's MediaWiki API, checks that the final redirected Wikipedia title matches the requested organization, parses season rows, and queries DCI championship score pages using year/round slug candidates.

No paid search or model APIs are required.

The admin endpoint is `POST /api/admin/historical-sync/start`; the UI exposes it in the Data Manager.

DCI fetching remains permission-gated via `DCI_PERMISSION_CONFIRMED=true`.
