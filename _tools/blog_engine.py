#!/usr/bin/env python3
"""Motor del blog de Advantecnia.

Publica los artículos escritos en Markdown en content/blog/<slug>.md con el mismo diseño que el
resto del blog y regenera todo lo que depende de la lista de artículos: índice del blog, páginas de
categoría, portada (últimos artículos), sitemap.xml, llms.txt y llms-full.txt. También enlaza los
clusters (pilar <-> satélites) y aplica las mejoras SEO de content/legacy_seo.yaml a los artículos
antiguos (que siguen siendo HTML estático generado desde WordPress).

Uso (desde la raíz del repositorio):
    python3 _tools/blog_engine.py            # publica y regenera
    python3 _tools/blog_engine.py --check    # solo valida los .md, no escribe nada

Requisitos: Python 3.9+, PyYAML y Pillow (pip install pyyaml pillow).
"""
import ast, html, json, math, os, re, sys, unicodedata
from datetime import date, datetime

import yaml
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOMAIN = 'https://advantecnia.com'
CONTENT = os.path.join(ROOT, 'content', 'blog')
BLOG = os.path.join(ROOT, 'blog')
TEMPLATE_POST = os.path.join(BLOG, 'hospitales-inteligentes', 'index.html')
ORG_ID = DOMAIN + '/#organization'

CATS = {'asistencial': 'Comunicación asistencial', 'seguridad': 'Automatización y seguridad', 'gestion': 'Gestión y entretenimiento'}
CATS_EN = {'asistencial': 'Assistance communication', 'seguridad': 'Automation and security', 'gestion': 'Management and entertainment'}
CAT_SLUG = {'asistencial': 'comunicacion-asistencial', 'seguridad': 'automatizacion-y-seguridad', 'gestion': 'gestion-y-entretenimiento'}
CAT_BY_NAME = {v: k for k, v in CATS.items()}
SOLS = {
    'smartroom': ('SmartRoom', 'La habitación que cuida. Comunicación, experiencia y acompañamiento del paciente.'),
    'smartsense': ('SmartSense', 'SmartEye, SmartBlanket y SmartTrack: caídas, estado en cama, señales vitales y localización.'),
    'smartflow': ('SmartFlow', 'Todo el hospital en sintonía. Operación, seguridad y gestión de todas las áreas.'),
    'smartcore': ('SmartCore', 'El cerebro y la red. La plataforma que integra todo y la red que lo sostiene.'),
}
MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
REQUIRED = ['titulo', 'descripcion', 'fecha', 'categoria', 'keyword', 'imagen', 'resumen', 'faq', 'solucion']


def esc(s):
    return html.escape(str(s or ''), quote=True)


def fmt_date(iso, en=False):
    d = date.fromisoformat(str(iso)[:10])
    return f"{MONTHS_EN[d.month-1]} {d.day}, {d.year}" if en else f"{d.day} de {MONTHS[d.month-1]} de {d.year}"


def slugify(t):
    t = unicodedata.normalize('NFD', t.lower())
    t = ''.join(c for c in t if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^a-z0-9]+', '-', t).strip('-')[:80] or 'seccion'


def cat_url(key):
    return '/blog/categoria/' + CAT_SLUG[key]


def load_icons():
    src = open(os.path.join(ROOT, '_tools', 'build_blog.py'), encoding='utf-8').read()
    for node in ast.parse(src).body:
        if isinstance(node, ast.Assign) and getattr(node.targets[0], 'id', '') == 'ICON':
            return ast.literal_eval(node.value)
    raise SystemExit('No se encontró ICON en build_blog.py')


ICON = load_icons()

# ---------------------------------------------------------------- Markdown (subconjunto, sin dependencias)

def md_inline(t):
    t = html.escape(t, quote=False)
    t = re.sub(r'!\[([^\]]*)\]\(([^)\s]+)\)', lambda m: f'<img src="{m.group(2)}" alt="{m.group(1)}" loading="lazy" decoding="async">', t)

    def link(m):
        text, url = m.group(1), m.group(2).replace('&amp;', '&')
        ext = url.startswith('http') and 'advantecnia.com' not in url
        attrs = ' target="_blank" rel="noopener"' if ext else ''
        return f'<a href="{esc(url)}"{attrs}>{text}</a>'
    t = re.sub(r'\[([^\]]+)\]\(([^)\s]+)\)', link, t)
    t = re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', t)
    t = re.sub(r'(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])', r'<em>\1</em>', t)
    t = re.sub(r'`([^`]+)`', r'<code>\1</code>', t)
    return t


def md_to_html(text):
    """Convierte el cuerpo Markdown. Devuelve (html, toc) con toc = [(id, título)] de los H2."""
    lines = text.replace('\r\n', '\n').split('\n')
    out, toc, seen, i = [], [], set(), 0

    def hid(title):
        base = slugify(re.sub(r'[*`]', '', title)); h, k = base, 2
        while h in seen:
            h = f'{base}-{k}'; k += 1
        seen.add(h); return h

    while i < len(lines):
        ln = lines[i]
        s = ln.strip()
        if not s:
            i += 1; continue
        m = re.match(r'^(#{2,4})\s+(.+)$', s)
        if m:
            level = len(m.group(1)); title = m.group(2).strip(); h = hid(title)
            out.append(f'<h{level} id="{h}">{md_inline(title)}</h{level}>')
            if level == 2: toc.append((h, re.sub(r'[*`]', '', title)))
            i += 1; continue
        if s.startswith('|'):
            rows = []
            while i < len(lines) and lines[i].strip().startswith('|'):
                rows.append(lines[i].strip()); i += 1
            cells = [[c.strip() for c in r.strip('|').split('|')] for r in rows]
            cells = [r for r in cells if not all(re.fullmatch(r':?-{2,}:?', c) for c in r)]
            head, body = cells[0], cells[1:]
            t = '<div class="table"><table><thead><tr>' + ''.join(f'<th>{md_inline(c)}</th>' for c in head) + '</tr></thead><tbody>'
            t += ''.join('<tr>' + ''.join(f'<td>{md_inline(c)}</td>' for c in r) + '</tr>' for r in body) + '</tbody></table></div>'
            out.append(t); continue
        if re.match(r'^([-*]|\d+\.)\s+', s):
            ordered = bool(re.match(r'^\d+\.', s)); items = []
            while i < len(lines) and re.match(r'^\s*([-*]|\d+\.)\s+', lines[i]):
                items.append(re.sub(r'^\s*([-*]|\d+\.)\s+', '', lines[i])); i += 1
                while i < len(lines) and lines[i].startswith('  ') and lines[i].strip() and not re.match(r'^\s*([-*]|\d+\.)\s+', lines[i]):
                    items[-1] += ' ' + lines[i].strip(); i += 1
            tag = 'ol' if ordered else 'ul'
            out.append(f'<{tag}>' + ''.join(f'<li>{md_inline(x)}</li>' for x in items) + f'</{tag}>'); continue
        if s.startswith('>'):
            q = []
            while i < len(lines) and lines[i].strip().startswith('>'):
                q.append(lines[i].strip()[1:].strip()); i += 1
            out.append(f'<blockquote><p>{md_inline(" ".join(q))}</p></blockquote>'); continue
        if re.fullmatch(r'!\[[^\]]*\]\([^)]+\)', s):
            out.append(f'<figure>{md_inline(s)}</figure>'); i += 1; continue
        para = []
        while i < len(lines) and lines[i].strip() and not re.match(r'^(#{2,4}\s|\||>|([-*]|\d+\.)\s)', lines[i].strip()):
            para.append(lines[i].strip()); i += 1
        out.append(f'<p>{md_inline(" ".join(para))}</p>')
    return '\n'.join(out), toc


# ---------------------------------------------------------------- Imágenes

def make_images(slug, src_rel):
    src = os.path.join(ROOT, src_rel.lstrip('/'))
    if not os.path.exists(src):
        raise SystemExit(f'[{slug}] no existe la imagen {src_rel}')
    d = os.path.join(BLOG, 'img', slug); os.makedirs(d, exist_ok=True)
    out = {}
    with Image.open(src) as im:
        im = im.convert('RGB')
        for w in (1600, 720):
            p = os.path.join(d, f'destacada-{w}.webp')
            r = im if im.width <= w else im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
            r.save(p, 'WEBP', quality=80, method=6)
            out[w] = (f'/blog/img/{slug}/destacada-{w}.webp', r.width, r.height)
        os.makedirs(os.path.join(BLOG, 'og'), exist_ok=True)
        W, H = 1200, 630
        k = max(W / im.width, H / im.height)
        r = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
        x, y = (r.width - W) // 2, (r.height - H) // 2
        r.crop((x, y, x + W, y + H)).save(os.path.join(BLOG, 'og', f'{slug}.jpg'), 'JPEG', quality=82, optimize=True, progressive=True)
    out['og'] = f'/blog/og/{slug}.jpg'
    return out


def img_size(rel):
    try:
        with Image.open(os.path.join(ROOT, rel.lstrip('/'))) as im:
            return im.size
    except Exception:
        return (1200, 675)


# ---------------------------------------------------------------- Registros de artículos

def legacy_record(slug, s):
    lds = [json.loads(x) for x in re.findall(r'<script type="application/ld\+json">(.*?)</script>', s, re.S)]
    bp = next((x for x in lds if x.get('@type') == 'BlogPosting'), None)
    if not bp:
        return None
    mins = re.search(r'<span>(\d+) min de lectura</span>', s)
    d = os.path.join(BLOG, 'img', slug)
    files = sorted(os.listdir(d)) if os.path.isdir(d) else []
    thumb = next((f for f in files if f.startswith('destacada') and f.endswith('-720.webp')), None)
    hero = next((f for f in files if f.startswith('destacada') and f.endswith('-1600.webp')), None)
    return {
        'slug': slug, 'titulo': html.unescape(bp['headline']), 'descripcion': html.unescape(bp.get('description', '')),
        'fecha': bp['datePublished'][:10], 'actualizado': bp.get('dateModified', bp['datePublished'])[:10],
        'cat': CAT_BY_NAME.get(bp.get('articleSection'), 'asistencial'), 'mins': int(mins.group(1)) if mins else 5,
        'thumb': f'/blog/img/{slug}/{thumb}' if thumb else '', 'hero': f'/blog/img/{slug}/{hero}' if hero else '',
        'alt': html.unescape(bp['headline']), 'source': 'legacy',
    }


def load_md():
    posts = []
    if not os.path.isdir(CONTENT):
        return posts
    for fn in sorted(os.listdir(CONTENT)):
        if not fn.endswith('.md') or fn.startswith('_'):
            continue
        raw = open(os.path.join(CONTENT, fn), encoding='utf-8').read()
        m = re.match(r'^---\n(.*?)\n---\n(.*)$', raw, re.S)
        if not m:
            raise SystemExit(f'{fn}: falta el bloque de datos --- al principio')
        fm = yaml.safe_load(m.group(1)) or {}
        fm['slug'] = fm.get('slug') or fn[:-3]
        fm['_body'] = m.group(2)
        fm['_file'] = fn
        posts.append(fm)
    return posts


def validate(fm, today):
    errs = []
    for k in REQUIRED:
        if not fm.get(k):
            errs.append(f'falta "{k}"')
    if fm.get('categoria') not in CATS:
        errs.append(f'categoria debe ser una de {list(CATS)}')
    if fm.get('solucion') not in SOLS:
        errs.append(f'solucion debe ser una de {list(SOLS)}')
    if len(str(fm.get('descripcion', ''))) > 160:
        errs.append('descripcion de más de 160 caracteres')
    if len(str(fm.get('titulo_seo') or fm.get('titulo', ''))) > 62:
        errs.append('título SEO de más de 62 caracteres: añade titulo_seo más corto')
    words = len(str(fm.get('resumen', '')).split())
    if not 30 <= words <= 90:
        errs.append(f'resumen con {words} palabras (debe tener 30-90)')
    if not re.fullmatch(r'[a-z0-9-]+', fm['slug']):
        errs.append('slug con caracteres no válidos')
    if '—' in fm.get('_body', '') or '—' in json.dumps(fm.get('faq', []), ensure_ascii=False):
        errs.append('contiene guiones largos (—): usa comas, dos puntos o paréntesis')
    for q in fm.get('faq') or []:
        if not (isinstance(q, dict) and q.get('p') and q.get('r')):
            errs.append('cada pregunta de faq necesita "p" y "r'); break
    links = re.findall(r'\]\((/[^)\s]*)\)', fm.get('_body', ''))
    if len(links) < 3:
        errs.append(f'solo {len(links)} enlaces internos en el texto (mínimo 3)')
    for u in links:
        path = u.split('#')[0].rstrip('/')
        if path and not (os.path.exists(os.path.join(ROOT, path.lstrip('/'), 'index.html')) or os.path.exists(os.path.join(ROOT, path.lstrip('/'))) or
                         os.path.exists(os.path.join(CONTENT, path.split('/')[-1] + '.md'))):
            errs.append(f'enlace interno roto: {u}')
    return errs


# ---------------------------------------------------------------- Plantillas

def shell():
    s = open(TEMPLATE_POST, encoding='utf-8').read()
    return s[s.index('<body>') + len('<body>'):s.index('<main')], s[s.index('</main>') + len('</main>'):]


def head(title, desc, canonical, og, ld, extra=''):
    lds = ''.join(f'<script type="application/ld+json">{json.dumps(j, ensure_ascii=False)}</script>' for j in ld)
    return f'''<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
<link rel="canonical" href="{canonical}">
<link rel="alternate" hreflang="es" href="{canonical}"><link rel="alternate" hreflang="x-default" href="{canonical}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta name="theme-color" content="#16374D">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Advantecnia">
<meta property="og:locale" content="es_ES">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:url" content="{canonical}">
<meta property="og:image" content="{og}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{esc(title)}">
<meta name="twitter:description" content="{esc(desc)}">
<meta name="twitter:image" content="{og}">
<link rel="icon" href="/assets/adv-logo-color.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&amp;display=swap" rel="stylesheet">
<link rel="stylesheet" href="/blog/blog.css">
{extra}
{lds}
<script>document.documentElement.classList.add('js')</script>
<script src="/assets/at.js" defer></script>
</head>
<body>'''


def card(r):
    img = f'<img src="{r["thumb"]}" alt="{esc(r["alt"])}" loading="lazy" decoding="async">' if r['thumb'] else ''
    q = esc((r['titulo'] + ' ' + r['descripcion']).lower())
    return f'''<a class="card" href="/blog/{r['slug']}" data-cat="{r['cat']}" data-q="{q}" data-reveal>
  <div class="card-media">{img}</div>
  <span class="cat">{CATS[r['cat']]}</span>
  <h3>{esc(r['titulo'])}</h3>
  <p>{esc(r['descripcion'])}</p>
  <div class="meta"><time datetime="{r['fecha']}">{fmt_date(r['fecha'])}</time><span>{r['mins']} min de lectura</span></div>
</a>'''


def render_post(fm, rec, recs, top, bottom, cluster):
    slug = fm['slug']; url = f'/blog/{slug}'; canon = DOMAIN + url
    body_html, toc = md_to_html(fm['_body'])
    words = len(re.findall(r'\w+', re.sub(r'<[^>]+>', ' ', body_html))) + len(str(fm['resumen']).split())
    title_seo = fm.get('titulo_seo') or fm['titulo']
    page_title = f"{title_seo} | Advantecnia" if len(title_seo) <= 49 else title_seo
    author = fm.get('autor') or 'Equipo de Advantecnia'
    imgs = rec['_imgs']
    sk = fm['solucion']; sn, sd = SOLS[sk]
    faq = fm['faq']; fuentes = fm.get('fuentes') or []
    upd = fm.get('actualizado')
    # cluster
    cl_box = ''
    if cluster:
        pil, members = cluster
        if fm.get('pilar'):
            items = ''.join(f'<li><a href="/blog/{m["slug"]}">{esc(m["titulo"])}</a></li>' for m in members if m['slug'] != slug)
            cl_box = f'<section class="cluster-box" aria-labelledby="cl-h"><h2 id="cl-h">Más sobre este tema</h2><ul>{items}</ul></section>'
        else:
            cl_box = (f'<aside class="cluster-box"><p class="cat">Guía completa</p><a href="/blog/{pil["slug"]}"><strong>{esc(pil["titulo"])}</strong></a>'
                      '<p>Todo sobre el tema en una sola guía: componentes, normativa, cómo elegir y preguntas frecuentes.</p></aside>')
    toc_items = ''.join(f'<li><a href="#{h}">{esc(t)}</a></li>' for h, t in toc)
    toc_aside = f'<nav class="toc" aria-label="En este artículo"><h2>En este artículo</h2><ol>{toc_items}</ol></nav>' if len(toc) > 1 else ''
    toc_mob = f'<details class="toc-mobile"><summary>En este artículo{ICON["caret"]}</summary><ol>{toc_items}</ol></details>' if len(toc) > 1 else ''
    faq_html = '<section class="post-faq" aria-labelledby="faq-h"><h2 id="faq-h">Preguntas frecuentes</h2>' + ''.join(
        f'<details{" open" if i == 0 else ""}><summary>{esc(q["p"])}{ICON["caret"]}</summary><p>{md_inline(str(q["r"]))}</p></details>' for i, q in enumerate(faq)) + '</section>'
    src_html = ('<section class="sources" aria-labelledby="src-h"><h2 id="src-h">Fuentes</h2><ol>' + ''.join(
        f'<li><a href="{esc(f["url"])}" target="_blank" rel="noopener">{esc(f["titulo"])}</a></li>' for f in fuentes) + '</ol></section>') if fuentes else ''
    sol_box = f'<a class="sol-box" href="/soluciones#{sk}" data-track="Blog: solución {sn}"><span class="cat">Solución relacionada</span><strong>{sn}</strong><span>{sd}</span><span class="more">Ver la solución{ICON["arrow"]}</span></a>'
    rel_slugs = [s for s in (fm.get('relacionados') or []) if s != slug]
    by = {r['slug']: r for r in recs}
    related = [by[s] for s in rel_slugs if s in by]
    for r in recs:
        if len(related) >= 3: break
        if r['slug'] != slug and r not in related and r['cat'] == rec['cat']:
            related.append(r)
    enc = html.escape(canon, quote=True); tit = re.sub(r'\s+', '%20', html.escape(fm['titulo'], quote=True))
    mentions = [{"@type": "Product", "name": n, "brand": {"@id": ORG_ID}} for n in (fm.get('productos') or [])]
    ld = [{
        "@context": "https://schema.org", "@type": "BlogPosting", "@id": canon + '#articulo', "headline": fm['titulo'][:110], "description": fm['descripcion'],
        "image": [DOMAIN + imgs['og'], DOMAIN + imgs[1600][0]], "datePublished": str(fm['fecha']), "dateModified": str(upd or fm['fecha']),
        "author": {"@type": "Organization", "name": author, "url": DOMAIN + '/empresa'}, "publisher": {"@id": ORG_ID},
        "mainEntityOfPage": canon, "inLanguage": "es", "articleSection": CATS[rec['cat']], "wordCount": words,
        "keywords": ', '.join([fm['keyword']] + list(fm.get('keywords') or [])),
        "about": [{"@type": "Thing", "name": fm['keyword']}], "speakable": {"@type": "SpeakableSpecification", "cssSelector": ["h1", ".answer p"]},
        "isPartOf": {"@type": "Blog", "name": "Blog de Advantecnia", "url": DOMAIN + '/blog'},
        "spatialCoverage": [{"@type": "Place", "name": "España"}, {"@type": "Place", "name": "Latinoamérica"}],
    }, {"@context": "https://schema.org", "@type": "FAQPage", "inLanguage": "es",
        "mainEntity": [{"@type": "Question", "name": q['p'], "acceptedAnswer": {"@type": "Answer", "text": re.sub(r'\[([^\]]+)\]\([^)]+\)', r'\1', str(q['r']))}} for q in faq]},
       {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
           {"@type": "ListItem", "position": 1, "name": "Inicio", "item": DOMAIN + '/'},
           {"@type": "ListItem", "position": 2, "name": "Blog", "item": DOMAIN + '/blog'},
           {"@type": "ListItem", "position": 3, "name": CATS[rec['cat']], "item": DOMAIN + cat_url(rec['cat'])},
           {"@type": "ListItem", "position": 4, "name": fm['titulo'], "item": canon}]}]
    if mentions: ld[0]["mentions"] = mentions
    if fuentes: ld[0]["citation"] = [f['url'] for f in fuentes]
    extra = (f'<meta property="article:published_time" content="{fm["fecha"]}"><meta property="article:modified_time" content="{upd or fm["fecha"]}">'
             f'<meta property="article:section" content="{esc(CATS[rec["cat"]])}"><link rel="preload" as="image" href="{imgs[1600][0]}">')
    h = imgs[1600]
    upd_html = f'<span>Actualizado el <time datetime="{upd}">{fmt_date(upd)}</time></span>' if upd and str(upd) != str(fm['fecha']) else ''
    main = f'''<main id="contenido">
<article>
<header class="post-head">
  <div class="wrap">
    <nav aria-label="Breadcrumb"><ol class="crumbs"><li><a href="/">Inicio</a></li><li><a href="/blog">Blog</a></li><li><a href="{cat_url(rec['cat'])}">{CATS[rec['cat']]}</a></li></ol></nav>
    <div class="inner">
      <a class="cat" href="{cat_url(rec['cat'])}">{CATS[rec['cat']]}</a>
      <h1>{esc(fm['titulo'])}</h1>
      <p class="lead">{esc(fm['descripcion'])}</p>
      <div class="meta"><span>Por <span class="who">{esc(author)}</span></span><time datetime="{fm['fecha']}">{fmt_date(fm['fecha'])}</time>{upd_html}<span>{rec['mins']} min de lectura</span></div>
    </div>
    <figure class="hero-img"><img src="{h[0]}" alt="{esc(fm.get('imagen_alt') or fm['titulo'])}" width="{h[1]}" height="{h[2]}" fetchpriority="high"></figure>
  </div>
</header>
<div class="wrap post-layout">
  <div>
    {toc_mob}
    <section class="answer" aria-label="Respuesta rápida"><h2>En pocas palabras</h2><p>{md_inline(str(fm['resumen']))}</p></section>
    {cl_box if not fm.get('pilar') else ''}
    <div class="prose">
{body_html}
    </div>
    {faq_html}
    {cl_box if fm.get('pilar') else ''}
    {src_html}
    {sol_box}
    <div class="share"><p>Compartir</p>
      <a href="https://www.linkedin.com/sharing/share-offsite/?url={enc}" target="_blank" rel="noopener" aria-label="LinkedIn">{ICON['linkedin']}</a>
      <a href="https://twitter.com/intent/tweet?url={enc}&amp;text={tit}" target="_blank" rel="noopener" aria-label="X">{ICON['x']}</a>
      <a href="mailto:?subject={tit}&amp;body={enc}" aria-label="Email">{ICON['mail']}</a>
      <button type="button" data-copy="{canon}" aria-label="Copiar enlace">{ICON['link']}</button>
      <span class="copied" aria-live="polite" data-msg="Enlace copiado"></span>
    </div>
    <div class="author-box"><span class="av" aria-hidden="true">A</span><p><strong>{esc(author)}</strong>Ingenieros y especialistas de Advantecnia, fabricante español con más de 20 años desarrollando sistemas de llamada paciente-enfermera para hospitales y residencias en España y Latinoamérica.</p></div>
  </div>
  <aside class="aside"><div class="aside-inner">
    {toc_aside}
    {sol_box.replace('class="sol-box"', 'class="sol-box sol-aside"')}
    <div class="aside-cta"><h2>¿Quieres aplicarlo en tu centro?</h2><p>Un asesor experto analiza tu hospital sin compromiso.</p><a class="btn" href="/#auditoria" data-track="Blog: lateral asesor">Hablar con un asesor experto</a></div>
  </div></aside>
</div>
</article>
<section class="related" aria-labelledby="rel-h">
  <div class="wrap">
    <h2 id="rel-h">Sigue leyendo</h2>
    <div class="grid">{''.join(card(r) for r in related[:3])}</div>
    <a class="btn btn-ghost all" href="/blog">Ver todos los artículos</a>
  </div>
</section>
</main>'''
    return head(page_title, fm['descripcion'], canon, DOMAIN + imgs['og'], ld, extra) + top + main + bottom


# ---------------------------------------------------------------- Regeneración de páginas dependientes

def replace_between(s, start, end, new, include_start=False):
    i = s.index(start); j = s.index(end, i + len(start))
    a = i if include_start else i + len(start)
    return s[:a] + new + s[j:]


def build_index(recs):
    p = os.path.join(BLOG, 'index.html'); s = open(p, encoding='utf-8').read()
    feat, rest = recs[0], recs[1:]
    fh = feat['hero'] or feat['thumb']; w, h = img_size(fh)
    featured = f'''<section class="featured" aria-label="Destacado">
  <div class="wrap">
    <a class="feat-card" href="/blog/{feat['slug']}">
      <div class="feat-media"><img src="{fh}" alt="{esc(feat['alt'])}" width="{w}" height="{h}" fetchpriority="high"></div>
      <div class="feat-body">
        <span class="cat">{CATS[feat['cat']]}</span>
        <h2>{esc(feat['titulo'])}</h2>
        <p>{esc(feat['descripcion'])}</p>
        <div class="meta"><time datetime="{feat['fecha']}">{fmt_date(feat['fecha'])}</time><span>{feat['mins']} min de lectura</span></div>
        <span class="more">Leer artículo{ICON['arrow']}</span>
      </div>
    </a>
  </div>
</section>
'''
    s = replace_between(s, '<section class="featured"', '<section class="listing"', featured, include_start=True)
    counts = {k: sum(1 for r in recs if r['cat'] == k) for k in CATS}
    chips = f'<a class="chip" href="/blog" data-filter="all" aria-pressed="true">Todos<span>{len(recs)}</span></a>' + ''.join(
        f'<a class="chip" href="{cat_url(k)}" data-filter="{k}" aria-pressed="false">{CATS[k]}<span>{counts[k]}</span></a>' for k in CATS if counts[k])
    filters = f'<div class="chips" role="group" aria-label="Categorías">{chips}</div><p class="count" aria-live="polite" data-one="artículo" data-many="artículos"><span>{len(rest)}</span> artículos</p>'
    s = replace_between(s, '<div class="filters">', '</div>\n    <div class="grid" id="grid">', filters)
    s = replace_between(s, '<div class="grid" id="grid">\n', '\n    </div>\n    <div class="empty"', '\n'.join(card(r) for r in rest))
    s = re.sub(r'<link rel="preload" as="image" href="[^"]+">', f'<link rel="preload" as="image" href="{fh}">', s, count=1)
    ld = re.search(r'<script type="application/ld\+json">(\{"@context": "https://schema.org", "@type": "Blog".*?)</script>', s)
    if ld:
        j = json.loads(ld.group(1))
        j['blogPost'] = [{"@type": "BlogPosting", "headline": r['titulo'], "url": f"{DOMAIN}/blog/{r['slug']}", "datePublished": r['fecha']} for r in recs[:20]]
        s = s.replace(ld.group(1), json.dumps(j, ensure_ascii=False))
    open(p, 'w', encoding='utf-8').write(s)


def build_categories(recs):
    for k, sl in CAT_SLUG.items():
        p = os.path.join(BLOG, 'categoria', sl, 'index.html')
        if not os.path.exists(p):
            continue
        items = [r for r in recs if r['cat'] == k]
        s = open(p, encoding='utf-8').read()
        s = replace_between(s, '<div class="grid">\n', '\n</div></div></section>', '\n'.join(card(r) for r in items))
        s = re.sub(r'(<p class="count"[^>]*>)\d+ artículos(</p>)', rf'\g<1>{len(items)} artículos\2', s, count=1)
        ld = re.search(r'<script type="application/ld\+json">(\{"@context": "https://schema.org", "@type": "CollectionPage".*?)</script>', s)
        if ld:
            j = json.loads(ld.group(1))
            j['mainEntity'] = {"@type": "ItemList", "numberOfItems": len(items), "itemListElement": [
                {"@type": "ListItem", "position": i + 1, "url": f"{DOMAIN}/blog/{r['slug']}", "name": r['titulo']} for i, r in enumerate(items)]}
            s = s.replace(ld.group(1), json.dumps(j, ensure_ascii=False))
        open(p, 'w', encoding='utf-8').write(s)


def build_home(recs):
    latest = {}
    for lang, names in (('es', CATS), ('en', CATS_EN)):
        latest[lang] = [{'t': r['titulo'], 'u': f"/blog/{r['slug']}", 'img': r['thumb'], 'alt': r['alt'], 'c': names[r['cat']],
                         'd': fmt_date(r['fecha'], lang == 'en'), 'm': f"{r['mins']} {'min read' if lang == 'en' else 'min de lectura'}"} for r in recs[:3]]
    json.dump(latest, open(os.path.join(BLOG, 'latest.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    p = os.path.join(ROOT, 'index.html'); s = open(p, encoding='utf-8').read()
    s, n = re.subn(r'Component\.BLOG = \{.*?\};\n', lambda m: 'Component.BLOG = ' + json.dumps(latest, ensure_ascii=False) + ';\n', s, count=1, flags=re.S)
    if n: open(p, 'w', encoding='utf-8').write(s)


def build_sitemap(recs):
    p = os.path.join(ROOT, 'sitemap.xml'); s = open(p, encoding='utf-8').read()
    urls = re.findall(r'  <url>.*?</url>', s, re.S)
    keep = [u for u in urls if not re.search(r'<loc>https://advantecnia\.com/blog/(?!categoria/)[^<]+</loc>', u)]
    today = date.today().isoformat()
    new = []
    for r in recs:
        imgs = f'<image:image><image:loc>{DOMAIN}{r["hero"] or r["thumb"]}</image:loc></image:image>' if (r['hero'] or r['thumb']) else ''
        pr = '0.8' if r.get('pilar') else '0.7'
        new.append(f'  <url><loc>{DOMAIN}/blog/{r["slug"]}</loc><lastmod>{r["actualizado"]}</lastmod><priority>{pr}</priority>{imgs}</url>')
    keep = [re.sub(r'(<loc>https://advantecnia\.com/blog</loc><lastmod>)[^<]+', rf'\g<1>{recs[0]["fecha"]}', u) for u in keep]
    i = s.index('  <url>'); j = s.rindex('</urlset>')
    s = s[:i] + '\n'.join(keep + new) + '\n' + s[j:]
    open(p, 'w', encoding='utf-8').write(s)


def build_llms(recs, md_posts):
    p = os.path.join(ROOT, 'llms-full.txt')
    if os.path.exists(p):
        s = open(p, encoding='utf-8').read()
        block = '## Artículos del blog (español)\n\n' + '\n'.join(f'- [{r["titulo"]}]({DOMAIN}/blog/{r["slug"]}) ({r["fecha"]}): {r["descripcion"]}' for r in recs) + '\n'
        if '## Artículos del blog (español)' in s:
            i = s.index('## Artículos del blog (español)'); j = s.find('\n## ', i + 5)
            s = s[:i] + block + (s[j:] if j > -1 else '')
        else:
            s += '\n' + block
        open(p, 'w', encoding='utf-8').write(s)
    p = os.path.join(ROOT, 'llms.txt')
    if os.path.exists(p):
        s = open(p, encoding='utf-8').read()
        guides = [r for r in recs if r.get('pilar')] + [r for r in recs if r['source'] == 'md' and not r.get('pilar')][:8]
        base = ['como-funciona-un-sistema-de-llamada-paciente-enfermera', 'que-es-la-din-vde-0834', 'llamador-de-enfermeria-en-residencias',
                'llamador-de-enfermeria-inalambrico', 'sistema-de-llamada-en-banos-accesibles', 'inteligencia-artificial-en-hospitales', 'que-es-una-smart-room-en-un-hospital']
        by = {r['slug']: r for r in recs}
        guides += [by[b] for b in base if b in by and by[b] not in guides]
        block = '## Guías destacadas del blog\n' + '\n'.join(f'- [{r["titulo"]}]({DOMAIN}/blog/{r["slug"]}): {r["descripcion"]}' for r in guides[:16]) + '\n\n'
        if '## Guías destacadas del blog' in s:
            i = s.index('## Guías destacadas del blog'); j = s.find('## ', i + 5)
            s = s[:i] + block + (s[j:] if j > -1 else '')
        open(p, 'w', encoding='utf-8').write(s)


def apply_legacy_seo(clusters=None):
    """Mejoras sobre artículos antiguos: título/descripcion de content/legacy_seo.yaml y, si se pasan clusters, la caja del cluster."""
    p = os.path.join(ROOT, 'content', 'legacy_seo.yaml')
    conf = yaml.safe_load(open(p, encoding='utf-8')) if os.path.exists(p) else {}
    pillar_of = {}
    for pil, members in (clusters or {}).values():
        for m in members:
            if m['source'] == 'legacy':
                pillar_of[m['slug']] = pil
    for slug in (set(pillar_of) if clusters is not None else set(conf)):
        f = os.path.join(BLOG, slug, 'index.html')
        if not os.path.exists(f):
            continue
        s = open(f, encoding='utf-8').read()
        c = (conf.get(slug) or {}) if clusters is None else {}
        if c.get('titulo_seo'):
            t = c['titulo_seo']; t = f'{t} | Advantecnia' if len(t) <= 49 else t
            s = re.sub(r'<title>[^<]*</title>', f'<title>{esc(t)}</title>', s, count=1)
            s = re.sub(r'(<meta property="og:title" content=")[^"]*', rf'\g<1>{esc(t)}', s, count=1)
            s = re.sub(r'(<meta name="twitter:title" content=")[^"]*', rf'\g<1>{esc(t)}', s, count=1)
        if c.get('descripcion'):
            d = esc(c['descripcion'])
            for pat in (r'(<meta name="description" content=")[^"]*', r'(<meta property="og:description" content=")[^"]*', r'(<meta name="twitter:description" content=")[^"]*'):
                s = re.sub(pat, lambda m: m.group(1) + d, s, count=1)
            s = re.sub(r'(<p class="lead">)[^<]*(</p>)', lambda m: m.group(1) + d + m.group(2), s, count=1)
            s = re.sub(r'("@type": "BlogPosting", "headline": "[^"]*", "description": ")((?:[^"\\]|\\.)*)', lambda m: m.group(1) + json.dumps(c['descripcion'], ensure_ascii=False)[1:-1], s, count=1)
        if clusters is not None:
            s = re.sub(r'<!--cluster-->.*?<!--/cluster-->', '', s, flags=re.S)
        if slug in pillar_of:
            pil = pillar_of[slug]
            box = (f'<!--cluster--><aside class="cluster-box"><p class="cat">Guía completa</p><a href="/blog/{pil["slug"]}"><strong>{esc(pil["titulo"])}</strong></a>'
                   '<p>Componentes, normativa, cómo elegir y preguntas frecuentes, en España y Latinoamérica.</p></aside><!--/cluster-->')
            s = s.replace('<div class="prose">', box + '<div class="prose">', 1)
        open(f, 'w', encoding='utf-8').write(s)


# ---------------------------------------------------------------- Principal

def main():
    check = '--check' in sys.argv
    today = date.today().isoformat()
    md_posts = load_md()
    errors = {}
    for fm in md_posts:
        e = validate(fm, today)
        if e: errors[fm['_file']] = e
    if errors:
        for f, e in errors.items():
            print(f'✗ {f}:'); [print('   -', x) for x in e]
        sys.exit(1)
    print(f'✓ {len(md_posts)} artículos en Markdown validados')
    if check:
        return
    # los programados para el futuro no se publican todavía
    live = [fm for fm in md_posts if str(fm['fecha']) <= today and not fm.get('borrador')]
    md_slugs = {fm['slug'] for fm in live}
    apply_legacy_seo()  # títulos y descripciones antes de leer los artículos
    recs = []
    for d in sorted(os.listdir(BLOG)):
        f = os.path.join(BLOG, d, 'index.html')
        if d in ('categoria', 'img', 'og') or d in md_slugs or not os.path.exists(f):
            continue
        s = open(f, encoding='utf-8').read()
        if '<meta name="generator" content="blog_engine">' in s:
            continue  # artículo del motor retirado o pasado a borrador: se ignora
        r = legacy_record(d, s)
        if r: recs.append(r)
    for fm in live:
        imgs = make_images(fm['slug'], fm['imagen'])
        words = len(fm['_body'].split()) + len(str(fm['resumen']).split()) + sum(len(str(q['r']).split()) for q in fm['faq'])
        recs.append({'slug': fm['slug'], 'titulo': fm['titulo'], 'descripcion': fm['descripcion'], 'fecha': str(fm['fecha']),
                     'actualizado': str(fm.get('actualizado') or fm['fecha']), 'cat': fm['categoria'], 'mins': max(1, math.ceil(words / 220)),
                     'thumb': imgs[720][0], 'hero': imgs[1600][0], 'alt': fm.get('imagen_alt') or fm['titulo'], 'source': 'md',
                     'pilar': bool(fm.get('pilar')), 'cluster': fm.get('cluster'), '_imgs': imgs, '_fm': fm})
    recs.sort(key=lambda r: (r['fecha'], r['source'] == 'md'), reverse=True)
    by = {r['slug']: r for r in recs}
    # clusters: pilar + satélites (artículos nuevos con el mismo cluster y antiguos listados en "satelites")
    clusters = {}
    for r in recs:
        if r.get('pilar') and r.get('cluster'):
            fm = r['_fm']
            members = [x for x in recs if x.get('cluster') == r['cluster']] + [by[s] for s in (fm.get('satelites') or []) if s in by]
            clusters[r['cluster']] = (r, members)
    top, bottom = shell()
    for r in recs:
        if r['source'] != 'md':
            continue
        fm = r['_fm']
        cl = clusters.get(fm.get('cluster'))
        out = render_post(fm, r, recs, top, bottom, cl)
        out = out.replace('<meta name="robots"', '<meta name="generator" content="blog_engine">\n<meta name="robots"', 1)
        os.makedirs(os.path.join(BLOG, fm['slug']), exist_ok=True)
        open(os.path.join(BLOG, fm['slug'], 'index.html'), 'w', encoding='utf-8').write(out)
    apply_legacy_seo(clusters)  # caja de la guía en los satélites antiguos
    build_index(recs); build_categories(recs); build_home(recs); build_sitemap(recs); build_llms(recs, live)
    pending = sorted(str(fm['fecha']) + ' ' + fm['slug'] for fm in md_posts if fm not in live)
    print(f'✓ Publicados {len(live)} artículos del motor; blog con {len(recs)} artículos en total')
    if pending: print('  Programados (no publicados aún):', ', '.join(pending))


if __name__ == '__main__':
    main()
