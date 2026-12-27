const crypto = require('crypto');
const { redis, authed, json, parseBody, hasModule, normEmail, sha, BOT, EMAIL_OK, escHtml } = require('./_lib');

// Leads: base de datos de contactos que entran por los formularios de la web, QR y altas a mano.
// Va dentro de api/ventas.js (?action=lead…) para no pasar de 12 funciones en Vercel Hobby.
//
// Redis:
//   leads        hash id → lead (JSON)
//   leadmail     hash email → id (un lead por email: los envíos repetidos se suman a su historial)
//   leadcfg      JSON { notify: [emails] }  destinatarios del aviso de lead nuevo
//   leadrl:<h>   contador de envíos por IP (10 min)
//
// POST   ?action=lead {source, name, email, phone, company, role, message, lang, page, ref, utm, website}   (público)
// GET    ?action=leads                     lista + configuración
// POST   ?action=leads {…}                 alta a mano      · PATCH ?action=leads {id, status?, owner?, notes?, …}
// DELETE ?action=leads&id=                 (administración)
// GET    ?action=leadcfg · POST ?action=leadcfg {notify:[…]} (administración) · POST ?action=leadtest (prueba del aviso)

const STATUS = ['nuevo', 'contactado', 'cualificado', 'cliente', 'descartado'];
const DEFAULT_NOTIFY = ['hsotos@advantecnia.com'];
const SOURCES = { 'web-asesor': 'Web · Hablar con un asesor', manual: 'Alta manual', feria: 'Feria o evento', mailing: 'Lista de mailing' };
const LEAD_FROM = process.env.LEAD_FROM || 'Leads Advantecnia <leads@advantecnia.com>';
const SITE = (process.env.PUBLIC_URL || 'https://advantecnia.com').replace(/\/$/, '');

const txt = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const long = (v, max) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim().slice(0, max);
const slug = v => String(v || '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const newId = () => crypto.randomBytes(9).toString('base64url');
const sourceLabel = s => SOURCES[s] || s;

async function getCfg() {
  const [v] = await redis([['GET', 'leadcfg']]);
  const c = v ? JSON.parse(v) : {};
  return { notify: Array.isArray(c.notify) ? c.notify : DEFAULT_NOTIFY };
}

// Datos que llegan de un formulario (web, QR…) o del panel.
function cleanFields(b) {
  const utm = {};
  if (b.utm && typeof b.utm === 'object') ['source', 'medium', 'campaign', 'term', 'content'].forEach(k => { if (b.utm[k]) utm[k] = txt(b.utm[k], 80); });
  return {
    name: txt(b.name, 120), email: normEmail(b.email).slice(0, 160), phone: txt(b.phone, 40), company: txt(b.company, 160),
    role: txt(b.role, 80), message: long(b.message, 3000), lang: txt(b.lang, 5).toLowerCase(),
    page: txt(b.page, 300), ref: txt(b.ref, 300), utm
  };
}

// Guarda un envío: si el email ya existe, se suma al historial del mismo lead y se completan los datos vacíos.
async function upsertLead(f, source, extra) {
  const now = new Date().toISOString();
  const entry = Object.assign({ at: now, source, message: f.message, page: f.page, ref: f.ref, utm: f.utm, role: f.role, company: f.company }, extra || {});
  Object.keys(entry).forEach(k => { if (entry[k] === '' || (entry[k] && typeof entry[k] === 'object' && !Object.keys(entry[k]).length)) delete entry[k]; });
  const [idOld] = f.email ? await redis([['HGET', 'leadmail', f.email]]) : [null];
  let lead = null;
  if (idOld) { const [v] = await redis([['HGET', 'leads', idOld]]); lead = v ? JSON.parse(v) : null; }
  const isNew = !lead;
  if (isNew) {
    lead = { id: newId(), created: now, status: 'nuevo', source, sources: [], owner: '', notes: '', entries: [] };
  }
  ['name', 'phone', 'company', 'role', 'lang'].forEach(k => { if (f[k]) lead[k] = f[k]; else if (lead[k] == null) lead[k] = ''; });
  lead.email = f.email || lead.email || '';
  if (extra && extra.cc) lead.cc = extra.cc;
  if (extra && extra.city) lead.city = extra.city;
  if (!lead.sources.includes(source)) lead.sources.push(source);
  lead.entries = [entry].concat(lead.entries || []).slice(0, 50);
  lead.lastAt = now;
  lead.updated = now;
  // Un lead descartado o ya contactado que vuelve a escribir se marca otra vez como nuevo.
  if (!isNew && lead.status !== 'cliente') lead.status = 'nuevo';
  const cmds = [['HSET', 'leads', lead.id, JSON.stringify(lead)]];
  if (lead.email) cmds.push(['HSET', 'leadmail', lead.email, lead.id]);
  await redis(cmds);
  return { lead, isNew, entry };
}

// Alta en bloque desde un mailing (Excel de contactos). Pocas llamadas a Redis aunque sean miles:
// un HMGET de emails, un HMGET de los leads que ya existían y las escrituras en lotes de 100.
// A los que ya estaban no se les cambia el estado ni los datos que tengan: solo se completan los vacíos
// y se anota la entrada en su historial. Los nuevos entran como "nuevo".
async function bulkUpsert(list, source, extra) {
  const now = new Date().toISOString();
  const seen = new Set(), rows = [];
  for (const r of list || []) {
    const f = cleanFields(r || {});
    if (!EMAIL_OK(f.email) || seen.has(f.email)) continue;
    seen.add(f.email);
    rows.push(f);
  }
  if (!rows.length) return { created: 0, updated: 0 };
  const ids = [];
  for (let i = 0; i < rows.length; i += 500) {
    const [r] = await redis([['HMGET', 'leadmail'].concat(rows.slice(i, i + 500).map(f => f.email))]);
    ids.push(...(r || []));
  }
  const known = ids.filter(Boolean), prev = {};
  for (let i = 0; i < known.length; i += 500) {
    const part = known.slice(i, i + 500);
    const [r] = await redis([['HMGET', 'leads'].concat(part)]);
    (r || []).forEach((v, k) => { if (v) prev[part[k]] = JSON.parse(v); });
  }
  const out = [];
  let created = 0, updated = 0;
  rows.forEach((f, i) => {
    const entry = Object.assign({ at: now, source, company: f.company, role: f.role }, extra || {});
    Object.keys(entry).forEach(k => { if (entry[k] === '' || entry[k] == null) delete entry[k]; });
    let lead = ids[i] && prev[ids[i]];
    if (lead) updated++;
    else {
      created++;
      lead = { id: newId(), created: now, status: 'nuevo', source, sources: [], owner: '', notes: '', entries: [], lastAt: now };
    }
    ['name', 'phone', 'company', 'role'].forEach(k => { if (!lead[k]) lead[k] = f[k] || ''; });
    lead.email = f.email;
    lead.sources = lead.sources || [];
    if (!lead.sources.includes(source)) lead.sources.push(source);
    lead.entries = [entry].concat(lead.entries || []).slice(0, 50);
    lead.updated = now;
    out.push(lead);
  });
  for (let i = 0; i < out.length; i += 100) {
    const part = out.slice(i, i + 100);
    await redis([
      ['HSET', 'leads'].concat(...part.map(l => [l.id, JSON.stringify(l)])),
      ['HSET', 'leadmail'].concat(...part.map(l => [l.email, l.id]))
    ]);
  }
  return { created, updated };
}

// Aviso por correo (Resend) a los destinatarios configurados. Responder al correo escribe al lead.
async function notify(lead, entry, isNew, to) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('Falta la variable RESEND_API_KEY (clave de Resend).');
  const list = (to || []).filter(e => EMAIL_OK(e));
  if (!list.length) throw new Error('No hay destinatarios para el aviso.');
  const rows = [
    ['Nombre', lead.name], ['Email', lead.email], ['Teléfono', lead.phone], ['Organización', entry.company || lead.company],
    ['Rol', entry.role || lead.role], ['Origen', sourceLabel(entry.source)], ['Mensaje', entry.message],
    ['Ubicación', [lead.city, lead.cc].filter(Boolean).join(', ')], ['Página', entry.page], ['Llega desde', entry.ref],
    ['Campaña', entry.utm ? Object.entries(entry.utm).map(([k, v]) => k + ': ' + v).join(' · ') : ''],
    ['Idioma', (lead.lang || '').toUpperCase()]
  ].filter(r => r[1]);
  const who = lead.name || lead.email || 'sin nombre';
  const subject = (isNew ? 'Nuevo lead: ' : 'Lead de nuevo: ') + who + (lead.company ? ' · ' + lead.company : '');
  const panel = SITE + '/dashboard?tab=leads';
  const html = '<div style="font-family:Arial,sans-serif;color:#16374D;max-width:600px">' +
    '<p style="margin:0 0 4px;font-size:13px;color:#55636E">' + escHtml(isNew ? 'Ha entrado un lead nuevo' : 'Un lead que ya teníamos ha vuelto a escribir') + '</p>' +
    '<h1 style="margin:0 0 16px;font-size:20px">' + escHtml(who) + '</h1>' +
    '<table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:14px">' +
    rows.map(([k, v]) => '<tr><td style="padding:8px 12px 8px 0;border-top:1px solid #E3E9EA;color:#55636E;white-space:nowrap;vertical-align:top">' + escHtml(k) + '</td><td style="padding:8px 0;border-top:1px solid #E3E9EA;white-space:pre-line">' + escHtml(v) + '</td></tr>').join('') +
    '</table>' +
    '<p style="margin:20px 0 0"><a href="' + escHtml(panel) + '" style="display:inline-block;padding:10px 18px;border-radius:999px;background:#0E8C99;color:#fff;text-decoration:none;font-weight:bold">Ver en Leads</a></p>' +
    '<p style="margin:16px 0 0;font-size:12px;color:#55636E">Si respondes a este correo, le escribes directamente a ' + escHtml(lead.email || 'el lead') + '.</p></div>';
  const text = (isNew ? 'Lead nuevo' : 'Lead de nuevo') + ': ' + who + '\n\n' + rows.map(([k, v]) => k + ': ' + v).join('\n') + '\n\nVer en Leads: ' + panel;
  const body = { from: LEAD_FROM, to: list, subject: subject.replace(/[\r\n]+/g, ' ').slice(0, 200), html, text };
  if (lead.email && EMAIL_OK(lead.email)) body.reply_to = lead.email;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error('Resend ' + r.status + ': ' + (j.message || j.name || 'error')); }
}

// ----- Entrada pública: formularios de la web y, más adelante, QR -----
async function intake(req, res) {
  const origin = req.headers.origin;
  const allowed = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  if (origin) {
    let oh = '';
    try { oh = new URL(origin).hostname; } catch (e) {}
    const host = String(req.headers.host || '').split(':')[0];
    const same = h => h === host || h.replace(/^www\./, '') === host.replace(/^www\./, '');
    if (!same(oh) && !allowed.some(a => origin === a || oh === a)) return json(res, 403, { error: 'Origen no permitido' });
  }
  const ua = String(req.headers['user-agent'] || '');
  const b = parseBody(req) || {};
  // Trampa para robots: campo oculto "website". Se responde bien para no darles pistas.
  if (!ua || BOT.test(ua) || b.website) return json(res, 200, { ok: true });
  const f = cleanFields(b);
  if (!f.name || !EMAIL_OK(f.email)) return json(res, 400, { error: 'Faltan el nombre o un email válido.' });
  if (b.consent !== true) return json(res, 400, { error: 'Falta aceptar la política de privacidad.' });

  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  const rl = 'leadrl:' + sha('lead|' + ip).slice(0, 16);
  const [n] = await redis([['INCR', rl], ['EXPIRE', rl, 600]]);
  if (n > 8) return json(res, 429, { error: 'Demasiados envíos seguidos. Inténtalo en unos minutos.' });

  let city = '';
  try { city = decodeURIComponent(String(req.headers['x-vercel-ip-city'] || '').slice(0, 80)); } catch (e) {}
  const source = slug(b.source) || 'web';
  const { lead, isNew, entry } = await upsertLead(f, source, { consent: true, cc: String(req.headers['x-vercel-ip-country'] || '').slice(0, 4), city });

  // El aviso no debe impedir guardar el lead: si falla, queda anotado en el propio lead.
  try {
    const cfg = await getCfg();
    await notify(lead, entry, isNew, cfg.notify);
    entry.notified = true;
  } catch (e) {
    entry.notifyErr = String(e.message || e).slice(0, 200);
  }
  lead.entries[0] = entry;
  await redis([['HSET', 'leads', lead.id, JSON.stringify(lead)]]);
  return json(res, 200, { ok: true });
}

function cleanEdit(b, prev) {
  const l = Object.assign({}, prev);
  ['name', 'phone', 'company', 'role', 'owner'].forEach(k => { if (k in b) l[k] = txt(b[k], k === 'company' ? 160 : 120); });
  if ('notes' in b) l.notes = long(b.notes, 4000);
  if ('status' in b && STATUS.includes(b.status)) l.status = b.status;
  if ('email' in b) l.email = normEmail(b.email).slice(0, 160);
  l.updated = new Date().toISOString();
  return l;
}

// ----- Panel -----
async function panel(req, res, action) {
  const who = await authed(req);
  if (!who || who === 'cron') return json(res, 401, { error: 'No autorizado' });
  if (!hasModule(who, 'leads')) return json(res, 403, { error: 'Tu cuenta no tiene habilitados los leads.' });
  const isAdmin = who.role === 'admin';
  const q = req.query || {};

  if (req.method === 'GET' && action === 'leads') {
    const [vals, cfg] = await Promise.all([redis([['HVALS', 'leads']]), getCfg()]);
    const items = (vals[0] || []).map(v => JSON.parse(v)).sort((a, b) => String(b.lastAt || b.created).localeCompare(String(a.lastAt || a.created)));
    return json(res, 200, { items, notify: cfg.notify, statuses: STATUS, sources: SOURCES, admin: isAdmin });
  }

  if (req.method === 'POST' && action === 'leads') {
    const b = parseBody(req) || {};
    const f = cleanFields(b);
    if (!f.name && !f.email) return json(res, 400, { error: 'Pon al menos el nombre o el email.' });
    if (f.email && !EMAIL_OK(f.email)) return json(res, 400, { error: 'El email no es válido.' });
    const source = slug(b.source) || 'manual';
    const { lead } = await upsertLead(f, source, { by: who.name || who.email || 'Administración' });
    const l = cleanEdit({ owner: b.owner, notes: b.notes, status: b.status || 'nuevo' }, lead);
    await redis([['HSET', 'leads', l.id, JSON.stringify(l)]]);
    return json(res, 200, { item: l });
  }

  if (req.method === 'PATCH' && action === 'leads') {
    const b = parseBody(req) || {};
    const [v] = await redis([['HGET', 'leads', String(b.id || '')]]);
    if (!v) return json(res, 404, { error: 'Ese lead ya no existe.' });
    const prev = JSON.parse(v);
    const l = cleanEdit(b, prev);
    if (l.email && !EMAIL_OK(l.email)) return json(res, 400, { error: 'El email no es válido.' });
    if (l.email !== prev.email) {
      const [other] = l.email ? await redis([['HGET', 'leadmail', l.email]]) : [null];
      if (other && other !== l.id) return json(res, 409, { error: 'Ya hay otro lead con ese email.' });
    }
    const cmds = [['HSET', 'leads', l.id, JSON.stringify(l)]];
    if (prev.email && prev.email !== l.email) cmds.push(['HDEL', 'leadmail', prev.email]);
    if (l.email) cmds.push(['HSET', 'leadmail', l.email, l.id]);
    await redis(cmds);
    return json(res, 200, { item: l });
  }

  if (req.method === 'DELETE' && action === 'leads') {
    if (!isAdmin) return json(res, 403, { error: 'Solo un administrador puede borrar leads.' });
    const [v] = await redis([['HGET', 'leads', String(q.id || '')]]);
    if (!v) return json(res, 404, { error: 'Ese lead ya no existe.' });
    const l = JSON.parse(v);
    const cmds = [['HDEL', 'leads', l.id]];
    if (l.email) cmds.push(['HDEL', 'leadmail', l.email]);
    await redis(cmds);
    return json(res, 200, { ok: true });
  }

  if (req.method === 'POST' && action === 'leadcfg') {
    if (!isAdmin) return json(res, 403, { error: 'Solo un administrador puede cambiar los avisos.' });
    const b = parseBody(req) || {};
    const list = (Array.isArray(b.notify) ? b.notify : []).map(normEmail).filter((e, i, a) => e && a.indexOf(e) === i).slice(0, 20);
    const bad = list.find(e => !EMAIL_OK(e));
    if (bad) return json(res, 400, { error: 'Email no válido: ' + bad });
    await redis([['SET', 'leadcfg', JSON.stringify({ notify: list })]]);
    return json(res, 200, { notify: list });
  }

  if (req.method === 'POST' && action === 'leadtest') {
    const cfg = await getCfg();
    const fake = { name: 'Lead de prueba', email: '', company: 'Hospital de ejemplo', role: 'Dirección', lang: 'es', city: 'Madrid', cc: 'ES' };
    try {
      await notify(fake, { source: 'web-asesor', message: 'Este es un aviso de prueba enviado desde el panel por ' + (who.name || who.email) + '.' }, true, cfg.notify);
    } catch (e) { return json(res, 502, { error: e.message }); }
    return json(res, 200, { ok: true, to: cfg.notify });
  }

  return json(res, 404, { error: 'Acción desconocida' });
}

module.exports = { intake, panel, bulkUpsert, slug, LEAD_ACTIONS: ['leads', 'leadcfg', 'leadtest'] };
