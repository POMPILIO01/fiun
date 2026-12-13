#!/usr/bin/env node
/**
 * Configura FCM para Fiun con los dos JSON que descarga el usuario:
 *
 *   node scripts/configure-fcm.mjs \
 *     --service-account "C:\ruta\firebase-service-account.json" \
 *     --google-services "C:\ruta\google-services.json" \
 *     --delete-service-account
 *
 * - Valida que google-services.json sea del paquete com.fiun.app y que ambos
 *   archivos pertenezcan al mismo proyecto de Firebase.
 * - Copia google-services.json a android/app/ (ruta ignorada por Git).
 * - Guarda el secreto GOOGLE_SERVICES_JSON en GitHub Actions con `gh`.
 * - Si existe SUPABASE_ACCESS_TOKEN, sube FIREBASE_PROJECT_ID,
 *   FIREBASE_CLIENT_EMAIL y FIREBASE_PRIVATE_KEY a Supabase.
 * - Nunca imprime la clave privada.
 *
 * Requisitos opcionales:
 *   gh autenticado (para el secreto de GitHub)
 *   SUPABASE_ACCESS_TOKEN con permiso edge_functions_secrets_write
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  unlinkSync,
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PACKAGE_NAME = 'com.fiun.app'
const DEFAULT_REPO = 'POMPILIO01/fiun'
const DEFAULT_PROJECT_REF = 'wihrlboytacfkwxebwjm'
const GITHUB_SECRET = 'GOOGLE_SERVICES_JSON'

const args = process.argv.slice(2)

function hasFlag(name) {
  return args.includes(name)
}

function option(name, fallback = '') {
  const index = args.indexOf(name)
  if (index < 0) return fallback

  const value = args[index + 1]
  return value && !value.startsWith('--') ? value : fallback
}

function fail(message) {
  console.error(`\n[ERROR] ${message}\n`)
  process.exit(1)
}

function ok(message) {
  console.log(`[OK] ${message}`)
}

function info(message) {
  console.log(`[INFO] ${message}`)
}

function warn(message) {
  console.warn(`[WARN] ${message}`)
}

function readJson(file, label) {
  if (!file || !existsSync(file)) {
    fail(`No encuentro ${label}: ${file || '(ruta vacía)'}`)
  }

  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    fail(`${label} no es un JSON válido: ${error.message}`)
  }
}

function isInsideRepo(file) {
  const rel = relative(ROOT, file)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

function gitIgnored(file) {
  const result = spawnSync('git', ['check-ignore', '-q', file], {
    cwd: ROOT,
    stdio: 'ignore',
  })

  return result.status === 0
}

function ensureGitAndGhOnPath() {
  if (process.platform !== 'win32') return

  const extra = [
    'C:\\Program Files\\Git\\cmd',
    'C:\\Program Files\\GitHub CLI',
  ].filter((path) => existsSync(path))

  if (extra.length > 0) {
    process.env.PATH = `${extra.join(';')};${process.env.PATH ?? ''}`
  }
}

function showHelp() {
  console.log(`
Uso:
  node scripts/configure-fcm.mjs --service-account <json> [opciones]

Obligatorio:
  --service-account <ruta>   JSON de la cuenta de servicio de Firebase.

Opcionales:
  --google-services <ruta>   google-services.json descargado.
                             Por defecto: android/app/google-services.json
  --project-ref <ref>        Proyecto Supabase. Por defecto: ${DEFAULT_PROJECT_REF}
  --repo <owner/repo>        Repositorio GitHub. Por defecto: ${DEFAULT_REPO}
  --skip-github-secret       No guarda GOOGLE_SERVICES_JSON en GitHub.
  --skip-supabase            No sube los secretos a Supabase.
  --secrets-already-set      Confirma que ya pegaste los secretos en Supabase
                             (permite borrar el JSON con --delete-service-account).
  --delete-service-account   Borra el JSON de cuenta de servicio tras subir
                             los secretos a Supabase.
  --dry-run                  Valida y muestra lo que haría, sin escribir.
  --help                     Muestra esta ayuda.

Para subir secretos a Supabase automáticamente:
  $env:SUPABASE_ACCESS_TOKEN = "sbp_..."
  (créalo en https://supabase.com/dashboard/account/tokens)
`)
}

if (hasFlag('--help') || hasFlag('-h')) {
  showHelp()
  process.exit(0)
}

const dryRun = hasFlag('--dry-run')
const skipGithub = hasFlag('--skip-github-secret')
const skipSupabase = hasFlag('--skip-supabase')
const secretsAlreadySet = hasFlag('--secrets-already-set')
const deleteServiceAccount = hasFlag('--delete-service-account')
const repo = option('--repo', DEFAULT_REPO)
const projectRef = option('--project-ref', DEFAULT_PROJECT_REF)
const serviceAccountArg = option('--service-account')
const googleServicesArg = option(
  '--google-services',
  join(ROOT, 'android', 'app', 'google-services.json'),
)

if (!serviceAccountArg) {
  showHelp()
  fail('Falta --service-account <ruta del JSON de la cuenta de servicio>.')
}

ensureGitAndGhOnPath()

const serviceAccountPath = resolve(process.cwd(), serviceAccountArg)
const googleServicesSource = resolve(process.cwd(), googleServicesArg)
const googleServicesTarget = join(
  ROOT,
  'android',
  'app',
  'google-services.json',
)

info('Validando credenciales de Firebase...')

const serviceAccount = readJson(
  serviceAccountPath,
  'el JSON de la cuenta de servicio',
)
const googleServices = readJson(
  googleServicesSource,
  'google-services.json',
)

if (serviceAccount.type !== 'service_account') {
  fail(
    'El JSON no es una cuenta de servicio. En Firebase usa Configuración del proyecto -> Cuentas de servicio -> Generar nueva clave privada.',
  )
}

for (const field of ['project_id', 'client_email', 'private_key']) {
  if (!serviceAccount[field]) {
    fail(`Al JSON de la cuenta de servicio le falta "${field}".`)
  }
}

if (!String(serviceAccount.private_key).includes('BEGIN PRIVATE KEY')) {
  fail('La clave privada de la cuenta de servicio no tiene formato PEM.')
}

const clients = Array.isArray(googleServices.client)
  ? googleServices.client
  : []
const androidClient = clients.find(
  (client) =>
    client?.client_info?.android_client_info?.package_name === PACKAGE_NAME,
)

if (!androidClient) {
  const packages = clients
    .map(
      (client) =>
        client?.client_info?.android_client_info?.package_name ?? '(sin paquete)',
    )
    .join(', ')

  fail(
    `google-services.json no contiene una app Android con el paquete ${PACKAGE_NAME}. Paquetes encontrados: ${packages || 'ninguno'}.`,
  )
}

const googleProjectId = googleServices?.project_info?.project_id
const apiKey = androidClient?.api_key?.[0]?.current_key

if (!googleProjectId) {
  fail('google-services.json no tiene project_info.project_id.')
}

if (!apiKey) {
  fail('google-services.json no tiene una API key de Android.')
}

if (googleProjectId !== serviceAccount.project_id) {
  fail(
    `Los archivos son de proyectos distintos: google-services.json es "${googleProjectId}" y la cuenta de servicio es "${serviceAccount.project_id}". Descarga ambos del mismo proyecto de Firebase.`,
  )
}

ok(`Paquete Android: ${PACKAGE_NAME}`)
ok(`Proyecto Firebase: ${googleProjectId}`)
ok(`Cuenta de servicio: ${serviceAccount.client_email}`)
ok(
  `Clave privada: ${String(serviceAccount.private_key).length} caracteres (no se muestra)`,
)

if (isInsideRepo(serviceAccountPath) && !gitIgnored(serviceAccountPath)) {
  fail(
    `El JSON de la cuenta de servicio está dentro del repositorio y no está ignorado por Git: ${serviceAccountPath}\nMúévelo fuera del proyecto o cámbiale el nombre antes de continuar.`,
  )
}

if (!existsSync(googleServicesTarget) && dryRun) {
  info(`[dry-run] Se copiaría google-services.json en ${googleServicesTarget}`)
} else if (!dryRun && googleServicesSource !== googleServicesTarget) {
  mkdirSync(dirname(googleServicesTarget), { recursive: true })
  copyFileSync(googleServicesSource, googleServicesTarget)
  ok(`google-services.json copiado en ${googleServicesTarget}`)
} else {
  ok(`google-services.json disponible en ${googleServicesTarget}`)
}

if (!gitIgnored(googleServicesTarget)) {
  fail(
    `android/app/google-services.json no está ignorado por Git. Revisa .gitignore antes de continuar.`,
  )
}

let supabaseOk = false

if (skipSupabase) {
  info('Se omite la configuración de secretos en Supabase (--skip-supabase).')
} else {
  const token = String(process.env.SUPABASE_ACCESS_TOKEN ?? '').trim()

  if (!token) {
    warn('No hay SUPABASE_ACCESS_TOKEN; no puedo subir los secretos a Supabase.')
    console.log(`
  Configúralos a mano en Supabase:
  https://supabase.com/dashboard/project/${projectRef}/functions/secrets

  Nombres y valores:
    FIREBASE_PROJECT_ID    = ${serviceAccount.project_id}
    FIREBASE_CLIENT_EMAIL  = ${serviceAccount.client_email}
    FIREBASE_PRIVATE_KEY   = campo "private_key" del JSON (con sus saltos de línea)

  Para automatizarlo la próxima vez:
    1. Crea un token en https://supabase.com/dashboard/account/tokens
    2. $env:SUPABASE_ACCESS_TOKEN = "sbp_..."
    3. Vuelve a ejecutar este script.
`)
  } else if (dryRun) {
    info(
      `[dry-run] Se subirían FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL y FIREBASE_PRIVATE_KEY a Supabase (${projectRef}).`,
    )
  } else {
    const payload = [
      { name: 'FIREBASE_PROJECT_ID', value: serviceAccount.project_id },
      {
        name: 'FIREBASE_CLIENT_EMAIL',
        value: serviceAccount.client_email,
      },
      { name: 'FIREBASE_PRIVATE_KEY', value: serviceAccount.private_key },
    ]

    try {
      const response = await fetch(
        `https://api.supabase.com/v1/projects/${encodeURIComponent(projectRef)}/secrets`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        },
      )

      const body = await response.text()

      if (!response.ok) {
        warn(
          `Supabase respondió ${response.status}. ${body.slice(0, 300)}`,
        )
        warn(
          'Revisa que el token tenga permiso edge_functions_secrets_write y que el proyecto sea correcto.',
        )
      } else {
        supabaseOk = true
        ok('Secretos FCM guardados en Supabase.')
      }
    } catch (error) {
      warn(`No se pudo conectar con la API de Supabase: ${error.message}`)
    }
  }
}

if (skipGithub) {
  info(`Se omite el secreto ${GITHUB_SECRET} de GitHub (--skip-github-secret).`)
} else if (dryRun) {
  info(
    `[dry-run] Se guardaría ${GITHUB_SECRET} en GitHub (${repo}) con el contenido de google-services.json.`,
  )
} else {
  const ghCheck = spawnSync('gh', ['auth', 'status'], {
    cwd: ROOT,
    stdio: 'ignore',
  })

  if (ghCheck.status !== 0) {
    warn('gh no está autenticado; no puedo guardar el secreto de GitHub.')
    console.log(`
  Añádelo a mano:
    GitHub -> ${repo} -> Settings -> Secrets and variables -> Actions
    New repository secret -> ${GITHUB_SECRET}
    Pega el contenido completo de android/app/google-services.json
`)
  } else {
    const result = spawnSync(
      'gh',
      [
        'secret',
        'set',
        GITHUB_SECRET,
        '--repo',
        repo,
        '--body-file',
        googleServicesTarget,
      ],
      { cwd: ROOT, stdio: 'inherit' },
    )

    if (result.status === 0) {
      ok(`Secreto ${GITHUB_SECRET} actualizado en GitHub (${repo}).`)
    } else {
      warn('No se pudo guardar el secreto en GitHub con gh.')
    }
  }
}

if (deleteServiceAccount) {
  if (dryRun) {
    info('[dry-run] Se borraría el JSON de la cuenta de servicio.')
  } else if (!supabaseOk && !secretsAlreadySet) {
    warn(
      'No se borra el JSON de la cuenta de servicio: los secretos de Supabase no se confirmaron. Bórralo a mano cuando los hayas guardado o usa --secrets-already-set.',
    )
  } else {
    const size = statSync(serviceAccountPath).size
    unlinkSync(serviceAccountPath)
    ok(
      `JSON de la cuenta de servicio eliminado (${size} bytes). El secreto ya está en Supabase.`,
    )
  }
}

console.log(`
Resumen:
  - google-services.json: ${googleServicesTarget}
  - GitHub: ${skipGithub ? 'omitido' : `secreto ${GITHUB_SECRET} en ${repo}`}
  - Supabase: ${
    skipSupabase
      ? 'omitido'
      : supabaseOk
        ? `secretos en ${projectRef}`
        : secretsAlreadySet
          ? 'configurado a mano'
          : 'pendiente (sin SUPABASE_ACCESS_TOKEN)'
  }

Siguiente paso:
  1. Si Supabase quedó pendiente, pega los tres secretos en el dashboard.
  2. Lanza otra build de Android (push o "gh workflow run android-release.yml").
  3. Abre Fiun, inicia sesión y comprueba:
     select user_id, platform, updated_at from public.user_push_tokens;
`)

if (!dryRun && !supabaseOk && !skipSupabase && !secretsAlreadySet) {
  process.exitCode = 2
}
