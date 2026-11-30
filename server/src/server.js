require('dotenv').config();
const express=require('express');
const helmet=require('helmet');
const multer=require('multer');
const fs=require('node:fs');
const path=require('node:path');
const {Pool}=require('pg');
const {stageRows,parseUpload,TYPES,approveStaged}=require('./importer');
const {startScheduler}=require('./scheduler');
const {ensureSeedSources,startResearch,runResearchJob,SEEDS}=require('./research');
const {runHistoricalSync}=require('./historical_sync');
const {discoverOrganizations}=require('./organization_discovery');
if(!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.NODE_ENV==='production'?{rejectUnauthorized:false}:false,max:10});
const app=express(); const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:15*1024*1024,files:1}});
app.use(helmet({contentSecurityPolicy:false}));app.use(express.json({limit:'2mb'}));app.use(express.static(path.join(__dirname,'../public')));
async function migrate(){for(const file of ['001_initial.sql','002_research.sql','003_historical_sync.sql']){const sql=fs.readFileSync(path.join(__dirname,'../migrations',file),'utf8');await pool.query(sql);}}
function admin(req,res,next){const expected=process.env.ADMIN_API_KEY;if(!expected)return res.status(503).json({error:'Set ADMIN_API_KEY before using admin endpoints.'});const got=req.get('x-gem-admin-key');if(got!==expected)return res.status(401).json({error:'Unauthorized'});next();}
app.get('/health',async(_req,res)=>{try{await pool.query('SELECT 1');res.json({ok:true,database:'ready'});}catch(e){res.status(503).json({ok:false,error:e.message});}});
app.get('/api/status',admin,async(_req,res)=>{const q=await pool.query(`SELECT (SELECT count(*) FROM organizations) organizations,(SELECT count(*) FROM people) people,(SELECT count(*) FROM productions) productions,(SELECT count(*) FROM results) results,(SELECT count(*) FROM staged_records WHERE status='pending') pending_review,(SELECT count(*) FROM staged_records WHERE status='duplicate') possible_duplicates`);res.json(q.rows[0]);});
app.get('/api/admin/research/sources',admin,async(_req,res)=>{await ensureSeedSources(pool);const q=await pool.query('SELECT * FROM research_sources ORDER BY activity,source_name');res.json(q.rows);});
app.get('/api/admin/research/jobs',admin,async(_req,res)=>{const q=await pool.query('SELECT * FROM research_jobs ORDER BY id DESC LIMIT 30');res.json(q.rows);});
app.post('/api/admin/research/sources/:id',admin,async(req,res)=>{const {enabled,permission_status}=req.body;const allowed=['research_only','review_required','blocked_pending_permission'];if(permission_status&&!allowed.includes(permission_status))return res.status(400).json({error:'Invalid permission status.'});const q=await pool.query('UPDATE research_sources SET enabled=COALESCE($1,enabled),permission_status=COALESCE($2,permission_status) WHERE id=$3 RETURNING *',[typeof enabled==='boolean'?enabled:null,permission_status||null,req.params.id]);if(!q.rowCount)return res.status(404).json({error:'Source not found.'});res.json(q.rows[0]);});
let researchRunning=false;
app.post('/api/admin/research/start',admin,async(req,res)=>{if(researchRunning)return res.status(409).json({error:'A research job is already running.'});const activity=['ALL','DCI','BOA'].includes(req.body.activity)?req.body.activity:'ALL';const maxPages=Math.min(200,Math.max(1,Number(req.body.max_pages)||30));const job=await startResearch(pool,{activity,maxPages,query:String(req.body.query||'').slice(0,300)||null});researchRunning=true;res.status(202).json({ok:true,job});runResearchJob(pool,job.id).catch(e=>console.error('[GEM research]',e.message)).finally(()=>{researchRunning=false;});});
app.get('/api/admin/research/config',admin,(_req,res)=>res.json({search_configured:false,extraction_configured:false,model:'Pressboxd-style native Node.js parsers',seeds:SEEDS.map(s=>({activity:s.activity,name:s.name,url:s.url,permission:s.permission}))}));
let historicalSyncRunning=false;
app.post('/api/admin/historical-sync/start',admin,async(req,res)=>{
 if(historicalSyncRunning)return res.status(409).json({error:'A historical sync is already running.'});
 const activity=['DCI','BOA'].includes(req.body.activity)?req.body.activity:'DCI';
 const fromYear=Number(req.body.from_year)||1972;
 const toYear=Number(req.body.to_year)||new Date().getUTCFullYear();
 const limit=Math.min(100,Math.max(1,Number(req.body.organization_limit)||10));
 const run=(await pool.query(`INSERT INTO historical_sync_runs(activity,from_year,to_year,organization_limit,status) VALUES($1,$2,$3,$4,'running') RETURNING *`,[activity,fromYear,toYear,limit])).rows[0];
 historicalSyncRunning=true;
 res.status(202).json({ok:true,run});
 runHistoricalSync(pool,{activity,fromYear,toYear,limit})
  .then(async summary=>{await pool.query(`UPDATE historical_sync_runs SET status='completed',summary=$2::jsonb,finished_at=now() WHERE id=$1`,[run.id,JSON.stringify(summary)]);})
  .catch(async e=>{await pool.query(`UPDATE historical_sync_runs SET status='failed',error_message=$2,finished_at=now() WHERE id=$1`,[run.id,String(e.message).slice(0,1000)]).catch(()=>{});})
  .finally(()=>{historicalSyncRunning=false;});
});
app.post('/api/admin/organizations/discover',admin,async(req,res)=>{try{const activity=['DCI','BOA'].includes(req.body.activity)?req.body.activity:'DCI';const summary=await discoverOrganizations(pool,activity);res.json(summary);}catch(e){res.status(500).json({error:String(e.message||e)});}});
app.get('/api/admin/historical-sync/runs',admin,async(_req,res)=>{const q=await pool.query('SELECT * FROM historical_sync_runs ORDER BY id DESC LIMIT 20');res.json(q.rows);});
app.get('/api/admin/batches',admin,async(_req,res)=>{const q=await pool.query('SELECT * FROM import_batches ORDER BY id DESC LIMIT 50');res.json(q.rows);});
app.get('/api/admin/staging',admin,async(req,res)=>{const status=req.query.status||'pending';const q=await pool.query(`SELECT s.*,b.filename,b.data_type FROM staged_records s JOIN import_batches b ON b.id=s.batch_id WHERE s.status=$1 ORDER BY s.id LIMIT 200`,[status]);res.json(q.rows);});
app.post('/api/admin/import',admin,upload.single('file'),async(req,res)=>{try{if(!req.file)return res.status(400).json({error:'Choose a CSV or JSON file.'});const type=String(req.body.data_type||'');if(!TYPES.has(type))return res.status(400).json({error:`data_type must be one of ${[...TYPES].join(', ')}`});const rows=parseUpload(req.file.buffer,req.file.originalname,type);if(!Array.isArray(rows))return res.status(400).json({error:'JSON file must contain an array or a {"records":[]} object.'});const result=await stageRows(pool,{filename:req.file.originalname,type,rows,sourceId:req.body.source_id||null});res.status(201).json(result);}catch(e){res.status(400).json({error:e.message});}});
app.post('/api/admin/staging/:id/approve',admin,async(req,res)=>{try{res.json(await approveStaged(pool,req.params.id,req.body.reviewer||'admin'));}catch(e){res.status(400).json({error:e.message});}});
app.post('/api/admin/staging/:id/reject',admin,async(req,res)=>{const q=await pool.query("UPDATE staged_records SET status='rejected',reviewed_by=$1,reviewed_at=now() WHERE id=$2 AND status='pending' RETURNING id",[req.body.reviewer||'admin',req.params.id]);if(!q.rowCount)return res.status(404).json({error:'Pending record not found'});res.json({ok:true});});
app.post('/api/admin/sources',admin,async(req,res)=>{const {source_name,source_url,source_type='manual',permission_status='unknown',attribution,notes}=req.body;if(!source_name)return res.status(400).json({error:'source_name is required'});const q=await pool.query('INSERT INTO data_sources(source_name,source_url,source_type,permission_status,attribution,notes) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[source_name,source_url||null,source_type,permission_status,attribution||null,notes||null]);res.status(201).json(q.rows[0]);});
app.get('/api/admin/data-types',admin,(_req,res)=>res.json([...TYPES]));
app.use((err,_req,res,_next)=>{console.error(err);res.status(500).json({error:'Unexpected server error'});});
const port=Number(process.env.PORT||3000);
migrate().then(async()=>{await ensureSeedSources(pool);app.listen(port,'0.0.0.0',()=>{console.log(`GEM Data Platform listening on ${port}`);if(process.env.GEM_AUTO_RESEARCH==='true') startScheduler(pool);});}).catch(e=>{console.error('Database migration failed:',e);process.exit(1);});
