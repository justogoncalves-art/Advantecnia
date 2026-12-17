# Auditoría SEO y GEO · advantecnia.com

Fecha: 17-12-2026 · Alcance: las 87 URL del sitemap (73 en español, 14 en inglés), la home renderizada y sin renderizar, cabeceras, robots, llms.txt, datos estructurados, rendimiento de laboratorio y presencia de la marca en buscadores e IA.

## Veredicto

**Puntuación SEO global: 64/100.** El blog y las páginas estáticas están bien construidos: responden en 150 ms, tienen datos estructurados sin errores y el cluster de llamada paciente-enfermera es sólido. Dos fallos estructurales frenan todo lo demás:

1. **Toda la web declara como dirección oficial `advantecnia.com`, pero ese dominio redirige a `www.advantecnia.com`.** Canonicals, sitemap, hreflang, og:url, JSON-LD y robots.txt señalan a URLs que no responden con 200. Google tiene que adivinar cuál es la buena.
2. **La home solo existe de verdad con JavaScript.** Los rastreadores que no ejecutan JS (GPTBot, ClaudeBot, PerplexityBot y la primera pasada de Google) ven 6 H1, enlaces del tipo `{{ hrefs.sol }}` y solo 7 enlaces internos reales. Es la página con más autoridad y la que peor se lee.

A esto se suma un problema de entidad: fuera de la web, "Advantecnia" casi no existe. "Connect.IA" no aparece en ningún sitio externo, y las IA no pueden citar como líder en IA hospitalaria a una marca de la que no encuentran nada.

## Cobertura y límites

| Fuente | Estado |
|---|---|
| Rastreo de las 87 URL del sitemap (www y apex) | Hecho con scripts propios (curl + Python) |
| Render de la home y móvil | Playwright/Chromium, 1440 px y Moto G4 simulado |
| Core Web Vitals | **Solo laboratorio.** Sin datos de campo (CrUX/Search Console no conectados) |
| Volúmenes de búsqueda | **No medidos.** Sin Ahrefs, Semrush ni Search Console; las oportunidades se ordenan por intención y competencia observada |
| Backlinks | No medidos |
| Presencia en IA | Aproximada con 6 búsquedas web (17-12-2026); no es una prueba directa en ChatGPT o Perplexity |

Los scripts de la skill claude-seo no pudieron ejecutarse (el proxy de este entorno los bloquea), así que se aplicaron sus mismas categorías y pesos con herramientas propias.

## Puntuación por categoría

| Categoría | Peso | Nota | Aporta |
|---|---|---|---|
| SEO técnico | 22 % | 55 | 12,1 |
| Calidad de contenido | 23 % | 68 | 15,6 |
| On-page | 20 % | 65 | 13,0 |
| Datos estructurados | 10 % | 80 | 8,0 |
| Rendimiento (CWV) | 10 % | 60 | 6,0 |
| Preparación para buscadores con IA | 10 % | 55 | 5,5 |
| Imágenes | 5 % | 75 | 3,8 |
| **Total** | | | **64** |

---

## Incidencias

### Críticas (arreglar esta semana)

**C1. Dominio oficial incoherente (apex frente a www)**
- Evidencia: `https://advantecnia.com/` responde 308 → `https://www.advantecnia.com/`. Las 87 `<loc>` del sitemap, todos los `canonical`, `hreflang`, `og:url`, los `@id`/`url` del JSON-LD y la línea `Sitemap:` de robots.txt usan el apex.
- Efecto: cada señal apunta a una redirección. Hay cadenas de hasta 3 saltos en URLs antiguas de WordPress (apex → www → quitar barra final → redirección WP). Ejemplo: `/?p=soluciones` termina en `/soluciones?p=soluciones`.
- Solución (5 minutos, sin tocar código): en Vercel → Settings → Domains, marca `advantecnia.com` como dominio principal y haz que `www` redirija a él. Así todas las URLs del código pasan a ser correctas. La alternativa (cambiar todo a www) obliga a regenerar web, sitemap y llms.
- Comprobación: `curl -sI https://advantecnia.com/blog` debe dar 200 y `curl -sI https://www.advantecnia.com/blog` debe dar 308 al apex.

**C2. La home sin JavaScript está rota para buscadores e IA**
- Evidencia en el HTML que se descarga (441 KB):
  - enlaces con huecos de plantilla: `href="{{ hrefs.sol }}"`, `{{ hrefs.proy }}`, `{{ hrefs.home }}`, `{{ hrefs.emp }}`, `{{ blogHref }}` ×3, `{{ faqHref }}`, `{{ b.u }}`, `src="{{ b.img }}"`;
  - 6 H1: "La inteligencia que lleva tu hospital al siguiente nivel.", "Quiénes Somos", "Una inteligencia, cuatro familias…", "Hospitales que ya dieron el salto.", "{{ fichaNombre }}" y "{{ legalTitle }}";
  - el contenido de las vistas internas (soluciones, proyectos, empresa, legal) duplica el de las páginas estáticas.
- Efecto: Google acaba renderizando, pero tarde. Las IA que leen HTML sin ejecutar JS ven una página confusa y apenas descubren el resto de la web desde la home.
- Solución: la home tiene que llegar ya renderizada (como ya se hace con /soluciones y /empresa): un solo H1, enlaces `<a href>` reales y solo el contenido de la home. Las demás vistas, a sus páginas estáticas. Es el núcleo del rediseño (ver el prompt para Claude Design).

### Altas (arreglar en 1-2 semanas)

**A1. Peso de la home en móvil: 22,9 MB**
- El vídeo `assets/video/hospital-atrio.mp4` pesa 10,6 MB y carga en móvil.
- `connectia-logo.png` pesa 158 KB y `connectia-logo-reverse.png` 102 KB (PNG de 1133×264 que deberían ser SVG).
- Unas 20 imágenes sin `loading="lazy"`.
- `support.js` (69 KB) se sirve con `cache-control: max-age=0`.
- Medido en laboratorio (Moto G4, CPU ×4, ~1,6 Mbps): LCP 2,9 s, carga completa 10,3 s. En escritorio, LCP 1,4 s con 12,4 MB.
- Solución:
  - vídeo a 2-3 MB (H.264 o AV1, 720p, sin audio) con `poster` y `preload="none"`, o no cargarlo en móvil;
  - logos en SVG;
  - `loading="lazy"` y `decoding="async"` en todo lo que no se ve al abrir;
  - caché larga con nombre versionado para `support.js`.

**A2. /en/blog da 404**
- Las 14 páginas en inglés enlazan "Blog" a la página en español. Hay que crear un índice en inglés (aunque sea corto) o dejar de enlazarlo desde el menú inglés.

**A3. Entidad de marca débil fuera de la web**
- En la búsqueda "Advantecnia" salen sobre todo fichas de directorio (healthmanagement.org, ACE Business Group) que hablan de "AdvantCall" desde 2003. Hay confusión con Advantec, Advantech y Siemens Advanta.
- "Connect.IA" no aparece en ninguna fuente externa.
- `sameAs` del Organization solo incluye LinkedIn.
- Solución en el plan de acción, fase 3: Wikidata, YouTube, Google Business Profile, ficha corregida en directorios, notas de prensa y ferias.

**A4. Ninguna presencia en búsquedas de categoría**
- En "sistema de llamada paciente enfermera", "llamado de enfermería hospital" y "sensor de cama hospital" dominan:
  - Ibernex (y su distribuidor syscom.mx en México);
  - Fonestar, Ámbar, Tunstall/Neat, Fanvil y Honeywell;
  - Siemens QUMEA en sensores.
- Advantecnia no aparece. El cluster del blog está bien planteado pero es reciente; necesita tiempo, enlaces externos y páginas de producto que conviertan.

### Medias (este mes)

| # | Incidencia | URLs | Solución |
|---|---|---|---|
| M1 | Títulos de más de 60 caracteres | /empresa (65), /en/proyectos/amas (65), sistema-de-llamado-de-enfermeria-latinoamerica (63), que-es-la-din-vde-0834 (63), llamador-de-enfermeria-inalambrico (63), que-es-un-control-de-acceso (62), que-es-la-comunicacion-asistencial (62) | Acortar en `content/legacy_seo.yaml` o en el frontmatter |
| M2 | Títulos de menos de 30 caracteres | tipos-de-ntp, telecuidado, megafonia-ip | Añadir la keyword y el beneficio |
| M3 | Descripciones fuera de 120-160 caracteres | /soluciones (165), /preguntas-frecuentes (166), proyectos Virgen de la Vega y Montalvos (~106), categorías (91 y 103), varios artículos antiguos (110-119) | Reescribir |
| M4 | Descripciones duplicadas | Fichas de proyecto ES y EN (la versión inglesa usa la descripción en español). Dos artículos antiguos ("Las nuevas tecnologías en hoteles…", "¿Has oído hablar del sistema robótico Da Vinci?…") | Traducir y diferenciar |
| M5 | Páginas con poco contenido | Fichas de proyecto (270-320 palabras), /empresa (303), categoría gestión (63) | Ampliar los casos con problema, solución, productos, cifras verificadas y foto. Unir o no indexar la categoría |
| M6 | Sin datos estructurados de producto por producto | /soluciones tiene 4 `Product` y 2 `SoftwareApplication` en una sola página | Una página por producto con su `Product` o `SoftwareApplication` |
| M7 | Autor genérico | Los artículos firman como Organization "Equipo de Advantecnia" | Firmar con una persona real (ingeniero o responsable de producto), con página de autor y LinkedIn: es la señal E-E-A-T que más pesa en salud |
| M8 | Cabeceras de seguridad incompletas | Faltan `Content-Security-Policy` y `X-Frame-Options` (sí hay HSTS, nosniff y referrer-policy) | Añadirlas en `vercel.json` |

### Bajas

- 54 artículos antiguos solo en español sin `hreflang`. Es correcto que no lo tengan si no hay traducción; no hay que hacer nada.
- 1 imagen sin `alt` de 829.
- La EN DICT de la home tiene 3 claves duplicadas, sin efecto visible.

## Lo que ya funciona

- Las 87 URL responden 200 en www, con una respuesta mediana de 147 ms.
- Datos estructurados sin errores de sintaxis:

| Tipo | Páginas |
|---|---|
| BreadcrumbList | 86 |
| BlogPosting | 54 |
| FAQPage | 41 |
| WebPage | 22 |
| CollectionPage | 5 |
| Organization | 3, con certificaciones UL E480716, ISO 9001:2015 y CE |

- robots.txt abre la web a buscadores y bots de IA, y cierra /dashboard, /api/, /p/ y /baja. /dashboard además envía `noindex`.
- llms.txt y llms-full.txt existen y se regeneran solos.
- Blog con pilar y cluster de llamada paciente-enfermera, preguntas frecuentes, tablas, fuentes citadas y publicación automática cada 4 días.
- CLS ≈ 0 en todas las páginas medidas. Blog, pilar y proyectos con LCP de 0,7-0,8 s.
- Las 153 redirecciones del WordPress antiguo siguen activas.

## Oportunidades de keywords

Sin volúmenes medidos; ordenadas por intención comercial y por lo que se observó en las búsquedas.

| Keyword o tema | Intención | Mercado | Página destino |
|---|---|---|---|
| sistema de llamada paciente enfermera | Comercial | ES | Pilar (existe) + página de producto SmartRoom |
| sistema de llamado de enfermería | Comercial | LATAM | Artículo LATAM (existe) + landing de país |
| llamado de enfermería hospitalario México / Colombia / Chile / Perú | Comercial local | LATAM | Landings por país con normas locales (NOM-016, etc.) |
| detección de caídas hospital con sensor | Comercial | ES + LATAM | Página SmartEye |
| sensor de cama hospital / monitorización de cama | Comercial | ES + LATAM | Página SmartBlanket |
| localización de pacientes y activos hospital (RTLS) | Comercial | ES + LATAM | Página SmartTrack |
| protección de bebés en maternidad / antirrobo de bebés | Comercial | ES + LATAM | Página SmartTrack |
| inteligencia artificial en hospitales / IA para enfermería | Informativa → marca | Global | Página Connect.IA + NurIA y artículo pilar de IA |
| agente IA hospitalario | Informativa nueva, poca competencia | Global | Página NurIA |
| habitación inteligente hospital | Informativa | ES | Página SmartRoom (artículo antiguo existe) |
| pliego técnico llamada enfermera | Profesional | ES + LATAM | Artículo publicado el 17-12 |
| alternativa a Ibernex / comparativa sistemas llamada enfermera | Comercial | ES | Comparativa honesta por criterios |
| norma DIN VDE 0834 | Profesional | ES | Artículo existente (acortar título) |
| UL 1069 llamada enfermera | Profesional | LATAM / EE. UU. | Artículo nuevo; la certificación UL E480716 es un diferencial |

**Preguntas que hay que responder en la web:** qué es un sistema de llamada paciente-enfermera y cuánto cuesta (orientativo, sin precios), qué norma lo regula en cada país, si es mejor cableado o inalámbrico, cómo se integra con la HCE, cómo detecta caídas, si las cámaras respetan la privacidad, qué hace una IA en una planta de hospitalización, y cuánto tarda la instalación en un hospital en funcionamiento.

## Competencia observada

| Competidor | Dónde gana | Hueco para Advantecnia |
|---|---|---|
| Ibernex (Helpnex) | Domina los resultados en español; distribuidor fuerte en México (syscom.mx); caso público Hospital Nacional Rosales (El Salvador) | IA integrada, ecosistema completo, certificación UL |
| Fonestar / Ámbar | Catálogo y fichas descargables | Contenido técnico más profundo y casos reales |
| Tunstall / Neat, Fanvil, Honeywell | Marca global | Fabricante cercano, soporte en español, personalización |
| Siemens QUMEA | Sensores de radar "sin cámaras" para caídas | Explicar con honestidad el sensor óptico de SmartEye y su privacidad |

## Huecos de contenido

| Tema | Competencia | Advantecnia hoy |
|---|---|---|
| Páginas de producto individuales | Sí | No (todo está en /soluciones) |
| Fichas técnicas en PDF indexables | Sí | No |
| Casos de éxito largos con cifras | Pocos | Fichas cortas |
| Landings por país en LATAM | Distribuidores locales | No |
| IA aplicada a enfermería explicada | Casi nadie | Mencionada, sin página propia |
| Vídeo de demostración (YouTube) | Algunos | No |
| Comparativas y guías de compra | Pocas | Solo en el blog |

## Preparación para buscadores con IA

- **Acceso: bien.** robots.txt permite GPTBot, ClaudeBot, PerplexityBot y Google-Extended, y existe llms.txt.
- **Lectura: mal en la home** (C2) y **bien en blog y páginas estáticas**: el HTML llega completo, con resúmenes de 40-70 palabras, preguntas frecuentes y tablas.
- **Entidad: débil.** Las IA construyen sus respuestas con fuentes que coinciden entre sí. Hoy las únicas fuentes externas son un directorio de 2003 con otro nombre de producto y una línea en Alimarket. Hace falta que la misma descripción ("Advantecnia, fabricante español de sistemas de llamada paciente-enfermera e IA hospitalaria Connect.IA, certificado UL E480716 e ISO 9001:2015, más de 400 hospitales") aparezca idéntica en la web, LinkedIn, Wikidata, Google Business Profile, YouTube, directorios del sector y notas de prensa.
- **Connect.IA y NurIA** no tienen ninguna página propia que una IA pueda citar con una definición clara. Es la mayor oportunidad GEO: un término nuevo que nadie más ocupa.

## Arreglos listos para aplicar

1. **Vercel → Domains:** apex como principal y www con redirección 308. Sin código.
2. **`sameAs` del Organization** (cuando existan los perfiles):
   ```json
   "sameAs": [
     "https://www.linkedin.com/company/advantecnia/",
     "https://www.youtube.com/@advantecnia",
     "https://www.wikidata.org/wiki/QXXXX"
   ]
   ```
   Los perfiles de YouTube y Wikidata están POR CONFIRMAR: no añadas la URL hasta que exista.
3. **Cabeceras en `vercel.json`:** `X-Frame-Options: SAMEORIGIN` y una CSP inicial en modo `Content-Security-Policy-Report-Only` para no romper nada.
4. **Vídeo:**
   ```bash
   ffmpeg -i hospital-atrio.mp4 -vf scale=-2:720 -c:v libx264 -crf 28 -preset slow -an -movflags +faststart hospital-atrio-720.mp4
   ```
5. **Títulos y descripciones:** corregir las URLs de M1-M4 en `content/legacy_seo.yaml` y regenerar con `python3 _tools/blog_engine.py`.

## Fuentes de la parte de competencia y entidad (consultadas el 17-12-2026)

- healthmanagement.org, directorio ACE Business Group International (ficha de Advantecnia)
- alimarket.es: noticia Ibernex y Hospital Nacional Rosales (435202); informe de software hospitalario y geriátrico 2025 (399635)
- syscom.mx, blog sobre sistemas de llamado de enfermería
- honeywell.com, automatización México: sistemas de llamada (Systevo Call Easy)
- siemens.com, QUMEA
- mordorintelligence.com, mercados de nurse call de México y Argentina
