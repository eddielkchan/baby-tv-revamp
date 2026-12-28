const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');
function storage(){const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};}
function setup(){const localStorage=storage();const context=vm.createContext({localStorage,sessionStorage:storage(),crypto:webcrypto,TextEncoder,confirm:()=>true});vm.runInContext(fs.readFileSync('js/storage.js','utf8'),context);return {localStorage,run:s=>vm.runInContext(s,context)};}
test('all 1295 original catalog entries are valid and unique',()=>{
  const c=JSON.parse(fs.readFileSync('data/catalog.json','utf8'));
  assert.equal(c.defaults.length,1295);assert.equal(new Set(c.defaults.map(v=>v.id)).size,1295);
  const {run}=setup();run('validateVideos('+JSON.stringify(c.defaults)+')');
});
test('PIN migration, salted hash, 6-digit setup, and rate limit',async()=>{
  const {localStorage,run}=setup();
  localStorage.setItem('btv_pw',JSON.stringify('5678'));await run('initPin()');
  assert.equal(localStorage.getItem('btv_pw'),null);
  assert.ok(!localStorage.getItem('btv_pinV2').includes('"5678"'));
  assert.equal(await run('checkPin("5678",{})'),true);
  assert.equal(run('validPin("1234")'),false);
  await run('setPin("123456")');
  for(let i=0;i<5;i++)assert.equal(await run('checkPin("999999",{})'),false);
  assert.equal(await run('checkPin("123456",{})'),false);
});
test('backup rejects invalid ID, duplicate, and invalid settings',()=>{
  const {run}=setup();
  const data={v:2,videos:[{id:'jVeYnCehEFE',cat:'Test',name:'One'}],limitWd:20,limitWe:30,bed:{on:true,start:'20:00',end:'07:00'},lockedCats:[]};
  run('validateBackup('+JSON.stringify(data)+')');
  assert.throws(()=>run('validateBackup('+JSON.stringify({...data,limitWd:-1})+')'));
  assert.throws(()=>run('validateBackup('+JSON.stringify({...data,videos:[...data.videos,...data.videos]})+')'));
  assert.throws(()=>run('validateBackup('+JSON.stringify({...data,videos:[{id:'bad',cat:'x',name:'x'}]})+')'));
});
test('scripts parse, page IDs are unique, and shell assets exist',()=>{
  for(const f of fs.readdirSync('js'))new vm.Script(fs.readFileSync('js/'+f,'utf8'));
  new vm.Script(fs.readFileSync('sw.js','utf8'));
  const html=fs.readFileSync('index.html','utf8');const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length);
  const manifest=JSON.parse(fs.readFileSync('manifest.webmanifest','utf8'));
  for(const item of manifest.icons)assert.ok(fs.existsSync(item.src));
  assert.match(fs.readFileSync('js/app.js','utf8'),/BTV2\./);
  assert.doesNotMatch(fs.readFileSync('js/app.js','utf8'),/pw:PASSWORD/);
});
test('cloud save sends one atomic RPC, retains local dirty state on conflict',async()=>{
  const {run}=setup();
  run('const document={getElementById:()=>({addEventListener(){}})};');
  run(fs.readFileSync('js/cloud.js','utf8'));
  run('ensureToken=async()=>"test-token"; paintCloudStatus=()=>{}; cloudVersion=3; let calls=[]; cloudRequest=async(path,opts)=>{calls.push({path,body:JSON.parse(opts.body)});return 4;}');
  await run('pushShared([{id:"jVeYnCehEFE",cat:"Test",name:"One"}],{})');
  assert.equal(run('calls.length'),1);assert.equal(run('calls[0].path'),'/rest/v1/rpc/save_shared_v2');
  assert.equal(run('calls[0].body.expected_version'),3);assert.equal(run('cloudVersion'),4);
  run('cloudRequest=async()=>{const e=new Error("conflict");e.status=409;throw e;}');
  await assert.rejects(run('pushShared([{id:"jVeYnCehEFE",cat:"Test",name:"One"}],{})'));
  assert.equal(run('store.get("cloudDirty",false)'),true);assert.equal(run('cloudVersion'),4);
});
