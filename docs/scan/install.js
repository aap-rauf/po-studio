if ('serviceWorker' in navigator) {
  const workers=navigator.serviceWorker;
  const pageRelease=document.querySelector('meta[name="scanner-release"]').content;
  let registration, checking=false, pendingReload=false;
  const observer=new MutationObserver(applyUpdate);

  function applyUpdate(){
    if(!pendingReload || document.hidden || document.getElementById('listPage').hidden ||
       !document.getElementById('selectionBar').hidden || document.querySelector('dialog[open]'))return;
    pendingReload=false;
    observer.disconnect();
    location.reload();
  }

  function readRelease(){
    workers.controller?.postMessage({type:'scanner-release'});
  }
  workers.addEventListener('message',event=>{
    if(event.source!==workers.controller || event.data?.type!=='scanner-release' ||
       event.data.release===pageRelease)return;
    pendingReload=true;
    observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:['hidden','open']});
    applyUpdate();
  });
  workers.addEventListener('controllerchange',readRelease);

  async function checkUpdate(){
    if(!registration || checking || document.hidden || !navigator.onLine)return;
    checking=true;
    try{await registration.update();}catch{/* Retry on the next foreground check. */}
    finally{checking=false;}
  }
  workers.register('./sw.js',{updateViaCache:'none'}).then(result=>{
    registration=result;
    readRelease();
    checkUpdate();
  }).catch(()=>{});
  document.addEventListener('visibilitychange',()=>{applyUpdate();checkUpdate();});
  window.addEventListener('online',checkUpdate);
  window.addEventListener('pageshow',checkUpdate);
  setInterval(checkUpdate,60000);
}
const installButton=document.getElementById('install');
window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  installButton.hidden=false;
  installButton.onclick=async()=>{await event.prompt();installButton.hidden=true;};
});
if (/iPad|iPhone|iPod/.test(navigator.userAgent) && !navigator.standalone) document.getElementById('installHelp').hidden=false;
