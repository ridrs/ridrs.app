// SPDX-License-Identifier: AGPL-3.0-or-later
import { MAX_RESULT_BYTES } from './video2gpx.js';
import { strFromU8, unzipSync } from 'fflate';

const check = (v) => { if (!v) throw new Error('Ungültiges Fahrpaket oder unpassende Bildzuordnung'); };
const sha = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
  b => b.toString(16).padStart(2,'0')).join('');

// Only the canonical, untimed track written by Video2GPX. Check lengths on the serialized lane.
function measure(xml) {
  const match = xml.match(/<trkseg>([^]*?)<\/trkseg>/);
  check(match && xml.split('<trkseg>').length===2 && !xml.includes('<!'));
  let length=0, ascent=0, prev, count=0;
  const rest=match[1].replace(/<trkpt lat="(-?[\d.]+)" lon="(-?[\d.]+)"><ele>(-?[\d.]+)<\/ele><\/trkpt>/g,
    (_,a,b,c) => {
      check(Math.abs(a)<=90 && Math.abs(b)<=180 && Math.abs(c)<10000);
      const lat=a*Math.PI/180, lon=b*Math.PI/180;
      if (prev) {
        const h=Math.sin((lat-prev.lat)/2)**2 + Math.cos(lat)*Math.cos(prev.lat)*Math.sin((lon-prev.lon)/2)**2;
        const d=12742017.6*Math.asin(Math.sqrt(h));
        check(d>0 && d<=5);
        length+=d;
        ascent+=Math.max(0,c-prev.ele);
      }
      prev={lat,lon,ele:+c};
      count++;
      return '';
    });
  check(!rest.trim() && count>=2);
  return {length,ascent:Math.round(ascent)};
}

export async function inspectRide(bytes,id) {
  let total=0;
  const names = ['manifest.json','road.gpx','playback.json',id+'.scenic.json'];
  const seen=new Set();
  const files=unzipSync(bytes,{filter: entry=>{
    total+=entry.originalSize;
    check(names.includes(entry.name) && !seen.has(entry.name) && total<=24000000);
    seen.add(entry.name);
    return true;
  }});
  check(seen.size===4 && files[names[3]].length<=MAX_RESULT_BYTES);
  const read=name=>JSON.parse(strFromU8(files[name]));
  const m=read(names[0]), p=read(names[2]), sync=read(names[3]);
  check(m.format==='ridrs-scenic-export' && m.version===1 && m.video_id===id && m.time_base==='original_seconds'
    && Number.isFinite(m.duration_s) && /^[a-f0-9]{64}$/.test(m.revision));
  for (const name of names.slice(1)) {
    check(files[name].length===m.files[name].bytes && await sha(files[name])===m.files[name].sha256);
  }
  const {length,ascent}=measure(strFromU8(files['road.gpx']));
  check(p.format==='ridrs-video-playback' && p.version===1 && p.video_id===id && Math.abs(length-p.length_m)<.001);
  let edge=0, last=-1, missing=0;
  const gaps=[];
  for (const s of p.segments) {
    check(s.from_m===edge && Number.isFinite(s.to_m) && s.to_m>edge);
    if (s.kind==='video') {
      check(s.anchors.length>=2 && s.anchors[0][0]===edge && s.anchors.at(-1)[0]===s.to_m);
      let prev=-1;
      for (const [d,t] of s.anchors) {
        check(Number.isFinite(d) && Number.isFinite(t) && d>prev && t>last && t>=sync.t_start && t<=sync.t_end && t<=m.duration_s);
        prev=d; last=t;
      }
    } else {
      check(s.kind==='road' && !s.anchors && ['cut','slow'].includes(s.reason));
      gaps.push([edge,s.to_m]);
      missing+=s.to_m-edge;
    }
    edge=s.to_m;
  }
  check(edge===p.length_m && last>=0 && gaps.length<=1000);
  const revision=await sha(bytes);
  const facts={revision,distance:edge,ascent,missing:Math.round(missing*1000)/1000,gaps,
    road:m.files['road.gpx'].sha256,playback:m.files['playback.json'].sha256};
  return {sync,facts,duration:m.duration_s,async store(bucket) {
    for (const name of ['road.gpx','playback.json']) {
      const result=await bucket.put(`rides/${id}/${revision}/${name}`,files[name]);
      check(result);
    }
  }};
}

// The pointer lives in localization.gates, in the same D1 batch and undo record as the sync.
export function publishedRoad(facts,hash,site,id) {
  const road=typeof facts==='string'?JSON.parse(facts):facts;
  if (!road || road.sync!==hash) return undefined;
  return {...road,url:`${site}/api/videos/${id}/road/${road.revision}/`};
}
