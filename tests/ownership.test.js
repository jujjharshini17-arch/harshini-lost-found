import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {
  applyInterpretationPolicy,
  canStartOwnershipClaim,
  canViewOwnershipClaim,
  compareOwnershipAnswer,
  failedAttemptDisposition,
  generateOwnershipQuestion,
  interpretOwnershipAnswer,
  serializeOwnershipClaim,
  sanitizeOwnershipQuestion
} from '../server/ownership.js';

test('correct objective ownership answers are compared deterministically',()=>{
  assert.equal(compareOwnershipAnswer('tiny dent under the handle','There is a tiny dent under the handle').kind,'supported');
  assert.equal(compareOwnershipAnswer('tiny dent under the handle','There are tiny dents under the handle').kind,'supported');
  assert.equal(compareOwnershipAnswer('tiny dent under the handle','tiny').kind,'uncertain');
  assert.equal(compareOwnershipAnswer('blue star sticker under the flap','a scratch on the side').kind,'contradicted');
});

test('adversarial answer comparisons reject stuffing, negation, short/long wrong guesses',()=>{
  const clue='red star sticker under the flap';
  assert.equal(compareOwnershipAnswer(clue,'red blue green black white yellow star heart circle scratch dent pocket zipper under flap').kind,'contradicted');
  assert.equal(compareOwnershipAnswer(clue,'There is no red star sticker under the flap').kind,'contradicted');
  assert.equal(compareOwnershipAnswer(clue,'It has a blue circle decal').kind,'contradicted');
  assert.equal(compareOwnershipAnswer('tiny dent under the handle','blue').kind,'contradicted');
  assert.equal(compareOwnershipAnswer('tiny dent under the handle','nope').kind,'contradicted');
  assert.equal(compareOwnershipAnswer(clue,'I bought this item at the campus bookstore last semester and carried my textbooks and notebooks inside every weekday').kind,'contradicted');
  assert.equal(compareOwnershipAnswer('a narrow crescent scratch on the underside','There is a thin moon shaped mark on the bottom.').kind,'uncertain');
});

test('a question allows three attempts before lockout',()=>{
  assert.equal(failedAttemptDisposition(1),'retry');
  assert.equal(failedAttemptDisposition(2),'retry');
  assert.equal(failedAttemptDisposition(3),'locked');
  assert.equal(failedAttemptDisposition(4),'locked');
});

test('JavaScript requires a high confidence threshold for Gemini interpretation',()=>{
  assert.equal(applyInterpretationPolicy('supports',.81),'uncertain');
  assert.equal(applyInterpretationPolicy('supports',.82),'supported');
  assert.equal(applyInterpretationPolicy('contradicts',.9),'contradicted');
  assert.equal(applyInterpretationPolicy('supports',NaN),'uncertain');
});

test('a claimant must own the active lost report and cannot self claim',()=>{
  const match={status:'potential'},lost={kind:'lost',status:'active',userId:'owner'},found={kind:'found',status:'active',userId:'finder'};
  assert.equal(canStartOwnershipClaim(match,lost,found,'owner'),true);
  assert.equal(canStartOwnershipClaim(match,lost,found,'stranger'),false);
  assert.equal(canStartOwnershipClaim(match,lost,{...found,userId:'owner'},'owner'),false);
  assert.equal(canViewOwnershipClaim({claimantUserId:'owner',finderUserId:'finder'},'stranger'),false);
});

test('claimant and finder serializers omit stored clues and redact attempts for finder',()=>{
  const clue='red star sticker under flap';
  const claim={_id:'c1',claimantUserId:'owner',finderUserId:'finder',foundId:'r1',status:'verification_in_progress',questionCount:2,currentQuestionId:'q1'};
  const questions=[{_id:'q1',index:0,question:'Please describe one specific detail you remember about the item.',status:'open',attemptCount:1}];
  const attempts=[{_id:'a1',questionId:'q1',answer:'maybe a blue sticker',interpretation:'contradicted',accepted:false,createdAt:'2026-12-09T00:00:00Z'}];
  const claimant=serializeOwnershipClaim({claim,questions,attempts,viewerId:'owner'});
  const finder=serializeOwnershipClaim({claim,questions,attempts,viewerId:'finder'});
  assert.equal(JSON.stringify(claimant).includes(clue),false);
  assert.equal(JSON.stringify(finder).includes(clue),false);
  assert.equal(Object.hasOwn(claimant,'privateClues'),false);
  assert.equal(Object.hasOwn(finder,'privateClues'),false);
  assert.equal(claimant.viewerRole,'claimant');
  assert.equal(finder.viewerRole,'finder');
  assert.equal(claimant.attempts.length,1);
  assert.deepEqual(finder.attempts,[]);
});

test('generic Gemini question guard falls back without repeating clue words',async()=>{
  const original=process.env.GEMINI_API_KEY;delete process.env.GEMINI_API_KEY;
  try{const q=await generateOwnershipQuestion('small scratch on the back',0);assert.equal(q,'Describe one detail about the item that you remember clearly.');}
  finally{if(original!==undefined)process.env.GEMINI_API_KEY=original;}
});

test('ambiguous answers fail closed to manual review when Gemini is unavailable',async()=>{
  const original=process.env.GEMINI_API_KEY;delete process.env.GEMINI_API_KEY;
  try{const result=await interpretOwnershipAnswer('a red mark near the rear corner','There is a red object');assert.equal(result.kind,'uncertain');assert.equal(result.mode,'deterministic-fallback');}
  finally{if(original!==undefined)process.env.GEMINI_API_KEY=original;}
});

test('question sanitizer removes direct, plural, inflected, and synonymous hints',()=>{
  const fallback='Describe one detail about the item that you remember clearly.';
  assert.equal(sanitizeOwnershipQuestion('What sticker is on the corner?','red star sticker near the corner'),fallback);
  assert.equal(sanitizeOwnershipQuestion('What stars are shown on it?','3 gold star marks'),fallback);
  assert.equal(sanitizeOwnershipQuestion('What star is on the item?','two gold stars'),fallback);
  assert.equal(sanitizeOwnershipQuestion('Where is the crack located?','cracked screen at top'),fallback);
  assert.equal(sanitizeOwnershipQuestion('Is it scratched anywhere?','deep scratches on base'),fallback);
  assert.equal(sanitizeOwnershipQuestion('What letters are inside?','initials A.J. inside'),fallback);
  assert.equal(sanitizeOwnershipQuestion('Is there a crimson decal?','red sticker on lid'),fallback);
  assert.equal(sanitizeOwnershipQuestion('What was engraved there?','engraving of a flower'),fallback);
  assert.equal(sanitizeOwnershipQuestion('What detail do you recall?','a crescent scratch on the back'),'What detail do you recall?');
});

test('claim, question, attempt and audit records survive a JSON adapter reload',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'lfd-ownership-')),previous=process.env.LFD_DATA_DIR;
  process.env.LFD_DATA_DIR=dir;
  try{
    const db=await import('../server/db.js?ownership-'+randomUUID());await db.connectDb();
    const saved=await db.createClaimIfAbsent({matchId:'m1',lostId:'l1',foundId:'f1',claimantUserId:'u1',finderUserId:'u2',status:'verification_in_progress',questionCount:2});
    const question=await db.insert('verificationQuestions',{claimId:saved.claim._id,index:0,question:'What do you remember?',status:'open',attemptCount:1});
    await db.insert('verificationAttempts',{claimId:saved.claim._id,questionId:question._id,claimantUserId:'u1',answer:'My response',interpretation:'supported',accepted:true});
    await db.insert('verificationAuditLogs',{claimId:saved.claim._id,actorUserId:'u1',action:'answer_recorded',metadata:{attempt:1}});
    await db.update('claims',saved.claim._id,{currentQuestionId:question._id});await db.closeDb();await db.connectDb();
    assert.equal((await db.findById('claims',saved.claim._id)).currentQuestionId,question._id);
    assert.equal((await db.all('verificationAttempts')).filter(x=>x.claimId===saved.claim._id).length,1);
    assert.equal((await db.all('verificationAuditLogs')).filter(x=>x.claimId===saved.claim._id).length,1);
    assert.equal((await db.createClaimIfAbsent({matchId:'m1',claimantUserId:'u1',status:'pending'})).created,false);
    assert.equal((await db.createClaimIfAbsent({matchId:'m2',foundId:'f1',claimantUserId:'u1',status:'pending'})).created,false);
    await db.closeDb();
  }finally{if(previous===undefined)delete process.env.LFD_DATA_DIR;else process.env.LFD_DATA_DIR=previous;await rm(dir,{recursive:true,force:true});}
});

test('HTTP workflow enforces clue privacy, auth, 3-attempt lockout, item-wide limits, concurrency, and admin review',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'lfd-http-')),prevDir=process.env.LFD_DATA_DIR,prevKey=process.env.GEMINI_API_KEY;
  process.env.LFD_DATA_DIR=dir;delete process.env.GEMINI_API_KEY;
  const db=await import('../server/db.js');
  const{createApp}=await import('../server/index.js');
  const{drainMatchJobs}=await import('../server/jobs.js');
  await db.connectDb();
  const app=createApp();
  const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  const base=`http://127.0.0.1:${server.address().port}`;
  const req=async(p,{method='GET',token,body}={})=>{
    const headers={};
    if(token)headers.Authorization=`Bearer ${token}`;
    if(body!==undefined)headers['Content-Type']='application/json';
    const res=await fetch(`${base}${p}`,{method,headers,body:body!==undefined?JSON.stringify(body):undefined});
    const data=await res.json().catch(()=>({}));
    return{status:res.status,data};
  };
  try{
    const signup=(name,email)=>req('/api/auth/signup',{method:'POST',body:{name,email,password:'StrongPass123!'}});
    const finder=await signup('Finder User','finder@example.com');
    const claimant1=await signup('Claimant One','claimant1@example.com');
    const claimant2=await signup('Claimant Two','claimant2@example.com');
    const stranger=await signup('Stranger User','stranger@example.com');
    const adminRes=await signup('Admin User','admin@example.com');
    await db.update('users',adminRes.data.user._id,{role:'admin'});

    assert.equal((await req('/api/claims')).status,401);
    assert.equal((await req('/api/admin/claims',{token:claimant1.data.token})).status,403);

    // Clue count validation (1 and 6 rejected, 2 accepted)
    const badClue1=await req('/api/reports',{method:'POST',token:finder.data.token,body:{kind:'found',itemName:'Black Leather Backpack',category:'Bags & backpacks',description:'Black backpack near library',location:'West Campus Library',date:'2026-12-08T12:00:00Z',hiddenClues:'only one clue'}});
    assert.equal(badClue1.status,400);
    const badClue6=await req('/api/reports',{method:'POST',token:finder.data.token,body:{kind:'found',itemName:'Black Leather Backpack',category:'Bags & backpacks',description:'Black backpack near library',location:'West Campus Library',date:'2026-12-08T12:00:00Z',hiddenClues:'c1\nc2\nc3\nc4\nc5\nc6'}});
    assert.equal(badClue6.status,400);

    const found1=await req('/api/reports',{method:'POST',token:finder.data.token,body:{kind:'found',itemName:'Black Leather Backpack',category:'Bags & backpacks',description:'Black leather backpack found near library',location:'West Campus Library',date:'2026-12-08T12:00:00Z',hiddenClues:'red star sticker under flap\ntiny dent on metal clasp'}});
    assert.equal(found1.status,201);
    assert.equal(JSON.stringify(found1.data).includes('red star sticker'),false);

    const found2=await req('/api/reports',{method:'POST',token:finder.data.token,body:{kind:'found',itemName:'Silver Water Bottle',category:'Other',description:'Silver bottle found in gym',location:'Campus Gym',date:'2026-12-08T12:00:00Z',hiddenClues:'blue mountain decal\ninitials K.M. on bottom'}});
    assert.equal(found2.status,201);

    const lost1=await req('/api/reports',{method:'POST',token:claimant1.data.token,body:{kind:'lost',itemName:'Black Leather Backpack',category:'Bags & backpacks',description:'Black leather backpack lost near library',location:'West Campus Library',date:'2026-12-07T12:00:00Z'}});
    const lost2=await req('/api/reports',{method:'POST',token:claimant2.data.token,body:{kind:'lost',itemName:'Black Leather Backpack',category:'Bags & backpacks',description:'Black leather backpack lost near library',location:'West Campus Library',date:'2026-12-07T12:00:00Z'}});
    const lostBottle=await req('/api/reports',{method:'POST',token:claimant1.data.token,body:{kind:'lost',itemName:'Silver Water Bottle',category:'Other',description:'Silver bottle lost in gym',location:'Campus Gym',date:'2026-12-07T12:00:00Z'}});
    await drainMatchJobs();

    // Public search & match endpoints never expose hiddenClues
    const searchRes=await req('/api/search?q=backpack');
    assert.equal(searchRes.status,200);
    assert.equal(JSON.stringify(searchRes.data).includes('red star sticker'),false);

    const matches1=await req('/api/matches',{token:claimant1.data.token});
    const mBackpack1=matches1.data.find(m=>String(m.foundId)===String(found1.data.report._id));
    const mBottle1=matches1.data.find(m=>String(m.foundId)===String(found2.data.report._id));
    assert.ok(mBackpack1&&mBottle1);
    assert.equal(JSON.stringify(matches1.data).includes('red star sticker'),false);

    // Stranger & invalid IDs
    assert.equal((await req('/api/matches/bad id!',{token:claimant1.data.token})).status,400);
    assert.equal((await req(`/api/matches/${mBackpack1._id}`,{token:stranger.data.token})).status,404);
    assert.equal((await req(`/api/matches/${mBackpack1._id}/claims`,{method:'POST',token:finder.data.token})).status,403);

    // Claimant1 gets locked after 3 wrong short answers on mBackpack1
    const start1=await req(`/api/matches/${mBackpack1._id}/claims`,{method:'POST',token:claimant1.data.token});
    assert.equal(start1.status,201);
    assert.equal(start1.data.claim.questions.length,1);
    assert.equal(JSON.stringify(start1.data).includes('red star sticker'),false);
    const claim1Id=start1.data.claim._id;

    // Finder viewing claim cannot see attempts or clues and cannot answer
    const finderClaimView=await req(`/api/claims/${claim1Id}`,{token:finder.data.token});
    assert.equal(finderClaimView.status,200);
    assert.equal(finderClaimView.data.claim.viewerRole,'finder');
    assert.deepEqual(finderClaimView.data.claim.attempts,[]);
    assert.equal(JSON.stringify(finderClaimView.data).includes('red star sticker'),false);
    assert.equal((await req(`/api/claims/${claim1Id}/answer`,{method:'POST',token:finder.data.token,body:{answer:'red star sticker under flap'}})).status,404);

    // 3 wrong short answers lock out claimant1
    assert.equal((await req(`/api/claims/${claim1Id}/answer`,{method:'POST',token:claimant1.data.token,body:{answer:'blue'}})).data.result,'incorrect');
    assert.equal((await req(`/api/claims/${claim1Id}/answer`,{method:'POST',token:claimant1.data.token,body:{answer:'zipper'}})).data.result,'incorrect');
    const third=await req(`/api/claims/${claim1Id}/answer`,{method:'POST',token:claimant1.data.token,body:{answer:'green'}});
    assert.equal(third.data.result,'locked');
    assert.equal((await req(`/api/claims/${claim1Id}/answer`,{method:'POST',token:claimant1.data.token,body:{answer:'red star sticker under flap'}})).status,423);

    // Creating a second lost report for the same found item CANNOT bypass lockout
    const lost1Dup=await req('/api/reports',{method:'POST',token:claimant1.data.token,body:{kind:'lost',itemName:'Black Leather Backpack',category:'Bags & backpacks',description:'Black leather backpack lost near library',location:'West Campus Library',date:'2026-12-07T12:00:00Z'}});
    await drainMatchJobs();
    const matches1After=await req('/api/matches',{token:claimant1.data.token});
    const mBackpackDup=matches1After.data.find(m=>String(m.lostId)===String(lost1Dup.data.report._id)&&String(m.foundId)===String(found1.data.report._id));
    assert.ok(mBackpackDup);
    const mdDup=await req(`/api/matches/${mBackpackDup._id}`,{token:claimant1.data.token});
    assert.equal(mdDup.data.canStartClaim,false);
    assert.equal(mdDup.data.existingClaim._id,claim1Id);
    assert.equal((await req(`/api/matches/${mBackpackDup._id}/claims`,{method:'POST',token:claimant1.data.token})).status,409);

    // Unrelated found item (found2) is NOT locked out for claimant1; multi-question flow passes
    const startBottle=await req(`/api/matches/${mBottle1._id}/claims`,{method:'POST',token:claimant1.data.token});
    assert.equal(startBottle.status,201);
    const bottleClaimId=startBottle.data.claim._id;
    const ans1=await req(`/api/claims/${bottleClaimId}/answer`,{method:'POST',token:claimant1.data.token,body:{answer:'blue mountain decal'}});
    assert.equal(ans1.data.result,'correct');
    assert.equal(ans1.data.claim.questions.length,2);
    const ans2=await req(`/api/claims/${bottleClaimId}/answer`,{method:'POST',token:claimant1.data.token,body:{answer:'initials K.M. on bottom'}});
    assert.equal(ans2.data.result,'verified');
    // Cannot answer already verified claim again
    assert.equal((await req(`/api/claims/${bottleClaimId}/answer`,{method:'POST',token:claimant1.data.token,body:{answer:'initials K.M. on bottom'}})).status,409);

    // Admin cannot review own claim; non-admin rejected; demoted admin rejected
    const adminLost=await req('/api/reports',{method:'POST',token:adminRes.data.token,body:{kind:'lost',itemName:'Black Leather Backpack',category:'Bags & backpacks',description:'Black leather backpack lost near library',location:'West Campus Library',date:'2026-12-07T12:00:00Z'}});
    await drainMatchJobs();
    const adminMatches=await req('/api/matches',{token:adminRes.data.token});
    const mAdmin=adminMatches.data.find(m=>String(m.foundId)===String(found1.data.report._id));
    const adminClaim=await req(`/api/matches/${mAdmin._id}/claims`,{method:'POST',token:adminRes.data.token});
    await req(`/api/claims/${adminClaim.data.claim._id}/answer`,{method:'POST',token:adminRes.data.token,body:{answer:'red'}});
    const adminQueue=await req('/api/admin/claims',{token:adminRes.data.token});
    assert.equal(adminQueue.status,200);
    // Admin's own claim must NOT appear in adminQueue (would leak finder's clues!)
    assert.equal(adminQueue.data.claims.some(c=>c._id===adminClaim.data.claim._id),false);
    // Independent locked claim1Id IS in adminQueue
    assert.equal(adminQueue.data.claims.some(c=>c._id===claim1Id),true);
    // Self-review blocked
    assert.equal((await req(`/api/admin/claims/${adminClaim.data.claim._id}/review`,{method:'POST',token:adminRes.data.token,body:{decision:'verify'}})).status,403);

    // Competing claimant2 verifies found1; claimant2's match becomes verified, blocking further claims on found1
    const matches2=await req('/api/matches',{token:claimant2.data.token});
    const mBackpack2=matches2.data.find(m=>String(m.foundId)===String(found1.data.report._id));
    const start2=await req(`/api/matches/${mBackpack2._id}/claims`,{method:'POST',token:claimant2.data.token});
    assert.equal(start2.status,201);
    const c2Id=start2.data.claim._id;
    // Simultaneous answers race: one succeeds, one gets 409
    const[raceA,raceB]=await Promise.all([
      req(`/api/claims/${c2Id}/answer`,{method:'POST',token:claimant2.data.token,body:{answer:'red star sticker under flap'}}),
      req(`/api/claims/${c2Id}/answer`,{method:'POST',token:claimant2.data.token,body:{answer:'red star sticker under flap'}})
    ]);
    assert.deepEqual([raceA.status,raceB.status].sort(),[200,409]);
    const c2Final=await req(`/api/claims/${c2Id}/answer`,{method:'POST',token:claimant2.data.token,body:{answer:'tiny dent on metal clasp'}});
    assert.equal(c2Final.data.result,'verified');

    // Once verified, admin cannot also verify locked claim1Id for the same found item (409)
    assert.equal((await req(`/api/admin/claims/${claim1Id}/review`,{method:'POST',token:adminRes.data.token,body:{decision:'verify',note:'duplicate'}})).status,409);
    // Admin can reject claim1Id
    const rej=await req(`/api/admin/claims/${claim1Id}/review`,{method:'POST',token:adminRes.data.token,body:{decision:'reject',note:'Another claimant verified'}});
    assert.equal(rej.status,200);
    assert.equal(rej.data.claim.status,'rejected');
    assert.ok(rej.data.claim.auditLogs.length>=4);

    // Demoted admin loses access immediately even with existing JWT
    await db.update('users',adminRes.data.user._id,{role:'user'});
    assert.equal((await req('/api/admin/claims',{token:adminRes.data.token})).status,403);
  }finally{
    await new Promise(resolve=>server.close(resolve));
    await db.closeDb();
    if(prevDir===undefined)delete process.env.LFD_DATA_DIR;else process.env.LFD_DATA_DIR=prevDir;
    if(prevKey!==undefined)process.env.GEMINI_API_KEY=prevKey;
    await rm(dir,{recursive:true,force:true});
  }
});
