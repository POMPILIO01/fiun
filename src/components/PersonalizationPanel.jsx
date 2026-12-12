import { useState } from 'react'
import {
  Check,
  ChevronRight,
  Images,
  Palette,
  PenLine,
  Share2,
  Trash2,
  UserX,
  Users,
} from 'lucide-react'
import {
  DEFAULT_SIGNATURE,
  getSignatureContrastColor,
  getSignatureFont,
  normalizeSignatureColor,
  SIGNATURE_BACKGROUNDS,
  SIGNATURE_COLORS,
  SIGNATURE_FONTS,
  SIGNATURE_MAX_LENGTH,
} from '../config/signature'
import { THEME_PRESETS } from '../config/themes'
import { useApp } from '../context/AppContext'
import Sheet from './Sheet'

const SHEET_COPY = {
  menu: {
    title: 'Personalizar',
    subtitle: 'Tu firma, la interfaz y el carrusel',
  },
  signature: {
    title: 'Firma personal',
    subtitle: 'Nombre, tipografía y colores',
  },
  interface: {
    title: 'Interfaz',
    subtitle: 'Visibilidad y color de la aplicación',
  },
}

export default function PersonalizationPanel({
  onClose,
  onOpenRestrictions,
}) {
  const {
    removeSignature,
    restrictedCarouselAuthorIds,
    saveSignature,
    selectTheme,
    shareStatusesInCarousels,
    showActiveUsers,
    showStatusSlider,
    signature,
    themeId,
    toggleActiveUsers,
    toggleShareStatuses,
    toggleStatusSlider,
  } = useApp()

  const [view, setView] = useState('menu')
  const [editor, setEditor] = useState(() => ({
    text: signature?.text ?? DEFAULT_SIGNATURE.text,
    fontId: signature?.fontId ?? DEFAULT_SIGNATURE.fontId,
    color: signature?.color ?? DEFAULT_SIGNATURE.color,
    backgroundColor:
      signature?.backgroundColor ?? DEFAULT_SIGNATURE.backgroundColor,
  }))

  const selectedFont = getSignatureFont(editor.fontId)
  const previewText = editor.text.trim() || 'Tu firma'
  const signatureSummary = signature?.text
    ? `${signature.text} · ${getSignatureFont(signature.fontId).label}`
    : 'Sin firma'
  const activeTheme =
    THEME_PRESETS.find((theme) => theme.id === themeId) ?? THEME_PRESETS[0]
  const restrictedCount = restrictedCarouselAuthorIds.size
  const restrictedSummary =
    restrictedCount === 0
      ? 'Nadie restringido'
      : restrictedCount === 1
        ? '1 persona restringida'
        : `${restrictedCount} personas restringidas`

  function updateEditor(patch) {
    setEditor((previous) => ({ ...previous, ...patch }))
  }

  function handleSubmit(event) {
    event.preventDefault()

    if (saveSignature(editor)) setView('menu')
  }

  function handleRemove() {
    removeSignature()
    setEditor(DEFAULT_SIGNATURE)
  }

  function handleBack() {
    setView('menu')
  }

  return (
    <Sheet
      title={SHEET_COPY[view].title}
      subtitle={SHEET_COPY[view].subtitle}
      onClose={onClose}
      onBack={view === 'menu' ? undefined : handleBack}
      className="sheet--customize"
    >
      <div className="sheet__body customize">
        {view === 'menu' && (
          <div className="customize-menu">
            <button
              type="button"
              className="customize-option"
              onClick={() => setView('signature')}
            >
              <span className="customize-option__icon">
                <PenLine size={19} aria-hidden="true" />
              </span>
              <span className="customize-option__body">
                <span className="customize-option__title">
                  Agregar tu firma personal
                </span>
                <span className="customize-option__meta">
                  {signatureSummary}
                </span>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="customize-option"
              onClick={() => setView('interface')}
            >
              <span className="customize-option__icon">
                <Palette size={19} aria-hidden="true" />
              </span>
              <span className="customize-option__body">
                <span className="customize-option__title">Interfaz</span>
                <span className="customize-option__meta">
                  Color {activeTheme.label} · slider y pantalla Activos
                </span>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="customize-option"
              onClick={onOpenRestrictions}
            >
              <span className="customize-option__icon">
                <UserX size={19} aria-hidden="true" />
              </span>
              <span className="customize-option__body">
                <span className="customize-option__title">
                  Restringir estados del carrusel
                </span>
                <span className="customize-option__meta">
                  {restrictedSummary}
                </span>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        )}

        {view === 'signature' && (
          <section
            className="customize-section"
            aria-labelledby="customize-signature-title"
          >
            <header className="customize-section__head">
              <span className="customize-section__icon">
                <PenLine size={18} aria-hidden="true" />
              </span>
              <div>
                <h3 id="customize-signature-title">Agregar tu firma personal</h3>
                <p>
                  Escribe tu nombre y elige cómo quieres que se vea en la parte
                  superior de la pantalla.
                </p>
              </div>
            </header>

            <div
              className="signature-preview"
              style={{ '--signature-area': editor.backgroundColor }}
              aria-live="polite"
            >
              <span className="signature-preview__tag">Vista previa</span>
              <span
                className="signature-preview__text"
                style={{
                  '--signature-font': selectedFont.family,
                  '--signature-scale': selectedFont.size,
                  '--signature-weight': selectedFont.weight,
                  '--signature-color': editor.color,
                }}
              >
                {previewText}
              </span>
              <span className="signature-preview__caption">
                {selectedFont.label}
              </span>
            </div>

            <form className="signature-form" onSubmit={handleSubmit}>
              <label className="customize-field">
                <span className="customize-field__label">Tu nombre</span>
                <input
                  type="text"
                  value={editor.text}
                  maxLength={SIGNATURE_MAX_LENGTH}
                  placeholder="Escribe tu nombre o apodo"
                  autoComplete="name"
                  onChange={(event) =>
                    updateEditor({ text: event.target.value })
                  }
                />
              </label>

              <fieldset className="customize-fieldset">
                <legend className="customize-field__label">Tipografía</legend>
                <div className="signature-fonts">
                  {SIGNATURE_FONTS.map((font) => {
                    const isActive = font.id === editor.fontId

                    return (
                      <button
                        key={font.id}
                        type="button"
                        className={`signature-font ${
                          isActive ? 'is-active' : ''
                        }`}
                        aria-pressed={isActive}
                        onClick={() => updateEditor({ fontId: font.id })}
                      >
                        <span
                          className="signature-font__sample"
                          style={{
                            fontFamily: font.family,
                            fontWeight: font.weight,
                          }}
                        >
                          Aa
                        </span>
                        <span className="signature-font__meta">
                          <span className="signature-font__family">
                            {font.label}
                          </span>
                          <span className="signature-font__category">
                            {font.category}
                          </span>
                        </span>
                        {isActive && (
                          <Check
                            className="signature-font__check"
                            size={15}
                            strokeWidth={3}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    )
                  })}
                </div>
              </fieldset>

              <fieldset className="customize-fieldset">
                <legend className="customize-field__label">
                  Color de las letras
                </legend>
                <div className="signature-colors">
                  {SIGNATURE_COLORS.map((color) => {
                    const isActive =
                      normalizeSignatureColor(editor.color) === color.value

                    return (
                      <button
                        key={color.id}
                        type="button"
                        className={`signature-color ${
                          isActive ? 'is-active' : ''
                        }`}
                        style={{
                          '--swatch-color': color.value,
                          '--swatch-ink': getSignatureContrastColor(color.value),
                        }}
                        title={color.label}
                        aria-label={`Color ${color.label}`}
                        aria-pressed={isActive}
                        onClick={() => updateEditor({ color: color.value })}
                      >
                        {isActive && (
                          <Check
                            size={14}
                            strokeWidth={3}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    )
                  })}

                  <label
                    className="signature-color signature-color--custom"
                    style={{
                      '--swatch-color': editor.color,
                      '--swatch-ink': getSignatureContrastColor(editor.color),
                    }}
                    title="Elegir otro color"
                  >
                    <span className="sr-only">Elegir otro color</span>
                    <input
                      type="color"
                      value={editor.color}
                      onChange={(event) =>
                        updateEditor({ color: event.target.value })
                      }
                    />
                  </label>
                </div>
              </fieldset>

              <fieldset className="customize-fieldset">
                <legend className="customize-field__label">
                  Color del área del nombre
                </legend>
                <div className="signature-areas">
                  {SIGNATURE_BACKGROUNDS.map((area) => {
                    const isActive =
                      normalizeSignatureColor(
                        editor.backgroundColor,
                        DEFAULT_SIGNATURE.backgroundColor,
                      ) === area.value

                    return (
                      <button
                        key={area.id}
                        type="button"
                        className={`signature-area ${
                          isActive ? 'is-active' : ''
                        }`}
                        style={{
                          '--swatch-color': area.value,
                          '--swatch-ink': getSignatureContrastColor(area.value),
                        }}
                        title={area.label}
                        aria-label={`Área ${area.label}`}
                        aria-pressed={isActive}
                        onClick={() =>
                          updateEditor({ backgroundColor: area.value })
                        }
                      >
                        {isActive && (
                          <Check
                            size={14}
                            strokeWidth={3}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    )
                  })}

                  <label
                    className="signature-area signature-area--custom"
                    style={{
                      '--swatch-color': editor.backgroundColor,
                      '--swatch-ink': getSignatureContrastColor(
                        editor.backgroundColor,
                      ),
                    }}
                    title="Elegir otro color de área"
                  >
                    <span className="sr-only">Elegir otro color de área</span>
                    <input
                      type="color"
                      value={editor.backgroundColor}
                      onChange={(event) =>
                        updateEditor({ backgroundColor: event.target.value })
                      }
                    />
                  </label>
                </div>
              </fieldset>

              <div className="signature-actions">
                <button type="submit" className="btn btn--primary btn--sm">
                  Guardar firma
                </button>

                {signature?.text && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={handleRemove}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    Quitar firma
                  </button>
                )}
              </div>
            </form>
          </section>
        )}

        {view === 'interface' && (
          <section
            className="customize-section"
            aria-labelledby="customize-interface-title"
          >
            <header className="customize-section__head">
              <span className="customize-section__icon">
                <Palette size={18} aria-hidden="true" />
              </span>
              <div>
                <h3 id="customize-interface-title">Opciones de interfaz</h3>
                <p>
                  Activa o desactiva elementos y elige el color de la
                  aplicación.
                </p>
              </div>
            </header>

            <div className="customize-toggles">
              <button
                type="button"
                className={`customize-toggle ${
                  showStatusSlider ? 'is-on' : ''
                }`}
                role="switch"
                aria-checked={showStatusSlider}
                onClick={toggleStatusSlider}
              >
                <span className="customize-toggle__icon">
                  <Images size={17} aria-hidden="true" />
                </span>
                <span className="customize-toggle__label">
                  Mostrar slider de estados
                </span>
                <span className="toggle-switch" aria-hidden="true" />
              </button>

              <button
                type="button"
                className={`customize-toggle ${
                  showActiveUsers ? 'is-on' : ''
                }`}
                role="switch"
                aria-checked={showActiveUsers}
                onClick={toggleActiveUsers}
              >
                <span className="customize-toggle__icon">
                  <Users size={17} aria-hidden="true" />
                </span>
                <span className="customize-toggle__label">
                  Mostrar pantalla Activos
                </span>
                <span className="toggle-switch" aria-hidden="true" />
              </button>

              <button
                type="button"
                className={`customize-toggle ${
                  shareStatusesInCarousels ? 'is-on' : ''
                }`}
                role="switch"
                aria-checked={shareStatusesInCarousels}
                onClick={toggleShareStatuses}
              >
                <span className="customize-toggle__icon">
                  <Share2 size={17} aria-hidden="true" />
                </span>
                <span className="customize-toggle__label">
                  Compartir mis estados en carruseles
                </span>
                <span className="toggle-switch" aria-hidden="true" />
              </button>
            </div>

            <div className="customize-themes-wrap">
              <span className="customize-field__label">
                Color de la interfaz
              </span>
              <div
                className="customize-themes"
                role="radiogroup"
                aria-label="Color de la interfaz"
              >
                {THEME_PRESETS.map((theme) => {
                  const isActive = theme.id === themeId

                  return (
                    <button
                      key={theme.id}
                      type="button"
                      className={`theme-choice ${
                        isActive ? 'is-active' : ''
                      }`}
                      role="radio"
                      aria-checked={isActive}
                      title={theme.label}
                      onClick={() => selectTheme(theme.id)}
                    >
                      <span
                        className="theme-choice__dot"
                        style={{ background: theme.swatch }}
                        aria-hidden="true"
                      >
                        {isActive && (
                          <Check size={12} strokeWidth={3} aria-hidden="true" />
                        )}
                      </span>
                      <span className="theme-choice__label">
                        {theme.label}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          </section>
        )}
      </div>
    </Sheet>
  )
}
