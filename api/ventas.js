const crypto = require('crypto');
const { Readable } = require('stream');
const { del, get } = require('@vercel/blob');
const { redis, authed, json, parseBody, hasModule, countUpload, normEmail } = require('./_lib');
const leads = require('./_leads');

// Ventas: catálogo de productos, clientes y presupuestos (parte "presupuestos" del panel).
// Una sola función para no pasar de 12 en Vercel Hobby; cada operación va por ?action=.
//
// Redis:
//   catalog            hash código → producto (JSON)   · catmeta: última importación
//   clients            hash id → cliente (JSON): tipo (mayorista, distribuidor, integrador, instalador, final), descuentos
//                      (discOwn, discThird, famDisc por familia) y condiciones (payment, payDays, credit, freeShip, validity)
//   vtcfg              descuentos por defecto de cada tipo y familias tercerizadas (JSON)
//   quotes             hash id → presupuesto (JSON)    · quotetok: hash token → id · quoteseq:<año>: numeración
//
// GET    ?action=catalog | clients | quotes | quote&id=
// GET    ?action=img&code=          (público) foto de producto subida desde el panel
// POST   ?action=import {items:[…]}                 (administración) productos desde el Excel de Presto
// POST   ?action=product {code,…}                   (administración) crear o editar un producto
// POST   ?action=prodimg {code,url,pathname,size}   (administración) foto de producto
// POST   ?action=stock {items:[{code,stock}]}       (administración) existencias
// POST   ?action=client {…}  · PATCH ?action=client {id,…}
// POST   ?action=quote {…}   · PATCH ?action=quote {id,…}
// POST   ?action=vtcfg {types, thirdFams}          (administración) descuentos por tipo de cliente y familias tercerizadas
// DELETE ?action=product&code= · client&id= · quote&id=
//
// Distribuidores (cuenta con role 'distribuidor' enlazada a su ficha con `client`): ven el catálogo sin stock, solo sus
// clientes finales (owner = su email) y solo sus presupuestos. Sus presupuestos llevan su descuento (tier) y los
// precios del catálogo. Cada presupuesto con tier tiene también `net`: totales con el descuento del profesional.//
// Leads (parte "leads" del panel, en api/_leads.js): POST ?action=lead (público, formularios y QR),
// ?action=leads | leadcfg | leadtest (panel).
const HOST_RE = /\.blob\.vercel-storage\.com$/;
const STATUS = ['borrador', 'enviado', 'aceptado', 'rechazado'];
const newId = () => crypto.randomBytes(9).toString('base64url');
const txt = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const long = (v, max) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim().slice(0, max);
const num = (v, min, max, dec) => { const n = Number(String(v == null ? '' : v).replace(',', '.')); if (!isFinite(n)) return min; const r = Math.min(max, Math.max(min, n)); return dec == null ? r : Math.round(r * 10 ** dec) / 10 ** dec; };
const code = v => String(v || '').trim().toUpperCase().replace(/[^A-Z0-9._\-/]/g, '').slice(0, 40);
const round2 = n => Math.round(n * 100) / 100;

// Tipos de cliente y descuentos por defecto (%, producto propio = fabricación y software; tercerizado = importado e integrado).
const CTYPES = ['mayorista', 'distribuidor', 'integrador', 'instalador', 'final'];
const DEF_TYPES = { mayorista: { own: 45, third: 45 }, distribuidor: { own: 40, third: 40 }, integrador: { own: 30, third: 30 }, instalador: { own: 20, third: 20 }, final: { own: 0, third: 0 } };
// Sin lista guardada, son tercerizadas las familias de otras marcas.
const THIRD_RE = /otras marcas|terceros|third[ -]party|other brands/i;
const pct = v => (v === '' || v == null ? null : num(v, 0, 100, 2));

async function getCfg() {
  const [v] = await redis([['GET', 'vtcfg']]);
  const c = v ? JSON.parse(v) : {};
  const types = {};
  CTYPES.forEach(k => { const d = (c.types || {})[k] || {}; types[k] = { own: d.own == null ? DEF_TYPES[k].own : d.own, third: d.third == null ? DEF_TYPES[k].third : d.third }; });
  return { types, thirdFams: Array.isArray(c.thirdFams) ? c.thirdFams : null };
}
const isThird = (fam, cfg) => (cfg.thirdFams ? cfg.thirdFams.includes(fam || '') : THIRD_RE.test(fam || ''));
// Descuento efectivo de una ficha: el suyo o, si está vacío, el de su tipo.
function tierOf(c, cfg) {
  if (!c) return null;
  const type = CTYPES.includes(c.type) ? c.type : 'final';
  const d = cfg.types[type];
  const t = { id: c.id || null, name: c.name || '', type, own: c.discOwn == null ? d.own : c.discOwn, third: c.discThird == null ? d.third : c.discThird };
  // Condiciones económicas de la ficha (el límite de crédito no viaja: solo lo ve la administración).
  if (c.famDisc && Object.keys(c.famDisc).length) t.fam = c.famDisc;
  ['payment', 'payDays', 'freeShip', 'validity'].forEach(k => { if (c[k] != null && c[k] !== '') t[k] = c[k]; });
  return t;
}
// Descuento profesional de una línea: el de su familia si la ficha lo tiene; si no, propio o tercerizado.
const discOf = (l, t) => (t.fam && t.fam[l.fam || ''] != null ? t.fam[l.fam || ''] : l.third ? t.third : t.own);
const noCredit = c => { const x = Object.assign({}, c); delete x.credit; return x; };
const optNum = (v, max, dec) => (v === '' || v == null ? null : num(v, 0, max, dec));

const hvals = async key => ((await redis([['HVALS', key]]))[0] || []).map(v => JSON.parse(v));

function cleanProduct(b, prev) {
  const p = Object.assign({}, prev || {});
  p.code = code(b.code || p.code);
  if ('name' in b || !prev) p.name = txt(b.name, 200);
  if ('desc' in b || !prev) p.desc = long(b.desc, 4000);
  if ('nameEn' in b) p.nameEn = txt(b.nameEn, 200);
  if ('descEn' in b) p.descEn = long(b.descEn, 4000);
  if ('unit' in b || !prev) p.unit = txt(b.unit || 'ud', 12) || 'ud';
  if ('price' in b || !prev) p.price = num(b.price, 0, 1e7, 2);
  if ('fam' in b || !prev) p.fam = txt(b.fam, 120);
  if ('sub' in b || !prev) p.sub = txt(b.sub, 120);
  if ('stock' in b) p.stock = b.stock === '' || b.stock == null ? null : Math.round(num(b.stock, -1e6, 1e9));
  if (p.stock === undefined) p.stock = null;
  return p;
}

// pro: quien guarda puede fijar tipo y descuentos (administración).
function cleanClient(b, prev, pro) {
  const c = Object.assign({}, prev || {});
  if (pro) {
    if ('type' in b || !prev) c.type = CTYPES.includes(b.type) ? b.type : 'final';
    if ('discOwn' in b) c.discOwn = pct(b.discOwn);
    if ('discThird' in b) c.discThird = pct(b.discThird);
    // Condiciones económicas
    if ('payment' in b) c.payment = txt(b.payment, 120);
    if ('payDays' in b) c.payDays = optNum(b.payDays, 365, 0);
    if ('credit' in b) c.credit = optNum(b.credit, 1e8, 2);
    if ('freeShip' in b) c.freeShip = optNum(b.freeShip, 1e8, 2);
    if ('validity' in b) c.validity = optNum(b.validity, 365, 0);
    if ('famDisc' in b) {
      const f = {};
      Object.entries(b.famDisc && typeof b.famDisc === 'object' ? b.famDisc : {}).slice(0, 200).forEach(([k, v]) => { const n = pct(v); const fam = txt(k, 120); if (fam && n != null) f[fam] = n; });
      c.famDisc = f;
    }
  }
  if (!c.type) c.type = 'final';
  if (c.discOwn === undefined) c.discOwn = null;
  if (c.discThird === undefined) c.discThird = null;
  ['name', 'contact', 'phone', 'nif', 'address', 'city', 'zip', 'country'].forEach(k => { if (k in b || !prev) c[k] = txt(b[k], k === 'address' ? 200 : 120); });
  if ('email' in b || !prev) c.email = normEmail(b.email).slice(0, 160);
  if ('notes' in b || !prev) c.notes = long(b.notes, 2000);
  return c;
}

// Líneas y totales se recalculan siempre en el servidor.
// ctx: { cfg, dist (lo guarda un distribuidor: precios de catálogo y solo productos del catálogo), tier (descuento profesional o null) }
function cleanQuote(b, prev, catalog, ctx) {
  ctx = ctx || { cfg: { types: DEF_TYPES, thirdFams: null } };
  const q = Object.assign({}, prev || {});
  if ('title' in b || !prev) q.title = txt(b.title, 160);
  if ('notes' in b || !prev) q.notes = long(b.notes, 3000);
  if ('payment' in b || !prev) q.payment = txt(b.payment, 200);
  if ('delivery' in b || !prev) q.delivery = txt(b.delivery, 200);
  if ('validity' in b || !prev) q.validity = Math.round(num(b.validity == null ? 30 : b.validity, 1, 365));
  if ('vat' in b || !prev) q.vat = num(b.vat == null ? 21 : b.vat, 0, 30, 2);
  if ('lang' in b || !prev) q.lang = b.lang === 'en' ? 'en' : 'es';
  if ('status' in b) q.status = STATUS.includes(b.status) ? b.status : (q.status || 'borrador');
  if (!q.status) q.status = 'borrador';
  if ('seller' in b || !prev) {
    const s = b.seller || {};
    q.seller = { name: txt(s.name, 120), email: normEmail(s.email).slice(0, 160), phone: txt(s.phone, 40) };
  }
  if ('client' in b) {
    const id = b.client && b.client.id ? txt(b.client.id, 40) : '';
    q.client = cleanClient(b.client || {}, null, false);
    ['type', 'discOwn', 'discThird', 'payment', 'payDays', 'credit', 'freeShip', 'validity', 'famDisc'].forEach(k => delete q.client[k]);
    if (id) q.client.id = id;
  }
  if (ctx.tier !== undefined) q.tier = ctx.tier;
  if ('lines' in b || !prev) {
    const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 300).filter(l => !ctx.dist || catalog.has(code(l.code))).map(l => {
      const p = catalog.get(code(l.code)) || {};
      if (ctx.dist) l = Object.assign({}, l, { price: p.price });
      return {
        code: code(l.code), name: txt(l.name || p.name, 200), desc: long(l.desc == null ? p.desc : l.desc, 4000),
        unit: txt(l.unit || p.unit || 'ud', 12), qty: num(l.qty, 0, 1e6, 2), price: num(l.price == null ? p.price : l.price, 0, 1e7, 2),
        disc: num(l.disc, 0, 100, 2), fam: txt(l.fam || p.fam, 120), sub: txt(l.sub || p.sub, 120), img: txt(l.img, 300),
        third: isThird(p.fam || l.fam, ctx.cfg)
      };
    }).filter(l => l.code || l.name);
    q.lines = lines;
  }
  const gross = q.lines.reduce((s, l) => s + l.qty * l.price, 0);
  const net = q.lines.reduce((s, l) => s + l.qty * l.price * (1 - l.disc / 100), 0);
  const base = round2(net);
  q.totals = { gross: round2(gross), disc: round2(gross - net), base, vat: round2(base * q.vat / 100), total: round2(base + base * q.vat / 100) };
  // Precio neto del profesional: PVP menos su descuento (propio o tercerizado), sin los descuentos de línea al cliente final.
  if (q.tier) {
    const t = q.tier;
    const nb = round2(q.lines.reduce((s, l) => s + l.qty * l.price * (1 - discOf(l, t) / 100), 0));
    q.net = { gross: round2(gross), disc: round2(gross - nb), base: nb, vat: round2(nb * q.vat / 100), total: round2(nb + nb * q.vat / 100) };
  } else delete q.net;
  return q;
}

module.exports = async (req, res) => {
  const q = req.query || {};
  const action = String(q.action || '');

  try {
    // Leads: entrada pública de formularios y gestión desde el panel.
    if (req.method === 'POST' && action === 'lead') return await leads.intake(req, res);
    if (leads.LEAD_ACTIONS.includes(action)) return await leads.panel(req, res, action);

    // Foto de producto: pública (sale en el enlace del presupuesto y en el PDF).
    if (req.method === 'GET' && action === 'img') {
      const [v] = await redis([['HGET', 'catalog', code(q.code)]]);
      const p = v ? JSON.parse(v) : null;
      if (!p || !p.img || !p.img.pathname) { res.statusCode = 404; return res.end(); }
      const r = await get(p.img.pathname, { access: 'private' });
      if (!r || r.statusCode !== 200 || !r.stream) { res.statusCode = 404; return res.end(); }
      res.statusCode = 200;
      res.setHeader('Content-Type', p.img.type || 'image/webp');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return Readable.fromWeb(r.stream).pipe(res);
    }

    const who = await authed(req);
    if (!who || who === 'cron') return json(res, 401, { error: 'No autorizado' });
    if (!hasModule(who, 'presupuestos')) return json(res, 403, { error: 'Tu cuenta no tiene habilitados los presupuestos.' });
    const isAdmin = who.role === 'admin';
    const dist = who.role === 'distribuidor';
    const by = who.name || who.email || 'Administración';
    // Ficha del distribuidor: sin ella no puede trabajar.
    let mine = null;
    if (dist) {
      const [v] = who.client ? await redis([['HGET', 'clients', who.client]]) : [null];
      mine = v ? JSON.parse(v) : null;
      if (!mine) return json(res, 403, { error: 'Tu cuenta de distribuidor todavía no tiene ficha de cliente. Pide a Advantecnia que la enlace.' });
    }
    const ownQuote = x => x.owner === who.email;
    const cfg = await getCfg();
    const adminOnly = () => json(res, 403, { error: 'Solo un administrador puede cambiar el catálogo.' });

    // ----- Lectura -----
    if (req.method === 'GET' && action === 'catalog') {
      const [vals, meta] = await redis([['HVALS', 'catalog'], ['GET', 'catmeta']]);
      const products = (vals || []).map(v => JSON.parse(v)).sort((a, b) => a.code.localeCompare(b.code))
        .map(p => { p.third = isThird(p.fam, cfg); if (dist) delete p.stock; return p; });
      const out = { products, meta: meta ? JSON.parse(meta) : null, canEdit: isAdmin };
      if (dist) out.tier = tierOf(mine, cfg);
      else out.cfg = Object.assign({}, cfg, { thirdAuto: !cfg.thirdFams });
      return json(res, 200, out);
    }
    if (req.method === 'POST' && action === 'vtcfg') {
      if (!isAdmin) return json(res, 403, { error: 'Solo un administrador puede cambiar los descuentos.' });
      const b = parseBody(req);
      const types = {};
      CTYPES.forEach(k => { const d = (b.types || {})[k] || {}; types[k] = { own: num(d.own == null ? cfg.types[k].own : d.own, 0, 100, 2), third: num(d.third == null ? cfg.types[k].third : d.third, 0, 100, 2) }; });
      const thirdFams = Array.isArray(b.thirdFams) ? b.thirdFams.map(f => txt(f, 120)).filter((f, i, a) => f && a.indexOf(f) === i).slice(0, 500) : cfg.thirdFams;
      const next = { types, thirdFams, updated: new Date().toISOString(), by };
      await redis([['SET', 'vtcfg', JSON.stringify(next)]]);
      return json(res, 200, { cfg: Object.assign({}, next, { thirdAuto: !thirdFams }) });
    }
    if (req.method === 'GET' && action === 'clients') {
      const items = (await hvals('clients')).filter(c => !dist || c.owner === who.email).sort((a, b) => a.name.localeCompare(b.name, 'es'))
        .map(c => (dist ? c : Object.assign(c, { tier: tierOf(c, cfg) })));
      return json(res, 200, dist ? { items, me: Object.assign(noCredit(mine), { tier: tierOf(mine, cfg) }) } : { items });
    }
    if (req.method === 'GET' && action === 'quotes') {
      const [vals, views, last] = await redis([['HVALS', 'quotes'], ['HGETALL', 'quoteviews'], ['HGETALL', 'quotelast']]);
      const pairs = arr => { const m = {}; (arr || []).forEach((v, i, a) => { if (i % 2 === 0) m[v] = a[i + 1]; }); return m; };
      const V = pairs(views), Ls = pairs(last);
      const items = (vals || []).map(v => JSON.parse(v)).filter(x => !dist || ownQuote(x)).sort((a, b) => (a.created < b.created ? 1 : -1))
        .map(x => Object.assign(x, { canEdit: isAdmin || x.owner === who.email, views: parseInt(V[x.id] || '0', 10) || 0, lastView: Ls[x.id] || null }));
      return json(res, 200, { items });
    }
    if (req.method === 'GET' && action === 'quote') {
      const [v] = await redis([['HGET', 'quotes', String(q.id || '')]]);
      if (!v) return json(res, 404, { error: 'Presupuesto no encontrado.' });
      const x = JSON.parse(v);
      if (dist && !ownQuote(x)) return json(res, 404, { error: 'Presupuesto no encontrado.' });
      return json(res, 200, { item: Object.assign(x, { canEdit: isAdmin || x.owner === who.email }) });
    }

    // ----- Catálogo (administración) -----
    if (req.method === 'POST' && action === 'import') {
      if (!isAdmin) return adminOnly();
      const b = parseBody(req);
      const items = (Array.isArray(b.items) ? b.items : []).slice(0, 400);
      if (!items.length) return json(res, 400, { error: 'No hay productos que importar.' });
      const codes = items.map(i => code(i.code)).filter(Boolean);
      const prev = codes.length ? (await redis([['HMGET', 'catalog', ...codes]]))[0] : [];
      const byCode = new Map(codes.map((c, i) => [c, prev[i] ? JSON.parse(prev[i]) : null]));
      let added = 0, updated = 0;
      const cmd = ['HSET', 'catalog'];
      items.forEach(i => {
        const c = code(i.code); if (!c) return;
        const old = byCode.get(c);
        // El Excel manda en nombre, descripción, unidad, precio y familia; se conservan stock y foto.
        const p = cleanProduct(Object.assign({}, i, { code: c }), old);
        p.updated = new Date().toISOString(); p.updatedBy = by;
        old ? updated++ : added++;
        cmd.push(c, JSON.stringify(p));
      });
      const cmds = [cmd];
      if (b.last) cmds.push(['SET', 'catmeta', JSON.stringify({ at: new Date().toISOString(), by, source: txt(b.source, 200), count: parseInt(b.total, 10) || 0 })]);
      await redis(cmds);
      return json(res, 200, { added, updated });
    }
    if (req.method === 'POST' && action === 'product') {
      if (!isAdmin) return adminOnly();
      const b = parseBody(req);
      const c = code(b.code);
      if (!c) return json(res, 400, { error: 'Escribe el código del producto.' });
      const [v] = await redis([['HGET', 'catalog', c]]);
      const p = cleanProduct(Object.assign({}, b, { code: c }), v ? JSON.parse(v) : null);
      if (!p.name) return json(res, 400, { error: 'Escribe el nombre del producto.' });
      p.updated = new Date().toISOString(); p.updatedBy = by;
      await redis([['HSET', 'catalog', c, JSON.stringify(p)]]);
      return json(res, 200, { item: p });
    }
    if (req.method === 'POST' && action === 'prodimg') {
      if (!isAdmin) return adminOnly();
      const b = parseBody(req);
      const c = code(b.code);
      const [v] = await redis([['HGET', 'catalog', c]]);
      if (!v) return json(res, 404, { error: 'Producto no encontrado.' });
      let url = null;
      try { url = new URL(String(b.url || '')); } catch (e) {}
      const pathname = String(b.pathname || '');
      if (!url || url.protocol !== 'https:' || !HOST_RE.test(url.hostname) || url.pathname !== '/' + pathname || !pathname.startsWith('catalogo/' + who.folder + '/')) {
        return json(res, 400, { error: 'Enlace de imagen no válido.' });
      }
      const p = JSON.parse(v);
      const old = p.img;
      p.img = { url: url.toString(), pathname, size: Math.max(0, parseInt(b.size, 10) || 0), type: txt(b.type, 40) || 'image/webp', at: new Date().toISOString() };
      p.updated = p.img.at; p.updatedBy = by;
      await redis([['HSET', 'catalog', c, JSON.stringify(p)]]);
      await countUpload();
      if (old && old.url) { try { await del(old.url); } catch (e) {} }
      return json(res, 200, { item: p });
    }
    if (req.method === 'POST' && action === 'stock') {
      if (!isAdmin) return adminOnly();
      const items = (parseBody(req).items || []).slice(0, 2000);
      const codes = items.map(i => code(i.code)).filter(Boolean);
      if (!codes.length) return json(res, 400, { error: 'No hay existencias que actualizar.' });
      const prev = (await redis([['HMGET', 'catalog', ...codes]]))[0];
      const cmd = ['HSET', 'catalog']; let n = 0; const missing = [];
      codes.forEach((c, i) => {
        if (!prev[i]) { missing.push(c); return; }
        const p = JSON.parse(prev[i]); p.stock = Math.round(num(items[i].stock, -1e6, 1e9)); p.updated = new Date().toISOString(); p.updatedBy = by;
        cmd.push(c, JSON.stringify(p)); n++;
      });
      if (n) await redis([cmd]);
      return json(res, 200, { updated: n, missing });
    }
    if (req.method === 'DELETE' && action === 'product') {
      if (!isAdmin) return adminOnly();
      const c = code(q.code);
      const [v] = await redis([['HGET', 'catalog', c]]);
      if (!v) return json(res, 404, { error: 'Producto no encontrado.' });
      const p = JSON.parse(v);
      if (p.img && p.img.url) { try { await del(p.img.url); } catch (e) {} }
      await redis([['HDEL', 'catalog', c]]);
      return json(res, 200, { ok: true });
    }

    // ----- Clientes -----
    if ((req.method === 'POST' || req.method === 'PATCH') && action === 'client') {
      const b = parseBody(req);
      let prev = null;
      if (req.method === 'PATCH') {
        const [v] = await redis([['HGET', 'clients', String(b.id || '')]]);
        if (!v) return json(res, 404, { error: 'Cliente no encontrado.' });
        prev = JSON.parse(v);
        if (dist && prev.owner !== who.email) return json(res, 404, { error: 'Cliente no encontrado.' });
      }
      // Tipo y descuentos los fija la administración; los clientes de un distribuidor son siempre clientes finales suyos.
      const c = cleanClient(b, prev, isAdmin);
      if (!c.name) return json(res, 400, { error: 'Escribe el nombre del cliente o de la empresa.' });
      if (!prev) {
        const dup = (await hvals('clients')).filter(x => (dist ? x.owner === who.email : !x.owner))
          .find(x => x.name.toLowerCase() === c.name.toLowerCase() || (c.email && x.email === c.email));
        if (dup) return json(res, 409, { error: 'Ya existe un cliente con ese nombre o email: ' + dup.name + '.', item: dup });
        c.id = newId(); c.created = new Date().toISOString(); c.by = by;
        if (dist) Object.assign(c, { owner: who.email, ownerName: mine.name, type: 'final', discOwn: null, discThird: null });
      }
      c.updated = new Date().toISOString();
      await redis([['HSET', 'clients', c.id, JSON.stringify(c)]]);
      return json(res, prev ? 200 : 201, { item: dist ? c : Object.assign({}, c, { tier: tierOf(c, cfg) }) });
    }
    if (req.method === 'DELETE' && action === 'client') {
      const id = String(q.id || '');
      if (!isAdmin) {
        const [v] = dist ? await redis([['HGET', 'clients', id]]) : [null];
        if (!v || JSON.parse(v).owner !== who.email) return json(res, 403, { error: 'Solo un administrador puede borrar clientes.' });
      }
      if (isAdmin) {
        const users = ((await redis([['SMEMBERS', 'users']]))[0] || []);
        const raw = users.length ? await redis(users.map(e => ['GET', 'user:' + e])) : [];
        const linked = raw.filter(Boolean).map(u => JSON.parse(u)).find(u => u.role === 'distribuidor' && u.client === id);
        if (linked) return json(res, 409, { error: 'Es la ficha de la cuenta de distribuidor ' + linked.email + '. Cambia o borra antes esa cuenta en Usuarios.' });
      }
      await redis([['HDEL', 'clients', id]]);
      return json(res, 200, { ok: true });
    }

    // ----- Presupuestos -----
    if ((req.method === 'POST' || req.method === 'PATCH') && action === 'quote') {
      const b = parseBody(req);
      const vals = await hvals('catalog');
      const catalog = new Map(vals.map(p => [p.code, p]));
      let prev = null;
      if (req.method === 'PATCH') {
        const [v] = await redis([['HGET', 'quotes', String(b.id || '')]]);
        if (!v) return json(res, 404, { error: 'Presupuesto no encontrado.' });
        prev = JSON.parse(v);
        if (!isAdmin && prev.owner !== who.email) return json(res, 403, { error: 'Solo quien lo creó o un administrador puede cambiarlo.' });
      }
      // Descuento profesional: el del distribuidor que lo hace; en los del equipo, el de la ficha elegida (tierId) o ninguno.
      let tier;
      if (dist) tier = tierOf(mine, cfg);
      else if (prev && prev.byDist) tier = prev.tier || null; // un presupuesto de distribuidor conserva su descuento
      else if ('tierId' in b) {
        const [tv] = b.tierId ? await redis([['HGET', 'clients', txt(b.tierId, 40)]]) : [null];
        tier = tv ? tierOf(JSON.parse(tv), cfg) : null;
      }
      const x = cleanQuote(b, prev, catalog, { cfg, dist, tier });
      if (!x.client || !x.client.name) return json(res, 400, { error: 'Falta el cliente.' });
      if (!x.lines.length) return json(res, 400, { error: 'Añade al menos un producto.' });
      if (x.lines.some(l => !(l.qty > 0))) return json(res, 400, { error: 'Revisa las cantidades: todas tienen que ser mayores que cero.' });
      const now = new Date().toISOString();
      const cmds = [];
      if (!prev) {
        const year = now.slice(0, 4);
        const [seq] = await redis([['INCR', 'quoteseq:' + year]]);
        Object.assign(x, { id: newId(), token: crypto.randomBytes(18).toString('base64url'), number: 'P-' + year + '-' + String(seq).padStart(4, '0'), created: now, owner: who.email || null, ownerName: by, views: 0 });
        if (dist) Object.assign(x, { byDist: true, distName: mine.name });
        cmds.push(['HSET', 'quotetok', x.token, x.id]);
      }
      x.updated = now; x.updatedBy = by;
      cmds.unshift(['HSET', 'quotes', x.id, JSON.stringify(x)]);
      await redis(cmds);
      return json(res, prev ? 200 : 201, { item: Object.assign(x, { canEdit: true }) });
    }
    if (req.method === 'DELETE' && action === 'quote') {
      const [v] = await redis([['HGET', 'quotes', String(q.id || '')]]);
      if (!v) return json(res, 404, { error: 'Presupuesto no encontrado.' });
      const x = JSON.parse(v);
      if (!isAdmin && x.owner !== who.email) return json(res, 403, { error: 'Solo quien lo creó o un administrador puede borrarlo.' });
      await redis([['HDEL', 'quotes', x.id], ['HDEL', 'quotetok', x.token]]);
      return json(res, 200, { ok: true });
    }

    return json(res, 400, { error: 'Acción no válida.' });
  } catch (e) {
    return json(res, 500, { error: e.message });
  }
};
