const { Readable } = require('stream');
const { issueSignedToken, presignUrl, get } = require('@vercel/blob');
const { redis, dayOf, BOT, parseUA, sha, readSession, getUser, roleOf, PRES_FORMATS, presExt } = require('./_lib');

// Enlace público de una presentación. vercel.json lo reescribe aquí:
//   GET  /p/<token>          → página con el visor        (/api/view?token=…)
//   GET  /p/<token>/archivo  → el archivo (enlace firmado) (/api/view?token=…&f=1)
//   POST /api/view?token=…&ev=open → la página avisa de que se ha abierto (seguimiento)
// El almacén de Vercel Blob es privado: el archivo solo se entrega mientras el enlace no ha caducado.

const SIGNED_MS = 2 * 60 * 60 * 1000; // validez de cada enlace firmado al archivo
const OPEN_LOG = 100;
const REPEAT_S = 30 * 60;             // la misma persona recargando en 30 min cuenta una vez
// Escáneres de correo y previsualizadores que abren enlaces sin que nadie los mire.
const SCANNER = /safelinks|proofpoint|mimecast|barracuda|bingpreview|skypeuripreview|teams|outlook|microsoftpreview|google-?read-?aloud|googleimageproxy|yahoo.*slurp|slackbot|discordbot|telegrambot|linkedinbot|twitterbot|embedly|quora link preview|vkshare|w3c_validator/i;

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Solo los links únicos caducan; las presentaciones de empresa y de proveedores no.
const isExpired = p => (!p.kind || p.kind === 'link') && !!p.expires && dayOf(Date.now()) > p.expires;
const fmtDay = s => { const [y, m, d] = s.split('-'); return d + '/' + m + '/' + y; };
// Alguien del equipo con sesión en el panel (sus visitas no cuentan). Un proveedor o distribuidor con sesión cuenta como visitante.
async function teamViewer(req) {
  let email = null;
  try { email = readSession(req); } catch (e) { return false; }
  if (!email) return false;
  try { const u = await getUser(email); return !!u && ['admin', 'user'].includes(roleOf(u)); } catch (e) { return false; }
}

function page(res, code, title, body) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.end('<!doctype html><html lang="es"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<meta name="robots" content="noindex,nofollow"><title>' + esc(title) + ' · Advantecnia</title>' +
    '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
    '<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;600;700;800&display=swap" rel="stylesheet">' +
    '<style>' +
    'html,body{margin:0;height:100%;font-family:Manrope,system-ui,-apple-system,"Segoe UI",sans-serif;color:#16374D;background:#F4F7F8}' +
    'body{display:flex;flex-direction:column}' +
    '.bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:12px clamp(16px,3vw,32px);background:#FFFFFF;border-bottom:1px solid #E3E9EA}' +
    '.who{display:flex;align-items:center;gap:14px;min-width:0}.who img{width:132px;height:auto}' +
    '.sep{width:1px;height:28px;background:#CBD9DE}' +
    'h1{margin:0;font-size:17px;font-weight:800;letter-spacing:-.01em;overflow-wrap:anywhere}' +
    '.btn{display:inline-flex;align-items:center;height:36px;padding:0 16px;border-radius:999px;background:#0E8C99;color:#FFFFFF;font-weight:700;font-size:14px;text-decoration:none}' +
    '.btn:hover{background:#0B6F79}' +
    '.team{padding:8px clamp(16px,3vw,32px);background:#FFF6E5;border-bottom:1px solid #F1D9A6;font-size:13px;color:#6B4A0E}' +
    '.frame{flex:1;width:100%;border:0;min-height:0;background:#FFFFFF}' +
    '.vid{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;background:#0B1319;padding:16px}' +
    '.vid video{max-width:100%;max-height:100%;width:100%;height:100%;object-fit:contain;background:#000;border-radius:8px}' +
    '.card{max-width:520px;margin:16vh auto;padding:28px;background:#FFFFFF;border:1px solid #E3E9EA;border-radius:16px;display:grid;gap:14px}' +
    '.card img{width:150px;height:auto}.card h1{font-size:20px}.card p{margin:0;font-size:15px;line-height:1.6;color:#55636E}' +
    '@media (max-width:560px){.sep{display:none}.who{flex-wrap:wrap}}' +
    '</style></head><body>' + body + '</body></html>');
}

const card = (title, text, extra) => '<div class="card"><img src="/assets/adv-logo-color.svg" alt="Advantecnia"><h1>' + esc(title) + '</h1><p>' + text + '</p>' + (extra || '') + '</div>';

async function getRec(token) {
  if (!token) return null;
  const [v] = await redis([['GET', 'pres:' + token]]);
  return v ? JSON.parse(v) : null;
}

// Enlace temporal firmado al archivo privado.
async function signedUrl(p) {
  const validUntil = Date.now() + SIGNED_MS;
  const tok = await issueSignedToken({ pathname: p.pathname, operations: ['get'], validUntil });
  const { presignedUrl } = await presignUrl(tok, { operation: 'get', pathname: p.pathname, access: 'private', validUntil });
  return presignedUrl;
}

async function serveFile(req, res, p) {
  try {
    const url = await signedUrl(p);
    res.statusCode = 302;
    res.setHeader('Location', url);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return res.end();
  } catch (e) {
    // Si no se puede firmar, se entrega el archivo a través de la función.
    const r = await get(p.pathname, { access: 'private' });
    if (!r || r.statusCode !== 200 || !r.stream) { res.statusCode = 404; return res.end(); }
    const f = PRES_FORMATS[p.ext || presExt(p.name)] || {};
    res.statusCode = 200;
    res.setHeader('Content-Type', f.type || 'application/octet-stream');
    res.setHeader('Content-Disposition', (f.view === 'none' ? 'attachment' : 'inline') + "; filename*=UTF-8''" + encodeURIComponent(p.name || 'presentacion'));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    Readable.fromWeb(r.stream).pipe(res);
  }
}

// Registra una apertura real: ni robots, ni escáneres de correo, ni el equipo con sesión iniciada.
async function recordOpen(req, res, token) {
  res.setHeader('Cache-Control', 'no-store');
  const done = code => { res.statusCode = code; res.end(); };
  const ua = String(req.headers['user-agent'] || '');
  if (!ua || BOT.test(ua) || SCANNER.test(ua) || await teamViewer(req)) return done(204);
  const p = await getRec(token);
  if (!p || isExpired(p)) return done(204);
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const who = sha((process.env.ANALYTICS_SALT || '') + '|' + token + '|' + ip + '|' + ua).slice(0, 24);
  const [fresh] = await redis([['SET', 'presseen:' + token + ':' + who, '1', 'NX', 'EX', REPEAT_S]]);
  if (!fresh) return done(204);
  const u = parseUA(ua);
  let city = String(req.headers['x-vercel-ip-city'] || '');
  try { city = decodeURIComponent(city); } catch (e) {}
  const ev = { at: new Date().toISOString(), cc: String(req.headers['x-vercel-ip-country'] || ''), city: city.slice(0, 80), dev: u.d, br: u.b, os: u.o };
  await redis([
    ['INCR', 'presopens:' + token],
    ['LPUSH', 'presopen:' + token, JSON.stringify(ev)],
    ['LTRIM', 'presopen:' + token, 0, OPEN_LOG - 1]
  ]);
  return done(204);
}

// ---------- Presupuestos: /q/<token> (reescrito a /api/view?quote=<token>) ----------
const money = n => { const [i, d] = Math.abs(Number(n) || 0).toFixed(2).split('.'); return (n < 0 ? '-' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + d + ' €'; };
const qty = n => { const v = Number(n) || 0; return Number.isInteger(v) ? String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.') : v.toFixed(2).replace('.', ','); };

async function getQuote(token) {
  if (!token) return null;
  const [id] = await redis([['HGET', 'quotetok', token]]);
  if (!id) return null;
  const [v] = await redis([['HGET', 'quotes', id]]);
  return v ? JSON.parse(v) : null;
}

// Solo lo que ve el cliente (sin datos internos).
const publicQuote = x => ({
  number: x.number, title: x.title, lang: x.lang, created: x.created, validity: x.validity, vat: x.vat, client: Object.assign({}, x.client, { id: undefined }), seller: x.seller,
  payment: x.payment, delivery: x.delivery, notes: x.notes, totals: x.totals,
  lines: (x.lines || []).map(l => ({ code: l.code, name: l.name, desc: l.desc, unit: l.unit, qty: l.qty, price: l.price, disc: l.disc, fam: l.fam, sub: l.sub, img: l.img }))
});

async function quoteOpen(req, res, token) {
  res.setHeader('Cache-Control', 'no-store');
  const done = code => { res.statusCode = code; res.end(); };
  const ua = String(req.headers['user-agent'] || '');
  if (!ua || BOT.test(ua) || SCANNER.test(ua) || await teamViewer(req)) return done(204);
  const x = await getQuote(token);
  if (!x) return done(204);
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const who = sha((process.env.ANALYTICS_SALT || '') + '|q|' + token + '|' + ip + '|' + ua).slice(0, 24);
  const [fresh] = await redis([['SET', 'quoteseen:' + token + ':' + who, '1', 'NX', 'EX', REPEAT_S]]);
  if (fresh) await redis([['HINCRBY', 'quoteviews', x.id, 1], ['HSET', 'quotelast', x.id, new Date().toISOString()]]);
  return done(204);
}

async function quotePage(req, res, token) {
  const x = await getQuote(token);
  if (!x) return page(res, 404, 'Presupuesto no encontrado', card('Presupuesto no encontrado', 'Este enlace no existe o el presupuesto se ha retirado. Pide uno nuevo a quien te lo envió.'));
  const en = x.lang === 'en';
  const T = en
    ? { q: 'Quotation', for: 'Prepared for', date: 'Date', valid: 'Valid until', seller: 'Your contact', pdf: 'Download PDF', making: 'Preparing PDF…', items: 'Products', base: 'Taxable base', vat: 'VAT', total: 'Total', disc: 'Discounts', sum: 'Products subtotal', cond: 'Terms', pay: 'Payment terms', del: 'Delivery time', notes: 'Notes', more: 'Details', qtyL: 'Qty', write: 'Reply by email', wa: 'WhatsApp' }
    : { q: 'Presupuesto', for: 'Preparado para', date: 'Fecha', valid: 'Válido hasta', seller: 'Tu contacto', pdf: 'Descargar PDF', making: 'Preparando el PDF…', items: 'Productos', base: 'Base imponible', vat: 'IVA', total: 'Total', disc: 'Descuentos', sum: 'Suma de productos', cond: 'Condiciones', pay: 'Forma de pago', del: 'Plazo de entrega', notes: 'Observaciones', more: 'Ver detalle', qtyL: 'Cant.', write: 'Responder por email', wa: 'WhatsApp' };
  const dfmt = d => new Date(d).toLocaleDateString(en ? 'en-GB' : 'es-ES', { day: '2-digit', month: 'long', year: 'numeric' });
  const valid = new Date(new Date(x.created).getTime() + (x.validity || 30) * 864e5);
  const c = x.client || {}, sl = x.seller || {}, t = x.totals || {};
  const rows = (x.lines || []).map(l => {
    const net = l.qty * l.price * (1 - (l.disc || 0) / 100);
    return '<li class="ln"><div class="im">' + (l.img ? '<img src="' + esc(l.img) + '" alt="" loading="lazy">' : '') + '</div>' +
      '<div class="tx"><span class="cd">' + esc(l.code) + '</span><strong>' + esc(l.name) + '</strong>' +
      (l.desc ? '<details><summary>' + T.more + '</summary><p>' + esc(l.desc).replace(/\n+/g, '<br>') + '</p></details>' : '') + '</div>' +
      '<div class="nm"><span>' + qty(l.qty) + ' ' + esc(l.unit || 'ud') + ' × ' + money(l.price) + (l.disc ? ' · −' + qty(l.disc) + ' %' : '') + '</span><strong>' + money(net) + '</strong></div></li>';
  }).join('');
  const waNum = String(sl.phone || '').replace(/[^\d+]/g, '').replace(/^\+/, '');
  const contact = (sl.email ? '<a class="ghost" href="mailto:' + esc(sl.email) + '?subject=' + encodeURIComponent(T.q + ' ' + x.number) + '">' + T.write + '</a>' : '') +
    (waNum.length >= 9 ? '<a class="ghost" href="https://wa.me/' + esc(waNum.length === 9 ? '34' + waNum : waNum) + '?text=' + encodeURIComponent(T.q + ' ' + x.number) + '" target="_blank" rel="noopener">' + T.wa + '</a>' : '');
  const cond = [[T.pay, x.payment], [T.del, x.delivery], [T.notes, x.notes]].filter(r => r[1]).map(r => '<dt>' + r[0] + '</dt><dd>' + esc(r[1]).replace(/\n+/g, '<br>') + '</dd>').join('');
  const data = JSON.stringify(publicQuote(x)).replace(/</g, '\\u003c');
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  const team = await teamViewer(req);
  res.end('<!doctype html><html lang="' + (en ? 'en' : 'es') + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow">' +
    '<title>' + esc(T.q + ' ' + x.number) + ' · Advantecnia</title>' +
    '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;600;700;800&display=swap" rel="stylesheet">' +
    '<style>:root{--ink:#16374D;--muted:#4F5E69;--line:#E0E7EA;--soft:#F2F5F7;--accent:#0A7A86;--lime:#A7B42C}*{box-sizing:border-box}html,body{margin:0;background:var(--soft);color:var(--ink);font-family:Manrope,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}' +
    '.top{height:8px;background:var(--ink);border-bottom:3px solid var(--lime)}.wrap{max-width:920px;margin:0 auto;padding:28px 16px 64px;display:grid;gap:18px}' +
    '.card{background:#fff;border:1px solid var(--line);border-radius:16px;padding:22px}.hd{display:flex;flex-wrap:wrap;justify-content:space-between;gap:16px;align-items:flex-start}' +
    '.hd img{width:170px;height:auto}.kick{margin:0;font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--accent)}h1{margin:4px 0 0;font-size:clamp(26px,4vw,34px);letter-spacing:-.02em}' +
    '.sub{margin:6px 0 0;color:var(--muted);font-size:16px}.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:14px;margin-top:18px}.meta div{display:grid;gap:2px}.meta span{font-size:12px;color:var(--muted)}.meta strong{font-size:15px}' +
    '.total{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;background:var(--ink);color:#fff;border:0}.total span{color:#D5E3EA;font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase}.total strong{font-size:clamp(26px,4vw,34px)}' +
    '.btns{display:flex;flex-wrap:wrap;gap:10px}.btn{display:inline-flex;align-items:center;gap:8px;height:46px;padding:0 22px;border:0;border-radius:999px;background:#A7B42C;color:#16374D;font:inherit;font-weight:800;font-size:15px;cursor:pointer;text-decoration:none}.btn:hover{background:#BAC83A}' +
    '.ghost{display:inline-flex;align-items:center;height:46px;padding:0 18px;border:1px solid rgba(255,255,255,.4);border-radius:999px;color:#fff;font-weight:700;text-decoration:none}.ghost:hover{background:rgba(255,255,255,.1)}' +
    'ul{list-style:none;margin:0;padding:0;display:grid}.ln{display:grid;grid-template-columns:64px minmax(0,1fr) auto;gap:14px;align-items:start;padding:14px 0;border-top:1px solid var(--line)}.ln:first-child{border-top:0}' +
    '.im{width:64px;height:64px;border-radius:10px;background:var(--soft);display:grid;place-items:center;overflow:hidden}.im img{max-width:100%;max-height:100%}.tx{display:grid;gap:3px;min-width:0}.cd{font-size:12px;font-weight:800;color:var(--accent)}.tx strong{font-size:15px}' +
    'details{font-size:13px;color:var(--muted)}summary{cursor:pointer;font-weight:700;color:var(--accent)}details p{margin:6px 0 0;line-height:1.55}.nm{display:grid;gap:2px;text-align:right}.nm span{font-size:12px;color:var(--muted);white-space:nowrap}.nm strong{font-size:15px}' +
    '.sum{display:grid;gap:8px;max-width:360px;margin-left:auto}.sum div{display:flex;justify-content:space-between;gap:12px;font-size:14px;color:var(--muted)}.sum div strong{color:var(--ink)}.sum .grand{padding-top:10px;border-top:2px solid var(--ink);font-size:18px;color:var(--ink);font-weight:800}' +
    'dl{display:grid;grid-template-columns:minmax(0,160px) minmax(0,1fr);gap:8px 16px;margin:0;font-size:14px}dt{font-weight:800}dd{margin:0;color:var(--muted);line-height:1.55}h2{margin:0 0 12px;font-size:17px}' +
    '.team{padding:10px 14px;border-radius:10px;background:#FFF3DC;color:#7A4F00;font-size:13px}.foot{text-align:center;font-size:12px;color:var(--muted);line-height:1.6}' +
    '@media(max-width:620px){.ln{grid-template-columns:52px minmax(0,1fr)}.im{width:52px;height:52px}.nm{grid-column:2;text-align:left}dl{grid-template-columns:1fr}}</style></head><body><div class="top"></div><main class="wrap">' +
    (team ? '<p class="team">Vista del equipo: has iniciado sesión en el panel, así que esta visita no cuenta como apertura.</p>' : '') +
    '<section class="card"><div class="hd"><div><p class="kick">' + T.q + '</p><h1>' + esc(x.number) + '</h1>' + (x.title ? '<p class="sub">' + esc(x.title) + '</p>' : '') + '</div><img src="/assets/adv-logo-color.svg" alt="Advantecnia"></div>' +
    '<div class="meta"><div><span>' + T.for + '</span><strong>' + esc(c.name || '') + '</strong>' + (c.contact ? '<span>' + esc(c.contact) + '</span>' : '') + '</div>' +
    '<div><span>' + T.date + '</span><strong>' + dfmt(x.created) + '</strong></div><div><span>' + T.valid + '</span><strong>' + dfmt(valid) + '</strong></div>' +
    (sl.name ? '<div><span>' + T.seller + '</span><strong>' + esc(sl.name) + '</strong>' + (sl.email ? '<span>' + esc(sl.email) + '</span>' : '') + (sl.phone ? '<span>' + esc(sl.phone) + '</span>' : '') + '</div>' : '') + '</div></section>' +
    '<section class="card total"><div><span>' + T.total + (x.vat > 0 ? ' · ' + T.vat + ' ' + qty(x.vat) + ' %' : '') + '</span><br><strong>' + money(t.total) + '</strong></div>' +
    '<div class="btns"><button class="btn" id="pdf" type="button">' + T.pdf + '</button>' + contact + '</div></section>' +
    '<section class="card"><h2>' + T.items + ' (' + (x.lines || []).length + ')</h2><ul>' + rows + '</ul></section>' +
    '<section class="card"><div class="sum"><div><span>' + T.sum + '</span><strong>' + money(t.gross) + '</strong></div>' + (t.disc > 0 ? '<div><span>' + T.disc + '</span><strong>−' + money(t.disc) + '</strong></div>' : '') +
    '<div><span>' + T.base + '</span><strong>' + money(t.base) + '</strong></div><div><span>' + T.vat + ' ' + qty(x.vat) + ' %</span><strong>' + money(t.vat) + '</strong></div><div class="grand"><span>' + T.total + '</span><span>' + money(t.total) + '</span></div></div></section>' +
    (cond ? '<section class="card"><h2>' + T.cond + '</h2><dl>' + cond + '</dl></section>' : '') +
    '<p class="foot">ACE Business Group International · C/ Colada de Pozuelo, 20 · 28925 Alcorcón, Madrid (España) · CIF A83706721<br><a href="https://advantecnia.com" style="color:inherit">advantecnia.com</a></p>' +
    '</main><script type="application/json" id="q">' + data + '</script>' +
    '<script type="module">const q=JSON.parse(document.getElementById("q").textContent);const b=document.getElementById("pdf");const l=b.textContent;' +
    'b.addEventListener("click",async()=>{b.disabled=true;b.textContent=' + JSON.stringify(T.making) + ';try{const m=await import("/assets/presupuesto-pdf.js");await m.downloadQuotePdf(q,{base:location.origin});}catch(e){alert(e.message)}b.disabled=false;b.textContent=l;});' +
    (team ? '' : 'let s=false,t=null;const go=()=>{if(s)return;s=true;try{navigator.sendBeacon("/api/view?quote=' + token + '&ev=open")}catch(e){}};const arm=()=>{if(document.visibilityState==="visible"&&!t)t=setTimeout(go,1500)};document.addEventListener("visibilitychange",arm);arm();') +
    '</script></body></html>');
}

module.exports = async (req, res) => {
  const q = req.query || {};
  const token = String(q.token || '').replace(/[^A-Za-z0-9_-]/g, '');
  try {
    if (q.quote) {
      const qt = String(q.quote).replace(/[^A-Za-z0-9_-]/g, '');
      if (req.method === 'POST' && q.ev === 'open') return await quoteOpen(req, res, qt);
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; return res.end(); }
      return await quotePage(req, res, qt);
    }
    if (req.method === 'POST' && q.ev === 'open') return await recordOpen(req, res, token);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; return res.end(); }

    const p = await getRec(token);
    if (!p) {
      if (q.f) { res.statusCode = 404; return res.end(); }
      return page(res, 404, 'Presentación no encontrada', card('Presentación no encontrada', 'Este enlace no existe o la presentación se ha eliminado.'));
    }
    if (isExpired(p)) {
      if (q.f) { res.statusCode = 410; return res.end(); }
      return page(res, 410, 'Enlace caducado', card('Este enlace ha caducado', 'La presentación «' + esc(p.title) + '» estaba disponible hasta el ' + fmtDay(p.expires) + '. Si necesitas verla, pide un enlace nuevo a quien te la envió.'));
    }
    if (q.f) return await serveFile(req, res, p);

    const f = PRES_FORMATS[p.ext || presExt(p.name)] || { view: 'none' };
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'advantecnia.com');
    const fileUrl = 'https://' + host + '/p/' + token + '/archivo';
    const team = await teamViewer(req);
    const bar = '<div class="bar"><div class="who"><img src="/assets/adv-logo-color.svg" alt="Advantecnia"><span class="sep"></span><h1>' + esc(p.title) + '</h1></div>' +
      '<a class="btn" href="/p/' + token + '/archivo" target="_blank" rel="noopener">Descargar</a></div>' +
      (team ? '<div class="team">Vista del equipo: has iniciado sesión en el panel, así que esta visita no cuenta como apertura.</div>' : '');
    let main;
    if (f.view === 'office') {
      const viewer = 'https://view.officeapps.live.com/op/embed.aspx?src=' + encodeURIComponent(fileUrl);
      main = '<iframe class="frame" src="' + esc(viewer) + '" title="' + esc(p.title) + '" allowfullscreen></iframe>';
    } else if (f.view === 'video') {
      // El reproductor sigue la redirección a la URL firmada de Blob, que admite peticiones por rangos (avanzar y retroceder).
      main = '<div class="vid"><video controls playsinline preload="metadata" src="/p/' + token + '/archivo" title="' + esc(p.title) + '">' +
        'Tu navegador no puede reproducir este vídeo. <a href="/p/' + token + '/archivo">Descárgalo</a>.</video></div>';
    } else if (f.view === 'pdf') {
      main = '<iframe class="frame" src="/p/' + token + '/archivo" title="' + esc(p.title) + '"></iframe>';
    } else {
      main = card(p.title, 'Esta presentación está en formato ' + esc(String(p.ext || '').toUpperCase()) + ' y no se puede ver en el navegador. Descárgala para abrirla.',
        '<a class="btn" style="justify-self:start" href="/p/' + token + '/archivo">Descargar la presentación</a>');
    }
    // Aviso de apertura cuando la página lleva un momento visible (los escáneres de correo no ejecutan esto).
    const beacon = team ? '' : '<script>(function(){var sent=false,t=null;function send(){if(sent)return;sent=true;try{navigator.sendBeacon("/api/view?token=' + token + '&ev=open")}catch(e){}}' +
      'function arm(){if(document.visibilityState==="visible"&&!t)t=setTimeout(send,1500)}' +
      'document.addEventListener("visibilitychange",arm);arm()})()</script>';
    return page(res, 200, p.title, bar + main + beacon);
  } catch (e) {
    if (q.f) { res.statusCode = 500; return res.end(); }
    return page(res, 500, 'Error', card('No se ha podido abrir la presentación', 'Inténtalo de nuevo en unos minutos.'));
  }
};
