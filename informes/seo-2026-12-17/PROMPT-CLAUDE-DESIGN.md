# Prompt para Claude Design · Rediseño de advantecnia.com

Copia todo lo que hay debajo de la línea y pégalo en Claude Design. Adjunta los logos (`assets/adv-logo-color.svg`, `assets/adv-logo-reverse.svg`, el logo de Connect.IA) y 6-10 fotos reales de producto e instalaciones.

---

## Encargo

Rediseña por completo la web de **Advantecnia** (advantecnia.com). Tiene tres objetivos, por este orden:

1. **Mostrar que Advantecnia es el ecosistema hospitalario con inteligencia artificial integrada.** Connect.IA es el cerebro que gobierna todos los productos, y NurIA es su agente IA para los profesionales. Quien entra tiene que entender en 5 segundos que no vendemos timbres, sino un hospital que piensa.
2. **Potenciar los productos principales**, cada uno con su propia página, para que posicionen y conviertan.
3. **Conseguir la mejor puntuación posible de SEO y GEO** (Google, AI Overviews, ChatGPT, Perplexity, Gemini, Claude). Cada decisión de diseño debe servir a esto: HTML que se lea sin JavaScript, una jerarquía clara y textos que una IA pueda citar tal cual.

## Quién es Advantecnia (datos verificados, no añadas otros)

- Fabricante español de sistemas hospitalarios, marca de ACE Business Group. Más de 20 años.
- Más de 400 hospitales, más de 30.000 habitaciones digitalizadas y más de 10 millones de usuarios al año.
- Certificaciones: ISO 9001:2015; UL Hospital Signaling and Nurse Call Equipment (expediente E480716); marcado CE.
- Proyectos que se pueden nombrar:
  - **España:** Hospital Gregorio Marañón e Isabel Zendal (Madrid) y Hospital de Salamanca.
  - **Latinoamérica:** Cedimat (República Dominicana); Ciudad de la Salud y Centro Médico Caribe (Panamá); Clínica BUPA Santiago (Chile); Omni Hospital y Hospital de Machala (Ecuador); Hospital de la Policía (Perú); hospitales en Bolivia y México. En los de Latinoamérica no digas qué sistema se instaló.
- Mercados: España y Latinoamérica. También Oriente Medio (por eso hay árabe y hebreo).
- Contacto: info@advantecnia.com · +34 637 49 57 57 (teléfono y WhatsApp).

## El ecosistema (estructura de producto)

**Connect.IA, la inteligencia (protagonista de la web)**
- IA propia: clasifica cada llamada por urgencia, la dirige a la persona adecuada y filtra falsas alarmas.
- Con el **Servidor MQTT** integra más de 200 interfaces: accesos, cámaras, RTLS, caídas, incendios, BMS y otros sistemas de llamada como Tunstall, Televic o Austco.
- **NurIA:** agente IA hospitalario. Ayuda, acompaña y se comunica con los profesionales.

**Las cuatro familias (los "sentidos y manos" de Connect.IA)**

| Familia | Qué es | Productos |
|---|---|---|
| **SmartRoom** | La habitación que cuida: llamada paciente-enfermera, comunicación, experiencia y acompañamiento del paciente | **AdvantCare** (llamada paciente-enfermera con avisos priorizados y trazables en consolas, móviles y paneles de pasillo; mecanismos 45×45 y 80×80; PoE o inalámbrico; protección antibacteriana; consola VoIP, app Notifcare, consola web y Vidiwall), AdvantSOS (baños asistidos y SOS) y AdvantCall (intercomunicación VoIP) |
| **SmartSense** | Sensores que ven y sienten lo que pasa | **SmartEye** (detección de caídas con sensor óptico: una cámara en el techo; posición en cama o silla), **SmartBlanket** (sensor bajo el colchón: frecuencia cardíaca y respiratoria, movimiento, presencia, predicción de salida de cama, sueño y ambiente; WiFi o 4G; respuesta en 1-3 s) y **SmartTrack** (localización de bebés, personas y activos del hospital) |
| **SmartFlow** | Operación, seguridad y gestión de todas las áreas del hospital | Turnos, megafonía, accesos y edificio |
| **SmartCore** | La plataforma que lo une todo | Servidor MQTT, más de 200 interfaces y la red que lo sostiene |

Notas obligatorias:
- La monitorización de SmartBlanket tiene fines de observación; no está destinada al diagnóstico ni al tratamiento. Dilo donde se hable de señales vitales.
- SmartEye **sí** usa una cámara (sensor óptico). Nunca escribas "sin cámaras". Explica la privacidad con honestidad: qué se procesa, dónde, quién lo ve.

## Arquitectura de la web nueva

Todas las páginas deben llegar **en HTML completo desde el servidor** (estáticas o prerenderizadas). JavaScript solo mejora: animaciones, selector de idioma, formularios. Sin él, la página tiene que leerse entera.

```
/                                   Home
/connect-ia                         Connect.IA (la IA) — página pilar de IA
/connect-ia/nuria                   NurIA, agente IA hospitalario
/soluciones                         Las cuatro familias (resumen y enlaces)
/soluciones/smartroom               SmartRoom
/soluciones/smartroom/advantcare    AdvantCare, llamada paciente-enfermera (producto estrella SEO)
/soluciones/smartsense              SmartSense
/soluciones/smartsense/smarteye     Detección de caídas
/soluciones/smartsense/smartblanket Sensor de cama
/soluciones/smartsense/smarttrack   Localización de bebés, personas y activos
/soluciones/smartflow               SmartFlow
/soluciones/smartcore               SmartCore + Servidor MQTT + integraciones
/proyectos  y  /proyectos/<caso>    Casos de éxito largos
/latam/mexico, /latam/colombia, /latam/chile, /latam/peru   Landings por país
/empresa                            Quiénes somos, certificaciones, fábrica, equipo
/blog  y  /blog/<slug>              Ya existe (motor propio en Markdown); respetar su URL y su estructura
/preguntas-frecuentes
/contacto
/en/... y equivalentes en los demás idiomas
```

Mantén las URLs que ya existen (/soluciones, /proyectos, /empresa, /blog, /preguntas-frecuentes, /en/...). Las nuevas se suman; no se renombra nada que ya posiciona.

## Home: estructura propuesta

1. **Hero**
   - Un único H1 que diga qué somos y para quién, por ejemplo: "Sistemas de llamada paciente-enfermera con inteligencia artificial para hospitales".
   - Subtítulo con Connect.IA.
   - Dos botones: "Ver Connect.IA en acción" y "Hablar con un experto".
   - Fondo: imagen o vídeo ligero de una planta real. Nada de stock genérico de "IA azul con cerebros".
2. **Barra de confianza:** 400+ hospitales · 30.000+ habitaciones · UL E480716 · ISO 9001:2015 · 20+ años · logos o nombres de hospitales.
3. **"Así piensa Connect.IA"**, la sección clave: una visualización animada del recorrido de una llamada:
   1. el paciente pulsa, o SmartEye detecta una caída, o SmartBlanket detecta una salida de cama;
   2. Connect.IA clasifica la urgencia y descarta la falsa alarma;
   3. el aviso llega a la enfermera adecuada en su móvil y en el Vidiwall;
   4. queda registrado y trazable.

   Tiene que funcionar también como diagrama estático (SVG con texto real) para quien no ejecute JS.
4. **Las cuatro familias** como un sistema que gira alrededor de Connect.IA (no como cuatro tarjetas iguales sueltas), cada una enlazada a su página.
5. **NurIA:** el agente IA que habla con los profesionales. Un ejemplo de conversación realista y claramente ilustrativo.
6. **Integración:** "Funciona con lo que ya tienes": más de 200 interfaces, MQTT, compatible con Tunstall, Televic y Austco. Muestra logos solo si hay permiso; si no, por categorías.
7. **Casos de éxito:** 3 destacados con foto real y resultado.
8. **Preguntas frecuentes** (6-8, con respuestas de 40-60 palabras que empiecen respondiendo).
9. **Últimos artículos del blog** (3).
10. **Llamada final:** auditoría gratuita de la planta ("Te decimos por dónde empezar, gratis"), formulario corto y WhatsApp.

## Plantilla de página de producto

Repite esta estructura en cada producto:

1. H1 con la keyword. Por ejemplo: "AdvantCare: sistema de llamada paciente-enfermera", "SmartEye: detección de caídas en hospitales", "SmartBlanket: sensor de cama hospitalaria", "SmartTrack: localización de bebés, pacientes y activos".
2. **Resumen de 40-70 palabras** justo debajo del H1, que responda qué es y para quién. Es el párrafo que citarán las IA.
3. Cómo lo potencia Connect.IA (un bloque fijo, con el mismo diseño en todos los productos).
4. Cómo funciona (3-5 pasos con ilustración).
5. Especificaciones en tabla HTML real.
6. Dónde se usa (hospitalización, UCI, maternidad, residencias…).
7. Productos relacionados del ecosistema.
8. Caso de éxito relacionado.
9. Preguntas frecuentes (4-6).
10. Descarga de la ficha técnica (PDF) y contacto.

## Página Connect.IA (la más importante para GEO)

- H1: "Connect.IA: la inteligencia artificial que gobierna el hospital".
- Definición citable en la primera frase: "Connect.IA es la inteligencia artificial de Advantecnia que clasifica cada llamada por urgencia, la dirige a la persona adecuada y filtra falsas alarmas, integrando más de 200 sistemas del hospital mediante su Servidor MQTT."
- Secciones:
  - qué decide la IA y qué decide siempre la persona;
  - arquitectura (On-Premise o Cloud);
  - privacidad y seguridad de datos;
  - integraciones;
  - NurIA;
  - preguntas frecuentes.
- Un diagrama de arquitectura en SVG con etiquetas de texto reales.

## Requisitos SEO y GEO que el diseño tiene que cumplir

- **Un solo H1 por página** y una jerarquía H2/H3 lógica. Los H2 se redactan como preguntas o afirmaciones que responden.
- **Enlaces reales** `<a href="/ruta">` en menú, pie, tarjetas y botones de navegación. Nunca botones con JS para navegar.
- **Menú con todas las páginas de producto**: un megamenú con las 4 familias y sus productos, y Connect.IA destacado aparte.
- **Migas de pan** visibles en todas las páginas interiores.
- **Texto real, nunca dentro de imágenes.** Cifras, certificaciones y diagramas en HTML o SVG con `<text>`.
- **Imágenes:** WebP o AVIF con `srcset`, `width`/`height` fijos, `alt` descriptivo y `loading="lazy"` bajo el pliegue. Logos en SVG.
- **Rendimiento en móvil 4G:**
  - LCP < 2,0 s, CLS < 0,05, INP < 200 ms;
  - home de menos de 1,5 MB al abrir;
  - vídeo de fondo de 3 MB como máximo, con `poster`, sin cargarlo en móvil;
  - Manrope autoalojada con `font-display: swap`, solo los pesos 400, 600 y 800.
- **Accesibilidad WCAG 2.2 AA:** contraste ≥ 4,5:1, objetivos táctiles de 44 px, foco visible, `prefers-reduced-motion` respetado en todas las animaciones.
- **Bloques citables:** cada sección empieza con una frase que se entiende sola, con datos concretos (cifras, normas, certificaciones) y sin depender del contexto.
- **Preguntas frecuentes** con respuestas cortas, marcadas con FAQPage.
- **Datos estructurados (JSON-LD)** previstos en el diseño:
  - Organization con certificaciones y `sameAs`, y WebSite en la home;
  - Product o SoftwareApplication en cada producto (Connect.IA y NurIA como SoftwareApplication);
  - BreadcrumbList en todas las interiores;
  - FAQPage donde haya preguntas;
  - Article o BlogPosting en el blog, con autor persona.
- **Autor y E-E-A-T:** espacio para firmas reales (ingeniería, enfermería), página de autor, certificados descargables y foto de la fábrica o del equipo.
- **Dominio único:** todas las URLs absolutas con `https://advantecnia.com` (sin www).
- **Idiomas:** español (principal), inglés, catalán, francés, árabe y hebreo. Diseño compatible con RTL (árabe y hebreo), selector de idioma visible y `hreflang` en todas las versiones. Cada idioma, en su propia URL con HTML completo (`/en/`, `/ca/`, `/fr/`, `/ar/`, `/he/`), no traducido con JS sobre la página española.

## Marca y estilo

- Tipografía: **Manrope**.
- Colores:

| Uso | Color |
|---|---|
| Base, navy | #16374D |
| Acción, teal (botones, enlaces) | #0E8C99 |
| Acento puntual | #A7B42C |
| Texto secundario | #55636E |
| Bordes | #E3E9EA / #CBD9DE |

- Fondos claros con secciones en navy para el bloque de Connect.IA.
- Logos: `adv-logo-color.svg` sobre fondo claro, `adv-logo-reverse.svg` sobre navy.
- Estilo visual: tecnología médica seria, limpia y cálida. Personas reales (enfermeras, pacientes) junto a la tecnología. La IA se representa como flujos de datos y decisiones sobre la planta del hospital, no con robots ni cerebros brillantes. Que no parezca una plantilla genérica de SaaS.
- Movimiento: sobrio y con propósito. Animar el recorrido de la llamada y las conexiones de Connect.IA, no todo lo que se mueve.
- Textos:
  - "tú" al lector y "nosotros" como empresa;
  - **sin guiones largos (—)**;
  - sin exclamaciones (salvo la burbuja de WhatsApp);
  - frases cortas;
  - términos de Latinoamérica cuando toque ("sistema de llamado de enfermería" junto a "llamada paciente-enfermera").

## Restricciones técnicas

- Hosting en **Vercel como sitio estático** con funciones Node en `/api` (12 como máximo en el plan actual, ya todas usadas: no diseñes nada que necesite un backend nuevo).
- Sin framework obligatorio, pero el resultado final tiene que ser HTML estático o prerenderizado. Si usas componentes, que se generen en el build.
- El formulario de contacto envía a `/api/lead` (ya existe) con nombre, email, teléfono, empresa, cargo, mensaje y consentimiento.
- El blog lo genera un motor propio (`_tools/blog_engine.py`) a partir de Markdown. Diseña la plantilla de artículo y del índice del blog para que el motor pueda usarla: cabecera, resumen destacado, índice de contenidos, tablas, preguntas frecuentes, fuentes, artículos relacionados y caja del cluster.
- No muestres precios en ningún sitio.

## Qué entregar

1. El sistema de diseño: tokens, tipografía, componentes (botones, tarjetas de producto, megamenú, migas, tablas, FAQ, bloque Connect.IA, caso de éxito, formulario).
2. Diseños de escritorio (1440 px) y móvil (390 px) de:
   - la home;
   - la página Connect.IA;
   - una familia (SmartSense);
   - un producto (AdvantCare);
   - un caso de éxito;
   - el artículo del blog;
   - la versión árabe (RTL) de la home.
3. La animación del recorrido de la llamada, con su versión estática.
4. Un HTML de la home ya maquetado que cumpla todos los requisitos SEO de arriba, para revisarlo antes de pasar al resto.
