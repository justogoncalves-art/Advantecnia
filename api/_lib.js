const crypto = require('crypto');

const net = require('net');
const tls = require('tls');

const RURL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const RTOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const REDIS_URL = process.env.REDIS_URL;
const TZ = 'Europe/Madrid';
const DAY_TTL = 60 * 60 * 24 * 400;

// Ejecuta una lista de comandos y devuelve sus resultados en orden.
// Admite Upstash (API REST: KV_REST_API_URL + KV_REST_API_TOKEN) o un Redis normal (REDIS_URL, redis:// o rediss://).
async function redis(cmds) {
  if (RURL && RTOK) return redisRest(cmds);
  if (REDIS_URL) return redisTcp(cmds);
  throw new Error('Base de datos no configurada (falta REDIS_URL o KV_REST_API_URL / KV_REST_API_TOKEN)');
}

// Redis por TCP con el protocolo RESP, sin dependencias: una conexión por petición (funciones serverless).
function redisTcp(cmds) {
  const u = new URL(REDIS_URL);
  const pre = [];
  const user = decodeURIComponent(u.username || ''), pass = decodeURIComponent(u.password || '');
  if (pass) pre.push(user && user !== 'default' ? ['AUTH', user, pass] : ['AUTH', pass]);
  const db = parseInt((u.pathname || '').slice(1), 10);
  if (db > 0) pre.push(['SELECT', db]);
  const all = pre.concat(cmds);
  const enc = cmd => {
    const parts = [Buffer.from('*' + cmd.length + '\r\n')];
    for (const a of cmd) { const b = Buffer.from(String(a)); parts.push(Buffer.from('$' + b.length + '\r\n'), b, Buffer.from('\r\n')); }
    return Buffer.concat(parts);
  };
  const port = parseInt(u.port, 10) || 6379;
  return new Promise((resolve, reject) => {
    const sock = u.protocol === 'rediss:' ? tls.connect({ host: u.hostname, port, servername: u.hostname }) : net.connect({ host: u.hostname, port });
    let buf = Buffer.alloc(0), pos = 0, done = false;
    const out = [];
    const finish = (err, val) => { if (done) return; done = true; sock.destroy(); err ? reject(err) : resolve(val); };
    sock.setTimeout(8000, () => finish(new Error('Redis: tiempo de espera agotado')));
    sock.on('error', e => finish(new Error('Redis: ' + e.message)));
    sock.on('close', () => finish(new Error('Redis: conexión cerrada')));
    sock.once(u.protocol === 'rediss:' ? 'secureConnect' : 'connect', () => sock.write(Buffer.concat(all.map(enc))));
    sock.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      let r;
      while (out.length < all.length && (r = respParse(buf, pos))) { out.push(r[0]); pos = r[1]; }
      if (out.length < all.length) return;
      const errs = out.filter(x => x && x.error);
      if (errs.length) return finish(new Error(errs[0].error));
      finish(null, out.slice(pre.length));
    });
  });
}

// Lee una respuesta RESP desde buf[i]. Devuelve [valor, siguienteÍndice] o null si aún no ha llegado completa.
function respParse(buf, i) {
  if (i >= buf.length) return null;
  const e = buf.indexOf('\r\n', i);
  if (e < 0) return null;
  const t = String.fromCharCode(buf[i]), line = buf.toString('utf8', i + 1, e);
  if (t === '+') return [line, e + 2];
  if (t === '-') return [{ error: line }, e + 2];
  if (t === ':') return [parseInt(line, 10), e + 2];
  if (t === '$') {
    const n = parseInt(line, 10);
    if (n < 0) return [null, e + 2];
    if (buf.length < e + 4 + n) return null;
    return [buf.toString('utf8', e + 2, e + 2 + n), e + 4 + n];
  }
  if (t === '*') {
    const n = parseInt(line, 10);
    if (n < 0) return [null, e + 2];
    const arr = []; let j = e + 2;
    for (let k = 0; k < n; k++) { const r = respParse(buf, j); if (!r) return null; arr.push(r[0]); j = r[1]; }
    return [arr, j];
  }
  throw new Error('Redis: respuesta no reconocida');
}

async function redisRest(cmds) {
  const r = await fetch(RURL.replace(/\/$/, '') + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + RTOK, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds)
  });
  if (!r.ok) throw new Error('Redis ' + r.status);
  const j = await r.json();
  return j.map(x => { if (x.error) throw new Error(x.error); return x.result; });
}

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const hourFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' });
const dayOf = ts => dayFmt.format(new Date(ts));
const hourOf = ts => parseInt(hourFmt.format(new Date(ts)), 10) % 24;
function daysBack(n, endDay) {
  const end = new Date((endDay || dayOf(Date.now())) + 'T12:00:00Z');
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(new Date(end.getTime() - i * 864e5).toISOString().slice(0, 10));
  return out;
}

function safeEq(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ---------- Usuarios, contraseñas y sesiones ----------
// Módulos que se habilitan por usuario. Para añadir uno: agrégalo aquí y su parte en el panel.
const MODULES = [
  { key: 'analitica', label: 'Analítica web' },
  { key: 'presentaciones', label: 'Presentaciones' },
  { key: 'mailings', label: 'Mailings' },
  { key: 'desarrollos', label: 'Desarrollos' },
  { key: 'drive', label: 'Drive' },
  { key: 'presupuestos', label: 'Presupuestos' },
  { key: 'leads', label: 'Leads' },
  { key: 'seo', label: 'SEO' }
];
const MODULE_KEYS = MODULES.map(m => m.key);
const cleanModules = list => (Array.isArray(list) ? list : []).filter((k, i, a) => MODULE_KEYS.includes(k) && a.indexOf(k) === i);
// who: 'cron', un objeto de usuario (con role y modules) o null.
const hasModule = (who, key) => !!who && who !== 'cron' && (who.role === 'admin' || (who.modules || []).includes(key));

const COOKIE = 'adv_sess';
const SESS_MS = 1000 * 60 * 60 * 24 * 7; // 7 días
const normEmail = e => String(e || '').trim().toLowerCase();
const folderOf = email => sha(normEmail(email)).slice(0, 16);
const adminEmails = () => (process.env.ADMIN_EMAILS || '').split(',').map(s => normEmail(s)).filter(Boolean);

function sessSecret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) throw new Error('Falta la variable SESSION_SECRET (mínimo 16 caracteres)');
  return s;
}
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function signSession(email) {
  const body = Buffer.from(JSON.stringify({ e: email, x: Date.now() + SESS_MS })).toString('base64url');
  const mac = crypto.createHmac('sha256', sessSecret()).update(body).digest('base64url');
  return body + '.' + mac;
}
function readSession(req) {
  const raw = parseCookies(req)[COOKIE];
  if (!raw || raw.indexOf('.') < 0) return null;
  const cut = raw.lastIndexOf('.');
  const body = raw.slice(0, cut), mac = raw.slice(cut + 1);
  try {
    if (!safeEq(mac, crypto.createHmac('sha256', sessSecret()).update(body).digest('base64url'))) return null;
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return p.x > Date.now() && p.e ? p.e : null;
  } catch (e) { return null; }
}
function setSessionCookie(res, email) {
  res.setHeader('Set-Cookie', COOKIE + '=' + signSession(email) + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + Math.floor(SESS_MS / 1000));
}
function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', COOKIE + '=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
}

const scryptP = (pw, salt) => new Promise((resolve, reject) =>
  crypto.scrypt(String(pw), salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? reject(e) : resolve(k))));
async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return 'scrypt$' + salt.toString('hex') + '$' + (await scryptP(pw, salt)).toString('hex');
}
async function verifyPassword(pw, stored) {
  const [alg, s, h] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !s || !h) return false;
  return safeEq((await scryptP(pw, Buffer.from(s, 'hex'))).toString('hex'), h);
}

async function getUser(email) {
  const [v] = await redis([['GET', 'user:' + normEmail(email)]]);
  return v ? JSON.parse(v) : null;
}
const isAdminUser = u => !!u && (u.role === 'admin' || adminEmails().includes(u.email));
// Tipos de cuenta: 'admin', 'user' (equipo), 'proveedor' (sin partes del panel: solo ve las presentaciones que se le asignan)
// y 'distribuidor' (cliente profesional: solo Presupuestos, con sus clientes, sus ofertas y su descuento; enlazado a su ficha con `client`).
const ROLES = ['admin', 'proveedor', 'distribuidor'];
const roleOf = u => (isAdminUser(u) ? 'admin' : ROLES.includes(u.role) ? u.role : 'user');
const cleanRole = r => (ROLES.includes(r) ? r : 'user');
const modulesOf = (role, u) => (role === 'admin' ? MODULE_KEYS : role === 'proveedor' ? [] : role === 'distribuidor' ? ['presupuestos'] : cleanModules(u.modules));
function publicUser(u) {
  const role = roleOf(u);
  const out = { email: u.email, name: u.name || u.email, role, folder: folderOf(u.email), modules: modulesOf(role, u) };
  if (role === 'distribuidor') out.client = u.client || null;
  return out;
}

// Devuelve 'cron' (tarea programada), o un objeto { email, name, role, folder } (usuario o clave de administración), o null.
async function authed(req) {
  const pw = process.env.DASHBOARD_PASSWORD;
  const k = req.headers['x-dash-key'];
  if (pw && k && safeEq(k, pw)) return { email: null, name: 'Administración', role: 'admin', folder: null, key: true, modules: MODULE_KEYS };
  const cs = process.env.CRON_SECRET;
  if (cs && req.headers.authorization === 'Bearer ' + cs) return 'cron';
  const email = readSession(req);
  if (!email) return null;
  const u = await getUser(email);
  return u ? publicUser(u) : null;
}
function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch (e) { return {}; }
}

const BOT = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|preview|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python|axios|node-fetch|go-http|java\//i;
function parseUA(u) {
  const d = /iPad|Tablet|PlayBook|Silk|Android(?!.*Mobile)/i.test(u) ? 'Tablet' : /Mobi|iPhone|Android/i.test(u) ? 'Móvil' : 'Escritorio';
  const b = /Edg\//.test(u) ? 'Edge' : /OPR\/|Opera/.test(u) ? 'Opera' : /SamsungBrowser/.test(u) ? 'Samsung Internet' : /Firefox|FxiOS/.test(u) ? 'Firefox' : /Chrome|CriOS/.test(u) ? 'Chrome' : /Safari/.test(u) ? 'Safari' : 'Otro';
  const o = /Windows/.test(u) ? 'Windows' : /iPhone|iPad|iOS/.test(u) ? 'iOS' : /Android/.test(u) ? 'Android' : /Mac OS X|Macintosh/.test(u) ? 'macOS' : /CrOS/.test(u) ? 'ChromeOS' : /Linux/.test(u) ? 'Linux' : 'Otro';
  return { d, b, o };
}
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

function srcOf(ref) {
  if (!ref) return 'Directo';
  let h;
  try { h = new URL(ref).hostname.replace(/^www\./, ''); } catch (e) { return 'Otros'; }
  if (/(^|\.)google\./.test(h)) return 'Google';
  if (/(^|\.)bing\./.test(h)) return 'Bing';
  if (/duckduckgo|yahoo|ecosia|yandex|brave/.test(h)) return 'Otros buscadores';
  if (/linkedin|lnkd/.test(h)) return 'LinkedIn';
  if (/facebook|fb\.|messenger/.test(h)) return 'Facebook';
  if (/instagram/.test(h)) return 'Instagram';
  if (/^t\.co$|twitter|(^|\.)x\.com/.test(h)) return 'X (Twitter)';
  if (/whatsapp|wa\.me/.test(h)) return 'WhatsApp';
  if (/youtube|youtu\.be/.test(h)) return 'YouTube';
  if (/chatgpt|openai|perplexity|claude\.ai|gemini|copilot/.test(h)) return 'Asistentes de IA';
  if (/mail\.|outlook|gmail/.test(h)) return 'Email';
  return h;
}

const MAPS = ['pages', 'sec', 'cta', 'ev', 'src', 'camp', 'land', 'cc', 'ci', 'dev', 'br', 'os', 'lang', 'sol', 'proj', 'eco', 'scroll', 'out', 'err', 'rage', 'wa',
  // Búsqueda orgánica (Google, Bing y otros buscadores) y asistentes de IA, para el apartado SEO.
  'oeng', 'occ', 'oci', 'oland', 'odev', 'ailand', 'aieng'];
const ORGANIC = /^(Google|Bing|Otros buscadores)$/;
function empty(day) {
  const A = { day, pv: 0, s: 0, es: 0, ms: 0, v: [], conv: { form: 0, wa: 0, tel: 0, mail: 0 }, funnel: { s: 0, sec: 0, start: 0, submit: 0 }, org: { s: 0, es: 0, conv: 0, pv: 0 }, ai: { s: 0, es: 0, conv: 0, pv: 0 }, vit: { lcpS: 0, lcpN: 0, clsS: 0, clsN: 0, inpS: 0, inpN: 0, ttfbS: 0, ttfbN: 0 }, hours: Array(24).fill(0) };
  MAPS.forEach(k => { A[k] = {}; });
  return A;
}
const inc = (o, k, n) => { if (k === undefined || k === null || k === '') return; o[k] = (o[k] || 0) + (n || 1); };

async function readDay(day) {
  const out = [], STEP = 5000;
  for (let start = 0; ; start += STEP) {
    const [chunk] = await redis([['LRANGE', 'ev:' + day, start, start + STEP - 1]]);
    if (!chunk || !chunk.length) break;
    for (const s of chunk) { try { out.push(JSON.parse(s)); } catch (e) {} }
    if (chunk.length < STEP) break;
  }
  return out;
}

function aggregate(day, evs) {
  const A = empty(day), V = new Set(), S = {};
  evs.sort((a, b) => a.t - b.t);
  for (const e of evs) {
    if (!e || !e.sid) continue;
    V.add(e.v);
    const s = S[e.sid] || (S[e.sid] = { pv: 0, ms: 0, eng: false, aud: false, start: false, sub: false, land: null, src: null, first: e, lang: e.l });
    const p = e.p || {};
    inc(A.ev, e.n);
    switch (e.n) {
      case 'session_start':
        s.src = p.utm_source ? 'Campaña: ' + p.utm_source : (p.gclid ? 'Google Ads' : srcOf(p.ref));
        if (s.src === 'Asistentes de IA') { try { s.ref = new URL(p.ref).hostname.replace(/^www\./, ''); } catch (e) {} }
        if (p.utm_source || p.utm_campaign) inc(A.camp, [p.utm_source, p.utm_medium, p.utm_campaign].filter(Boolean).join(' / '));
        break;
      case 'page_view':
        A.pv++; s.pv++; s.lang = e.l; inc(A.pages, e.pg); A.hours[hourOf(e.t)]++;
        if (!s.land) s.land = e.pg;
        if (e.pg === 'ficha' && p.proyecto) inc(A.proj, p.proyecto);
        break;
      case 'engage': s.ms += Math.max(0, Math.min(+p.ms || 0, 1800000)); break;
      case 'section_view': inc(A.sec, p.s); if (p.s === 'Formulario de contacto') s.aud = true; break;
      case 'click': inc(A.cta, p.label); break;
      case 'form_start': s.start = true; s.eng = true; break;
      case 'form_submit': A.conv.form++; s.sub = true; s.eng = true; break;
      case 'whatsapp_click': A.conv.wa++; s.eng = true; break;
      case 'tel_click': A.conv.tel++; s.eng = true; break;
      case 'mail_click': A.conv.mail++; s.eng = true; break;
      case 'wa_open': inc(A.wa, p.mode === 'auto' ? 'Burbuja abierta sola al hacer scroll' : 'Burbuja abierta por el usuario'); break;
      case 'wa_close': inc(A.wa, 'Burbuja cerrada'); break;
      case 'solution_view': inc(A.sol, p.sol); break;
      case 'eco_open': inc(A.eco, p.id); break;
      case 'scroll': inc(A.scroll, String(p.d)); break;
      case 'outbound': inc(A.out, p.host); break;
      case 'js_error': inc(A.err, p.m); break;
      case 'rage_click': inc(A.rage, p.label); break;
      case 'vitals':
        // Se descartan medidas imposibles (pestañas abiertas en segundo plano, equipos suspendidos).
        if (p.lcp > 0 && p.lcp < 60000) { A.vit.lcpS += +p.lcp; A.vit.lcpN++; }
        if (p.cls >= 0 && p.cls < 10) { A.vit.clsS += +p.cls; A.vit.clsN++; }
        if (p.inp > 0 && p.inp < 20000) { A.vit.inpS += +p.inp; A.vit.inpN++; }
        if (p.ttfb > 0 && p.ttfb < 30000) { A.vit.ttfbS += +p.ttfb; A.vit.ttfbN++; }
        break;
    }
  }
  for (const s of Object.values(S)) {
    if (!s.pv) continue;
    A.s++; A.ms += s.ms;
    if (s.pv > 1 || s.ms >= 10000 || s.eng) A.es++;
    inc(A.land, s.land); inc(A.src, s.src || 'Directo');
    const f = s.first;
    inc(A.cc, f.cc || '—'); if (f.ci) inc(A.ci, f.ci);
    inc(A.dev, f.d); inc(A.br, f.b); inc(A.os, f.o);
    inc(A.lang, s.lang === 'en' ? 'Inglés' : 'Español');
    A.funnel.s++;
    if (s.aud || s.start || s.sub) A.funnel.sec++;
    if (s.start || s.sub) A.funnel.start++;
    if (s.sub) A.funnel.submit++;
    const good = s.pv > 1 || s.ms >= 10000 || s.eng;
    if (ORGANIC.test(s.src || '')) {
      A.org.s++; A.org.pv += s.pv; if (good) A.org.es++; if (s.eng) A.org.conv++;
      inc(A.oeng, s.src); inc(A.occ, f.cc || '—'); if (f.ci) inc(A.oci, f.ci); inc(A.oland, s.land); inc(A.odev, f.d);
    } else if (s.src === 'Asistentes de IA') {
      A.ai.s++; A.ai.pv += s.pv; if (good) A.ai.es++; if (s.eng) A.ai.conv++;
      inc(A.ailand, s.land); inc(A.aieng, s.ref || 'Asistente de IA');
    }
  }
  A.v = [...V];
  return A;
}

function merge(list) {
  const M = empty(null), V = new Set();
  for (const a of list) {
    if (!a) continue;
    M.pv += a.pv; M.s += a.s; M.es += a.es; M.ms += a.ms;
    (a.v || []).forEach(x => V.add(x));
    MAPS.forEach(k => { for (const [x, n] of Object.entries(a[k] || {})) M[k][x] = (M[k][x] || 0) + n; });
    ['conv', 'funnel', 'vit', 'org', 'ai'].forEach(g => { for (const k in M[g]) M[g][k] += (a[g] && a[g][k]) || 0; });
    (a.hours || []).forEach((n, i) => { M.hours[i] += n; });
  }
  M.visitors = V.size;
  delete M.v; delete M.day;
  MAPS.forEach(k => { M[k] = Object.fromEntries(Object.entries(M[k]).sort((a, b) => b[1] - a[1]).slice(0, 60)); });
  return M;
}

// ---------- Correo (Resend) y bajas ----------
const MAIL_FROM = process.env.MAIL_FROM || 'Advantecnia <news@advantecnia.com>';
const MAIL_REPLY = process.env.MAIL_REPLY_TO || 'info@advantecnia.com';
const SITE = (process.env.PUBLIC_URL || 'https://advantecnia.com').replace(/\/$/, '');
const EMAIL_OK = e => e.length <= 254 && /^[^\s@<>,;:"'()[\]\\]+@[^\s@<>,;:"'()[\]\\]+\.[^\s@<>,;:"'()[\]\\]{2,}$/.test(e);
const escHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Token de baja: HMAC del email con SESSION_SECRET. Sin ese secreto no se puede dar de baja a otra persona.
const unsubToken = email => crypto.createHmac('sha256', sessSecret()).update('unsub:' + normEmail(email)).digest('base64url').slice(0, 32);
const unsubUrl = email => SITE + '/baja?e=' + encodeURIComponent(normEmail(email)) + '&t=' + unsubToken(email);
const unsubOk = (email, t) => safeEq(String(t || ''), unsubToken(email));

const toText = h => h.replace(/<head[\s\S]*?<\/head>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '')
  .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// Mensaje final para un destinatario: variables {{nombre}} {{email}} {{baja}}, pie con enlace de baja y cabeceras de baja de un clic.
function buildMail(c, to, name) {
  const vars = { nombre: name || '', email: to, baja: unsubUrl(to) };
  const fill = (s, html) => String(s).replace(/\{\s*\{\s*(nombre|email|baja)\s*\}\s*\}/g, (_, k) => (html ? escHtml(vars[k]) : vars[k]));
  const foot = '<div style="margin-top:32px;padding-top:16px;border-top:1px solid #E3E9EA;font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:#55636E">' +
    'Recibes este correo porque te suscribiste o eres contacto de Advantecnia. <a href="' + escHtml(vars.baja) + '" style="color:#0E8C99">Darte de baja</a>' +
    '<br>Advantecnia · advantecnia.com · info@advantecnia.com</div>';
  let body = fill(c.html, true);
  body = /<\/body>/i.test(body) ? body.replace(/<\/body>/i, foot + '</body>') : body + foot;
  return {
    to,
    subject: fill(c.subject, false).replace(/[\r\n]+/g, ' ').trim(),
    html: body,
    text: toText(body),
    headers: { 'List-Unsubscribe': '<' + vars.baja + '>, <mailto:' + MAIL_REPLY + '?subject=baja>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
  };
}

// Envía un lote (máximo 100) con la API por lotes de Resend. Devuelve un resultado por mensaje: { ok, error? }.
async function sendBatch(msgs) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('Falta la variable RESEND_API_KEY (clave de Resend).');
  const body = msgs.map(m => ({ from: MAIL_FROM, to: [m.to], reply_to: MAIL_REPLY, subject: m.subject, html: m.html, text: m.text, headers: m.headers }));
  const r = await fetch('https://api.resend.com/emails/batch', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'x-batch-validation': 'permissive' },
    body: JSON.stringify(body)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Resend ' + r.status + ': ' + (j.message || j.name || 'error'));
  const res = msgs.map(() => ({ ok: true }));
  (j.errors || []).forEach(e => { if (res[e.index]) res[e.index] = { ok: false, error: e.message || 'rechazado' }; });
  return res;
}

function json(res, code, body) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

// ---------- Presentaciones: formatos admitidos ----------
// view: 'office' se abre con el visor de Microsoft, 'pdf' en el navegador, 'none' solo descarga.
const PRES_FORMATS = {
  pptx: { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', view: 'office' },
  ppt: { type: 'application/vnd.ms-powerpoint', view: 'office' },
  pptm: { type: 'application/vnd.ms-powerpoint.presentation.macroenabled.12', view: 'office' },
  ppsx: { type: 'application/vnd.openxmlformats-officedocument.presentationml.slideshow', view: 'office' },
  pps: { type: 'application/vnd.ms-powerpoint', view: 'office' },
  ppsm: { type: 'application/vnd.ms-powerpoint.slideshow.macroenabled.12', view: 'office' },
  potx: { type: 'application/vnd.openxmlformats-officedocument.presentationml.template', view: 'office' },
  pot: { type: 'application/vnd.ms-powerpoint', view: 'office' },
  odp: { type: 'application/vnd.oasis.opendocument.presentation', view: 'office' },
  pdf: { type: 'application/pdf', view: 'pdf' },
  key: { type: 'application/x-iwork-keynote-sffkey', view: 'none' },
  // Vídeos: se ven con el reproductor del navegador. MP4 (H.264) es el que funciona en todos.
  mp4: { type: 'video/mp4', view: 'video' },
  m4v: { type: 'video/x-m4v', view: 'video' },
  mov: { type: 'video/quicktime', view: 'video' },
  webm: { type: 'video/webm', view: 'video' }
};
const presExt = name => { const m = /\.([a-z0-9]+)$/i.exec(String(name || '')); return m && PRES_FORMATS[m[1].toLowerCase()] ? m[1].toLowerCase() : null; };

// ---------- Almacenamiento (Vercel Blob, plan Hobby) ----------
// Hobby incluye 1 GB de almacenamiento y 2.000 operaciones avanzadas (subidas) al mes. Si se superan, Vercel corta el
// acceso a Blob durante 30 días (también a las presentaciones), así que el panel se para antes, con margen.
// Se pueden cambiar con STORAGE_LIMIT_MB y UPLOADS_MONTH_LIMIT si se contrata más.
const STORAGE_LIMIT = Math.max(1, parseInt(process.env.STORAGE_LIMIT_MB, 10) || 900) * 1024 * 1024;
const UPLOADS_LIMIT = Math.max(1, parseInt(process.env.UPLOADS_MONTH_LIMIT, 10) || 1900);
const FILE_MAX = 100 * 1024 * 1024; // por archivo (subida directa desde el navegador, sin partes)
const monthKey = () => 'blobups:' + dayOf(Date.now()).slice(0, 7);

// Espacio ocupado: suma de los archivos distintos de presentaciones y del Drive (un archivo compartido por varias entradas cuenta una vez).
async function storageUsage() {
  const [pres, files, ups, cat] = await redis([['SMEMBERS', 'presall'], ['SMEMBERS', 'drv:files'], ['GET', monthKey()], ['HVALS', 'catalog']]);
  const keys = (pres || []).map(t => 'pres:' + t).concat((files || []).map(i => 'drvd:' + i));
  const raw = keys.length ? await redis(keys.map(k => ['GET', k])) : [];
  const seen = new Map();
  raw.filter(Boolean).forEach(v => { const r = JSON.parse(v); if (r.pathname && !seen.has(r.pathname)) seen.set(r.pathname, Math.max(0, +r.size || 0)); });
  // Fotos de producto subidas desde el panel (las del catálogo original van con la web, en assets/catalogo).
  (cat || []).forEach(v => { try { const p = JSON.parse(v); if (p.img && p.img.pathname && !seen.has(p.img.pathname)) seen.set(p.img.pathname, Math.max(0, +p.img.size || 0)); } catch (e) {} });
  let used = 0; seen.forEach(n => { used += n; });
  return { used, limit: STORAGE_LIMIT, free: Math.max(0, STORAGE_LIMIT - used), files: seen.size, uploads: parseInt(ups || '0', 10) || 0, uploadsLimit: UPLOADS_LIMIT, fileMax: FILE_MAX };
}
// Cuenta una subida en el mes (caduca sola a los 40 días).
const countUpload = () => redis([['INCR', monthKey()], ['EXPIRE', monthKey(), 60 * 60 * 24 * 40]]);

module.exports = {
  STORAGE_LIMIT, UPLOADS_LIMIT, FILE_MAX, storageUsage, countUpload,
  PRES_FORMATS, presExt, readSession, roleOf, cleanRole,
  redis, dayOf, hourOf, daysBack, authed, BOT, parseUA, sha, aggregate, readDay, merge, json, DAY_TTL,
  COOKIE, normEmail, folderOf, adminEmails, setSessionCookie, clearSessionCookie, getUser, isAdminUser,
  publicUser, hashPassword, verifyPassword, parseBody, MODULES, MODULE_KEYS, cleanModules, hasModule,
  EMAIL_OK, escHtml, unsubUrl, unsubOk, buildMail, sendBatch
};
