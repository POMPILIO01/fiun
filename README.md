# Fiun

Aplicación de mensajería para Android (Capacitor) y escritorio, construida con React + Vite.

## Actualizaciones

Cada compilación (`npm run build`) genera `version.json` con la versión y un `buildId` único. La app consulta ese archivo al arrancar, cada minuto y al recuperar el foco; si detecta una build distinta muestra un aviso flotante estilo Windows Live Messenger con **Actualizar ahora** y **Más tarde**, sin recargar nunca por su cuenta.

## Sesión

Supabase guarda la sesión en `localStorage` (`persistSession` + `autoRefreshToken`), así que se mantiene al cerrar la pestaña, el navegador o reiniciar el dispositivo. Solo se cierra desde el menú **⋮ → Cerrar sesión**.

## Mensajería en tiempo real

Los chats directos usan las tablas `conversations`, `conversation_participants` y `messages` de Supabase. La app crea o recupera la conversación con `start_direct_conversation` y escucha los mensajes nuevos con Supabase Realtime, así que un mensaje enviado en un dispositivo aparece en el otro sin recargar.

Cada mensaje muestra su estado en tiempo real: **Enviado** en gris, **Recibido** en verde y **Leído** en azul. Los recibos se guardan en `messages.delivered_at` y `messages.read_at` y se actualizan con las funciones `mark_conversation_delivered` y `mark_conversation_read`.

El canal de Realtime recibe el token de la sesión restaurada (`realtime.setAuth`). Además hay un sondeo ligero cada pocos segundos y una recarga al recuperar el foco o volver desde segundo plano, para que los mensajes no dependan de cerrar y abrir la app.

### Zumbidos

Dentro de un chat, el botón del timbre envía un mensaje `kind = 'nudge'`. En el dispositivo que lo recibe, la interfaz vibra, tiembla y reproduce un sonido rítmico sintetizado, además de mostrar el aviso con el nombre de quien lo envía.

## Estados reales

Los estados se guardan en la tabla `statuses` de Supabase (24 horas de duración, con RLS y Realtime). El carrusel de la pantalla principal solo aparece cuando otra persona publicó un estado activo; no se muestran estados de ejemplo fuera del modo de desarrollo.

## Perfil

La tabla `profiles` guarda `avatar_url` y `banner_url`. En **Configuración → Cuenta** se puede subir o cambiar el banner y la foto; ambos quedan en el borrador y se aplican con **Guardar cambios**.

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
