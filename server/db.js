import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
const dataDir = () => path.resolve(process.env.LFD_DATA_DIR||'server/data');
const collectionNames = ['users','reports','matches','tasks','jobs','claims','verificationQuestions','verificationAttempts','verificationAuditLogs'];
const defaults = Object.fromEntries(collectionNames.map(k=>[k,[]]));
const saveQueues = new Map();
let mongo = false;
const models = {};
const schemas = {
  users: new mongoose.Schema({ name:String,email:{type:String,unique:true},passwordHash:String,role:{type:String,default:'user'},createdAt:{type:Date,default:Date.now} }),
  reports: new mongoose.Schema({ kind:String,userId:String,itemName:String,category:String,description:String,color:String,brand:String,material:String,distinguishing:String,location:String,locationGeo:{lat:Number,lng:Number},date:Date,images:[String],hiddenClues:[String],visualFingerprint:Object,textEmbedding:[Number],matchingRevision:{type:Number,default:1},status:{type:String,default:'active'},createdAt:{type:Date,default:Date.now} }),
  matches: new mongoose.Schema({ lostId:String,foundId:String,signals:Object,score:Number,explanation:[String],status:{type:String,default:'potential'},updatedAt:{type:Date,default:Date.now} }),
  tasks: new mongoose.Schema({ type:String,reportId:String,status:String,action:String,details:Object,createdAt:{type:Date,default:Date.now} }),
  jobs: new mongoose.Schema({ jobKey:{type:String,unique:true},reportId:String,revision:Number,status:{type:String,default:'queued'},attempts:{type:Number,default:0},nextRunAt:{type:Date,default:Date.now},leaseUntil:Date,lastError:String,createdAt:{type:Date,default:Date.now},updatedAt:Date }),
  claims: new mongoose.Schema({ matchId:String,lostId:String,foundId:String,claimantUserId:String,finderUserId:String,status:{type:String,default:'pending'},currentQuestionId:String,questionCount:Number,verificationLockUntil:Date,reviewReason:String,completedAt:Date,createdAt:{type:Date,default:Date.now},updatedAt:Date }),
  verificationQuestions: new mongoose.Schema({claimId:String,index:Number,question:String,status:{type:String,default:'open'},attemptCount:{type:Number,default:0},createdAt:{type:Date,default:Date.now},updatedAt:Date}),
  verificationAttempts: new mongoose.Schema({claimId:String,questionId:String,claimantUserId:String,answer:String,interpretation:String,accepted:Boolean,createdAt:{type:Date,default:Date.now}}),
  verificationAuditLogs: new mongoose.Schema({claimId:String,actorUserId:String,action:String,metadata:Object,createdAt:{type:Date,default:Date.now}})
};
schemas.matches.index({lostId:1,foundId:1},{unique:true});
schemas.claims.index({matchId:1,claimantUserId:1},{unique:true});
schemas.claims.index({foundId:1,claimantUserId:1},{unique:true,partialFilterExpression:{foundId:{$type:'string'}}});
schemas.verificationQuestions.index({claimId:1,index:1},{unique:true});
export function isValidRecordId(id){if(mongo)return mongoose.isValidObjectId(String(id||''));return typeof id==='string'&&id.trim().length>0;}
export async function connectDb(uri) {
  if(uri){ try { await mongoose.connect(uri,{serverSelectionTimeoutMS:3000}); for(const [k,s] of Object.entries(schemas)) models[k]=mongoose.models[k]||mongoose.model(k,s); await Promise.all(Object.values(models).map(model=>model.init())); mongo=true; console.log('MongoDB connected'); return; } catch(e){ console.warn('MongoDB unavailable:',e.message);if(process.env.NODE_ENV==='production')throw e; } }
  else if(process.env.NODE_ENV==='production')throw new Error('Production requires MONGODB_URI; local JSON storage is development-only.');
  const dir=dataDir();
  await fs.mkdir(dir,{recursive:true});
  for(const k of collectionNames){defaults[k]=[]; try { defaults[k]=JSON.parse(await fs.readFile(path.join(dir,`${k}.json`),'utf8')); } catch { await save(k); }}
  console.log('Using local JSON persistence (development mode).');
}
export async function closeDb(){await Promise.all([...saveQueues.values()].map(p=>p.catch(()=>{})));if(mongoose.connection.readyState)await mongoose.disconnect();mongo=false;}
export async function acquireClaimAnswer(claimId,questionId,leaseMs=120000){const now=new Date(),until=new Date(now.getTime()+leaseMs);if(mongo){if(!isValidRecordId(claimId))return null;return models.claims.findOneAndUpdate({_id:claimId,status:'verification_in_progress',currentQuestionId:String(questionId),$or:[{verificationLockUntil:null},{verificationLockUntil:{$exists:false}},{verificationLockUntil:{$lt:now}}]},{$set:{verificationLockUntil:until,updatedAt:now}},{returnDocument:'after'}).lean();}const claim=defaults.claims.find(c=>String(c._id)===String(claimId)&&c.status==='verification_in_progress'&&String(c.currentQuestionId)===String(questionId)&&(!c.verificationLockUntil||new Date(c.verificationLockUntil)<now));if(!claim)return null;claim.verificationLockUntil=until.toISOString();claim.updatedAt=now.toISOString();await save('claims');return claim;}
export async function releaseClaimAnswer(claimId){if(mongo){if(!isValidRecordId(claimId))return null;return models.claims.findByIdAndUpdate(claimId,{$set:{verificationLockUntil:null,updatedAt:new Date()}},{returnDocument:'after'}).lean();}const claim=defaults.claims.find(c=>String(c._id)===String(claimId));if(!claim)return null;claim.verificationLockUntil=null;claim.updatedAt=new Date().toISOString();await save('claims');return claim;}
export async function createClaimIfAbsent(input){
  const matchId=String(input.matchId),claimantUserId=String(input.claimantUserId),foundId=input.foundId!==undefined?String(input.foundId):undefined;
  if(mongo){
    const query=foundId?{$or:[{matchId,claimantUserId},{foundId,claimantUserId}]}:{matchId,claimantUserId};
    const prior=await models.claims.findOne(query).lean();
    if(prior)return{claim:prior,created:false};
    try{const created=await models.claims.create({...input,matchId,claimantUserId,...(foundId?{foundId}:{})});return{claim:created.toObject(),created:true};}
    catch(error){if(error?.code===11000)return{claim:await models.claims.findOne(query).lean(),created:false};throw error;}
  }
  const prior=defaults.claims.find(c=>(c.matchId===matchId&&c.claimantUserId===claimantUserId)||(foundId&&c.foundId===foundId&&c.claimantUserId===claimantUserId));
  if(prior)return{claim:prior,created:false};
  const claim={_id:crypto.randomUUID(),createdAt:new Date().toISOString(),...input,matchId,claimantUserId,...(foundId?{foundId}:{})};
  defaults.claims.push(claim);await save('claims');return{claim,created:true};
}
export async function all(k){ return mongo?models[k].find().lean():defaults[k]; }
export async function findById(k,id){ if(mongo){if(!isValidRecordId(id))return null;return models[k].findById(id).lean();} return defaults[k].find(x=>String(x._id)===String(id))||null; }
export async function findOne(k,query){ if(mongo)return models[k].findOne(query).lean(); return defaults[k].find(x=>Object.entries(query).every(([a,b])=>x[a]===b))||null; }
export async function insert(k,obj){ if(mongo){const doc=await models[k].create(obj);return doc.toObject()} const item={_id:crypto.randomUUID(),createdAt:new Date().toISOString(),...obj}; defaults[k].push(item);await save(k);return item; }
export async function update(k,id,patch){ if(mongo){if(!isValidRecordId(id))return null;return models[k].findByIdAndUpdate(id,patch,{returnDocument:'after'}).lean();}const i=defaults[k].findIndex(x=>String(x._id)===String(id));if(i<0)return null;defaults[k][i]={...defaults[k][i],...patch};await save(k);return defaults[k][i]; }
export async function deleteById(k,id){ if(mongo){if(!isValidRecordId(id))return false;const r=await models[k].findByIdAndDelete(id);return Boolean(r);}const i=defaults[k].findIndex(x=>String(x._id)===String(id));if(i<0)return false;defaults[k].splice(i,1);await save(k);return true; }
export async function upsertMatch(match){if(mongo)return models.matches.findOneAndUpdate({lostId:match.lostId,foundId:match.foundId},{$set:match},{upsert:true,returnDocument:'after',setDefaultsOnInsert:true}).lean();const i=defaults.matches.findIndex(x=>x.lostId===match.lostId&&x.foundId===match.foundId);if(i<0){const item={_id:crypto.randomUUID(),createdAt:new Date().toISOString(),...match};defaults.matches.push(item);await save('matches');return item;}defaults.matches[i]={...defaults.matches[i],...match};await save('matches');return defaults.matches[i];}
export async function enqueueMatchJob(reportId,revision){const jobKey=`match:${reportId}:${revision}`;if(mongo)return models.jobs.findOneAndUpdate({jobKey},{$setOnInsert:{jobKey,reportId:String(reportId),revision,status:'queued',attempts:0,nextRunAt:new Date(),createdAt:new Date()}},{upsert:true,returnDocument:'after'}).lean();let job=defaults.jobs.find(x=>x.jobKey===jobKey);if(!job){job={_id:crypto.randomUUID(),jobKey,reportId:String(reportId),revision,status:'queued',attempts:0,nextRunAt:new Date().toISOString(),createdAt:new Date().toISOString()};defaults.jobs.push(job);await save('jobs');}return job;}
export async function claimMatchJob(leaseMs=60000){const now=new Date();if(mongo)return models.jobs.findOneAndUpdate({$or:[{status:'queued',nextRunAt:{$lte:now}},{status:'processing',leaseUntil:{$lt:now}}]},{$set:{status:'processing',leaseUntil:new Date(now.getTime()+leaseMs),updatedAt:now}},{sort:{createdAt:1},returnDocument:'after'}).lean();const job=defaults.jobs.filter(x=>(x.status==='queued'&&new Date(x.nextRunAt)<=now)||(x.status==='processing'&&new Date(x.leaseUntil)<now)).sort((a,b)=>new Date(a.createdAt)-new Date(b.createdAt))[0];if(!job)return null;Object.assign(job,{status:'processing',leaseUntil:new Date(now.getTime()+leaseMs).toISOString(),updatedAt:now.toISOString()});await save('jobs');return job;}
export async function finishMatchJob(id){return update('jobs',id,{status:'done',leaseUntil:null,lastError:null,updatedAt:new Date()});}
export async function failMatchJob(job,error,maxAttempts=6){const attempts=(job.attempts||0)+1,failed=attempts>=maxAttempts,delay=Math.min(300000,1000*2**attempts);return update('jobs',job._id,{attempts,status:failed?'failed':'queued',nextRunAt:new Date(Date.now()+delay),leaseUntil:null,lastError:String(error?.message||error).slice(0,500),updatedAt:new Date()});}
export async function updateMatchesForReport(reportId,status){if(mongo)return models.matches.updateMany({$or:[{lostId:String(reportId)},{foundId:String(reportId)}]},{$set:{status,updatedAt:new Date()}});let changed=0;for(const m of defaults.matches)if(m.lostId===String(reportId)||m.foundId===String(reportId)){m.status=status;m.updatedAt=new Date().toISOString();changed++;}if(changed)await save('matches');return{modifiedCount:changed};}
async function save(k){
  const prev=saveQueues.get(k)||Promise.resolve();
  const next=prev.catch(()=>{}).then(async()=>{
    const dir=dataDir(),target=path.join(dir,`${k}.json`),tmp=path.join(dir,`${k}.${crypto.randomUUID()}.tmp`);
    await fs.mkdir(dir,{recursive:true});
    await fs.writeFile(tmp,JSON.stringify(defaults[k],null,2));
    try{await fs.rename(tmp,target);}catch{await fs.writeFile(target,JSON.stringify(defaults[k],null,2));await fs.unlink(tmp).catch(()=>{});}
  });
  saveQueues.set(k,next);
  return next;
}
