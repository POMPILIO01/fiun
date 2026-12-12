const REPO = 'POMPILIO01/fiun'
const GITHUB_API = `https://api.github.com/repos/${REPO}`
const UA = 'Fiun-Updater/1.0 (+https://github.com/POMPILIO01/fiun)'

/**
 * Espejo público del APK de la última release. Evita que la descarga dependa
 * del CDN de GitHub, que en algunas redes se queda bloqueado.
 *
 * Uso:
 *   /functions/v1/fiun-update                 -> última release
 *   /functions/v1/fiun-update?version=1.5.6   -> release concreta
 */
Deno.serve(async (req) => {
  const requestUrl = new URL(req.url)
  const version = (requestUrl.searchParams.get('version') ?? '')
    .replace(/^v/i, '')
    .trim()

  const releaseUrl = version
    ? `${GITHUB_API}/releases/tags/v${version}`
    : `${GITHUB_API}/releases/latest`

  try {
    const releaseResponse = await fetch(releaseUrl, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': UA,
        'X-GitHub-Api-Version': '2022-11-28',
      },
    })

    if (!releaseResponse.ok) {
      return new Response(
        `No se encontró la release (HTTP ${releaseResponse.status})`,
        {
          status: 404,
          headers: { 'Access-Control-Allow-Origin': '*' },
        },
      )
    }

    const release = await releaseResponse.json()
    const asset = Array.isArray(release.assets)
      ? release.assets.find((item: { name?: string }) =>
          /\.apk$/i.test(item?.name ?? ''),
        )
      : null

    if (!asset?.browser_download_url) {
      return new Response('La release no contiene un APK.', {
        status: 404,
        headers: { 'Access-Control-Allow-Origin': '*' },
      })
    }

    const apkResponse = await fetch(asset.browser_download_url, {
      redirect: 'follow',
      headers: {
        Accept: 'application/octet-stream',
        'User-Agent': UA,
      },
    })

    if (!apkResponse.ok || !apkResponse.body) {
      return new Response(
        `No se pudo descargar el APK (HTTP ${apkResponse.status})`,
        {
          status: 502,
          headers: { 'Access-Control-Allow-Origin': '*' },
        },
      )
    }

    const headers = new Headers()
    headers.set('Content-Type', 'application/vnd.android.package-archive')
    headers.set('Content-Disposition', `attachment; filename="${asset.name}"`)
    headers.set('Cache-Control', 'public, max-age=300')
    headers.set('Access-Control-Allow-Origin', '*')

    const contentLength = apkResponse.headers.get('content-length')
    if (contentLength) headers.set('Content-Length', contentLength)

    return new Response(apkResponse.body, { status: 200, headers })
  } catch (error) {
    return new Response(
      `Error del espejo: ${
        error instanceof Error ? error.message : String(error)
      }`,
      {
        status: 500,
        headers: { 'Access-Control-Allow-Origin': '*' },
      },
    )
  }
})
