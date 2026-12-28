const CLOUD = { url: "https://wnsnklermbpvoguxyjiw.supabase.co", anon: "sb_publishable_f2JFfRt3WmRChS-rtGG4bg_3hTT9W6-" };
let pendingCloud = null;
let wantUpload = false;
let cloudVersion = null;
let syncState = "尚未同步";
let syncing = false;
function updateSyncStatus(message){ syncState=message; paintCloudStatus(); }

function cloudOn(){ return !!(CLOUD.url && CLOUD.anon); }
function normVideos(list){
  return (Array.isArray(list)?list:[]).map(v=>({
    cat: String((v && v.cat) || "📺 節目台"),
    name: String((v && v.name) || ""),
    id: String((v && (v.id || v.youtube_id)) || "")
  }));
}
function sameVideos(a, b){
  if(a.length!==b.length) return false;
  for(let i=0;i<a.length;i++){
    if(a[i].cat!==b[i].cat || a[i].name!==b[i].name || a[i].id!==b[i].id) return false;
  }
  return true;
}
function householdFromState(){
  return {
    limit_wd: LIMIT_WD|0,
    limit_we: LIMIT_WE|0,
    bed_on: !!BED.on,
    bed_start: BED.start || "20:00",
    bed_end: BED.end || "07:00",
    locked_cats: Array.isArray(LOCKED_CATS) ? LOCKED_CATS.slice() : [],
    sound: SND!==false
  };
}
function normHouse(h){
  const locked = Array.isArray(h && h.locked_cats) ? h.locked_cats.map(String).sort() : [];
  return {
    limit_wd: (h && h.limit_wd) | 0,
    limit_we: (h && h.limit_we) | 0,
    bed_on: !!(h && h.bed_on),
    bed_start: (h && h.bed_start) || "20:00",
    bed_end: (h && h.bed_end) || "07:00",
    locked: locked.join("\n"),
    sound: !h || h.sound!==false
  };
}
function sameHouse(a, b){
  const x=normHouse(a), y=normHouse(b);
  return x.limit_wd===y.limit_wd && x.limit_we===y.limit_we && x.bed_on===y.bed_on
    && x.bed_start===y.bed_start && x.bed_end===y.bed_end && x.locked===y.locked && x.sound===y.sound;
}
function cloudBase(){ return String(CLOUD.url||"").replace(/\/$/,""); }
async function cloudRequest(path, opts){
  const res = await fetch(cloudBase()+path, { ...opts, signal: AbortSignal.timeout(15000), cache:"no-store" });
  const text = await res.text();
  if(!res.ok){ const err=new Error(String(res.status)); err.status=res.status; throw err; }
  if(!text) return null;
  return JSON.parse(text);
}
function saveCloudSession(data, email){
  sessionStore.set("cloudAuth", {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: data.expires_at || Math.floor(Date.now()/1000)+(data.expires_in||3600),
    email: email || (data.user && data.user.email) || ""
  });
}
async function ensureToken(){
  if(!cloudOn()) return null;
  const s = sessionStore.get("cloudAuth", null);
  if(!s || !s.access_token || !s.refresh_token) return null;
  if(!s.expires_at || s.expires_at-60 > Date.now()/1000) return s.access_token;
  try{
    const data = await cloudRequest("/auth/v1/token?grant_type=refresh_token", {
      method:"POST",
      headers:{ apikey:CLOUD.anon, "Content-Type":"application/json" },
      body: JSON.stringify({ refresh_token:s.refresh_token })
    });
    if(!data || !data.access_token) throw new Error("refresh");
    saveCloudSession(data, s.email);
    return data.access_token;
  }catch(e){
    sessionStore.set("cloudAuth", null);
    return null;
  }
}
async function loginCloud(email, password){
  const data = await cloudRequest("/auth/v1/token?grant_type=password", {
    method:"POST",
    headers:{ apikey:CLOUD.anon, "Content-Type":"application/json" },
    body: JSON.stringify({ email:email, password:password })
  });
  if(!data || !data.access_token) throw new Error("login");
  saveCloudSession(data, email);
}
async function logoutCloud(){
  const s = sessionStore.get("cloudAuth", null);
  sessionStore.set("cloudAuth", null);
  paintCloudStatus();
  if(!s || !s.access_token || !cloudOn()) return;
  try{
    await fetch(cloudBase()+"/auth/v1/logout", {
      method:"POST",
      headers:{ apikey:CLOUD.anon, Authorization:"Bearer "+s.access_token, "Content-Type":"application/json" }
    });
  }catch(e){}
}
function authHeaders(token){
  return {
    apikey: CLOUD.anon,
    Authorization: "Bearer "+token,
    "Content-Type":"application/json",
    Accept:"application/json"
  };
}
async function pushShared(videos, house){
  if(syncing) throw new Error('sync-in-progress');
  if(pendingCloud && !wantUpload) throw new Error('Resolve the cloud conflict before saving');
  syncing=true;
  try {
    const token=await ensureToken();
    if(!token) throw new Error('login');
    if(cloudVersion===null) throw new Error('未取得雲端版本，請先同步');
    const rows=normVideos(videos).map((v,position)=>({youtube_id:v.id,cat:v.cat,name:v.name,position}));
    validateVideos(rows.map(v=>({id:v.youtube_id,cat:v.cat,name:v.name})));
    const result=await cloudRequest('/rest/v1/rpc/save_shared_v2', {
      method:'POST',headers:authHeaders(token),
      body:JSON.stringify({expected_version:cloudVersion,catalog:rows,settings:house})
    });
    if(!Number.isSafeInteger(result)) throw new Error('Invalid cloud revision');
    cloudVersion=result;
    pendingCloud=null;
    store.set('cloudDirty',false);
    updateSyncStatus('已同步 '+new Date().toLocaleString('zh-HK'));
  } catch(e){
    store.set('cloudDirty',true);
    updateSyncStatus(e.status===409?'版本衝突：先匯出本機備份，再重新同步。':'雲端儲存失敗；本機副本已保留。');
    throw e;
  } finally { syncing=false; }
}
function refreshGates(){
  if(inBedtime()){
    showBed();
    document.getElementById("lockOverlay").classList.remove("show");
    return;
  }
  document.getElementById("bedOverlay").classList.remove("show");
  if(isLocked()) showLock();
  else document.getElementById("lockOverlay").classList.remove("show");
}
function applyShared(videos, house){
  VIDEOS = normVideos(videos);
  LIMIT_WD = Math.max(0, Math.min(600, house.limit_wd|0));
  LIMIT_WE = Math.max(0, Math.min(600, house.limit_we|0));
  BED = { on:!!house.bed_on, start:house.bed_start||"20:00", end:house.bed_end||"07:00" };
  LOCKED_CATS = Array.isArray(house.locked_cats) ? house.locked_cats.map(String) : [];
  SND = house.sound!==false;
  store.set("videos", VIDEOS);
  store.set("limitWd", LIMIT_WD);
  store.set("limitWe", LIMIT_WE);
  store.set("bed", BED);
  store.set("lockedCats", LOCKED_CATS);
  store.set("snd", SND);
  unlockedCats.clear();
  buildCats();
  buildGrid();
  updateTimeLabel();
  syncPlaybackAfterEdit();
  if(document.getElementById("setOverlay").classList.contains("show")) openSettings();
  refreshGates();
}
function paintCloudStatus(){
  const panel = document.getElementById("cloudPanel");
  if(!panel) return;
  if(!cloudOn()){ panel.hidden = true; return; }
  panel.hidden = false;
  const s = sessionStore.get("cloudAuth", null);
  const logged = !!(s && s.access_token);
  document.getElementById("cloudLoginBox").hidden = logged;
  document.getElementById("cloudLogoutBtn").hidden = !logged;
  const st = document.getElementById("cloudStatus");
  if(logged){
    st.textContent = "已登入 "+(s.email||"")+"。儲存會寫入全家片單。";
    st.className = "msg ok";
  }else{
    st.textContent = "未登入。而家儲存只留喺呢部機，其他裝置唔會跟。";
    st.className = "msg";
  }
  st.textContent += " · " + syncState;
  const email = document.getElementById("cloudEmail");
  if(email && !email.value && s && s.email) email.value = s.email;
}
async function pullCloud(){
  if(!cloudOn() || syncing) return;
  syncing=true;
  updateSyncStatus('同步中…');
  try {
    let remote;
    try {
      remote=await cloudRequest('/rest/v1/rpc/read_shared_v2', {
        method:'POST',headers:{apikey:CLOUD.anon,'Content-Type':'application/json'},body:'{}'
      });
    } catch(e){
      if(e.status!==404) throw e;
      // Compatibility read only. Never use the legacy unversioned write endpoints.
      const headers={apikey:CLOUD.anon,Accept:'application/json'};
      const videos=[];
      for(let from=0;from<10000;from+=1000){
        const batch=await cloudRequest('/rest/v1/videos?select=youtube_id,cat,name,position&order=position.asc',{headers:{...headers,Range:from+'-'+(from+999)}});
        videos.push(...batch); if(batch.length<1000)break;
      }
      const houses=await cloudRequest('/rest/v1/household?id=eq.1',{headers});
      remote={videos,house:houses[0],version:null};
    }
    if(!remote || !Array.isArray(remote.videos) || !remote.house || !(remote.version===null||Number.isSafeInteger(remote.version))) throw new Error('Invalid cloud snapshot');
    cloudVersion=remote.version;
    const remoteVideos=normVideos(remote.videos);
    const house=remote.house;
    if(!remoteVideos.length){ updateSyncStatus('雲端未有片單；登入家長帳戶儲存可建立。'); return; }
    validateVideos(remoteVideos);
    const differ=!sameVideos(normVideos(VIDEOS),remoteVideos)||!sameHouse(householdFromState(),house);
    const pick=store.get('cloudPick',null);
    if(!differ){pendingCloud=null;store.set('cloudPick','cloud');store.set('cloudDirty',false);}
    else if(!store.get('cloudDirty',false) && (!LOCAL_SAVED || pick==='cloud') && !document.getElementById('setOverlay').classList.contains('show')){
      pendingCloud=null;applyShared(remoteVideos,house);store.set('cloudPick','cloud');
    } else {
      pendingCloud={videos:remoteVideos,house};
      document.getElementById('cloudChoice').classList.add('show');
    }
    updateSyncStatus((remote.version===null?'舊版資料庫（唯讀，需升級） · ':'')+'最後讀取 '+new Date().toLocaleString('zh-HK'));
  } catch(e){
    // Older deployments still support read-only access until the migration is installed.
    updateSyncStatus('未能同步（請檢查網絡或資料庫版本）；使用本機副本。');
  } finally { syncing=false; }
}
document.getElementById("cloudKeep").addEventListener("click", ()=>{
  document.getElementById("cloudChoice").classList.remove("show");
});
document.getElementById("cloudUseRemote").addEventListener("click", ()=>{
  openPw("用全家片單", ()=>{
    if(!pendingCloud) return;
    applyShared(pendingCloud.videos, pendingCloud.house);
    store.set("cloudDirty",false);
    store.set("cloudPick","cloud");
    pendingCloud = null;
    document.getElementById("cloudChoice").classList.remove("show");
  });
});
document.getElementById("cloudUseDevice").addEventListener("click", ()=>{
  openPw("上傳呢部機的片單", ()=>{
    document.getElementById("cloudChoice").classList.remove("show");
    store.set("cloudPick","device");
    wantUpload = true;
    openSettings();
    ensureToken().then(async token=>{
      const m = document.getElementById("setMsg");
      if(!token){
        m.textContent = "請登入雲端。登入後會將呢部機的片單變成全家片單。";
        m.className = "msg err";
        const email = document.getElementById("cloudEmail");
        if(email) email.focus();
        return;
      }
      try{
        await pushShared(VIDEOS, householdFromState());
        store.set("cloudPick","cloud");
        wantUpload = false;
        m.textContent = "已將呢部機的片單寫成全家片單 ✓";
        m.className = "msg ok";
        paintCloudStatus();
      }catch(e){
        m.textContent = "上傳失敗。登入後再按儲存。";
        m.className = "msg err";
      }
    });
  });
});
document.getElementById("cloudLoginBtn").addEventListener("click", async ()=>{
  const m = document.getElementById("setMsg");
  const email = document.getElementById("cloudEmail").value.trim();
  const password = document.getElementById("cloudPass").value;
  if(!email || !password){ m.textContent="請填電郵同雲端密碼"; m.className="msg err"; return; }
  try{
    await loginCloud(email, password);
    document.getElementById("cloudPass").value = "";
    paintCloudStatus();
    if(wantUpload){
      await pushShared(VIDEOS, householdFromState());
      store.set("cloudPick","cloud");
      wantUpload = false;
      m.textContent = "已登入，並將呢部機的片單寫成全家片單 ✓";
    }else{
      m.textContent = "已登入 ✓";
    }
    m.className = "msg ok";
  }catch(e){
    m.textContent = "登入失敗，請檢查電郵同密碼";
    m.className = "msg err";
  }
});
document.getElementById("cloudLogoutBtn").addEventListener("click", ()=>{ logoutCloud(); });
document.getElementById("cloudRetryBtn").addEventListener("click",()=>pullCloud());
document.getElementById('cloudRestoreBtn').addEventListener('click',async ()=>{
  const token=await ensureToken();
  if(!token||!Number.isSafeInteger(cloudVersion)||cloudVersion<1){updateSyncStatus('請登入並先同步有效的雲端版本。');return;}
  if(syncing||!confirm('恢復上一個雲端版本？目前雲端亦會保存為歷史版本。'))return;
  syncing=true;
  try {
    await cloudRequest('/rest/v1/rpc/restore_shared_v2',{method:'POST',headers:authHeaders(token),body:JSON.stringify({expected_version:cloudVersion})});
    store.set('cloudDirty',false);
    document.getElementById('setOverlay').classList.remove('show');
  }catch(e){updateSyncStatus('恢復失敗；版本可能已變更或沒有上一個版本。');return;}
  finally {syncing=false;}
  await pullCloud();
});
