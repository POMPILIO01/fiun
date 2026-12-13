# Notificaciones push de Fiun (FCM)

Fiun entrega mensajes y zumbidos al instante con **Firebase Cloud Messaging HTTP v1**
cuando la app está cerrada o el teléfono bloqueado. El WebSocket de Supabase
Realtime se sigue usando cuando la app está abierta; FCM es la vía de alta
prioridad en segundo plano.

## Cómo funciona

1. La app guarda el token FCM del dispositivo en `public.user_push_tokens`
   mediante la RPC `fiun_register_push_token`.
2. Un trigger `AFTER INSERT` en `public.messages` (y otro en `public.nudges`)
   llama por `pg_net` a la Edge Function `send-push-notification`.
3. La función resuelve el destinatario, busca sus tokens y envía un mensaje de
   **solo datos** con `android.priority: "HIGH"`.
4. `FiunFirebaseMessagingService` recibe el mensaje aunque Fiun esté cerrada y
   muestra el aviso con el sonido, la vibración y el encendido breve de pantalla
   propios de Fiun. Nunca abre la app por encima del bloqueo: solo deja la
   notificación superior. Al tocarla se abre Fiun con normalidad.
5. El sondeo de `FiunPriorityService` sigue activo como respaldo de batería y
   comparte la lista de IDs ya avisados, así que no hay avisos duplicados.

El secreto compartido entre los triggers y la función se genera solo en la
migración y se guarda cifrado en **Supabase Vault**. No hay que copiarlo a mano.

## 1. Credenciales de Firebase para Android (obligatorio)

1. Entra en [console.firebase.google.com](https://console.firebase.google.com)
   y crea un proyecto (o usa uno existente).
2. **Añadir app → Android**:
   - Nombre del paquete: `com.fiun.app`
   - Puedes omitir el SHA-1 salvo que uses Google Sign-In mediante Firebase.
3. Descarga `google-services.json` y guárdalo exactamente en:

   ```
   android/app/google-services.json
   ```

4. Para que el workflow de GitHub compile el APK con push, crea el secreto
   `GOOGLE_SERVICES_JSON` en **GitHub → Settings → Secrets and variables →
   Actions** y pega el contenido completo del archivo.

> Si este archivo falta, la app arranca igual y el sondeo nativo sigue
> funcionando, pero Android no podrá obtener un token FCM.

## 2. Cuenta de servicio para que Supabase envíe el push

En Firebase: **Configuración del proyecto → Cuentas de servicio → Firebase
Admin SDK → Generar nueva clave privada**. Se descarga un JSON con estos campos:

| Campo del JSON | Variable de Supabase |
| --- | --- |
| `project_id` | `FIREBASE_PROJECT_ID` |
| `client_email` | `FIREBASE_CLIENT_EMAIL` |
| `private_key` | `FIREBASE_PRIVATE_KEY` |

Añádelas en **Supabase → Project Settings → Edge Functions → Secrets** (o
`supabase secrets set`). Para `FIREBASE_PRIVATE_KEY` pega la clave completa,
incluidas las líneas `-----BEGIN PRIVATE KEY-----` y
`-----END PRIVATE KEY-----`. La función acepta tanto saltos de línea reales
como `\n` escapados.

Variables exactas:

```bash
FIREBASE_PROJECT_ID=mi-proyecto-1234
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxxxx@mi-proyecto-1234.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nMIIE...\n-----END PRIVATE KEY-----\n"
```

Opcional:

```bash
FIUN_PUBLIC_APP_URL=https://tu-dominio.com/fiun/
```

## 3. Web Push (opcional, navegadores)

En Firebase: **Configuración del proyecto → General → Tus apps → Web** y copia
la configuración. Después activa **Cloud Messaging → Certificados push web** y
genera un par de claves VAPID.

Añade a `.env.local` (y a los secretos de GitHub Actions con el mismo nombre):

```bash
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=mi-proyecto.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=mi-proyecto-1234
VITE_FIREBASE_STORAGE_BUCKET=mi-proyecto.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=1234567890
VITE_FIREBASE_APP_ID=1:1234567890:web:abcdef
VITE_FIREBASE_VAPID_KEY=BP_...
```

Si estas variables faltan, la web usa solo Realtime y el registro push se
desactiva sin errores.

## 4. Desplegar la función y la migración

La migración `20261213060000_user_push_tokens.sql` ya se aplica con el resto de
migraciones. Para desplegar la función manualmente:

```bash
supabase functions deploy send-push-notification --no-verify-jwt
```

`--no-verify-jwt` es intencionado: la función valida su propio secreto de
webhook (`x-fiun-webhook-secret`), que solo conocen los triggers de la base de
datos. Las llamadas externas sin ese secreto reciben `401`.

## 5. Comprobar que todo está conectado

```sql
-- Tokens registrados por dispositivo
select user_id, platform, updated_at, left(token, 12) || '…' as token
from public.user_push_tokens
order by updated_at desc;

-- Últimas llamadas de pg_net a la función
select id, status_code, left(content, 200) as respuesta, created_at
from net._http_response
order by created_at desc
limit 10;

-- Triggers activos
select tgname, tgrelid::regclass
from pg_trigger
where tgname in ('fiun_message_push', 'fiun_nudge_push');
```

Si `FIREBASE_*` todavía no está configurado, la función responde
`{"ok":false,"skipped":"firebase_not_configured"}` y no rompe el envío de
mensajes. En cuanto pegues los secretos, el siguiente mensaje ya llega por FCM
sin tocar código.

## 6. Notas de comportamiento

- **Prioridad**: en FCM HTTP v1 el valor correcto es `HIGH` (mayúsculas); es el
  equivalente al `priority: "high"` de la API antigua y despierta el
  dispositivo en Doze con la pantalla apagada.
- **Solo datos en Android**: el payload no lleva bloque `notification`, por eso
  Fiun controla el sonido y evita duplicar el aviso. En web/iOS sí se incluye
  `notification` porque el sistema la muestra directamente.
- **Bloqueo**: no se usan pantallas completas ni `fullScreenIntent`. La
  notificación se queda en la barra superior y no abre Fiun encima del bloqueo.
- **Tokens inválidos**: si FCM devuelve `UNREGISTERED` o `INVALID_ARGUMENT`, la
  función borra ese token de `user_push_tokens` automáticamente.
- **Cambio de cuenta en el mismo móvil**: la RPC reasigna el token al usuario
  actual en vez de dejar avisos del usuario anterior.
