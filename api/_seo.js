// Apartado SEO del panel: datos de Google Search Console (posiciones, keywords, países, páginas, dispositivos)
// y la última auditoría técnica de la web. Lo sirve api/stats.js con ?action=seo y ?action=seoaudit
// (no hay hueco para otra función en Vercel Hobby).
//
// Search Console se conecta con una cuenta de servicio de Google Cloud:
//   GSC_CREDENTIALS = el JSON de la clave de la cuenta de servicio (tal cual o en base64).
//   GSC_SITE (opcional) = la propiedad, p. ej. "sc-domain:advantecnia.com" o "https://www.advantecnia.com/".
//     Sin ella, se usa la primera propiedad de la cuenta que contenga "advantecnia".
// La cuenta de servicio tiene que estar añadida como usuario en la propiedad de Search Console.
const crypto = require('crypto');
const { redis } = require('./_lib');

const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const API = 'https://searchconsole.googleapis.com/webmasters/v3';
const CACHE_S = 6 * 3600; // Search Console actualiza una vez al día: 6 h de caché bastan.
const RANGES = [7, 28, 90, 180, 365, 480];

function creds() {
  let raw = process.env.GSC_CREDENTIALS || '';
  if (!raw) return null;
  raw = raw.trim();
  if (!raw.startsWith('{')) { try { raw = Buffer.from(raw, 'base64').toString('utf8'); } catch (e) { return null; } }
  try {
    const c = JSON.parse(raw);
    if (!c.client_email || !c.private_key) return null;
    c.private_key = String(c.private_key).replace(/\\n/g, '\n');
    return c;
  } catch (e) { return null; }
}

const b64u = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
let tokenCache = null;
async function token(c) {
  if (tokenCache && tokenCache.exp > Date.now() + 60000 && tokenCache.email === c.client_email) return tokenCache.t;
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ iss: c.client_email, scope: SCOPE, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = crypto.createSign('RSA-SHA256').update(head + '.' + body).sign(c.private_key);
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + head + '.' + body + '.' + b64u(sig)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('Google no ha aceptado la cuenta de servicio: ' + (j.error_description || j.error || r.status));
  tokenCache = { t: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000, email: c.client_email };
  return j.access_token;
}

async function gapi(tk, path, body) {
  const r = await fetch(API + path, {
    method: body ? 'POST' : 'GET',
    headers: Object.assign({ Authorization: 'Bearer ' + tk }, body ? { 'Content-Type': 'application/json' } : {}),
    body: body ? JSON.stringify(body) : undefined
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (j.error && j.error.message) || ('HTTP ' + r.status);
    const e = new Error(r.status === 403 ? 'La cuenta de servicio no tiene acceso a la propiedad de Search Console (añádela como usuario): ' + msg : msg);
    e.status = r.status; throw e;
  }
  return j;
}

async function pickSite(tk, c) {
  if (process.env.GSC_SITE) return process.env.GSC_SITE.trim();
  const j = await gapi(tk, '/sites');
  const list = (j.siteEntry || []).filter(s => s.permissionLevel !== 'siteUnverifiedUser');
  const s = list.find(x => /advantecnia/i.test(x.siteUrl) && x.siteUrl.startsWith('sc-domain:')) || list.find(x => /advantecnia/i.test(x.siteUrl)) || list[0];
  if (!s) throw new Error('La cuenta de servicio ' + c.client_email + ' no tiene ninguna propiedad de Search Console. Añádela como usuario en la propiedad de advantecnia.com.');
  return s.siteUrl;
}

const day = (d, back) => new Date(d.getTime() - back * 864e5).toISOString().slice(0, 10);
const r1 = n => Math.round(n * 10) / 10;
const row = r => ({ k: r.keys || [], c: r.clicks || 0, i: r.impressions || 0, ctr: r.ctr || 0, p: r1(r.position || 0) });

// Informe de un periodo de N días que termina hace 2 días (Search Console va con ese retraso) y su periodo anterior.
async function report(days) {
  const c = creds();
  if (!c) return { configured: false };
  const tk = await token(c);
  const site = await pickSite(tk, c);
  const now = new Date();
  const end = day(now, 2), start = day(now, 1 + days), pEnd = day(now, 2 + days), pStart = day(now, 1 + 2 * days);
  const q = (dims, s, e, limit, extra) => gapi(tk, '/sites/' + encodeURIComponent(site) + '/searchAnalytics/query',
    Object.assign({ startDate: s, endDate: e, dimensions: dims, rowLimit: limit || 1000, dataState: 'all' }, extra || {}))
    .then(j => (j.rows || []).map(row));
  const [series, tot, ptot, queries, pqueries, pages, ppages, countries, pcountries, devices, qc, qp, appear, sitemaps] = await Promise.all([
    q(['date'], start, end, 500),
    q([], start, end, 1),
    q([], pStart, pEnd, 1),
    q(['query'], start, end, 2000),
    q(['query'], pStart, pEnd, 2000),
    q(['page'], start, end, 1000),
    q(['page'], pStart, pEnd, 1000),
    q(['country'], start, end, 250),
    q(['country'], pStart, pEnd, 250),
    q(['device'], start, end, 10),
    q(['query', 'country'], start, end, 5000),
    q(['query', 'page'], start, end, 5000),
    q(['searchAppearance'], start, end, 50).catch(() => []),
    gapi(tk, '/sites/' + encodeURIComponent(site) + '/sitemaps').then(j => j.sitemap || []).catch(() => [])
  ]);
  const prevMap = list => Object.fromEntries(list.map(r => [r.k[0], r]));
  const pq = prevMap(pqueries), pp = prevMap(ppages), pc = prevMap(pcountries);
  const withPrev = (list, pm) => list.map(r => { const o = pm[r.k[0]]; return Object.assign(r, o ? { pc: o.c, pi: o.i, pp: o.p } : {}); });
  return {
    configured: true, site, account: c.client_email,
    range: { start, end, pStart, pEnd, days },
    total: tot[0] || { c: 0, i: 0, ctr: 0, p: 0 }, prev: ptot[0] || { c: 0, i: 0, ctr: 0, p: 0 },
    series: series.map(r => ({ d: r.k[0], c: r.c, i: r.i, p: r.p })),
    queries: withPrev(queries, pq),
    lostQueries: pqueries.filter(r => !queries.some(x => x.k[0] === r.k[0])).sort((a, b) => b.c - a.c || b.i - a.i).slice(0, 100),
    pages: withPrev(pages, pp),
    countries: withPrev(countries, pc),
    devices, qc, qp, appear,
    sitemaps: sitemaps.map(s => ({ path: s.path, last: s.lastDownloaded || s.lastSubmitted || '', pending: !!s.isPending, errors: +s.errors || 0, warnings: +s.warnings || 0,
      submitted: (s.contents || []).reduce((n, x) => n + (+x.submitted || 0), 0) })),
    at: new Date().toISOString()
  };
}

async function seoData(days, fresh) {
  days = RANGES.includes(days) ? days : 28;
  const key = 'seo:gsc:' + days;
  let gsc = null, cached = false;
  if (!creds()) gsc = { configured: false };
  else {
    if (!fresh) {
      const [v] = await redis([['GET', key]]);
      if (v) { try { gsc = JSON.parse(v); cached = true; } catch (e) {} }
    }
    if (!gsc) {
      try {
        gsc = await report(days);
        await redis([['SET', key, JSON.stringify(gsc), 'EX', CACHE_S]]);
      } catch (e) {
        gsc = { configured: true, error: String(e.message || e).slice(0, 400) };
      }
    }
  }
  const [audit] = await redis([['GET', 'seo:audit']]);
  return { gsc, cached, audit: audit ? JSON.parse(audit) : null };
}

// La auditoría técnica se hace en el navegador (lee el sitemap y cada página) y se guarda aquí para todo el equipo.
function cleanAudit(b, by) {
  if (!b || !Array.isArray(b.pages)) return null;
  const s = (v, n) => String(v == null ? '' : v).slice(0, n);
  const num = v => (typeof v === 'number' && isFinite(v) ? v : 0);
  const pages = b.pages.slice(0, 600).map(p => ({
    u: s(p.u, 300), st: num(p.st), sc: num(p.sc), t: s(p.t, 200), tl: num(p.tl), dl: num(p.dl), h1: num(p.h1), w: num(p.w),
    img: num(p.img), noalt: num(p.noalt), il: num(p.il), hl: num(p.hl), ld: s(p.ld, 200), can: num(p.can), idx: num(p.idx), og: num(p.og),
    lang: s(p.lang, 10), ms: num(p.ms), kb: num(p.kb), issues: (Array.isArray(p.issues) ? p.issues : []).slice(0, 20).map(x => s(x, 120))
  }));
  const site = b.site && typeof b.site === 'object' ? { robots: !!b.site.robots, robotsSitemap: !!b.site.robotsSitemap, llms: !!b.site.llms, llmsFull: !!b.site.llmsFull, aiBots: s(b.site.aiBots, 300), urls: num(b.site.urls) } : {};
  return { at: new Date().toISOString(), by: s(by, 120), pages, site };
}

module.exports = { seoData, cleanAudit, RANGES, configured: () => !!creds() };
