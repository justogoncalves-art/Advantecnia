const { redis, daysBack, dayOf, authed, merge, json, hasModule, aggregate, readDay, DAY_TTL, parseBody } = require('./_lib');
const seo = require('./_seo');

// Apartado SEO: GET ?action=seo&days=28[&fresh=1] → Search Console + búsqueda orgánica de la analítica propia + última auditoría.
// POST ?action=seoaudit → guarda la auditoría técnica que hace el panel en el navegador.
async function seoRoute(req, res, who) {
  try {
    if (req.method === 'POST') {
      const a = seo.cleanAudit(parseBody(req), who.name || who.email || 'Administración');
      if (!a) return json(res, 400, { error: 'Auditoría vacía.' });
      await redis([['SET', 'seo:audit', JSON.stringify(a)]]);
      return json(res, 200, { ok: true, at: a.at });
    }
    const days = parseInt((req.query && req.query.days) || '28', 10) || 28;
    const fresh = req.query && req.query.fresh === '1';
    const out = await seo.seoData(days, fresh);
    // Visitas desde buscadores y asistentes de IA según nuestra analítica (mismo número de días, hasta hoy).
    const cur = daysBack(Math.min(days, 365));
    const [raw] = await redis([['MGET', ...cur.map(d => 'agg:' + d)]]);
    const M = merge((raw || []).map(x => { try { return x ? JSON.parse(x) : null; } catch (e) { return null; } }));
    out.web = { from: cur[0], to: cur[cur.length - 1], s: M.s, org: M.org, ai: M.ai, vit: M.vit,
      oeng: M.oeng, occ: M.occ, oci: M.oci, oland: M.oland, odev: M.odev, ailand: M.ailand, aieng: M.aieng, src: M.src };
    json(res, 200, out);
  } catch (e) {
    json(res, 500, { error: e.message });
  }
}

// Recalcula los totales por día (antes api/refresh.js; se unió aquí para no pasar de 12 funciones en Vercel Hobby).
// Cron diario: /api/stats?action=refresh&days=3. /api/refresh sigue funcionando por la reescritura de vercel.json.
async function refresh(req, res, who) {
  const by = who === 'cron' ? 'cron' : 'manual';
  const n = Math.max(1, Math.min(400, parseInt((req.query && req.query.days) || '3', 10) || 3));
  try {
    const days = daysBack(n);
    for (const d of days) {
      const agg = aggregate(d, await readDay(d));
      await redis([['SET', 'agg:' + d, JSON.stringify(agg), 'EX', DAY_TTL]]);
    }
    const at = new Date().toISOString();
    await redis([['SET', 'meta:last', JSON.stringify({ at, by, days: n })]]);
    json(res, 200, { ok: true, at, by, days });
  } catch (e) {
    json(res, 500, { error: e.message });
  }
}

module.exports = async (req, res) => {
  const who = await authed(req);
  if (!who) return json(res, 401, { error: 'No autorizado' });
  if (req.query && req.query.action === 'refresh') {
    if (who !== 'cron' && !hasModule(who, 'analitica')) return json(res, 403, { error: 'Tu cuenta no tiene habilitada la analítica.' });
    return refresh(req, res, who);
  }
  if (req.query && (req.query.action === 'seo' || req.query.action === 'seoaudit')) {
    if (who === 'cron' || !hasModule(who, 'seo')) return json(res, 403, { error: 'Tu cuenta no tiene habilitado el apartado SEO.' });
    return seoRoute(req, res, who);
  }
  if (who === 'cron' || !hasModule(who, 'analitica')) return json(res, 403, { error: 'Tu cuenta no tiene habilitada la analítica.' });
  const n = Math.max(1, Math.min(365, parseInt((req.query && req.query.days) || '30', 10) || 30));
  try {
    const cur = daysBack(n);
    const prevEnd = new Date(new Date(cur[0] + 'T12:00:00Z').getTime() - 864e5).toISOString().slice(0, 10);
    const prev = daysBack(n, prevEnd);
    const today = dayOf(Date.now());
    const [curRaw, prevRaw, meta, tail] = await redis([
      ['MGET', ...cur.map(d => 'agg:' + d)],
      ['MGET', ...prev.map(d => 'agg:' + d)],
      ['GET', 'meta:last'],
      ['LRANGE', 'ev:' + today, -2000, -1]
    ]);
    const parse = a => (a || []).map(x => { try { return x ? JSON.parse(x) : null; } catch (e) { return null; } });
    const C = parse(curRaw), P = parse(prevRaw);
    const series = cur.map((d, i) => {
      const a = C[i];
      return { d, v: a ? a.v.length : 0, s: a ? a.s : 0, pv: a ? a.pv : 0, c: a ? a.conv.form + a.conv.wa + a.conv.tel + a.conv.mail : 0 };
    });
    const t5 = Date.now() - 5 * 60000, live = new Set();
    (tail || []).forEach(s => { try { const e = JSON.parse(s); if (e.t >= t5) live.add(e.sid); } catch (e) {} });
    const m = meta ? JSON.parse(meta) : null;
    json(res, 200, {
      at: m ? m.at : null, by: m ? m.by : null,
      range: { from: cur[0], to: cur[cur.length - 1], days: n },
      cur: merge(C), prev: merge(P), series, live: live.size
    });
  } catch (e) {
    json(res, 500, { error: e.message });
  }
};
