const ICON_URL =
  'https://raw.githubusercontent.com/POMPILIO01/fiun/main/public/fiun-icon-512.png'
const APP_DOWNLOAD_URL =
  'https://github.com/POMPILIO01/fiun/releases/latest'
const FALLBACK_TITLE = 'Fiun · Mensajería y estados'
const FALLBACK_DESCRIPTION =
  'Comparte estados, mensajes y notas de voz con tus contactos en Fiun.'

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}

function statusText(status) {
  const text = String(status?.body ?? '').trim()
  if (text) return text
  if (status?.media_type === 'video') return 'Mira este estado en vídeo en Fiun.'
  if (status?.media_type === 'image') return 'Mira este estado en Fiun.'
  return FALLBACK_DESCRIPTION
}

async function fetchStatus(id) {
  const supabaseUrl = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''

  if (!supabaseUrl || !serviceKey || !id) return null

  const url = new URL(`${supabaseUrl}/rest/v1/statuses`)
  url.searchParams.set('id', `eq.${id}`)
  url.searchParams.set('expires_at', `gt.${new Date().toISOString()}`)
  url.searchParams.set(
    'select',
    'id,body,media_type,media_url,created_at,expires_at,' +
      'profile:profiles!statuses_profile_id_fkey(full_name,username,avatar_url)',
  )
  url.searchParams.set('limit', '1')

  const response = await fetch(url, {
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      Accept: 'application/json',
    },
  })

  if (!response.ok) return null

  const rows = await response.json()
  return Array.isArray(rows) ? rows[0] ?? null : null
}

function page({ title, description, image, status, requestUrl }) {
  const author =
    status?.profile?.full_name?.trim() ||
    status?.profile?.username?.trim() ||
    'Un contacto de Fiun'
  const text = status ? statusText(status) : ''
  const mediaType = status?.media_type ?? 'text'
  const mediaUrl = status?.media_url ?? ''
  const safeTitle = escapeHtml(title)
  const safeDescription = escapeHtml(description)
  const safeImage = escapeHtml(image)
  const safeUrl = escapeHtml(requestUrl)
  const safeAuthor = escapeHtml(author)
  const safeText = escapeHtml(text)
  const safeMediaUrl = escapeHtml(mediaUrl)

  const media = status
    ? mediaType === 'image'
      ? `<img class="media" src="${safeMediaUrl}" alt="Estado de ${safeAuthor}" />`
      : mediaType === 'video'
        ? `<video class="media" src="${safeMediaUrl}" controls playsinline preload="metadata"></video>`
        : `<p class="quote">${safeText}</p>`
    : `<p class="quote">${safeDescription}</p>`

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="theme-color" content="#0b6fd1" />
  <title>${safeTitle}</title>
  <meta name="description" content="${safeDescription}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Fiun" />
  <meta property="og:title" content="${safeTitle}" />
  <meta property="og:description" content="${safeDescription}" />
  <meta property="og:image" content="${safeImage}" />
  <meta property="og:image:alt" content="Fiun" />
  <meta property="og:url" content="${safeUrl}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${safeTitle}" />
  <meta name="twitter:description" content="${safeDescription}" />
  <meta name="twitter:image" content="${safeImage}" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      color: #fff;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      background:
        radial-gradient(circle at 20% 0%, rgba(123, 211, 255, 0.28), transparent 42%),
        radial-gradient(circle at 100% 100%, rgba(84, 143, 255, 0.22), transparent 44%),
        linear-gradient(160deg, #061d3a 0%, #08376b 48%, #0a5aa4 100%);
    }
    .shell {
      width: min(680px, 100%);
      margin: 0 auto;
      padding: 28px 18px 40px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 22px;
    }
    .brand img {
      width: 54px;
      height: 54px;
      border-radius: 16px;
      box-shadow: 0 12px 28px -14px #000;
    }
    .brand strong { font-size: 26px; letter-spacing: -0.04em; }
    .brand span { display: block; color: rgba(220, 240, 255, 0.72); font-size: 12px; }
    .card {
      overflow: hidden;
      border: 1px solid rgba(255, 255, 255, 0.2);
      border-radius: 24px;
      background: rgba(5, 26, 51, 0.58);
      box-shadow: 0 28px 80px -34px #000;
    }
    .top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 16px 18px;
      background: rgba(255, 255, 255, 0.06);
    }
    .top strong { font-size: 15px; }
    .top span { display: block; margin-top: 2px; color: rgba(218, 239, 255, 0.64); font-size: 11px; }
    .top img {
      width: 42px;
      height: 42px;
      border-radius: 50%;
      object-fit: cover;
      border: 2px solid rgba(255, 255, 255, 0.6);
    }
    .media, .quote {
      display: block;
      width: 100%;
      margin: 0;
    }
    .media { max-height: 68vh; object-fit: contain; background: #04121f; }
    .quote {
      padding: 30px 22px;
      color: #fff;
      font-size: 22px;
      font-weight: 750;
      line-height: 1.4;
      text-align: center;
      overflow-wrap: anywhere;
    }
    .actions { display: flex; flex-wrap: wrap; gap: 9px; padding: 18px; }
    .button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 46px;
      padding: 0 20px;
      border-radius: 999px;
      color: #0a4b86;
      font: inherit;
      font-size: 13px;
      font-weight: 800;
      text-decoration: none;
      background: linear-gradient(180deg, #fff, #dff1ff);
    }
    .button.secondary {
      color: #e9f7ff;
      border: 1px solid rgba(255, 255, 255, 0.28);
      background: rgba(255, 255, 255, 0.08);
    }
    .foot {
      margin-top: 16px;
      color: rgba(220, 240, 255, 0.58);
      font-size: 11px;
      line-height: 1.5;
      text-align: center;
    }
  </style>
</head>
<body>
  <main class="shell">
    <div class="brand">
      <img src="${ICON_URL}" alt="Fiun" />
      <div>
        <strong>Fiun</strong>
        <span>Mensajería y estados</span>
      </div>
    </div>

    <section class="card">
      <header class="top">
        <div>
          <strong>${status ? safeAuthor : 'Fiun'}</strong>
          <span>${status ? 'Estado compartido en Fiun · desaparece en 24 h' : 'Mensajería y estados con tus contactos'}</span>
        </div>
        ${
          status?.profile?.avatar_url
            ? `<img src="${escapeHtml(status.profile.avatar_url)}" alt="" />`
            : ''
        }
      </header>
      ${media}
      <div class="actions">
        <a class="button" href="${APP_DOWNLOAD_URL}">Abrir o descargar Fiun</a>
        <a class="button secondary" href="https://github.com/POMPILIO01/fiun">Ver Fiun en GitHub</a>
      </div>
    </section>

    <p class="foot">
      Fiun · Comparte estados, mensajes y notas de voz.<br />
      Este enlace muestra la vista previa de Fiun en Facebook, TikTok, Instagram y otras redes.
    </p>
  </main>
</body>
</html>`
}

Deno.serve(async (request) => {
  const requestUrl = new URL(request.url)
  const id = (requestUrl.searchParams.get('id') ?? '').trim()

  try {
    const status = id ? await fetchStatus(id) : null
    const author =
      status?.profile?.full_name?.trim() ||
      status?.profile?.username?.trim() ||
      'Fiun'
    const title = status ? `Fiun · Estado de ${author}` : FALLBACK_TITLE
    const description = status
      ? statusText(status).slice(0, 190)
      : FALLBACK_DESCRIPTION
    const image =
      status?.media_type === 'image' && status?.media_url
        ? status.media_url
        : ICON_URL

    const html = page({
      title,
      description,
      image,
      status,
      requestUrl: requestUrl.toString(),
    })

    return new Response(html, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=120',
        'Access-Control-Allow-Origin': '*',
      },
    })
  } catch {
    const html = page({
      title: FALLBACK_TITLE,
      description: FALLBACK_DESCRIPTION,
      image: ICON_URL,
      status: null,
      requestUrl: requestUrl.toString(),
    })

    return new Response(html, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
        'Access-Control-Allow-Origin': '*',
      },
    })
  }
})
