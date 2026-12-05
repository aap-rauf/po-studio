function setupPhoneInbox({currentStore, storeLabel, session, rows, apply, notify}) {
  const el = id => document.getElementById(id);
  const status = text => el('sheetStatus').textContent = text;
  let starting=false, active, peer, previous = new Map();
  const relayKey='po-desktop-metered';
  let relay=JSON.parse(localStorage.getItem(relayKey)||'null');
  const connections = new Set();
  function currentRows() {
    return new Map(rows().map(row => [row.code, row]));
  }
  function send(connection, data) {
    try { connection.send(data); }
    catch { connection.close(); connections.delete(connection); }
  }
  function publish(ack, sender) {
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
    const pairing = session(false);
    if (active !== pairing?.room) {
      peer?.destroy(); peer = null; connections.clear(); active = pairing?.room;
    }
    if (!active) return;
    if (peer && !peer.destroyed) {
      if (peer.disconnected) peer.reconnect();
      return;
    }
    if(starting)return;
    const room=active;
    starting=true;
    try{
      const options=await poPeerOptions(relay?.user,relay?.password);
      if(room!==session(false)?.room)return;
      peer=new Peer(room,options);
    }catch(error){status(error.message);return;}
    finally{starting=false;}
    const host=peer;
    previous = currentRows();
    host.on('open', () => status('Ready to pair. Keep this PO open.'));
    host.on('error', error => {
      if (peer !== host) return;
      status(error.type === 'unavailable-id' ? 'This PO is open on another desktop tab.' : 'Connection interrupted. Retrying…');
    });
    host.on('connection', c => {
      const valid = () => host === peer && active === session(false)?.room &&
        c.metadata?.key === session(false)?.key;
      if (!valid()) { c.on('open',()=>c.close()); return; }
      c.on('close',()=>{connections.delete(c); if (!connections.size) status('Waiting for a phone.');});
      c.on('error',()=>{connections.delete(c);c.close();});
      c.on('data', msg => {
        if (!valid()) { c.close(); return; }
        if (msg?.type === 'hello') {
          publish();
          connections.add(c);
          const receipts = session(false).receipts || {};
          const ack = Array.isArray(msg.pending) ? msg.pending.filter(id=>Object.hasOwn(receipts,id)) : [];
          send(c,{type:'snapshot',rows:[...previous.values()],ack});
          status('Phone connected.');
        } else if (connections.has(c) && msg?.type === 'change') {
          try { apply(msg); publish(msg.id,c); }
          catch (error) { send(c,{type:'issue',text:error.message}); }
        }
      });
    });
  }
  window.addEventListener('po-updated',()=>{refresh(); if(connections.size) publish();});
  setInterval(refresh,5000);
  function updateQr() {
    const pairing = session(true);
    const url = new URL('scan/',location.href);
    const params = new URLSearchParams({room:pairing.room,key:pairing.key,store:currentStore(),name:storeLabel()});
    url.hash=params;
    const qr = qrcode(0,'M'); qr.addData(url.href); qr.make();
    el('sheetQr').innerHTML = qr.createSvgTag({cellSize:4,margin:16,scalable:true});
    el('sheetPhoneLink').href = url.href;
    el('sheetTitle').textContent = storeLabel();
  }
  el('relayForm').onsubmit=async event=>{
    event.preventDefault();
    const button=event.submitter;
    const user=el('relayUser').value.trim(),password=el('relayPassword').value;
    button.disabled=true;el('relayStatus').textContent='Testing relay…';
    let rtc,timer;
    try{
      rtc=new RTCPeerConnection({iceServers:[meteredRelay(user,password)],iceTransportPolicy:'relay'});
      rtc.createDataChannel('test');
      const offer=await rtc.createOffer();
      await new Promise((resolve,reject)=>{
        timer=setTimeout(()=>reject(Error('Relay test timed out. Check the credential and network.')),20000);
        rtc.onicecandidate=e=>{
          if(e.candidate?.type==='relay')resolve();
          else if(!e.candidate)reject(Error('Could not reach the relay. Check the TURN username and password.'));
        };
        rtc.setLocalDescription(offer).catch(reject);
      });
      localStorage.setItem(relayKey,JSON.stringify({user,password}));
      relay={user,password};peer?.destroy();peer=null;connections.clear();
      el('relayForm').reset();updateQr();refresh();
      el('relayStatus').textContent='Relay verified and saved. Your paired phone will connect automatically.';
    }catch(error){el('relayStatus').textContent=error.message;}
    finally{clearTimeout(timer);rtc?.close();button.disabled=false;}
  };
  el('sheetOpen').onclick = () => {
    if (!currentStore()) { notify('Select a store before connecting a phone.'); return; }
    updateQr();
    el('relayStatus').textContent=relay?'Relay saved on this desktop.':'';
    el('sheetInbox').showModal();
    status(connections.size?'Phone connected.':'Waiting for a phone.');
    refresh();
  };
}
