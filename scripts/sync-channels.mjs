// Metadata only. Never retrieve video/audio streams or transcripts.
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const channels = [
  { source: 'msrachel', handle: 'msrachel', id: 'UCG2CL6EUjG8TVT1Tpl9nJdg' },
  { source: 'blippi', handle: 'BlippiPlaytime', id: 'UC-Gm4EN7nNNR3k67J8ywF4g' },
  { source: 'numberblocks', handle: 'Numberblocks' },
];
const idPattern = /^[A-Za-z0-9_-]{11}$/;

export function durationSeconds(value) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value ?? '');
  return m ? Number(m[1] || 0) * 86400 + Number(m[2] || 0) * 3600 + Number(m[3] || 0) * 60 + Number(m[4] || 0) : 0;
}

export function eligible(video, channelId, cutoff) {
  const { id, snippet = {}, status = {}, contentDetails = {} } = video;
  const timestamp = Date.parse(snippet.publishedAt);
  return idPattern.test(id ?? '') && snippet.channelId === channelId &&
    status.privacyStatus === 'public' && status.embeddable === true &&
    status.uploadStatus === 'processed' && snippet.liveBroadcastContent === 'none' &&
    durationSeconds(contentDetails.duration) > 180 &&
    Number.isFinite(timestamp) && timestamp >= cutoff && timestamp <= Date.now() &&
    typeof snippet.title === 'string' && snippet.title.trim().length > 0;
}

async function api(endpoint, params, key) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  // Header avoids putting the secret in a URL or error log.
  const response = await fetch(url, { headers: {'X-Goog-Api-Key': key}, signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`YouTube ${endpoint}: HTTP ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data.items)) throw new Error(`Invalid ${endpoint} response`);
  return data;
}

export async function collect(key, request = api, now = Date.now()) {
  const cutoff = now - 90 * 86400000; // recover up to 90 days of missed runs
  const records = new Map();
  for (const channel of channels) {
    const lookup = await request('channels', {part:'snippet,contentDetails',forHandle:channel.handle}, key);
    const result = lookup.items[0];
    if (lookup.items.length !== 1 || !result?.id || (channel.id && result.id !== channel.id) ||
        result.snippet?.customUrl?.replace(/^@/, '').toLowerCase() !== channel.handle.toLowerCase()) {
      throw new Error(`Official channel verification failed: ${channel.source}`);
    }
    const playlistId = result.contentDetails?.relatedPlaylists?.uploads;
    if (!playlistId) throw new Error(`Missing uploads playlist: ${channel.source}`);
    let token = '', pageCount = 0;
    const ids = new Set();
    do {
      if (++pageCount > 250) throw new Error(`Incomplete uploads pagination: ${channel.source}`);
      const page = await request('playlistItems', {part:'contentDetails',playlistId,maxResults:'50',...(token ? {pageToken:token} : {})}, key);
      for (const item of page.items) {
        const d = item.contentDetails ?? {};
        if (idPattern.test(d.videoId ?? '') && (!d.videoPublishedAt || Date.parse(d.videoPublishedAt) >= cutoff)) ids.add(d.videoId);
      }
      if (page.nextPageToken && page.nextPageToken === token) throw new Error('Repeated page token');
      token = page.nextPageToken || '';
    } while (token);
    const all = [...ids];
    for (let i=0;i<all.length;i+=50) {
      const batch = all.slice(i,i+50);
      const videos = await request('videos', {part:'snippet,contentDetails,status',id:batch.join(',')}, key);
      for (const v of videos.items) if (batch.includes(v.id) && eligible(v,result.id,cutoff)) {
        records.set(v.id,{source:channel.source,id:v.id,name:v.snippet.title.trim().slice(0,300),published_at:v.snippet.publishedAt});
      }
    }
    console.log(`Checked ${channel.source}: ${ids.size} recent upload IDs`);
  }
  return [...records.values()].sort((a,b)=>b.published_at.localeCompare(a.published_at)||a.id.localeCompare(b.id));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const key=process.env.YOUTUBE_API_KEY;
    if(!key) throw new Error('YOUTUBE_API_KEY is missing');
    const output=process.argv[2];
    if(!output) throw new Error('Output file path required');
    const records=await collect(key);
    await writeFile(output,JSON.stringify(records),{mode:0o600});
    console.log(`Validated ${records.length} eligible video IDs.`);
  } catch(error) { console.error(error.message); process.exitCode=1; }
}
