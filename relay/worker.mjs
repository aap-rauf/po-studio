const origin = 'https://aap-rauf.github.io';
const day = 86400000;
const propagation = 180000;
const key = 'po-studio-turn';

export default {
  async scheduled(_event, env) {
    const previous = await env.RELAY.get(key, 'json') || [];
    const now = Date.now();
    if (previous.some(entry => now - entry.created < day)) return;
    if (!/^[a-z0-9-]+\.metered\.live$/.test(env.METERED_DOMAIN) || !env.METERED_SECRET)
      throw Error('Metered configuration is missing');
    const url = new URL('https://' + env.METERED_DOMAIN + '/api/v1/turn/credential');
    url.searchParams.set('secretKey', env.METERED_SECRET);
    const response = await fetch(url, {
      method: 'POST', redirect: 'manual', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({expiryInSeconds: 2 * day / 1000, label: 'po-studio-' + now})
    });
    if (!response.ok) throw Error('Metered credential rotation failed (' + response.status + ')');
    const {username, password} = await response.json();
    if (!username || !password) throw Error('Incomplete Metered credential');
    const entries = [{created: now, username, password}, ...previous.filter(e => now - e.created < 2 * day)];
    await env.RELAY.put(key, JSON.stringify(entries), {expirationTtl: 2 * day / 1000});
  },
  async fetch(request, env) {
    if (request.method !== 'GET' || new URL(request.url).pathname !== '/ice')
      return new Response(null, {status:404});
    if (request.headers.get('Origin') !== origin) return new Response(null, {status:403});
    const headers = {'Access-Control-Allow-Origin':origin, 'Cache-Control':'no-store', 'Vary':'Origin'};
    const {success} = await env.REQUESTS.limit({key:request.headers.get('CF-Connecting-IP') || 'unknown'});
    const throttled = () => new Response(null, {status:429, headers:{...headers, 'Retry-After':'60'}});
    if (!success) return throttled();
    // Cloudflare counts this shared key separately in each edge location.
    const locationLimit = await env.RELAY_ISSUANCE.limit({key:'po-studio-ice'});
    if (!locationLimit.success) return throttled();
    const entries = await env.RELAY.get(key, 'json') || [];
    const now = Date.now();
    const current = entries.find(entry => now - entry.created >= propagation && now - entry.created < 2 * day - 60000);
    if (!current) return new Response(null, {status:503, headers});
    return Response.json({iceServers:[
      {urls:'stun:stun.relay.metered.ca:80'},
      {urls:['turn:global.relay.metered.ca:80', 'turn:global.relay.metered.ca:443?transport=tcp',
        'turns:global.relay.metered.ca:443?transport=tcp'], username:current.username, credential:current.password}
    ]}, {headers});
  }
};
