import { useState } from 'react'
import {
  ArrowLeft,
  Bell,
  BellRing,
  CheckCircle2,
  ChevronRight,
  Play,
  ShieldOff,
  Volume2,
  Wrench,
} from 'lucide-react'
import Sheet from '../components/Sheet'
import StatusCarouselRestrictions from '../components/StatusCarouselRestrictions'
import { useApp } from '../context/AppContext'
import {
  isNativeApp,
  setNotificationSound as setNativeNotificationSound,
} from '../services/nativeAlerts'
import {
  getNudgeNotificationPermission,
  requestNudgeNotificationPermission,
  triggerNudgeEffect,
} from '../utils/nudge'
import {
  NOTIFICATION_SOUND_PRESETS,
  getNotificationSoundPreset,
  getNotificationSoundPresetId,
  playNotificationSound,
  setNotificationSoundPresetId,
} from '../utils/notificationSound'
import '../styles/tools.css'

export default function ToolsPage() {
  const {
    closePanel,
    goBack,
    nudgesEnabled,
    openPanel,
    panel,
    restrictedCarouselAuthorIds,
    toggleNudges,
  } = useApp()

  const [webPermission, setWebPermission] = useState(
    getNudgeNotificationPermission,
  )
  const [notificationSoundId, setNotificationSoundId] = useState(
    getNotificationSoundPresetId,
  )

  const showingNudges = panel === 'nudgeOptions'
  const showingNotification =
    panel === 'notificationOptions' || panel === 'notificationSoundPicker'
  const showingNotificationPicker = panel === 'notificationSoundPicker'
  const activeNotificationSound = getNotificationSoundPreset(
    notificationSoundId,
  )

  async function handleWebPermission() {
    const result = await requestNudgeNotificationPermission()
    setWebPermission(result)
  }

  function handlePickNotificationSound(presetId) {
    const applied = setNotificationSoundPresetId(presetId)

    setNotificationSoundId(applied)
    playNotificationSound(applied)

    if (isNativeApp) setNativeNotificationSound(applied)
  }

  function handleTestNudge() {
    // Igual que un zumbido recibido: sonido por defecto, vibración corta,
    // sacudida brusca y parpadeo rojo simultáneos (~280 ms, con cooldown).
    triggerNudgeEffect({ native: isNativeApp })
  }

  const restrictedCount = restrictedCarouselAuthorIds.size
  const restrictedSummary =
    restrictedCount === 0
      ? 'Nadie restringido'
      : restrictedCount === 1
        ? '1 persona restringida'
        : `${restrictedCount} personas restringidas`

  return (
    <div className="tools-page">
      <header className="chat-pane__head tools-head">
        <div className="tools-head__main">
          <button
            type="button"
            className="tools-head__back"
            onClick={goBack}
            aria-label={
              showingNudges || showingNotification
                ? 'Volver a Herramientas'
                : 'Volver'
            }
            title="Volver"
          >
            <ArrowLeft size={19} aria-hidden="true" />
          </button>

          <div className="tools-head__copy">
            <h2>
              {showingNudges
                ? 'Zumbidos'
                : showingNotification
                  ? 'Notificación'
                  : 'Herramientas'}
            </h2>
            <p>
              {showingNudges
                ? 'Aviso, vibración y prueba'
                : showingNotification
                  ? 'Sonido de avisos de mensajes'
                  : 'Opciones de Fiun'}
            </p>
          </div>
        </div>

        <span className="chat-pane__count">
          {showingNudges ? (
            <BellRing size={15} aria-hidden="true" />
          ) : showingNotification ? (
            <Bell size={15} aria-hidden="true" />
          ) : (
            <Wrench size={15} aria-hidden="true" />
          )}
        </span>
      </header>

      <div className="tools-page__scroll">
        {showingNudges ? (
          <div className="tools-page__content">
            <section
              className={`tool-card tool-card--nudges ${
                nudgesEnabled ? 'is-on' : 'is-off'
              }`}
              aria-labelledby="tool-nudges-title"
            >
              <div className="tool-card__head">
                <span className="tool-card__icon" aria-hidden="true">
                  <BellRing size={21} />
                </span>
                <div className="tool-card__copy">
                  <span
                    className={`tool-card__status ${
                      nudgesEnabled ? 'is-on' : 'is-off'
                    }`}
                  >
                    {nudgesEnabled ? 'Activados' : 'Desactivados'}
                  </span>
                  <h3 id="tool-nudges-title">Zumbidos de Fiun</h3>
                  <p>
                    {nudgesEnabled
                      ? 'Suenan al máximo, vibran y muestran el aviso superior sin abrir Fiun, aunque el teléfono esté bloqueado.'
                      : 'Fiun no sonará ni vibrará cuando alguien te envíe un zumbido.'}
                  </p>
                </div>
              </div>

              <div className="tool-actions">
                <button
                  type="button"
                  className={`btn btn--wide ${
                    nudgesEnabled ? 'btn--danger' : 'btn--primary'
                  }`}
                  onClick={toggleNudges}
                >
                  {nudgesEnabled ? 'Desactivar zumbidos' : 'Activar zumbidos'}
                </button>

                <button
                  type="button"
                  className="btn btn--ghost btn--wide"
                  onClick={handleTestNudge}
                  disabled={!nudgesEnabled}
                >
                  Probar zumbido
                </button>
              </div>

              {!isNativeApp && (
                <div className="tool-inline-permission">
                  <span>
                    Notificaciones del navegador:{' '}
                    <strong>
                      {webPermission === 'granted'
                        ? 'concedidas'
                        : webPermission === 'denied'
                          ? 'bloqueadas'
                          : 'sin conceder'}
                    </strong>
                  </span>
                  {webPermission !== 'granted' &&
                    webPermission !== 'unsupported' && (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={handleWebPermission}
                        disabled={webPermission === 'denied'}
                      >
                        Permitir
                      </button>
                    )}
                </div>
              )}
            </section>
          </div>
        ) : showingNotification ? (
          <div className="tools-page__content">
            <section
              className="tool-card tool-card--sound tool-card--notification"
              aria-labelledby="tool-notification-sound-title"
            >
              <button
                type="button"
                className="tool-link"
                onClick={() => openPanel('notificationSoundPicker')}
              >
                <span className="tool-card__icon" aria-hidden="true">
                  <Volume2 size={20} />
                </span>
                <span className="tool-card__copy">
                  <span className="tool-card__status is-current">
                    Sonido actual
                  </span>
                  <h3 id="tool-notification-sound-title">
                    Elegir sonido de notificación
                  </h3>
                  <p>
                    <strong className="tool-current-sound">
                      {activeNotificationSound.name}
                    </strong>{' '}
                    · {activeNotificationSound.description}
                  </p>
                </span>
                <ChevronRight size={19} aria-hidden="true" />
              </button>
            </section>
          </div>
        ) : (
          <div className="tools-page__content">
            <section
              className="tool-card"
              aria-labelledby="tool-nudges-entry-title"
            >
              <button
                type="button"
                className="tool-link"
                onClick={() => openPanel('nudgeOptions')}
              >
                <span className="tool-card__icon" aria-hidden="true">
                  <BellRing size={20} />
                </span>
                <span className="tool-card__copy">
                  <h3 id="tool-nudges-entry-title">Zumbidos</h3>
                  <p>
                    {nudgesEnabled
                      ? 'Activados. Toca para ver las opciones del zumbido.'
                      : 'Desactivados. Toca para activarlos y probarlos.'}
                  </p>
                </span>
                <ChevronRight size={19} aria-hidden="true" />
              </button>
            </section>

            <section
              className="tool-card tool-card--sound"
              aria-labelledby="tool-notification-entry-title"
            >
              <button
                type="button"
                className="tool-link"
                onClick={() => openPanel('notificationOptions')}
              >
                <span className="tool-card__icon" aria-hidden="true">
                  <Bell size={20} />
                </span>
                <span className="tool-card__copy">
                  <h3 id="tool-notification-entry-title">Notificación</h3>
                  <p>
                    {activeNotificationSound.name} · Toca para elegir el sonido
                    de notificación.
                  </p>
                </span>
                <ChevronRight size={19} aria-hidden="true" />
              </button>
            </section>

            <section
              className="tool-card"
              aria-labelledby="tool-restrictions-title"
            >
              <button
                type="button"
                className="tool-link"
                onClick={() => openPanel('statusRestrictions')}
              >
                <span className="tool-card__icon" aria-hidden="true">
                  <ShieldOff size={20} />
                </span>
                <span className="tool-card__copy">
                  <h3 id="tool-restrictions-title">
                    Restringir estados del carrusel
                  </h3>
                  <p>
                    {restrictedSummary}. Sus estados seguirán en la pestaña
                    Estados.
                  </p>
                </span>
                <ChevronRight size={19} aria-hidden="true" />
              </button>
            </section>
          </div>
        )}
      </div>

      {panel === 'statusRestrictions' && (
        <StatusCarouselRestrictions onClose={closePanel} />
      )}

      {showingNotificationPicker && (
        <Sheet
          title="Elegir sonido de notificación"
          subtitle="Avisos de mensajes nuevos"
          onClose={closePanel}
          className="sheet--nudge-sound"
        >
          <div className="nudge-sound-picker">
            <div className="nudge-sound-picker__messenger">
              <span className="nudge-sound-picker__logo" aria-hidden="true">
                <Volume2 size={17} />
              </span>
              <span className="nudge-sound-picker__brand">
                <strong>Fiun Notificaciones</strong>
                <span>Tonos de aviso · elige tu favorito</span>
              </span>
              <span className="nudge-sound-picker__status">Activo</span>
            </div>

            <ul
              className="nudge-sound-list"
              role="radiogroup"
              aria-label="Sonidos de notificación"
            >
              {NOTIFICATION_SOUND_PRESETS.map((preset, index) => {
                const selected = preset.id === notificationSoundId

                return (
                  <li key={preset.id}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`nudge-sound-option ${
                        selected ? 'is-selected' : ''
                      }`}
                      onClick={() => handlePickNotificationSound(preset.id)}
                    >
                      <span
                        className="nudge-sound-option__index"
                        aria-hidden="true"
                      >
                        {String(index + 1).padStart(2, '0')}
                      </span>

                      <span className="nudge-sound-option__copy">
                        <span className="nudge-sound-option__title">
                          <strong>{preset.name}</strong>
                          {preset.isDefault && (
                            <span className="nudge-sound-option__badge">
                              Por defecto
                            </span>
                          )}
                        </span>
                        <span className="nudge-sound-option__desc">
                          {preset.description}
                        </span>
                      </span>

                      <span
                        className="nudge-sound-option__action"
                        aria-hidden="true"
                      >
                        {selected ? (
                          <>
                            <CheckCircle2 size={15} />
                            Elegido
                          </>
                        ) : (
                          <>
                            <Play size={13} fill="currentColor" />
                            Escuchar
                          </>
                        )}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>

            <p className="nudge-sound-picker__hint">
              <Volume2 size={14} aria-hidden="true" />
              Toca un sonido para escucharlo y guardarlo. Se usará cuando
              recibas mensajes.
            </p>
          </div>
        </Sheet>
      )}
    </div>
  )
}
