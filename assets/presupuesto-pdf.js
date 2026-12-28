// Genera el PDF de un presupuesto en el navegador con jsPDF (assets/vendor/jspdf-2.5.2.js).
// Lo usan el panel (/dashboard) y el enlace público del presupuesto (/q/<código>).
// buildQuotePdf(quote, { base, net }) → documento jsPDF · downloadQuotePdf(quote, opts) → lo descarga.
// net: true saca los precios netos del profesional (q.tier, q.net): PVP, su descuento por línea e importe neto.

const COMPANY = ['ACE Business Group International', 'C/ Colada de Pozuelo, 20', '28925 Alcorcón, Madrid (España)', 'CIF: A83706721 · www.advantecnia.com'];
const NAVY = [22, 55, 77], LIME = [167, 180, 44], TEAL = [10, 122, 134], INK = [22, 55, 77], MUTED = [79, 94, 105], LINE = [214, 223, 227], SOFT = [242, 245, 247];
const L = {
  es: {
    quote: 'Presupuesto', proposal: 'Propuesta técnico-económica', client: 'Cliente', data: 'Datos del presupuesto', date: 'Fecha', valid: 'Válido hasta',
    seller: 'Comercial', items: 'Productos', total: 'Importe total', taxIncl: 'IVA incluido', code: 'CÓDIGO', desc: 'DESCRIPCIÓN', unit: 'UD', qty: 'CANT.',
    price: 'PRECIO', disc: 'DTO.', amount: 'IMPORTE', sum: 'Suma de productos', discounts: 'Descuentos', base: 'Base imponible', vat: 'IVA', grand: 'TOTAL',
    conditions: 'Condiciones', payment: 'Forma de pago', delivery: 'Plazo de entrega', validity: 'Validez de la oferta', days: 'días', notes: 'Observaciones',
    page: 'Página', of: 'de', nif: 'NIF', contact: 'Contacto', other: 'Otros productos',
    net: 'Precios netos para', own: 'producto propio', third: 'tercerizado', netShort: 'neto',
    shipping: 'Portes', freeShip: 'Portes pagados a partir de', at: 'a', famDisc: 'familias con descuento especial'
  },
  en: {
    quote: 'Quotation', proposal: 'Technical and commercial proposal', client: 'Customer', data: 'Quotation details', date: 'Date', valid: 'Valid until',
    seller: 'Sales contact', items: 'Products', total: 'Total amount', taxIncl: 'VAT included', code: 'CODE', desc: 'DESCRIPTION', unit: 'UNIT', qty: 'QTY',
    price: 'PRICE', disc: 'DISC.', amount: 'AMOUNT', sum: 'Products subtotal', discounts: 'Discounts', base: 'Taxable base', vat: 'VAT', grand: 'TOTAL',
    conditions: 'Terms', payment: 'Payment terms', delivery: 'Delivery time', validity: 'Offer validity', days: 'days', notes: 'Notes',
    page: 'Page', of: 'of', nif: 'Tax ID', contact: 'Contact', other: 'Other products',
    net: 'Net prices for', own: 'own products', third: 'third-party', netShort: 'net',
    shipping: 'Shipping', freeShip: 'Free shipping from', at: 'at', famDisc: 'families with a special discount'
  }
};

// Miles siempre agrupados (Intl no agrupa los números de 4 cifras en español).
function grp(n, dec, lang) {
  const neg = n < 0, s = Math.abs(Number(n) || 0).toFixed(dec);
  let [i, d] = s.split('.');
  if (dec && d && /^0+$/.test(d) && dec !== 2) d = '';
  i = i.replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'en' ? ',' : '.');
  return (neg ? '-' : '') + i + (d ? (lang === 'en' ? '.' : ',') + d : '');
}
const money = (n, lang) => grp(n, 2, lang) + ' €';
const qtyFmt = (n, lang) => { const v = Number(n) || 0; return grp(v, Number.isInteger(v) ? 0 : 2, lang); };
const dateFmt = (d, lang) => new Date(d).toLocaleDateString(lang === 'en' ? 'en-GB' : 'es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
// jsPDF con fuentes estándar usa WinAnsi: se sustituyen los caracteres que no tiene.
const clean = s => String(s == null ? '' : s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/[^\x09\x0A\x0D\x20-\x7E -ÿ€]/g, '');

async function loadImage(url, maxPx, asPng) {
  try {
    const r = await fetch(url, { credentials: 'same-origin' });
    if (!r.ok) return null;
    const bmp = await createImageBitmap(await r.blob());
    const k = Math.min(1, maxPx / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d');
    g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    return { data: c.toDataURL(asPng ? 'image/png' : 'image/jpeg', 0.86), w: c.width, h: c.height, fmt: asPng ? 'PNG' : 'JPEG' };
  } catch (e) { return null; }
}

// Versión con precios netos: en cada línea, el descuento del profesional (propio o tercerizado) en lugar del de línea.
export function netQuote(q) {
  const t = q.tier;
  if (!t || !q.net) return q;
  const tx = L[q.lang === 'en' ? 'en' : 'es'];
  const out = Object.assign({}, q, {
    lines: (q.lines || []).map(l => Object.assign({}, l, { disc: t.fam && t.fam[l.fam || ''] != null ? t.fam[l.fam || ''] : l.third ? t.third : t.own })),
    totals: q.net, isNet: true
  });
  // Condiciones económicas del profesional (de su ficha), si las tiene.
  if (t.payment || t.payDays) out.payment = [t.payment, t.payDays ? tx.at + ' ' + t.payDays + ' ' + tx.days : ''].filter(Boolean).join(' ');
  if (t.validity) out.validity = t.validity;
  if (t.freeShip) out.shipTxt = tx.freeShip + ' ' + money(t.freeShip, q.lang);
  return out;
}

// Imagen dentro de una caja, sin deformar.
function fit(doc, img, x, y, w, h) {
  if (!img) return;
  const k = Math.min(w / img.w, h / img.h);
  const iw = img.w * k, ih = img.h * k;
  doc.addImage(img.data, img.fmt, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih, undefined, 'FAST');
}

export async function buildQuotePdf(q, opts) {
  opts = opts || {};
  if (opts.net) q = netQuote(q);
  const base = opts.base || location.origin;
  const { jsPDF } = await import(base + '/assets/vendor/jspdf-2.5.2.js');
  const t = L[q.lang === 'en' ? 'en' : 'es'], lang = q.lang === 'en' ? 'en' : 'es';
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const W = 210, H = 297, M = 15, BOTTOM = H - 24;

  const [logo, ul, ce, bv] = await Promise.all(['logo-acebg', 'ul', 'ce', 'bv'].map(n => loadImage(base + '/assets/presupuesto/' + n + '.png', 900, true)));
  const lineImgs = await Promise.all((q.lines || []).map(l => (l.img ? loadImage(l.img.startsWith('http') ? l.img : base + l.img, 320) : Promise.resolve(null))));

  const created = q.created || new Date().toISOString();
  const validUntil = new Date(new Date(created).getTime() + (q.validity || 30) * 864e5);
  const c = q.client || {}, s = q.seller || {}, tot = q.totals || {};
  const setC = (rgb, fill) => (fill ? doc.setFillColor(rgb[0], rgb[1], rgb[2]) : doc.setTextColor(rgb[0], rgb[1], rgb[2]));
  const font = (style, size, rgb) => { doc.setFont('helvetica', style); doc.setFontSize(size); setC(rgb || INK); };

  // ---------- Portada ----------
  setC(NAVY, true); doc.rect(0, 0, W, 10, 'F');
  setC(LIME, true); doc.rect(0, 10, W, 2, 'F');
  fit(doc, logo, M, 26, 82, 18);
  font('bold', 10, TEAL); doc.text(clean(t.proposal.toUpperCase()), M, 66, { charSpace: 0.6 });
  font('bold', 30, NAVY); doc.text(clean(t.quote + ' ' + (q.number || '')), M, 80);
  if (q.title) { font('normal', 13, MUTED); doc.text(doc.splitTextToSize(clean(q.title), W - 2 * M).slice(0, q.isNet ? 1 : 2), M, 90); }
  if (q.isNet) {
    const p = v => qtyFmt(v, lang) + ' %';
    font('bold', 9.5, TEAL);
    const nf = q.tier.fam ? Object.keys(q.tier.fam).length : 0;
    doc.text(clean(t.net + ' ' + q.tier.name + ' · ' + p(q.tier.own) + ' ' + t.own + ' · ' + p(q.tier.third) + ' ' + t.third + (nf ? ' · ' + t.famDisc + ': ' + nf : '')), M, 98, { maxWidth: W - 2 * M });
  }

  const boxY = 106, boxW = (W - 2 * M - 8) / 2, boxH = 62;
  const card = (x, title, rows) => {
    setC(SOFT, true); doc.roundedRect(x, boxY, boxW, boxH, 3, 3, 'F');
    font('bold', 8.5, TEAL); doc.text(clean(title.toUpperCase()), x + 6, boxY + 9, { charSpace: 0.4 });
    let y = boxY + 17;
    rows.filter(r => r && r[1]).forEach(([k, v, strong]) => {
      if (k) { font('normal', 7.5, MUTED); doc.text(clean(k), x + 6, y); y += 4; }
      font(strong ? 'bold' : 'normal', strong ? 11.5 : 9.5, INK);
      const ls = doc.splitTextToSize(clean(v), boxW - 12).slice(0, 2);
      doc.text(ls, x + 6, y); y += ls.length * (strong ? 5 : 4.4) + 2;
    });
  };
  card(M, t.client, [
    ['', c.name, true], [t.contact, c.contact], [t.nif, c.nif],
    ['', [c.address, [c.zip, c.city].filter(Boolean).join(' '), c.country].filter(Boolean).join(', ')],
    ['', [c.email, c.phone].filter(Boolean).join(' · ')]
  ]);
  card(M + boxW + 8, t.data, [
    [t.date, dateFmt(created, lang)], [t.valid, dateFmt(validUntil, lang)],
    [t.seller, [s.name, s.email, s.phone].filter(Boolean).join(' · ')],
    [t.items, String((q.lines || []).length)]
  ]);

  setC(NAVY, true); doc.roundedRect(M, 180, W - 2 * M, 34, 3, 3, 'F');
  font('bold', 9, [213, 227, 234]); doc.text(clean(t.total.toUpperCase()), M + 8, 193, { charSpace: 0.5 });
  font('normal', 9, [213, 227, 234]); doc.text(clean(q.vat > 0 ? t.taxIncl + ' (' + qtyFmt(q.vat, lang) + ' %)' : t.base), M + 8, 202);
  font('bold', 26, [255, 255, 255]); doc.text(money(tot.total, lang), W - M - 8, 202, { align: 'right' });

  font('normal', 8.5, MUTED); doc.text(COMPANY.map(clean), M, 236, { lineHeightFactor: 1.5 });
  [ul, ce, bv].forEach((im, i) => fit(doc, im, W - M - 60 + i * 21, 232, 16, 16));

  // ---------- Detalle ----------
  const cols = { img: M, code: M + 22, desc: M + 22, unit: 131, qty: 145, price: 164, disc: 175, amount: W - M };
  const DESC_W = cols.unit - cols.desc - 10;
  let table = true; // tras los productos, las páginas nuevas no repiten la cabecera de la tabla
  const header = () => {
    fit(doc, logo, M, 9, 42, 10);
    font('normal', 7, MUTED); doc.text(COMPANY.map(clean), W - M, 10, { align: 'right', lineHeightFactor: 1.35 });
    font('bold', 9.5, NAVY); doc.text(clean(t.quote + ' ' + (q.number || '') + (c.name ? ' · ' + c.name : '')), M, 28);
    setC(TEAL, true); doc.rect(M, 30.5, W - 2 * M, 0.6, 'F');
    if (!table) return 40;
    setC(SOFT, true); doc.rect(M, 33, W - 2 * M, 7, 'F');
    font('bold', 7, MUTED);
    doc.text(t.code + ' / ' + t.desc, cols.code, 37.6);
    doc.text(t.unit, cols.unit, 37.6, { align: 'right' });
    doc.text(t.qty, cols.qty, 37.6, { align: 'right' });
    doc.text(t.price, cols.price, 37.6, { align: 'right' });
    doc.text(t.disc, cols.disc, 37.6, { align: 'right' });
    doc.text(t.amount, cols.amount, 37.6, { align: 'right' });
    return 45;
  };
  doc.addPage();
  let y = header();
  const ensure = h => { if (y + h > BOTTOM) { doc.addPage(); y = header(); } };
  // keep: alto mínimo que tiene que caber debajo (la barra nunca queda sola al pie de página).
  const bar = (label, fill, ink, keep) => {
    ensure(9 + (keep || 0));
    setC(fill, true); doc.rect(M, y - 4.6, W - 2 * M, 6.6, 'F');
    font('bold', 8.5, ink); doc.text(clean(label), M + 3, y);
    y += 6;
  };

  // Agrupa por arquitectura (fam) y familia (sub), en el orden en que se añadieron.
  let lastFam = null, lastSub = null;
  (q.lines || []).forEach((l, i) => {
    const fam = l.fam || t.other, sub = l.sub || '';
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.6);
    const descLines = doc.splitTextToSize(clean(l.desc || '').replace(/\n{2,}/g, '\n').trim(), DESC_W);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.8);
    const nameLines = doc.splitTextToSize(clean(l.name || ''), DESC_W);
    // Alto exacto: línea de 8,8 pt ≈ 3,9 mm; de 7,6 pt con interlineado 1,25 ≈ 3,35 mm.
    const h = Math.max(21, 7.5 + nameLines.length * 3.9 + (descLines.length ? descLines.length * 3.35 : 0) + 1.5);
    const newSub = sub && sub !== lastSub;
    if (fam !== lastFam) { y += 1; bar(fam.toUpperCase(), NAVY, [255, 255, 255], (newSub ? 9 : 0) + h); lastFam = fam; lastSub = null; }
    if (sub && sub !== lastSub) { bar(sub.toUpperCase(), LIME, NAVY, h); lastSub = sub; }
    ensure(h);
    const top = y;
    setC([250, 251, 252], true); doc.roundedRect(cols.img, top, 19, 19, 1.5, 1.5, 'F');
    fit(doc, lineImgs[i], cols.img + 1, top + 1, 17, 17);
    font('bold', 7.4, TEAL); doc.text(clean(l.code || ''), cols.code, top + 3);
    font('bold', 8.8, INK); doc.text(nameLines, cols.desc, top + 7.5);
    font('normal', 7.6, MUTED); doc.text(descLines, cols.desc, top + 7.5 + nameLines.length * 3.9, { lineHeightFactor: 1.25 });
    const net = l.qty * l.price * (1 - (l.disc || 0) / 100);
    font('normal', 8.4, INK);
    doc.text(clean(l.unit || 'ud'), cols.unit, top + 7.5, { align: 'right' });
    doc.text(qtyFmt(l.qty, lang), cols.qty, top + 7.5, { align: 'right' });
    doc.text(money(l.price, lang), cols.price, top + 7.5, { align: 'right' });
    doc.text(l.disc ? qtyFmt(l.disc, lang) + '%' : '-', cols.disc, top + 7.5, { align: 'right' });
    font('bold', 8.8, INK); doc.text(money(net, lang), cols.amount, top + 7.5, { align: 'right' });
    y = top + h;
    setC(LINE, true); doc.rect(M, y - 1.5, W - 2 * M, 0.25, 'F');
    y += 2;
  });

  // Totales
  table = false;
  const rows = [[t.sum, money(tot.gross, lang)]];
  if (tot.disc > 0) rows.push([t.discounts, '- ' + money(tot.disc, lang)]);
  rows.push([t.base, money(tot.base, lang)], [t.vat + ' ' + qtyFmt(q.vat, lang) + ' %', money(tot.vat, lang)]);
  ensure(rows.length * 6.5 + 22);
  y += 4;
  const tx = W - M - 82;
  rows.forEach(([k, v]) => { font('normal', 9, MUTED); doc.text(clean(k), tx, y); font('normal', 9.5, INK); doc.text(v, W - M, y, { align: 'right' }); y += 6.5; });
  setC(NAVY, true); doc.roundedRect(tx - 4, y - 3, 86, 12, 2, 2, 'F');
  font('bold', 10, [255, 255, 255]); doc.text(t.grand, tx, y + 4.6);
  font('bold', 13, [255, 255, 255]); doc.text(money(tot.total, lang), W - M - 2, y + 4.8, { align: 'right' });
  y += 20;

  // Condiciones
  const cond = [[t.validity, (q.validity || 30) + ' ' + t.days + ' (' + t.valid.toLowerCase() + ' ' + dateFmt(validUntil, lang) + ')'], [t.payment, q.payment], [t.delivery, q.delivery], [t.shipping, q.shipTxt], [t.notes, q.notes]]
    .filter(r => r[1]);
  ensure(14);
  font('bold', 10, NAVY); doc.text(clean(t.conditions), M, y); y += 2;
  setC(LIME, true); doc.rect(M, y, 24, 0.8, 'F'); y += 6;
  cond.forEach(([k, v]) => {
    const ls = doc.splitTextToSize(clean(v), W - 2 * M - 42);
    ensure(ls.length * 4.2 + 4);
    font('bold', 8.6, INK); doc.text(clean(k), M, y);
    font('normal', 8.6, MUTED); doc.text(ls, M + 42, y, { lineHeightFactor: 1.35 });
    y += ls.length * 4.3 + 3;
  });

  // Pie en todas las páginas
  const n = doc.getNumberOfPages();
  for (let p = 1; p <= n; p++) {
    doc.setPage(p);
    setC(LINE, true); doc.rect(M, H - 17, W - 2 * M, 0.3, 'F');
    font('normal', 7.5, MUTED);
    doc.text(dateFmt(created, lang) + '  ·  ' + clean(q.number || ''), M, H - 10.5);
    doc.text(t.page + ' ' + p + ' ' + t.of + ' ' + n, W / 2, H - 10.5, { align: 'center' });
    if (p > 1) [ul, ce, bv].forEach((im, i) => fit(doc, im, W - M - 28 + i * 10, H - 15, 8, 8));
  }
  return doc;
}

export async function downloadQuotePdf(q, opts) {
  const doc = await buildQuotePdf(q, opts);
  const name = ('Presupuesto ' + (q.number || '') + (q.client && q.client.name ? ' ' + q.client.name : '') + (opts && opts.net && q.tier ? ' (neto)' : '')).replace(/[\\/:*?"<>|]+/g, '-').trim();
  doc.save(name + '.pdf');
  return doc;
}
