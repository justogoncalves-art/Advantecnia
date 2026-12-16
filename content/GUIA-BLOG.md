# Guía del blog de Advantecnia (SEO y GEO)

Esta guía la sigue cualquiera que escriba un artículo, persona o agente. El blog es el canal principal de captación: no hay campañas de pago, así que cada artículo tiene que posicionar en Google (España y Latinoamérica) y ser citable por buscadores con IA (Google AI Overviews y AI Mode, ChatGPT, Perplexity, Gemini, Claude).

## 1. Cómo se publica

1. Elige el primer tema con estado `pendiente` en `content/calendario-editorial.md`.
2. Crea `content/blog/<slug>.md` con el bloque de datos (ver plantilla abajo) y el texto en Markdown.
3. Ejecuta `python3 _tools/blog_engine.py --check` y corrige lo que diga. Luego `python3 _tools/blog_engine.py`.
4. Revisa el HTML generado en `blog/<slug>/index.html` (o abre la página con un servidor local).
5. Marca el tema como `publicado` en el calendario, con la fecha.
6. Commit con el mensaje `Blog: <título>` y push a `main`. Vercel despliega solo.

El motor regenera el índice del blog, las categorías, la portada, `sitemap.xml`, `llms.txt` y `llms-full.txt`, y enlaza el cluster. Nunca edites a mano esos archivos ni el HTML de un artículo del motor: cambia el `.md` y vuelve a ejecutar.

Un artículo con `fecha` futura o `borrador: true` no se publica hasta esa fecha.

## 2. Plantilla

```markdown
---
titulo: "Título visible (H1), con la keyword al principio"
titulo_seo: "Máx. 60 caracteres si el título es largo"
descripcion: "120-160 caracteres. Keyword + beneficio. Sin comillas dobles dentro."
fecha: 2026-12-20
categoria: asistencial            # asistencial | seguridad | gestion
autor: "Equipo de Advantecnia"
keyword: "keyword principal"
keywords: ["variante España", "variante Latinoamérica", "sinónimo", "pregunta"]
imagen: "/ruta/a/una/imagen/del/repositorio.webp"
imagen_alt: "Descripción real de lo que se ve en la imagen"
solucion: smartroom               # smartroom | smartsense | smartflow | smartcore
productos: ["AdvantCare", "Connect.IA"]
cluster: llamada-paciente-enfermera
relacionados: [slug-1, slug-2, slug-3]
resumen: "Respuesta directa de 40-70 palabras a la pregunta principal. Es lo primero que lee el usuario y lo que más citan los buscadores con IA."
faq:
  - p: "¿Pregunta tal y como la busca la gente?"
    r: "Respuesta completa de 30-60 palabras que se entienda sin leer el resto."
fuentes:
  - titulo: "Nombre de la fuente oficial o estudio"
    url: "https://..."
---
## Primer H2 en forma de pregunta o con la keyword

Texto...
```

## 3. Reglas de contenido

**Estructura (para SEO y para que la IA pueda citar):**
- El `resumen` responde la pregunta principal en 40-70 palabras. Frase tipo "Un X es…".
- Cada H2 empieza con 1-2 frases que responden directamente lo que promete el encabezado.
- H2 en forma de pregunta cuando encaje ("¿Cómo funciona…?", "¿Qué norma aplica…?").
- Párrafos de 2-4 frases. Al menos una lista y una tabla por artículo.
- 4-6 preguntas frecuentes reales (las que aparecen en "Otras preguntas de los usuarios" de Google).
- Extensión: satélite 900-1.500 palabras; pilar más de 2.000.

**Palabras clave en España y Latinoamérica:**
- Usa la keyword principal en el título, el resumen, el primer H2 y la descripción.
- Incluye siempre las variantes de Latinoamérica: "sistema de llamado de enfermería", "llamado paciente-enfermera", "timbre de enfermería", "llamador de enfermeras". En España: "sistema de llamada paciente-enfermera", "llamador de enfermería", "timbre hospitalario".
- Una sola keyword principal por artículo. Antes de escribir, comprueba en el calendario que no la usa otro (canibalización).

**Enlaces internos (obligatorios, el motor los comprueba):**
- Mínimo 3 enlaces internos dentro del texto, con texto descriptivo (nunca "aquí" o "pincha").
- Siempre un enlace al pilar del cluster: `/blog/sistema-de-llamada-paciente-enfermera-guia`.
- Uno a `/soluciones#<familia>` y, si encaja, a `/proyectos` o `/preguntas-frecuentes`.
- Después de publicar, si el artículo nuevo completa a uno anterior del motor, añade el enlace en ese `.md` y vuelve a ejecutar.

**Fuentes y datos (E-E-A-T):**
- Toda cifra externa lleva su fuente en `fuentes` (organismo oficial, norma, estudio). Si no encuentras fuente, no pongas la cifra.
- Nunca inventes estadísticas, normas, artículos de leyes, precios ni casos de clientes.
- Normativa de Latinoamérica: cita solo lo que hayas comprobado en la fuente oficial; si no, recomienda revisarla con el proyectista.

**Voz de la marca (CLAUDE.md):** tú al lector, nosotros como empresa. Sin guiones largos (—), sin exclamaciones, sin frases de relleno ("en el mundo actual", "es importante destacar"). Español neutro que se entienda en España y Latinoamérica.

## 4. Datos de Advantecnia que puedes usar (comprobados)

- Fabricante español, marca de ACE Business Group. Más de 400 hospitales, más de 30.000 habitaciones digitalizadas, más de 20 años, más de 10 millones de usuarios al año.
- Certificaciones: ISO 9001:2015; UL Hospital Signaling and Nurse Call Equipment (expediente E480716); marcado CE.
- **AdvantCare:** llamada paciente-enfermera con avisos rápidos, priorizados y trazables en consolas, móviles y paneles de pasillo. Mecanismos modulares 45×45 y 80×80, pulsadores de cama y pera, PoE o inalámbrico, protección antibacteriana. Consola de enfermería VoIP, app móvil Notifcare, consola web y Vidiwall (pantallas de pasillo con prioridad de alarmas).
- **AdvantSOS:** alarma para baños asistidos y SOS. **AdvantCall:** intercomunicación VoIP.
- **Connect.IA:** inteligencia artificial propia. Clasifica cada llamada por urgencia y la dirige a la persona adecuada; filtra falsas alarmas. Con el Servidor MQTT, más de 200 interfaces (accesos, cámaras, RTLS, caídas, incendios, BMS, otros sistemas de llamada como Tunstall, Televic o Austco).
- **NurIA:** agente IA hospitalario. Ayuda, acompaña y se comunica con los profesionales.
- **SmartSense:** SmartEye (detección de caídas con sensor óptico, una cámara en el techo; posición en cama o silla), SmartBlanket (sensor bajo el colchón: frecuencia cardíaca y respiratoria, movimiento, presencia, predicción de salida de cama, sueño, temperatura, humedad, CO₂ y TVOC; WiFi o 4G; respuesta en 1-3 s) y SmartTrack (localización de bebés, personas y activos del hospital).
- La monitorización tiene fines de observación; no está destinada al diagnóstico ni al tratamiento. Dilo cuando hables de señales vitales.
- Proyectos: Gregorio Marañón e Isabel Zendal (Madrid) con nuestro sistema de llamada; Hospital de Salamanca con AdvantCall e intercomunicación; Latinoamérica: Cedimat (República Dominicana), Ciudad de la Salud y Centro Médico Caribe (Panamá), Clínica BUPA Santiago (Chile), Omni Hospital y Hospital de Machala (Ecuador), Hospital de la Policía (Perú), hospitales en Bolivia y México. No digas qué sistema se instaló en los de Latinoamérica.
- Contacto: info@advantecnia.com, +34 637 49 57 57.

## 5. Imágenes

Usa imágenes que ya estén en el repositorio (`assets/img/` o `blog/img/<slug>/`) y que muestren de verdad el tema. El motor genera la destacada en WebP (1600 y 720 px) y la imagen para redes (1200×630). Escribe un `imagen_alt` que describa lo que se ve. No repitas la misma imagen destacada en dos artículos seguidos.

## 6. Comprobación antes de publicar

- [ ] `--check` sin errores.
- [ ] Keyword en título, resumen, primer H2 y descripción. Variante de Latinoamérica presente.
- [ ] Al menos 3 enlaces internos y el del pilar.
- [ ] Cada cifra externa con su fuente. Ningún dato de producto fuera de la sección 4.
- [ ] Sin guiones largos ni exclamaciones.
- [ ] Calendario actualizado.
