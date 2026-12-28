# CLAUDE.md · Advantecnia Web

Contexto para Claude Code al trabajar en este repositorio.

## Qué es
Web corporativa de Advantecnia (sistemas hospitalarios, ecosistema SmartHospital impulsado por Connect.IA) desplegada en Vercel como sitio estático + funciones Node en /api. Sin build. Única dependencia npm: `@vercel/blob` (almacén de presentaciones). El cliente del navegador está ya empaquetado en `assets/vendor/blob-client-2.9.0.js`; si cambias la versión, vuelve a generarlo y renombra el archivo.

## Cómo está hecha
- `index.html` y `dashboard.dc.html` son "Design Components": plantilla HTML con huecos `{{ ruta }}` dentro de `<x-dc>` y una clase `class Component extends DCLogic` en `<script type="text/x-dc" data-dc-script>`. `support.js` los renderiza (React por debajo). No editar `support.js`.
- Plantilla: estilos inline (en el panel, con tokens de color y las clases de estructura del `<helmet>`), `<sc-if value="{{ x }}">`, `<sc-for list="{{ xs }}" as="x">`. Los huecos solo admiten rutas, nunca expresiones; todo cálculo va en `renderVals()`.
- Idiomas de la home: ES (texto de la plantilla), EN, CA, FR, AR y HE. `Component.DICT` (EN), `DICT_CA`, `DICT_FR`, `DICT_AR` y `DICT_HE` traducen por coincidencia exacta de texto. Al cambiar o añadir un texto en español, añade su clave en los cinco diccionarios.
- Navegación interna por estado (`this.go('soluciones')`). El menú y el pie son enlaces `<a href>` a las páginas estáticas (`/soluciones`, `/proyectos`, `/empresa`, `/blog`, `/preguntas-frecuentes`, y `/en/...` en inglés) para que Google los siga; un clic normal hace `preventDefault` y abre la vista interna. No vuelvas a convertirlos en `<button>`.
- La home lee `?lang=`, `?p=legal&t=aviso|privacidad|cookies` y `#auditoria`: las páginas estáticas enlazan así a la home.
- SEO que no debe perderse: en `index.html`, título y descripción, `canonical`, `hreflang`, enlace a `llms.txt`, tres bloques `ld+json` (Organization, FAQPage, WebSite) y las secciones `#adv2-blog` (de `Component.BLOG`, copia de `blog/latest.json`) y `#adv2-faq` (sus preguntas son las del FAQPage). En `vercel.json`, las 153 redirecciones del WordPress antiguo. En `robots.txt`, los permisos a buscadores e IA y el `Sitemap`.
- **No subas archivos a mano sobre los del repositorio** ("Add files via upload"): el 16-11-2026 una subida así borró todo lo anterior y dejó en 404 las URLs antiguas. Haz los cambios con una rama y un pull request.

## Marca y estilo de la web
Manrope; navy #16374D; teal #0E8C99 (acción); texto secundario #55636E; bordes #E3E9EA / #CBD9DE. Logo `assets/adv-logo-color.svg` (fondo claro) y `assets/adv-logo-reverse.svg` (fondo azul de la home). Productos: Connect.IA + Servidor MQTT, NurIA, SmartRoom, SmartSense (SmartBlanket, SmartEye), SmartFlow, SmartCore, AdvantCare.
Copy: tú en marketing, nosotros como empresa, sin guiones largos, sin exclamaciones salvo la burbuja de WhatsApp.

## Blog
- Artículos nuevos: Markdown en `content/blog/`, publicados con `python3 _tools/blog_engine.py`. No editar a mano el HTML que genera ni el índice, las categorías, `sitemap.xml` o los `llms*.txt`: se regeneran.
- Antes de escribir un artículo, leer `content/GUIA-BLOG.md` (reglas SEO/GEO y datos de producto comprobados) y tomar el tema de `content/calendario-editorial.md`.
- Cluster principal: llamada paciente-enfermera; pilar `/blog/sistema-de-llamada-paciente-enfermera-guia`. Los 50 artículos antiguos son HTML estático; sus títulos y descripciones se mejoran en `content/legacy_seo.yaml`.
- Publicación automática: una tarea programada publica un artículo cada 4 días (7:47, hora de Madrid) desde la sesión «Blog Advantecnia · publicación automática». Por decisión del usuario (17-12-2026), los artículos del blog se suben **directamente a main**, sin pull request; es la única excepción a la regla de rama + PR. Solo toca `content/` y lo que genera el motor.

## Contacto
Teléfono web: +34 637 49 57 57. WhatsApp: +34 637 49 57 57 (el mismo que el teléfono). Formulario vía formsubmit.co a info@advantecnia.com.

## Analítica
Ver README.md (tabla de eventos, variables de entorno, cron). Para añadir un evento: `this.trk('nombre', { ... })` en index.html, luego agrégalo en `aggregate()` de `api/_lib.js` y, si debe verse, en `tableList()` de `dashboard.dc.html`.

## Acceso y presentaciones
- Sesiones: cookie `adv_sess` firmada con HMAC (`SESSION_SECRET`). Contraseñas con scrypt en Redis (`user:<email>`). Administradores: `ADMIN_EMAILS` o rol `admin`. La clave `DASHBOARD_PASSWORD` sigue valiendo como administración.
- `authed(req)` en `api/_lib.js` es asíncrono y devuelve `'cron'`, un objeto de usuario o `null`. Todos los endpoints protegidos hacen `await authed(req)`.
- Presentaciones: el navegador sube a Vercel Blob con `/api/blob-upload` (no pasa por la función) con `access: 'private'`: **el almacén es privado** y una subida pública falla. Después registra la subida en `/api/presentations`, que comprueba que la ruta sea de la carpeta del usuario. Formatos en `PRES_FORMATS` de `_lib.js` (y su copia `Component.PRES_TYPES` en el panel); incluye vídeo (`mp4`, `m4v`, `mov`, `webm`, `view: 'video'`), que `/p/<token>` muestra con `<video>` apuntando a `/p/<token>/archivo`. Un vídeo gasta mucho del 1 GB de Blob y de los 10 GB de descarga al mes.
- Enlace público: `/p/<token>` → `api/view.js` (página; caduca según `expires`, AAAA-MM-DD, hora de Madrid). `/p/<token>/archivo` → redirige a una URL firmada (`issueSignedToken` + `presignUrl`, 2 h); si falla, entrega el archivo por la función con `get`. La página avisa de la apertura con `sendBeacon` a `POST /api/view?token=…&ev=open`, que descarta robots, escáneres de correo, recargas en 30 min y sesiones del panel.
- Tres tipos de presentación (campo `kind`): `empresa` (las ve todo el equipo con la parte habilitada, no caducan), `proveedor` (asignadas a proveedores en `providers`, cada proveedor ve solo las suyas) y `link` (enlace único con caducidad y seguimiento; las entradas sin `kind` son de este tipo). Al subir se marcan uno o varios: el archivo se sube una vez y `POST /api/presentations` crea una entrada por tipo (`kinds`). `from` reutiliza el archivo de otra entrada.
- Cuentas de proveedor: `role: 'proveedor'` (Usuarios). Sin partes del panel: `canUse` y `hasModule` devuelven false; el panel les muestra solo su vista (`tab: 'prov'`) y `GET /api/presentations` devuelve solo lo asignado (`presprov:<email>`). Editar y borrar: quien la subió o un administrador.
- Redis: `pres:<token>`, `presby:<email>`, `presall`, `presprov:<email>` (asignadas a cada proveedor), `presblob:<pathname>` (enlaces que comparten archivo), `presopens:<token>` (contador), `presopen:<token>` (últimas 100 aperturas), `presseen:<token>:<hash>` (30 min).
- Límite de Vercel Hobby: 12 funciones por despliegue (cada archivo de `api/` sin `_` delante es una). **Hay 12: no queda hueco.** Un endpoint nuevo tiene que ir dentro de uno existente (por `?action=`) o agrupar dos. Ya agrupados: `/api/refresh` → `api/stats.js?action=refresh` (el cron llama a `/api/stats?action=refresh&days=3`) la página pública de presupuestos dentro de `api/view.js` y los leads dentro de `api/ventas.js` (lógica en `api/_leads.js`). `/api/login`, `/api/logout` y `/api/me` son una sola función, `api/session.js`, mediante reescrituras en `vercel.json`. Antes de añadir un endpoint, agrúpalo con otro si se supera el límite.
- Pruebas: no hay suite en el repositorio. Los endpoints de acceso se probaron con un Redis simulado y el panel en Chromium; no se ha probado contra Vercel real.

## Diseño del panel (`dashboard.dc.html`)
- Colores solo con tokens CSS (`var(--surface)`, `--ink`, `--muted`, `--accent`, `--accent-ink`, `--on-accent`, `--solid`/`--on-solid`, `--ok`, `--warn`, `--danger` y sus `-soft`), definidos en el `<style>` del `<helmet>` para claro, oscuro (`data-theme="dark"`) y automático (`data-theme="auto"` + `prefers-color-scheme`). No escribas colores en hexadecimal en la plantilla ni en el script: rompe el modo oscuro.
- Contraste comprobado: textos ≥ 4,5:1 sobre su superficie en ambos modos; bordes de campos con `--field` (≥ 3:1). `--accent` es fondo de botón (texto `--on-accent`); para texto y enlaces en color, `--accent-ink`.
- Tema: `setTheme('light'|'dark'|'auto')`, guardado en `localStorage` (`advdash-theme`), selector Claro/Oscuro/Auto al pie del menú lateral.
- Estructura con clases del `<helmet>`: `.app`, `.side` (menú lateral; barra superior en móvil < 960 px), `.nav-item` (`aria-current="page"`), `.main`, `.page-head` (título `pageTitle` y subtítulo `headSub` por sección). Iconos de las secciones en `Component.ICONS`, títulos en `Component.TITLES`.
- Elementos guardados (presentaciones, desarrollos, envíos) en filas `.item` compactas: cabecera `.item-head` con `aria-expanded` y cuerpo `.item-body` al expandir. Estado en `state.exp` con `expRow(id)`; ids `p:<token>`, `d:<id>`, `m:<id>`.

## Central de desarrollos (Inicio y Desarrollos)
- El panel (`/dashboard`) es la central de la empresa. Al entrar se abre **Inicio**: una tarjeta por cada parte habilitada (Desarrollos, Analítica, Presentaciones, Mailings, Usuarios y la web) con su cifra clave, y los desarrollos actualizados más recientemente. `loadHome()` carga lo necesario según los módulos del usuario.
- Módulo `desarrollos` (en `MODULES` de `_lib.js`). Endpoint `api/desarrollos.js`: GET lista todo, POST crea, PATCH edita (los campos que no llegan conservan su valor), DELETE `?id=` borra (quien lo creó o un administrador). Cualquiera con el módulo ve y edita todos.
- Campos: nombre (obligatorio), estado (`idea`, `desarrollo`, `pruebas`, `produccion`, `pausado`), área (`interno`, `producto`, `web`, `cliente`), responsable, enlace, repositorio, próximo paso y descripción. Los enlaces solo se aceptan http(s).
- Redis: `devs` (set de ids) y `dev:<id>` (JSON). Etiquetas y colores de los estados en `Component.DEV_STATUS` de `dashboard.dc.html`.
- Mensajes de cada desarrollo (en el mismo endpoint, `?action=`): cualquiera con el módulo deja un mensaje (`POST ?action=msg {dev, text}`); cualquiera lo marca No iniciado / En proceso / Finalizado (`pendiente`, `proceso`, `hecho`) y comenta (`PATCH ?action=msg {dev, id, status?, comment?}`). Si quien lo cambia no es el autor, se le envía un correo con Resend desde `NOTIFY_FROM` (por defecto `avisos@advantecnia.com`, `reply_to` a quien lo atendió, enlace `/dashboard?tab=devs&dev=<id>`) y el mensaje queda `unseen`: el menú muestra «Desarrollos (N)» y la fila «N novedades» hasta que el autor lo abre (`POST ?action=seen {dev}`). Borrar mensaje: autor o administración. Redis: `devmsg:<id del desarrollo>` (hash id → JSON, con `comments`); se borra con el desarrollo. GET devuelve cada desarrollo con `msgs`.
- Para añadir una herramienta nueva a la central: su módulo en `MODULES`, su pestaña en `extraVals()` y su tarjeta en `hubCards`.

## Drive
- Módulo `drive` (en `MODULES`). Endpoint `api/drive.js`: carpetas con subcarpetas y archivos de cualquier tipo en el almacén privado. GET `?folder=` (contenido, ruta, árbol y espacio), `?q=` (buscar en todo), `?action=usage`, `?action=download&id=` (redirige a URL firmada de 2 h). POST `?action=folder` y `?action=file` (registrar una subida). PATCH renombrar o mover. DELETE archivo, o carpeta solo si está vacía (quien lo creó o un administrador).
- Redis: `drv:folders` + `drvf:<id>`, `drv:files` + `drvd:<id>`. Blob: `drive/<carpeta del usuario>/…`.
- Límites del plan Hobby de Vercel Blob: 1 GB de almacenamiento, 2.000 operaciones avanzadas (subidas) y 10 GB de descarga al mes; si se superan, Vercel corta Blob 30 días (también las presentaciones). Por eso `_lib.js` fija `STORAGE_LIMIT_MB` = 900 y `UPLOADS_MONTH_LIMIT` = 1.900 (variables de entorno para cambiarlos) y `storageUsage()` suma los archivos distintos de presentaciones y Drive. `/api/blob-upload` niega el permiso sin espacio o sin subidas, y pone `maximumSizeInBytes` = mín(100 MB, espacio libre). Cada subida nueva llama a `countUpload()` (`blobups:AAAA-MM`).
- Compresión en el navegador antes de subir (`Component.compressImage`): solo imágenes JPEG/PNG/WebP/BMP, a 2560 px como máximo; JPEG al 82 %, el resto a WebP al 85 %. Si no ahorra un 10 %, se sube el original. PDF, Office, ZIP y vídeo ya van comprimidos y se suben tal cual. Se guarda `orig` para mostrar el ahorro.
- En la plantilla, los atributos booleanos sin valor (`multiple=""`, `checked=""`) se pierden: pásalos como hueco (`multiple="{{ yes }}"`).

## Presupuestos (catálogo, clientes y presupuestos)
- **El repositorio es público: nunca subas precios, listas de precios, clientes ni presupuestos al código.** Viven en Redis y se cargan desde el panel. Las fotos de producto sí van con la web (`assets/catalogo/<código>.webp`, lista en `assets/catalogo/index.json`; salen de los PDF de catálogo).
- Módulo `presupuestos` (en `MODULES`; las cuentas nuevas no lo traen marcado). Endpoint `api/ventas.js` con `?action=`: `catalog`, `import` (Excel de Presto, por lotes de 150), `product`, `prodimg`, `stock`, `img` (pública: foto subida desde el panel), `client`, `clients`, `quote`, `quotes`. Cambiar el catálogo (importar, editar, fotos, stock, borrar productos) y borrar clientes: solo administración. Presupuestos: todos los ven; editar y borrar, quien lo creó o un administrador.
- Redis: `catalog` (hash código → producto), `catmeta`, `clients` (hash), `quotes` (hash), `quotetok` (token → id), `quoteseq:<año>` (numeración P-AAAA-NNNN), `quoteviews` y `quotelast` (aperturas del enlace), `quoteseen:<token>:<hash>` (30 min).
- Excel de Presto (`Component.parsePresto`): columnas Código, Nat, Ud, Resumen, PrPres. "Capítulo" = familia (el primero es la arquitectura `fam`, el último la subfamilia `sub`), "Partida" = producto, la fila siguiente sin código es la descripción, una fila con el código del capítulo en Resumen lo cierra. Los códigos repetidos en varias arquitecturas se quedan con la primera. Reimportar actualiza nombre, descripción, unidad, precio y familia y conserva stock y foto. El Excel en inglés solo añade `nameEn`/`descEn` a productos que ya existen.
- Tarifa de Advantecnia (`Component.parseTarifa` + `importTarifa`): Excel con hojas Español (Referencia, Producto, PVP (EUR), Capítulo, Subcapítulo, Apartado, Descripción técnica) e English (Reference, Product, RRP (EUR), Technical description). Se detecta solo desde cualquiera de los dos botones de importar y carga las dos hojas a la vez. Familia = Capítulo sin "CAPÍTULO <código>"; subfamilia = Apartado o Subcapítulo. No añade productos sin precio, no pisa precios con 0 ni descripciones con vacío. Inglés por código sin el sufijo EN/ES; las referencias con numeración propia (01.06.07) solo se emparejan si su precio es de un único producto.
- Fotos del catálogo (727 de 729 códigos en `index.json`) sacadas del PDF de la lista de precios (ES y EN, 08-12-2026) en su resolución original, emparejadas con las miniaturas del Excel de tarifa; WebP de 600 px como máximo, fondo blanco.
- Al crear un presupuesto, los productos se eligen con un selector desplegable con casillas, buscador y filtro por familia (`qbPick`, `qbSel`, `qbAddSel`): se marcan varios y se añaden de una vez (los que ya estaban suman una unidad). Muestra 200 como máximo; el resto, buscando o filtrando.
- El servidor recalcula líneas y totales al guardar (`cleanQuote`). Las líneas guardan nombre, descripción, familia e imagen en el idioma del presupuesto, para que el PDF no cambie si luego cambia el catálogo.
- PDF: `assets/presupuesto-pdf.js` (`buildQuotePdf`, `downloadQuotePdf`) con jsPDF (`assets/vendor/jspdf-2.5.2.js`, bundle ESM con esbuild). Se genera en el navegador, tanto en el panel como en el enlace público; no se guarda en Blob. Logos en `assets/presupuesto/`. Fuentes estándar (WinAnsi): `clean()` quita los caracteres que no caben.
- Enlace público: `/q/<token>` → `api/view.js?quote=` (página con resumen, botón de PDF y contacto del comercial; cuenta aperturas como las presentaciones).

## Distribuidores y descuentos (fase 1 del presupuestador para el canal)
- Ficha de cliente con `type` (`mayorista`, `distribuidor`, `integrador`, `instalador`, `final`), `discOwn` y `discThird` (% sobre PVP; `null` = el de su tipo). Solo la administración fija tipo y descuentos.
- `vtcfg` (Redis): descuento por defecto de cada tipo y `thirdFams` (familias tercerizadas). Sin lista guardada, son tercerizadas las familias que encajan con `THIRD_RE` ("otras marcas"). Se edita en Presupuestos → Catálogo → Descuentos (`POST ?action=vtcfg`). Por defecto: mayorista 45, distribuidor 40, integrador 30, instalador 20, final 0 (iguales en propio y tercerizado).
- Producto propio = fabricación y software; tercerizado = importado e integrado. El catálogo marca cada producto con `third`.
- Cuenta `role: 'distribuidor'` (Usuarios) enlazada a su ficha con `client`. Solo tiene el módulo `presupuestos` y entra directo a esa pestaña (sin Inicio). Ve el catálogo sin stock con "Tu precio", solo sus clientes (`owner` = su email, siempre tipo `final`) y solo sus presupuestos. Sus líneas van a precio de catálogo y solo con productos del catálogo. No se puede borrar una ficha enlazada a una cuenta.
- Presupuesto: `tier` (descuento profesional: el del distribuidor que lo hace, o en los del equipo el de la ficha elegida en "Precio neto para", `tierId`) y `net` (totales con ese descuento, sin los descuentos de línea al cliente final). `byDist`/`distName` en los de distribuidor; la administración los ve todos y conservan su `tier`. Las líneas guardan `third` y el cliente guarda `id`.
- PDF: `downloadQuotePdf(q, { net: true })` saca PVP, el descuento de cada línea (propio o tercerizado) e importe neto, con "Precios netos para …" en la portada (`netQuote`). El enlace público `/q/` y su PDF son siempre en PVP (`publicQuote` no incluye `tier` ni `net`).
- Pendiente (fases 2 y 3): asistente de llamada de enfermera con el cuestionario básico, reglas respuesta → códigos editables, SaaS y mantenimiento, fichas técnicas enlazadas, esquema de principio y memoria técnica.

## Leads
- Módulo `leads` (en `MODULES`). Base de datos de contactos de todos los formularios y QR. Lógica en `api/_leads.js`, servida por `api/ventas.js` (no hay hueco para otra función).
- Entrada pública: `POST /api/lead` (reescritura a `/api/ventas?action=lead`) con `{source, name, email, phone, company, role, message, lang, page, ref, utm, consent: true, website}`. Exige nombre, email válido y `consent`; mismo origen (o `ALLOWED_ORIGINS`); descarta robots y el campo trampa `website`; 8 envíos por IP cada 10 min. Un lead por email: si vuelve a escribir, se suma a su historial (`entries`, últimas 50) y vuelve a estado `nuevo`.
- `source`: `web-asesor` (formulario de la home), `manual`, `feria`, `llamada`, `visita`, `referido`; para QR usa `qr-<nombre>`. Etiquetas en `SOURCES` de `_leads.js` y `Component.LEAD_SOURCES` del panel.
- El formulario de la home envía a `/api/lead` y, en paralelo, la copia de siempre a info@ por formsubmit; vale con que llegue uno.
- Aviso por correo con Resend (`RESEND_API_KEY`) desde `LEAD_FROM` (por defecto `leads@advantecnia.com`), con `reply_to` al lead y enlace a `/dashboard?tab=leads`. Destinatarios en `leadcfg` (por defecto hsotos@advantecnia.com); los cambia un administrador en Leads → Avisos por correo, con botón de prueba. Si el aviso falla, el lead se guarda igual y la entrada guarda `notifyErr`.
- Panel: GET/POST/PATCH `?action=leads`, DELETE `?action=leads&id=` (administración), `?action=leadcfg`, `?action=leadtest`. Estados: `nuevo`, `contactado`, `cualificado`, `cliente`, `descartado`. Exportar CSV (punto y coma, para Excel) en el navegador.
- Redis: `leads` (hash id → lead), `leadmail` (email → id), `leadcfg`, `leadrl:<hash ip>`.
- El panel abre una pestaña con `?tab=` (`leads`, `ventas`, `drive`, `devs`, `pres`, `mailings`) si la cuenta la tiene.

## Mailings
- Módulo `mailings` (en `MODULES` de `_lib.js`). Endpoints: `api/mailings.js` (crear, enviar por lotes de 100 con `?action=send&id=`, prueba con `?action=test`, historial) y `api/unsubscribe.js` (ruta `/baja`).
- Envío con la API por lotes de Resend (`sendBatch` en `_lib.js`, requiere `RESEND_API_KEY`). `buildMail` personaliza `{{nombre}}`, `{{email}}`, `{{baja}}` y añade el pie y las cabeceras `List-Unsubscribe`.
- Redis: `camps` (set de ids), `camp:<id>` (datos), `camp:<id>:q` (cola de destinatarios), `camp:<id>:fail` (errores), `suppressed` (bajas, set de emails).
- Token de baja: HMAC del email con `SESSION_SECRET` (`unsubUrl`, `unsubOk`).
- Editor a dos columnas: HTML a la izquierda y vista previa en vivo a la derecha (iframe con `sandbox=""` y `srcdoc`, variables con datos de ejemplo, ancho Escritorio/Móvil de 390 px). En pantallas estrechas se apilan.
- Destinatarios: el Excel se lee al elegirlo (sin botón aparte) y se muestra en una tabla con buscador y botón para quitar cada contacto. `Component.parseRows` busca la fila de encabezados entre las 15 primeras, reconoce email, nombre/apellidos o nombre completo, empresa, cargo y teléfono (ES/EN), descarta columnas de opt-in, toma la hoja con más emails y quita repetidos. Si hay un archivo elegido sin leer, no deja enviar.
- Contactos a Leads: con la casilla «Guardar los contactos en Leads» (marcada por defecto), `POST /api/mailings` recibe `leads: {source, event}` y llama a `bulkUpsert` de `_leads.js` (pocas llamadas a Redis aunque sean miles). Nuevos → estado `nuevo`; existentes → no cambia estado ni datos, solo completa vacíos. Entrada en el historial: «Mailing enviado: <asunto>», `event`, `camp`. Heriberto va marcado `internal` y no se guarda.
- Excel/CSV: se lee en el navegador con SheetJS (`assets/vendor/xlsx-0.18.5.js`, bundle de `xlsx` 0.18.5 generado con esbuild, como el de Blob). Parser `Component.parseRows` en `dashboard.dc.html`.

## Pendientes conocidos
- Leads sin probar en Vercel real: el primer envío del formulario de la web y que el aviso llegue a hsotos desde leads@advantecnia.com. Probado con la API real, Redis y Resend simulados, la home y el panel en Chromium.
- Distribuidores sin probar en Vercel real: alta de la cuenta, entrada directa a Presupuestos y PDF neto. Probado con la API real, Redis simulado y el panel en Chromium.
- Presupuestos sin probar en Vercel real (importación del Excel completo, guardado y enlace /q/). Probado con los Excel reales, Redis simulado y Chromium.
- Drive sin probar en Vercel real (subida, descarga firmada y cálculo de espacio frente al de Vercel). Probado con Redis y Blob simulados y el panel en Chromium.
- Presentaciones sin probar en Vercel real: subida privada a Blob, URL firmada (`issueSignedToken`/`presignUrl`) y que el visor de Office y el PDF en iframe sigan la redirección a esa URL. Probado con Redis y Blob simulados y el panel en Chromium.
- Mailings sin probar con Resend real: falta verificar el dominio advantecnia.com y `RESEND_API_KEY`; la prueba de envío real es el primer paso tras desplegar.
- Vídeo de la home 10,6 MB, comprimir a 3–4 MB.
- Confirmar el formulario desde info@advantecnia.com (primer envío de formsubmit).
- og:image apunta a https://advantecnia.com; cambiar si el dominio es otro.
