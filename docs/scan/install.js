if ('serviceWorker' in navigator) {
  const workers=navigator.serviceWorker;
  const pageRelease=document.querySelector('meta[name="scanner-release"]').content;
  const notice=document.getElementById('updateNotice');
  let registration, checking=false, availableRelease, timer;
  function safeToReload(){
    return !document.hidden && !document.getElementById('listPage').hidden &&
      document.getElementById('selectionBar').hidden && !document.querySelector('dialog[open]');
  }
  function reloadWhenSafe(){
    if(!notice.hidden && safeToReload())location.reload();
  }
  function scheduleReload(){
    if(!notice.hidden && safeToReload()){
      timer ??= setTimeout(reloadWhenSafe,15000);
    }else{
      clearTimeout(timer);
      timer=undefined;
    }
  }
  const observer=new MutationObserver(scheduleReload);
  document.getElementById('applyUpdate').onclick=reloadWhenSafe;
  document.getElementById('laterUpdate').onclick=()=>{
    notice.hidden=true;
    observer.disconnect();
    scheduleReload();
  };

  function readRelease(){
    workers.controller?.postMessage({type:'scanner-release'});
  }
  workers.addEventListener('message',event=>{
    if(event.source!==workers.controller || event.data?.type!=='scanner-release' ||
       event.data.release===pageRelease || event.data.release===availableRelease)return;
    availableRelease=event.data.release;
    notice.hidden=false;
    observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:['hidden','open']});
    scheduleReload();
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
  document.addEventListener('visibilitychange',()=>{scheduleReload();checkUpdate();});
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
