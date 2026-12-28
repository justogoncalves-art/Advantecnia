const { handleUpload } = require('@vercel/blob/client');
const { authed, json, parseBody, hasModule, PRES_FORMATS, presExt, storageUsage, FILE_MAX } = require('./_lib');

// Tipos que el navegador puede declarar para los formatos de presentación (el panel envía el del formato).
const PRES_TYPES = Array.from(new Set(Object.values(PRES_FORMATS).map(f => f.type).concat(['application/octet-stream'])));
const MB = n => Math.round(n / 1048576);

// El navegador sube el archivo directamente a Vercel Blob (las funciones no admiten cuerpos de más de unos 4,5 MB).
// Este endpoint solo emite el permiso de subida, con el tamaño máximo según el espacio libre.
//   presentations/<carpeta del usuario>/…  → presentaciones (parte Presentaciones, solo formatos de presentación)
//   drive/<carpeta del usuario>/…          → Drive (parte Drive, cualquier tipo de archivo)
// El almacén es privado: los archivos solo se entregan a través de /p/<enlace> o de /api/drive.
module.exports = async (req, res) => {
  if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
  const who = await authed(req);
  if (!who || who === 'cron') return json(res, 401, { error: 'Inicia sesión para subir archivos.' });
  if (!who.email) return json(res, 403, { error: 'Para subir archivos necesitas una cuenta de usuario.' });

  try {
    const result = await handleUpload({
      body: parseBody(req),
      request: new Request('https://' + (req.headers.host || 'localhost') + (req.url || '/'), { method: 'POST', headers: req.headers }),
      onBeforeGenerateToken: async (pathname) => {
        const isPres = pathname.startsWith('presentations/' + who.folder + '/');
        const isDrive = pathname.startsWith('drive/' + who.folder + '/');
        const isCat = pathname.startsWith('catalogo/' + who.folder + '/');
        if (isPres) {
          if (!hasModule(who, 'presentaciones')) throw new Error('Tu cuenta no tiene habilitadas las presentaciones.');
          if (!presExt(pathname)) throw new Error('Formato no admitido. Sube una presentación (PowerPoint, Keynote, OpenDocument o PDF) o un vídeo (MP4, MOV, M4V o WebM).');
        } else if (isDrive) {
          if (!hasModule(who, 'drive')) throw new Error('Tu cuenta no tiene habilitado el Drive.');
        } else if (isCat) {
          if (who.role !== 'admin') throw new Error('Solo un administrador puede cambiar las fotos del catálogo.');
          if (!/\.(webp|jpe?g|png)$/i.test(pathname)) throw new Error('La foto tiene que ser JPEG, PNG o WebP.');
        } else {
          throw new Error('Ruta de subida no permitida');
        }
        // Límites del plan: espacio libre y subidas del mes.
        const u = await storageUsage();
        if (u.uploads >= u.uploadsLimit) throw new Error('Se ha llegado al máximo de ' + u.uploadsLimit + ' subidas este mes. Podrás subir de nuevo el día 1.');
        if (u.free < 1024) throw new Error('No queda espacio. Borra archivos que ya no necesites (límite ' + MB(u.limit) + ' MB).');
        const opts = { maximumSizeInBytes: Math.min(FILE_MAX, u.free), tokenPayload: JSON.stringify({ email: who.email }) };
        if (isPres) opts.allowedContentTypes = PRES_TYPES;
        if (isCat) { opts.allowedContentTypes = ['image/webp', 'image/jpeg', 'image/png']; opts.maximumSizeInBytes = Math.min(opts.maximumSizeInBytes, 5 * 1024 * 1024); }
        return opts;
      }
    });
    return json(res, 200, result);
  } catch (e) {
    return json(res, 400, { error: e.message });
  }
};
