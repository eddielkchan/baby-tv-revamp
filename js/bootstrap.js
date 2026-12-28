/* Load the catalog before the existing player and settings code. */
async function startBabyTV(){
  try {
    const response=await fetch('data/catalog.json', {signal:AbortSignal.timeout(15000)});
    if(!response.ok) throw new Error('Catalog unavailable');
    window.catalog=await response.json();
    for(const src of ['js/storage.js','js/app.js','js/cloud.js','js/settings.js']){
      await new Promise((resolve,reject)=>{
        const script=document.createElement('script');
        script.src=src;script.onload=resolve;script.onerror=reject;
        document.body.appendChild(script);
      });
      if(src==='js/storage.js') await initPin();
    }
    if('serviceWorker' in navigator && location.protocol==='https:'){
      navigator.serviceWorker.register('sw.js').then(reg=>{
        if(reg.waiting) toast('有新版本，請關閉所有寶寶電視頁面後重開。');
        reg.addEventListener('updatefound',()=>{
          const worker=reg.installing;
          if(worker) worker.addEventListener('statechange',()=>{
            if(worker.state==='installed' && navigator.serviceWorker.controller) toast('有新版本，請關閉所有寶寶電視頁面後重開。');
          });
        });
      }).catch(()=>{});
    }
  }catch(e){
    const box=document.createElement('div');
    box.setAttribute('role','alert');
    box.textContent='未能載入寶寶電視。請檢查網絡後重試。';
    const retry=document.createElement('button');retry.textContent='重新載入';retry.onclick=()=>location.reload();
    box.appendChild(retry);document.body.prepend(box);
  }
}
startBabyTV();
