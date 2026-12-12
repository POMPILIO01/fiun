import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  BatteryCharging,
  BellRing,
  CheckCircle2,
  ChevronRight,
  Layers,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Wrench,
} from 'lucide-react'
import StatusCarouselRestrictions from '../components/StatusCarouselRestrictions'
import { useApp } from '../context/AppContext'
import {
  getPriorityStatus,
  isNativeApp,
  notifyNativeNudge,
  requestBatteryOptimization,
  requestFullScreenIntent,
  requestNotificationPermission,
  requestOverlayPermission,
  setPriorityService,
} from '../services/nativeAlerts'
import {
  getNudgeNotificationPermission,
  playNudgeSound,
  requestNudgeNotificationPermission,
  shakeScreen,
  vibrateNudge,
} from '../utils/nudge'

const PERMISSION_ROWS = [
  {
    key: 'notifications',
    icon: BellRing,
    title: 'Notificaciones',
    description: 'Muestra el aviso de zumbido arriba de la pantalla.',
    action: requestNotificationPermission,
  },
  {
    key: 'battery',
    icon: BatteryCharging,
    title: 'Batería sin restricciones',
    description: 'Android no suspende Fiun cuando está en segundo plano.',
    action: requestBatteryOptimization,
  },
  {
    key: 'overlay',
    icon: Layers,
    title: 'Aparecer sobre otras apps',
    description: 'Abre Fiun encima de lo que estés usando.',
    action: requestOverlayPermission,
  },
  {
    key: 'fullScreen',
    icon: ShieldCheck,
    title: 'Pantalla completa del zumbido',
    description: 'Enciende la pantalla y se muestra sobre el bloqueo.',
    action: requestFullScreenIntent,
  },
]

function PermissionRow({ row, enabled, busy, onAllow }) {
  const Icon = row.icon

  return (
    <li className={`tool-permission ${enabled ? 'is-enabled' : ''}`}>
      <span className="tool-permission__icon" aria-hidden="true">
        <Icon size={16} />
      </span>

      <span className="tool-permission__body">
        <strong>{row.title}</strong>
        <span>{row.description}</span>
      </span>

      {enabled ? (
        <span className="tool-permission__state">
          <CheckCircle2 size={15} aria-hidden="true" />
          Activo
        </span>
      ) : (
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={onAllow}
          disabled={busy}
        >
          Permitir
        </button>
      )}
    </li>
  )
}

export default function ToolsPage() {
  const {
    closePanel,
    nudgesEnabled,
    openPanel,
    panel,
    restrictedCarouselAuthorIds,
    toggleNudges,
  } = useApp()

  const [priorityStatus, setPriorityStatus] = useState(null)
  const [permissionBusy, setPermissionBusy] = useState(false)
  const [webPermission, setWebPermission] = useState(
    getNudgeNotificationPermission,
  )

  const showingNudges = panel === 'nudgeOptions'

  async function refreshPriorityStatus() {
    if (!isNativeApp) return
    setPriorityStatus(await getPriorityStatus())
  }

  useEffect(() => {
    if (!isNativeApp) return undefined

    let active = true

    getPriorityStatus()
      .then((status) => {
        if (active) setPriorityStatus(status)
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [])

  async function handlePermission(action) {
    if (!isNativeApp || permissionBusy) return

    setPermissionBusy(true)

    try {
      await action()
      await refreshPriorityStatus()
    } finally {
      setPermissionBusy(false)
    }
  }

  async function handleServiceToggle() {
    if (!isNativeApp || permissionBusy) return

    setPermissionBusy(true)

    try {
      setPriorityStatus(await setPriorityService(!priorityStatus?.service))
    } finally {
      setPermissionBusy(false)
    }
  }

  async function handleWebPermission() {
    const result = await requestNudgeNotificationPermission()
    setWebPermission(result)
  }

  function handleTestNudge() {
    if (isNativeApp) {
      notifyNativeNudge('Fiun')
      return
    }

    vibrateNudge()
    playNudgeSound()
    shakeScreen()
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
          {showingNudges && (
            <button
              type="button"
              className="tools-head__back"
              onClick={closePanel}
              aria-label="Volver a Herramientas"
              title="Volver"
            >
              <ArrowLeft size={19} aria-hidden="true" />
            </button>
          )}

          <div className="tools-head__copy">
            <h2>{showingNudges ? 'Zumbidos' : 'Herramientas'}</h2>
            <p>
              {showingNudges
                ? 'Sonido, vibración y permisos'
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
                      ? 'Sonarán al máximo volumen, vibrarán fuerte y encenderán la pantalla aunque el teléfono esté bloqueado.'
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

            {isNativeApp && (
              <section
                className="tool-card"
                aria-labelledby="tool-permissions-title"
              >
                <div className="tool-card__head">
                  <span className="tool-card__icon" aria-hidden="true">
                    <Smartphone size={20} />
                  </span>
                  <div className="tool-card__copy">
                    <h3 id="tool-permissions-title">Permisos del zumbido</h3>
                    <p>
                      Concédelos una vez: Android los conserva al instalar una
                      actualización encima de Fiun.
                    </p>
                  </div>
                </div>

                <ul className="tool-permissions">
                  {PERMISSION_ROWS.map((row) => (
                    <PermissionRow
                      key={row.key}
                      row={row}
                      enabled={Boolean(priorityStatus?.[row.key])}
                      busy={permissionBusy}
                      onAllow={() => handlePermission(row.action)}
                    />
                  ))}
                </ul>

                <button
                  type="button"
                  className="btn btn--primary btn--wide"
                  onClick={handleServiceToggle}
                  disabled={permissionBusy}
                >
                  {priorityStatus?.service
                    ? 'Desactivar servicio en segundo plano'
                    : 'Activar servicio en segundo plano'}
                </button>

                <button
                  type="button"
                  className="btn btn--ghost btn--wide"
                  onClick={refreshPriorityStatus}
                  disabled={permissionBusy}
                >
                  Volver a comprobar permisos
                </button>
              </section>
            )}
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
                      ? 'Activados. Toca para ajustar el sonido, la vibración y los permisos.'
                      : 'Desactivados. Toca para activarlos y ajustar sus opciones.'}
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
    </div>
  )
}
