const { discoverOrganizations } = require('./organization_discovery');
const cheerio = require('cheerio');
const { stageRows } = require('./importer');

const WIKI_API = 'https://en.wikipedia.org/w/api.php';
const DCI_BASE = 'https://www.dci.org/scores/final-scores';
const UA = process.env.GEM_SYNC_USER_AGENT || 'GEM/1.0 (General Effect Media; historical data sync)';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function normalizeName(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/&/g, ' and ').replace(/^the\s+/, '')
    .replace(/drum\s*(and|&)\s*bugle\s*corps/g, '')
    .replace(/drum\s*corps/g, '').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}
function sameOrganization(a,b) { return normalizeName(a) === normalizeName(b); }
function cleanText(v) { return String(v || '').replace(/\[[0-9]+\]/g,'').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim(); }
function splitRepertoire(raw) {
  const text=String(raw||'').replace(/\[[0-9]+\]/g,'').replace(/\r/g,'\n').trim();
  if(!text) return [];
  const out=[];
  for(const line of text.split(/\n+/)) {
    const cleaned=line.replace(/^[-•–—]\s*/,'').trim();
    if(!cleaned) continue;
    for(const part of cleaned.split(/\s+\/\s+/)) {
      const value=part.replace(/\s+/g,' ').trim();
      if(value && !out.includes(value)) out.push(value);
    }
  }
  return out.slice(0,40);
}
async function fetchText(url, timeoutMs=9000) {
  const response=await fetch(url,{headers:{'user-agent':UA,'accept':'text/html,application/json;q=0.9,*/*;q=0.8'},redirect:'follow',signal:AbortSignal.timeout(timeoutMs)});
  if(!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const type=response.headers.get('content-type')||'';
  if(!/html|json|text\/plain/i.test(type)) throw new Error(`Unexpected content type ${type}`);
  const body=await response.text();
  if(body.length>5_000_000) throw new Error('Response exceeds 5 MB');
  return body;
}
function wikiPageUrl(title) { return 'https://en.wikipedia.org/wiki/'+encodeURIComponent(String(title||'').replace(/ /g,'_')); }

async function wikiSearch(organization) {
  const terms=[`${organization} drum and bugle corps`,`${organization} drum corps`,organization];
  const seen=new Set(), out=[];
  for(const term of terms) {
    const url=`${WIKI_API}?action=query&list=search&srsearch=${encodeURIComponent(term)}&srlimit=8&format=json&utf8=1`;
    try {
      const data=JSON.parse(await fetchText(url));
      for(const row of data?.query?.search||[]) {
        const title=String(row.title||'').trim();
        if(!title||seen.has(title)) continue;
        seen.add(title); out.push(title);
      }
    } catch {}
    if(out.length>=8) break;
    await sleep(350);
  }
  const target=normalizeName(organization);
  return out.sort((a,b)=>{
    const score=x=>normalizeName(x)===target?0:normalizeName(x).includes(target)?1:2;
    return score(a)-score(b);
  }).slice(0,8);
}
function expandRows($, table) {
  const rows=[], spans=new Map();
  $(table).find('tr').each((_i,tr)=>{
    const cells=[];
    for(const [col,sp] of spans) cells[col]=sp.cell;
    const existing=new Set(spans.keys());
    let col=0;
    for(const cell of $(tr).children('th,td').toArray()) {
      while(cells[col]) col++;
      const colspan=Math.max(1,Number($(cell).attr('colspan')||1));
      const rowspan=Math.max(1,Number($(cell).attr('rowspan')||1));
      for(let k=0;k<colspan;k++) {
        cells[col+k]=cell;
        if(rowspan>1) spans.set(col+k,{cell,remaining:rowspan-1});
      }
      col+=colspan;
    }
    rows.push(cells);
    for(const key of existing) {
      const span=spans.get(key);
      if(!span) continue;
      span.remaining--;
      if(span.remaining<=0) spans.delete(key);
    }
  });
  return rows;
}
function headerIndex(headers, terms) {
  return headers.findIndex(h=>terms.some(t=>h.includes(t)));
}
function parseScore(value) {
  const m=String(value||'').match(/\b([0-9]{1,3}\.[0-9]{2,3})\b/);
  if(!m) return null;
  const n=Number(m[1]);
  return Number.isFinite(n)&&n>=40&&n<=100?n:null;
}
function parsePlacement(value, year) {
  const text=String(value||'');
  let m=text.match(/\b([0-9]{1,3})(?:st|nd|rd|th)\b/i);
  if(!m) m=text.match(/\b(?:place|placement|rank(?:ed)?|finish)\s*[:#-]?\s*([0-9]{1,3})\b/i);
  if(!m && /^\s*\d{1,3}\s*$/.test(text)) m=[text,text.trim()];
  const n=m?Number(m[1]):null;
  return Number.isInteger(n)&&n>0&&n<100&&n!==Number(year)?n:null;
}
function parseWikipediaYear(html, year) {
  const $=cheerio.load(html);
  let best=null;
  $('table').each((_ti,table)=>{
    const rows=expandRows($,table);
    let indexes=null;
    for(const cells of rows) {
      const texts=cells.map(cell=>cell?cleanText($(cell).text()):'');
      const lower=texts.map(x=>x.toLowerCase());
      if(lower.some(x=>x==='year'||x.includes('season'))) {
        indexes={
          year:headerIndex(lower,['year','season']),
          title:headerIndex(lower,['show title','show theme','theme','program','production']),
          repertoire:headerIndex(lower,['repertoire','musical selections','music']),
          score:headerIndex(lower,['final score','championship score','score']),
          placement:headerIndex(lower,['placement','place','rank','finish'])
        };
        continue;
      }
      if(!indexes||indexes.year<0) continue;
      const yearText=texts[indexes.year]||'';
      if(!new RegExp(`(?:^|\\b)${Number(year)}(?:\\b|$)`).test(yearText)) continue;
      const at=i=>i>=0?texts[i]||'':'';
      const title=at(indexes.title)||null;
      const repertoire=splitRepertoire(indexes.repertoire>=0?$(cells[indexes.repertoire]).text():'');
      const candidate={
        show_title:title,
        repertoire,
        placement:parsePlacement(at(indexes.placement),year),
        final_score:parseScore(at(indexes.score)),
        championship_round:null,
        source_url:null
      };
      const rank=(candidate.placement!=null?10:0)+(candidate.final_score!=null?10:0)+(candidate.show_title?2:0)+(candidate.repertoire.length?5:0);
      if(!best||rank>best.rank) best={...candidate,rank};
    }
  });
  if(!best) return null;
  delete best.rank;
  return best;
}
async function fetchWikipediaHistory(organization, year) {
  const titles=await wikiSearch(organization);
  let best=null, bestScore=-1;
  for(const title of titles) {
    if(!sameOrganization(title,organization)) continue;
    const url=`${WIKI_API}?action=parse&page=${encodeURIComponent(title)}&prop=text&format=json`;
    try {
      const data=JSON.parse(await fetchText(url));
      const actualTitle=data?.parse?.title||title;
      if(!sameOrganization(actualTitle,organization)) continue; // reject redirects to a different corps
      const html=data?.parse?.text?.['*'];
      if(!html) continue;
      const parsed=parseWikipediaYear(html,year);
      if(!parsed) continue;
      const score=(parsed.placement!=null?10:0)+(parsed.final_score!=null?10:0)+(parsed.show_title?2:0)+(parsed.repertoire.length?5:0);
      const candidate={...parsed,source_url:wikiPageUrl(actualTitle),source_label:'Wikipedia'};
      if(score>bestScore){best=candidate;bestScore=score;}
      if(candidate.show_title&&candidate.repertoire.length) return candidate;
    } catch {}
  }
  return best;
}
function dciSlugCandidates(year,round) {
  const y=Number(year);
  if(round==='Finals') return [
    `${y}-dci-world-championship-finals`,
    `${y}-dci-world-championships-world-class-finals`,
    `${y}-dci-world-championships-finals`,
    `${y}-dci-championships-finals`,
    `${y}-dci-open-class-world-championship-finals`,
    `${y}-dci-world-championships-open-class-championship-finals`
  ];
  if(round==='Semifinals') return [
    `${y}-dci-world-championship-semifinals`,
    `${y}-dci-world-championships-world-class-semifinals`,
    `${y}-dci-world-championships-semifinals`,
    `${y}-dci-championships-semifinals`
  ];
  return [
    `${y}-dci-world-championship-prelims`,
    `${y}-dci-championships-prelims`,
    `${y}-dci-world-championships-world-class-prelims`,
    `${y}-dci-world-championships-prelims`,
    `${y}-dci-open-class-world-championship-prelims`,
    `${y}-dci-world-championships-open-class-championship-prelims`
  ];
}
function roundOrder(placement) {
  const p=Number(placement||0);
  if(p>0&&p<=12) return ['Finals','Semifinals','Prelims'];
  if(p>12&&p<=25) return ['Semifinals','Prelims','Finals'];
  if(p>25) return ['Prelims','Semifinals','Finals'];
  return ['Finals','Semifinals','Prelims'];
}
function parseDciPage(html,organization,round,url) {
  const $=cheerio.load(html), matches=[];
  $('tr').each((_i,tr)=>{
    const cells=$(tr).find('th,td').map((_j,cell)=>cleanText($(cell).text())).get().filter(Boolean);
    if(cells.length<3) return;
    const place=cells[0].match(/^([0-9]{1,3})(?:st|nd|rd|th)?\.?$/i);
    if(!place) return;
    const orgIndex=cells.findIndex((cell,i)=>i>0&&sameOrganization(cell,organization));
    if(orgIndex<0) return;
    let score=null;
    for(let i=orgIndex+1;i<cells.length;i++) {
      const m=cells[i].match(/\b([0-9]{1,3}\.[0-9]{2,3})\b/);
      if(m){score=Number(m[1]);break;}
    }
    matches.push({placement:Number(place[1]),final_score:Number.isFinite(score)?score:null,championship_round:round,source_url:url,source_label:'Drum Corps International'});
  });
  return matches.length?matches[matches.length-1]:null;
}
async function fetchDciRound(organization,year,round) {
  const candidates=dciSlugCandidates(year,round).map(slug=>`${DCI_BASE}/${slug}/`);
  const results=await Promise.allSettled(candidates.map(async url=>({url,html:await fetchText(url,6500)})));
  for(const result of results) {
    if(result.status!=='fulfilled') continue;
    const parsed=parseDciPage(result.value.html,organization,round,result.value.url);
    if(parsed) return parsed;
  }
  return null;
}
async function fetchDciPlacement(organization,year,hint=null) {
  if(process.env.DCI_PERMISSION_CONFIRMED!=='true') return null;
  for(const round of roundOrder(hint)) {
    const found=await fetchDciRound(organization,year,round);
    if(found) return found;
  }
  return null;
}
async function sourceId(pool,name,url,permission='research_only',notes='') {
  const q=await pool.query(`INSERT INTO data_sources(source_name,source_url,source_type,permission_status,attribution,notes)
    VALUES($1,$2,'automated_historical_sync',$3,$1,$4)
    ON CONFLICT DO NOTHING RETURNING id`,[name,url,permission,notes]);
  if(q.rowCount) return q.rows[0].id;
  const old=await pool.query('SELECT id FROM data_sources WHERE source_url=$1 ORDER BY id LIMIT 1',[url]);
  return old.rows[0]?.id||null;
}
async function stageOne(pool,type,rows,sourceIdValue,filename) {
  if(!rows.length) return {accepted_rows:0,rejected_rows:0};
  return stageRows(pool,{filename,type,rows,sourceId:sourceIdValue});
}
async function syncOrganizationSeason(pool,org,year,ids) {
  const wiki=await fetchWikipediaHistory(org.name,year);
  const dci=org.activity==='DCI'?await fetchDciPlacement(org.name,year,wiki?.placement):null;
  const placement=dci?.placement??wiki?.placement??null;
  const score=dci?.final_score??wiki?.final_score??null;
  const round=dci?.championship_round??wiki?.championship_round??(placement&&placement<=12?'Finals':placement&&placement<=25?'Semifinals':placement?'Prelims':null);
  let staged=0;
  const productionRows=[];
  if(wiki?.show_title) productionRows.push({
    activity:org.activity,organization:org.name,season:year,title:wiki.show_title,
    source_url:wiki.source_url,evidence_quote:`${year}: ${wiki.show_title}`,confidence:0.9
  });
  const p=await stageOne(pool,'productions',productionRows,ids.wikipedia,`Wikipedia ${org.name} ${year} production`);
  staged+=p.accepted_rows;
  const repertoireRows=(wiki?.repertoire||[]).map(work_title=>({
    activity:org.activity,organization:org.name,season:year,work_title,
    source_url:wiki.source_url,evidence_quote:work_title,confidence:0.85
  }));
  const rr=await stageOne(pool,'repertoire',repertoireRows,ids.wikipedia,`Wikipedia ${org.name} ${year} repertoire`);
  staged+=rr.accepted_rows;

  if(score!=null) {
    const competition='DCI World Championships';
    const comp=await stageOne(pool,'competitions',[{
      activity:'DCI',name:competition,season:year,source_url:dci?.source_url||wiki?.source_url,
      evidence_quote:`${year} ${competition}`,confidence:0.9
    }],dci?.source_url?ids.dci:ids.wikipedia,`DCI ${year} championship competition`);
    staged+=comp.accepted_rows;
    const result=await stageOne(pool,'results',[{
      activity:'DCI',competition,organization:org.name,season:year,
      score,placement,round_name:round||'Championship',source_url:dci?.source_url||wiki?.source_url,
      evidence_quote:`${org.name}: ${placement??'placement unavailable'}, ${score.toFixed(3)}`,
      confidence:dci?0.98:0.78
    }],dci?.source_url?ids.dci:ids.wikipedia,`DCI ${org.name} ${year} championship result`);
    staged+=result.accepted_rows;
  }
  return {organization:org.name,year,wikipedia:!!wiki,dci:!!dci,staged};
}

async function runHistoricalSync(pool,{activity='DCI',fromYear=1972,toYear=new Date().getUTCFullYear(),limit=10}={}) {
  const a=Number(fromYear),b=Number(toYear),max=Math.max(1,Math.min(100,Number(limit)||10));
  if(!['DCI','BOA'].includes(activity)) throw new Error('Choose DCI or BOA.');
  if(!Number.isInteger(a)||!Number.isInteger(b)||a<1950||b<a||b-a>60) throw new Error('Invalid season range.');
  const summary={activity,organizations:0,discovery:null,seasons_checked:0,wikipedia_hits:0,dci_hits:0,records_staged:0,errors:[]};
  // Discover organizations before looking up seasons, including on a brand-new GEM database.
  try { summary.discovery=await discoverOrganizations(pool,activity); summary.errors.push(...summary.discovery.errors); }
  catch(e) { summary.errors.push(`Organization discovery: ${String(e.message).slice(0,180)}`); }
  const wikiId=await sourceId(pool,'Wikipedia','https://en.wikipedia.org/','research_only','Wikipedia API; factual fields only. Attribute the source article and respect CC BY-SA for any adapted text.');
  const dciId=await sourceId(pool,'Drum Corps International Scores','https://www.dci.org/scores/final-scores/','blocked_pending_permission','Pressboxd-style score-page lookup. Enable only after written permission for GEM collection and reuse.');
  const orgs=(await pool.query(`SELECT * FROM organizations WHERE activity=$1 ORDER BY name LIMIT $2`,[activity,max])).rows;
  summary.organizations=orgs.length;
  for(const org of orgs) {
    const first=Math.max(a,Number(org.first_season)||a);
    const last=Math.min(b,Number(org.last_season)||b);
    for(let year=first;year<=last;year++) {
      try {
        const result=await syncOrganizationSeason(pool,org,year,{wikipedia:wikiId,dci:dciId});
        summary.seasons_checked++;
        if(result.wikipedia) summary.wikipedia_hits++;
        if(result.dci) summary.dci_hits++;
        summary.records_staged+=result.staged;
      } catch(e) {
        summary.errors.push(`${org.name} ${year}: ${String(e.message).slice(0,180)}`);
      }
      await sleep(Math.max(800,Number(process.env.GEM_CRAWL_DELAY_MS)||1800));
    }
  }
  return summary;
}
module.exports={runHistoricalSync,fetchWikipediaHistory,fetchDciPlacement,parseWikipediaYear,parseDciPage};
