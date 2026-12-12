const el = id => document.getElementById(id);
const message = text => el('status').textContent=text;
const pairingMessage=text=>el('pairDetail').textContent=text;
const params = new URLSearchParams(location.hash.slice(1));
const deviceKey='po-direct-device';
const savedDevice=()=>JSON.parse(localStorage.getItem(deviceKey)||'null');
const prior=savedDevice();
const device=params.has('room') ? Object.fromEntries(params) : prior;
if(params.has('room')){
  const sameRoom=prior?.room===device.room && prior.key===device.key;
  device.lease=(sameRoom && prior.lease) || crypto.randomUUID();
}
function adoptPairing(){
  const saved=savedDevice();
  if(saved?.room===device?.room && saved?.lease===device?.lease && saved?.order===device?.order)return false;
  location.reload();
  return true;
}
window.addEventListener('storage',event=>{
  if(event.key===deviceKey && !document.hidden)adoptPairing();
});
const pairingHint='Open Phone scans on your desktop, then tap Scan desktop QR here.';
function validPairing(value){
  return /^po-[a-f0-9-]{36}$/.test(value?.room) && Boolean(value.key && value.store);
}
window.addEventListener('hashchange',()=>{
  if(validPairing(Object.fromEntries(new URLSearchParams(location.hash.slice(1)))))location.reload();
});
const stateKey='po-direct-order-'+(device?.order || device?.room);
let state=JSON.parse(localStorage.getItem(stateKey)||'{"rows":[],"pending":[]}');
let openingSince=0;
let startingPeer=false, paired=false, peer, link, ready=false, inflight='', lastSend=0;
const inventoryRetryAt=new Map();
function persist(next) {
  localStorage.setItem(stateKey,JSON.stringify(next));
  state=next;
}
function checkScannedBarcode(){
  el('barcodeNotice').textContent='';
  const barcode=el('barcode').value.trim();
  if(!/^[a-zA-Z0-9][a-zA-Z0-9 ._:/+-]{0,127}$/.test(barcode))return;
  if(!ready || !link?.open){
    el('barcodeNotice').textContent='Inventory will be checked when the desktop reconnects.';
    return;
  }
  link.send({type:'check-barcode',order:device.order,barcode});
}
el('barcode').addEventListener('input',()=>{
  el('barcodeNotice').textContent='';
});
el('barcode').addEventListener('change',checkScannedBarcode);
function updateSyncState() {
  const count=state.pending.length;
  const label=!paired?'Unpaired':count?count+' pending':ready?'Synced':'Connecting to desktop…';
  el('pairTitle').textContent=ready?'Connected':'Connect to desktop';
  const indicator=el('syncState');
  const waiting=paired && !ready;
  indicator.dataset.state=label;indicator.dataset.waiting=String(waiting && !count);
  el('syncLabel').hidden=waiting && !count;el('syncLabel').textContent=label;
  el('pairScannerLabel').textContent=waiting?'Connecting to desktop…':'Scan desktop QR';
  el('pairScanner').setAttribute('aria-label',waiting?'Connecting to desktop…. Scan a new desktop QR code':'Scan desktop QR');
  el('pairScanner').hidden=ready;
  el('pairInstructions').hidden=paired;
}
function flush(){
  if(!ready || !link?.open || inflight || !state.pending.length)return;
  const now=Date.now();
  const index=state.pending.findIndex(op=>(inventoryRetryAt.get(barcodeKey(op.barcode)) || 0)<=now);
  if(index<0)return;
  const change=state.pending[index];
  if(change.sent===false){
    const pending=state.pending.slice();
    pending[index]={...change,sent:true};
    try{persist({...state,pending});}
    catch{message('Phone storage is full.');return;}
  }
  inflight=change.id;lastSend=Date.now();
  link.send({type:'change',order:device.order,id:change.id,barcode:change.barcode,qty:change.qty,action:change.action});
}
async function connect(){
  if(!paired || !navigator.onLine)return;
  if(peer && !peer.destroyed){
    if(peer.disconnected){openingSince=Date.now();peer.reconnect();}
    else if(!peer.open && Date.now()-openingSince>=15000){
      const stalled=peer;peer=null;stalled.destroy();
      pairingMessage('Pairing service timed out. Trying again…');
    }
    else if(peer.open && !link)dial();
    return;
  }
  if(startingPeer)return;
  startingPeer=true;
  try{const options=await poPeerOptions();openingSince=Date.now();peer=new Peer(options);}
  catch(error){pairingMessage(error.message);return;}
  finally{startingPeer=false;}
  const current=peer;
  current.on('open',()=>{if(peer===current)dial();});
  current.on('error',error=>{
    if(peer!==current || ready)return;
    disconnect();el('pairScanner').hidden=false;
    pairingMessage(error.type==='peer-unavailable'?'Scan again if the store changed.':
      'Connection interrupted. Retrying automatically.');
  });
}
function disconnect(){
  const old=link;link=null;ready=false;inflight='';old?.close();updateSyncState();
}
function dial(){
  if(!paired || link || !peer.open)return;
  const c=link=peer.connect(device.room,{reliable:true,metadata:{key:device.key,lease:device.lease}});
  const timeout=setTimeout(()=>{
    if(link!==c || ready)return;
    disconnect();el('pairScanner').hidden=false;pairingMessage('Still trying to connect. Check that both devices are online and the PO is open on the desktop.');
  },18000);
  c.on('open',()=>c.send({type:'hello',invite:device.invite,order:device.order,pending:state.pending.map(op=>op.id)}));
  c.on('close',()=>{clearTimeout(timeout);if(link===c)disconnect();});
  c.on('error',()=>{if(link===c)disconnect();});
  c.on('data',msg=>{
    if(link!==c)return;
    if(msg.type==='store-changed' || msg.type==='replaced'){
      paired=false;disconnect();
      const saved=JSON.parse(localStorage.getItem(deviceKey)||'null');
      if(saved?.room===device.room && saved.lease===device.lease)localStorage.removeItem(deviceKey);
      page(false);el('pairScanner').hidden=false;el('newItem').hidden=true;
      pairingMessage(msg.type==='replaced'?'Phone disconnected. Scan the current desktop QR to pair again.':'Store changed. Scan the new desktop QR.');return;
    }
    if(msg.type==='order' && device.order && /^po-[a-f0-9-]{36}$/.test(msg.order)){
      delete device.invite;device.order=msg.order;
      localStorage.setItem(deviceKey,JSON.stringify(device));
      disconnect();location.reload();return;
    }
    if(msg.type==='barcode-check'){
      if(!el('formPage').hidden && msg.barcode===el('barcode').value.trim()){
        el('barcodeNotice').textContent=msg.reason?msg.barcode+' · '+msg.reason:'';
      }
      return;
    }
    if(msg.type==='scan-rejected' && msg.id===inflight){
      const scan=state.pending.find(op=>op.id===msg.id);
      if(!scan)return;
      if(msg.reason==='Barcode not in inventory'){
        const key=barcodeKey(scan.barcode);
        const deleteIndex=state.pending.findIndex(op=>op.action==='delete' && barcodeKey(op.barcode)===key);
        const cancelled=deleteIndex>=0 && !state.rows.some(row=>barcodeKey(row.code)===key);
        const pending=cancelled
          ? state.pending.filter((op,index)=>index>deleteIndex || barcodeKey(op.barcode)!==key)
          : state.pending.map(op=>op.id===scan.id ? {...op,sent:false,awaitingInventory:true}:op);
        try{
          persist({...state,pending});
        }catch{disconnect();message('Phone storage is full.');return;}
        if(!cancelled)inventoryRetryAt.set(key,Date.now()+15000);
        inflight='';renderItems();flush();return;
      }
      try{
        persist({...state,pending:state.pending.filter(op=>op.id!==msg.id),
          rejected:[...(state.rejected || []),{barcode:scan.barcode,qty:scan.qty,reason:msg.reason}]});
      }catch{disconnect();message('Phone storage is full.');return;}
      inflight='';el('scanRejection').textContent=scan.barcode+' · '+msg.reason;renderItems();flush();return;
    }
    if(msg.type==='issue'){inflight='';message(msg.text);return;}
    let rows, acknowledged;
    if(msg.type==='snapshot'){
      if(device.invite){delete device.invite;localStorage.setItem(deviceKey,JSON.stringify(device));}
      rows=msg.rows;acknowledged=new Set(msg.ack);
    }else if(msg.type==='update' && ready){
      const byCode=new Map(state.rows.map(row=>[row.code,row]));
      for(const row of msg.changes){
        if(row.removed)byCode.delete(row.code);else byCode.set(row.code,row);
      }
      rows=[...byCode.values()];acknowledged=new Set([msg.ack]);
    }else return;
    try{persist({...state,rows,pending:state.pending.filter(op=>!acknowledged.has(op.id))});}
    catch{disconnect();message('Phone storage is full.');return;}
    ready=true;el('pairScanner').hidden=true;clearTimeout(timeout);
    if(acknowledged.has(inflight))inflight='';
    for(const row of rows)if(row.name)names.set(barcodeKey(row.code),row.name);
    pairingMessage('');message('');renderItems();flush();
  });
}
function init(){
  if(!validPairing(device) || !device.lease || !device.order){
    el('pairScanner').hidden=false;el('newItem').hidden=true;el('empty').hidden=true;
    return;
  }
  localStorage.setItem(deviceKey,JSON.stringify(device));
  history.replaceState(null,'',location.pathname);
  paired=true;el('store').textContent=device.name;el('newItem').disabled=false;
  for(const row of state.rows)if(row.name)names.set(barcodeKey(row.code),row.name);
  renderItems();loadNames();connect();
}
function reconnect(){
  if(!paired || startingPeer)return;
  disconnect();
  const old=peer;peer=null;old?.destroy();
  connect();
}
window.addEventListener('online',reconnect);
window.addEventListener('offline',disconnect);
let hiddenAt=0;
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)hiddenAt=Date.now();
  else if(!adoptPairing() && (!ready || (hiddenAt && Date.now()-hiddenAt>5000)))reconnect();
});
window.addEventListener('pageshow',event=>{if(event.persisted && !adoptPairing())reconnect();});
setInterval(()=>{if(inflight && Date.now()-lastSend>15000)disconnect();if(ready)flush();else connect();},5000);

el('scanForm').onsubmit=event=>{
  event.preventDefault();
  if(!paired){pairingMessage(pairingHint);return;}
  const barcode=el('barcode').value.trim();
  if(!/^[a-zA-Z0-9][a-zA-Z0-9 ._:/+-]{0,127}$/.test(barcode)){message('Enter a valid product barcode.');return;}
  const qty=Number(el('qty').value);
  if(!/^[0-9]{1,6}$/.test(el('qty').value)||qty<1){message('Enter a quantity from 1 to 999999.');return;}
  const totals=balances();
  const existing=editing || [...totals.keys()].find(code=>barcodeKey(code)===barcodeKey(barcode));
  const current=totals.get(existing)||0;
  if(!editing && current){
    const dialog=el('duplicateScan');
    if(dialog.open)return;
    const product=names.get(barcodeKey(barcode)) || barcode;
    el('duplicateDescription').textContent=product;
    el('existingQty').textContent=current;
    el('extraQty').textContent='+'+qty;
    el('resultQty').textContent=current+qty;
    dialog.querySelector('[value="cancel"]').textContent='Keep '+current;
    dialog.querySelector('[value="add"]').textContent='Add '+qty+(qty===1?' unit':' units');
    dialog.querySelector('form').onsubmit=choice=>{
      choice.preventDefault();
      dialog.close();
      if(choice.submitter?.value==='add')saveScan(existing,qty);
    };
    dialog.showModal();
    return;
  }
  saveScan(barcode,qty);
};
function saveScan(barcode,qty){
  el('scanRejection').textContent='';
  if(!queueChange(barcode,qty,editing?"set":"add"))return;
  if(editing)page(true,editing);
  else {
    page(true);el('barcode').focus();showSaved();
  }
  flush();
}
let savedTimer;
function showSaved(){
  const check=el('savedCheck');
  clearTimeout(savedTimer);check.hidden=false;
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
    check.animate([{opacity:0,transform:'scale(.75)'},{opacity:1,transform:'scale(1)'}],{duration:180});
  }
  savedTimer=setTimeout(()=>{check.hidden=true;},800);
}
let editing=null,selecting=false;
const selected=new Set();
function queueChange(barcode,qty,action){
  try{
    const change={id:crypto.randomUUID(),barcode,qty,action,sent:false};
    persist({...state,pending:[...state.pending,change]});updateSyncState();return true;
  }catch{message('Phone storage is full.');return false;}
}
const names=new Map();
function barcodeKey(code){return code.trim().toLowerCase().replace(/^0+(?=.)/,'');}
async function loadNames(){
  try {
    let saved=JSON.parse(localStorage.getItem('po-studio-admin-inventory'));
    if(saved?.encoding==='json') saved=JSON.parse(saved.data);
    if(saved?.encoding==='gzip-base64'){
      const bytes=Uint8Array.from(atob(saved.data),c=>c.charCodeAt(0));
      saved=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
    }
    let records=saved?.records;
    if(!Array.isArray(records)){
      const response=await fetch('product-names.json');
      if(!response.ok)throw Error('Catalog unavailable');
      records=(await response.json()).map(([codes,name])=>[codes,null,name]);
    }
    for(const [codes,,name,,,store] of records){
      if(store && store!==device.store)continue;
      for(const code of String(codes).split(/[,;|\n]+/)){const k=barcodeKey(code);if(k)names.set(k,names.has(k)&&names.get(k)!==name?'':name);}
    }
  } catch {}
  renderItems();
}
function balances(){
  const groups=new Map(state.rows.map(row=>[row.code,row.qty]));
  const codes=new Map([...groups.keys()].map(code=>[barcodeKey(code),code]));
  for(const op of state.pending){
    const key=barcodeKey(op.barcode),code=codes.get(key)||op.barcode;
    codes.set(key,code);
    if(op.action==='delete')groups.delete(code);
    else groups.set(code,op.qty+(op.action==='add'?(groups.get(code)||0):0));
  }
  return groups;
}
function renderReview(){
  const name=scanName(editing), unmatched=name==='Barcode not in inventory';
  el('reviewName').textContent=unmatched?editing:name;
  el('reviewNameLabel').textContent=unmatched?'Barcode':'Product';
  el('reviewBarcode').parentElement.hidden=unmatched;
  el('resolveBarcode').hidden=!unmatched;
  if(!unmatched)el('resolveHelp').textContent='';
  el('reviewBarcode').textContent=editing;
  el('reviewQty').textContent=balances().get(editing)||0;
}
el('resolveBarcode').onclick=()=>{
  const barcode=editing;
  if(!barcode)return;
  const help=el('resolveHelp');
  if(!ready || !link?.open){
    help.textContent='Connect to the desktop to check inventory.';
    return;
  }
  const key=barcodeKey(barcode);
  help.textContent='Add or update this barcode in desktop Inventory, then tap Resolve again. Your scanned quantity is kept.';
  if(!state.pending.some(op=>barcodeKey(op.barcode)===key)){
    if(!queueChange(barcode,balances().get(barcode)||0,'set'))return;
  }
  inventoryRetryAt.delete(key);
  flush();
};
function scanName(barcode){
  const key=barcodeKey(barcode);
  if(state.pending.some(op=>op.awaitingInventory && barcodeKey(op.barcode)===key))
    return 'Barcode not in inventory';
  return names.get(key)||'Unrecognized product';
}
function renderItems(){
  if(editing && !el('reviewPage').hidden)renderReview();
  const groups=balances();
  const list=el('items'), focusedBarcode=document.activeElement?.dataset.scanBarcode;
  const pendingCodes=new Set(state.pending.map(op=>barcodeKey(op.barcode)));
  let focusRow;
  const rows=document.createDocumentFragment();
  list.replaceChildren();
  for(const [barcode,qty] of groups){
    const li=document.createElement('li'), detail=document.createElement('div'),title=document.createElement('strong'),count=document.createElement('b');
    const name=scanName(barcode);
    const unmatched=name==='Barcode not in inventory';
    title.textContent=unmatched?barcode:name;
    detail.append(title);
    const label=document.createElement(unmatched?'span':'small');
    label.textContent=unmatched?'Unrecognized Barcode':barcode;
    if(unmatched)label.className='unrecognized-badge';
    detail.append(label);
    const pending=pendingCodes.has(barcodeKey(barcode));
    if(pending && !unmatched){
      const status=document.createElement('span');
      status.className='item-status';
      status.textContent='Pending sync';
      detail.append(status);
    }
    const button=document.createElement('button');
    button.className='itemRow';
    button.dataset.scanBarcode=barcode;
    if(barcode===focusedBarcode)focusRow=button;
    if(selecting){
      button.setAttribute('aria-pressed',String(selected.has(barcode)));
      const mark=document.createElement('span');mark.className='selectionCheck';mark.setAttribute('aria-hidden','true');button.append(mark);
    }
    let timer, startX, startY, held=false;
    function selectRow(){
      selecting=true;selected.add(barcode);renderItems();
    }
    button.onpointerdown=e=>{
      if(e.button!==0 || !e.isPrimary)return;
      held=false;startX=e.clientX;startY=e.clientY;
      timer=setTimeout(()=>{if(button.isConnected){held=true;selectRow();}},500);
    };
    button.onpointermove=e=>{
      if(Math.hypot(e.clientX-startX,e.clientY-startY)>10)clearTimeout(timer);
    };
    button.onpointercancel=button.onpointerleave=button.onpointerup=()=>clearTimeout(timer);
    button.oncontextmenu=e=>e.preventDefault();
    button.onkeydown=e=>{
      if(e.key==='F10' && e.shiftKey){e.preventDefault();selectRow();el('selectAll').focus();}
    };
    button.onclick=()=>{
      if(held){held=false;return;}
      if(selecting){if(selected.has(barcode))selected.delete(barcode);else selected.add(barcode);renderItems();}
      else openForm(barcode);
    };
    count.textContent='× '+qty.toLocaleString();count.setAttribute('aria-label','Quantity '+qty);button.append(detail,count);li.append(button);rows.append(li);
  }
  list.append(rows);
  for(const barcode of selected)if(!groups.has(barcode))selected.delete(barcode);
  if(!groups.size){selecting=false;selected.clear();}
  focusRow?.focus({preventScroll:true});
  el('storeHeader').hidden=selecting;
  el('selectionBar').hidden=!selecting;el('selectMode').hidden=!selecting;
  el('selectAll').hidden=!selecting;el('deleteSelected').hidden=!selecting;
  el('selectedCount').textContent=selected.size+' selected';
  el('deleteSelected').disabled=!selected.size;
  el('empty').hidden=groups.size>0;el('itemCount').textContent=groups.size+(groups.size===1?' item':' items');updateSyncState();
}
function removeCodes(codes){
  if(!confirm('Delete '+codes.length+' selected item'+(codes.length===1?'':'s')+' from this order?'))return false;
  const targets=new Map(codes.map(code=>[barcodeKey(code),code]));
  const needsDelete=new Set(state.rows.map(row=>barcodeKey(row.code)));
  const pending=state.pending.filter(op=>{
    const key=barcodeKey(op.barcode);
    if(!targets.has(key))return true;
    // Older queues did not record whether a change had already been sent.
    if(op.sent===false)return false;
    needsDelete.add(key);
    return true;
  });
  for(const [key,barcode] of targets){
    if(needsDelete.has(key))pending.push({id:crypto.randomUUID(),barcode,qty:0,action:'delete',sent:false});
  }
  try{persist({...state,pending});}
  catch{message('Phone storage is full.');return false;}
  selecting=false;selected.clear();renderItems();flush();return true;
}
el('selectMode').onclick=()=>{
  selecting=false;selected.clear();renderItems();el('items').querySelector('button')?.focus({preventScroll:true});
};
el('selectAll').onclick=()=>{for(const code of balances().keys())selected.add(code);renderItems();};
el('deleteSelected').onclick=()=>removeCodes([...selected]);
el('deleteItem').onclick=()=>{if(editing && removeCodes([editing]))leave();};
function page(form,code=null,edit=false){
  if(form && selecting){selecting=false;selected.clear();renderItems();}
  editing=form?code:null;
  const review=Boolean(form && code && !edit);
  el('deleteItem').hidden=!review;
  el('reviewPage').hidden=!review;
  el('resolveHelp').textContent='';
  el('formPage').hidden=!form || review;el('listPage').hidden=form;el('back').hidden=!form;
  if(review){renderReview();message('');return;}
  if(form){
    el('scanForm').reset();el('barcodeNotice').textContent='';el('formTitle').hidden=!editing;el('formTitle').textContent=editing?(names.get(barcodeKey(code))||'Edit quantity'):'';
    el('barcode').readOnly=Boolean(editing);el('cameraBtn').hidden=Boolean(editing);

    if(editing){el('barcode').value=editing;el('qty').value=balances().get(editing);}
    updateQuantityButtons();message(paired?'':pairingHint);
  }else{stopCamera();renderItems();}
}
function openForm(code=null){page(true,code);history.pushState({scanForm:true,code},'');}
function leave(){if(history.state?.scanForm)history.back();else page(false);}
el('newItem').onclick=()=>openForm();
function backFromItem(){
  if(editing && !el('formPage').hidden)page(true,editing);
  else leave();
}
el('editItem').onclick=()=>{page(true,editing,true);el('qty').focus();el('qty').select();};
el('cancel').onclick=backFromItem;el('back').onclick=backFromItem;
window.addEventListener('popstate',()=>page(Boolean(history.state?.scanForm),history.state?.code));
const quantity=el('qty');
function updateQuantityButtons(){
  el('minus').disabled=Number(quantity.value)<=1;el('plus').disabled=Number(quantity.value)>=999999;
}
quantity.addEventListener('beforeinput',e=>{if(e.data && /[^0-9]/.test(e.data))e.preventDefault();});
quantity.addEventListener('paste',e=>{if(/[^0-9]/.test(e.clipboardData.getData('text')))e.preventDefault();});
quantity.addEventListener('input',()=>{quantity.value=quantity.value.replace(/[^0-9]/g,'');updateQuantityButtons();});
for(const [id,delta] of [['minus',-1],['plus',1]])el(id).onclick=()=>{
  quantity.value=Math.min(999999,Math.max(1,Number(quantity.value)+delta));updateQuantityButtons();
};
const viewer=el('viewfinder');
let reader=null,starting,light=false,largeGuide=false,cameraSide='environment',cameras=[],audioContext;
function enableScanSound(){
  try{
    audioContext??=new (window.AudioContext||window.webkitAudioContext)();
    audioContext.resume().catch(()=>{});
  }catch{}
}
function scanBeep(){
  if(audioContext?.state!=='running')return;
  const tone=audioContext.createOscillator(),gain=audioContext.createGain(),now=audioContext.currentTime;
  tone.frequency.setValueAtTime(880,now);tone.frequency.setValueAtTime(1175,now+0.065);
  gain.gain.setValueAtTime(0.001,now);gain.gain.exponentialRampToValueAtTime(0.12,now+0.008);
  gain.gain.exponentialRampToValueAtTime(0.001,now+0.14);
  tone.connect(gain);gain.connect(audioContext.destination);tone.start(now);tone.stop(now+0.15);
}
function isUltraWide(label){
  return /ultra|0[.,][56]\s*[x×]|\b0[.,][56]\b/i.test(label);
}
const galaxyS25Ultra=(async()=>{
  try{
    const identity=await navigator.userAgentData?.getHighEntropyValues(['model']);
    return /\bSM-S938[A-Z0-9]*\b/i.test(identity?.model || navigator.userAgent);
  }catch{return /\bSM-S938[A-Z0-9]*\b/i.test(navigator.userAgent);}
})();
function cameraRank(camera,preferCameraZero=false){
  if(/front|user|facetime/i.test(camera.label))return 4;
  if(isUltraWide(camera.label) || /macro|telephoto/i.test(camera.label))return 3;
  if(/main|standard|1[x×]|wide.angle/i.test(camera.label))return 0;
  if(preferCameraZero && /\bcamera2?\s+0\b/i.test(camera.label) && /back|rear/i.test(camera.label))return 0.5;
  return /back|rear|environment/i.test(camera.label)?1:2;
}
function scanRegion(width,height){
  const w=Math.min(width,viewer.clientWidth),h=Math.min(height,viewer.clientHeight);
  const span=Math.floor(Math.min(w,h)*(largeGuide?0.88:0.60));
  return {width:pairingCamera?span:Math.floor(w*(largeGuide?0.88:0.60)),height:pairingCamera?span:Math.floor(span*0.66)};
}
el('camera').addEventListener('loadedmetadata',event=>{
  const video=event.target;
  if(!video.videoWidth)return;
  const scale=Math.max(viewer.clientWidth/video.videoWidth,viewer.clientHeight/video.videoHeight);
  viewer.style.setProperty('--preview-width',Math.ceil(video.videoWidth*scale)+'px');
  viewer.style.setProperty('--preview-height',Math.ceil(video.videoHeight*scale)+'px');
},true);
async function stopCamera(){
  const current=reader;reader=null;
  if(viewer.open)viewer.close();
  if(!current)return;
  el('cameraBtn').disabled=true;
  try{await starting;if(current.isScanning)await current.stop();current.clear();}catch{}
  finally{el('cameraBtn').disabled=false;}
}
let pairingCamera=false;
async function startCamera(){
  if(reader)return;
  viewer.showModal();el('torch').hidden=true;el('flip').hidden=true;light=false;
  let cameraAccepted=false;
  try{
    const current=reader=new Html5Qrcode('camera');
    const s25Ultra=await galaxyS25Ultra;
    if(reader!==current)return;
    starting=(async()=>{
      if(!cameras.length)cameras=(await Html5Qrcode.getCameras()).sort((a,b)=>cameraRank(a,s25Ultra)-cameraRank(b,s25Ultra));
      if(reader!==current)return;
      const preferred=cameraSide==='user' ? cameras.find(camera=>cameraRank(camera)===4) : cameras.find(camera=>cameraRank(camera)<2);
      const onCode=async code=>{
      if(reader!==current || !cameraAccepted)return;
      if(pairingCamera){
        let url;
        try{url=new URL(code);}catch{return;}
        if(url.origin!==location.origin || url.pathname!==new URL('./',location.href).pathname ||
           !validPairing(Object.fromEntries(new URLSearchParams(url.hash.slice(1)))))return;
        await stopCamera();location.assign(url.href);return;
      }
      scanBeep();el('barcode').value=code;await stopCamera();checkScannedBarcode();quantity.focus();quantity.select();
      };
      const config={fps:10,qrbox:scanRegion};
      const quality={width:{ideal:1920},height:{ideal:1080}};
      function startWithQuality(camera, selection){
        return current.start(camera,{...config,videoConstraints:{...selection,...quality}},onCode);
      }
      if(preferred?.id){
        try{await startWithQuality(preferred.id,{deviceId:{exact:preferred.id}});return;}
        catch(error){if(!/notfound|overconstrained|device not found/i.test(String(error)))throw error;}
      }
      if(reader!==current)return;
      const facing={facingMode:{exact:cameraSide}};
      const fallback=cameraSide==='user'?facing:{facingMode:'environment'};
      try{await startWithQuality(fallback,fallback);}
      catch(error){
        if(reader!==current || !/overconstrained|constraint|notreadable/i.test(String(error)))throw error;
        await current.start(fallback,config,onCode);
      }
    })();
    await starting;
    if(reader!==current)return;
    const track=el('camera').querySelector('video')?.srcObject?.getVideoTracks()[0];
    const activeDevice=cameras.find(camera=>camera.id===track?.getSettings?.().deviceId);
    if(isUltraWide(track?.label) || isUltraWide(activeDevice?.label)){
      await stopCamera();
      (pairingCamera?pairingMessage:message)('The browser selected the ultra-wide lens. A main rear camera could not be opened.');
      return;
    }
    const capabilities=track?.getCapabilities?.();
    const zoom=capabilities?.zoom;
    const rear1x=s25Ultra && cameraSide==='environment' && zoom?.min<=1 && zoom.max>=1;
    if(rear1x){
      await track.applyConstraints({...track.getConstraints(),advanced:[{zoom:1}]}).catch(()=>{});
    }
    if(reader!==current)return;
    cameraAccepted=true;
    el('torch').hidden=!capabilities?.torch;
    if(capabilities?.focusMode?.includes('continuous')){
      track.applyConstraints({...track.getConstraints(),focusMode:{ideal:'continuous'}}).catch(()=>{});
    }
    el('torch').setAttribute('aria-pressed','false');
    const side=track?.getSettings?.().facingMode;
    if(side==='user' || side==='environment')cameraSide=side;
    const flip=el('flip');
    const label=cameraSide==='user'?'Switch to rear camera':'Switch to front camera';
    flip.title=label;flip.setAttribute('aria-label',label);
    flip.hidden=cameras.length<2 || cameras.every(camera=>cameraRank(camera)!==2 && (cameraRank(camera)===4)===(cameraSide==='user'));
  }catch(error){
    await stopCamera();
    const denied=/denied|notallowed|permission/i.test(String(error));
    (pairingCamera?pairingMessage:message)(denied?'Camera access is blocked. Allow camera access for this site, then tap Scan again.':'Could not open the camera. Close other camera apps and tap Scan again.');
  }
}
el('pairScanner').onclick=()=>{pairingCamera=true;startCamera();};
el('cameraBtn').onclick=()=>{enableScanSound();pairingCamera=false;startCamera();};
el('closeCamera').onclick=stopCamera;
viewer.addEventListener('cancel',e=>{e.preventDefault();stopCamera();});
async function restartPreview(change){
  if(!reader?.isScanning)return;
  change();await stopCamera();await startCamera();
}
el('flip').onclick=()=>restartPreview(()=>{cameraSide=cameraSide==='user'?'environment':'user';});
// The bundled html5-qrcode decoder reads qrRegion and its canvas on each frame.
function resizeScanRegion(){
  const video=el('camera').querySelector('video'),shade=el('qr-shaded-region');
  if(!reader?.isScanning || !video || !shade)return;
  const width=video.clientWidth,height=video.clientHeight,region=scanRegion(width,height);
  const x=(width-region.width)/2,y=(height-region.height)/2;
  reader.qrRegion={x,y,...region};
  reader.canvasElement.width=region.width;reader.canvasElement.height=region.height;
  shade.style.borderWidth=y+'px '+x+'px';
}
el('resizeGuide').onclick=()=>{
  largeGuide=!largeGuide;
  const button=el('resizeGuide');
  button.setAttribute('aria-pressed',String(largeGuide));
  button.title=largeGuide?'Use small scan area':'Use large scan area';button.setAttribute('aria-label',button.title);resizeScanRegion();
};
el('torch').onclick=async()=>{
  try{await reader.applyVideoConstraints({advanced:[{torch:!light}]});light=!light;el('torch').setAttribute('aria-pressed',String(light));}
  catch{el('torch').hidden=true;}
};
window.addEventListener('pagehide',stopCamera);
try{init();}catch(error){message(error.message);}
