import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

test('MongoDB report, match upsert, and job CRUD integration', { skip: !process.env.MONGODB_TEST_URI }, async t => {
  const uri=new URL(process.env.MONGODB_TEST_URI);uri.pathname=`/lfd_audit_${randomUUID().replaceAll('-','')}`;
  const previous=process.env.NODE_ENV;process.env.NODE_ENV='production';
  let mongoose;
  try {
    const db=await import('../server/db.js');mongoose=(await import('mongoose')).default;
    await db.connectDb(uri.toString());
    const user=await db.insert('users',{name:'Audit User',email:`audit-${randomUUID()}@example.invalid`,passwordHash:'test'});
    const lost=await db.insert('reports',{kind:'lost',userId:String(user._id),itemName:'Backpack',category:'Bags',description:'Black pack',location:'Campus library',date:new Date(),status:'active',matchingRevision:1});
    const found=await db.insert('reports',{kind:'found',userId:String(user._id),itemName:'Backpack',category:'Bags',description:'Black pack',location:'Campus library',date:new Date(),status:'active',matchingRevision:1});
    await db.update('reports',String(lost._id),{description:'Black backpack'});
    assert.equal((await db.findById('reports',String(lost._id))).description,'Black backpack');
    const match={lostId:String(lost._id),foundId:String(found._id),signals:{text:1},score:90,status:'potential'};
    await db.upsertMatch(match);await db.upsertMatch({...match,score:91});
    assert.equal((await db.all('matches')).filter(x=>x.lostId===String(lost._id)&&x.foundId===String(found._id)).length,1);
    assert.equal((await db.findOne('matches',{lostId:String(lost._id),foundId:String(found._id)})).score,91);
    const claimResult=await db.createClaimIfAbsent({matchId:'audit-match',lostId:String(lost._id),foundId:String(found._id),claimantUserId:String(user._id),finderUserId:'finder',status:'pending',questionCount:2});
    assert.equal(claimResult.created,true);
    assert.equal((await db.createClaimIfAbsent({matchId:'audit-match',lostId:String(lost._id),foundId:String(found._id),claimantUserId:String(user._id),finderUserId:'finder',status:'pending',questionCount:2})).created,false);
    const question=await db.insert('verificationQuestions',{claimId:String(claimResult.claim._id),index:0,question:'Describe one detail you remember.',status:'open',attemptCount:0});
    await db.insert('verificationAttempts',{claimId:String(claimResult.claim._id),questionId:String(question._id),claimantUserId:String(user._id),answer:'A tiny dent',interpretation:'supported',accepted:true});
    await db.insert('verificationAuditLogs',{claimId:String(claimResult.claim._id),actorUserId:String(user._id),action:'answer_recorded',metadata:{attempt:1}});
    assert.equal((await db.all('verificationQuestions')).filter(x=>x.claimId===String(claimResult.claim._id)).length,1);
    assert.equal((await db.all('verificationAttempts')).filter(x=>x.claimId===String(claimResult.claim._id)).length,1);
    assert.equal((await db.all('verificationAuditLogs')).filter(x=>x.claimId===String(claimResult.claim._id)).length,1);
    await db.closeDb();await db.connectDb(uri.toString());
    assert.equal((await db.findById('claims',String(claimResult.claim._id))).status,'pending');
    assert.equal((await db.all('verificationQuestions')).filter(x=>x.claimId===String(claimResult.claim._id)).length,1);
    const jobA=await db.enqueueMatchJob(String(lost._id),1),jobB=await db.enqueueMatchJob(String(lost._id),1);
    assert.equal(String(jobA._id),String(jobB._id));
    const geminiKey=process.env.GEMINI_API_KEY;delete process.env.GEMINI_API_KEY;
    try{const{drainMatchJobs}=await import('../server/jobs.js');await drainMatchJobs();await drainMatchJobs();}
    finally{if(geminiKey!==undefined)process.env.GEMINI_API_KEY=geminiKey;}
    assert.equal((await db.findById('jobs',String(jobA._id))).status,'done');
    assert.equal((await db.all('matches')).filter(x=>x.lostId===String(lost._id)&&x.foundId===String(found._id)).length,1);
    const retryJob=await db.enqueueMatchJob(String(found._id),1),claimedRetry=await db.claimMatchJob();
    assert.equal(String(claimedRetry._id),String(retryJob._id));
    await db.failMatchJob(claimedRetry,new Error('temporary integration failure'));
    let failed=await db.findById('jobs',String(retryJob._id));assert.equal(failed.attempts,1);assert.equal(failed.status,'queued');
    await db.update('jobs',String(retryJob._id),{nextRunAt:new Date(Date.now()-1000)});
    const geminiKeyForRetry=process.env.GEMINI_API_KEY;delete process.env.GEMINI_API_KEY;
    try{const{drainMatchJobs}=await import('../server/jobs.js');await drainMatchJobs();}
    finally{if(geminiKeyForRetry!==undefined)process.env.GEMINI_API_KEY=geminiKeyForRetry;}
    assert.equal((await db.findById('jobs',String(retryJob._id))).status,'done');
  } finally {
    if(mongoose?.connection?.readyState){await mongoose.connection.dropDatabase();await mongoose.disconnect();}
    if(previous===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous;
  }
});

test('Gemini model performs a LangChain tool-selection call', { skip: !process.env.GEMINI_API_KEY }, async () => {
  const [{ChatGoogleGenerativeAI},{tool},{z}]=await Promise.all([import('@langchain/google-genai'),import('@langchain/core/tools'),import('zod')]);
  const select=tool(async({action})=>({selected:action}),{name:'select_report_action',description:'Choose the report action requested by the user.',schema:z.object({action:z.enum(['search_matches','request_more_details'])})});
  const model=new ChatGoogleGenerativeAI({model:process.env.GEMINI_MODEL||'gemini-3.5-flash',apiKey:process.env.GEMINI_API_KEY,temperature:0}).bindTools([select]);
  const response=await model.invoke('Call select_report_action with action search_matches. Do not answer in text.');
  assert.equal(response.tool_calls?.[0]?.name,'select_report_action');
  assert.equal(response.tool_calls?.[0]?.args?.action,'search_matches');
});

test('Gemini interprets a natural-language ownership answer without returning the clue', { skip: !process.env.GEMINI_API_KEY }, async () => {
  const {interpretOwnershipAnswer,generateOwnershipQuestion}=await import('../server/ownership.js');
  const clue='a narrow crescent scratch on the underside';
  const question=await generateOwnershipQuestion(clue,0);
  assert.match(question,/[?]$/);
  assert.equal(/crescent|scratch|underside/i.test(question),false);
  const result=await interpretOwnershipAnswer(clue,'There is a thin moon shaped mark on the bottom.');
  assert.equal(result.kind,'supported');
  assert.ok(result.confidence>=.82);
  assert.equal(Object.hasOwn(result,'clue'),false);
});
