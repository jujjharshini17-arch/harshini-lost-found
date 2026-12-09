import { all,claimMatchJob,enqueueMatchJob,failMatchJob,findById,finishMatchJob } from './db.js';
import { rematch } from './matching.js';
import { update } from './db.js';
import { enrichReport } from './ai.js';

let draining=false;
export async function reconcileMatchJobs(){const reports=await all('reports');for(const report of reports)await enqueueMatchJob(String(report._id),Number(report.matchingRevision)||1);}
export async function drainMatchJobs({maxAttempts=6}={}){if(draining)return;draining=true;try{for(;;){const job=await claimMatchJob();if(!job)break;try{let report=await findById('reports',job.reportId);if(report&&(Number(report.matchingRevision)||1)===Number(job.revision)){const enriched=await enrichReport(report);if(Object.keys(enriched).length){report=await update('reports',report._id,enriched);}await rematch(report);}await finishMatchJob(job._id);}catch(error){await failMatchJob(job,error,maxAttempts);console.error(`Match job ${job.jobKey} failed (attempt ${(job.attempts||0)+1}):`,error.message);}}}finally{draining=false;}}
export function startMatchWorker({pollMs=1000,sweepMs=30000}={}){let lastSweep=0;const tick=async()=>{try{if(Date.now()-lastSweep>=sweepMs){await reconcileMatchJobs();lastSweep=Date.now();}await drainMatchJobs();}catch(error){console.error('Match worker cycle failed:',error.message);}};void tick();const timer=setInterval(()=>void tick(),pollMs);timer.unref?.();return()=>clearInterval(timer);}
