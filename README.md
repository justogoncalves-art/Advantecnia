# Advantecnia Web

Web corporativa de Advantecnia con medición propia sin cookies y un panel de analítica en `/dashboard`.

## Estructura

```
index.html            Web (una sola página con navegación interna)
dashboard.dc.html     Central de la empresa: inicio, desarrollos, analítica y herramientas (se sirve en /dashboard)
support.js            Motor que pinta index.html y dashboard.dc.html
assets/at.js          Etiquetado: envía los eventos a /api/track
api/track.js          Recibe eventos y los guarda en Redis
api/stats.js          Datos del panel y recálculo de totales por día (?action=refresh: cron diario y botón manual)
api/session.js        Entrada (/api/login), salida (/api/logout) y quién está conectado (/api/me), en una sola función
api/users.js          Cuentas de usuario (solo administración)
api/presentations.js  Enlaces de presentaciones: crear, editar, otro enlace del mismo archivo, aperturas y borrar
api/blob-upload.js    Permiso para que el navegador suba el PowerPoint a Vercel Blob
api/view.js           Página pública de cada presentación (/p/<enlace>), entrega del archivo y registro de aperturas
api/desarrollos.js    Registro de desarrollos de la empresa (central del panel)
api/_lib.js           Funciones comunes: Redis, sesiones, contraseñas (no es un endpoint)
assets/vendor/        Cliente de Vercel Blob para el navegador (versión fija en el nombre)
vercel.json           Rutas, cron diario y cabeceras
robots.txt            Excluye /dashboard, /p y /api de buscadores
```

## Publicar en Vercel

1. Sube el contenido de esta carpeta a la raíz del repositorio de GitHub.
2. En Vercel: **Add New → Project**, importa el repositorio. Framework: **Other**. Sin comando de build. Output: `/`.
3. Base de datos: en el proyecto de Vercel, **Storage → Create** una base Redis y conéctala al proyecto. Sirven las dos opciones: **Redis** (Vercel añade `REDIS_URL`) o **Upstash for Redis** (añade `KV_REST_API_URL` y `KV_REST_API_TOKEN`). Si existen las dos, se usa Upstash.
4. Almacén de archivos: **Storage → Create → Blob**, y conéctalo al proyecto. Vercel añade `BLOB_READ_WRITE_TOKEN`. Las presentaciones se guardan ahí.
5. **Settings → Environment Variables**, añade:
   - `DASHBOARD_PASSWORD`: clave de administración (sirve también para entrar con la opción «Acceso de administración con clave»).
   - `SESSION_SECRET`: texto aleatorio de al menos 32 caracteres. Firma las sesiones; si cambia, todos tienen que volver a entrar.
   - `ADMIN_EMAILS`: emails de los administradores, separados por comas. Tienen acceso a la pestaña Usuarios.
   - `CRON_SECRET`: cualquier texto largo aleatorio. Vercel lo usa para autorizar el cron.
   - `ANALYTICS_SALT`: otro texto aleatorio (anonimiza a los visitantes).
   - `ALLOWED_ORIGINS` (opcional): `https://advantecnia.com,https://www.advantecnia.com` si la web y la API están en dominios distintos.
   - `RESEND_API_KEY` (para los mailings): clave de [Resend](https://resend.com). Antes verifica el dominio `advantecnia.com` en Resend (registros SPF y DKIM en el DNS) para poder enviar desde `news@advantecnia.com`.
   - `NOTIFY_FROM` (opcional): remitente de los avisos de mensajes de Desarrollos. Por defecto `Panel Advantecnia <avisos@advantecnia.com>`.
   - `GSC_CREDENTIALS` (opcional): JSON de la clave de una cuenta de servicio de Google con acceso de lectura a la propiedad de Search Console. Activa posiciones y keywords en el apartado SEO.
   - `GSC_SITE` (opcional): propiedad de Search Console, por ejemplo `sc-domain:advantecnia.com`.
   - `MAIL_FROM` (opcional): remitente. Por defecto `Advantecnia <news@advantecnia.com>`.
   - `MAIL_REPLY_TO` (opcional): respuesta. Por defecto `info@advantecnia.com`.
   - `PUBLIC_URL` (opcional): dominio público para los enlaces de baja. Por defecto `https://advantecnia.com`.
   - `LEAD_FROM` (opcional): remitente de los avisos de leads. Por defecto `Leads Advantecnia <leads@advantecnia.com>`.
6. **Redeploy** para que tome las variables.
7. Dominio: **Settings → Domains**, añade `advantecnia.com`. El panel queda en `https://advantecnia.com/dashboard`.

## Usuarios y presentaciones

- Entrar: `/dashboard` pide email y contraseña. La sesión dura 7 días.
- Crear cuentas: un administrador entra, abre la pestaña **Usuarios** y crea la cuenta con una contraseña inicial de al menos 10 caracteres. Compártela por un canal seguro.
- Cambiar una contraseña o eliminar una cuenta: también desde **Usuarios**. Cambiar la contraseña desbloquea la cuenta si se bloqueó por intentos fallidos (10 errores en 15 minutos).
- Presentaciones: en la pestaña **Presentaciones** se elige el archivo (PowerPoint `.pptx`, `.ppt`, `.pptm`, `.ppsx`, `.pps`, `.ppsm`, `.potx`, `.pot`, Keynote `.key`, OpenDocument `.odp`, PDF o vídeo `.mp4`, `.mov`, `.m4v`, `.webm`, hasta 100 MB), se marca para qué es y se completan título y descripción una sola vez:
  - **Advantecnia**: va al bloque *Presentaciones de Advantecnia*. La ve todo el equipo con Presentaciones habilitada. Solo título y enlace; no caduca.
  - **Proveedores**: se eligen uno o varios proveedores y va al bloque *Proveedores*. Cada proveedor la ve al entrar al panel con su cuenta.
  - **Link único**: va al bloque *Links únicos*, con fecha de caducidad (por defecto a 30 días) y seguimiento de aperturas.
  - Se pueden marcar varias opciones: el archivo se sube una vez y aparece en cada bloque, cada uno con su propio enlace.
- **Crear link único** (en Presentaciones de Advantecnia) y **Otro enlace** (en Links únicos) reutilizan el archivo sin volver a subirlo.
- Cada enlace es `https://advantecnia.com/p/<código>`. Los PowerPoint y ODP se ven con el visor de Microsoft Office, los PDF en el navegador, los vídeos con el reproductor del navegador y los Keynote se descargan. El código es aleatorio y no se puede adivinar.
- **Enviar por email** (Links únicos) abre tu programa de correo con el enlace; el correo lo envías tú.
- Proveedores: un administrador los da de alta en **Usuarios** con el tipo de cuenta **Proveedor** (nombre de la empresa, email y contraseña). Un proveedor solo ve las presentaciones que tiene asignadas; no ve ninguna otra parte del panel.
- Seguimiento: cada enlace cuenta las veces que se abre y guarda las últimas 100 aperturas (fecha, ciudad, país, dispositivo y navegador). No cuentan los robots, los escáneres de correo (Outlook, Proofpoint, Mimecast…), las recargas de la misma persona en 30 minutos ni las visitas del equipo con sesión iniciada en el panel.
- Vencimiento: el enlace funciona hasta el final del día indicado (hora de Madrid). Después muestra «Este enlace ha caducado» y no entrega el archivo. Se puede cambiar o quitar con **Editar**; una fecha pasada desactiva el enlace.
- Las presentaciones de Advantecnia y de proveedores las ve todo el equipo; los links únicos, solo quien los creó (el administrador ve todos). Editar y borrar: quien la subió o un administrador.
- El almacén de Vercel Blob es privado: los archivos no tienen URL pública. `/p/<código>/archivo` comprueba el enlace y redirige a una URL firmada válida 2 horas. Borrar una entrada borra el archivo cuando ninguna otra lo usa.

## Drive

- Pestaña **Drive** (parte habilitable por usuario; los administradores la tienen siempre y las cuentas nuevas la traen marcada). Carpetas con subcarpetas y documentos de cualquier tipo, para tenerlos a mano y descargarlos.
- Subir: botón **Subir archivos** (varios a la vez) o arrastrándolos al recuadro. Cada archivo muestra su estado y cuánto se ha ahorrado.
- Compresión: con la casilla marcada (por defecto), las fotos se reducen a 2560 px y se recomprimen antes de subir; PDF, Office, vídeo y ZIP se guardan tal cual porque ya van comprimidos.
- Espacio: barra con lo usado y lo disponible (incluye las presentaciones) y las subidas del mes. Límite por defecto 900 MB y 1.900 subidas al mes, por debajo de lo que incluye el plan Hobby de Vercel (1 GB y 2.000), porque al superarlo Vercel corta el acceso a los archivos durante 30 días. Se cambian con `STORAGE_LIMIT_MB` y `UPLOADS_MONTH_LIMIT` si se amplía el plan.
- Máximo 100 MB por archivo. Borrar: quien lo subió o un administrador; una carpeta solo se puede borrar vacía.

## Presupuestos

- Pestaña **Presupuestos** (parte habilitable por usuario). Tres apartados y un botón **Crear presupuesto**:
  - **Catálogo**: cada producto en una fila compacta (foto, código, nombre, familia, precio y stock) que se expande con la descripción completa. Buscar por palabras y filtrar por familia. Los administradores importan el Excel de Presto (español y, opcional, inglés), editan productos, cambian fotos y fijan el stock.
  - **Presupuestos**: lista con estado (borrador, enviado, aceptado, rechazado) y cuántas veces lo ha abierto el cliente. Descargar PDF, copiar enlace, enviar por email o WhatsApp, duplicar, editar y borrar.
  - **Clientes**: buscar, crear y editar. Al hacer un presupuesto se elige uno o se da de alta y queda guardado.
- Crear presupuesto: marcar productos en el selector (buscador, familia, casillas) y añadirlos de una vez (cantidad, precio y descuento por línea), elegir o crear el cliente, completar título, idioma del PDF (español o inglés), IVA, validez, forma de pago, plazo de entrega, observaciones y datos del comercial. Al guardar se numera (P-AAAA-NNNN) y se crea el enlace `https://advantecnia.com/q/<código>`.
- El PDF (portada, productos por familia con foto y descripción, totales y condiciones) se genera en el navegador, en el panel o desde el enlace del cliente.
- Los precios y los clientes están en la base de datos, nunca en el repositorio (es público).

### Distribuidores y descuentos

- Cada ficha de cliente tiene un tipo (mayorista, distribuidor, integrador, instalador o cliente final) y dos descuentos sobre el PVP: producto propio (fabricación y software) y tercerizado (importado e integrado). Si se dejan vacíos, se usa el descuento de su tipo.
- Los descuentos de cada tipo y qué familias son tercerizadas se cambian en **Presupuestos → Catálogo → Descuentos por tipo de cliente y familias tercerizadas** (solo administración).
- Para dar acceso a un distribuidor: crear su ficha en **Clientes** con su tipo y, en **Usuarios**, una cuenta con el tipo **Distribuidor** enlazada a esa ficha. Entra directo a Presupuestos y ve el catálogo con su precio, solo sus clientes y solo sus presupuestos.
- Un presupuesto de un profesional (hecho por el distribuidor, o por el equipo eligiendo "Precio neto para") se descarga en dos PDF: **en PVP** para el cliente final y **con precio neto** (PVP, su descuento por línea e importe neto). El enlace del cliente siempre va en PVP.

## Leads

- Pestaña **Leads** (parte habilitable por usuario): la base de datos de contactos de todos los formularios y QR.
- El formulario «Hablar con un asesor» de la web guarda cada envío aquí (y sigue mandando la copia a info@). Un lead por email: si vuelve a escribir, se suma a su historial.
- Cada lead nuevo llega por correo a hsotos@advantecnia.com desde leads@advantecnia.com. Un administrador cambia los destinatarios en **Avisos por correo** y puede mandar un aviso de prueba. Responder al aviso escribe al lead.
- Filtrar por estado (nuevo, contactado, cualificado, cliente, descartado) y origen, buscar, dar de alta a mano (ferias, llamadas…), anotar responsable y notas, y exportar a CSV para Excel.
- Para un formulario o QR nuevo: enviar `POST /api/lead` con `source` propio (por ejemplo `qr-feria-2027`). Detalles en CLAUDE.md.

## Central de desarrollos

- Al entrar en `/dashboard` se abre **Inicio**: un resumen con una tarjeta por cada herramienta que tienes habilitada y los últimos desarrollos actualizados.
- **Desarrollos** es el registro común de proyectos, apps y herramientas de la empresa: nombre, estado (Idea, En desarrollo, En pruebas, En producción, Pausado), área, responsable, enlace, repositorio, próximo paso y descripción. Se filtra por estado y se busca por texto.
- Lo ve y lo edita cualquiera con la parte **Desarrollos** habilitada (los administradores la tienen siempre; las cuentas nuevas la traen marcada). Borrar solo puede quien lo creó o un administrador.
- Las cuentas que ya existían no la tienen: actívala en **Usuarios** para cada persona.

## Mailings

- Solo lo ve quien tenga habilitada la parte **Mailings** (los administradores la tienen siempre). Se activa por usuario en la pestaña **Usuarios**.
- Enviar: en **Mailings** se escribe el asunto y el contenido HTML, se sube el Excel o CSV de destinatarios (una columna de email y otra de nombre; la primera fila puede ser de encabezados) y se pulsa **Enviar**. Se envía desde `news@advantecnia.com` en lotes de 100.
- Variables en el HTML y en el asunto: `{{nombre}}`, `{{email}}` y `{{baja}}`. El pie con el enlace de baja se añade solo a cada correo.
- Antes de enviar a todos, usa **Enviar prueba** con tu propio email y revisa la vista previa.
- Bajas: el enlace `https://advantecnia.com/baja` pide confirmación y deja a la persona fuera de todos los envíos futuros. Las cabeceras de baja de un clic (Gmail y Outlook) funcionan igual.
- Límites: 5.000 destinatarios por envío y 400 KB de HTML. Los duplicados, las direcciones no válidas y las dadas de baja se excluyen y se cuentan al crear el envío.
- Si un envío se corta (se cierra la pestaña o falla la conexión), aparece en el historial como pendiente y se puede **reanudar** sin volver a enviar a quien ya recibió el correo.

## Actualización de datos

- Automática: todos los días a las 06:00 UTC (07:00 en invierno y 08:00 en verano, hora de Madrid). Recalcula hoy, ayer y anteayer.
- Manual: botón **Actualizar ahora** del panel.
- El contador de personas en la web ahora se lee en directo cada 2 minutos.
- Recalcular todo el histórico: `curl -X POST -H "x-dash-key: TU_CONTRASEÑA" "https://advantecnia.com/api/refresh?days=90"`

## Etiquetas (eventos)

Automáticas (assets/at.js):

| Evento | Cuándo | Datos |
| --- | --- | --- |
| session_start | Primera visita o tras 30 min sin actividad | origen, UTM, gclid/fbclid/li_fat_id, pantalla, idioma del navegador |
| page_view | Cada cambio de página interna | página, proyecto (fichas), pestaña legal |
| engage | Al salir de una página o cerrar la pestaña | tiempo activo en ms (solo con la pestaña visible) |
| scroll | Al pasar 25, 50, 75 y 100 % | profundidad |
| section_view | Cuando un titular (h1/h2) o el formulario entra en pantalla | texto del titular |
| click | Cualquier botón o enlace | texto o data-track, sección |
| tel_click / mail_click / whatsapp_click | Enlaces tel:, mailto: y wa.me | destino |
| outbound / download | Enlaces a otros dominios / archivos | dominio, archivo |
| form_start | Primer campo tocado de un formulario | formulario |
| rage_click | 3 clics seguidos en el mismo elemento | elemento |
| js_error | Errores JavaScript (máx. 5 por página) | mensaje |
| vitals | Al salir | LCP, INP, CLS, TTFB |

Desde la web (index.html, `this.trk(...)`):

| Evento | Cuándo |
| --- | --- |
| form_submit / form_error | Envío del formulario «Hablar con un asesor experto» (éxito, validación o fallo) |
| wa_open / wa_close | Burbuja de WhatsApp (auto al hacer scroll o manual) |
| solution_view | Pestaña SmartRoom / SmartSense / SmartFlow / SmartCore |
| eco_open | Ficha del ecosistema (Connect.IA + Servidor MQTT, NurIA, AdvantCare, SmartSense) |
| project_open / projects_tab | Ficha de proyecto y pestaña España / Internacional |
| lang_change | Cambio ES / EN |

Conversiones del panel: form_submit + whatsapp_click + tel_click + mail_click.

Para etiquetar un botón nuevo con un nombre fijo en ambos idiomas, añade `data-track="Nombre"`.

## Privacidad

No usa cookies. No guarda IP: cada visitante se identifica con un hash de IP + navegador + día + sal que cambia cada día. Usa `sessionStorage` para agrupar la sesión. Los datos se borran a los 400 días. Revisa con vuestro asesor legal si la Política de Cookies debe mencionarlo.

## Probar el panel sin datos

`/dashboard?demo=1` muestra el panel con datos ficticios.

## Artículos nuevos del blog (motor en Markdown)

Los artículos nuevos se escriben en `content/blog/<slug>.md` y se publican con `python3 _tools/blog_engine.py` (requiere `pip install pyyaml pillow`). El motor:

- Genera `blog/<slug>/index.html` con el mismo diseño, la respuesta rápida, el índice, las preguntas frecuentes (FAQPage), las fuentes y el schema BlogPosting.
- Crea las imágenes (WebP 1600/720 y JPG 1200×630 para redes) desde la ruta de `imagen`.
- Regenera el índice del blog, las categorías, los últimos artículos de la portada (`Component.BLOG`), `sitemap.xml`, `llms.txt` y `llms-full.txt`.
- Enlaza los clusters: el pilar lista sus satélites y cada satélite (nuevo o antiguo) enlaza al pilar.
- Aplica `content/legacy_seo.yaml` (títulos y descripciones mejorados) a los artículos antiguos.
- Valida antes de escribir: campos obligatorios, longitudes, mínimo 3 enlaces internos que existan, sin guiones largos. `--check` solo valida.
- Es idempotente: ejecutarlo dos veces no cambia nada.

Reglas de redacción, datos de producto comprobados y plantilla: `content/GUIA-BLOG.md`. Temas y orden de publicación: `content/calendario-editorial.md`. Una tarea programada publica un artículo cada 4 días siguiendo ese calendario.
