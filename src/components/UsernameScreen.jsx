import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  AtSign,
  Check,
  LoaderCircle,
  LogOut,
  Sparkles,
  X,
} from 'lucide-react'
import fiunLogo from '../assets/fiun-logo.png'
import { getSupabase, SUPABASE_CONFIGURED } from '../config/supabase'
import { normalizeUsername, USERNAME_PATTERN } from '../config/username'
import { useAuth } from '../context/auth'
import { notifyAppReady } from '../utils/appReady'

export default function UsernameScreen() {
  const { profile, profileError, refreshProfile, signOut, user } = useAuth()
  const [value, setValue] = useState('')
  const [lookup, setLookup] = useState(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const normalized = normalizeUsername(value)
  const displayName =
    profile?.full_name || user?.user_metadata?.full_name || user?.email || ''

  useEffect(() => {
    notifyAppReady()
  }, [])

  const state = useMemo(() => {
    if (!normalized) return 'idle'
    if (!USERNAME_PATTERN.test(normalized)) return 'invalid'
    if (!SUPABASE_CONFIGURED) return 'unknown'
    if (lookup?.name === normalized) return lookup.result
    return 'checking'
  }, [lookup, normalized])

  useEffect(() => {
    if (
      !normalized ||
      !USERNAME_PATTERN.test(normalized) ||
      !SUPABASE_CONFIGURED
    ) {
      return undefined
    }

    let cancelled = false

    const timer = window.setTimeout(async () => {
      try {
        const client = await getSupabase()
        if (cancelled) return
        if (!client) throw new Error('Supabase no disponible.')

        const { data, error: rpcError } = await client.rpc(
          'is_username_available',
          { candidate: normalized },
        )

        if (cancelled) return
        if (rpcError) throw rpcError

        setLookup({
          name: normalized,
          result: data === true ? 'available' : 'taken',
        })
      } catch {
        if (!cancelled) {
          setLookup({ name: normalized, result: 'unknown' })
        }
      }
    }, 420)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [normalized])

  async function handleSubmit(event) {
    event.preventDefault()

    if (saving) return

    if (!USERNAME_PATTERN.test(normalized)) {
      setError(
        'El usuario debe tener entre 3 y 20 caracteres: letras minúsculas, números, punto o guion bajo.',
      )
      return
    }

    if (state === 'taken') {
      setError('Ese nombre de usuario ya está en uso.')
      return
    }

    setSaving(true)
    setError('')

    try {
      const client = await getSupabase()
      if (!client) throw new Error('Supabase no está configurado.')

      const { error: rpcError } = await client.rpc('claim_username', {
        candidate: normalized,
      })

      if (rpcError) throw rpcError

      await refreshProfile()
    } catch (claimError) {
      const message = String(claimError?.message ?? '')
      setError(
        message.toLowerCase().includes('en uso')
          ? 'Ese nombre de usuario ya está en uso.'
          : message || 'No se pudo guardar tu usuario. Inténtalo de nuevo.',
      )
      setSaving(false)
    }
  }

  return (
    <div className="auth-backdrop">
      <div className="auth-window auth-window--compact">
        <div className="auth-titlebar">
          <span className="auth-titlebar__brand">
            <img src={fiunLogo} alt="" className="auth-titlebar__logo" />
            Fiun
          </span>
          <span className="auth-titlebar__caption">Un último paso</span>
          <span className="auth-titlebar__controls" aria-hidden="true">
            <span className="auth-titlebar__button">—</span>
            <span className="auth-titlebar__button">▢</span>
            <span className="auth-titlebar__button auth-titlebar__button--close">
              ×
            </span>
          </span>
        </div>

        <div className="auth-body">
          <aside className="auth-brand">
            <div className="auth-brand__badge">
              <img src={fiunLogo} alt="Logo de Fiun" />
            </div>
            <h1 className="auth-brand__name">Fiun</h1>
            <p className="auth-brand__tagline">Mensajería en línea</p>
            <div className="auth-brand__presence">
              <span className="auth-brand__dot" aria-hidden="true" />
              Conectado como {displayName}
            </div>
          </aside>

          <section className="auth-panel">
            <span className="auth-eyebrow">
              <Sparkles size={14} aria-hidden="true" />
              Casi listo
            </span>
            <h2 className="auth-heading">Elige tu nombre de usuario</h2>
            <p className="auth-lead">
              Con él podrán encontrarte y seguirte como contacto en Fiun.
              Podrás cambiarlo más adelante.
            </p>

            {profileError && (
              <p className="auth-alert" role="alert">
                {profileError}
              </p>
            )}

            <form className="auth-form" onSubmit={handleSubmit} noValidate>
              <label className="auth-field">
                <span className="auth-field__label">Nombre de usuario</span>
                <span className="auth-input">
                  <AtSign size={17} aria-hidden="true" />
                  <input
                    type="text"
                    value={value}
                    onChange={(event) =>
                      setValue(normalizeUsername(event.target.value))
                    }
                    placeholder="tu.usuario"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck="false"
                    maxLength={20}
                    autoFocus
                    required
                  />
                </span>
                {state === 'checking' && (
                  <span className="auth-username-hint is-checking">
                    <LoaderCircle
                      size={13}
                      className="auth-spin"
                      aria-hidden="true"
                    />
                    Comprobando…
                  </span>
                )}
                {state === 'available' && (
                  <span className="auth-username-hint is-ok">
                    <Check size={13} aria-hidden="true" />
                    @{normalized} está disponible
                  </span>
                )}
                {state === 'taken' && (
                  <span className="auth-username-hint is-bad">
                    <X size={13} aria-hidden="true" />
                    Ese usuario ya está en uso
                  </span>
                )}
                {state === 'invalid' && (
                  <span className="auth-username-hint is-muted">
                    Entre 3 y 20 caracteres: letras minúsculas, números, punto o
                    guion bajo.
                  </span>
                )}
                {state === 'unknown' && (
                  <span className="auth-username-hint is-muted">
                    No pudimos comprobarlo; intentaremos guardarlo igualmente.
                  </span>
                )}
              </label>

              {error && (
                <p className="auth-alert" role="alert">
                  {error}
                </p>
              )}

              <button
                type="submit"
                className="auth-submit"
                disabled={saving || !USERNAME_PATTERN.test(normalized)}
              >
                {saving ? (
                  <LoaderCircle
                    size={18}
                    className="auth-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <ArrowRight size={18} aria-hidden="true" />
                )}
                Guardar y entrar
              </button>
            </form>

            <button
              type="button"
              className="auth-link auth-link--danger"
              onClick={signOut}
            >
              <LogOut size={15} aria-hidden="true" />
              Usar otra cuenta
            </button>
          </section>
        </div>

        <footer className="auth-footer">
          <span>© 2026 Fiun</span>
          <span>Tu identidad, a tu manera</span>
        </footer>
      </div>
    </div>
  )
}
