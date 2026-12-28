
const LOCAL_SAVED = store.get("videos", null)!==null
  || store.get("limit", null)!==null
  || store.get("limitWd", null)!==null
  || store.get("limitWe", null)!==null
  || store.get("bed", null)!==null
  || store.get("lockedCats", null)!==null
  || store.get("snd", null)!==null;

let VIDEOS   = store.get("videos", catalog.defaults).map(v=>({cat:v.cat||"📺 節目台",name:v.name,id:v.id}));
function ensurePacks(){
  const packs=catalog.packs;
  const done=store.get("packs", []);
  const doneSet=new Set(Array.isArray(done)?done:[]);
  const have=new Set(VIDEOS.map(v=>v.id));
  let changed=false, packChanged=false;
  packs.forEach(([key,list])=>{
    if(doneSet.has(key)) return;
    list.forEach(v=>{
      if(have.has(v.id)) return;
      VIDEOS.push({cat:v.cat,name:v.name,id:v.id});
      have.add(v.id);
      changed=true;
    });
    doneSet.add(key);
    packChanged=true;
  });
  if(packChanged) store.set("packs",[...doneSet]);
  if(changed) store.set("videos",VIDEOS);
}
ensurePacks();

const oldLimit = store.get("limit", null);
let LIMIT_WD = store.get("limitWd", oldLimit!==null?oldLimit:0);
let LIMIT_WE = store.get("limitWe", oldLimit!==null?oldLimit:0);
let BED = store.get("bed", {on:false,start:"20:00",end:"07:00"});
let LOCKED_CATS = store.get("lockedCats", []);
let SND = store.get("snd", true);
let THEME = store.get("theme", "auto");
if(THEME!=="light" && THEME!=="dark" && THEME!=="auto") THEME="auto";
function resolvedTheme(){
  if(THEME==="dark" || THEME==="light") return THEME;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
function applyTheme(){
  const dark=resolvedTheme()==="dark";
  document.documentElement.setAttribute("data-theme", THEME);
  document.documentElement.setAttribute("data-resolved", dark?"dark":"light");
  const meta=document.querySelector('meta[name="theme-color"]');
  if(meta) meta.setAttribute("content", dark?"#0f0f0f":"#ffffff");
  const bar=document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if(bar) bar.setAttribute("content", dark?"black":"default");
  const btn=document.getElementById("themeBtn");
  if(btn){
    btn.setAttribute("aria-label", dark?"切換淺色":"切換深色");
    btn.title=dark?"淺色模式":"深色模式";
  }
  document.querySelectorAll("#themePicks button").forEach(b=>{
    const on=b.getAttribute("data-theme-pick")===THEME;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on?"true":"false");
  });
}
function setTheme(next){
  THEME=(next==="light"||next==="dark"||next==="auto")?next:"auto";
  store.set("theme", THEME);
  applyTheme();
}
const DURATIONS = catalog.durations;
let DUR_EXTRA = store.get("dur", {});
if(!DUR_EXTRA || typeof DUR_EXTRA!=="object" || Array.isArray(DUR_EXTRA)) DUR_EXTRA={};
let PROG = store.get("prog", {});
if(!PROG || typeof PROG!=="object" || Array.isArray(PROG)) PROG={};
let HIST = store.get("hist", []);
if(!Array.isArray(HIST)) HIST=[];
let SUBS = store.get("subs", []);
if(!Array.isArray(SUBS)) SUBS=[];
let SAVED = store.get("saved", []);
if(!Array.isArray(SAVED)) SAVED=[];
let REACT = store.get("react", {});
if(!REACT || typeof REACT!=="object" || Array.isArray(REACT)) REACT={};

function isWeekend(){ const d=new Date().getDay(); return d===0||d===6; }
function limitToday(){ return isWeekend()?LIMIT_WE:LIMIT_WD; }
function todayKey(){ const d=new Date(); return d.getFullYear()+"-"+(d.getMonth()+1)+"-"+d.getDate(); }
function getUsedSec(){ const rec = store.get("used", {}); return rec.day===todayKey() ? rec.sec : 0; }
function setUsedSec(s){ store.set("used", {day:todayKey(), sec:s}); }
let usedSec = getUsedSec();
let bonusSec = store.get("bonus", {}).day===todayKey() ? store.get("bonus",{}).sec : 0;
function setBonus(s){ store.set("bonus",{day:todayKey(),sec:s}); }
let bedOverrideUntil = store.get("bedOv", 0);

let STAT_DAYS = store.get("statDays", {});
let STAT_VIDS = store.get("statVids", {});
function trimStats(){
  const keys=Object.keys(STAT_DAYS);
  if(keys.length>14){
    keys.sort();
    while(keys.length>14){ delete STAT_DAYS[keys.shift()]; }
  }
}

let audioCtx=null;
function blip(){
  if(!SND) return;
  try{
    audioCtx = audioCtx || new (window.AudioContext||window.webkitAudioContext)();
    if(audioCtx.state==="suspended") audioCtx.resume();
    const o=audioCtx.createOscillator(), g=audioCtx.createGain();
    o.type="sine"; o.frequency.value=660;
    g.gain.setValueAtTime(0.12,audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001,audioCtx.currentTime+0.12);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime+0.13);
  }catch(e){}
}

let currentCat="__all__";
let viewMode="home";
let playingCat=null;
let playingId=null;
let searchQuery="";
let player=null, apiReady=false, pendingIdx=null, currentIdx=-1, playToken=0;
let nextCancelled=false;
let suggestHi=-1;
let rec=null;
let toastTimer=0;
let durTimer=0, durPlayer=null, durQueue=[], durWait=null, durTries=0, durFails=0, durWanted=false;
const catsEl=document.getElementById("cats");
const grid=document.getElementById("grid");
const sideCats=document.getElementById("sideCats");
const sideHome=document.getElementById("sideHome");
const homeView=document.getElementById("homeView");
const watchView=document.getElementById("watchView");
const mainEl=document.getElementById("main");
const searchInput=document.getElementById("searchInput");
const sideContinue=document.getElementById("sideContinue");
const sideHistory=document.getElementById("sideHistory");
const suggestEl=document.getElementById("suggest");
const micBtn=document.getElementById("micBtn");
function fmtClock(sec){
  sec=Math.max(0, Math.round(Number(sec)||0));
  const h=Math.floor(sec/3600);
  const m=Math.floor((sec%3600)/60);
  const s=sec%60;
  const pad=n=>String(n).padStart(2,"0");
  return h ? h+":"+pad(m)+":"+pad(s) : m+":"+pad(s);
}
function knownDur(id){
  if(DUR_EXTRA[id]) return DUR_EXTRA[id];
  if(DURATIONS[id]) return DURATIONS[id];
  const p=PROG[id];
  return (p && p.dur) || 0;
}
function learnDur(id, sec){
  sec=Math.round(Number(sec)||0);
  if(!id || sec<1) return false;
  const known=knownDur(id);
  if(known && Math.abs(known-sec)<=1) return false;
  DUR_EXTRA[id]=sec;
  store.set("dur", DUR_EXTRA);
  if(PROG[id] && !PROG[id].dur) PROG[id].dur=sec;
  return true;
}
function saveProg(id, pos, dur){
  PROG[id]={pos:Math.round(pos)||0, dur:Math.round(dur||0)||0, t:Date.now()};
  store.set("prog", PROG);
}
function flushProgress(ended){
  if(!playingId || !player || !player.getCurrentTime) return;
  try{
    const data=player.getVideoData ? player.getVideoData() : null;
    const vid=data && data.video_id || "";
    if(vid && vid!==playingId) return;
    const dur=player.getDuration()||0;
    let pos=player.getCurrentTime()||0;
    if(dur>1 && learnDur(playingId, dur)) paintDurBadges();
    if(ended && dur>1) pos=dur;
    if(pos>=1 || (ended && dur>1)) saveProg(playingId, pos, dur);
  }catch(e){}
}
function progressFrac(id){
  const dur=knownDur(id);
  const p=PROG[id];
  if(p && p.pos>2){
    const d=p.dur || dur;
    if(d>0) return Math.max(0, Math.min(1, p.pos/d));
  }
  if(dur>0){
    const sec=STAT_VIDS[id]||0;
    if(sec>=3) return Math.max(0, Math.min(1, sec/dur));
  }
  return 0;
}
function isInProgress(id){
  const p=PROG[id];
  const dur=(p && p.dur) || knownDur(id);
  if(p && p.pos>=8){
    if(dur && p.pos>=dur-12) return false;
    return true;
  }
  const sec=STAT_VIDS[id]||0;
  if(sec>=15 && (!dur || sec<dur-12)) return true;
  return false;
}
function touchHist(id){
  HIST=HIST.filter(x=>x && x.id!==id);
  HIST.unshift({id:id, t:Date.now()});
  if(HIST.length>100) HIST.length=100;
  store.set("hist", HIST);
}
function historyIds(){
  const ids=[];
  const seen=new Set();
  HIST.forEach(h=>{
    if(h && h.id && !seen.has(h.id)){ seen.add(h.id); ids.push(h.id); }
  });
  Object.keys(STAT_VIDS).sort((a,b)=>(STAT_VIDS[b]||0)-(STAT_VIDS[a]||0)).forEach(id=>{
    if(!seen.has(id) && STAT_VIDS[id]>0){ seen.add(id); ids.push(id); }
  });
  return ids;
}
function videosFromIds(ids){
  const out=[];
  const seen=new Set();
  (ids||[]).forEach(item=>{
    const id=typeof item==="string" ? item : (item && item.id);
    if(!id || seen.has(id)) return;
    seen.add(id);
    const v=VIDEOS.find(x=>x.id===id);
    if(v && !isCatLocked(v.cat)) out.push(v);
  });
  return out;
}
function metaLine(v){
  const name=splitCat(v.cat).name;
  const sec=STAT_VIDS[v.id]||0;
  if(sec>=60) return name+" · 睇過 "+Math.round(sec/60)+" 分鐘";
  return name;
}
function startSecondsFor(id){
  const p=PROG[id];
  if(!p || p.pos<8) return 0;
  const dur=p.dur || knownDur(id);
  if(dur && p.pos>=dur-15) return 0;
  return Math.floor(p.pos);
}
function decorateThumb(thumb, v){
  const dur=knownDur(v.id);
  if(dur){
    const badge=document.createElement("span");
    badge.className="dur";
    badge.textContent=fmtClock(dur);
    thumb.appendChild(badge);
  }
  const frac=progressFrac(v.id);
  if(frac>=0.02){
    const bar=document.createElement("div");
    bar.className="progress";
    const i=document.createElement("i");
    i.style.width=Math.round(frac*100)+"%";
    bar.appendChild(i);
    thumb.appendChild(bar);
  }
}
function paintDurBadges(){
  document.querySelectorAll("[data-vid]").forEach(el=>{
    const id=el.getAttribute("data-vid");
    const thumb=el.querySelector(".thumb, .up-thumb");
    if(!thumb || thumb.querySelector(".now-tag")) return;
    const dur=knownDur(id);
    if(dur){
      let badge=thumb.querySelector(".dur");
      if(!badge){
        badge=document.createElement("span");
        badge.className="dur";
        thumb.appendChild(badge);
      }
      const text=fmtClock(dur);
      if(badge.textContent!==text) badge.textContent=text;
    }
    const frac=progressFrac(id);
    if(frac>=0.02){
      let bar=thumb.querySelector(".progress");
      if(!bar){
        bar=document.createElement("div");
        bar.className="progress";
        bar.appendChild(document.createElement("i"));
        thumb.appendChild(bar);
      }
      bar.firstChild.style.width=Math.round(frac*100)+"%";
    }
  });
}
function seasonLine(v, list){
  const name=splitCat(v.cat).name;
  const m=name.match(/(\d+)\s*$/);
  const head=m ? ("第 "+m[1]+" 季") : name;
  return head+" · 共 "+list.length+" 集";
}
function descBodyText(v){
  const name=splitCat(v.cat).name;
  return "播完會自動播「"+name+"」下一條，循環播放。搜尋、下一集同建議都只會喺你加入嘅片單入面，唔會出 YouTube 推薦。";
}
function currentVideo(){
  const list=queueVideos();
  return list[currentIdx] || null;
}
function paintWatchActions(v){
  const subOn=SUBS.includes(v.cat);
  const sub=document.getElementById("subBtn");
  sub.classList.toggle("on", subOn);
  sub.textContent=subOn ? "已訂閱" : "訂閱";
  sub.setAttribute("aria-pressed", subOn ? "true" : "false");
  document.getElementById("watchSub").textContent=subOn ? "已訂閱，只記喺呢部機" : "白名單電視台";
  const react=REACT[v.id] || "";
  const like=document.getElementById("likeBtn");
  const dislike=document.getElementById("dislikeBtn");
  like.classList.toggle("on", react==="like");
  dislike.classList.toggle("on", react==="dislike");
  like.setAttribute("aria-pressed", react==="like" ? "true" : "false");
  dislike.setAttribute("aria-pressed", react==="dislike" ? "true" : "false");
  document.getElementById("likeLabel").textContent=react==="like" ? "已讚" : "讚";
  document.getElementById("dislikeLabel").textContent=react==="dislike" ? "已踩" : "踩";
  const saved=SAVED.includes(v.id);
  const save=document.getElementById("saveBtn");
  save.classList.toggle("on", saved);
  save.setAttribute("aria-pressed", saved ? "true" : "false");
  document.getElementById("saveLabel").textContent=saved ? "已儲存" : "儲存";
}
function paintDesc(v, list){
  document.getElementById("descLine").textContent=seasonLine(v, list);
  document.getElementById("descBody").textContent=descBodyText(v);
  const box=document.getElementById("watchDesc");
  box.classList.remove("open");
  document.getElementById("descMore").textContent="更多";
  box.setAttribute("aria-expanded", "false");
}
function toast(msg){
  const el=document.getElementById("toast");
  if(!el) return;
  el.hidden=false;
  el.textContent=msg;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>{ el.hidden=true; }, 2200);
}
function shareCurrent(){
  const v=currentVideo();
  if(!v) return;
  const url=location.origin+location.pathname+location.search+"#v="+encodeURIComponent(v.id);
  const go=()=>{
    if(navigator.clipboard && window.isSecureContext){
      navigator.clipboard.writeText(url).then(()=>toast("已複製連結")).catch(()=>toast(url));
    }else toast(url);
  };
  if(navigator.share){
    navigator.share({title:v.name, text:v.name+" · "+v.cat, url}).catch(e=>{
      if(e && e.name==="AbortError") return;
      go();
    });
  }else go();
}
function stopMic(){
  const r=rec;
  rec=null;
  if(micBtn) micBtn.classList.remove("live");
  if(!r) return;
  try{ r.onresult=null; r.stop(); }catch(e){}
}
function hideNext(){
  const pop=document.getElementById("nextPop");
  if(pop) pop.hidden=true;
}
function showNext(list, i, left){
  if(!list.length){ hideNext(); return; }
  const n=list[(i+1)%list.length];
  if(!n){ hideNext(); return; }
  const pop=document.getElementById("nextPop");
  pop.hidden=false;
  document.getElementById("nextKicker").textContent=(list.length<2 ? "重播" : "下一集")+" · "+Math.max(1, Math.ceil(left));
  document.getElementById("nextName").textContent=n.name;
  const img=document.getElementById("nextImg");
  const src="https://i.ytimg.com/vi/"+n.id+"/mqdefault.jpg";
  if(img.getAttribute("src")!==src) img.src=src;
}
function tickNext(){
  if(!watchView.classList.contains("active") || nextCancelled || !player || typeof player.getPlayerState!=="function"){
    hideNext();
    return;
  }
  try{
    if(typeof YT==="undefined" || player.getPlayerState()!==YT.PlayerState.PLAYING){ hideNext(); return; }
    const dur=player.getDuration()||0;
    const pos=player.getCurrentTime()||0;
    const left=dur-pos;
    const list=queueVideos();
    if(dur>15 && left<=8 && left>0.25 && list.length) showNext(list, currentIdx, left);
    else hideNext();
  }catch(e){ hideNext(); }
}
function addShelf(title, list, onTitle){
  const box=document.getElementById("shelves");
  const shelf=document.createElement("section");
  shelf.className="shelf";
  const head=document.createElement("div");
  head.className="shelf-head";
  const h=document.createElement("button");
  h.type="button";
  h.className="shelf-title";
  h.textContent=title;
  h.addEventListener("click", onTitle);
  head.appendChild(h);
  const scroller=document.createElement("div");
  scroller.className="shelf-scroller";
  const row=document.createElement("div");
  row.className="shelf-row";
  list.forEach(v=>row.appendChild(renderCard(v)));
  const nav=(dir, label)=>{
    const b=document.createElement("button");
    b.type="button";
    b.className="shelf-nav "+(dir<0 ? "prev" : "next");
    b.setAttribute("aria-label", label);
    b.textContent=dir<0 ? "‹" : "›";
    b.addEventListener("click", ()=>row.scrollBy({left:dir*Math.max(240, row.clientWidth*0.8), behavior:"smooth"}));
    return b;
  };
  scroller.append(nav(-1, "向左"), row, nav(1, "向右"));
  shelf.append(head, scroller);
  box.appendChild(shelf);
}
function renderShelves(){
  const box=document.getElementById("shelves");
  box.innerHTML="";
  const cont=videosFromIds(historyIds()).filter(v=>isInProgress(v.id));
  if(cont.length) addShelf("繼續睇", cont, ()=>openLibrary("continue"));
  const saved=videosFromIds(SAVED);
  if(saved.length) addShelf("已儲存", saved, ()=>openLibrary("saved"));
  catList().forEach(cat=>{
    if(isCatLocked(cat)) return;
    const vids=VIDEOS.filter(v=>v.cat===cat);
    if(vids.length) addShelf(cat, vids, ()=>selectCat(cat));
  });
  if(!box.children.length){
    const p=document.createElement("p");
    p.className="empty";
    p.textContent=VIDEOS.length && VIDEOS.every(v=>isCatLocked(v.cat)) ? "電視台鎖住咗，撳左邊先解鎖" : "未有可以播嘅片";
    box.appendChild(p);
  }
}
function openLibrary(mode){
  blip();
  viewMode=mode;
  currentCat="__all__";
  searchQuery="";
  searchInput.value="";
  closeSuggest();
  showHome();
  buildCats();
  buildGrid();
  closeDrawer();
}
function closeSuggest(){
  suggestHi=-1;
  if(suggestEl) suggestEl.classList.remove("show");
}
function paintSuggest(){
  if(!suggestEl) return;
  Array.prototype.forEach.call(suggestEl.children, (el, idx)=>el.classList.toggle("on", idx===suggestHi));
}
function renderSuggest(){
  if(!suggestEl) return;
  const q=searchQuery.trim().toLowerCase();
  suggestEl.innerHTML="";
  suggestHi=-1;
  if(!q){ suggestEl.classList.remove("show"); return; }
  const list=VIDEOS.filter(v=>!isCatLocked(v.cat) && (v.name+" "+v.cat).toLowerCase().includes(q)).slice(0, 8);
  if(!list.length){ suggestEl.classList.remove("show"); return; }
  list.forEach((v, idx)=>{
    const b=document.createElement("button");
    b.type="button";
    b.setAttribute("role", "option");
    const name=document.createElement("span");
    name.textContent=v.name;
    const cat=document.createElement("small");
    cat.textContent=splitCat(v.cat).name;
    b.append(name, cat);
    b.addEventListener("mouseenter", ()=>{ suggestHi=idx; paintSuggest(); });
    b.addEventListener("click", ()=>{
      searchInput.value="";
      searchQuery="";
      closeSuggest();
      playVideoObject(v);
    });
    suggestEl.appendChild(b);
  });
  suggestEl.classList.add("show");
}
function armDurFetch(){
  if(durTimer || !apiReady) return;
  durQueue=VIDEOS.map(v=>v.id).filter(id=>!knownDur(id));
  if(!durQueue.length) return;
  durTimer=setInterval(pumpDur, 700);
}
function pumpDur(){
  if(!apiReady || durFails>=4){
    if(durTimer){ clearInterval(durTimer); durTimer=0; }
    return;
  }
  if(watchView.classList.contains("active") || inBedtime() || isLocked()) return;
  if(player && player.getPlayerState){
    const st=player.getPlayerState();
    if(st===YT.PlayerState.PLAYING || st===YT.PlayerState.BUFFERING) return;
  }
  durQueue=durQueue.filter(id=>!knownDur(id));
  if(!durQueue.length){
    clearInterval(durTimer); durTimer=0;
    if(durPlayer && durPlayer.stopVideo){ try{ durPlayer.stopVideo(); }catch(e){} }
    return;
  }
  if(!durPlayer){
    const holder=document.createElement("div");
    holder.id="durProbe";
    holder.setAttribute("aria-hidden", "true");
    holder.style.cssText="position:fixed;left:-2400px;top:0;width:160px;height:90px;overflow:hidden;opacity:0;pointer-events:none";
    document.body.appendChild(holder);
    const first=durQueue[0];
    durWait=first;
    durTries=0;
    durPlayer=new YT.Player("durProbe", {
      width:160, height:90, videoId:first,
      playerVars:{autoplay:0, controls:0, disablekb:1, mute:1, playsinline:1, rel:0, iv_load_policy:3, fs:0},
      events:{ onReady:(e)=>{ try{ e.target.mute(); }catch(err){} } }
    });
    return;
  }
  if(!durPlayer.getDuration) return;
  if(durWait!==durQueue[0]){
    durWait=durQueue[0];
    durTries=0;
    try{ durPlayer.mute(); durPlayer.cueVideoById(durWait); }
    catch(e){ durFails++; durWait=null; }
    return;
  }
  durTries++;
  try{
    const vid=(durPlayer.getVideoData()||{}).video_id;
    const d=durPlayer.getDuration()||0;
    if(vid===durWait && d>1){
      const id=durWait;
      if(learnDur(id, d)) paintDurBadges();
      durFails=0;
      durQueue=durQueue.filter(x=>x!==id);
      durWait=null;
    }else if(durTries>12){
      durFails++;
      const skip=durWait;
      durQueue=durQueue.filter(x=>x!==skip);
      durWait=null;
    }
  }catch(e){}
}
function consumeHash(){
  const m=(location.hash||"").match(/^#v=([A-Za-z0-9_-]{11})$/);
  if(!m) return;
  if(playingId===m[1] && watchView.classList.contains("active")) return;
  const v=VIDEOS.find(x=>x.id===m[1]);
  if(!v || isCatLocked(v.cat)) return;
  playVideoObject(v);
}


function catList(){ return [...new Set(VIDEOS.map(v=>v.cat))]; }
function isCatLocked(c){ return LOCKED_CATS.includes(c) && !unlockedCats.has(c); }
let unlockedCats=new Set();
function queueVideos(){ return VIDEOS.filter(v=>v.cat===playingCat); }
function browseVideos(){
  const q=searchQuery.trim().toLowerCase();
  return VIDEOS.filter(v=>{
    if(isCatLocked(v.cat)) return false;
    if(q) return (v.name+" "+v.cat).toLowerCase().includes(q);
    if(currentCat!=="__all__") return v.cat===currentCat;
    return true;
  });
}
function splitCat(cat){
  const chars=Array.from(String(cat||"").trim());
  if(!chars.length) return {icon:"▶", name:"節目台"};
  const first=chars[0];
  const rest=chars.slice(1).join("").trim();
  if(rest && !/[A-Za-z0-9\u4e00-\u9fff]/.test(first)) return {icon:first, name:rest};
  return {icon:first, name:String(cat).trim()};
}
function catHue(cat){
  let h=0;
  for(const ch of String(cat)) h=(h*33+ch.codePointAt(0))%360;
  return h;
}
function avatarBg(cat){ return "hsl("+catHue(cat)+" 52% 40%)"; }
function watchedLabel(id){
  const sec=STAT_VIDS[id]||0;
  if(sec<60) return "白名單影片";
  return "睇過 "+Math.round(sec/60)+" 分鐘";
}
function esc(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }
function extractId(raw){
  const s=String(raw||"").trim();
  const m=s.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/);
  if(m) return m[1];
  if(/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  return "";
}

function closeDrawer(){ document.body.classList.remove("drawer-open"); }
function showHome(){
  flushProgress();
  homeView.classList.add("active");
  watchView.classList.remove("active");
  document.title="寶寶電視";
  mainEl.scrollTop=0;
  if(player && player.pauseVideo){ try{ player.pauseVideo(); }catch(e){} }
}
function showWatch(){
  if(durPlayer && durPlayer.pauseVideo){ try{ durPlayer.pauseVideo(); }catch(e){} }
  homeView.classList.remove("active");
  watchView.classList.add("active");
  mainEl.scrollTop=0;
  void watchView.offsetHeight;
}

function selectCat(c){
  blip();
  const go=()=>{
    viewMode="home";
    currentCat=c;
    searchQuery="";
    searchInput.value="";
    closeSuggest();
    showHome();
    buildCats();
    buildGrid();
    closeDrawer();
  };
  if(c!=="__all__" && isCatLocked(c)){
    openPw("解鎖「"+c+"」",()=>{ unlockedCats.add(c); go(); });
    return;
  }
  go();
}
function buildCats(){
  const cats=catList();
  if(currentCat!=="__all__" && (!cats.includes(currentCat) || isCatLocked(currentCat))) currentCat="__all__";
  const searching=searchQuery.trim().length>0;
  const homeOn=viewMode==="home" && currentCat==="__all__" && !searching;
  sideHome.classList.toggle("active", homeOn);
  sideHome.setAttribute("aria-current", homeOn?"page":"false");
  sideContinue.classList.toggle("active", viewMode==="continue" && !searching);
  sideHistory.classList.toggle("active", viewMode==="history" && !searching);
  sideContinue.setAttribute("aria-current", sideContinue.classList.contains("active")?"page":"false");
  sideHistory.setAttribute("aria-current", sideHistory.classList.contains("active")?"page":"false");
  catsEl.innerHTML="";
  sideCats.innerHTML="";
  const addChip=(label,value)=>{
    const b=document.createElement("button");
    b.type="button";
    b.className="chip"+(!searching && viewMode==="home" && currentCat===value?" active":"");
    b.textContent=label;
    b.addEventListener("click",()=>selectCat(value));
    catsEl.appendChild(b);
  };
  addChip("全部","__all__");
  cats.forEach(c=>{
    const locked=LOCKED_CATS.includes(c);
    const parts=splitCat(c);
    addChip((locked?"🔒 ":"")+c, c);
    const b=document.createElement("button");
    b.type="button";
    b.className="side-item"+(!searching && viewMode==="home" && currentCat===c?" active":"");
    b.title=c;
    const ico=document.createElement("span");
    ico.className="side-ico";
    ico.textContent=locked?"🔒":parts.icon;
    const t=document.createElement("span");
    t.className="side-text";
    t.textContent=parts.name;
    b.append(ico,t);
    b.addEventListener("click",()=>selectCat(c));
    sideCats.appendChild(b);
  });
}
function renderCard(v){
  const b=document.createElement("button");
  b.type="button";
  b.className="yt-card";
  b.setAttribute("data-vid", v.id);
  const parts=splitCat(v.cat);
  const thumb=document.createElement("div");
  thumb.className="thumb";
  const img=document.createElement("img");
  img.alt="";
  img.loading="lazy";
  img.src="https://i.ytimg.com/vi/"+v.id+"/hqdefault.jpg";
  img.addEventListener("error",function onErr(){
    img.removeEventListener("error", onErr);
    img.src="https://i.ytimg.com/vi/"+v.id+"/mqdefault.jpg";
  });
  thumb.appendChild(img);
  decorateThumb(thumb, v);
  const meta=document.createElement("div");
  meta.className="meta";
  const av=document.createElement("div");
  av.className="avatar";
  av.textContent=parts.icon;
  av.style.background=avatarBg(v.cat);
  const text=document.createElement("div");
  text.className="meta-text";
  const title=document.createElement("div");
  title.className="title";
  title.textContent=v.name;
  const sub=document.createElement("div");
  sub.className="sub";
  sub.textContent=metaLine(v);
  text.append(title, sub);
  meta.append(av, text);
  b.append(thumb, meta);
  b.addEventListener("click",()=>{ blip(); playVideoObject(v); });
  return b;
}
function buildGrid(){
  const q=searchQuery.trim();
  const label=document.getElementById("resultLabel");
  const useShelves=!q && viewMode==="home" && currentCat==="__all__";
  homeView.classList.toggle("shelves-on", useShelves);
  if(useShelves){
    label.hidden=true;
    grid.innerHTML="";
    renderShelves();
    return;
  }
  document.getElementById("shelves").innerHTML="";
  grid.innerHTML="";
  let list, emptyText;
  if(q){
    list=browseVideos();
    label.hidden=false;
    label.textContent="「"+q+"」· "+list.length+" 條片";
    emptyText="片單入面冇呢個";
  }else if(viewMode==="continue"){
    list=videosFromIds(historyIds()).filter(v=>isInProgress(v.id));
    label.hidden=false;
    label.textContent="繼續睇";
    emptyText="未有睇到一半嘅片";
  }else if(viewMode==="history"){
    list=videosFromIds(historyIds());
    label.hidden=false;
    label.textContent="已睇紀錄";
    emptyText="未有睇過嘅片";
  }else if(viewMode==="saved"){
    list=videosFromIds(SAVED);
    label.hidden=false;
    label.textContent="已儲存";
    emptyText="未有儲存嘅片";
  }else{
    list=browseVideos();
    label.hidden=true;
    if(currentCat==="__all__" && VIDEOS.length && VIDEOS.every(v=>isCatLocked(v.cat))) emptyText="電視台鎖住咗，撳左邊先解鎖";
    else emptyText=currentCat==="__all__"?"未有可以播嘅片":"呢個台未有片";
  }
  if(!list.length){
    const p=document.createElement("p");
    p.className="empty";
    p.textContent=emptyText;
    grid.appendChild(p);
    return;
  }
  list.forEach(v=>grid.appendChild(renderCard(v)));
}
function renderWatch(list,i){
  const v=list[i];
  if(!v) return;
  const parts=splitCat(v.cat);
  document.getElementById("watchTitle").textContent=v.name;
  document.getElementById("watchCat").textContent=v.cat;
  const av=document.getElementById("watchAvatar");
  av.textContent=parts.icon;
  av.style.background=avatarBg(v.cat);
  paintWatchActions(v);
  paintDesc(v, list);
  const box=document.getElementById("upnext");
  box.innerHTML="";
  list.forEach((item,k)=>{
    const b=document.createElement("button");
    b.type="button";
    b.className="up-item"+(k===i?" active":"");
    b.setAttribute("data-vid", item.id);
    const thumb=document.createElement("div");
    thumb.className="up-thumb";
    const img=document.createElement("img");
    img.alt="";
    img.src="https://i.ytimg.com/vi/"+encodeURIComponent(item.id)+"/mqdefault.jpg";
    thumb.appendChild(img);
    if(k===i){
      const tag=document.createElement("span");
      tag.className="now-tag";
      tag.textContent="正在播放";
      thumb.appendChild(tag);
    }else decorateThumb(thumb, item);
    const text=document.createElement("div");
    const title=document.createElement("div");
    title.className="up-title";
    title.textContent=item.name;
    const sub=document.createElement("div");
    sub.className="up-sub";
    sub.textContent=metaLine(item);
    text.append(title,sub);
    b.append(thumb,text);
    b.addEventListener("click",()=>{ blip(); playIndex(k); });
    box.appendChild(b);
  });
}
function playVideoObject(v){
  stopMic();
  closeSuggest();
  if(isCatLocked(v.cat)){
    openPw("解鎖「"+v.cat+"」",()=>{
      unlockedCats.add(v.cat);
      buildCats(); buildGrid();
      playingCat=v.cat;
      playIndex(queueVideos().indexOf(v));
    });
    return;
  }
  playingCat=v.cat;
  playIndex(queueVideos().indexOf(v));
}

const tag=document.createElement("script");
tag.src="https://www.youtube.com/iframe_api";
tag.onerror=()=>toast("未能載入 YouTube 播放器，請檢查網絡並重新開啟頁面。");
document.head.appendChild(tag);
function onYouTubeIframeAPIReady(){
  apiReady=true;
  if(pendingIdx!==null){
    const i=pendingIdx; pendingIdx=null; playIndex(i);
  }
  if(durWanted) armDurFetch();
}

function showPlayerError(){ toast("此影片暫時未能播放，請選擇同一台其他影片。"); }
function mountOrLoad(id){
  const start=startSecondsFor(id);
  if(player && player.loadVideoById){
    player.loadVideoById({videoId:id, startSeconds:start});
    try{ player.playVideo(); }catch(e){}
    return;
  }
  if(!document.getElementById("player")) return;
  player=new YT.Player("player",{
    videoId:id,
    playerVars:{autoplay:1,rel:0,playsinline:1,modestbranding:1,iv_load_policy:3,start:start},
    events:{
      onError:()=>{ showPlayerError(); },
      onReady:(e)=>{ try{ e.target.playVideo(); }catch(err){} },
      onStateChange:(e)=>{
        if(e.data===YT.PlayerState.PAUSED) flushProgress();
        if(e.data===YT.PlayerState.ENDED){
          flushProgress(true);
          hideNext();
          const q=queueVideos();
          if(!q.length || nextCancelled) return;
          playIndex((currentIdx+1)%q.length);
        }
      }
    }
  });
}
function playIndex(i){
  if(inBedtime()){ showBed(); return; }
  if(isLocked()){ showLock(); return; }
  const list=queueVideos();
  if(!list[i]) return;
  flushProgress();
  stopMic();
  closeSuggest();
  nextCancelled=false;
  hideNext();
  currentIdx=i;
  playingId=list[i].id;
  touchHist(playingId);
  const id=list[i].id;
  const token=++playToken;
  showWatch();
  renderWatch(list,i);
  document.title=list[i].name+" - 寶寶電視";
  if(!apiReady){ pendingIdx=i; return; }
  pendingIdx=null;
  if(token!==playToken) return;
  mountOrLoad(id);
}
function syncPlaybackAfterEdit(){
  if(!playingId) return;
  const v=VIDEOS.find(x=>x.id===playingId);
  if(!v || isCatLocked(v.cat)){
    playingId=null; playingCat=null; currentIdx=-1;
    try{ if(player&&player.stopVideo) player.stopVideo(); }catch(e){}
    showHome();
    return;
  }
  playingCat=v.cat;
  currentIdx=queueVideos().indexOf(v);
  if(watchView.classList.contains("active")) renderWatch(queueVideos(), currentIdx);
}

function isLocked(){
  const lim=limitToday();
  if(lim<=0) return false;
  return usedSec >= lim*60 + bonusSec;
}
function inBedtime(){
  if(!BED.on) return false;
  if(Date.now() < bedOverrideUntil) return false;
  const now=new Date();
  const cur=now.getHours()*60+now.getMinutes();
  const [sh,sm]=BED.start.split(":").map(Number);
  const [eh,em]=BED.end.split(":").map(Number);
  const s=sh*60+sm, e=eh*60+em;
  if(s===e) return false;
  return s<e ? (cur>=s && cur<e) : (cur>=s || cur<e);
}

setInterval(()=>{
  if(player && player.getPlayerState && player.getPlayerState()===YT.PlayerState.PLAYING){
    usedSec+=5; setUsedSec(usedSec);
    const tk=todayKey();
    STAT_DAYS[tk]=(STAT_DAYS[tk]||0)+5;
    const list=queueVideos();
    if(list[currentIdx]){ STAT_VIDS[list[currentIdx].id]=(STAT_VIDS[list[currentIdx].id]||0)+5; }
    trimStats();
    store.set("statDays",STAT_DAYS); store.set("statVids",STAT_VIDS);
    flushProgress();
    if(inBedtime()){ player.pauseVideo(); showBed(); }
    else if(isLocked()){ player.pauseVideo(); showLock(); }
  }
  updateTimeLabel();
},5000);
setInterval(tickNext, 1000);

const timeLeftEl=document.getElementById("timeLeft");
function updateTimeLabel(){
  if(inBedtime()){ timeLeftEl.textContent="休息中"; timeLeftEl.classList.add("warn"); return; }
  const lim=limitToday();
  if(lim<=0){ timeLeftEl.textContent="無限時"; timeLeftEl.classList.remove("warn"); return; }
  const left=Math.max(0, lim*60+bonusSec-usedSec);
  const m=Math.ceil(left/60);
  timeLeftEl.textContent="剩 "+m+" 分";
  timeLeftEl.classList.toggle("warn", m<=5);
}
updateTimeLabel();

const lockOverlay=document.getElementById("lockOverlay");
function showLock(){ lockOverlay.classList.add("show"); }
document.getElementById("lockUnlockBtn").addEventListener("click",async ()=>{
  if(await checkPin(document.getElementById("lockPw").value, document.getElementById("lockMsg"))){
    bonusSec+=15*60; setBonus(bonusSec);
    document.getElementById("lockPw").value="";
    document.getElementById("lockMsg").textContent="";
    lockOverlay.classList.remove("show");
    updateTimeLabel();
  }
});

const bedOverlay=document.getElementById("bedOverlay");
function showBed(){ bedOverlay.classList.add("show"); }
document.getElementById("bedUnlockBtn").addEventListener("click",async ()=>{
  if(await checkPin(document.getElementById("bedPw").value, document.getElementById("bedMsg"))){
    bedOverrideUntil=Date.now()+15*60*1000;
    store.set("bedOv",bedOverrideUntil);
    document.getElementById("bedPw").value="";
    document.getElementById("bedMsg").textContent="";
    bedOverlay.classList.remove("show");
    updateTimeLabel();
  }
});

const pwOverlay=document.getElementById("pwOverlay");
let pwCallback=null;
function openPw(title,cb){
  if(!store.get('pinV2',null)) document.getElementById('pwMsg').textContent='首次使用：請家長設定 6 至 12 位數字 PIN。';
  document.getElementById('pwCancel').hidden=!store.get('pinV2',null);
  document.getElementById("pwTitle").textContent=title||"家長密碼";
  pwCallback=cb;
  pwOverlay.classList.add("show");
  document.getElementById("pwInput").focus();
}
document.getElementById("pwCancel").addEventListener("click",()=>{
  pwOverlay.classList.remove("show");
  document.getElementById("pwInput").value="";
  document.getElementById("pwMsg").textContent="";
  pwCallback=null;
});
document.getElementById("pwOk").addEventListener("click",async ()=>{
  if(await checkPin(document.getElementById("pwInput").value, document.getElementById("pwMsg"))){
    document.getElementById('pwCancel').hidden=false;
    pwOverlay.classList.remove("show");
    document.getElementById("pwInput").value="";
    document.getElementById("pwMsg").textContent="";
    const cb=pwCallback; pwCallback=null;
    if(cb) cb();
  }
});
function bindEnter(inputId, btnId){
  document.getElementById(inputId).addEventListener("keydown",e=>{
    if(e.key==="Enter") document.getElementById(btnId).click();
  });
}
bindEnter("pwInput","pwOk");
bindEnter("lockPw","lockUnlockBtn");
bindEnter("bedPw","bedUnlockBtn");

document.getElementById("themeBtn").addEventListener("click", ()=>{
  blip();
  setTheme(resolvedTheme()==="dark" ? "light" : "dark");
});
document.getElementById("themePicks").addEventListener("click", (e)=>{
  const b=e.target.closest("button");
  if(!b) return;
  blip();
  setTheme(b.getAttribute("data-theme-pick"));
});
document.getElementById("gearBtn").addEventListener("click",()=>{ blip(); closeDrawer(); openPw("家長密碼",openSettings); });
document.getElementById("sideSettings").addEventListener("click",()=>{ blip(); closeDrawer(); openPw("家長密碼",openSettings); });
document.getElementById("brandHome").addEventListener("click",()=>selectCat("__all__"));
document.getElementById("sideHome").addEventListener("click",()=>selectCat("__all__"));
sideContinue.addEventListener("click",()=>openLibrary("continue"));
sideHistory.addEventListener("click",()=>openLibrary("history"));
document.getElementById("subBtn").addEventListener("click", ()=>{
  const v=currentVideo(); if(!v) return;
  blip();
  const i=SUBS.indexOf(v.cat);
  if(i>=0) SUBS.splice(i,1); else SUBS.push(v.cat);
  store.set("subs", SUBS);
  paintWatchActions(v);
});
document.getElementById("likeBtn").addEventListener("click", ()=>{
  const v=currentVideo(); if(!v) return;
  blip();
  if(REACT[v.id]==="like") delete REACT[v.id];
  else REACT[v.id]="like";
  store.set("react", REACT);
  paintWatchActions(v);
});
document.getElementById("dislikeBtn").addEventListener("click", ()=>{
  const v=currentVideo(); if(!v) return;
  blip();
  if(REACT[v.id]==="dislike") delete REACT[v.id];
  else REACT[v.id]="dislike";
  store.set("react", REACT);
  paintWatchActions(v);
});
document.getElementById("saveBtn").addEventListener("click", ()=>{
  const v=currentVideo(); if(!v) return;
  blip();
  const i=SAVED.indexOf(v.id);
  if(i>=0) SAVED.splice(i,1); else SAVED.unshift(v.id);
  store.set("saved", SAVED);
  paintWatchActions(v);
});
document.getElementById("shareBtn").addEventListener("click", ()=>{ shareCurrent(); });
document.getElementById("watchDesc").addEventListener("click", ()=>{
  const box=document.getElementById("watchDesc");
  const open=box.classList.toggle("open");
  document.getElementById("descMore").textContent=open?"收起":"更多";
  box.setAttribute("aria-expanded", open?"true":"false");
});
document.getElementById("nextCancel").addEventListener("click", ()=>{
  nextCancelled=true;
  hideNext();
});
document.getElementById("nextGo").addEventListener("click", ()=>{
  const q=queueVideos();
  if(!q.length) return;
  blip();
  nextCancelled=false;
  playIndex((currentIdx+1)%q.length);
});
document.getElementById("menuBtn").addEventListener("click",()=>{
  if(window.matchMedia("(max-width: 799px)").matches) document.body.classList.toggle("drawer-open");
  else document.body.classList.toggle("mini");
});
document.getElementById("scrim").addEventListener("click",closeDrawer);
window.addEventListener("resize",()=>{ if(window.innerWidth>=800) closeDrawer(); });

document.getElementById("searchForm").addEventListener("submit",e=>{
  e.preventDefault();
  closeSuggest();
  searchInput.blur();
});
searchInput.addEventListener("input",()=>{
  searchQuery=searchInput.value;
  if(watchView.classList.contains("active")) showHome();
  buildCats();
  buildGrid();
  renderSuggest();
});
searchInput.addEventListener("keydown", e=>{
  if(e.isComposing) return;
  const open=suggestEl.classList.contains("show");
  const n=suggestEl.children.length;
  if(e.key==="ArrowDown" && open){
    e.preventDefault();
    suggestHi=Math.min(n-1, suggestHi+1);
    paintSuggest();
  }else if(e.key==="ArrowUp" && open){
    e.preventDefault();
    suggestHi=Math.max(-1, suggestHi-1);
    paintSuggest();
  }else if(e.key==="Enter" && open && suggestHi>=0){
    e.preventDefault();
    suggestEl.children[suggestHi].click();
  }else if(e.key==="Escape"){
    closeSuggest();
  }
});
suggestEl.addEventListener("mousedown", e=>e.preventDefault());
document.addEventListener("click", e=>{
  if(!e.target.closest(".search-wrap")) closeSuggest();
});
micBtn.addEventListener("click", ()=>{
  const SR=window.SpeechRecognition || window.webkitSpeechRecognition;
  if(!SR){ toast("呢個瀏覽器未支援語音搜尋"); return; }
  if(rec){ stopMic(); return; }
  try{ rec=new SR(); }
  catch(e){ rec=null; toast("語音搜尋開唔到"); return; }
  rec.lang="zh-HK";
  rec.interimResults=true;
  rec.continuous=false;
  rec.onresult=(ev)=>{
    let said="";
    for(let i=0;i<ev.results.length;i++) said+=ev.results[i][0].transcript;
    searchInput.value=said;
    searchQuery=said;
    if(watchView.classList.contains("active")) showHome();
    buildCats();
    buildGrid();
    renderSuggest();
  };
  rec.onerror=(ev)=>{
    const code=ev && ev.error;
    if(code==="not-allowed") toast("請允許用麥克風");
    else if(code==="no-speech") toast("聽唔到聲");
    else if(code && code!=="aborted") toast("語音搜尋開唔到");
  };
  rec.onend=()=>{
    rec=null;
    micBtn.classList.remove("live");
  };
  try{
    rec.start();
    micBtn.classList.add("live");
  }catch(e){
    rec=null;
    micBtn.classList.remove("live");
    toast("語音搜尋開唔到");
  }
});

const vlist=document.getElementById("vlist");
let draftVideos=[];
let draftSeq=1;
let openCats=new Set();
let catFilter={};
function draftCat(v){
  return (v.cat||"").trim() || "📺 節目台";
}
function snapshotDraftFromDom(){
  vlist.querySelectorAll(".vrow").forEach(r=>{
    const item=draftVideos.find(v=>v.key===r.dataset.key);
    if(!item) return;
    item.cat=r.querySelector(".vc").value;
    item.name=r.querySelector(".vn").value;
    item.id=r.querySelector(".vi").value;
  });
}
function focusPlaylist(focus){
  if(!focus) return;
  if(focus.kind==="search"){
    let input=null;
    vlist.querySelectorAll("input.cat-search").forEach(el=>{
      if(el.dataset.cat===focus.cat) input=el;
    });
    if(input){
      input.focus();
      if(typeof focus.caret==="number"){
        try{ input.setSelectionRange(focus.caret, focus.caret); }catch(e){}
      }
    }
    return;
  }
  if(focus.kind==="row"){
    const row=vlist.querySelector('.vrow[data-key="'+focus.key+'"]');
    const el=row && row.querySelector("."+focus.field);
    if(el){
      el.focus();
      if(typeof focus.caret==="number"){
        try{ el.setSelectionRange(focus.caret, focus.caret); }catch(e){}
      }
    }
  }
}
function renderPlaylist(focus){
  snapshotDraftFromDom();
  const cats=[];
  draftVideos.forEach(v=>{
    const c=draftCat(v);
    if(!cats.includes(c)) cats.push(c);
  });
  vlist.innerHTML="";
  if(!cats.length){
    vlist.innerHTML='<div class="fold-hint">未有片</div>';
    focusPlaylist(focus);
    return;
  }
  cats.forEach(cat=>{
    const items=draftVideos.filter(v=>draftCat(v)===cat);
    const open=openCats.has(cat);
    const head=document.createElement("button");
    head.type="button";
    head.className="cat-fold"+(open?" open":"");
    head.setAttribute("aria-expanded", open?"true":"false");
    head.innerHTML='<span class="chev">'+(open?"▾":"▸")+'</span><span class="cat-name">'+esc(cat)+'</span><span class="cat-count">· '+items.length+" 條</span>";
    head.addEventListener("click",()=>{
      if(openCats.has(cat)) openCats.delete(cat);
      else openCats.add(cat);
      renderPlaylist();
    });
    vlist.appendChild(head);
    if(!open) return;
    const body=document.createElement("div");
    body.className="cat-body";
    const search=document.createElement("input");
    search.type="text";
    search.className="cat-search";
    search.placeholder="搜尋呢個台的片名或 ID";
    search.value=catFilter[cat]||"";
    search.dataset.cat=cat;
    search.addEventListener("input",()=>{
      catFilter[cat]=search.value;
      renderPlaylist({kind:"search", cat:cat, caret:search.selectionStart});
    });
    body.appendChild(search);
    const q=(catFilter[cat]||"").trim().toLowerCase();
    const big=items.length>40;
    const pinned=items.filter(v=>!String(v.name||"").trim() || !String(v.id||"").trim());
    const pinnedKeys=new Set(pinned.map(v=>v.key));
    let matched=items.filter(v=>!pinnedKeys.has(v.key));
    if(big && !q) matched=[];
    else if(q) matched=matched.filter(v=>(v.name||"").toLowerCase().includes(q) || (v.id||"").toLowerCase().includes(q));
    const capped=matched.length>40;
    if(capped) matched=matched.slice(0,40);
    const visible=new Set([...pinned.map(v=>v.key), ...matched.map(v=>v.key)]);
    const shown=items.filter(v=>visible.has(v.key));
    if(big && !q && matched.length===0){
      const hint=document.createElement("div");
      hint.className="fold-hint";
      hint.textContent="呢個台有 "+items.length+" 條。打片名或影片 ID 先列出，方便刪某一集。";
      body.appendChild(hint);
    }else if(q && matched.length===0){
      const hint=document.createElement("div");
      hint.className="fold-hint";
      hint.textContent="呢個台冇呢個";
      body.appendChild(hint);
    }else if(capped){
      const hint=document.createElement("div");
      hint.className="fold-hint";
      hint.textContent="只顯示頭 40 條。打多幾個字可以收窄。";
      body.appendChild(hint);
    }
    shown.forEach(v=>addVRow(body, v));
    vlist.appendChild(body);
  });
  focusPlaylist(focus);
}
function addVRow(box, item){
  const row=document.createElement("div");
  row.className="vrow";
  row.dataset.key=item.key;
  row.innerHTML='<input type="text" class="vc" placeholder="台" value="'+esc(item.cat||"")+'">'+
                '<input type="text" class="vn" placeholder="名" value="'+esc(item.name||"")+'">'+
                '<button class="del" type="button" title="刪除">✕</button>'+
                '<input type="text" class="vi" placeholder="影片 ID / link" value="'+esc(item.id||"")+'">';
  row.querySelectorAll("input").forEach(input=>{
    input.addEventListener("input",()=>{
      item.cat=row.querySelector(".vc").value;
      item.name=row.querySelector(".vn").value;
      item.id=row.querySelector(".vi").value;
    });
  });
  row.querySelector(".del").addEventListener("click",()=>{
    snapshotDraftFromDom();
    draftVideos=draftVideos.filter(v=>v.key!==item.key);
    renderPlaylist();
  });
  box.appendChild(row);
}
document.getElementById("addRow").addEventListener("click",()=>{
  snapshotDraftFromDom();
  const last=draftVideos[draftVideos.length-1];
  const cat=last?last.cat:"📺 節目台";
  const item={key:"n"+(draftSeq++), cat:cat, name:"", id:""};
  draftVideos.push(item);
  const c=draftCat(item);
  openCats.add(c);
  catFilter[c]="";
  renderPlaylist({kind:"row", key:item.key, field:"vn"});
});
function fmtSec(s){ return Math.floor(s/60)+" 分 "+(s%60)+" 秒"; }
function fmtMin(s){ return Math.round(s/60)+" 分鐘"; }

function renderLockCats(){
  const box=document.getElementById("lockCatList");
  box.innerHTML="";
  catList().forEach(c=>{
    const lb=document.createElement("label");
    lb.className="chk";
    lb.innerHTML='<input type="checkbox" value="'+esc(c)+'"'+(LOCKED_CATS.includes(c)?" checked":"")+'> '+esc(c);
    box.appendChild(lb);
  });
  if(!catList().length) box.innerHTML='<p style="margin:0;font-size:13px">未有台</p>';
}

function renderStats(){
  const daysBox=document.getElementById("statDays");
  daysBox.innerHTML="";
  const days=[];
  for(let i=6;i>=0;i--){
    const d=new Date(); d.setDate(d.getDate()-i);
    const k=d.getFullYear()+"-"+(d.getMonth()+1)+"-"+d.getDate();
    days.push({label:(d.getMonth()+1)+"/"+d.getDate(), sec:STAT_DAYS[k]||0});
  }
  const max=Math.max(60,...days.map(d=>d.sec));
  days.forEach(d=>{
    const row=document.createElement("div");
    row.innerHTML='<div class="statrow"><span>'+d.label+'</span><b>'+fmtMin(d.sec)+'</b></div>'+
                  '<div class="statbar"><div style="width:'+Math.round(d.sec/max*100)+'%"></div></div>';
    daysBox.appendChild(row);
  });
  const vidsBox=document.getElementById("statVids");
  vidsBox.innerHTML="";
  const top=Object.entries(STAT_VIDS).sort((a,b)=>b[1]-a[1]).slice(0,5);
  if(!top.length){ vidsBox.innerHTML='<p style="margin:0;font-size:13px">未有記錄</p>'; return; }
  top.forEach(([vid,sec])=>{
    const v=VIDEOS.find(x=>x.id===vid);
    const row=document.createElement("div");
    row.className="statrow";
    row.innerHTML='<span>'+esc(v?v.name:vid)+'</span><b>'+fmtMin(sec)+'</b>';
    vidsBox.appendChild(row);
  });
}

function openSettings(){
  draftVideos=VIDEOS.map(v=>({key:"k"+(draftSeq++), cat:v.cat, name:v.name, id:v.id}));
  openCats=new Set();
  catFilter={};
  renderPlaylist();
  document.getElementById("setLimitWd").value=LIMIT_WD;
  document.getElementById("setLimitWe").value=LIMIT_WE;
  document.getElementById("usedToday").textContent=fmtSec(usedSec);
  document.getElementById("bedOn").checked=!!BED.on;
  document.getElementById("bedStart").value=BED.start;
  document.getElementById("bedEnd").value=BED.end;
  document.getElementById("sndOn").checked=SND;
  document.getElementById("setPw").value="";
  document.getElementById("syncCode").value="";
  document.getElementById("setMsg").textContent="";
  renderLockCats();
  renderStats();
  paintCloudStatus();
  document.getElementById("setOverlay").classList.add("show");
}
document.getElementById("setCancel").addEventListener("click",()=>document.getElementById("setOverlay").classList.remove("show"));
document.getElementById("resetToday").addEventListener("click",()=>{
  usedSec=0; setUsedSec(0); bonusSec=0; setBonus(0);
  document.getElementById("usedToday").textContent=fmtSec(0);
  updateTimeLabel();
  const m=document.getElementById("setMsg");
  m.textContent="已重設今日計時 ✓"; m.className="msg ok";
});

function exportCode(){
  const data={v:2,videos:VIDEOS,limitWd:LIMIT_WD,limitWe:LIMIT_WE,bed:BED,lockedCats:LOCKED_CATS,snd:SND,theme:THEME};
  return "BTV2."+btoa(unescape(encodeURIComponent(JSON.stringify(data))));
}
document.getElementById("exportBtn").addEventListener("click",()=>{
  const ta=document.getElementById("syncCode");
  ta.value=exportCode();
  ta.select();
  try{ document.execCommand("copy"); }catch(e){}
  const m=document.getElementById("setMsg");
  m.textContent="同步碼已產生（已嘗試複製）✓"; m.className="msg ok";
});
document.getElementById("importBtn").addEventListener("click",async ()=>{
  const m=document.getElementById("setMsg");
  const raw=document.getElementById("syncCode").value.trim();
  if(!/^BTV[12]\./.test(raw)){ m.textContent="同步碼格式唔啱"; m.className="msg err"; return; }
  try{
    const data=JSON.parse(decodeURIComponent(escape(atob(raw.slice(5)))));
    if(!Array.isArray(data.videos)||!data.videos.length) throw 0;
    validateBackup(data);
    VIDEOS=data.videos.map(v=>({cat:v.cat||"📺 節目台",name:String(v.name),id:String(v.id)}));
    LIMIT_WD=data.limitWd||0; LIMIT_WE=data.limitWe||0;
    BED=data.bed&&typeof data.bed==="object"?data.bed:BED;
    LOCKED_CATS=Array.isArray(data.lockedCats)?data.lockedCats:[];
    SND=data.snd!==false;
    // Legacy backup PIN is intentionally ignored.
    if(data.theme==="light"||data.theme==="dark"||data.theme==="auto") setTheme(data.theme);
    store.set("cloudDirty",true);
    store.set("videos",VIDEOS); store.set("limitWd",LIMIT_WD); store.set("limitWe",LIMIT_WE);
    store.set("bed",BED); store.set("lockedCats",LOCKED_CATS); store.set("snd",SND);
    unlockedCats.clear();
    buildCats(); buildGrid(); updateTimeLabel(); syncPlaybackAfterEdit();
    openSettings();
    const done=document.getElementById("setMsg");
    if(!cloudOn()){
      done.textContent="匯入成功 ✓";
      done.className="msg ok";
      return;
    }
    const token=await ensureToken();
    if(!token){
      done.textContent="已匯入呢部機。未登入，未蓋過全家片單。";
      done.className="msg ok";
      return;
    }
    try{
      await pushShared(VIDEOS, householdFromState());
      store.set("cloudPick","cloud");
      done.textContent="匯入成功，並已寫入全家片單 ✓";
      done.className="msg ok";
    }catch(err){
      done.textContent="已匯入呢部機，但雲端寫入失敗";
      done.className="msg err";
    }
  }catch(e){
    m.textContent="同步碼解讀失敗，請檢查有冇貼漏"; m.className="msg err";
  }
});
