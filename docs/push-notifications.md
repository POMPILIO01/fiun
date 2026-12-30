# Notificaciones push de Fiun (FCM)

Fiun entrega mensajes y zumbidos al instante con **Firebase Cloud Messaging HTTP v1**
cuando la app está cerrada o el teléfono bloqueado. El WebSocket de Supabase
Realtime se sigue usando cuando la app está abierta; FCM es la vía de alta
prioridad en segundo plano.

## Cómo funciona

1. La app guarda el token FCM del dispositivo en `public.user_push_tokens`
   mediante la RPC `fiun_register_push_token`.
2. Triggers `AFTER INSERT` en `public.messages`, `public.nudges` y
   `public.activity_notifications` (reacciones, respuestas a estados y
   solicitudes de seguimiento) llaman por `pg_net` a la Edge Function
   `send-push-notification`.
3. La función resuelve el destinatario, busca sus tokens y envía un mensaje de
   **solo datos** con `android.priority: "HIGH"`.
4. `FiunFirebaseMessagingService` recibe el mensaje aunque Fiun esté cerrada y
   muestra el aviso con el sonido, la vibración y el encendido breve de pantalla
   propios de Fiun. Nunca abre la app por encima del bloqueo: solo deja la
   notificación superior. Al tocarla se abre Fiun con normalidad. En cuanto
   entra un mensaje ajeno, el servicio nativo llama a
   `fiun_mark_delivered_from_device` con el token FCM del dispositivo para
   marcar «Recibido» aunque la app siga cerrada.
5. Fiun no mantiene servicios en primer plano ni deja una notificación fija en la
   barra de estado. Con la app abierta, Supabase Realtime y la WebView se
   encargan de la interfaz; con la app cerrada, FCM es la única vía de entrega y
   nunca se duplican avisos.

El secreto compartido entre los triggers y la función se genera solo en la
migración y se guarda cifrado en **Supabase Vault**. No hay que copiarlo a mano.

## Automatización recomendada

Firebase exige una sesión interactiva de Google con 2FA para crear el proyecto
y descargar la clave de servicio. Ese paso **no se puede automatizar de forma
segura** sin que tú inicies sesión. Los dos JSON se descargan una vez; el resto
lo hace este repositorio:

```powershell
# 1. Descarga google-services.json y el JSON de la cuenta de servicio
#    (ver los clics exactos más abajo).

# 2. Opcional: token de Supabase para subir los secretos sin tocar el dashboard.
#    Créalo en https://supabase.com/dashboard/account/tokens
$env:SUPABASE_ACCESS_TOKEN = "sbp_..."

# 3. Un solo comando:
npm run setup:fcm -- `
  --service-account "C:\Users\frank\Desktop\firebase-service-account.json" `
  --google-services "C:\Users\frank\Downloads\google-services.json" `
  --delete-service-account
```

El script:

- Valida que `google-services.json` sea del paquete **`com.fiun.app`**.
- Comprueba que los dos JSON sean del **mismo proyecto** de Firebase.
- Copia `google-services.json` a `android/app/` (ruta ignorada por Git).
- Guarda el secreto **`GOOGLE_SERVICES_JSON`** en GitHub Actions con `gh`.
- Si hay `SUPABASE_ACCESS_TOKEN`, sube `FIREBASE_PROJECT_ID`,
  `FIREBASE_CLIENT_EMAIL` y `FIREBASE_PRIVATE_KEY` a Supabase.
- Con `--delete-service-account`, borra el JSON de la cuenta de servicio cuando
  confirma que los secretos ya están en Supabase. Si los pegaste a mano en el
  dashboard, añade `--secrets-already-set`.
- **Nunca imprime la clave privada.**

Si configuras los secretos a mano y quieres borrar el JSON descargado:

```powershell
npm run setup:fcm -- `
  --service-account "C:\Users\frank\Desktop\firebase-service-account.json" `
  --google-services "C:\Users\frank\Downloads\google-services.json" `
  --skip-supabase --secrets-already-set --delete-service-account
```

Si no tienes `SUPABASE_ACCESS_TOKEN`, el script te deja los tres valores
preparados y te indica dónde pegarlos. También puedes ejecutarlo en modo
prueba sin tocar nada:

```powershell
npm run setup:fcm -- --service-account "..." --google-services "..." --dry-run
```

Antes de cada build, `npm run check:secrets` (también se ejecuta en el workflow)
falla si detecta una credencial rastreada por Git.

## 1. Crear el proyecto y registrar Android (clics exactos)

1. Abre <https://console.firebase.google.com/> e inicia sesión con la cuenta de
   Google que será dueña del proyecto.
2. Pulsa **Crear un proyecto** (o *Add project*).
   - Nombre: `Fiun`.
   - ID: el que te proponga; apunta el ID final (por ejemplo `fiun-app-1234`).
   - Desactiva Google Analytics si no lo necesitas.
   - **Crear proyecto** → **Continuar**.
3. En la pantalla del proyecto, pulsa el icono **Android** (o
   *Agregar app → Android*).
   - **Nombre del paquete**: `com.fiun.app`
   - **Apodo de la app**: `Fiun`
   - SHA-1: opcional, se puede omitir.
   - **Registrar app**.
4. En el paso de configuración, pulsa **Descargar google-services.json**.
   - Guarda el archivo en el escritorio o en Descargas. **No lo abras ni lo
     edites**; el script lo copia a `android/app/`.
   - Pulsa **Siguiente** → **Continuar a la consola**.
5. Ve a **Cloud Messaging** en el menú izquierdo
   (<https://console.firebase.google.com/project/_/settings/cloudmessaging>).
   Comprueba que **Firebase Cloud Messaging API (V1)** esté **Habilitada**.
   Si aparece un botón **Habilitar**, púlsalo. Es imprescindible para HTTP v1.
6. Abre la rueda dentada → **Configuración del proyecto** → pestaña **Cuentas de
   servicio**.
7. Pulsa **Generar nueva clave privada** → **Generar clave**.
   - Se descarga un JSON llamado `fiun-xxxx-firebase-adminsdk-xxxxx.json`.
   - Guárdalo **fuera del repositorio** (por ejemplo en el Escritorio). Ese
     archivo contiene la clave privada: nunca lo subas a GitHub.
8. Ejecuta el comando de `npm run setup:fcm` de la sección anterior.

> Si tu cuenta no puede crear proyectos, necesitas el rol **Owner** o
> **Editor** en la organización de Google Cloud/Firebase. El plan gratuito
> Spark es suficiente para FCM.

## 2. Cuenta de servicio: qué campos se usan

El JSON de la cuenta de servicio tiene este aspecto (valores de ejemplo):

```json
{
  "type": "service_account",
  "project_id": "fiun-app-1234",
  "private_key_id": "...",
  "private_key": "-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n",
  "client_email": "firebase-adminsdk-xxxxx@fiun-app-1234.iam.gserviceaccount.com"
}
```

| Campo del JSON | Secreto de Supabase |
| --- | --- |
| `project_id` | `FIREBASE_PROJECT_ID` |
| `client_email` | `FIREBASE_CLIENT_EMAIL` |
| `private_key` | `FIREBASE_PRIVATE_KEY` |

La Edge Function acepta la clave con saltos de línea reales o con `\n`
escapados; normaliza ambos formatos.

## 3. Configurar los secretos en Supabase

Con `SUPABASE_ACCESS_TOKEN`, el script los sube solo. Si prefieres hacerlo a
mano:

1. Abre <https://supabase.com/dashboard/project/wihrlboytacfkwxebwjm/functions/secrets>
   (o **Edge Functions → Secrets**).
2. Pulsa **Add new secret** tres veces:
   - `FIREBASE_PROJECT_ID` → valor de `project_id`.
   - `FIREBASE_CLIENT_EMAIL` → valor de `client_email`.
   - `FIREBASE_PRIVATE_KEY` → valor completo de `private_key`, incluidas las
     líneas `-----BEGIN PRIVATE KEY-----` y `-----END PRIVATE KEY-----`.
3. Guarda. No hace falta volver a desplegar la función; Supabase reinicia el
   runtime con los secretos nuevos.

Opcional:

```bash
FIUN_PUBLIC_APP_URL=https://tu-dominio.com/fiun/
```

## 4. GitHub Actions: `GOOGLE_SERVICES_JSON`

El APK se compila en CI y el archivo `google-services.json` está ignorado por
Git. El workflow lo reconstruye desde el secreto del repositorio.

- Automático: el script ejecuta
  `gh secret set GOOGLE_SERVICES_JSON --repo POMPILIO01/fiun` y le pasa el
  contenido de `android/app/google-services.json` por entrada estándar.
- Manual: <https://github.com/POMPILIO01/fiun/settings/secrets/actions> →
  **New repository secret** → nombre `GOOGLE_SERVICES_JSON` → pega el contenido
  completo de `android/app/google-services.json`.

Después lanza otra build:

```powershell
gh workflow run android-release.yml
# o haz cualquier push a main
```

**Importante:** el APK v1.14.23 se compiló sin ese secreto, así que todavía no
registra tokens FCM. La primera build con `GOOGLE_SERVICES_JSON` activa FCM de
verdad.

## 5. Web Push (opcional, navegadores)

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

## 6. Desplegar la función y la migración

La migración `20261213060000_user_push_tokens.sql` ya está aplicada. Para
desplegar la función manualmente:

```bash
supabase functions deploy send-push-notification --no-verify-jwt
```

`--no-verify-jwt` es intencionado: la función valida su propio secreto de
webhook (`x-fiun-webhook-secret`), que solo conocen los triggers de la base de
datos. Las llamadas externas sin ese secreto reciben `401`.

## 7. Comprobar que todo está conectado

```sql
-- Tokens registrados por dispositivo
select user_id, platform, updated_at, left(token, 12) || '…' as token
from public.user_push_tokens
order by updated_at desc;

-- Últimas llamadas de pg_net a la función
select id, status_code, left(content, 200) as respuesta, created
from net._http_response
order by created desc
limit 10;

-- Triggers activos
select tgname, tgrelid::regclass
from pg_trigger
where tgname in ('fiun_message_push', 'fiun_nudge_push', 'fiun_activity_push');
```

Si `FIREBASE_*` todavía no está configurado, la función responde
`{"ok":false,"skipped":"firebase_not_configured"}` y no rompe el envío de
mensajes. En cuanto pegues los secretos, el siguiente mensaje ya llega por FCM
sin tocar código.

## 8. Seguridad

- `android/app/google-services.json` está en `.gitignore`.
- Los patrones `*firebase-adminsdk*.json`, `*service-account*.json`,
  `*serviceAccount*.json`, `*.pem` y `*.p12` también están ignorados.
- `npm run check:secrets` falla si un archivo de credenciales está rastreado o
  si un JSON de cuenta de servicio queda sin ignorar. El workflow lo ejecuta
  antes de compilar.
- Elimina el JSON de la cuenta de servicio después de configurar Supabase
  (`--delete-service-account`) y no lo subas nunca a GitHub.
- Si una clave privada llegó a subirse, **rótala** en Firebase/Google Cloud y
  actualiza los secretos.

## 9. Notas de comportamiento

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
