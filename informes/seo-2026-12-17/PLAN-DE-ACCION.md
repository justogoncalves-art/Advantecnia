# Plan de acción SEO y GEO · advantecnia.com

Basado en la auditoría del 17-12-2026 (nota 64/100). Objetivo: 85+ tras el rediseño.

## Semana 1 · Arreglos rápidos

| Prioridad | Tarea | Dónde | Esfuerzo | Desbloquea | Cómo comprobarlo |
|---|---|---|---|---|---|
| Crítica | Dominio principal = `advantecnia.com`; `www` redirige con 308 | Vercel → Domains | 5 min | Que canonicals, sitemap y hreflang sean válidos | `curl -sI https://advantecnia.com/blog` → 200 |
| Crítica | Volver a enviar el sitemap en Google Search Console y Bing Webmaster Tools | Cuentas externas | 15 min | Reindexación | URLs "Enviadas e indexadas" suben en 2-4 semanas |
| Alta | Comprimir el vídeo de la home a 2-3 MB y no cargarlo en móvil | Código | 1 h | LCP móvil | Peso de la home en móvil < 3 MB |
| Alta | Logos de Connect.IA en SVG, `loading="lazy"` en imágenes bajo el pliegue | Código | 1 h | Rendimiento | Menos de 30 peticiones al abrir |
| Alta | Quitar "Blog" del menú en inglés o crear `/en/blog` | Código | 1 h | Sin enlaces a 404 | 0 enlaces a /en/blog rotos |
| Media | Corregir títulos y descripciones (M1-M4 del informe) | `content/legacy_seo.yaml` + motor | 2 h | CTR | Ninguno fuera de rango |
| Media | `X-Frame-Options` y CSP en modo informe | `vercel.json` | 30 min | Seguridad | Cabeceras presentes |

## Semanas 2-8 · Inversiones estratégicas

| Prioridad | Tarea | Dónde | Esfuerzo | Depende de | Indicador |
|---|---|---|---|---|---|
| Crítica | **Rediseño de la home** ya renderizada en HTML: un H1, enlaces reales, solo contenido de la home (ver PROMPT-CLAUDE-DESIGN.md) | Código | 2-3 semanas | Diseño aprobado | La home sin JS tiene 1 H1 y más de 40 enlaces reales |
| Alta | Página propia para Connect.IA y NurIA (qué es, qué hace, arquitectura, privacidad, integración) | Código | 1 semana | Rediseño | Aparece en búsquedas de "agente IA hospitalario" |
| Alta | Una página por producto: SmartRoom, SmartEye, SmartBlanket, SmartTrack, SmartFlow, SmartCore, AdvantCare | Código | 2 semanas | Rediseño | Cada una con `Product` y preguntas frecuentes |
| Alta | Casos de éxito largos (problema, solución, productos, resultados verificados) | Contenido | 1 caso por semana | Datos del cliente con permiso | Fichas de más de 800 palabras |
| Alta | Autor real en el blog (página de autor con LinkedIn) | Contenido + motor | 1 día | Persona que firme | `author` de tipo Person |
| Media | Landings por país: México, Colombia, Chile, Perú (norma local, partners, contacto) | Código + contenido | 1 semana | Contactos locales | Tráfico por país en GSC |
| Media | Fichas técnicas en PDF indexables, enlazadas desde cada producto | Contenido | 1 semana | Fichas actualizadas | PDF indexados |

## Mes 2-3 · Autoridad y entidad (GEO)

| Tarea | Dónde |
|---|---|
| Crear la entidad en Wikidata (empresa, sede, fundación, productos, web oficial) con referencias | Cuenta externa |
| Canal de YouTube con 3-5 vídeos cortos (Connect.IA en acción, SmartEye, instalación en planta) | Cuenta externa |
| Google Business Profile de la sede | Cuenta externa |
| Pedir corrección de la ficha en healthmanagement.org y otros directorios (nombre, productos, web) | Cuentas externas |
| Misma descripción de marca en LinkedIn, directorios, ferias (AEIH) y notas de prensa | Externo |
| Notas de prensa sobre Connect.IA y NurIA en medios del sector (ConSalud, Alimarket, Diario Médico, revistas de ingeniería hospitalaria) | Externo |
| Añadir cada perfil nuevo a `sameAs` del Organization | Código |

## Siempre

- Un artículo cada 4 días (tarea automática activa, próxima publicación el 21-12-2026).
- Revisión mensual de Search Console: consultas con impresiones y CTR bajo → mejorar título y descripción.

## Revisión a los 30 días (17-01-2027)

1. `curl -sI` del apex y de www: el apex da 200 y www redirige.
2. Search Console: páginas indexadas frente a enviadas; errores de canonical "Google eligió otra".
3. La home sin JS: número de H1 y de enlaces internos.
4. Peso de la home en móvil y LCP (PageSpeed Insights, y datos de campo si ya hay).
5. Búsquedas "Advantecnia", "Connect.IA hospital" y "NurIA agente IA": qué fuentes salen.
6. Posición del pilar y del artículo LATAM para sus keywords principales.
