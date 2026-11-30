const {ensureSeedSources,startResearch,runResearchJob}=require('./research');
let running=false;
function startScheduler(pool){
 const minutes=Math.max(60,Number(process.env.SYNC_INTERVAL_MINUTES||360));
 const enabled=process.env.GEM_AUTO_RESEARCH!=='false';
 console.log(`[GEM research] Automatic research ${enabled?'enabled':'disabled'}; interval ${minutes} minutes.`);
 if(!enabled)return;
 const run=async()=>{
  if(running){console.log('[GEM research] Previous research cycle still running; skipping.');return;}
  running=true;
  try{
   await ensureSeedSources(pool);
   const job=await startResearch(pool,{activity:'ALL',maxPages:Number(process.env.GEM_RESEARCH_MAX_PAGES||40),query:null});
   console.log(`[GEM research] Started scheduled job #${job.id}.`);
   await runResearchJob(pool,job.id);
   console.log(`[GEM research] Finished scheduled job #${job.id}.`);
  }catch(e){console.error('[GEM research] Scheduled run failed:',e.message);}finally{running=false;}
 };
 // First automatic pass after startup, then at the configured interval.
 setTimeout(run,15000);
 setInterval(run,minutes*60*1000);
}
module.exports={startScheduler};
