/* Set this to your managed HTTPS endpoint to enable TURN for restricted networks.
   The endpoint returns { iceServers: [...] } with temporary credentials. */
const poIceEndpoint = '';
async function poPeerOptions() {
  if (!poIceEndpoint) return {};
  const response = await fetch(poIceEndpoint, {cache:'no-store',signal:AbortSignal.timeout(8000)});
  if (!response.ok) throw Error('Could not obtain relay settings.');
  const {iceServers} = await response.json();
  if (!Array.isArray(iceServers) || !iceServers.length) throw Error('Missing relay settings.');
  return {config:{iceServers}};
}
