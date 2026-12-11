/* Set this to your managed HTTPS endpoint to enable TURN for restricted networks.
   The endpoint returns { iceServers: [...] } with temporary credentials. */
const poIceEndpoint = 'https://po-studio-relay.cybersec-rhhs.workers.dev/ice';
function meteredRelay(user,password) {
  return {urls:['turn:global.relay.metered.ca:80','turn:global.relay.metered.ca:443?transport=tcp','turns:global.relay.metered.ca:443?transport=tcp'],username:user,credential:password};
}
async function poPeerOptions(user,password) {
  if (poIceEndpoint) {
    try {
      const response = await fetch(poIceEndpoint, {cache:'no-store',signal:AbortSignal.timeout(8000)});
      if (!response.ok) throw Error('Relay unavailable');
      const data = await response.json();
      const servers = Array.isArray(data) ? data : data.iceServers;
      if (Array.isArray(servers) && servers.some(server =>
        [server?.urls].flat().some(url => /^turns?:/i.test(url)) && server.username && server.credential
      )) return {config:{iceServers:servers}};
    } catch {
      // A credential service outage should still allow a direct connection.
    }
  }
  if(user && password)return {config:{iceServers:[{urls:'stun:stun.relay.metered.ca:80'},meteredRelay(user,password)]}};
  return {config:{iceServers:[{urls:'stun:stun.l.google.com:19302'}]}};
}
