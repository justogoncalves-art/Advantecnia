const crypto = require('crypto');
const { redis, authed, json, parseBody, hasModule, EMAIL_OK, escHtml } = require('./_lib');

// Registro de desarrollos de la empresa (proyectos, apps y herramientas internas).
// Redis: 'devs' (set de ids) y 'dev:<id>' (JSON del desarrollo).
const STATUS = ['idea', 'desarrollo', 'pruebas', 'produccion', 'pausado'];
const AREAS = ['web', 'producto', 'interno', 'cliente'];
const MAX_ITEMS = 500;

const safeId = t => String(t || '').replace(/[^A-Za-z0-9_-]/g, '');
const txt = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const longTxt = (v, max) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim().slice(0, max);
// Solo enlaces http(s); cualquier otra cosa se descarta para no pintar javascript: en el panel.
function link(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : 'https://' + s);
    return (u.protocol === 'https:' || u.protocol === 'http:') ? u.toString().slice(0, 500) : '';
  } catch (e) { return ''; }
}

// Normaliza los campos editables. Devuelve { error } si falta algo obligatorio.
function fields(b) {
  const f = {
    name: txt(b.name, 100),
    summary: longTxt(b.summary, 1200),
    status: STATUS.includes(b.status) ? b.status : 'idea',
    area: AREAS.includes(b.area) ? b.area : 'interno',
    owner: txt(b.owner, 80),
    next: txt(b.next, 240),
    url: link(b.url),
    repo: link(b.repo)
  };
  if (!f.name) return { error: 'Escribe el nombre del desarrollo.' };
  if (String(b.url || '').trim() && !f.url) return { error: 'El enlace no es válido. Usa una dirección que empiece por https://' };
  if (String(b.repo || '').trim() && !f.repo) return { error: 'El enlace del repositorio no es válido.' };
  return f;
}

// ----- Mensajes de cada desarrollo -----
// Cualquiera con la parte habilitada deja un mensaje (petición, fallo, idea) en un desarrollo. Quien lo atiende lo marca
// como No iniciado, En proceso o Finalizado y puede dejar un comentario. A quien dejó el mensaje le llega un correo
// (Resend) y, en el panel, el mensaje queda marcado como novedad hasta que lo abre.
// Redis: 'devmsg:<id del desarrollo>' (hash id del mensaje → JSON).
const MSG_STATUS = { pendiente: 'No iniciado', proceso: 'En proceso', hecho: 'Finalizado' };
const MAX_MSGS = 300;
const NOTIFY_FROM = process.env.NOTIFY_FROM || 'Panel Advantecnia <avisos@advantecnia.com>';
const SITE = (process.env.PUBLIC_URL || 'https://advantecnia.com').replace(/\/$/, '');

// kind 'msg': un mensaje del desarrollo; kind 'dev': el propio desarrollo (solicitud) para quien lo creó.
async function notifyAuthor(dev, m, entry, kind) {
  const W = kind === 'dev' ? { sub: 'Tu solicitud', obj: 'tu solicitud', label: 'Tu solicitud' } : { sub: 'Tu mensaje', obj: 'tu mensaje', label: 'Tu mensaje' };
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('Falta la variable RESEND_API_KEY (clave de Resend).');
  if (!m.email || !EMAIL_OK(m.email)) throw new Error('Quien dejó el mensaje no tiene email.');
  const st = MSG_STATUS[m.status];
  const link = SITE + '/dashboard?tab=devs&dev=' + encodeURIComponent(dev.id);
  const subject = (dev.name + ' · ' + W.sub + ': ' + st).replace(/[\r\n]+/g, ' ').slice(0, 200);
  const head = entry.status ? entry.by + ' ha marcado ' + W.obj + ' como «' + st + '»' : entry.by + ' ha comentado ' + W.obj;
  const html = '<div style="font-family:Arial,sans-serif;color:#16374D;max-width:600px">' +
    '<p style="margin:0 0 4px;font-size:13px;color:#55636E">Desarrollo: ' + escHtml(dev.name) + '</p>' +
    '<h1 style="margin:0 0 16px;font-size:19px">' + escHtml(head) + '</h1>' +
    '<p style="margin:0 0 6px;font-size:13px;color:#55636E">' + W.label + '</p>' +
    '<p style="margin:0 0 16px;padding:12px 14px;background:#F2F5F7;border-radius:8px;font-size:14px;line-height:1.5;white-space:pre-line">' + escHtml(m.text) + '</p>' +
    '<p style="margin:0 0 6px;font-size:14px"><strong>Estado:</strong> ' + escHtml(st) + '</p>' +
    (entry.text ? '<p style="margin:12px 0 6px;font-size:13px;color:#55636E">Comentario de ' + escHtml(entry.by) + '</p><p style="margin:0 0 16px;padding:12px 14px;border-left:3px solid #0E8C99;font-size:14px;line-height:1.5;white-space:pre-line">' + escHtml(entry.text) + '</p>' : '') +
    '<p style="margin:20px 0 0"><a href="' + escHtml(link) + '" style="display:inline-block;padding:10px 18px;border-radius:999px;background:#0E8C99;color:#fff;text-decoration:none;font-weight:bold">Ver en el panel</a></p></div>';
  const text = head + '\n\nDesarrollo: ' + dev.name + '\n' + W.label + ': ' + m.text + '\nEstado: ' + st + (entry.text ? '\nComentario: ' + entry.text : '') + '\n\nVer en el panel: ' + link;
  const body = { from: NOTIFY_FROM, to: [m.email], subject, html, text };
  if (entry.email && EMAIL_OK(entry.email)) body.reply_to = entry.email;
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error('Resend ' + r.status + ': ' + (j.message || j.name || 'error')); }
}

async function getDev(id) {
  const [v] = id ? await redis([['GET', 'dev:' + id]]) : [null];
  return v ? JSON.parse(v) : null;
}

async function messages(req, res, who, by) {
  const q = req.query || {};
  const me = String(who.email || '').toLowerCase();
  const b = req.method === 'DELETE' ? {} : (parseBody(req) || {});
  const devId = safeId(b.dev || q.dev);
  const dev = await getDev(devId);
  if (!dev) return json(res, 404, { error: 'Desarrollo no encontrado.' });
  const key = 'devmsg:' + devId;

  // Nuevo mensaje
  if (req.method === 'POST' && q.action === 'msg') {
    const text = longTxt(b.text, 2000);
    if (!text) return json(res, 400, { error: 'Escribe el mensaje.' });
    const [n] = await redis([['HLEN', key]]);
    if (n >= MAX_MSGS) return json(res, 400, { error: 'Este desarrollo ya tiene ' + MAX_MSGS + ' mensajes. Borra los finalizados que no hagan falta.' });
    const now = new Date().toISOString();
    const m = { id: crypto.randomBytes(9).toString('base64url'), text, status: 'pendiente', by, email: me, created: now, updated: now, updatedBy: by, comments: [], unseen: false };
    await redis([['HSET', key, m.id, JSON.stringify(m)]]);
    return json(res, 201, { item: m });
  }

  // Quien dejó los mensajes los abre: dejan de ser novedad.
  if (req.method === 'POST' && q.action === 'seen') {
    const [vals] = await redis([['HVALS', key]]);
    const mine = (vals || []).map(v => JSON.parse(v)).filter(m => m.unseen && m.email && m.email === me);
    if (mine.length) await redis([['HSET', key].concat(...mine.map(m => { m.unseen = false; return [m.id, JSON.stringify(m)]; }))]);
    if (dev.unseen && me && String(dev.creator || '').toLowerCase() === me) { dev.unseen = false; await redis([['SET', 'dev:' + devId, JSON.stringify(dev)]]); }
    return json(res, 200, { ok: true, seen: mine.length });
  }

  // Estado del propio desarrollo (No iniciado, En proceso, Finalizado) con comentario; avisa a quien lo creó.
  if (req.method === 'PATCH' && q.action === 'progress') {
    const status = MSG_STATUS[b.status] ? b.status : null;
    const comment = longTxt(b.comment, 2000);
    const cur = dev.progress || 'pendiente';
    const changed = status && status !== cur;
    if (!changed && !comment) return json(res, 400, { error: 'Cambia el estado o escribe un comentario.' });
    const now = new Date().toISOString();
    const entry = { at: now, by, email: me };
    if (changed) { entry.status = status; dev.progress = status; }
    if (comment) entry.text = comment;
    dev.plog = (dev.plog || []).concat(entry).slice(-100);
    dev.updated = now; dev.updatedBy = by;
    const author = String(dev.creator || '').toLowerCase();
    let notified = null;
    if (author && author !== me) {
      dev.unseen = true;
      const m = { text: dev.summary || dev.name, email: author, status: dev.progress || 'pendiente' };
      try { await notifyAuthor(dev, m, entry, 'dev'); entry.notified = true; notified = true; }
      catch (e) { entry.notifyErr = String(e.message || e).slice(0, 200); notified = false; }
    } else if (!author) entry.notifyErr = 'Este desarrollo no tiene un email de quien lo creó.';
    await redis([['SET', 'dev:' + devId, JSON.stringify(dev)]]);
    return json(res, 200, { item: dev, notified, notifyErr: entry.notifyErr || '' });
  }

  const mid = safeId(b.id || q.id);
  const [v] = mid ? await redis([['HGET', key, mid]]) : [null];
  if (!v) return json(res, 404, { error: 'Ese mensaje ya no existe.' });
  const m = JSON.parse(v);

  // Cambiar el estado y/o comentar
  if (req.method === 'PATCH' && q.action === 'msg') {
    const status = MSG_STATUS[b.status] ? b.status : null;
    const comment = longTxt(b.comment, 2000);
    const changed = status && status !== m.status;
    if (!changed && !comment) return json(res, 400, { error: 'Cambia el estado o escribe un comentario.' });
    const now = new Date().toISOString();
    const entry = { at: now, by, email: me };
    if (changed) { entry.status = status; m.status = status; }
    if (comment) entry.text = comment;
    m.comments = (m.comments || []).concat(entry).slice(-100);
    m.updated = now; m.updatedBy = by;
    let notified = null;
    if (m.email && m.email !== me) {
      m.unseen = true;
      try { await notifyAuthor(dev, m, entry, 'msg'); entry.notified = true; notified = true; }
      catch (e) { entry.notifyErr = String(e.message || e).slice(0, 200); notified = false; }
    }
    await redis([['HSET', key, m.id, JSON.stringify(m)]]);
    return json(res, 200, { item: m, notified, notifyErr: entry.notifyErr || '' });
  }

  // Borrar: quien lo dejó o un administrador
  if (req.method === 'DELETE' && q.action === 'msg') {
    if (who.role !== 'admin' && (!me || me !== m.email)) return json(res, 403, { error: 'Solo quien dejó el mensaje o un administrador puede borrarlo.' });
    await redis([['HDEL', key, m.id]]);
    return json(res, 200, { ok: true });
  }
  return json(res, 405, { error: 'Método no permitido' });
}

// GET    /api/desarrollos           → todos los desarrollos con sus mensajes (los ve cualquiera con la parte habilitada)
// POST   /api/desarrollos?action=msg {dev, text}                    → nuevo mensaje
// PATCH  /api/desarrollos?action=msg {dev, id, status?, comment?}   → estado (pendiente|proceso|hecho) y/o comentario; avisa a quien lo dejó
// PATCH  /api/desarrollos?action=progress {dev, status?, comment?} → estado del propio desarrollo; avisa a quien lo creó
// POST   /api/desarrollos?action=seen {dev}                         → quien dejó los mensajes los marca como vistos
// DELETE /api/desarrollos?action=msg&dev=…&id=…                     → borrar mensaje (quien lo dejó o un administrador)
// POST   /api/desarrollos {…}       → crear
// PATCH  /api/desarrollos {id, …}   → editar
// DELETE /api/desarrollos?id=…      → borrar (quien lo creó o un administrador)
module.exports = async (req, res) => {
  const who = await authed(req);
  if (!who || who === 'cron') return json(res, 401, { error: 'No autorizado' });
  if (!hasModule(who, 'desarrollos')) return json(res, 403, { error: 'Tu cuenta no tiene habilitados los desarrollos.' });
  const by = who.name || who.email || 'Administración';

  try {
    const action = req.query && req.query.action;
    if (action === 'msg' || action === 'seen' || action === 'progress') return await messages(req, res, who, by);

    if (req.method === 'GET') {
      const [ids] = await redis([['SMEMBERS', 'devs']]);
      if (!ids || !ids.length) return json(res, 200, { items: [] });
      const raw = await redis(ids.map(id => ['GET', 'dev:' + id]).concat(ids.map(id => ['HVALS', 'devmsg:' + id])));
      const items = raw.slice(0, ids.length).map((s, i) => {
        if (!s) return null;
        const d = JSON.parse(s);
        d.msgs = (raw[ids.length + i] || []).map(v => JSON.parse(v)).sort((a, b) => (a.created < b.created ? 1 : -1));
        return d;
      }).filter(Boolean)
        .sort((a, b) => (a.updated < b.updated ? 1 : -1));
      return json(res, 200, { items });
    }

    if (req.method === 'POST') {
      const f = fields(parseBody(req));
      if (f.error) return json(res, 400, { error: f.error });
      const [n] = await redis([['SCARD', 'devs']]);
      if (n >= MAX_ITEMS) return json(res, 400, { error: 'Se ha llegado al máximo de ' + MAX_ITEMS + ' desarrollos.' });
      const now = new Date().toISOString();
      const rec = Object.assign({ id: crypto.randomBytes(9).toString('base64url') }, f, {
        created: now, createdBy: by, creator: who.email || null, updated: now, updatedBy: by
      });
      await redis([['SET', 'dev:' + rec.id, JSON.stringify(rec)], ['SADD', 'devs', rec.id]]);
      return json(res, 201, { item: rec });
    }

    if (req.method === 'PATCH') {
      const b = parseBody(req);
      const id = safeId(b.id);
      const [v] = id ? await redis([['GET', 'dev:' + id]]) : [null];
      if (!v) return json(res, 404, { error: 'Desarrollo no encontrado.' });
      const old = JSON.parse(v);
      // Los campos que no llegan conservan su valor actual.
      delete old.msgs;
      const f = fields(Object.assign({}, old, b));
      if (f.error) return json(res, 400, { error: f.error });
      const rec = Object.assign(old, f, { updated: new Date().toISOString(), updatedBy: by });
      await redis([['SET', 'dev:' + id, JSON.stringify(rec)]]);
      return json(res, 200, { item: rec });
    }

    if (req.method === 'DELETE') {
      const id = safeId(req.query && req.query.id);
      const [v] = id ? await redis([['GET', 'dev:' + id]]) : [null];
      if (!v) return json(res, 404, { error: 'Desarrollo no encontrado.' });
      const rec = JSON.parse(v);
      if (who.role !== 'admin' && (!who.email || who.email !== rec.creator)) return json(res, 403, { error: 'Solo quien lo creó o un administrador puede borrarlo.' });
      await redis([['DEL', 'dev:' + id], ['DEL', 'devmsg:' + id], ['SREM', 'devs', id]]);
      return json(res, 200, { ok: true });
    }

    return json(res, 405, { error: 'Método no permitido' });
  } catch (e) {
    return json(res, 500, { error: e.message });
  }
};
