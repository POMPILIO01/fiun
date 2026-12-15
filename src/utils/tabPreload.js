/**
 * Precarga de las vistas principales en tiempo libre. Así el primer toque en
 * Chat, Estados, Tiendas o Herramientas no espera a descargar ni evaluar su
 * chunk: la vista aparece de inmediato con los datos que ya están en memoria.
 */
const TAB_LOADERS = {
  chats: () => import('../pages/ChatsPage'),
  status: () => import('../pages/StatusPage'),
  stores: () => import('../pages/StoresPage'),
  tools: () => import('../pages/ToolsPage'),
}

export function preloadTabPage(tab) {
  const load = TAB_LOADERS[tab]
  if (!load) return Promise.resolve(null)

  return load().catch(() => null)
}

export function preloadMainTabs() {
  return Promise.all(
    Object.keys(TAB_LOADERS).map((tab) => preloadTabPage(tab)),
  )
}
