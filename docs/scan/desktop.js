async function setupPhoneInbox({currentStore, storeLabel, session, rows, apply, checkBarcode, notify, savePairing}) {
  const el = id => document.getElementById(id);
  const status = text => el('sheetStatus').textContent = text;
  let starting=false, active, peer, previous = new Map();
  let openingSince=0, pairingStatus='Connecting to the pairing service…';
  function showStatus(text) {
    if(text)pairingStatus=text;
    status(connections.size?'Phone connected.':pairingStatus);
  }
  const relayKey='po-desktop-metered';
  const relay=JSON.parse(localStorage.getItem(relayKey)||'null');
  // Keep parallel PO tabs independent; the primary browser workspace survives tab closure.
  const storage = await new Promise(resolve=>{
    if(!navigator.locks){resolve(sessionStorage);return;}
    navigator.locks.request('po-primary-scanner',{ifAvailable:true},lock=>{
      resolve(lock ? localStorage : sessionStorage);
      if(lock)return new Promise(()=>{});
    }).catch(()=>resolve(sessionStorage));
  });
  const bindingKey='po-active-store-pair';
  let binding=JSON.parse(storage.getItem(bindingKey)||'null'),orderRoom;
  function getPair(create=false){
    if(binding && currentStore() && binding.store!==currentStore()){
      for(const c of connections)send(c,{type:'store-changed'});
      binding=null;storage.removeItem(bindingKey);
    }
    if(!currentStore())return null;
    if(!binding && create){
      binding={store:currentStore(),room:'po-'+crypto.randomUUID(),key:crypto.randomUUID()};
      storage.setItem(bindingKey,JSON.stringify(binding));
    }
    return binding;
  }
  const connections = new Set();
  const ownerKey='po-linked-phone';
  const owner=()=>JSON.parse(localStorage.getItem(ownerKey)||'null');
  const owns= (c,linked=owner())=>linked?.room===active && linked.lease===c.metadata?.lease;
  function releaseReplacedPhones(){
    for(const c of connections){
      if(owns(c))continue;
      connections.delete(c);
      send(c,{type:'replaced'});
      setTimeout(()=>c.close(),300);
    }
  }
  window.addEventListener('storage',e=>{if(e.key===ownerKey)releaseReplacedPhones();});
  function acceptPhone(c,msg){
    if(owns(c))return true;
    if(!binding?.invite || binding.invite!==msg.invite || !/^[a-f0-9-]{36}$/.test(c.metadata?.lease||''))return false;
    binding.invite=crypto.randomUUID();
    storage.setItem(bindingKey,JSON.stringify(binding));
    localStorage.setItem(ownerKey,JSON.stringify({room:active,lease:c.metadata.lease}));
    releaseReplacedPhones();
    if(el('sheetInbox').open)updateQr();
    return true;
  }
  function currentRows() {
    return new Map(rows().map(row => [row.code, row]));
  }
  function send(connection, data) {
    try { connection.send(data); }
    catch { connection.close(); connections.delete(connection); }
  }
  function publish(ack, sender) {
    releaseReplacedPhones();
    const next = currentRows(), changes = [];
    for (const [code, row] of next) {
      const old = previous.get(code);
      if (!old || old.qty !== row.qty || old.name !== row.name) changes.push(row);
    }
    for (const code of previous.keys()) if (!next.has(code)) changes.push({code, removed:true});
    previous = next;
    for (const c of connections) {
      if (changes.length || c === sender) send(c,{type:'update',changes,ack:c === sender ? ack : null});
    }
  }
  async function refresh() {
    const pairing = getPair();
    if (active !== pairing?.room) {
      peer?.destroy(); peer = null; connections.clear(); active = pairing?.room;
    }
    if (!active) return;
    const order=session(true);
    if(order.room!==orderRoom){
      orderRoom=order.room;
      previous=currentRows();
      for(const c of connections)send(c,{type:'order',order:orderRoom});
      connections.clear();
      savePairing();
    }
    if (peer && !peer.destroyed) {
      if (peer.disconnected) {
        openingSince=Date.now();
        peer.reconnect();
      } else if (!peer.open && !connections.size && Date.now()-openingSince>=15000) {
        const stalled=peer;
        peer=null;
        stalled.destroy();
        showStatus('Pairing service timed out. Trying again…');
      }
      return;
    }
    if(starting)return;
    const room=active;
    starting=true;
    try{
      const options=await poPeerOptions(relay?.user,relay?.password);
      if(room!==getPair()?.room || (peer && !peer.destroyed))return;
      openingSince=Date.now();
      peer=new Peer(room,options);
    }catch(error){showStatus(error.message);return;}
    finally{starting=false;}
    const host=peer;
    previous = currentRows();
    host.on('open', () => {if(peer===host)showStatus('Waiting for a phone.');});
    host.on('error', error => {
      if (peer !== host) return;
      const reason={
        'unavailable-id':'The pairing service is still holding this desktop session. Retrying…',
        'network':'Desktop lost contact with the pairing service. Retrying…',
        'socket-error':'Desktop could not open the pairing service connection. Retrying…',
        'webrtc':'The phone connection failed. Keep the phone scanner open while it retries.'
      };
      showStatus(reason[error.type] || 'Pairing service error ('+error.type+'). Retrying…');
    });
    host.on('connection', c => {
      const valid = () => host === peer && active === binding?.room &&
        c.metadata?.key === binding?.key && currentStore()===binding.store;
      if (!valid()) { c.on('open',()=>c.close()); return; }
      c.on('close',()=>{connections.delete(c); if(peer===host)showStatus();});
      c.on('error',()=>{connections.delete(c);c.close();});
      c.on('data', msg => {
        if (!valid()) { c.close(); return; }
        if (msg?.type === 'hello') {
          if(!acceptPhone(c,msg)){send(c,{type:'replaced'});setTimeout(()=>c.close(),300);return;}
          if(msg.order!==orderRoom){send(c,{type:'order',order:orderRoom});return;}
          publish();
          connections.add(c);
          const receipts = session(false).receipts || {};
          const ack = Array.isArray(msg.pending) ? msg.pending.filter(id=>Object.hasOwn(receipts,id)) : [];
          send(c,{type:'snapshot',rows:[...previous.values()],ack});
          status('Phone connected.');
        } else if (connections.has(c) && msg?.type === 'check-barcode') {
          if(!owns(c) || msg.order!==orderRoom || typeof msg.barcode!=='string' ||
             !/^[a-zA-Z0-9][a-zA-Z0-9 ._:/+-]{0,127}$/.test(msg.barcode))return;
          send(c,{type:'barcode-check',barcode:msg.barcode,reason:checkBarcode(msg.barcode)});
        } else if (connections.has(c) && msg?.type === 'change') {
          if(!owns(c) || msg.order!==orderRoom)return;
          try {
            const rejected=apply(msg);
            if(rejected)send(c,{type:'scan-rejected',id:msg.id,reason:rejected});
            else publish(msg.id,c);
          }
          catch (error) { send(c,{type:'issue',text:error.message}); }
        }
      });
    });
  }
  window.addEventListener('po-updated',()=>{refresh(); if(connections.size) publish();});
  refresh();
  setInterval(refresh,5000);
  function updateQr() {
    const pairing = getPair(true);
    if(!pairing.invite){
      pairing.invite=crypto.randomUUID();storage.setItem(bindingKey,JSON.stringify(pairing));
    }
    const url = new URL('scan/',location.href);
    const params = new URLSearchParams({room:pairing.room,key:pairing.key,invite:pairing.invite,order:session(true).room,store:currentStore(),name:storeLabel()});
    url.hash=params;
    const qr = qrcode(0,'M'); qr.addData(url.href); qr.make();
    el('sheetQr').innerHTML = qr.createSvgTag({cellSize:4,margin:16,scalable:true});
    el('sheetTitle').textContent = storeLabel();
  }
  el('sheetOpen').onclick = () => {
    if (!currentStore()) { notify('Select a store before connecting a phone.'); return; }
    updateQr();
    el('sheetInbox').showModal();
    showStatus();
    refresh();
  };
}
