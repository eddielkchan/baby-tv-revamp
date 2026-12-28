const makeStore = target => ({
  get(k, fallback){try{const v=target.getItem('btv_'+k);return v===null?fallback:JSON.parse(v);}catch(e){return fallback;}},
  set(k,v){try{target.setItem('btv_'+k,JSON.stringify(v));}catch(e){}},
  remove(k){try{target.removeItem('btv_'+k);}catch(e){}}
});
const store=makeStore(localStorage);
const sessionStore=makeStore(sessionStorage);
const pinIterations=600000;
let pinBusy=false;
function validPin(pin){return /^\d{6,12}$/.test(pin);}
function hex(buffer){return Array.from(new Uint8Array(buffer),b=>b.toString(16).padStart(2,'0')).join('');}
function unhex(str){return Uint8Array.from(str.match(/../g),v=>parseInt(v,16));}
async function pinHash(pin,salt){
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:unhex(salt),iterations:pinIterations},key,256));
}
async function setPin(pin){
  const salt=hex(crypto.getRandomValues(new Uint8Array(16)));
  const hash=await pinHash(pin,salt);
  store.set('pinV2',{salt,hash});
  if(store.get('pinV2',null)?.hash!==hash) throw Error('PIN storage unavailable');
  store.remove('pw');store.remove('pinAttempts');
}
async function initPin(){
  const old=store.get('pw',null);
  if(!store.get('pinV2',null) && old && old!=='1234') await setPin(String(old));
  store.remove('pw');
  store.remove('cloudAuth');
}
async function checkPin(input,message){
  if(pinBusy) return false;
  pinBusy=true;
  try {
    const attempts=store.get('pinAttempts',{count:0,until:0});
    if(attempts.until>Date.now()){message.textContent='嘗試次數太多，請稍後再試。';return false;}
    const saved=store.get('pinV2',null);
    if(!saved){
      if(!validPin(input)){message.textContent='首次設定：請家長輸入新的 6 至 12 位數字 PIN。';return false;}
      if(!confirm('將這組數字設定為這部裝置的家長 PIN？')) return false;
      await setPin(input);return true;
    }
    if(await pinHash(input,saved.salt)===saved.hash){store.remove('pinAttempts');return true;}
    const count=attempts.until?1:attempts.count+1;
    store.set('pinAttempts',{count,until:count>=5?Date.now()+60000:0});
    message.textContent=count>=5?'請等候 60 秒再試。':'PIN 不正確。';return false;
  }catch(e){message.textContent='無法驗證 PIN，請使用 HTTPS 並檢查瀏覽器儲存設定。';return false;}
  finally {pinBusy=false;}
}
function validateVideos(videos){
  if(!Array.isArray(videos)||!videos.length||videos.length>10000)throw Error('Invalid catalog');
  const ids=new Set();
  for(const v of videos){
    if(!v||typeof v.id!=='string'||!(/^[A-Za-z0-9_-]{11}$/).test(v.id)||ids.has(v.id)||typeof v.cat!=='string'||!v.cat.trim()||v.cat.length>80||typeof v.name!=='string'||!v.name.trim()||v.name.length>300)throw Error('Invalid video');
    ids.add(v.id);
  }
}
function validateBackup(data){
  if(!data||![1,2].includes(data.v))throw Error('Invalid backup version');
  validateVideos(data.videos);
  for(const key of ['limitWd','limitWe']) if(!Number.isInteger(data[key])||data[key]<0||data[key]>600)throw Error('Invalid limit');
  const time=/^([01]\d|2[0-3]):[0-5]\d$/;
  if(!data.bed||typeof data.bed.on!=='boolean'||!time.test(data.bed.start)||!time.test(data.bed.end))throw Error('Invalid bedtime');
  if(!Array.isArray(data.lockedCats)||data.lockedCats.some(v=>typeof v!=='string'))throw Error('Invalid categories');
}
