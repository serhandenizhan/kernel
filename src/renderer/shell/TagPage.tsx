import { useEffect, useMemo, useState } from 'react'
import type { MessageKey } from '@shared/i18n'
import type { FieldKind, TagTypeSchema, TaggedPage } from '@shared/types'
import { foldKey } from '@core/fold'
import { EDITABLE_KINDS } from '@core/properties'
import { TYPE_COLORS, formatFieldValue, validateTypeField } from '@core/types'
import { kernel } from '../lib/kernel'
import { useStore } from '../state/store'
import { useT, useTn } from '../lib/i18n'
import { Icon } from '../assets/icons'

// Etiket görünümü: tür alanları düzenleyicisi + o etiketi taşıyan sayfalar (şema varsa tablo, yoksa liste)
export function TagPage() {
  const t = useT()
  const tn = useTn()
  const tag = useStore((s) => s.currentTag)
  const tagTypes = useStore((s) => s.tagTypes)
  const [pages, setPages] = useState<TaggedPage[]>([])
  const [editorOpen, setEditorOpen] = useState(false)

  useEffect(() => {
    if (!tag) return
    let alive = true
    const load = () => void kernel.tags.pages(tag).then((p) => alive && setPages(p))
    load()
    const off = kernel.events.onLinksChanged(load)
    return () => {
      alive = false
      off()
    }
  }, [tag])

  const schema = useMemo<TagTypeSchema | null>(() => {
    if (!tag) return null
    const fk = foldKey(tag)
    for (const [k, v] of Object.entries(tagTypes)) {
      if (foldKey(k) === fk) return v
    }
    return null
  }, [tag, tagTypes])

  if (!tag) return null

  const saveSchema = async (next: TagTypeSchema) => {
    try {
      await useStore.getState().setTagType(tag, next)
    } catch {
      useStore.getState().toast(t('types.saveError'), 'error')
    }
  }

  const removeSchema = async () => {
    try {
      await useStore.getState().removeTagType(tag)
    } catch {
      useStore.getState().toast(t('types.saveError'), 'error')
    }
  }

  const fields = schema?.fields ?? []

  return (
    <article className="page tag-page" data-testid="tag-page">
      <div className="page-column">
        <div className="tag-page-header">
          <h1 className="tag-page-title" style={schema?.color ? ({ '--type-color': schema.color } as React.CSSProperties) : undefined}>
            {schema?.icon && <span className="tag-page-icon">{schema.icon}</span>}
            #{tag}
          </h1>
          <button
            className="ghost-btn tag-type-toggle"
            data-testid="type-fields-toggle"
            aria-expanded={editorOpen}
            onClick={() => setEditorOpen((v) => !v)}
          >
            <Icon name="list" size={14} />
            <span>{t('types.fieldsTitle')}</span>
            {fields.length > 0 && <span className="props-count">{fields.length}</span>}
          </button>
        </div>
        <p className="tag-page-count">{tn('tags.pageCount', pages.length)}</p>

        {editorOpen && (
          <TypeSchemaEditor
            schema={schema ?? { fields: [] }}
            hasSchema={schema !== null}
            onChange={(next) => void saveSchema(next)}
            onRemove={() => void removeSchema()}
          />
        )}

        {fields.length > 0 ? (
          <div className="tag-type-table-wrap">
            <table className="tag-type-table" data-testid="tag-type-table">
              <thead>
                <tr>
                  <th>{t('types.colPage')}</th>
                  {fields.map((f) => (
                    <th key={f.key}>{f.key}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pages.map((p) => (
                  <tr key={p.id} data-testid="tag-page-row" onClick={() => useStore.getState().openPage(p.id)}>
                    <td className="tag-type-cell-page">
                      <button
                        className="tag-type-page-btn"
                        onClick={(e) => {
                          e.stopPropagation()
                          useStore.getState().openPage(p.id)
                        }}
                      >
                        <Icon name="doc" size={14} />
                        <span>{p.title}</span>
                      </button>
                    </td>
                    {fields.map((f) => (
                      <td key={f.key} data-field={f.key}>
                        {formatFieldValue(p.properties?.[f.key], f.kind)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <ul className="tag-page-list">
            {pages.map((p) => (
              <li key={p.id}>
                <button className="nav-row tag-page-row" data-testid="tag-page-row" onClick={() => useStore.getState().openPage(p.id)}>
                  <Icon name="doc" size={14} />
                  <span className="nav-label">{p.title}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  )
}

function TypeSchemaEditor({
  schema,
  hasSchema,
  onChange,
  onRemove
}: {
  schema: TagTypeSchema
  hasSchema: boolean
  onChange: (next: TagTypeSchema) => void
  onRemove: () => void
}) {
  const t = useT()
  const [newKey, setNewKey] = useState('')
  const [newKind, setNewKind] = useState<FieldKind>('text')
  const [error, setError] = useState<string | null>(null)
  const [iconText, setIconText] = useState(schema.icon ?? '')

  useEffect(() => {
    setIconText(schema.icon ?? '')
  }, [schema.icon])

  const addField = () => {
    const err = validateTypeField(
      newKey,
      newKind,
      schema.fields.map((f) => f.key)
    )
    if (err) {
      if (err !== 'invalid-kind') setError(t(`props.err.${err}` as MessageKey))
      return
    }
    const nextFields = [...schema.fields, { key: newKey.trim(), kind: newKind }]
    onChange({ ...schema, fields: nextFields })
    setNewKey('')
    setNewKind('text')
    setError(null)
  }

  const removeField = (key: string) => {
    onChange({ ...schema, fields: schema.fields.filter((f) => f.key !== key) })
  }

  const commitIcon = () => {
    const clean = iconText.trim()
    if (clean === (schema.icon ?? '')) return
    onChange({ ...schema, icon: clean || undefined })
  }

  return (
    <section className="type-editor" data-testid="type-fields-editor">
      <p className="type-editor-hint">{t('types.fieldsHint')}</p>

      <div className="type-editor-meta">
        <label className="type-editor-icon-label">
          <span>{t('types.icon')}</span>
          <input
            className="props-input type-editor-icon-input"
            data-testid="type-icon-input"
            value={iconText}
            placeholder={t('types.iconPlaceholder')}
            maxLength={8}
            onChange={(e) => setIconText(e.target.value)}
            onBlur={commitIcon}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />
        </label>

        <div className="type-editor-colors" role="group" aria-label={t('types.color')}>
          <span className="type-editor-meta-label">{t('types.color')}</span>
          {TYPE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              className={`type-color-swatch${schema.color === c ? ' active' : ''}`}
              data-testid="type-color-swatch"
              style={{ background: c }}
              aria-label={c}
              aria-pressed={schema.color === c}
              onClick={() => onChange({ ...schema, color: schema.color === c ? undefined : c })}
            />
          ))}
          {schema.color && (
            <button
              type="button"
              className="ghost-btn type-color-clear"
              data-testid="type-color-clear"
              aria-label={t('types.colorClear')}
              onClick={() => onChange({ ...schema, color: undefined })}
            >
              <Icon name="close" size={12} />
            </button>
          )}
        </div>
      </div>

      {schema.fields.length > 0 && (
        <ul className="type-field-list">
          {schema.fields.map((f) => (
            <li key={f.key} className="type-field-row" data-testid="type-field-row" data-key={f.key}>
              <span className="type-field-key">{f.key}</span>
              <span className="type-field-kind">{t(`props.kind.${f.kind}` as MessageKey)}</span>
              <button
                type="button"
                className="ghost-btn type-field-remove"
                data-testid="type-field-remove"
                aria-label={t('types.removeField')}
                onClick={() => removeField(f.key)}
              >
                <Icon name="close" size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="type-field-form" data-testid="type-field-form">
        <input
          className="props-input type-field-key-input"
          data-testid="type-field-key"
          value={newKey}
          placeholder={t('types.fieldName')}
          onChange={(e) => {
            setNewKey(e.target.value)
            setError(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') addField()
          }}
        />
        <select className="props-kind type-field-kind-select" data-testid="type-field-kind" value={newKind} onChange={(e) => setNewKind(e.target.value as FieldKind)}>
          {EDITABLE_KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`props.kind.${k}` as MessageKey)}
            </option>
          ))}
        </select>
        <button type="button" className="btn primary" data-testid="type-field-add" onClick={addField}>
          {t('types.addField')}
        </button>
        {hasSchema && (
          <button type="button" className="ghost-btn type-remove-btn" data-testid="type-remove" onClick={onRemove}>
            {t('types.removeType')}
          </button>
        )}
        {error && (
          <span className="props-error" data-testid="type-field-error" role="alert">
            {error}
          </span>
        )}
      </div>
    </section>
  )
}
