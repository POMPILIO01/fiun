import { useState } from 'react'
import {
  ArrowLeft,
  BellRing,
  CheckCircle2,
  ChevronRight,
  Music2,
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
  setNudgeSound as setNativeNudgeSound,
} from '../services/nativeAlerts'
import {
  getNudgeNotificationPermission,
  playNudgeSound,
  requestNudgeNotificationPermission,
  triggerNudgeEffect,
} from '../utils/nudge'
import {
  NUDGE_SOUND_PRESETS,
  getNudgeSoundPreset,
  getNudgeSoundPresetId,
  setNudgeSoundPresetId,
} from '../utils/nudgeSound'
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
  const [nudgeSoundId, setNudgeSoundId] = useState(getNudgeSoundPresetId)
  const [soundPickerOpen, setSoundPickerOpen] = useState(false)
  const [notificationSoundId, setNotificationSoundId] = useState(
    getNotificationSoundPresetId,
  )
  const [notificationPickerOpen, setNotificationPickerOpen] = useState(false)

  const showingNudges = panel === 'nudgeOptions'
  const activeSound = getNudgeSoundPreset(nudgeSoundId)
  const activeNotificationSound = getNotificationSoundPreset(
    notificationSoundId,
  )

  async function handleWebPermission() {
    const result = await requestNudgeNotificationPermission()
    setWebPermission(result)
  }

  function handlePickSound(presetId) {
    const applied = setNudgeSoundPresetId(presetId)

    setNudgeSoundId(applied)
    playNudgeSound(applied)

    if (isNativeApp) setNativeNudgeSound(applied)
  }

  function handlePickNotificationSound(presetId) {
    const applied = setNotificationSoundPresetId(presetId)

    setNotificationSoundId(applied)
    playNotificationSound(applied)

    if (isNativeApp) setNativeNotificationSound(applied)
  }

  function handleTestNudge() {
    // Igual que un zumbido recibido: sonido del preset activo, vibración corta,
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
            aria-label={showingNudges ? 'Volver a Herramientas' : 'Volver'}
            title="Volver"
          >
            <ArrowLeft size={19} aria-hidden="true" />
          </button>

          <div className="tools-head__copy">
            <h2>{showingNudges ? 'Zumbidos' : 'Herramientas'}</h2>
            <p>
              {showingNudges
                ? 'Sonido, vibración y prueba'
                : 'Opciones de Fiun'}
            </p>
          </div>
        </div>

        <span className="chat-pane__count">
          {showingNudges ? (
            <BellRing size={15} aria-hidden="true" />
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

            <section
              className="tool-card tool-card--sound"
              aria-labelledby="tool-sound-title"
            >
              <button
                type="button"
                className="tool-link"
                onClick={() => setSoundPickerOpen(true)}
              >
                <span className="tool-card__icon" aria-hidden="true">
                  <Music2 size={20} />
                </span>
                <span className="tool-card__copy">
                  <h3 id="tool-sound-title">Elegir sonido de zumbido</h3>
                  <p>
                    {activeSound.name} · {activeSound.description}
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
                      ? 'Activados. Toca para ajustar el sonido y la vibración.'
                      : 'Desactivados. Toca para activarlos y ajustar sus opciones.'}
                  </p>
                </span>
                <ChevronRight size={19} aria-hidden="true" />
              </button>
            </section>

            <section
              className="tool-card tool-card--sound"
              aria-labelledby="tool-notification-sound-title"
            >
              <button
                type="button"
                className="tool-link"
                onClick={() => setNotificationPickerOpen(true)}
              >
                <span className="tool-card__icon" aria-hidden="true">
                  <Volume2 size={20} />
                </span>
                <span className="tool-card__copy">
                  <h3 id="tool-notification-sound-title">
                    Sonido de notificación
                  </h3>
                  <p>
                    {activeNotificationSound.name} ·{' '}
                    {activeNotificationSound.description}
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

      {soundPickerOpen && (
        <Sheet
          title="Elegir sonido de zumbido"
          subtitle="Inspirados en Windows Live Messenger"
          onClose={() => setSoundPickerOpen(false)}
          className="sheet--nudge-sound"
        >
          <div className="nudge-sound-picker">
            <div className="nudge-sound-picker__messenger">
              <span className="nudge-sound-picker__logo" aria-hidden="true">
                <BellRing size={17} />
              </span>
              <span className="nudge-sound-picker__brand">
                <strong>Windows Live Messenger</strong>
                <span>Sonidos de zumbido · elige tu favorito</span>
              </span>
              <span className="nudge-sound-picker__status">En línea</span>
            </div>

            <ul
              className="nudge-sound-list"
              role="radiogroup"
              aria-label="Sonidos de zumbido"
            >
              {NUDGE_SOUND_PRESETS.map((preset, index) => {
                const selected = preset.id === nudgeSoundId

                return (
                  <li key={preset.id}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`nudge-sound-option ${
                        selected ? 'is-selected' : ''
                      }`}
                      onClick={() => handlePickSound(preset.id)}
                    >
                      <span
                        className="nudge-sound-option__index"
                        aria-hidden="true"
                      >
                        {String(index + 1).padStart(2, '0')}
                      </span>

                      <span className="nudge-sound-option__copy">
                        <strong>{preset.name}</strong>
                        <span>{preset.description}</span>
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
              Toca un sonido para escucharlo y guardarlo. Se usará en los
              zumbidos que recibas.
            </p>
          </div>
        </Sheet>
      )}

      {notificationPickerOpen && (
        <Sheet
          title="Elegir sonido de notificación"
          subtitle="Avisos de mensajes nuevos"
          onClose={() => setNotificationPickerOpen(false)}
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
                        <strong>{preset.name}</strong>
                        <span>{preset.description}</span>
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
