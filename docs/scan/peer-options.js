/* Set this to your managed HTTPS endpoint to enable TURN for restricted networks.
   The endpoint returns { iceServers: [...] } with temporary credentials. */
const poIceEndpoint = '';
async function poPeerOptions() {
  if (!poIceEndpoint) return {config:{iceServers:[{urls:'stun:stun.l.google.com:19302'}]}};
  const response = await fetch(poIceEndpoint, {cache:'no-store',signal:AbortSignal.timeout(8000)});
  if (!response.ok) throw Error('Could not obtain relay settings.');
  const data = await response.json();
  const iceServers = Array.isArray(data) ? data : data.iceServers;
  if (!Array.isArray(iceServers) || !iceServers.length) throw Error('Missing relay settings.');
  return {config:{iceServers}};
}
