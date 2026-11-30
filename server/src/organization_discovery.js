const cheerio = require('cheerio');

const WIKI_API = 'https://en.wikipedia.org/w/api.php';
const UA = process.env.GEM_SYNC_USER_AGENT || 'GEM/1.0 (General Effect Media; contact: admin@gem.example)';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const clean = value => String(value || '').replace(/\[[0-9]+\]/g, '').replace(/\s+/g, ' ').trim();
const normalize = value => clean(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

async function getText(url, timeout = 12000) {
  const response = await fetch(url, {
    headers: { 'user-agent': UA, accept: 'application/json,text/html;q=0.9,*/*;q=0.8' },
    redirect: 'follow', signal: AbortSignal.timeout(timeout)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} (${new URL(url).hostname})`);
  const type = response.headers.get('content-type') || '';
  if (!/json|html|xhtml|text\/plain/i.test(type)) throw new Error(`Unsupported content type: ${type}`);
  const body = await response.text();
  if (body.length > 5_000_000) throw new Error('Response exceeded 5 MB');
  return body;
}

async function wikiSearch(term, limit = 30) {
  const url = `${WIKI_API}?action=query&list=search&srsearch=${encodeURIComponent(term)}&srlimit=${limit}&format=json&utf8=1`;
  const data = JSON.parse(await getText(url));
  return (data.query?.search || []).map(row => ({ title: clean(row.title), snippet: clean(row.snippet?.replace(/<[^>]+>/g, ' ')) }));
}

async function wikiCategory(category, limit = 100) {
  const url = `${WIKI_API}?action=query&list=categorymembers&cmtitle=${encodeURIComponent(`Category:${category}`)}&cmlimit=${limit}&cmtype=page&format=json&utf8=1`;
  const data = JSON.parse(await getText(url));
  return (data.query?.categorymembers || []).map(row => clean(row.title));
}

function candidateAllowed(activity, title, snippet = '') {
  const value = `${title} ${snippet}`.toLowerCase();
  if (!title || title.length < 3 || title.length > 100) return false;
  if (/^(category:|list of |season |202[0-9] |marching band competitions)/i.test(title)) return false;
  if (/^(drum corps international|bands of america|marching band|drum corps)$/i.test(title)) return false;
  if (activity === 'DCI') {
    if (/drum corps|drum and bugle|corps/i.test(value)) return true;
    return false;
  }
  if (/bands of america|marching band|high school band|marching arts/i.test(value)) return true;
  return false;
}

function titleToOrg(title, activity) {
  let name = clean(title).replace(/\s*\([^)]*(?:band|drum corps|marching)[^)]*\)\s*/ig, ' ').trim();
  if (activity === 'DCI') {
    name = name.replace(/\s+(?:drum and bugle corps|drum corps)$/i, '').trim();
    if (!/corps/i.test(title) && !/blue devils|bluecoats|phantom regiment|cadets|cavaliers|madison scouts|crossmen|mandarins|colts|troopers|boston crusaders|carolina crown| santa clara vanguard/i.test(title)) return null;
  } else {
    name = name.replace(/\s+(?:marching band|high school marching band)$/i, '').trim();
    if (!/high school|marching band|bands of america/i.test(title) && !/school/i.test(name)) return null;
  }
  if (name.length < 3 || name.length > 90 || /\b(list|history|championship|competition|season|tournament)\b/i.test(name)) return null;
  return name;
}

async function discoverWikipedia(activity, errors) {
  const terms = activity === 'DCI'
    ? ['Drum Corps International corps', 'DCI drum and bugle corps', 'drum corps United States corps']
    : ['Bands of America marching band high school', 'Bands of America Grand National finalist schools', 'BOA marching band programs'];
  const titles = new Map();
  for (const term of terms) {
    try {
      for (const row of await wikiSearch(term, 40)) {
        if (candidateAllowed(activity, row.title, row.snippet)) titles.set(row.title, row.snippet);
      }
    } catch (error) { errors.push(`Wikipedia search: ${error.message}`); }
    await sleep(300);
  }
  const categories = activity === 'DCI' ? ['Drum corps'] : ['Marching bands', 'High school marching bands'];
  for (const category of categories) {
    try {
      for (const title of await wikiCategory(category, 100)) {
        if (candidateAllowed(activity, title)) titles.set(title, 'Wikipedia category member');
      }
    } catch (error) { errors.push(`Wikipedia category ${category}: ${error.message}`); }
    await sleep(300);
  }
  const rows = [];
  for (const [title, snippet] of titles) {
    const name = titleToOrg(title, activity);
    if (name) rows.push({ name, website_url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`, evidence: title });
  }
  return rows;
}

async function discoverDciArchive(errors) {
  const urls = ['https://dci-archive.com/'];
  const found = new Map();
  for (const url of urls) {
    try {
      const html = await getText(url);
      const $ = cheerio.load(html);
      $('a[href]').each((_i, a) => {
        const label = clean($(a).text());
        const href = new URL($(a).attr('href'), url).toString();
        if (label.length < 3 || label.length > 80) return;
        if (/^(home|about|contact|results|scores|schedule|history|shop|login|register|more)$/i.test(label)) return;
        if (/dci-archive\.com$/i.test(new URL(href).hostname) && /corps|organization|member|history|wiki/i.test(`${href} ${label}`)) {
          found.set(normalize(label), { name: label, website_url: href, evidence: `DCI Archive link: ${label}` });
        }
      });
    } catch (error) { errors.push(`DCI Archive: ${error.message}`); }
  }
  return [...found.values()];
}

async function discoverFromBoaResults(errors) {
  const urls = ['https://marching.musicforall.org/result/'];
  const found = new Map();
  for (const url of urls) {
    try {
      const html = await getText(url);
      const $ = cheerio.load(html);
      $('table tr').each((_i, tr) => {
        const cells = $(tr).find('th,td').map((_j, cell) => clean($(cell).text())).get().filter(Boolean);
        if (cells.length < 2) return;
        const possible = cells.find(value => /high school|high|academy|school|band/i.test(value) && value.length >= 4 && value.length <= 100);
        if (!possible || /^(school|band|ensemble|organization)$/i.test(possible)) return;
        const name = possible.replace(/\s*\([^)]*\)\s*$/, '').trim();
        if (name) found.set(normalize(name), { name, website_url: url, evidence: cells.join(' | ').slice(0, 240) });
      });
      $('a[href]').each((_i, a) => {
        const text = clean($(a).text());
        const href = new URL($(a).attr('href'), url).toString();
        if (/high school|marching band|grand nationals|regional/i.test(text) && /musicforall\.org$/i.test(new URL(href).hostname)) {
          const name = text.replace(/\s*[-–|].*$/, '').trim();
          if (name.length >= 4 && name.length <= 90 && !/results|schedule|tickets|learn more/i.test(name)) found.set(normalize(name), { name, website_url: href, evidence: text });
        }
      });
    } catch (error) { errors.push(`Music for All results: ${error.message}`); }
  }
  return [...found.values()];
}

async function persistOrganizations(pool, activity, candidates) {
  let inserted = 0, existing = 0;
  for (const item of candidates) {
    const name = clean(item.name);
    const normalized = normalize(name);
    if (!normalized) continue;
    const result = await pool.query(
      `INSERT INTO organizations(activity,name,normalized_name,organization_type,website_url,status)
       VALUES($1,$2,$3,$4,$5,'discovered')
       ON CONFLICT(activity,normalized_name) DO UPDATE SET
         website_url=COALESCE(organizations.website_url,EXCLUDED.website_url),
         updated_at=now()
       RETURNING (xmax = 0) AS was_inserted`,
      [activity, name, normalized, activity === 'DCI' ? 'Drum Corps' : 'Marching Band', item.website_url || null]
    );
    if (result.rows[0]?.was_inserted) inserted++; else existing++;
  }
  return { candidates: candidates.length, inserted, existing };
}

async function discoverOrganizations(pool, activity = 'DCI') {
  if (!['DCI', 'BOA'].includes(activity)) throw new Error('Activity must be DCI or BOA.');
  const errors = [];
  let candidates = await discoverWikipedia(activity, errors);
  if (activity === 'DCI') candidates = candidates.concat(await discoverDciArchive(errors));
  if (activity === 'BOA') candidates = candidates.concat(await discoverFromBoaResults(errors));
  const unique = new Map();
  for (const item of candidates) unique.set(normalize(item.name), item);
  const persisted = await persistOrganizations(pool, activity, [...unique.values()]);
  return { activity, ...persisted, errors };
}

module.exports = { discoverOrganizations, normalize };
