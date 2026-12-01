const crypto = require('crypto');
const { Readable } = require('stream');
const { del, issueSignedToken, presignUrl, get } = require('@vercel/blob');
const { redis, authed, json, parseBody, hasModule, storageUsage, countUpload } = require('./_lib');

// Drive del equipo: carpetas (con subcarpetas) y archivos de cualquier tipo, en el almacén privado de Vercel Blob.
// Redis: drv:folders (set de ids) + drvf:<id> (JSON) · drv:files (set de ids) + drvd:<id> (JSON).
//
// GET    /api/drive?folder=<id>             → contenido de la carpeta ('' = raíz), ruta, árbol de carpetas y espacio
// GET    /api/drive?q=<texto>               → archivos cuyo nombre contiene el texto (en todas las carpetas)
// GET    /api/drive?action=usage            → espacio usado y disponible
// GET    /api/drive?action=download&id=…    → redirige a una URL firmada del archivo (2 h)
// POST   /api/drive?action=folder {name,parent}
// POST   /api/drive?action=file {url,pathname,name,size,orig,type,folder}   → registrar una subida terminada
// PATCH  /api/drive {kind:'folder'|'file', id, name?, parent?}             → renombrar o mover
// DELETE /api/drive?kind=folder|file&id=…   → borrar (un archivo, o una carpeta vacía): quien lo creó o un administrador
const HOST_RE = /\.blob\.vercel-storage\.com$/;
const SIGNED_MS = 2 * 60 * 60 * 1000;
const newId = () => crypto.randomBytes(9).toString('base64url');
const safeId = v => String(v || '').replace(/[^A-Za-z0-9_-]/g, '');
const cleanName = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\\/]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const canTouch = (who, r) => who.role === 'admin' || (!!who.email && who.email === r.creator);

async function loadAll() {
  const [fids, dids] = await redis([['SMEMBERS', 'drv:folders'], ['SMEMBERS', 'drv:files']]);
  const keys = (fids || []).map(i => 'drvf:' + i).concat((dids || []).map(i => 'drvd:' + i));
  const raw = keys.length ? await redis(keys.map(k => ['GET', k])) : [];
  const folders = [], files = [];
  raw.forEach((v, i) => { if (v) (i < (fids || []).length ? folders : files).push(JSON.parse(v)); });
  return { folders, files };
}

// Ruta de una carpeta desde la raíz: [{id,name}, …]
function pathOf(id, byId) {
  const out = [];
  let cur = byId.get(id), guard = 0;
  while (cur && guard++ < 50) { out.unshift({ id: cur.id, name: cur.name }); cur = byId.get(cur.parent || ''); }
  return out;
}

const pubFile = (f, who) => ({
  id: f.id, name: f.name, folder: f.folder || '', size: f.size, orig: f.orig || f.size, type: f.type || '', ext: f.ext || '',
  created: f.created, by: f.by, canEdit: canTouch(who, f)
});

async function signedUrl(pathname) {
  const validUntil = Date.now() + SIGNED_MS;
  const tok = await issueSignedToken({ pathname, operations: ['get'], validUntil });
  return (await presignUrl(tok, { operation: 'get', pathname, access: 'private', validUntil })).presignedUrl;
}

module.exports = async (req, res) => {
  const who = await authed(req);
  if (!who || who === 'cron') return json(res, 401, { error: 'No autorizado' });
  if (!hasModule(who, 'drive')) return json(res, 403, { error: 'Tu cuenta no tiene habilitado el Drive.' });
  const q = req.query || {};
  const by = who.name || who.email || 'Administración';

  try {
    if (req.method === 'GET' && q.action === 'usage') return json(res, 200, { usage: await storageUsage() });

    if (req.method === 'GET' && q.action === 'download') {
      const [v] = await redis([['GET', 'drvd:' + safeId(q.id)]]);
      if (!v) { res.statusCode = 404; return res.end('Archivo no encontrado'); }
      const f = JSON.parse(v);
      try {
        res.statusCode = 302;
        res.setHeader('Location', await signedUrl(f.pathname));
        res.setHeader('Cache-Control', 'no-store');
        return res.end();
      } catch (e) {
        // Si no se puede firmar, se entrega por la función.
        const r = await get(f.pathname, { access: 'private' });
        if (!r || r.statusCode !== 200 || !r.stream) { res.statusCode = 404; return res.end(); }
        res.statusCode = 200;
        res.setHeader('Content-Type', f.type || 'application/octet-stream');
        res.setHeader('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(f.name));
        res.setHeader('Cache-Control', 'private, no-store');
        return Readable.fromWeb(r.stream).pipe(res);
      }
    }

    if (req.method === 'GET') {
      const { folders, files } = await loadAll();
      const byId = new Map(folders.map(f => [f.id, f]));
      const tree = folders.map(f => ({ id: f.id, name: f.name, path: pathOf(f.id, byId).map(x => x.name).join(' / ') }))
        .sort((a, b) => a.path.localeCompare(b.path, 'es'));
      const usage = await storageUsage();
      const text = String(q.q || '').trim().toLowerCase();
      if (text) {
        const found = files.filter(f => f.name.toLowerCase().includes(text)).sort((a, b) => (a.created < b.created ? 1 : -1)).slice(0, 200)
          .map(f => Object.assign(pubFile(f, who), { where: pathOf(f.folder || '', byId).map(x => x.name).join(' / ') || 'Drive' }));
        return json(res, 200, { search: text, files: found, folders: [], path: [], tree, usage });
      }
      const cur = safeId(q.folder);
      if (cur && !byId.has(cur)) return json(res, 404, { error: 'La carpeta no existe.' });
      const count = id => folders.filter(f => (f.parent || '') === id).length + files.filter(f => (f.folder || '') === id).length;
      const sub = folders.filter(f => (f.parent || '') === cur).sort((a, b) => a.name.localeCompare(b.name, 'es'))
        .map(f => ({ id: f.id, name: f.name, items: count(f.id), created: f.created, by: f.by, canEdit: canTouch(who, f) }));
      const here = files.filter(f => (f.folder || '') === cur).sort((a, b) => a.name.localeCompare(b.name, 'es')).map(f => pubFile(f, who));
      return json(res, 200, { folder: cur, path: pathOf(cur, byId), folders: sub, files: here, tree, usage });
    }

    if (req.method === 'POST' && q.action === 'folder') {
      const b = parseBody(req);
      const name = cleanName(b.name, 80);
      const parent = safeId(b.parent);
      if (!name) return json(res, 400, { error: 'Escribe el nombre de la carpeta.' });
      const { folders } = await loadAll();
      if (parent && !folders.some(f => f.id === parent)) return json(res, 404, { error: 'La carpeta de destino no existe.' });
      if (folders.some(f => (f.parent || '') === parent && f.name.toLowerCase() === name.toLowerCase())) return json(res, 409, { error: 'Ya hay una carpeta con ese nombre aquí.' });
      const rec = { id: newId(), name, parent, created: new Date().toISOString(), by, creator: who.email || null };
      await redis([['SET', 'drvf:' + rec.id, JSON.stringify(rec)], ['SADD', 'drv:folders', rec.id]]);
      return json(res, 201, { folder: { id: rec.id, name, items: 0, created: rec.created, by, canEdit: true } });
    }

    if (req.method === 'POST' && q.action === 'file') {
      if (!who.email) return json(res, 403, { error: 'Para subir archivos necesitas una cuenta de usuario.' });
      const b = parseBody(req);
      let url = null;
      try { url = new URL(String(b.url || '')); } catch (e) {}
      const pathname = String(b.pathname || '');
      if (!url || url.protocol !== 'https:' || !HOST_RE.test(url.hostname) || url.pathname !== '/' + pathname || !pathname.startsWith('drive/' + who.folder + '/')) {
        return json(res, 400, { error: 'Enlace de archivo no válido.' });
      }
      const folder = safeId(b.folder);
      if (folder) { const [fv] = await redis([['GET', 'drvf:' + folder]]); if (!fv) return json(res, 404, { error: 'La carpeta no existe.' }); }
      const name = cleanName(b.name, 200) || pathname.split('/').pop();
      const m = /\.([a-z0-9]{1,8})$/i.exec(name);
      const size = Math.max(0, parseInt(b.size, 10) || 0);
      const rec = {
        id: newId(), name, folder, size, orig: Math.max(size, parseInt(b.orig, 10) || 0), type: String(b.type || '').slice(0, 120),
        ext: m ? m[1].toLowerCase() : '', url: url.toString(), pathname, created: new Date().toISOString(), by, creator: who.email
      };
      await redis([['SET', 'drvd:' + rec.id, JSON.stringify(rec)], ['SADD', 'drv:files', rec.id]]);
      await countUpload(); // cada subida es una operación avanzada de Blob (límite mensual del plan)
      return json(res, 201, { file: pubFile(rec, who), usage: await storageUsage() });
    }

    if (req.method === 'PATCH') {
      const b = parseBody(req);
      const id = safeId(b.id);
      const isFolder = b.kind === 'folder';
      const [v] = id ? await redis([['GET', (isFolder ? 'drvf:' : 'drvd:') + id]]) : [null];
      if (!v) return json(res, 404, { error: isFolder ? 'La carpeta no existe.' : 'El archivo no existe.' });
      const rec = JSON.parse(v);
      const { folders } = await loadAll();
      const byId = new Map(folders.map(f => [f.id, f]));
      if (b.name !== undefined) {
        const name = cleanName(b.name, isFolder ? 80 : 200);
        if (!name) return json(res, 400, { error: 'El nombre no puede estar vacío.' });
        rec.name = name;
      }
      if (b.parent !== undefined) {
        const dest = safeId(b.parent);
        if (dest && !byId.has(dest)) return json(res, 404, { error: 'La carpeta de destino no existe.' });
        if (isFolder && dest && pathOf(dest, byId).some(x => x.id === id)) return json(res, 400, { error: 'No puedes mover una carpeta dentro de sí misma.' });
        if (isFolder) rec.parent = dest; else rec.folder = dest;
      }
      if (isFolder && folders.some(f => f.id !== id && (f.parent || '') === (rec.parent || '') && f.name.toLowerCase() === rec.name.toLowerCase())) {
        return json(res, 409, { error: 'Ya hay una carpeta con ese nombre en el destino.' });
      }
      rec.updated = new Date().toISOString();
      await redis([['SET', (isFolder ? 'drvf:' : 'drvd:') + id, JSON.stringify(rec)]]);
      return json(res, 200, { ok: true });
    }

    if (req.method === 'DELETE') {
      const id = safeId(q.id);
      const isFolder = q.kind === 'folder';
      const [v] = id ? await redis([['GET', (isFolder ? 'drvf:' : 'drvd:') + id]]) : [null];
      if (!v) return json(res, 404, { error: isFolder ? 'La carpeta no existe.' : 'El archivo no existe.' });
      const rec = JSON.parse(v);
      if (!canTouch(who, rec)) return json(res, 403, { error: 'Solo quien lo creó o un administrador puede borrarlo.' });
      if (isFolder) {
        const { folders, files } = await loadAll();
        if (folders.some(f => (f.parent || '') === id) || files.some(f => (f.folder || '') === id)) {
          return json(res, 409, { error: 'La carpeta no está vacía. Mueve o borra antes lo que contiene.' });
        }
        await redis([['DEL', 'drvf:' + id], ['SREM', 'drv:folders', id]]);
      } else {
        try { await del(rec.url); } catch (e) { /* si el archivo ya no existe, seguimos limpiando */ }
        await redis([['DEL', 'drvd:' + id], ['SREM', 'drv:files', id]]);
      }
      return json(res, 200, { ok: true, usage: await storageUsage() });
    }

    return json(res, 405, { error: 'Método no permitido' });
  } catch (e) {
    return json(res, 500, { error: e.message });
  }
};
