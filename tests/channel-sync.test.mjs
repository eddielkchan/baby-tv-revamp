import test from 'node:test';
import assert from 'node:assert/strict';
import {channels,collect,durationSeconds,eligible} from '../scripts/sync-channels.mjs';

const published = new Date(Date.now()-86400000).toISOString();
const video = {id:'123456789ab',snippet:{channelId:'channel',publishedAt:published,title:'Test video',liveBroadcastContent:'none'},status:{privacyStatus:'public',embeddable:true,uploadStatus:'processed'},contentDetails:{duration:'PT3M1S'}};
test('validate duration, channel, privacy, embed and live settings',()=>{
  assert.equal(durationSeconds('PT1H2M3S'),3723);
  assert.equal(durationSeconds('P1DT1S'),86401);
  assert.equal(durationSeconds('invalid'),0);
  assert.equal(eligible(video,'channel',0),true);
  assert.equal(eligible(video,'other',0),false);
  assert.equal(eligible({...video,status:{...video.status,embeddable:false}},'channel',0),false);
  assert.equal(eligible({...video,status:{...video.status,privacyStatus:'private'}},'channel',0),false);
  assert.equal(eligible({...video,contentDetails:{duration:'PT3M'}},'channel',0),false);
  assert.equal(eligible({...video,snippet:{...video.snippet,liveBroadcastContent:'live'}},'channel',0),false);
  assert.equal(eligible(video,'channel',Date.now()),false);
});
test('collects only verified channels, batches, and deduplicates',async()=>{
  const mock=async(endpoint,params)=>{
    if(endpoint==='channels'){
      const c=channels.find(x=>x.handle===params.forHandle);
      const id=c.id??'numberblocks-test';
      return {items:[{id,snippet:{customUrl:'@'+c.handle},contentDetails:{relatedPlaylists:{uploads:id}}}]};
    }
    if(endpoint==='playlistItems') return params.pageToken?{items:[{contentDetails:{videoId:'123456789ab',videoPublishedAt:published}}]}:{items:[{contentDetails:{videoId:'123456789ab',videoPublishedAt:published}}],nextPageToken:'next'};
    if(endpoint==='videos') return {items:[{...video,snippet:{...video.snippet,channelId:channels[0].id}}]};
    throw Error('unexpected endpoint');
  };
  const result=await collect('test',mock);
  assert.deepEqual(result,[{source:'msrachel',id:video.id,name:video.snippet.title,published_at:published}]);
  await assert.rejects(collect('test',async()=>({items:[]})),/verification failed/);
});
