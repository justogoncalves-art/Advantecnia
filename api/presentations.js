const crypto = require('crypto');
const { del } = require('@vercel/blob');
const { redis, authed, json, parseBody, hasModule, dayOf, presExt, getUser, roleOf, countUpload } = require('./_lib');

// Tres tipos de presentación (campo kind):
//   empresa    presentaciones de Advantecnia: las ve todo el equipo con la parte habilitada; no caducan.
//   proveedor  asignadas a uno o varios proveedores (providers: emails); cada proveedor solo ve las suyas.
//   link       enlace único para enviar, con fecha de vencimiento y seguimiento de aperturas (las anteriores son de este tipo).
// Al subir se puede marcar más de un tipo: el archivo se sube una vez y se crea una entrada por tipo.
//
// Redis:
//   pres:<token>          JSON de la entrada
//   presby:<email>        entradas creadas por el usuario · presall: set de todas
//   presprov:<email>      entradas asignadas a un proveedor
//   presblob:<pathname>   entradas que usan ese archivo (se borra el archivo con la última)
//   presopens:<token>     número de aperturas · presopen:<token>: últimas 100 aperturas (JSON)
const HOST_RE = /\.blob\.vercel-storage\.com$/;
const KINDS = ['empresa', 'proveedor', 'link'];
const TITLE_MAX = 120;
const OPEN_LOG = 100;

const safeToken = t => String(t || '').replace(/[^A-Za-z0-9_-]/g, '');
const txt = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const kindOf = p => (KINDS.includes(p.kind) ? p.kind : 'link');
const isExpired = p => kindOf(p) === 'link' && !!p.expires && dayOf(Date.now()) > p.expires;
const canTouch = (who, p) => who.role === 'admin' || (!!who.email && who.email === p.owner);

// Fecha de vencimiento: '' (sin vencimiento) o AAAA-MM-DD válida. Devuelve null si no es válida.
function expiryOf(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(s + 'T12:00:00Z');
  return isNaN(d) || d.toISOString().slice(0, 10) !== s ? null : s;
}

// Proveedores dados de alta en Usuarios: [{ email, name }].
async function providerList() {
  const [emails] = await redis([['SMEMBERS', 'users']]);
  if (!emails || !emails.length) return [];
  const raw = await redis(emails.map(e => ['GET', 'user:' + e]));
  return raw.filter(Boolean).map(v => JSON.parse(v)).filter(u => roleOf(u) === 'proveedor')
    .map(u => ({ email: u.email, name: u.name || u.email })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

// Campos que se pueden escribir al crear o editar. base = entrada existente al editar.
function editable(b, base) {
  const out = {};
  if ('title' in b || !base) out.title = txt(b.title, TITLE_MAX);
  if ('recipient' in b || !base) out.recipient = txt(b.recipient, 120);
  if ('notes' in b || !base) out.notes = String(b.notes == null ? '' : b.notes).replace(/\r\n?/g, '\n').trim().slice(0, 2000);
  if ('expires' in b || !base) {
    const e = expiryOf(b.expires);
    if (e === null) return { error: 'La fecha de vencimiento no es válida.' };
    out.expires = e;
  }
  return out;
}

// Comprueba que los emails sean proveedores dados de alta. Devuelve la lista limpia o { error }.
async function checkProviders(list) {
  const want = Array.from(new Set((Array.isArray(list) ? list : []).map(e => String(e || '').trim().toLowerCase()).filter(Boolean)));
  if (!want.length) return { error: 'Elige al menos un proveedor.' };
  const known = new Set((await providerList()).map(p => p.email));
  const bad = want.filter(e => !known.has(e));
  if (bad.length) return { error: 'No es un proveedor dado de alta: ' + bad.join(', ') };
  return { list: want };
}

// Vista del equipo: todo; vista del proveedor: solo lo necesario para abrirla.
const pub = (p, opens, last) => ({
  token: p.token, kind: kindOf(p), title: p.title, name: p.name, size: p.size, ext: p.ext || presExt(p.name) || '',
  created: p.created, owner: p.owner, ownerName: p.ownerName,
  recipient: p.recipient || '', notes: p.notes || '', providers: p.providers || [],
  expires: kindOf(p) === 'link' ? (p.expires || '') : '', expired: isExpired(p),
  opens: parseInt(opens || '0', 10) || 0, lastOpen: last ? JSON.parse(last) : null
});
const pubProv = p => ({ token: p.token, title: p.title, notes: p.notes || '', name: p.name, size: p.size, ext: p.ext || presExt(p.name) || '', created: p.created });

async function loadRaw(tokens) {
  if (!tokens.length) return [];
  const raw = await redis(tokens.flatMap(t => [['GET', 'pres:' + t], ['GET', 'presopens:' + t], ['LINDEX', 'presopen:' + t, 0]]));
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const v = raw[i * 3];
    if (v) out.push({ rec: JSON.parse(v), opens: raw[i * 3 + 1], last: raw[i * 3 + 2] });
  }
  return out.sort((a, b) => (a.rec.created < b.rec.created ? 1 : -1));
}

async function saveNew(rec) {
  const cmds = [
    ['SET', 'pres:' + rec.token, JSON.stringify(rec)],
    ['LPUSH', 'presby:' + rec.owner, rec.token],
    ['SADD', 'presall', rec.token],
    ['SADD', 'presblob:' + rec.pathname, rec.token]
  ];
  (rec.providers || []).forEach(e => cmds.push(['SADD', 'presprov:' + e, rec.token]));
  await redis(cmds);
  return pub(rec, 0, null);
}

// GET    /api/presentations                       → equipo: empresa y proveedores (todas) + sus links (admin: todos), y la lista de proveedores
//                                                    proveedor: solo las que tiene asignadas
// GET    /api/presentations?token=…&opens=1       → aperturas de una entrada
// POST   /api/presentations {url,pathname,name,size,kinds,title,notes,providers,expires} → registrar una subida
// POST   /api/presentations {from,kinds,…}        → nuevas entradas con el archivo de otra (sin volver a subirlo)
// PATCH  /api/presentations {token,title,notes,expires,recipient,providers} → editar
// DELETE /api/presentations?token=…               → borrar la entrada (y el archivo si ya no lo usa ninguna)
module.exports = async (req, res) => {
  const who = await authed(req);
  if (!who || who === 'cron') return json(res, 401, { error: 'No autorizado' });
  const q = req.query || {};

  try {
    // Proveedor: solo lectura de lo asignado.
    if (who.role === 'proveedor') {
      if (req.method !== 'GET' || q.opens) return json(res, 403, { error: 'Tu cuenta de proveedor solo puede ver las presentaciones asignadas.' });
      const [tokens] = await redis([['SMEMBERS', 'presprov:' + who.email]]);
      const items = (await loadRaw(tokens || []))
        .filter(x => kindOf(x.rec) === 'proveedor' && (x.rec.providers || []).includes(who.email))
        .map(x => pubProv(x.rec));
      return json(res, 200, { items });
    }

    if (!hasModule(who, 'presentaciones')) return json(res, 403, { error: 'Tu cuenta no tiene habilitadas las presentaciones.' });

    if (req.method === 'GET' && q.opens) {
      const token = safeToken(q.token);
      const [v, list] = token ? await redis([['GET', 'pres:' + token], ['LRANGE', 'presopen:' + token, 0, OPEN_LOG - 1]]) : [null, []];
      if (!v) return json(res, 404, { error: 'Entrada no encontrada.' });
      const p = JSON.parse(v);
      if (kindOf(p) === 'link' && !canTouch(who, p)) return json(res, 403, { error: 'No puedes ver este enlace.' });
      return json(res, 200, { items: (list || []).map(s => JSON.parse(s)) });
    }

    if (req.method === 'GET') {
      const [tokens] = await redis([['SMEMBERS', 'presall']]);
      // Empresa y proveedores son del equipo; los links únicos, de quien los creó (el administrador ve todos).
      const items = (await loadRaw(tokens || []))
        .filter(x => kindOf(x.rec) !== 'link' || canTouch(who, x.rec))
        .map(x => pub(x.rec, x.opens, x.last));
      return json(res, 200, { items, providers: await providerList() });
    }

    if (req.method === 'POST') {
      if (!who.email) return json(res, 403, { error: 'Para subir presentaciones necesitas una cuenta de usuario.' });
      const b = parseBody(req);
      const kinds = Array.from(new Set((Array.isArray(b.kinds) ? b.kinds : ['link']).filter(k => KINDS.includes(k))));
      if (!kinds.length) return json(res, 400, { error: 'Marca para qué es: Advantecnia, proveedores o link único.' });
      const f = editable(b, null);
      if (f.error) return json(res, 400, { error: f.error });
      if (kinds.includes('link') && f.expires && f.expires < dayOf(Date.now())) return json(res, 400, { error: 'La fecha de vencimiento ya ha pasado.' });
      let providers = [];
      if (kinds.includes('proveedor')) {
        const c = await checkProviders(b.providers);
        if (c.error) return json(res, 400, { error: c.error });
        providers = c.list;
      }

      // Archivo: el de otra entrada (sin volver a subirlo) o el recién subido.
      let file;
      if (b.from) {
        const [v] = await redis([['GET', 'pres:' + safeToken(b.from)]]);
        if (!v) return json(res, 404, { error: 'Presentación no encontrada.' });
        const src = JSON.parse(v);
        if (kindOf(src) === 'link' && !canTouch(who, src)) return json(res, 403, { error: 'No puedes usar esta presentación.' });
        file = { name: src.name, size: src.size, ext: src.ext || presExt(src.name), url: src.url, pathname: src.pathname, title: src.title };
      } else {
        let url = null;
        try { url = new URL(String(b.url || '')); } catch (e) {}
        const pathname = String(b.pathname || '');
        // El archivo debe estar en la carpeta de este usuario y en el almacén de Vercel Blob.
        if (!url || url.protocol !== 'https:' || !HOST_RE.test(url.hostname) || url.pathname !== '/' + pathname) {
          return json(res, 400, { error: 'Enlace de archivo no válido.' });
        }
        const ext = presExt(pathname);
        if (!pathname.startsWith('presentations/' + who.folder + '/') || !ext) {
          return json(res, 400, { error: 'Formato no admitido. Sube una presentación (PowerPoint, Keynote, OpenDocument o PDF) o un vídeo (MP4, MOV, M4V o WebM).' });
        }
        const name = String(b.name || pathname.split('/').pop()).slice(0, 200);
        file = { name, ext, size: Math.max(0, parseInt(b.size, 10) || 0), url: url.toString(), pathname, title: name.replace(/\.[a-z0-9]+$/i, '').slice(0, TITLE_MAX) };
        await countUpload(); // cada subida nueva es una operación avanzada de Blob (límite mensual del plan)
      }

      const now = new Date().toISOString();
      const items = [];
      for (const kind of kinds) {
        const rec = {
          token: crypto.randomBytes(18).toString('base64url'), kind,
          title: f.title || file.title, notes: f.notes,
          recipient: kind === 'link' ? f.recipient : '', expires: kind === 'link' ? f.expires : '',
          providers: kind === 'proveedor' ? providers : [],
          name: file.name, size: file.size, ext: file.ext, url: file.url, pathname: file.pathname,
          created: now, owner: who.email, ownerName: who.name
        };
        items.push(await saveNew(rec));
      }
      return json(res, 201, { items, item: items[0] });
    }

    if (req.method === 'PATCH') {
      const b = parseBody(req);
      const token = safeToken(b.token);
      const [v] = token ? await redis([['GET', 'pres:' + token]]) : [null];
      if (!v) return json(res, 404, { error: 'Entrada no encontrada.' });
      const rec = JSON.parse(v);
      if (!canTouch(who, rec)) return json(res, 403, { error: 'Solo quien la subió o un administrador puede editarla.' });
      const kind = kindOf(rec);
      const f = editable(b, rec);
      if (f.error) return json(res, 400, { error: f.error });
      if ('title' in f && !f.title) delete f.title;
      if (kind !== 'link') { delete f.expires; delete f.recipient; }
      const cmds = [];
      if (kind === 'proveedor' && 'providers' in b) {
        const c = await checkProviders(b.providers);
        if (c.error) return json(res, 400, { error: c.error });
        const before = rec.providers || [];
        before.filter(e => !c.list.includes(e)).forEach(e => cmds.push(['SREM', 'presprov:' + e, token]));
        c.list.filter(e => !before.includes(e)).forEach(e => cmds.push(['SADD', 'presprov:' + e, token]));
        f.providers = c.list;
      }
      Object.assign(rec, f, { updated: new Date().toISOString() });
      cmds.unshift(['SET', 'pres:' + token, JSON.stringify(rec)]);
      const n = cmds.length;
      const r = await redis(cmds.concat([['GET', 'presopens:' + token], ['LINDEX', 'presopen:' + token, 0]]));
      return json(res, 200, { item: pub(rec, r[n], r[n + 1]) });
    }

    if (req.method === 'DELETE') {
      const token = safeToken(q.token);
      const [v] = token ? await redis([['GET', 'pres:' + token]]) : [null];
      if (!v) return json(res, 404, { error: 'Entrada no encontrada.' });
      const rec = JSON.parse(v);
      if (!canTouch(who, rec)) return json(res, 403, { error: 'Solo quien la subió o un administrador puede borrarla.' });
      const [, left] = await redis([['SREM', 'presblob:' + rec.pathname, token], ['SCARD', 'presblob:' + rec.pathname]]);
      // El archivo se borra solo cuando ninguna otra entrada lo usa.
      if (!left) { try { await del(rec.url); } catch (e) { /* si el archivo ya no existe, seguimos limpiando */ } }
      const cmds = [
        ['DEL', 'pres:' + token], ['DEL', 'presopens:' + token], ['DEL', 'presopen:' + token],
        ['LREM', 'presby:' + rec.owner, 0, token], ['SREM', 'presall', token]
      ];
      (rec.providers || []).forEach(e => cmds.push(['SREM', 'presprov:' + e, token]));
      await redis(cmds);
      return json(res, 200, { ok: true, fileDeleted: !left });
    }

    return json(res, 405, { error: 'Método no permitido' });
  } catch (e) {
    return json(res, 500, { error: e.message });
  }
};
