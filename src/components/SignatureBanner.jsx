import { getSignatureFont } from '../config/signature'
import { useApp } from '../context/AppContext'

export default function SignatureBanner() {
  const { signature } = useApp()

  if (!signature?.text) return null

  const font = getSignatureFont(signature.fontId)

  return (
    <aside
      className="signature-banner"
      style={{ '--signature-area': signature.backgroundColor }}
      aria-label="Tu firma"
    >
      <span
        className="signature-banner__text"
        style={{
          '--signature-font': font.family,
          '--signature-scale': font.size,
          '--signature-weight': font.weight,
          '--signature-color': signature.color,
        }}
      >
        {signature.text}
      </span>
    </aside>
  )
}
