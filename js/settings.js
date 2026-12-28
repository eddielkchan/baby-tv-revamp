document.getElementById("setSave").addEventListener("click",async ()=>{
  snapshotDraftFromDom();
  const list=[]; let bad=false;
  draftVideos.forEach(v=>{
    const c=(v.cat||"").trim()||"📺 節目台";
    const n=(v.name||"").trim();
    const rawId=(v.id||"").trim();
    const id=extractId(rawId);
    if(!n && !rawId) return;
    if(!n || !id){ bad=true; return; }
    list.push({cat:c,name:n,id:id});
  });
  const msg=document.getElementById("setMsg");
  if(bad){ msg.textContent="有啲行填得唔啱：名唔可以空，ID 要係 11 個字（或貼成條 link）"; msg.className="msg err"; return; }
  if(list.length===0){ msg.textContent="至少要有一條片"; msg.className="msg err"; return; }

  const proposedPin=document.getElementById("setPw").value.trim();
  if(proposedPin && !validPin(proposedPin)){ msg.textContent="請輸入 6 至 12 位數字 PIN"; msg.className="msg err"; return; }
  if(new Set(list.map(v=>v.id)).size!==list.length){ msg.textContent="影片 ID 不可重複"; msg.className="msg err"; return; }
  try { validateVideos(list); if(proposedPin) await setPin(proposedPin); }
  catch(e){ msg.textContent='未能儲存，請檢查片名、台名及 PIN 設定。'; msg.className='msg err'; return; }
  store.set("cloudDirty",true);
  VIDEOS=list; store.set("videos",VIDEOS);
  LIMIT_WD=Math.max(0, Math.min(600, parseInt(document.getElementById("setLimitWd").value)||0));
  LIMIT_WE=Math.max(0, Math.min(600, parseInt(document.getElementById("setLimitWe").value)||0));
  store.set("limitWd",LIMIT_WD); store.set("limitWe",LIMIT_WE);
  BED={
    on:document.getElementById("bedOn").checked,
    start:document.getElementById("bedStart").value||"20:00",
    end:document.getElementById("bedEnd").value||"07:00"
  };
  store.set("bed",BED);
  LOCKED_CATS=[...document.querySelectorAll("#lockCatList input:checked")].map(i=>i.value)
              .filter(c=>list.some(v=>v.cat===c));
  store.set("lockedCats",LOCKED_CATS);
  SND=document.getElementById("sndOn").checked;
  store.set("snd",SND);
  unlockedCats.clear();
  buildCats(); buildGrid(); updateTimeLabel(); syncPlaybackAfterEdit();
  if(!cloudOn()){
    msg.textContent="已儲存 ✓"; msg.className="msg ok";
    setTimeout(()=>document.getElementById("setOverlay").classList.remove("show"),700);
    return;
  }
  const token=await ensureToken();
  if(!token){
    msg.textContent="已儲存呢部機。未登入雲端，未寫入全家片單。";
    msg.className="msg err";
    return;
  }
  try{
    await pushShared(VIDEOS, householdFromState());
    store.set("cloudPick","cloud");
    wantUpload=false;
    msg.textContent="已儲存，其他裝置下次打開會跟到 ✓";
    msg.className="msg ok";
    setTimeout(()=>document.getElementById("setOverlay").classList.remove("show"),900);
  }catch(err){
    msg.textContent="呢部機已儲存，但雲端寫入失敗。請再試。";
    msg.className="msg err";
  }
});

const themeMq=window.matchMedia("(prefers-color-scheme: dark)");
if(themeMq.addEventListener) themeMq.addEventListener("change", ()=>{ if(THEME==="auto") applyTheme(); });
applyTheme();
buildCats();
buildGrid();
if(inBedtime()) showBed();
else if(isLocked()) showLock();
consumeHash();
pullCloud();
if(!store.get('pinV2',null)) openPw('首次設定家長 PIN',()=>{});
window.addEventListener("hashchange", consumeHash);
document.addEventListener("pointerdown", ()=>{ durWanted=true; armDurFetch(); }, {once:true});
