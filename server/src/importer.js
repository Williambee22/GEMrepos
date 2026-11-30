const crypto = require('node:crypto');
const { parse } = require('csv-parse/sync');

const TYPES = new Set(['organizations','people','productions','appointments','production_credits','repertoire','competitions','results']);
const required = {
 organizations:['activity','name'], people:['full_name'], productions:['activity','organization','season'],
 appointments:['activity','person','organization','role','start_season'], production_credits:['activity','person','organization','season','role'],
 repertoire:['activity','organization','season','work_title'], competitions:['activity','name','season'],
 results:['activity','competition','organization','season','score']
};
const clean = v => String(v ?? '').trim();
const norm = v => clean(v).toLocaleLowerCase('en-US').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
function validate(type,row){
 const errors=[];
 for(const key of required[type]) if(!clean(row[key])) errors.push(`Missing required field: ${key}`);
 if(row.activity && !['DCI','BOA'].includes(clean(row.activity).toUpperCase())) errors.push('activity must be DCI or BOA');
 for(const key of ['season','start_season','end_season','placement','score']) if(clean(row[key]) && !Number.isFinite(Number(row[key]))) errors.push(`${key} must be numeric`);
 if(row.start_season && row.end_season && Number(row.end_season)<Number(row.start_season)) errors.push('end_season cannot be earlier than start_season');
 return errors;
}
function keyFor(type,row){
 const vals={organizations:[row.activity,norm(row.name)],people:[norm(row.full_name)],productions:[norm(row.organization),row.season],appointments:[norm(row.person),norm(row.organization),norm(row.role),row.start_season],production_credits:[norm(row.person),norm(row.organization),row.season,norm(row.role)],repertoire:[norm(row.organization),row.season,norm(row.work_title),norm(row.composer)],competitions:[row.activity,norm(row.name),row.season,row.event_date],results:[row.activity,norm(row.competition),row.season,norm(row.organization),row.round_name]};
 return crypto.createHash('sha256').update(vals[type].join('|')).digest('hex');
}
async function stageRows(db,{filename,type,rows,sourceId}){
 if(!TYPES.has(type)) throw new Error(`Unsupported data_type. Choose: ${[...TYPES].join(', ')}`);
 const client=await db.connect();
 try{
  await client.query('BEGIN');
  const batch=(await client.query('INSERT INTO import_batches(filename,data_type,source_id,total_rows) VALUES($1,$2,$3,$4) RETURNING id',[filename,type,sourceId||null,rows.length])).rows[0];
  let accepted=0,rejected=0;
  for(let i=0;i<rows.length;i++){
   const row=Object.fromEntries(Object.entries(rows[i]).map(([k,v])=>[clean(k).toLowerCase(),typeof v==='string'?v.trim():v]));
   const errors=validate(type,row); const key=keyFor(type,row);
   const prior=await client.query('SELECT id FROM staged_records WHERE normalized_key=$1 AND status IN (\'pending\',\'approved\') ORDER BY id LIMIT 1',[key]);
   const status=errors.length?'rejected':prior.rowCount?'duplicate':'pending';
   await client.query('INSERT INTO staged_records(batch_id,row_number,payload,normalized_key,status,duplicate_of,validation_errors) VALUES($1,$2,$3,$4,$5,$6,$7)',[batch.id,i+2,row,key,status,prior.rows[0]?.id||null,JSON.stringify(errors)]);
   if(errors.length) rejected++; else accepted++;
  }
  await client.query('UPDATE import_batches SET accepted_rows=$1,rejected_rows=$2 WHERE id=$3',[accepted,rejected,batch.id]);
  await client.query('COMMIT'); return {batch_id:batch.id,total_rows:rows.length,accepted_rows:accepted,rejected_rows:rejected};
 }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
}
function parseUpload(buffer,filename,type){
 if(filename.toLowerCase().endsWith('.json')){const data=JSON.parse(buffer.toString('utf8'));return Array.isArray(data)?data:data.records;}
 return parse(buffer,{columns:true,skip_empty_lines:true,trim:true,bom:true,relax_column_count:false});
}
module.exports={TYPES,stageRows,parseUpload};
async function promoteRecord(client,type,row,sourceId){
 const activity=clean(row.activity).toUpperCase();
 const org=async()=>{const name=clean(row.organization);const n=norm(name);const q=await client.query(`INSERT INTO organizations(activity,name,normalized_name,organization_type,city,region,first_season,last_season) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(activity,normalized_name) DO UPDATE SET name=EXCLUDED.name,updated_at=now() RETURNING id`,[activity||'DCI',name,n,row.organization_type||null,row.city||null,row.region||null,row.first_season||null,row.last_season||null]);return q.rows[0].id;};
 const person=async(name)=>{const full=clean(name);const q=await client.query(`INSERT INTO people(full_name,normalized_name,identity_status) VALUES($1,$2,'unverified') ON CONFLICT DO NOTHING RETURNING id`,[full,norm(full)]);if(q.rowCount)return q.rows[0].id;const old=await client.query('SELECT id FROM people WHERE normalized_name=$1 ORDER BY id LIMIT 1',[norm(full)]);return old.rows[0].id;};
 if(type==='organizations'){await org();return;}
 if(type==='people'){await person(row.full_name);return;}
 if(type==='productions'){const oid=await org();await client.query('INSERT INTO productions(organization_id,season,title,description,verification_status) VALUES($1,$2,$3,$4,$5) ON CONFLICT(organization_id,season) DO UPDATE SET title=EXCLUDED.title,description=EXCLUDED.description',[oid,Number(row.season),row.title||null,row.description||null,row.verification_status||'unverified']);return;}
 if(type==='appointments'){const pid=await person(row.person);const oid=await org();await client.query(`INSERT INTO appointments(person_id,organization_id,role,start_season,end_season,is_current,verification_status,source_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(person_id,organization_id,role,start_season) DO UPDATE SET end_season=EXCLUDED.end_season,is_current=EXCLUDED.is_current`,[pid,oid,row.role,Number(row.start_season),row.end_season?Number(row.end_season):null,String(row.is_current).toLowerCase()==='true'||!row.end_season,row.verification_status||'unverified',sourceId]);return;}
 if(type==='production_credits'){const pid=await person(row.person);const oid=await org();const p=await client.query('SELECT id FROM productions WHERE organization_id=$1 AND season=$2',[oid,Number(row.season)]);if(!p.rowCount)throw new Error(`Production not found for ${row.organization} ${row.season}; import its production first.`);await client.query('INSERT INTO production_credits(production_id,person_id,role,verification_status,source_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(production_id,person_id,role) DO NOTHING',[p.rows[0].id,pid,row.role,row.verification_status||'unverified',sourceId]);return;}
 if(type==='repertoire'){const oid=await org();const p=await client.query('SELECT id FROM productions WHERE organization_id=$1 AND season=$2',[oid,Number(row.season)]);if(!p.rowCount)throw new Error(`Production not found for ${row.organization} ${row.season}; import its production first.`);await client.query('INSERT INTO repertoire(production_id,work_title,composer,arranger,source_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(production_id,work_title,composer) DO NOTHING',[p.rows[0].id,row.work_title,row.composer||null,row.arranger||null,sourceId]);return;}
 if(type==='competitions'){await client.query('INSERT INTO competitions(activity,name,season,event_date,city,region,source_id) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(activity,name,season,event_date) DO NOTHING',[activity,row.name,Number(row.season),row.event_date||null,row.city||null,row.region||null,sourceId]);return;}
 if(type==='results'){const oid=await org();const c=await client.query('SELECT id FROM competitions WHERE activity=$1 AND lower(name)=lower($2) AND season=$3 ORDER BY id LIMIT 1',[activity,row.competition,Number(row.season)]);if(!c.rowCount)throw new Error(`Competition not found: ${row.competition} ${row.season}; import competition first.`);await client.query('INSERT INTO results(competition_id,organization_id,division,placement,score,round_name,source_id,verification_status) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(competition_id,organization_id,round_name) DO UPDATE SET placement=EXCLUDED.placement,score=EXCLUDED.score',[c.rows[0].id,oid,row.division||null,row.placement||null,Number(row.score),row.round_name||'Finals',sourceId,row.verification_status||'unverified']);}
}
async function approveStaged(db,id,reviewer='admin'){
 const client=await db.connect();try{await client.query('BEGIN');const q=await client.query(`SELECT s.*,b.data_type,b.source_id FROM staged_records s JOIN import_batches b ON b.id=s.batch_id WHERE s.id=$1 AND s.status='pending' FOR UPDATE`,[id]);if(!q.rowCount)throw new Error('Pending record not found');const r=q.rows[0];await promoteRecord(client,r.data_type,r.payload,r.source_id);await client.query("UPDATE staged_records SET status='approved',reviewed_by=$1,reviewed_at=now() WHERE id=$2",[reviewer,id]);await client.query('COMMIT');return {ok:true,id:Number(id)};}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}}
module.exports.approveStaged=approveStaged;
