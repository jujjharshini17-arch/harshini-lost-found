import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateMatch,textScore,timeScore,cosineSimilarity,geographicScore,visualSimilarity } from '../server/scoring.js';
import { counterpartPairs } from '../server/pairing.js';
import { selectAllowedTool } from '../server/agent-policy.js';
import { isApproximateLocation,validImageSignature } from '../server/security-validation.js';

test('synonym-aware text overlap recognizes a purse and wallet',()=>{
  assert.ok(textScore('small purse','small leather wallet')>textScore('small purse','large umbrella'));
  assert.ok(textScore('black backpak','black backpack')>textScore('black backpak','blue bottle'));
});

test('found-before-lost is an invalid time ordering and cannot score as a match',()=>{
  const lost={itemName:'black leather backpack',category:'Bags',description:'red zipper',location:'Campus Library',date:'2026-12-08T12:00:00Z'};
  const found={...lost,date:'2026-12-07T12:00:00Z'};
  const result=calculateMatch(lost,found);
  assert.equal(timeScore(lost,found),0);
  assert.equal(result.score,0);
  assert.ok(result.explanation.some(x=>x.includes('precedes')));
});

test('compatible reports have a deterministic JavaScript score in range',()=>{
  const lost={itemName:'black leather backpack',category:'Bags',description:'red zipper',location:'Campus Library',date:'2026-12-08T12:00:00Z'};
  const found={...lost,date:'2026-12-09T12:00:00Z'};
  const a=calculateMatch(lost,found),b=calculateMatch(lost,found);
  assert.equal(a.score,b.score);
  assert.ok(a.score>=0&&a.score<=100);
  assert.equal(a.signals.image,0);
});

test('reports are paired in both submission orders and duplicate pairs collapse',()=>{
  const lost={_id:'lost-1',kind:'lost',status:'active'},found={_id:'found-1',kind:'found',status:'active'};
  assert.deepEqual(counterpartPairs(lost,[lost,found,found]).map(p=>[p.lost._id,p.found._id]),[['lost-1','found-1']]);
  assert.deepEqual(counterpartPairs(found,[found,lost]).map(p=>[p.lost._id,p.found._id]),[['lost-1','found-1']]);
  assert.equal(counterpartPairs({...lost,status:'closed'},[lost,found]).length,0);
});

test('semantic vector, visual fingerprint and geography scores use measurable features',()=>{
  assert.ok(cosineSimilarity([1,0],[1,0])>cosineSimilarity([1,0],[0,1]));
  assert.ok(geographicScore({lat:37.77,lng:-122.42},{lat:37.78,lng:-122.42}).score>geographicScore({lat:37.77,lng:-122.42},{lat:40.71,lng:-74.00}).score);
  assert.ok(visualSimilarity({category:'phone',colors:['black'],shape:'rectangular',materials:['glass'],distinctiveFeatures:['crack']},{category:'phone',colors:['black'],shape:'rectangular',materials:['glass'],distinctiveFeatures:['crack']})>0.9);
});

test('agent rejects unauthorized tool names and missing registry entries',()=>{
  const registry=[{name:'search_matches'}];
  assert.equal(selectAllowedTool({name:'delete_report'},registry,['search_matches']),null);
  assert.equal(selectAllowedTool({name:'search_matches'},[],['search_matches']),null);
  assert.equal(selectAllowedTool({name:'search_matches'},registry,['search_matches']),registry[0]);
});

test('image signature and approximate-location validators reject unsafe inputs',()=>{
  assert.equal(validImageSignature(Buffer.from([0xff,0xd8,0xff,0x00]),'.jpg'),true);
  assert.equal(validImageSignature(Buffer.from('<script>alert(1)</script>'),'.jpg'),false);
  assert.equal(validImageSignature(Buffer.from([137,80,78,71,13,10,26,10]),'.png'),true);
  assert.equal(isApproximateLocation('West Campus Library'),true);
  assert.equal(isApproximateLocation('42 Main Street'),false);
  assert.equal(isApproximateLocation('Room 304, Building A'),false);
  assert.equal(isApproximateLocation('37.7749, -122.4194'),false);
});
