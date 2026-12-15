import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
)

// Identificador único de la build en ejecución. Se inyecta en el bundle y se
// publica en version.json; comparando ambos valores la app sabe si el servidor
// ya sirve una versión más reciente.
const appVersion = process.env.FIUN_APP_VERSION?.trim() || pkg.version
const buildId =
  process.env.FIUN_BUILD_ID?.trim() || `${appVersion}-${Date.now().toString(36)}`

function fiunVersionPlugin() {
  let outDir = resolve(process.cwd(), 'dist')
  let isBuild = false

  const payload = () => ({
    version: appVersion,
    buildId,
    builtAt: new Date().toISOString(),
  })

  return {
    name: 'fiun-version',
    config() {
      return {
        define: {
          __FIUN_VERSION__: JSON.stringify(appVersion),
          __FIUN_BUILD_ID__: JSON.stringify(buildId),
        },
      }
    },
    configResolved(config) {
      isBuild = config.command === 'build'
      outDir = resolve(config.root, config.build.outDir)
    },
    configureServer(server) {
      // En desarrollo servimos el mismo version.json que genera la build.
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? '').split('?')[0]

        if (pathname !== '/version.json') {
          next()
          return
        }

        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'no-store, max-age=0')
        res.end(JSON.stringify(payload(), null, 2))
      })
    },
    closeBundle() {
      if (!isBuild) return

      writeFileSync(
        resolve(outDir, 'version.json'),
        `${JSON.stringify(payload(), null, 2)}\n`,
        'utf8',
      )
    },
  }
}

// En desarrollo Vite sirve las fuentes sin el hash final y el navegador avisa
// de que el preload no se usó; en producción el plugin de Vite reescribe la
// ruta y el preload evita el salto de tipografía de la marca. Solo se deja en
// la build final.
function fiunDevPreloadPlugin() {
  return {
    name: 'fiun-dev-preload',
    transformIndexHtml: {
      order: 'pre',
      handler(html, context) {
        if (!context.server) return html

        return html.replace(
          /\s*<link\s+rel="preload"[^>]*playball-latin\.woff2[^>]*\/>/i,
          '',
        )
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  // Rutas relativas para que los assets funcionen dentro del WebView de Android.
  base: './',
  plugins: [react(), fiunVersionPlugin(), fiunDevPreloadPlugin()],
  server: {
    watch: {
      // Evita que el servidor de desarrollo siga los archivos generados por
      // las compilaciones de Android y de producción (reportes de Gradle,
      // mapas de R8, assets copiados, etc.). Vigilarlos provocaba recargas
      // innecesarias y podía agotar la memoria de Node durante un build.
      ignored: [
        '**/android/**',
        '**/dist/**',
        '**/.git/**',
        '**/.playwright-mcp/**',
        '**/supabase/.temp/**',
      ],
    },
  },
})
