# Fiun

Aplicación de mensajería para Android (Capacitor) y escritorio, construida con React + Vite.

## Actualizaciones

Cada compilación (`npm run build`) genera `version.json` con la versión y un `buildId` único. La app consulta ese archivo al arrancar, cada minuto y al recuperar el foco; si detecta una build distinta muestra un aviso flotante estilo Windows Live Messenger con **Actualizar ahora** y **Más tarde**, sin recargar nunca por su cuenta.

## Sesión

Supabase guarda la sesión en `localStorage` (`persistSession` + `autoRefreshToken`), así que se mantiene al cerrar la pestaña, el navegador o reiniciar el dispositivo. Solo se cierra desde el menú **⋮ → Cerrar sesión**.

## Mensajería en tiempo real

Los chats directos usan las tablas `conversations`, `conversation_participants` y `messages` de Supabase. La app crea o recupera la conversación con `start_direct_conversation` y escucha los mensajes nuevos con Supabase Realtime, así que un mensaje enviado en un dispositivo aparece en el otro sin recargar.

Cada mensaje muestra su estado en tiempo real: **Enviado** en gris, **Recibido** en verde y **Leído** en azul. Los recibos se guardan en `messages.delivered_at` y `messages.read_at` y se actualizan con las funciones `mark_conversation_delivered` y `mark_conversation_read`.

## Verificación de correo

Por ahora la confirmación por correo está desactivada: el trigger `public.auto_confirm_new_users` sobre `auth.users` confirma a los usuarios nuevos al registrarse y evita que se envíe el correo. Para volver a exigir la confirmación, elimina ese trigger:

```sql
drop trigger if exists auto_confirm_new_users on auth.users;
```

## Android

El instalador se publica en las releases de GitHub: https://github.com/POMPILIO01/fiun/releases

El inicio de sesión con Google abre el navegador del sistema y vuelve a la app mediante el deep link `fiun://auth-callback`. La build de producción se genera con `./gradlew assembleRelease` y no activa el modo de prueba.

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
