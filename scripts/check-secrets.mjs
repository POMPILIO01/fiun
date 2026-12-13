#!/usr/bin/env node
/**
 * Evita que se suban credenciales privadas a GitHub.
 *
 * - Falla si un archivo con nombre de credencial está rastreado por Git
 *   (google-services.json, service account, PEM...).
 * - Falla si hay un JSON de cuenta de servicio sin rastrear y sin ignorar.
 * - Busca claves privadas PEM en archivos de texto/JSON rastreados.
 *
 * Se ejecuta con `npm run check:secrets` y también en el workflow de Android.
 */

import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

if (process.platform === 'win32') {
  const gitPaths = [
    'C:\\Program Files\\Git\\cmd',
    'C:\\Program Files (x86)\\Git\\cmd',
  ].filter((path) => existsSync(path))

  if (gitPaths.length > 0) {
    process.env.PATH = `${gitPaths.join(';')};${process.env.PATH ?? ''}`
  }
}

const CREDENTIAL_NAME =
  /(^|\/)(google-services\.json|.*firebase-adminsdk.*\.json|.*service[-_]?account.*\.json|.*serviceaccount.*\.json|.*\.pem|.*\.p12)$/i

const SCAN_EXTENSIONS = new Set([
  '.json',
  '.txt',
  '.env',
  '.yaml',
  '.yml',
  '.pem',
  '.p12',
  '.properties',
])

const SKIP_FILES = new Set(['package-lock.json'])
const MAX_BYTES = 2 * 1024 * 1024
const PRIVATE_KEY = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/
const SERVICE_ACCOUNT = /"type"\s*:\s*"service_account"/

const problems = []

function gitList(args) {
  const result = spawnSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })

  if (result.error || result.status !== 0) {
    console.error(
      '[ERROR] No se pudo ejecutar git. Instala Git o ejecuta el comando dentro del repositorio.',
    )
    if (result.error) console.error(result.error.message)
    process.exit(1)
  }

  return result.stdout
    .split('\0')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

function inspectFile(relPath, { tracked }) {
  const normalized = relPath.replaceAll('\\', '/')
  const base = normalized.split('/').pop() ?? normalized

  if (CREDENTIAL_NAME.test(normalized)) {
    problems.push(
      `${tracked ? 'Rastreado' : 'Sin ignorar'}: ${normalized} (archivo de credenciales)`,
    )
    return
  }

  const extension = extname(base).toLowerCase()
  if (!SCAN_EXTENSIONS.has(extension) || SKIP_FILES.has(base)) return

  let stats

  try {
    stats = statSync(resolve(ROOT, relPath))
  } catch {
    return
  }

  if (!stats.isFile() || stats.size > MAX_BYTES) return

  let content

  try {
    content = readFileSync(resolve(ROOT, relPath), 'utf8')
  } catch {
    return
  }

  if (PRIVATE_KEY.test(content)) {
    problems.push(
      `${tracked ? 'Rastreado' : 'Sin ignorar'}: ${normalized} (clave privada PEM)`,
    )
  } else if (SERVICE_ACCOUNT.test(content)) {
    problems.push(
      `${tracked ? 'Rastreado' : 'Sin ignorar'}: ${normalized} (JSON de cuenta de servicio)`,
    )
  }
}

const tracked = gitList(['ls-files', '-z'])
const untracked = gitList(['ls-files', '--others', '--exclude-standard', '-z'])

for (const file of tracked) inspectFile(file, { tracked: true })
for (const file of untracked) inspectFile(file, { tracked: false })

if (problems.length > 0) {
  console.error('\n[ERROR] Posibles credenciales privadas en el repositorio:\n')

  for (const problem of [...new Set(problems)]) {
    console.error(`  - ${problem}`)
  }

  console.error(`
Borra esos archivos y asegúrate de que estén en .gitignore.
Si ya se subieron, rota la clave en Firebase/Google Cloud.
`)
  process.exit(1)
}

console.log(
  `[OK] Sin credenciales privadas detectadas (${tracked.length} archivos rastreados).`,
)
