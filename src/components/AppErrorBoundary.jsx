import { Component } from 'react'
import fiunLogo from '../assets/fiun-logo.png'
import { reportAppError } from '../services/errorReporting'

/**
 * Red de seguridad de React: si un render falla, evita la pantalla blanca,
 * reporta el error automáticamente y ofrece recargar la app.
 */
export default class AppErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error, info) {
    try {
      reportAppError({
        source: 'react',
        message: error?.message || String(error || 'Error de interfaz'),
        stack: [
          error?.stack || '',
          info?.componentStack ? `Component stack:${info.componentStack}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        context: 'react-error-boundary',
      })
    } catch {
      // El reporte nunca debe ocultar el fallback.
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children

    return (
      <div className="fatal-error" role="alert">
        <div className="fatal-error__card">
          <img
            src={fiunLogo}
            alt=""
            className="fatal-error__logo"
            aria-hidden="true"
          />
          <h1>Algo salió mal</h1>
          <p>
            Fiun encontró un error inesperado y ya lo enviamos para revisarlo.
          </p>
          <button
            type="button"
            className="fatal-error__retry"
            onClick={() => window.location.reload()}
          >
            Recargar Fiun
          </button>
        </div>
      </div>
    )
  }
}
