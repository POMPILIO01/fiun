import { useMemo, useState } from 'react'
import { Search, Store, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { normalizeText } from '../utils/format'
import StoreCard from '../components/StoreCard'
import StoreProfile from '../components/StoreProfile'
import '../styles/stores.css'

export default function StoresPage() {
  const {
    followedStoreIds,
    openStoreProfile,
    selectedStoreId,
    stores,
  } = useApp()

  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')

  const catalogStores = useMemo(
    () => stores.filter((store) => !store.isCustomContact),
    [stores],
  )

  const followedCount = catalogStores.filter((store) =>
    followedStoreIds.has(store.id),
  ).length

  const filteredStores = useMemo(() => {
    const normalizedQuery = normalizeText(query)

    return catalogStores.filter((store) => {
      const searchableText = normalizeText(`${store.name} ${store.city}`)
      const matchesQuery =
        !normalizedQuery || searchableText.includes(normalizedQuery)
      const matchesFilter =
        filter === 'all' || followedStoreIds.has(store.id)

      return matchesQuery && matchesFilter
    })
  }, [catalogStores, filter, followedStoreIds, query])

  const selectedStore =
    catalogStores.find((store) => store.id === selectedStoreId) ?? null
  const hasFilters = query.trim().length > 0 || filter !== 'all'

  function resetFilters() {
    setQuery('')
    setFilter('all')
  }

  return (
    <div className={`stores-layout ${selectedStore ? 'has-detail' : ''}`}>
      <aside className="stores-list-pane" aria-label="Listado de tiendas">
        <div className="stores-toolbar">
          <div className="stores-heading">
            <div>
              <h2>Tiendas</h2>
              <p>Busca por nombre o ciudad y conversa directo.</p>
            </div>
            <span className="count-badge">{filteredStores.length}</span>
          </div>

          <div className="search-box">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar por nombre o ciudad…"
              aria-label="Buscar tiendas por nombre o ciudad"
              autoComplete="off"
            />
            {query && (
              <button
                type="button"
                className="search-clear"
                onClick={() => setQuery('')}
                aria-label="Limpiar búsqueda"
              >
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="filter-row" role="group" aria-label="Filtrar tiendas">
            <button
              type="button"
              className={`filter-chip ${filter === 'all' ? 'is-active' : ''}`}
              aria-pressed={filter === 'all'}
              onClick={() => setFilter('all')}
            >
              Todas
            </button>
            <button
              type="button"
              className={`filter-chip ${
                filter === 'following' ? 'is-active' : ''
              }`}
              aria-pressed={filter === 'following'}
              onClick={() => setFilter('following')}
            >
              Siguiendo ({followedCount})
            </button>
          </div>
        </div>

        <div className="stores-scroll">
          {filteredStores.length > 0 ? (
            <>
              <p className="stores-results-meta">
                {query.trim()
                  ? `${filteredStores.length} ${
                      filteredStores.length === 1 ? 'resultado' : 'resultados'
                    } para “${query.trim()}”`
                  : `${filteredStores.length} ${
                      filteredStores.length === 1 ? 'tienda' : 'tiendas'
                    } disponibles`}
              </p>

              <div className="store-grid">
                {filteredStores.map((store) => (
                  <StoreCard
                    key={store.id}
                    store={store}
                    onOpen={() => openStoreProfile(store.id)}
                  />
                ))}
              </div>
            </>
          ) : (
            <div className="list-empty list-empty--stores">
              <Search size={28} aria-hidden="true" />
              <h3>
                {filter === 'following' && !query.trim()
                  ? 'Aún no sigues tiendas'
                  : 'Sin resultados'}
              </h3>
              <p>
                {filter === 'following' && !query.trim()
                  ? 'Toca “Seguir” en una tienda para verla aquí.'
                  : 'Prueba con otro nombre o ciudad.'}
              </p>
              {hasFilters && (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={resetFilters}
                >
                  Limpiar filtros
                </button>
              )}
            </div>
          )}
        </div>
      </aside>

      <section
        key={selectedStore?.id ?? 'empty'}
        className="store-detail-pane"
        data-app-back-layer={selectedStore ? 'true' : undefined}
        aria-label="Perfil de tienda"
      >
        {selectedStore ? (
          <StoreProfile store={selectedStore} />
        ) : (
          <div className="detail-empty">
            <span className="detail-empty__icon">
              <Store size={30} aria-hidden="true" />
            </span>
            <h2>Elige una tienda</h2>
            <p>Descubre su perfil, reseñas y conversa con ella.</p>
          </div>
        )}
      </section>
    </div>
  )
}
