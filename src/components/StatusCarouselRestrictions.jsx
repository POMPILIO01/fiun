import { useMemo } from 'react'
import { ShieldOff, Users } from 'lucide-react'
import { useApp } from '../context/AppContext'
import { getStatusAuthorId, isStatusActive } from '../utils/status'
import ContactAvatar from './ContactAvatar'
import Sheet from './Sheet'

export default function StatusCarouselRestrictions({ onClose }) {
  const {
    currentUser,
    restrictedCarouselAuthorIds,
    statuses,
    stores,
    toggleCarouselRestriction,
  } = useApp()

  const people = useMemo(() => {
    const peopleById = new Map()

    statuses.forEach((status) => {
      const authorId = getStatusAuthorId(status)

      if (!authorId || authorId === currentUser.id) return

      const store = stores.find((item) => item.id === status.storeId)
      const person = peopleById.get(authorId) ?? {
        id: authorId,
        name: store?.name ?? status.author ?? 'Usuario',
        emoji: store?.emoji ?? status.emoji,
        accent: store?.accent ?? status.accent,
        statusCount: 0,
        activeCount: 0,
      }

      person.statusCount += 1
      if (isStatusActive(status)) person.activeCount += 1
      peopleById.set(authorId, person)
    })

    return Array.from(peopleById.values()).sort(
      (first, second) =>
        second.activeCount - first.activeCount ||
        first.name.localeCompare(second.name, 'es'),
    )
  }, [currentUser.id, statuses, stores])

  const restrictedCount = people.filter((person) =>
    restrictedCarouselAuthorIds.has(person.id),
  ).length

  const subtitle =
    restrictedCount === 0
      ? 'Elige quién no aparecerá en el carrusel'
      : restrictedCount === 1
        ? '1 persona restringida'
        : `${restrictedCount} personas restringidas`

  return (
    <Sheet
      title="Restringir estados"
      subtitle={subtitle}
      onClose={onClose}
      className="sheet--restrictions"
    >
      <div className="sheet__body">
        <div className="restrictions-note">
          <ShieldOff size={17} aria-hidden="true" />
          <p>
            Sus estados se ocultarán del carrusel, pero seguirán disponibles
            para ti en la pestaña <strong>Estados</strong>.
          </p>
        </div>

        {people.length === 0 ? (
          <div className="sheet-empty">
            <Users size={30} aria-hidden="true" />
            <h3>No hay personas con estados</h3>
            <p>Cuando alguien publique un estado aparecerá aquí.</p>
          </div>
        ) : (
          <ul className="restrictions-list">
            {people.map((person) => {
              const isRestricted = restrictedCarouselAuthorIds.has(person.id)

              return (
                <li key={person.id}>
                  <button
                    type="button"
                    className={`restriction-row ${
                      isRestricted ? 'is-restricted' : ''
                    }`}
                    role="switch"
                    aria-checked={isRestricted}
                    aria-label={`Restringir estados de ${person.name} en el carrusel`}
                    onClick={() => toggleCarouselRestriction(person.id)}
                  >
                    <ContactAvatar contact={person} size="md" />

                    <span className="restriction-row__body">
                      <span className="restriction-row__name">
                        {person.name}
                      </span>
                      <span className="restriction-row__meta">
                        {isRestricted
                          ? 'Solo visible en la pestaña Estados'
                          : person.activeCount > 0
                            ? `${person.activeCount} ${
                                person.activeCount === 1
                                  ? 'estado activo'
                                  : 'estados activos'
                              }`
                            : 'Sin estados activos'}
                      </span>
                    </span>

                    <span
                      className={`toggle-switch ${
                        isRestricted ? 'is-on' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </Sheet>
  )
}
