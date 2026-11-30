const fs = require('node:fs');
const path = require('node:path');

const root = process.cwd();
const files = {
  history: path.join(root, 'server/src/historical_sync.js'),
  server: path.join(root, 'server/src/server.js'),
  ui: path.join(root, 'server/public/index.html')
};
for (const [name, file] of Object.entries(files)) {
  if (!fs.existsSync(file)) throw new Error(`Missing ${file}. Run this script from the GEM repository root.`);
}
function replaceOnce(text, regex, replacement, label) {
  const matches = text.match(regex);
  if (!matches || matches.length !== 1) throw new Error(`Could not safely apply ${label}: expected one match, found ${matches?.length || 0}. No files have been written yet.`);
  return text.replace(regex, replacement);
}
let history = fs.readFileSync(files.history, 'utf8');
let server = fs.readFileSync(files.server, 'utf8');
let ui = fs.readFileSync(files.ui, 'utf8');

history = replaceOnce(history, /^const cheerio = require\('cheerio'\);/m,
  "const { discoverOrganizations } = require('./organization_discovery');\nconst cheerio = require('cheerio');", 'historical sync discovery import');
history = replaceOnce(history,
  /  const wikiId=await sourceId\(pool,'Wikipedia',[\s\S]*?  const summary=\{activity,organizations:orgs\.length,seasons_checked:0,wikipedia_hits:0,dci_hits:0,records_staged:0,errors:\[\]\};/,
  `  const summary={activity,organizations:0,discovery:null,seasons_checked:0,wikipedia_hits:0,dci_hits:0,records_staged:0,errors:[]};
  // Discover organizations before looking up seasons, including on a brand-new GEM database.
  try { summary.discovery=await discoverOrganizations(pool,activity); summary.errors.push(...summary.discovery.errors); }
  catch(e) { summary.errors.push(\`Organization discovery: \${String(e.message).slice(0,180)}\`); }
  const wikiId=await sourceId(pool,'Wikipedia','https://en.wikipedia.org/','research_only','Wikipedia API; factual fields only. Attribute the source article and respect CC BY-SA for any adapted text.');
  const dciId=await sourceId(pool,'Drum Corps International Scores','https://www.dci.org/scores/final-scores/','blocked_pending_permission','Pressboxd-style score-page lookup. Enable only after written permission for GEM collection and reuse.');
  const orgs=(await pool.query(\`SELECT * FROM organizations WHERE activity=$1 ORDER BY name LIMIT $2\`,[activity,max])).rows;
  summary.organizations=orgs.length;`, 'historical sync auto-discovery hook');

server = replaceOnce(server, /^const \{runHistoricalSync\}=require\('\.\/historical_sync'\);$/m,
  "const {runHistoricalSync}=require('./historical_sync');\nconst {discoverOrganizations}=require('./organization_discovery');", 'server discovery import');
server = replaceOnce(server,
  /^app\.get\('\/api\/admin\/historical-sync\/runs'.*?\);$/m,
  "app.post('/api/admin/organizations/discover',admin,async(req,res)=>{try{const activity=['DCI','BOA'].includes(req.body.activity)?req.body.activity:'DCI';const summary=await discoverOrganizations(pool,activity);res.json(summary);}catch(e){res.status(500).json({error:String(e.message||e)});}});\n$&", 'organization discovery endpoint');

ui = replaceOnce(ui,
  /<p class="muted">Uses the same basic method found in Pressboxd:[\s\S]*?<\/p>/,
  '<p class="muted">Discovers corps and marching band programs from Wikipedia and public Music for All result pages, then runs the historical season lookup. Uses native Node.js requests and Cheerio; no paid search or AI APIs.</p>', 'historical sync description');
ui = replaceOnce(ui, /<button onclick="startHistoricalSync\(\)">Start historical sync<\/button>/,
  '<button class="secondary" onclick="discoverOrganizations()">Discover organizations</button><button onclick="startHistoricalSync()">Discover + start historical sync</button>', 'discovery buttons');
ui = ui.replace('Ready. This sync uses organizations already in the GEM database.', 'Ready. Discovery runs automatically before the historical lookup; you do not need to preload organizations.');
ui = ui.replace('Wikipedia is queried directly and parsed for season-specific show titles and repertoire. DCI championship score pages use Pressboxd-style year/round URL candidates and table parsing, but remain disabled until DCI\'s written permission for GEM\'s intended collection and reuse is documented. BOA historical results require a separate Music for All-specific parser; this button does not claim to import BOA results yet.', 'Discovery seeds the organization list first. Results are candidates, not verified records: review names and source links. Wikipedia history parsing depends on each organization having a usable season table. DCI official score collection remains disabled pending permission. BOA discovery uses public Music for All result pages, but a complete season-by-season BOA results parser is not included yet.');
ui = replaceOnce(ui, /async function startHistoricalSync\(\)\{/,
  `async function discoverOrganizations(){try{$('historyStatus').textContent='Discovering organizations…';const d=await api('/api/admin/organizations/discover',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({activity:$('historyActivity').value})});$('historyStatus').textContent=\`\${d.activity}: \${d.inserted} new organizations discovered; \${d.existing} already present; \${d.candidates} candidates checked.\`+(d.errors?.length?\` \${d.errors.length} source errors.\`:'');const stats=await api('/api/status');renderStats(stats)}catch(e){$('historyStatus').textContent=e.message}}\nasync function startHistoricalSync(){`, 'discovery UI handler');
ui = ui.replace("' started. You can leave this page open and refresh the run list.'", "' started. Organization discovery runs automatically before season lookups.'");

// Write only after every expected insertion point has been validated.
for (const [file, content] of [[files.history, history], [files.server, server], [files.ui, ui]]) {
  fs.copyFileSync(file, `${file}.gem-discovery-backup`);
  fs.writeFileSync(file, content);
}
console.log('GEM organization discovery patch applied. Backups were created beside the three modified files.');
