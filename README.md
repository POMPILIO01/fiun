# Fiun

Aplicación de mensajería para Android (Capacitor) y escritorio, construida con React + Vite.

## Actualizaciones

Cada compilación (`npm run build`) genera `version.json` con la versión y un `buildId` único. La app web consulta ese archivo al arrancar, cada minuto y al recuperar el foco; si detecta una build distinta muestra un aviso flotante estilo Windows Live Messenger con **Actualizar ahora** y **Más tarde**, sin recargar nunca por su cuenta.

En Android el aviso consulta la última release de GitHub. La descarga empieza automáticamente en segundo plano, con progreso visible, usando el espejo de Supabase (`/functions/v1/fiun-update`) y GitHub como respaldo. Al terminar, el botón **Instalar actualización** abre el instalador del sistema. Android siempre muestra su diálogo de confirmación para APKs instalados manualmente, pero no vuelve a pedir los permisos de la app. Todas las builds se firman con la misma keystore (`android/app/fiun-release.keystore`), así que la actualización se instala encima sin desinstalar y conserva sesión, permisos, servicio y datos.

El workflow **Android release** (`.github/workflows/android-release.yml`) se ejecuta en cada push a `main`: compila la web, sincroniza Capacitor, genera el APK firmado y publica una release con la versión exacta de `package.json` (por ejemplo, `v1.14.54`). Antes de publicar hay que subir el patch de `package.json`, de modo que la nueva release siempre sea mayor que la instalada y aparezca como actualización disponible.

Enlace espejo estable para descargar siempre la última versión:
`https://wihrlboytacfkwxebwjm.supabase.co/functions/v1/fiun-update`

## Sesión

Supabase guarda la sesión en `localStorage` (`persistSession` + `autoRefreshToken`), así que se mantiene al cerrar la pestaña, el navegador o reiniciar el dispositivo. Solo se cierra desde el menú **⋮ → Cerrar sesión**.

La WebView es el **único cliente que renueva el refresh token**. El plugin nativo guarda una copia de la sesión solo para recuperarla si el WebView pierde su almacenamiento, pero nunca llama a `/auth/v1/token`: Supabase rota el refresh token en cada renovación y, si dos clientes usan el mismo, lo marca como reutilizado y revoca la sesión (la app volvería al login sola). Por eso la sesión solo puede terminar con el cierre manual. Al arrancar, la app lee la sesión guardada y el perfil en caché al instante, y valida/renueva en segundo plano.

## Arranque y caché de vistas

La entrada autenticada de la app va incluida en el bundle principal: el primer render ya tiene la interfaz, los estilos y la caché local (localStorage + IndexedDB) sin esperar a un chunk dinámico ni mostrar un contenedor vacío.

La vista principal de **Chat** permanece montada y pintada como capa base; encima solo se monta la vista activa (**Chat**, **Estados**, **Tiendas** o **Herramientas**), sin acumular pantallas ni chats en memoria. El gesto de retroceso por el borde desliza únicamente la capa activa con `transform` y `opacity`, revelando directamente la vista real que hay debajo (la base de Chats o la lista de Tiendas en el perfil de una tienda) y sincronizando el estado de navegación para que no haya saltos ni destellos. Los chunks de las vistas secundarias se descargan en tiempo libre; las animaciones, vídeos y temporizadores de la vista base se pausan mientras está en segundo plano. El contenedor base (`.app-shell` / `.app-main`) usa siempre el fondo de la app y la ventana nativa del WebView se pinta con el color del splash (claro u oscuro) para evitar destellos blancos al abrir desde cero.

## Funcionamiento sin conexión

Fiun guarda una copia local por cuenta para que la pantalla principal siga
mostrando contactos, solicitudes, conversaciones, historial de chat y estados
aunque no haya señal.

- **Almacenamiento:** IndexedDB (`fiun-offline-v1`) es la fuente principal y
  localStorage guarda una copia compacta que permite pintar la interfaz en el
  primer render sin esperar a que abra la base de datos. Todas las claves incluyen
  el `id` del usuario y se borran al cerrar sesión. Al iniciar sesión se pide
  almacenamiento persistente al sistema para que el teléfono no borre la caché
  cuando quede poco espacio. La «foto» se escribe también al ocultar o cerrar la
  app para no perder los últimos mensajes si Android mata el WebView.
- **Carga cache-first / stale-while-revalidate:** al arrancar o abrir un chat se
  hidrata primero el estado guardado y después se consulta Supabase. Si la
  petición responde, la UI y la caché se actualizan; si falla por falta de red,
  las listas y los mensajes ya cargados se conservan.
- **Multimedia del chat (`fiun-chat-media-v1`):** fotos, notas de voz, vídeos y
  archivos se guardan en el teléfono (Cache Storage con respaldo en IndexedDB).
  Las vistas de chat, galería y visor leen primero la copia local y solo usan la
  red cuando falta. Las fotos y notas de voz recientes se precargan en tiempo
  libre, de dos en dos y con tope de 96 MB (LRU); los vídeos y archivos se
  guardan al abrirlos o al enviarlos. El índice sincrónico de URLs evita
  descargar dos veces lo que ya está en el dispositivo y no se leen todos los
  Blobs al arrancar, pensando en teléfonos de gama baja.
- **Estados:** se guardan los estados activos con sus metadatos y URL de foto o
  vídeo. En la web, el service worker (`public/sw.js`) mantiene también los
  archivos multimedia públicos ya vistos para que puedan mostrarse offline.
- **Aviso de conexión:** una banda fina estilo Windows Live Messenger aparece al
  perder la conexión («Sin conexión · Mostrando datos guardados») y muestra
  «Conexión restablecida» durante unos segundos al volver.
- **Mensajes pendientes (texto, audio, foto, vídeo y archivo):** lo que se envía
  sin conexión se guarda en una cola local en orden; los adjuntos se almacenan
  como Blob en `outbox_attachments` (IndexedDB) y la burbuja aparece al instante
  como **Pendiente**, con la foto, el audio o el vídeo visible desde el propio
  archivo local. La cola y los adjuntos sobreviven a recargas y a que se cierre
  la app. Al recuperar la red se envían de uno en uno, sin bloquear la interfaz:
  cada mensaje pasa a **Enviado** y el archivo queda en la caché multimedia del
  chat para seguir disponible sin conexión. Si el servidor rechaza un envío, la
  burbuja queda como **No enviado** para no reintentarlo en bucle.

En Android los archivos de la app ya viven dentro del WebView, así que la
recarga sin conexión funciona sin depender del service worker. En la web de
producción el service worker cachea la cáscara de la app y los archivos
estáticos para que una recarga offline siga abriendo Fiun.

## Administración

Solo la cuenta **`frankeliezers@gmail.com`** puede administrar Fiun. En la pantalla principal aparece un pequeño logo con un escudo dorado junto a la búsqueda; al pulsarlo se abre el panel con todos los usuarios registrados.

Desde el panel se pueden cambiar nombre, `@usuario`, correo, estado, mensaje, foto, portada y contraseña, además de suspender o eliminar cuentas. Las contraseñas actuales **nunca se muestran**: Supabase las guarda con hash y no permite leerlas. El panel las presenta como «protegida» y permite asignar una nueva.

La comprobación real vive en la Edge Function `fiun-admin`, que usa la clave de servicio y rechaza cualquier llamada que no venga de la cuenta administradora. Si algún día cambia ese correo, actualiza `src/config/admin.js` y el secreto `FIUN_ADMIN_EMAIL` de la función. En desarrollo se puede previsualizar el panel con datos de ejemplo abriendo `?adminPreview=1`; esa vista no otorga permisos reales y no existe en las builds de producción.

## Mensajería en tiempo real

Los chats directos usan las tablas `conversations`, `conversation_participants` y `messages` de Supabase. La app crea o recupera la conversación con `start_direct_conversation` y escucha los mensajes nuevos con Supabase Realtime, así que un mensaje enviado en un dispositivo aparece en el otro sin recargar.

Cada mensaje muestra su estado en tiempo real: **Enviado** en gris, **Recibido** en verde y **Leído** en azul. Los recibos se guardan en `messages.delivered_at` y `messages.read_at` y se actualizan con las funciones `mark_conversation_delivered` y `mark_conversation_read`.

El canal de Realtime recibe el token de la sesión restaurada (`realtime.setAuth`). Además hay un sondeo ligero cada pocos segundos y una recarga al recuperar el foco o volver desde segundo plano, para que los mensajes no dependan de cerrar y abrir la app.

### Zumbidos

Dentro de un chat, el botón del timbre envía un mensaje `kind = 'nudge'`. El zumbido suena y vibra únicamente en el dispositivo que lo recibe: el único sonido es **Zumbido Fiun**, un MP3 ligero de ~12 KB y 0,9 s (`public/sounds/zumbido-fiun.mp3` y `res/raw/fiun_nudge_default.mp3`) que se precarga solo en memoria con `preload="auto"` al arrancar, sin audios adicionales. Si el archivo no puede reproducirse, web usa un sintetizador mínimo de respaldo (`src/utils/nudgeSound.js`) y Android un tono de alarma del sistema. El reproductor nativo de Android (`FiunNudgePlayer.java`) reproduce el mismo MP3 por defecto, así que el zumbido también suena con la app cerrada. En el teléfono que lo recibe, la ventana tiembla y el mensaje de sistema muestra **«[Usuario] te ha enviado un zumbido»**; en el que lo envía solo aparece la confirmación **«Has enviado un zumbido»**, sin sonido ni vibración local. El trigger `nudges_cooldown` y la comprobación local impiden enviar más de un zumbido cada 5 segundos.

En Android el zumbido usa un plugin nativo (`FiunAlerts`): sube temporalmente el volumen de alarma y multimedia al máximo, reproduce el sonido por defecto, vibra con un patrón largo al 100 % de amplitud, enciende la pantalla y muestra la notificación **«Te han enviado un zumbido»** incluso sobre la pantalla de bloqueo. Si el usuario concede los permisos de prioridad, abre Fiun por encima de otras apps. Desde **⋮ → Herramientas → Zumbidos** se activan o desactivan los zumbidos y el botón **Probar zumbido** hace temblar toda la pantalla y reproduce el sonido por defecto.

Cada mensaje `kind = 'nudge'` genera además un evento en la tabla `nudges` mediante un trigger de Supabase. Los zumbidos y los mensajes nuevos llegan con la WebView cerrada y el teléfono bloqueado por FCM: los mensajes muestran una notificación con el remitente y reproducen el tono de notificación elegido, y los zumbidos despiertan la pantalla. Al abrir Fiun, la interfaz recupera el aviso pendiente para mostrar el banner y hacer temblar la pantalla. Fiun **no** mantiene un servicio en primer plano ni deja un aviso fijo en la barra de estado.

### Notificaciones de actividad

Las reacciones rápidas a un estado (👍 Me gusta, ❤️ Me encanta, 😂 Me divierte, 😮 Me sorprende) se registran como un mensaje especial `kind = 'status_reaction'` en la conversación directa entre quien reaccionó y el dueño de la publicación, con una instantánea del estado en `messages.status_meta`. Así quedan en el chat igual que en WhatsApp: el dueño ve «Fulano reaccionó a tu publicación con 😂 Me divierte» y quien reaccionó ve «Reaccionaste a la publicación de Fulano con 😂 Me divierte». El trigger normal de `messages` envía la notificación push (o el aviso dentro de la app si está abierta) con el nombre de quien reaccionó y ese mismo texto; si la persona cambia su reacción se actualiza el mensaje registrado.

Las respuestas a un estado ajeno y las solicitudes de seguimiento siguen guardando una fila en `activity_notifications` y avisan al destinatario: si Fiun está abierta aparece un aviso dentro de la app (y una notificación del navegador si la pestaña está en segundo plano); si está cerrada o minimizada, el trigger `fiun_activity_push` llama por `pg_net` a la Edge Function `send-push-notification`, que envía la notificación push con sonido y vibración. Al pulsar **Seguir**, la otra persona recibe el aviso «[nombre] te envió una solicitud de seguimiento». La lista de vistas propias no genera avisos.

Al bloquear a un contacto se corta la conexión, pero se recuerda si antes eran amigos: al desbloquearlo se restaura automáticamente la conexión aceptada sin necesidad de volver a enviar o aceptar una solicitud. Las solicitudes pendientes que había recibido también se conservan.

Los permisos concedidos se conservan al instalar una actualización encima de Fiun (misma firma y mismo paquete), así que las notificaciones siguen funcionando sin volver a pedir permiso. No hay receptor de arranque ni servicio en segundo plano que reactivar.

### Entrega instantánea con Firebase (FCM)

Cuando la app está cerrada, Android puede cortar el WebSocket de Supabase Realtime. Para que los mensajes, zumbidos y avisos de actividad de los estados sigan llegando en menos de un segundo, Fiun registra el token FCM de cada dispositivo en `user_push_tokens` y tres triggers (`messages`, `nudges` y `activity_notifications`) llaman por `pg_net` a la Edge Function `send-push-notification`. La función envía un mensaje **solo de datos** con `android.priority: "HIGH"`, que despierta el teléfono incluso en Doze o con la pantalla apagada.

`FiunFirebaseMessagingService` recibe ese mensaje sin abrir la app y muestra el aviso con el sonido, la vibración y el encendido breve de pantalla propios de Fiun. Es el único camino de entrega con la app cerrada, así que Fiun nunca deja una notificación fija de servicio activo. El secreto entre los triggers y la función se genera en Supabase Vault; solo hay que configurar las credenciales de Firebase. La guía completa está en [`docs/push-notifications.md`](docs/push-notifications.md).

Para no configurar nada a mano después de descargar los dos JSON de Firebase, ejecuta `npm run setup:fcm -- --service-account "ruta" --google-services "ruta" --delete-service-account`. El script valida el paquete `com.fiun.app`, copia `google-services.json`, guarda el secreto `GOOGLE_SERVICES_JSON` en GitHub y sube los secretos a Supabase si existe `SUPABASE_ACCESS_TOKEN`. Antes de cada build, `npm run check:secrets` impide que se suba una clave privada al repositorio.

### Notas de voz

El botón del micrófono, junto a la caja de texto, graba una nota de voz con `MediaRecorder` y un cronómetro visible. Mientras graba se puede **cancelar**, **detener para escuchar una vista previa** o **enviar directamente**. Si el micrófono no está concedido o el navegador no soporta ningún formato de audio, se muestra un aviso claro sin perder la conversación.

El audio se sube al bucket público `chat_media` dentro de la carpeta del usuario (`userId/conversationId/archivo`). El mensaje se guarda en `messages` con `kind = 'audio'`, `attachment_url` y `attachment_duration_ms`, así que llega en tiempo real por el mismo canal de Supabase Realtime. En la burbuja se muestra un reproductor compacto con play/pausa, duración total, tiempo transcurrido y avance por barras; funciona igual en mensajes enviados y recibidos, en móvil y escritorio.

En escritorio (web) el zumbido suena más fuerte y hace temblar la interfaz. Si la pestaña está en segundo plano, muestra una notificación del navegador (cuando se concede el permiso) y solicita un `Wake Lock` para mantener la pantalla activa. Por seguridad, ningún navegador puede encender un equipo bloqueado ni mostrar avisos por encima del bloqueo del sistema operativo.

### Accesos rápidos del chat

Sobre la caja de texto hay una fila de accesos rápidos: **Guiños** abre un panel de emojis que se insertan en el mensaje, **Adjuntar** envía una foto (se reduce y comprime antes de subirla a `chat_media` con `kind = 'image'`), **Zumbido** mantiene el timbre clásico y **Ubicación** comparte las coordenadas actuales con un enlace que se abre en el mapa. Las fotos se muestran en la burbuja y se pueden ampliar tocándolas; los enlaces de ubicación se presentan como una tarjeta compacta con el texto **Abrir en el mapa**.

**Herramientas** vive en el menú **⋮** de la cabecera (ya no ocupa un botón del dock inferior). Su pantalla es un menú de opciones: **Zumbidos** abre una subpantalla con el interruptor y la prueba de sonido, y el botón de volver (o el gesto de retroceso de Android) regresa a la lista de Herramientas. También incluye **Notificación**, que abre una subpantalla con **Elegir sonido de notificación** y el tono activo, y **Restringir estados del carrusel** (antes dentro de Personalizar).

### Gestos en los mensajes

Dentro de un chat, cada burbuja se puede arrastrar horizontalmente con el dedo o con el ratón. Arrastrar hacia la derecha y soltar (a partir de 64 px) cita el mensaje en el compositor para responderlo; arrastrar hacia la izquierda abre la hoja **Reenviar mensaje** con los demás contactos de Fiun. Una pista descartable en la parte superior del hilo explica ambos gestos y recuerda la preferencia en `localStorage`.

Las citas y los reenvíos muestran siempre el contenido real: miniatura de la foto, nota de voz con su duración o tarjeta de ubicación, tanto en la hoja de reenvío como en la barra de respuesta y dentro de la burbuja. Si se reenvía una respuesta, la cita original se conserva en el mensaje reenviado (`messages.forward_quote`) para que quien lo recibe entienda el contexto.

La burbuja acompaña el dedo con resistencia en los extremos y muestra un icono de acción que se ilumina al superar el umbral; en Android vibra brevemente al alcanzarlo. El gesto no interfiere con el desplazamiento vertical ni con los clics en fotos, notas de voz, enlaces, citas o el menú **⋮**, y evita clics accidentales al soltar. Los zumbidos no se pueden reenviar y los mensajes pendientes o fallidos deben esperar antes de responderse, igual que desde el menú de opciones.

Mantener presionado un mensaje abre una barra flotante con las reacciones típicas: **👍 Me gusta**, **❤️ Me encanta**, **😂 Me divierte**, **😮 Me sorprende**, **😢 Me entristece** y **🙏 Gracias**. Cada cuenta guarda una sola reacción por mensaje en `message_reactions`: tocar la misma reacción la quita, elegir otra la cambia y las demás personas la ven en tiempo real. Las reacciones acumuladas aparecen como pastillas bajo la burbuja y también se pueden poner o quitar desde **⋮ → Opciones del mensaje**.

Cuando llega un mensaje de texto se reproduce el tono de notificación activo en el dispositivo que lo recibe. El tono por defecto es **Aviso Fiun**, un MP3 ligero de ~8 KB y 0,6 s sin silencios extra (`public/sounds/notificacion-fiun.mp3` y `res/raw/fiun_notification_default.mp3`), independiente del sonido de zumbido y con su propia clave de almacenamiento. El tono se elige desde **⋮ → Herramientas → Notificación → Elegir sonido de notificación** (incluye **Aviso Fiun** y **Bip clásico**); en web y WebView se precarga solo el tono activo en memoria y en Android el reproductor nativo usa el mismo preset con la app cerrada o minimizada. Al enviar no se reproduce ningún sonido, salvo el propio zumbido.

## Estados reales

Los estados se guardan en la tabla `statuses` de Supabase (24 horas de duración, con RLS y Realtime). Se puede publicar **texto, foto o vídeo de hasta 1 minuto**; las fotos y los vídeos se suben al bucket público `statuses` y el tipo se guarda en `media_type` / `media_duration_ms`. Las fotos se reducen antes de subirlas y los envíos se reintentan ante cortes de red. La pestaña **Estados** muestra arriba, a todo el ancho, los estados propios con su contador de vistas (`status_views`) y debajo un carrusel de globos circulares estilo Windows Live Messenger con los estados de los demás: el globo que queda al frente se agranda, se puede deslizar o usar las flechas, y al tocarlo se abre la vista rápida. El carrusel de la pantalla principal solo aparece cuando otra persona publicó un estado activo; no se muestran estados de ejemplo fuera del modo de desarrollo. Las horas de toda la app se muestran en formato de 12 horas.

El visor de estados ocupa toda la pantalla con la foto o el vídeo a sangre, al estilo de WhatsApp: arriba están la barra de progreso, el autor, el tiempo transcurrido, la ubicación (si se añadió), el botón de cerrar y el menú **⋮**; debajo del encabezado aparece la pastilla de música cuando el estado tiene una canción asociada. Abajo se muestran el pie de foto, la etiqueta de Fiun, la barra **Responder a…** con selector de emojis, las reacciones rápidas (👍 ❤️ 😂 😮) y el botón **Zumbido**, que envía un zumbido real a la persona autora del estado (creando el chat directo si aún no existe). La pista **Desliza para chatear** (o deslizar hacia arriba) abre la conversación; deslizar hacia abajo cierra el visor.

Las reacciones se guardan en `status_reactions` (`like`, `love`, `funny`, `wow`) y además quedan registradas como mensaje `status_reaction` en el chat directo con la persona autora del estado; las respuestas y comentarios viven en `status_comments` y, si el estado es propio, se puede consultar quién lo vio (`get_status_viewers`), compartirlo o eliminarlo antes de que terminen las 24 horas. Al publicar un estado se pueden añadir una ubicación (a mano o usando la ubicación actual del dispositivo) y una canción; se guardan en las columnas `location` y `music` de `statuses`. El temporizador y los vídeos se pausan mientras se escribe una respuesta o hay un panel abierto. También se pausan al mantener presionado el estado y se reanudan al soltarlo, conservando el tiempo restante. Las miniaturas de los estados de vídeo muestran un fotograma real del vídeo.

### Compartir estados

El visor de estados incluye un botón **Compartir**. Abre una hoja con accesos directos a **Facebook**, **TikTok**, **Instagram**, otras apps y copiar enlace. En Facebook se usa el diálogo público con la vista previa de Fiun; en TikTok e Instagram se abre la hoja nativa del teléfono para elegir la app. Si el dispositivo no admite compartir directamente, el enlace se copia al portapapeles para pegarlo manualmente.

`index.html` incluye metadatos Open Graph y Twitter Card para que, al publicar el enlace de la app, Facebook y las demás redes muestren el nombre y el icono de Fiun. La URL pública se puede fijar con `VITE_PUBLIC_APP_URL`; en la web se detecta automáticamente y en Android se usa la release de Fiun si no está configurada.

## Perfil

La tabla `profiles` guarda `avatar_url` y `banner_url`. En **Configuración → Cuenta** se puede subir o cambiar el banner y la foto; al elegir una imagen se abre un cuadro para elegir el encuadre (posición y zoom) sin recortar la imagen. El encuadre queda guardado (en la URL remota como `#fiun-frame=x,y,zoom` y en el perfil local como `photoFraming`/`bannerFraming`) y se aplica con CSS `object-fit: cover` + `object-position`, de modo que volver a cargar o sincronizar el perfil nunca lo pierde. Los botones **Ajustar banner** y **Ajustar foto** permiten cambiar solo el encuadre cuando la imagen ya está subida.

La subida se adapta automáticamente al límite del bucket `avatars`: si la imagen original cabe y su formato está permitido se sube intacta; si no, se recomprime conservando primero la resolución completa y bajando solo la calidad necesaria, y si aun así el servidor la rechaza por tamaño o formato se reintenta con un objetivo menor hasta que quepa. Así nunca aparece el error «The object exceeded the maximum allowed size» y la imagen completa queda en la mejor calidad que el servidor permite.

Los estados de foto funcionan igual: al elegir una foto se abre el ajuste de encuadre, que se guarda junto al archivo original y se aplica en el compositor, las tarjetas y el carrusel. Los archivos originales se conservan intactos y se cachean localmente.

Tocar la foto de perfil, el banner o un estado (propio o de un contacto) en cualquier parte de la app abre el visor a pantalla completa con la imagen original completa, sin recortes (`object-fit: contain`) y con toda su calidad. En el visor se puede hacer zoom con doble toque o pinza (y doble clic en escritorio), arrastrar para recorrer la imagen ampliada y elegir **Ver tamaño real** en el menú **⋮** para verla al 100 % de sus píxeles. El visor usa la caché local para abrir al instante y no emplea fondos desenfocados ni `backdrop-filter` costosos, pensando en teléfonos de gama baja.

## Verificación de correo

Los registros con **correo y contraseña** deben confirmar su correo antes de iniciar sesión. El trigger `public.auto_confirm_new_users` sobre `auth.users` solo marca como confirmados a los usuarios que entran con un proveedor OAuth (Google), porque el proveedor ya verificó el correo. La confirmación de correo debe estar activa en Supabase (Authentication → Providers → Email → Confirm email).

## Android

El instalador se publica en las releases de GitHub: https://github.com/POMPILIO01/fiun/releases

El inicio de sesión con Google abre el navegador del sistema y vuelve a la app mediante el deep link `fiun://auth-callback`. Para que funcione, esa URL debe estar en **Supabase → Authentication → URL Configuration → Redirect URLs**. La build de producción se genera con `./gradlew assembleRelease` y no activa el modo de prueba.

> Importante: los APK que se comparten con otras personas deben ser builds normales (`assembleRelease`/`assembleDebug`). No uses `npx cap run android --livereload` ni configures `server.url` apuntando a `http://127.0.0.1:5173`: en otro teléfono esa dirección no existe y el login con Google termina en `ERR_CONNECTION_REFUSED`.

## Modo de desarrollo

`DEV_MODE` solo está activo con `npm run dev` (`import.meta.env.DEV`). En esa build la app entra con un usuario de prueba y se puede pasar al login real desde **⋮ → Iniciar sesión** o abriendo `?auth=1`. Las builds de producción (`npm run build`) no activan el modo de prueba: muestran el login y, cuando hay sesión, el menú muestra **Cerrar sesión**.

## React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.
